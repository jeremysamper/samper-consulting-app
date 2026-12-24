import { supabase } from '../../../services/supabase.js';
import { generateUuid, withTimeout } from '../../../services/offline/offlineNet.js';
import { normaliserFile, suiteDuRejeu } from './borneLogique.js';
import { CLE_FILE, lire } from './borneAppareil.js';

export { borneAuLancement, borneDeCetAppareil, oublierBorne, retenirBorne, revenirALaBorne, sortirDeLaBorne } from './borneAppareil.js';

// ─────────────────────────────────────────────────────────────────────────────
// Badgeuse : ce que l'appareil garde et ce qu'il demande à la base.
//
// Ce que l'appareil garde : le jeton remis à la déclaration (64 caractères
// hexadécimaux, 256 bits tirés par la base), avec le nom de la borne et de
// l'établissement pour l'affichage. La base n'a que son empreinte.
// Ce que le serveur exige à chaque appel : ce jeton (actions borne_personnes et
// pointer de la fonction connexion-pin), jamais un nom ni un identifiant
// lisible. Le code tapé est le code PIN de la personne : la fonction seule sait
// le vérifier.
// Qui révoque : la direction, dans Réglages > Planning > Pointage.
//
// La borne n'a pas de session : à l'ouverture, une session restée sur
// l'appareil est fermée, et la sortie de la borne mène à la connexion.
// ─────────────────────────────────────────────────────────────────────────────

// Aucune session personnelle sur une borne. La déconnexion attend les
// abonnés à l'authentification (ceux de l'app, quand elle est montée) :
// l'attente est bornée à 2 secondes, la borne refermera la session à son
// ouverture de toute façon.
export async function fermerSessionLocale() {
  try {
    await Promise.race([
      supabase.auth.signOut({ scope: 'local' }),
      new Promise((ok) => { setTimeout(ok, 2000); }),
    ]);
  } catch (err) { console.warn('[borne] fermeture de session', err); }
}

// ── Appels à la base ─────────────────────────────────────────────────────────

// Le serveur n'a pas pu répondre (panne, connexion par code coupée) : le geste
// n'est pas refusé, il attend.
class ServeurIndisponible extends Error {}

async function appelFonction(corps) {
  const { data, error } = await withTimeout(supabase.functions.invoke('connexion-pin', { body: corps }));
  let r = data;
  if (error) {
    // Pas de réponse : réseau. Sinon, la réponse utile est dans le corps.
    if (typeof error.context?.json !== 'function') throw new Error('réseau');
    r = await error.context.json().catch(() => null);
  }
  if (r && (r.ok === true || typeof r.raison === 'string')) return r;
  if (r?.erreur === 'REQUETE_INVALIDE') return { ok: false, raison: 'erreur' };
  throw new ServeurIndisponible(r?.erreur || 'réponse illisible');
}

// { ok, nom, etablissement_id, etablissement_nom, personnes } ou un refus
// (borne_inconnue, revoquee).
export const etatDeLaBorne = (jeton) => appelFonction({ action: 'borne_personnes', jeton_borne: jeton });

const appelBorne = (jeton, userId, code, clientUuid, eventAt = null) => appelFonction({
  action: 'pointer', jeton_borne: jeton, user_id: userId, pin: code, client_uuid: clientUuid, ...(eventAt ? { event_at: eventAt } : {}),
});

// File hors ligne : codes tapés sans réseau, rejoués dans l'ordre du geste.
// Elle garde les codes sur la borne le temps du rejeu (le serveur n'a que leurs
// empreintes et doit les vérifier), 24 heures au plus : au-delà, la base
// refuserait le rejeu. Un code seul n'ouvre rien : il faut en plus un appareil
// de l'établissement.
export const fileDeLaBorne = () => normaliserFile(lire(window.localStorage, CLE_FILE));
const ecrireFile = (file) => window.localStorage.setItem(CLE_FILE, JSON.stringify(file));

