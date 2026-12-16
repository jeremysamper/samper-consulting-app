// ─────────────────────────────────────────────────────────────────────────────
// Carte digitale, lot 2 : statut d'une version, lu sur sa date (contrat C-4).
//
// Aucun statut n'est stocké. Par maison :
//   - sans date de mise en ligne : brouillon ;
//   - date à venir : programmee ;
//   - la plus récente des dates passées : publiee ;
//   - les autres dates passées : archivee.
// La vue cartes_digitales_versions dit la même chose côté base ; cette règle
// sert la démo et l'écran, qui la rejoue quand l'heure d'une version
// programmée passe (sans relire la base).
//
// Util pur, testé par statuts.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────

export const STATUTS = ['brouillon', 'programmee', 'publiee', 'archivee'];
export const LIBELLES_STATUTS = { brouillon: 'Brouillon', programmee: 'Programmée', publiee: 'En ligne', archivee: 'Archivée' };

const instant = (v) => {
  if (v == null || v === '') return null;
  const t = v instanceof Date ? v.getTime() : new Date(v).getTime();
  return Number.isNaN(t) ? null : t;
};

// Rend une copie des versions, chacune avec son `statut`, dans l'ordre reçu.
// maintenant : Date, horodatage ISO ou millisecondes.
export function statutsDesVersions(versions, maintenant) {
  const t0 = instant(maintenant);
  const liste = (versions || []).filter(Boolean);
  // La plus récente des dates passées, maison par maison.
  const enLigne = new Map();
  liste.forEach((v) => {
    const t = instant(v.mise_en_ligne_le);
    if (t === null || t0 === null || t > t0) return;
    const cle = v.etablissement_id ?? '';
    const cour = enLigne.get(cle);
    if (!cour || t > cour.t) enLigne.set(cle, { t, id: v.id });
  });
  return liste.map((v) => {
    const t = instant(v.mise_en_ligne_le);
    let statut = 'brouillon';
    if (t !== null) {
      if (t0 === null || t > t0) statut = 'programmee';
      else statut = enLigne.get(v.etablissement_id ?? '')?.id === v.id ? 'publiee' : 'archivee';
    }
    return { ...v, statut };
  });
}

// La version en ligne d'une liste (après statutsDesVersions), ou null.
export const versionEnLigne = (versions) => (versions || []).find((v) => v.statut === 'publiee') || null;

// Prochain instant (ms) où un statut change : la plus proche des dates à
// venir. null s'il n'y en a pas. L'écran s'y rend pour rejouer la règle.
export function prochainChangement(versions, maintenant) {
  const t0 = instant(maintenant);
  if (t0 === null) return null;
  let prochain = null;
  (versions || []).forEach((v) => {
    const t = instant(v.mise_en_ligne_le);
    if (t !== null && t > t0 && (prochain === null || t < prochain)) prochain = t;
  });
  return prochain;
}

// Ordre de la liste des versions : programmées (la plus proche d'abord), en
// ligne, brouillons (le plus récemment modifié d'abord), archivées (la plus
// récente d'abord).
const RANG = { programmee: 0, publiee: 1, brouillon: 2, archivee: 3 };
export function trierVersions(versions) {
  return [...(versions || [])].sort((a, b) => {
    const r = (RANG[a.statut] ?? 9) - (RANG[b.statut] ?? 9);
    if (r) return r;
    const ta = instant(a.mise_en_ligne_le);
    const tb = instant(b.mise_en_ligne_le);
    if (a.statut === 'programmee') return ta - tb;
    if (a.statut === 'archivee') return tb - ta;
    return (instant(b.modifie_le) ?? 0) - (instant(a.modifie_le) ?? 0);
  });
}

// Gestes permis par le statut (la base les tient par son déclencheur) :
// modifier un brouillon ou une version programmée, supprimer un brouillon,
// déprogrammer une version programmée, restaurer une archive.
export const gestesDuStatut = (statut) => ({
  modifier: statut === 'brouillon' || statut === 'programmee',
  publier: statut === 'brouillon' || statut === 'programmee',
  programmer: statut === 'brouillon' || statut === 'programmee',
  deprogrammer: statut === 'programmee',
  supprimer: statut === 'brouillon',
  restaurer: statut === 'archivee',
  dupliquer: true,
});
