// SAMPER CONSULTING - Brevo : appels à l'API (compte, expéditeurs, e-mail,
// SMS) avec la clé de la maison. Partagé par connexions et spa-mailer.
//
// Règles : la clé ne part qu'en en-tête, jamais dans une adresse ; aucun
// journal ici (l'appelant journalise le statut, le code et le motif, jamais
// la clé ni une adresse) ; huit secondes au plus par appel.

import {
  creditsSms, expediteursActifs, messageBrevo, mobileAdmisBrevo, numeroBrevo,
} from './brevoLogique.js';

export const BREVO_API = 'https://api.brevo.com/v3';
const DELAI_MS = 8000;

export class ErreurBrevo extends Error {
  statut: number;
  code: string | null;
  motif: string;
  constructor(statut: number, code: string | null, motif: string) {
    super(messageBrevo({ statut, code, motif }));
    this.statut = statut;
    this.code = code;
    this.motif = motif;
  }
}

async function appeler(cle: string, chemin: string, methode = 'GET', corps?: unknown): Promise<Record<string, unknown>> {
  const arret = new AbortController();
  const minuteur = setTimeout(() => arret.abort(), DELAI_MS);
  try {
    const reponse = await fetch(`${BREVO_API}${chemin}`, {
      method: methode,
      headers: { 'api-key': cle, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: corps === undefined ? undefined : JSON.stringify(corps),
      signal: arret.signal,
    });
    const texte = await reponse.text();
    let json: Record<string, unknown> = {};
    try { json = texte ? JSON.parse(texte) : {}; } catch { json = {}; }
    if (!reponse.ok) {
      const motif = typeof json.message === 'string' ? json.message.slice(0, 300) : `statut ${reponse.status}`;
      throw new ErreurBrevo(reponse.status, typeof json.code === 'string' ? json.code : null, motif);
    }
    return json;
  } catch (e) {
    if (e instanceof ErreurBrevo) throw e;
    const delai = (e as Error)?.name === 'AbortError';
    throw new ErreurBrevo(0, delai ? 'delai' : 'reseau', delai ? 'Nous n’avons pas reçu de réponse à temps.' : 'injoignable');
  } finally {
    clearTimeout(minuteur);
  }
}

export async function lireCompte(cle: string) {
  const j = await appeler(cle, '/account');
  return {
    email: typeof j.email === 'string' ? j.email.slice(0, 254) : null,
    nom: typeof j.companyName === 'string' ? j.companyName.slice(0, 120) : null,
    creditsSms: creditsSms(j.plan),
  };
}

export async function lireExpediteurs(cle: string) {
  const j = await appeler(cle, '/senders');
  return expediteursActifs(j.senders);
}

export type CourrielBrevo = {
  expediteur: { email: string; name?: string };
  a: { email: string; name?: string }[];
  repondreA?: string | null;
  objet: string;
  html: string;
  texte?: string;
  enTetes?: Record<string, string>;
  etiquettes?: string[];
  pieces?: { content: string; name: string }[];
};

export async function envoyerEmail(cle: string, m: CourrielBrevo): Promise<{ messageId: string | null }> {
  const j = await appeler(cle, '/smtp/email', 'POST', {
    sender: m.expediteur,
    to: m.a,
    replyTo: m.repondreA ? { email: m.repondreA } : undefined,
    subject: m.objet,
    htmlContent: m.html,
    textContent: m.texte || undefined,
    headers: m.enTetes && Object.keys(m.enTetes).length ? m.enTetes : undefined,
    tags: m.etiquettes?.length ? m.etiquettes : undefined,
    attachment: m.pieces?.length ? m.pieces : undefined,
  });
  return { messageId: typeof j.messageId === 'string' ? j.messageId : null };
}

// Empreinte d'un numéro (SHA-256 en hexadécimal), pour le plafond des SMS :
// le numéro lui-même n'est jamais gardé.
export async function empreinteNumero(numero: string): Promise<string> {
  const octets = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(numero));
  return Array.from(new Uint8Array(octets), (o) => o.toString(16).padStart(2, '0')).join('');
}

// SMS transactionnel. numero : format international (+41791234567). Avant
// l'appel : mobileAdmisBrevo et la réservation de la place au plafond
// (connexion_brevo_sms_reserver), faites par l'appelant.
export async function envoyerSms(
  cle: string,
  s: { expediteur: string; numero: string; texte: string; etiquette?: string },
): Promise<{ messageId: string | null }> {
  const destinataire = numeroBrevo(s.numero);
  if (!destinataire) throw new ErreurBrevo(400, 'numero', 'Vérifiez votre numéro de portable.');
  const j = await appeler(cle, '/transactionalSMS/send', 'POST', {
    sender: s.expediteur,
    recipient: destinataire,
    content: s.texte,
    type: 'transactional',
    tag: s.etiquette || undefined,
  });
  const id = j.messageId ?? j.reference ?? null;
  return { messageId: id === null ? null : String(id) };
}

type ClientRpc = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};

// Le seul chemin d'un SMS Brevo : portable suisse ou du Liechtenstein, place
// réservée au plafond (3 par numéro, 300 par maison sur 24 heures), puis
// envoi. Une base qui ne répond pas vaut un plafond atteint : rien ne part.
// Un refus de Brevo lève ErreurBrevo.
export async function envoyerSmsGarde(
  sb: ClientRpc,
  etablissementId: string,
  cle: string,
  s: { expediteur: string; numero: string; texte: string; etiquette?: string },
): Promise<{ envoye: true; messageId: string | null } | { envoye: false; raison: 'hors_zone' | 'plafond' }> {
  if (!mobileAdmisBrevo(s.numero)) return { envoye: false, raison: 'hors_zone' };
  const { data, error } = await sb.rpc('connexion_brevo_sms_reserver', {
    p_etablissement_id: etablissementId,
    p_numero_hache: await empreinteNumero(s.numero),
  });
  if (error || data !== true) return { envoye: false, raison: 'plafond' };
  const r = await envoyerSms(cle, s);
  return { envoye: true, messageId: r.messageId };
}
