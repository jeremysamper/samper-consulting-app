// Démo de l'app : la publication du planning (lot C). La table
// planning_publications dans le faux Supabase, remplie et refusée comme la
// base (migration 20261216_planning_publications.sql) :
//   - planning_publication_preparer : semaine passée refusée (P0001), numéro
//     suivant, auteur et dates, instantané de la semaine, écarts, destinataires
//     et état d'envoi ; annonce sans changement refusée (P0001) ;
//   - RLS : publier pour qui gère le planning dans sa maison, comme
//     shifts_insert (rôles par défaut de user_peut_gerer) ; ni modification ni
//     suppression ;
//   - contrainte planning_publications_semaine_lundi (23514).
// Les refus suivent l'ordre de la base : déclencheur, puis RLS, puis
// contrainte. Instantané, écarts et destinataires viennent du module partagé
// de la fonction notifications : une seule règle, en base, à l'écran et ici.
// Testé dans gardesPlanning.test.mjs.
import {
  ajouterJours, destinatairesPublication, ecartsInstantanes, instantaneSemaine, lundiDe,
} from '../../supabase/functions/notifications/planningPublie.js';

export const TABLE_PUBLICATIONS = 'planning_publications';
// Rôles par défaut de user_peut_gerer('planning', ...) dans la politique.
export const ROLES_PUBLIER = ['consultant', 'patron', 'resp_cuisine', 'gouvernante'];
export const REFUS_SEMAINE_PASSEE = 'Cette semaine est passée. Vous ne pouvez plus publier son planning.';
export const REFUS_SANS_CHANGEMENT = 'Vous n’avez apporté aucun changement depuis la dernière publication de cette semaine.';

const refus = (message, code, hint = null) => Object.assign(new Error(message), { code, hint });
const profilDe = (db, uid) => (db.profiles || []).find((p) => p.id === uid) || null;
const accede = (profil, etab) => Boolean(profil && profil.actif !== false && (profil.etablissement_ids || []).includes(etab));
const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Dernière publication d'une semaine (numéro le plus haut), ou null. */
export function dernierePublication(db, etab, semaine) {
  return (db[TABLE_PUBLICATIONS] || [])
    .filter((p) => p.etablissement_id === etab && p.semaine === semaine)
    .reduce((m, p) => (!m || p.numero > m.numero ? p : m), null);
}

/** Ce que calcule planning_publication_preparer, sans rien écrire. */
export function preparerPublication(db, etab, semaine) {
  const prec = dernierePublication(db, etab, semaine);
  const numero = (prec?.numero || 0) + 1;
  const avant = prec?.instantane || [];
  const apres = instantaneSemaine((db.shifts || []).filter((s) => s.etablissement_id === etab), semaine);
  const ecarts = numero === 1 ? { ajoutes: [], modifies: [], retires: [] } : ecartsInstantanes(avant, apres);
  const destinataires = destinatairesPublication(numero, avant, apres);
  return { numero, instantane: apres, ...ecarts, destinataires, push_etat: destinataires.length ? 'a_envoyer' : 'sans_envoi' };
}

/**
 * Refus de la base avant toute écriture. Rend une erreur (code, et hint pour
 * les refus du déclencheur) ou null.
 * @param {string} aujourdhui  date du jour à Zurich, AAAA-MM-JJ
 */
export function refusPublication(type, nouvelle, { db, uid, aujourdhui }) {
  if (type !== 'INSERT') return refus(`permission denied for table ${TABLE_PUBLICATIONS}`, '42501');
  const etab = nouvelle?.etablissement_id;
  const semaine = String(nouvelle?.semaine ?? '').slice(0, 10);
  if (!DATE_ISO.test(semaine)) return refus(`invalid input syntax for type date: "${nouvelle?.semaine ?? ''}"`, '22007');
  // Déclencheur (avant la RLS) : semaine passée, puis annonce sans changement.
  // Il lit avec les droits de l'appelant : sans accès à la maison, rien.
  if (ajouterJours(semaine, 6) < aujourdhui) return refus(REFUS_SEMAINE_PASSEE, 'P0001', 'planning_publication_semaine_passee');
  const profil = profilDe(db, uid);
  const lit = accede(profil, etab);
  if (lit) {
    const p = preparerPublication(db, etab, semaine);
    if (p.numero > 1 && p.ajoutes.length + p.modifies.length + p.retires.length === 0) {
      return refus(REFUS_SANS_CHANGEMENT, 'P0001', 'planning_publication_sans_changement');
    }
  }
  if (!(lit && ROLES_PUBLIER.includes(profil.role))) {
    return refus(`new row violates row-level security policy for table "${TABLE_PUBLICATIONS}"`, '42501');
  }
  if (lundiDe(semaine) !== semaine) {
    return refus(`new row for relation "${TABLE_PUBLICATIONS}" violates check constraint "planning_publications_semaine_lundi"`, '23514');
  }
  return null;
}

