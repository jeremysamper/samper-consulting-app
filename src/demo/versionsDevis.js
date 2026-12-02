// Versions des devis de groupes imitées par la démo (src/demo/fauxSupabase.js).
// Reflet du déclencheur groupe_devis_versionner (migration
// 20261204_devis_versions, lot 5a des devis) :
//   envoi        statut passé à envoye depuis brouillon ou refuse, ou nouvel
//                envoye_le sur un devis déjà envoyé : une version neuve, sauf
//                si le devis est égal à sa dernière version ;
//   acceptation  statut passé à accepte : la dernière version égale au devis
//                passe en accepte, sinon une version neuve accepte ;
//   rien         au refus, à la réouverture d'un devis accepté, ailleurs.
// version_courante = la dernière version si le devis lui est égal (contenu,
// lignes, total), sinon ce numéro plus un, et 1 sans version. La table n'est
// écrite que par le déclencheur : une écriture directe est refusée.
import { memeJson } from './gardesDevis.js';

export const TABLE_VERSIONS = 'groupe_devis_versions';
export const REFUS_VERSIONS = `permission denied for table ${TABLE_VERSIONS}`;

const centimes = (v) => Math.round(Number(v || 0) * 100);
const instantDe = (v) => (v == null ? null : new Date(v).getTime());

/** Le devis a-t-il le contenu, les lignes et le total de cette version ? */
export function egaleAuDevis(version, devis) {
  return Boolean(version)
    && memeJson(version.contenu, devis.contenu)
    && memeJson(version.lignes, devis.lignes)
    && centimes(version.total) === centimes(devis.total);
}

function nouvelleVersion(devis, numero, statut, { id, uid, cree_le }) {
  return {
    id,
    devis_id: devis.id,
    etablissement_id: devis.etablissement_id,
    version: numero,
    statut,
    numero: devis.numero ?? null,
    contenu: devis.contenu ?? null,
    lignes: structuredClone(devis.lignes ?? []),
    total: devis.total,
    cree_le,
    cree_par: uid ?? null,
  };
}

/** Dernière version d'un devis, ou null. */
export function derniereVersion(versions, devisId) {
  return (versions || [])
    .filter((v) => v.devis_id === devisId)
    .reduce((der, v) => (!der || v.version > der.version ? v : der), null);
}

/**
 * Ce que le déclencheur fait d'une écriture de devis. Pur : rend les
 * changements, n'écrit rien.
 * @param {'INSERT'|'UPDATE'} type
 * @param {object} ligne      le devis tel qu'il sera écrit (total déjà posé)
 * @param {object|null} avant le devis en base, null à l'insertion
 * @param {object[]} versions les versions en base
 * @param {{ id?: string, uid?: string|null, maintenant?: string }} contexte
 * @returns {{ versionCourante: number, ajout: object|null, accepter: string|null }}
 *   ajout : la version à écrire ; accepter : l'id de la version qui passe en accepte.
 */
export function figerVersion(type, ligne, avant, versions, { id = null, uid = null, maintenant = new Date().toISOString() } = {}) {
  const contexte = { id, uid, cree_le: maintenant };
  if (type === 'INSERT') {
    const ajout = ['envoye', 'accepte'].includes(ligne.statut) ? nouvelleVersion(ligne, 1, ligne.statut, contexte) : null;
    return { versionCourante: 1, ajout, accepter: null };
  }
  const der = derniereVersion(versions, ligne.id);
  let numero = der ? der.version : 0;
  let egal = egaleAuDevis(der, ligne);
  let ajout = null;
  let accepter = null;
  if (ligne.statut === 'accepte' && avant?.statut !== 'accepte') {
    if (egal) {
      if (der.statut === 'envoye') accepter = der.id;
    } else {
      numero += 1;
      ajout = nouvelleVersion(ligne, numero, 'accepte', contexte);
      egal = true;
    }
  } else {
    const envoi = ligne.statut === 'envoye'
      && (['brouillon', 'refuse'].includes(avant?.statut)
        || (avant?.statut === 'envoye' && ligne.envoye_le != null && instantDe(ligne.envoye_le) !== instantDe(avant.envoye_le)));
    if (envoi && !egal) {
      numero += 1;
      ajout = nouvelleVersion(ligne, numero, 'envoye', contexte);
      egal = true;
    }
  }
  let versionCourante = 1;
  if (numero > 0) versionCourante = egal ? numero : numero + 1;
  return { versionCourante, ajout, accepter };
}

/**
 * Applique figerVersion à la base en mémoire : écrit la version, passe la
 * dernière en accepte, pose version_courante sur la ligne du devis.
 */
export function versionnerDevis(db, type, ligne, avant, contexte) {
  if (!db[TABLE_VERSIONS]) db[TABLE_VERSIONS] = [];
  const { versionCourante, ajout, accepter } = figerVersion(type, ligne, avant, db[TABLE_VERSIONS], contexte);
  if (accepter) {
    const v = db[TABLE_VERSIONS].find((x) => x.id === accepter);
    if (v) v.statut = 'accepte';
  }
  if (ajout) db[TABLE_VERSIONS].push(ajout);
  ligne.version_courante = versionCourante;
}

/**
 * Versions de départ d'un jeu de devis, comme la reprise de la migration :
 * une version 1 par devis envoyé ou accepté, datée de l'envoi ou de
 * l'acceptation, signée de l'acceptation pour un devis accepté.
 */
export function versionsDeDepart(devis) {
  return (devis || [])
    .filter((d) => ['envoye', 'accepte'].includes(d.statut))
    .map((d) => nouvelleVersion(d, 1, d.statut, {
      id: `${d.id}-v1`,
      uid: d.statut === 'accepte' ? d.accepte_par ?? null : null,
      cree_le: d.statut === 'accepte'
        ? d.accepte_le ?? d.envoye_le ?? d.updated_at ?? d.created_at ?? null
        : d.envoye_le ?? d.updated_at ?? d.created_at ?? null,
    }));
}
