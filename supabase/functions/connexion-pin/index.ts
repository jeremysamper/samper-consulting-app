// SAMPER CONSULTING - Edge Function connexion-pin : mode PIN des tablettes
// partagées (lot 8 révisé, architecture validée par Jérémy le 10.12.2026).
//
// Un appareil s'ouvre avec l'identifiant et le mot de passe de l'établissement
// (action ouvrir, 24.12.2026 ; avant, RPC poste_verrouiller par un responsable)
// et garde un jeton de poste de 256 bits. Chacun y entre par son prénom et son
// PIN : la fonction vérifie le poste et le PIN, puis émet
// une vraie session Supabase de la personne. generateLink (type magiclink)
// n'envoie aucun e-mail ; la fonction rend le token_hash et le client fait
// verifyOtp lui-même (la limite de débit de GoTrue porte alors sur l'adresse
// de la maison). confirmer pose ensuite not_after à 4 h, heure de Zurich.
//
// Le même PIN pointe à la borne (24.12.2026) : la borne déclarée garde son
// propre jeton, la personne choisit son prénom puis tape son PIN. Aucune
// session n'est ouverte : la base enregistre l'arrivée ou le départ.
//
// POST JSON { action, ... } ; réponse { ok: true, ... } ou { ok: false, erreur }.
//   ouvrir      { identifiant, mot_de_passe, nom } jeton, poste { id, nom, ... }
//   personnes   { jeton_poste }                  poste, personnes [{ id, prenom, initiale, a_un_pin }]
//   entrer      { jeton_poste, user_id, pin }    token_hash
//   inscrire    { jeton_poste, code, pin }       token_hash
//   confirmer   { jeton_poste }, Authorization   expire_le
//   changer_pin { nouveau_pin }, Authorization   rien ; pose aussi un premier PIN
//   borne_personnes { jeton_borne }              nom, etablissement_nom, personnes
//   pointer     { jeton_borne, user_id, pin, client_uuid, event_at? }
//                                                raison, type, heure, prenom, nom
// Les deux actions de la borne rendent leurs refus dans raison, comme
// l'ancienne pointer_borne : code_faux, sans_code, bloque, attente, revoquee...
// Statut 200 pour toute réponse { ok }, refus compris. 400 REQUETE_INVALIDE
// (corps, action ou champ mal formé), 405 hors POST, 500 ERREUR_SERVEUR.
// PIN_ETEINT, REQUETE_INVALIDE et ERREUR_SERVEUR valent pour toute action.
//
// verify_jwt désactivé : la tablette est anonyme tant que personne n'est
// entré. Déployer avec --no-verify-jwt. Secrets :
//   PIN_ACTIF         interrupteur général (1, true, oui, on) ; éteint, toute
//                     action rend PIN_ETEINT
//   PIN_POIVRE        poivre du HMAC-SHA256 des PIN, 32 caractères au moins
//                     (sinon PIN_ETEINT) ; le changer rend tous les PIN faux,
//                     chacun repasse alors par un code d'invitation
//   PIN_ORIGINES_SUP  facultatif : origines exactes séparées par des virgules
//                     (préversion, pour l'essai sur l'iPad)
// Les tables du mode PIN ne se lisent que par les fonctions mode_pin_* de la
// base (migrations 20261210b_mode_pin.sql et 20261224_code_pin_unique.sql),
// exécutables par service_role seul ;
// le compte de l'établissement, par etablissement_acces_ouvrir (migration
// 20261224_etablissement_acces.sql), qui compte aussi les refus.
// Journal sans secret : ni PIN, ni code, ni jeton, ni mot de passe, ni
// identifiant, ni adresse.

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import {
  RE_ID, RE_JETON, RE_PIN, RE_UUID, chargeJwt, egalTempsConstant, hex, interrupteurActif, heureDuGeste,
  jetonPorteur, jetonPosteNeuf, methodesJwt, normaliserCode, originesAdmises, pinEvident, poivreValable, reseauDe,
} from './logique.js';

type Corps = Record<string, unknown>;
type Reponse = { ok: boolean; erreur?: string; [cle: string]: unknown };

const TAILLE_MAX = 4096;
const encodeur = new TextEncoder();