/** Ce que pose le déclencheur : ce que l'écran enverrait de plus est écrasé. */
export function poserPublication(db, ligne, { uid, maintenant, cle }) {
  const p = preparerPublication(db, ligne.etablissement_id, String(ligne.semaine).slice(0, 10));
  delete ligne.updated_at;
  Object.assign(ligne, {
    id: cle,
    numero: p.numero,
    publie_par: uid || null,
    publie_at: maintenant,
    created_at: maintenant,
    push_at: null,
    instantane: p.instantane,
    ajoutes: p.ajoutes,
    modifies: p.modifies,
    retires: p.retires,
    destinataires: p.destinataires,
    push_etat: p.push_etat,
  });
}

/**
 * Publication de départ : la semaine en cours, publiée à publieAt (dix jours
 * avant son lundi dans la démo : moins des deux semaines de la CCNT, le point
 * se voit). Depuis, deux changements : le dernier horaire de la semaine du
 * cuisinier finit plus tard, celui du deuxième cuisinier est ajouté. La
 * semaine suivante n'est pas publiée.
 */
export function publicationsDemo({ shifts, etab, semaine, publieAt, auteur }) {
  const actuel = instantaneSemaine(shifts.filter((s) => s.etablissement_id === etab), semaine);
  const dernierDe = (uid) => [...actuel].reverse().find((l) => l.user_id === uid) || null;
  const modifie = dernierDe('demo-cuisinier');
  const ajoute = dernierDe('demo-cuis-2');
  const instantane = actuel
    .filter((l) => l !== ajoute)
    .map((l) => (l === modifie ? { ...l, fin: l.fin === '21:00' ? '21:30' : '21:00' } : l));
  return [{
    id: 'pub-demo-1',
    etablissement_id: etab,
    semaine,
    numero: 1,
    publie_par: auteur,
    publie_at: publieAt,
    instantane,
    ajoutes: [],
    modifies: [],
    retires: [],
    destinataires: destinatairesPublication(1, [], instantane),
    push_etat: 'envoye',
    push_at: publieAt,
    created_at: publieAt,
  }];
}

// ── Lot D : garder un pointage à vérifier ──────────────────────────────────
// Fonction pointage_garder et déclencheur des colonnes de garde, comme la base
// (contrat du brief du lot D) :
//   - refus par message, dans l'ordre de la base : HORAIRE_INTROUVABLE,
//     DROIT_REFUSE (qui ne peut pas modifier les horaires de la maison),
//     PROPRE_POINTAGE (sa propre ligne), POINTAGE_INCOMPLET ; un horaire déjà
//     gardé est rendu tel quel ;
//   - hors de la fonction, une écriture des colonnes de garde est neutralisée,
//     et tout changement d'heure d'arrivée ou de départ efface la garde.
// Rôles par défaut de user_peut_gerer('planning'), comme la publication.
export const ROLES_GARDER_POINTAGE = ROLES_PUBLIER;

/** Message du refus de pointage_garder, ou null. */
export function refusGarderPointage(db, uid, shift) {
  if (!shift) return 'HORAIRE_INTROUVABLE';
  const profil = profilDe(db, uid);
  if (!(accede(profil, shift.etablissement_id) && ROLES_GARDER_POINTAGE.includes(profil.role))) return 'DROIT_REFUSE';
  if (shift.user_id === uid) return 'PROPRE_POINTAGE';
  if (!shift.pointage_debut || !shift.pointage_fin) return 'POINTAGE_INCOMPLET';
  return null;
}

// Une heure pointée comme la base la compare (colonne time) : « 09:03 », que
// le front renvoie avec la ligne entière, et « 09:03:00 » sont la même heure.
const heureBase = (t) => {
  if (t == null || t === '') return null;
  const s = String(t);
  return /^\d{1,2}:\d{2}$/.test(s) ? `${s.padStart(5, '0')}:00` : s;
};

/** Ce que pose le déclencheur des shifts sur les colonnes de garde. */
export function poserGardePointage(type, ligne, avant) {
  const change = type === 'INSERT' || !avant
    || heureBase(ligne.pointage_debut) !== heureBase(avant.pointage_debut)
    || heureBase(ligne.pointage_fin) !== heureBase(avant.pointage_fin);
  ligne.pointage_garde_par = change ? null : (avant.pointage_garde_par ?? null);
  ligne.pointage_garde_le = change ? null : (avant.pointage_garde_le ?? null);
}