// Pointe en ligne ; réseau coupé ou trop lent : le code part en file, avec
// l'heure du geste, et la réponse dit « gardé sur la borne ». Un refus de la
// base (code faux, attente) revient tel quel.
export async function pointerALaBorne(jeton, userId, code) {
  const clientUuid = generateUuid();
  const horsLigne = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (!horsLigne) {
    try {
      // La file part d'abord, et le pointage ne part en ligne qu'une file
      // vide : la base refuse un rejeu plus ancien qu'un pointage en ligne.
      // Réseau tombé pendant le rejeu : ce geste rejoint la file, derrière.
      if (fileDeLaBorne().length) {
        const suite = await rejouerFile(jeton);
        if (suite === 'attendre') return { ok: false, raison: 'attente' };
        if (suite === 'oublier') return { ok: false, raison: 'revoquee' };
      }
      if (!fileDeLaBorne().length) return await appelBorne(jeton, userId, code, clientUuid);
    } catch (err) {
      console.warn('[borne] pointage gardé', err?.message || err);
    }
  }
  ecrireFile([...fileDeLaBorne(), { clientUuid, userId, code, eventAt: new Date().toISOString() }]);
  return { ok: false, raison: 'hors_ligne' };
}

let rejeuEnCours = null;

// Rejoue la file. Rend 'oublier' quand la base ne reconnaît plus la borne.
// Un appel pendant un rejeu reçoit le même rejeu : le pointage qui suit part
// après lui (la base refuse un rejeu plus ancien qu'un appel en ligne).
export function rejouerFile(jeton) {
  if (!rejeuEnCours) rejeuEnCours = rejouer(jeton).finally(() => { rejeuEnCours = null; });
  return rejeuEnCours;
}

// Réseau coupé : on s'arrête. Panne du serveur sur une entrée : elle reste, les
// suivantes passent (une entrée seule en échec ne bloque pas la borne).
async function rejouer(jeton) {
  let restent = false;
  for (const e of fileDeLaBorne()) {
    let r;
    try {
      r = await appelBorne(jeton, e.userId, e.code, e.clientUuid, e.eventAt);
    } catch (err) {
      if (!(err instanceof ServeurIndisponible)) return 'reseau';
      restent = true;
      continue;
    }
    const suite = suiteDuRejeu(r);
    if (suite === 'attendre') return 'attendre';
    if (suite === 'oublier') return 'oublier';
    ecrireFile(fileDeLaBorne().filter((x) => x.clientUuid !== e.clientUuid));
  }
  return restent ? 'reseau' : 'vide';
}

// ── Réglages (direction) ─────────────────────────────────────────────────────

export async function declarerBorne(etablissementId, nom) {
  const { data, error } = await supabase.rpc('borne_declarer', { p_etablissement_id: etablissementId, p_nom: nom });
  if (error) throw error;
  return data;
}

export async function revoquerBorne(id) {
  const { error } = await supabase.rpc('borne_revoquer', { p_borne_id: id });
  if (error) throw error;
}

// Les bornes, avec leurs codes faux des dernières 24 heures (journal lu par
// la direction seule) : un nombre qui monte dit qu'on essaie des codes.
export async function listerBornes(etablissementId) {
  const depuis = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [bornes, faux] = await Promise.all([
    supabase.from('bornes_pointage')
      .select('id, nom, creee_le, revoquee_le, dernier_usage_le')
      .eq('etablissement_id', etablissementId)
      .order('creee_le', { ascending: true }),
    supabase.from('bornes_pointage_essais')
      .select('borne_id')
      .eq('etablissement_id', etablissementId)
      .eq('resultat', 'code_faux')
      .gte('created_at', depuis),
  ]);
  if (bornes.error) throw bornes.error;
  const parBorne = new Map();
  (faux.data || []).forEach((e) => parBorne.set(e.borne_id, (parBorne.get(e.borne_id) || 0) + 1));
  return (bornes.data || []).map((b) => ({ ...b, codesFaux24h: parBorne.get(b.id) || 0 }));
}