class ErreurServeur extends Error {}
class RequeteInvalide extends Error {}

const journal = (evenement: string, details: Record<string, unknown>) =>
  console.log(`[connexion-pin] ${evenement} ${JSON.stringify(details)}`);

let clientAdmin: SupabaseClient | null = null;
function admin(): SupabaseClient {
  if (!clientAdmin) {
    clientAdmin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return clientAdmin;
}

function enTetes(req: Request): Record<string, string> {
  const origine = req.headers.get('Origin') ?? '';
  const admises = originesAdmises(Deno.env.get('PIN_ORIGINES_SUP'));
  return {
    ...(admises.includes(origine) ? { 'Access-Control-Allow-Origin': origine } : {}),
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
}

const repondre = (req: Request, statut: number, corps: Reponse) =>
  new Response(JSON.stringify(corps), { status: statut, headers: enTetes(req) });

async function sha256(texte: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', encodeur.encode(texte)));
}

let cleHmac: { poivre: string; cle: Promise<CryptoKey> } | null = null;
async function empreintePin(poivre: string, userId: string, pin: string): Promise<string> {
  if (!cleHmac || cleHmac.poivre !== poivre) {
    cleHmac = {
      poivre,
      cle: crypto.subtle.importKey('raw', encodeur.encode(poivre), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
    };
  }
  return hex(await crypto.subtle.sign('HMAC', await cleHmac.cle, encodeur.encode(`${userId}:${pin}`)));
}

async function rpc(nom: string, args: Record<string, unknown>): Promise<Reponse> {
  const { data, error } = await admin().rpc(nom, args);
  if (error || !data || typeof data !== 'object') {
    throw new ErreurServeur(`${nom} : ${error?.code ?? ''} ${error?.message ?? 'Nous n’avons reçu aucune réponse.'}`);
  }
  return data as Reponse;
}

// Lien de connexion sans e-mail : seul le token_hash quitte la fonction.
async function lien(email: string): Promise<string> {
  const { data, error } = await admin().auth.admin.generateLink({ type: 'magiclink', email });
  const hash = data?.properties?.hashed_token;
  if (error || !hash) throw new ErreurServeur(`generateLink : ${error?.status ?? ''} ${error?.code ?? ''}`);
  return hash;
}

function texte(corps: Corps, champ: string, motif: RegExp): string {
  const v = corps[champ];
  if (typeof v !== 'string' || !motif.test(v)) throw new RequeteInvalide(champ);
  return v;
}

function texteLibre(corps: Corps, champ: string, max: number): string {
  const v = corps[champ];
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new RequeteInvalide(champ);
  return v;
}

// Personne et session du jeton d'accès : GoTrue le vérifie (signature, compte,
// session encore ouverte), puis on lit session_id et amr dans sa charge.
async function sessionAppelante(req: Request) {
  const jwt = jetonPorteur(req.headers.get('Authorization'));
  if (!jwt) return null;
  const { data, error } = await admin().auth.getUser(jwt);
  const userId = data?.user?.id;
  const charge = chargeJwt(jwt);
  const sessionId = typeof charge?.session_id === 'string' ? charge.session_id : null;
  if (error || !userId || !sessionId || charge?.sub !== userId) return null;
  return { userId, sessionId, methodes: methodesJwt(charge) };
}

// Réseau du visiteur, d'après l'adresse posée par la passerelle (comme
// spa-mailer). La base n'en reçoit que l'empreinte, pour compter les refus.
// Sans elle, le plafond par identifiant reste.
async function empreinteAdresse(req: Request, poivre: string): Promise<string | null> {
  const reseau = reseauDe(req.headers.get('cf-connecting-ip'));
  return reseau ? sha256(`${reseau}:${poivre}`) : null;
}

// Compte de l'établissement : la base vérifie l'identifiant et le mot de passe
// et compte les refus. Le jeton naît ici et ne va qu'à l'appareil ; la base
// n'en reçoit que l'empreinte.
async function ouvrir(req: Request, corps: Corps, poivre: string): Promise<Reponse> {
  const identifiant = texteLibre(corps, 'identifiant', 100);
  const motDePasse = texteLibre(corps, 'mot_de_passe', 200);
  const jeton = jetonPosteNeuf();
  const r = await rpc('etablissement_acces_ouvrir', {
    p_identifiant: identifiant,
    p_mot_de_passe: motDePasse,
    p_ip_empreinte: await empreinteAdresse(req, poivre),
    p_jeton_empreinte: await sha256(jeton),
    p_nom: typeof corps.nom === 'string' ? corps.nom.slice(0, 60) : null,
  });
  return r.ok ? { ...r, jeton } : r;
}

async function personnes(corps: Corps): Promise<Reponse> {
  const jeton = texte(corps, 'jeton_poste', RE_JETON);
  return rpc('mode_pin_personnes', { p_jeton_empreinte: await sha256(jeton) });
}

async function entrer(corps: Corps, poivre: string): Promise<Reponse> {
  const jeton = texte(corps, 'jeton_poste', RE_JETON);
  const userId = texte(corps, 'user_id', RE_ID);
  const pin = texte(corps, 'pin', RE_PIN);
  // Compteurs d'abord : l'essai est compté comme un échec avant la comparaison.
  const essai = await rpc('mode_pin_tentative', { p_jeton_empreinte: await sha256(jeton), p_user_id: userId });
  if (!essai.ok) return essai;
  const juste = egalTempsConstant(await empreintePin(poivre, userId, pin), String(essai.empreinte ?? ''));
  if (!juste) return essai.si_echec as Reponse;
  const emission = await rpc('mode_pin_emettre', { p_tentative_id: essai.tentative_id });
  if (emission.erreur === 'ERREUR_SERVEUR') throw new ErreurServeur('mode_pin_emettre : essai introuvable');
  if (!emission.ok) return { ok: false, erreur: emission.erreur };
  return { ok: true, token_hash: await lien(String(emission.email)) };
}

async function inscrire(corps: Corps, poivre: string): Promise<Reponse> {
  const jeton = texte(corps, 'jeton_poste', RE_JETON);
  const pin = texte(corps, 'pin', RE_PIN);
  if (typeof corps.code !== 'string' || corps.code.length > 32) throw new RequeteInvalide('code');
  const code = normaliserCode(corps.code);
  const empreinteJeton = await sha256(jeton);
  // Un code mal formé passe quand même par la base : il n'y trouve rien et
  // compte comme un échec du poste, comme un code inconnu.
  const invitation = await rpc('mode_pin_inscription', {
    p_jeton_empreinte: empreinteJeton, p_code_empreinte: await sha256(code),
  });
  if (!invitation.ok) return invitation;
  if (pinEvident(pin)) return { ok: false, erreur: 'PIN_REFUSE' };
  const userId = String(invitation.user_id);
  const pose = await rpc('mode_pin_inscrire', {
    p_jeton_empreinte: empreinteJeton,
    p_invitation_id: invitation.invitation_id,
    p_user_id: userId,
    p_empreinte: await empreintePin(poivre, userId, pin),
  });
  if (!pose.ok) return { ok: false, erreur: pose.erreur };
  return { ok: true, token_hash: await lien(String(pose.email)) };
}

async function confirmer(req: Request, corps: Corps): Promise<Reponse> {
  const jeton = texte(corps, 'jeton_poste', RE_JETON);
  const session = await sessionAppelante(req);
  if (!session) return { ok: false, erreur: 'SESSION_INCONNUE' };
  return rpc('mode_pin_confirmer', {
    p_jeton_empreinte: await sha256(jeton), p_session_id: session.sessionId, p_user_id: session.userId,
  });
}

async function changerPin(req: Request, corps: Corps, poivre: string): Promise<Reponse> {
  const pin = texte(corps, 'nouveau_pin', RE_PIN);
  const session = await sessionAppelante(req);
  if (!session) return { ok: false, erreur: 'SESSION_INCONNUE' };
  // Première lecture dans le jeton (méthode password) ; la base relit la
  // session elle-même avant d'écrire.
  if (!session.methodes.includes('password')) return { ok: false, erreur: 'SESSION_PIN' };
  if (pinEvident(pin)) return { ok: false, erreur: 'PIN_REFUSE' };
  const r = await rpc('mode_pin_changer', {
    p_user_id: session.userId, p_session_id: session.sessionId,
    p_empreinte: await empreintePin(poivre, session.userId, pin),
  });
  return r.ok ? { ok: true } : { ok: false, erreur: r.erreur };
}

async function bornePersonnes(corps: Corps): Promise<Reponse> {
  const jeton = texte(corps, 'jeton_borne', RE_JETON);
  return rpc('mode_pin_borne_personnes', { p_jeton_empreinte: await sha256(jeton) });
}

// Un pointage : l'essai est compté comme un code faux avant la comparaison,
// puis devient l'arrivée ou le départ. event_at : heure du geste d'un pointage
// gardé sans réseau ; la base juge de sa validité.
async function pointer(corps: Corps, poivre: string): Promise<Reponse> {
  const jeton = texte(corps, 'jeton_borne', RE_JETON);
  const userId = texte(corps, 'user_id', RE_ID);
  const pin = texte(corps, 'pin', RE_PIN);
  const clientUuid = texte(corps, 'client_uuid', RE_UUID);
  const geste = heureDuGeste(corps.event_at);
  if (geste === undefined) throw new RequeteInvalide('event_at');
  const essai = await rpc('mode_pin_borne_tentative', {
    p_jeton_empreinte: await sha256(jeton), p_user_id: userId, p_client_uuid: clientUuid, p_event_at: geste,
  });
  // Refus, ou pointage déjà enregistré (doublon) : rien à comparer.
  if (!essai.ok || essai.doublon) return essai;
  const juste = egalTempsConstant(await empreintePin(poivre, userId, pin), String(essai.empreinte ?? ''));
  if (!juste) return essai.si_echec as Reponse;
  return rpc('mode_pin_borne_pointer', { p_tentative_id: essai.tentative_id, p_client_uuid: clientUuid });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: enTetes(req) });
  if (req.method !== 'POST') return repondre(req, 405, { ok: false, erreur: 'REQUETE_INVALIDE' });

  const debut = Date.now();
  let action = '';
  try {
    const poivre = Deno.env.get('PIN_POIVRE') ?? '';
    if (!interrupteurActif(Deno.env.get('PIN_ACTIF')) || !poivreValable(poivre)) {
      if (interrupteurActif(Deno.env.get('PIN_ACTIF'))) journal('poivre_absent', {});
      return repondre(req, 200, { ok: false, erreur: 'PIN_ETEINT' });
    }

    const brut = await req.text();
    if (brut.length > TAILLE_MAX) throw new RequeteInvalide('taille');
    let corps: Corps;
    try {
      corps = JSON.parse(brut);
    } catch {
      throw new RequeteInvalide('json');
    }
    if (!corps || typeof corps !== 'object' || Array.isArray(corps)) throw new RequeteInvalide('corps');
    action = typeof corps.action === 'string' ? corps.action : '';

    let reponse: Reponse;
    switch (action) {
      case 'ouvrir': reponse = await ouvrir(req, corps, poivre); break;
      case 'personnes': reponse = await personnes(corps); break;
      case 'entrer': reponse = await entrer(corps, poivre); break;
      case 'inscrire': reponse = await inscrire(corps, poivre); break;
      case 'confirmer': reponse = await confirmer(req, corps); break;
      case 'changer_pin': reponse = await changerPin(req, corps, poivre); break;
      case 'borne_personnes': reponse = await bornePersonnes(corps); break;
      case 'pointer': reponse = await pointer(corps, poivre); break;
      default: throw new RequeteInvalide('action');
    }
    journal('reponse', { action, ok: reponse.ok, erreur: reponse.erreur ?? (reponse.ok ? null : reponse.raison ?? null), ms: Date.now() - debut });
    return repondre(req, 200, reponse);
  } catch (e) {
    if (e instanceof RequeteInvalide) {
      journal('requete_invalide', { action, champ: e.message });
      return repondre(req, 400, { ok: false, erreur: 'REQUETE_INVALIDE' });
    }
    journal('erreur_serveur', { action, detail: e instanceof ErreurServeur ? e.message : 'exception', ms: Date.now() - debut });
    return repondre(req, 500, { ok: false, erreur: 'ERREUR_SERVEUR' });
  }
});
