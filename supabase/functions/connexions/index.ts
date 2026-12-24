// SAMPER CONSULTING - Edge Function connexions : les comptes qu'une maison
// relie elle-même (page Réglages, tuile Connexions).
//
// Actions (POST { action, etablissementId, ... }, session obligatoire,
// consultant ou patron actif de la maison) :
//   etat              : Brevo et terminaux reliés de la maison
//   brevo_relier      : { cle } essayée sur le compte Brevo, puis rangée au
//                       coffre de la base ; rend les expéditeurs actifs
//   brevo_expediteurs : expéditeurs actifs et crédits SMS du compte relié
//   brevo_regler      : { expediteurEmail, expediteurNom, smsExpediteur }
//   brevo_essai       : { telephone? } e-mail à la personne connectée, SMS
//                       facultatif
//   brevo_retirer     : délier (la clé quitte le coffre)
//
// La clé Brevo n'est jamais renvoyée, journalisée ni gardée hors du coffre :
// l'écran n'en voit que les quatre derniers caractères. Le journal garde
// l'action, le statut, le code et le motif de Brevo, jamais une adresse.
// verify_jwt actif ; la personne est relue par son jeton (getUser), puis ses
// droits par connexions_acces (compte actif, maison dans ses établissements).

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { enTetesCors } from '../_shared/cors.ts';
import { ErreurBrevo, envoyerEmail, envoyerSmsGarde, lireCompte, lireExpediteurs } from '../_shared/brevo.ts';
import { choisirExpediteur, cleFin, nomPropre, verifierCle, verifierReglages } from '../_shared/brevoLogique.js';
import { normaliserMobile, texteSms } from '../_shared/sms.ts';

const URL_SUPABASE = Deno.env.get('SUPABASE_URL')!;
const CLE_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const CLE_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const admin = createClient(URL_SUPABASE, CLE_SERVICE, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const journal = (evenement: string, details: Record<string, unknown>) =>
  console.log(`[connexions] ${evenement} ${JSON.stringify(details)}`);

class Refus extends Error {
  statut: number;
  constructor(statut: number, message: string) { super(message); this.statut = statut; }
}

type Personne = { id: string; email: string | null };
type LigneBrevo = Record<string, unknown> & { etablissement_id: string };

async function lirePersonne(autorisation: string | null): Promise<Personne> {
  if (!autorisation) throw new Refus(401, 'Connectez-vous pour continuer.');
  const client = createClient(URL_SUPABASE, CLE_ANON, {
    global: { headers: { Authorization: autorisation } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data } = await client.auth.getUser();
  const id = data?.user?.id;
  if (!id) throw new Refus(401, 'Connectez-vous pour continuer.');
  return { id, email: data.user?.email ?? null };
}

async function verifierAcces(personne: Personne, etablissementId: string) {
  const { data, error } = await admin.rpc('connexions_acces', { p_uid: personne.id, p_etablissement_id: etablissementId });
  if (error) throw new Refus(500, 'Nous n’avons pas pu lire ces droits.');
  if (!data?.peut) throw new Refus(403, 'Seuls le consultant et le patron de votre établissement ont accès aux connexions.');
  return data as { role: string; nom: string | null };
}

// Erreur d'une fonction de la base : refus de droit, ou message « connexions: ... ».
function refusBase(error: { code?: string; message?: string }): Refus {
  if (error.code === '42501') return new Refus(403, 'Seuls le consultant et le patron de votre établissement ont accès aux connexions.');
  const m = String(error.message || '');
  if (m.startsWith('connexions: ')) return new Refus(400, m === 'connexions: cle Brevo invalide' ? 'Vérifiez votre clé Brevo.' : m.slice(12));
  return new Refus(500, "Nous n’avons pas pu enregistrer vos modifications dans la base de données.");
}

function vueBrevo(l: LigneBrevo | null) {
  if (!l) return null;
  return {
    compteEmail: l.compte_email ?? null,
    compteNom: l.compte_nom ?? null,
    expediteurEmail: l.expediteur_email ?? null,
    expediteurNom: l.expediteur_nom ?? null,
    smsExpediteur: l.sms_expediteur ?? null,
    cleFin: l.cle_fin ?? null,
    statut: l.statut ?? 'actif',
    derniereErreur: l.derniere_erreur ?? null,
    reliePar: l.relie_par_nom ?? null,
    relieAt: l.relie_at ?? null,
    verifieAt: l.verifie_at ?? null,
  };
}

async function lireBrevo(etablissementId: string): Promise<LigneBrevo | null> {
  const { data, error } = await admin.from('connexions_brevo').select('*').eq('etablissement_id', etablissementId).maybeSingle();
  if (error) throw new Refus(500, 'Nous n’avons pas pu lire cette connexion Brevo.');
  return (data as LigneBrevo) ?? null;
}

async function secretBrevo(etablissementId: string): Promise<{ connexion: LigneBrevo; secret: string }> {
  const { data, error } = await admin.rpc('connexion_brevo_pour_envoi', { p_etablissement_id: etablissementId });
  if (error) throw new Refus(500, 'Nous n’avons pas pu lire cette connexion Brevo.');
  if (!data?.secret) throw new Refus(400, "Vous n’avez pas encore relié Brevo à cet établissement.");
  return data as { connexion: LigneBrevo; secret: string };
}

function refusBrevo(action: string, etablissementId: string, e: unknown): Refus {
  if (e instanceof ErreurBrevo) {
    journal('brevo_refus', { action, etablissementId, statut: e.statut, code: e.code, motif: e.motif });
    return new Refus(e.statut === 0 ? 504 : 400, e.message);
  }
  throw e;
}

async function etat(etablissementId: string) {
  // Lightspeed garde sa propre source (pos-oauth, action status), lue par
  // l'écran : elle seule connaît le choix du restaurant en attente.
  const [brevo, terminaux] = await Promise.all([
    lireBrevo(etablissementId),
    admin.from('caisse_tpe_terminaux').select('prestataire').eq('etablissement_id', etablissementId).eq('actif', true),
  ]);
  const compte: Record<string, number> = {};
  for (const t of (terminaux.error ? [] : terminaux.data ?? [])) {
    compte[t.prestataire] = (compte[t.prestataire] || 0) + 1;
  }
  return {
    brevo: vueBrevo(brevo),
    terminaux: Object.entries(compte).map(([prestataire, nombre]) => ({ prestataire, nombre })),
  };
}

async function brevoRelier(personne: Personne, etablissementId: string, corps: Record<string, unknown>) {
  const v = verifierCle(corps.cle);
  if ('erreur' in v) throw new Refus(400, v.erreur as string);
  const cle = v.cle as string;
  let compte, actifs;
  try {
    compte = await lireCompte(cle);
    actifs = await lireExpediteurs(cle);
  } catch (e) {
    throw refusBrevo('brevo_relier', etablissementId, e);
  }
  const ancien = await lireBrevo(etablissementId);
  const expediteur = choisirExpediteur(actifs, ancien?.expediteur_email as string | undefined);
  const nom = nomPropre(ancien?.expediteur_nom) ?? actifs.find((s) => s.email === expediteur)?.nom ?? nomPropre(compte.nom);
  const { data, error } = await admin.rpc('connexion_brevo_poser', {
    p_uid: personne.id,
    p_etablissement_id: etablissementId,
    p_secret: cle,
    p_cle_fin: cleFin(cle),
    p_compte_email: compte.email,
    p_compte_nom: compte.nom,
    p_expediteur_email: expediteur,
    p_expediteur_nom: nom,
  });
  if (error) throw refusBase(error);
  journal('brevo_relie', { etablissementId, expediteurs: actifs.length, remplace: Boolean(ancien) });
  return { brevo: vueBrevo(data as LigneBrevo), expediteurs: actifs, creditsSms: compte.creditsSms };
}

async function brevoExpediteurs(etablissementId: string) {
  const { secret } = await secretBrevo(etablissementId);
  try {
    const [compte, actifs] = await Promise.all([lireCompte(secret), lireExpediteurs(secret)]);
    return { expediteurs: actifs, creditsSms: compte.creditsSms };
  } catch (e) {
    throw refusBrevo('brevo_expediteurs', etablissementId, e);
  }
}

async function brevoRegler(personne: Personne, etablissementId: string, corps: Record<string, unknown>) {
  const { secret } = await secretBrevo(etablissementId);
  let actifs;
  try {
    actifs = await lireExpediteurs(secret);
  } catch (e) {
    throw refusBrevo('brevo_regler', etablissementId, e);
  }
  const r = verifierReglages(corps, actifs);
  if ('erreur' in r) throw new Refus(400, r.erreur as string);
  const { data, error } = await admin.rpc('connexion_brevo_regler', {
    p_uid: personne.id,
    p_etablissement_id: etablissementId,
    p_expediteur_email: r.expediteurEmail,
    p_expediteur_nom: r.expediteurNom,
    p_sms_expediteur: r.smsExpediteur,
  });
  if (error) throw refusBase(error);
  return { brevo: vueBrevo(data as LigneBrevo) };
}

async function brevoEssai(personne: Personne, etablissementId: string, corps: Record<string, unknown>) {
  const { connexion, secret } = await secretBrevo(etablissementId);
  const telephoneBrut = String(corps.telephone ?? '').trim();
  const telephone = telephoneBrut ? normaliserMobile(telephoneBrut) : null;
  if (telephoneBrut && !telephone) throw new Refus(400, 'Saisissez un portable suisse (préfixe 075 à 079) ou un numéro international avec + et l’indicatif.');
  if (telephone && !connexion.sms_expediteur) throw new Refus(400, "Choisissez d’abord le nom affiché sur les SMS.");
  if (!connexion.expediteur_email) throw new Refus(400, "Choisissez d’abord l’adresse d’envoi.");
  if (!personne.email) throw new Refus(400, 'Votre compte n’a pas d’adresse e-mail pour recevoir l’essai.');

  const { data: etab } = await admin.from('etablissements').select('nom').eq('id', etablissementId).maybeSingle();
  const maison = nomPropre(etab?.nom, 80) ?? 'votre maison';
  const nomExpediteur = nomPropre(connexion.expediteur_nom) ?? maison;
  const resultat: { email: { envoye: boolean; erreur?: string }; sms: { envoye: boolean; erreur?: string } | null } = {
    email: { envoye: false },
    sms: null,
  };

  try {
    await envoyerEmail(secret, {
      expediteur: { email: String(connexion.expediteur_email), name: nomExpediteur },
      a: [{ email: personne.email }],
      objet: `Essai d'envoi de ${maison}`,
      html: `<p>Bonjour,</p><p>Cet e-mail d’essai confirme que Brevo envoie bien les messages automatiques de <strong>${echapper(maison)}</strong>.</p><p>Vous pouvez l’effacer.</p>`,
      texte: `Bonjour, cet essai confirme que Brevo envoie les messages automatiques de ${maison}.\n\nVous pouvez supprimer cet e-mail.`,
      etiquettes: ['app-connexions-essai'],
    });
    resultat.email = { envoye: true };
  } catch (e) {
    if (!(e instanceof ErreurBrevo)) throw e;
    journal('brevo_refus', { action: 'essai_email', etablissementId, statut: e.statut, code: e.code, motif: e.motif });
    resultat.email = { envoye: false, erreur: e.message };
  }

  if (telephone) {
    try {
      const r = await envoyerSmsGarde(admin, etablissementId, secret, {
        expediteur: String(connexion.sms_expediteur),
        numero: telephone,
        texte: texteSms(`Vous recevez ce SMS d’essai car Brevo envoie bien les SMS de ${maison}.`),
        etiquette: 'app-connexions-essai',
      });
      resultat.sms = r.envoye ? { envoye: true } : {
        envoye: false,
        erreur: r.raison === 'hors_zone'
          ? 'Les SMS sont réservés aux portables suisses et liechtensteinois.'
          : 'Limite quotidienne atteinte · 3 SMS par numéro, 300 par établissement.',
      };
    } catch (e) {
      if (!(e instanceof ErreurBrevo)) throw e;
      journal('brevo_refus', { action: 'essai_sms', etablissementId, statut: e.statut, code: e.code, motif: e.motif });
      resultat.sms = { envoye: false, erreur: e.message };
    }
  }

  const ok = resultat.email.envoye && (!resultat.sms || resultat.sms.envoye);
  const erreur = resultat.email.erreur ?? resultat.sms?.erreur ?? null;
  await admin.rpc('connexion_brevo_noter', { p_etablissement_id: etablissementId, p_ok: ok, p_erreur: erreur });
  journal('brevo_essai', { etablissementId, email: resultat.email.envoye, sms: resultat.sms?.envoye ?? null });
  return { ...resultat, brevo: vueBrevo(await lireBrevo(etablissementId)) };
}

async function brevoRetirer(personne: Personne, etablissementId: string) {
  const { data, error } = await admin.rpc('connexion_brevo_retirer', { p_uid: personne.id, p_etablissement_id: etablissementId });
  if (error) throw refusBase(error);
  journal('brevo_retire', { etablissementId });
  return { retire: Boolean(data?.retire) };
}

function echapper(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

Deno.serve(async (req) => {
  const cors = enTetesCors(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const repondre = (statut: number, corps: unknown) => new Response(JSON.stringify(corps), {
    status: statut,
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
  if (req.method !== 'POST') return repondre(405, { error: 'Méthode non permise.' });

  try {
    let corps: Record<string, unknown> = {};
    try { corps = (await req.json()) ?? {}; } catch { corps = {}; }
    const personne = await lirePersonne(req.headers.get('Authorization'));
    const etablissementId = typeof corps.etablissementId === 'string' ? corps.etablissementId.trim() : '';
    if (!etablissementId || etablissementId.length > 80) throw new Refus(400, 'Indiquez l’établissement pour continuer.');
    await verifierAcces(personne, etablissementId);

    switch (corps.action) {
      case 'etat': return repondre(200, await etat(etablissementId));
      case 'brevo_relier': return repondre(200, await brevoRelier(personne, etablissementId, corps));
      case 'brevo_expediteurs': return repondre(200, await brevoExpediteurs(etablissementId));
      case 'brevo_regler': return repondre(200, await brevoRegler(personne, etablissementId, corps));
      case 'brevo_essai': return repondre(200, await brevoEssai(personne, etablissementId, corps));
      case 'brevo_retirer': return repondre(200, await brevoRetirer(personne, etablissementId));
      default: return repondre(400, { error: 'Nous n’avons pas reconnu cette action.' });
    }
  } catch (e) {
    if (e instanceof Refus) return repondre(e.statut, { error: e.message });
    journal('erreur', { erreur: (e as Error)?.name || 'Error' });
    return repondre(500, { error: 'Le serveur a rencontré un problème. Réessayez dans un instant.' });
  }
});
