// Taux de TVA datés : lecture pure d'une liste au format du contrat commun
// (lot 1 des devis Groupes), sans réseau ni base.
//
// Un taux : { code, pays, libelle, taux, nature, valableDu, valableAu }
//   nature : 'imposable' | 'exonere' | 'exclu'
//   valableDu et valableAu : 'AAAA-MM-JJ', bornes comprises ; valableAu nul =
//   toujours en vigueur.
// La liste vient de la table tva_taux (service src/services/tva.js). Un
// changement de taux futur est une ligne de plus dans la table, jamais du code.

const JOUR = /^\d{4}-\d{2}-\d{2}$/;

// 'AAAA-MM-JJ' depuis une date ou un horodatage ISO ; '' si illisible.
const jourISO = (valeur) => {
  const jour = String(valeur ?? '').slice(0, 10);
  return JOUR.test(jour) ? jour : '';
};

const valableLe = (t, jour) => {
  const du = jourISO(t.valableDu);
  if (!du || du > jour) return false;
  if (t.valableAu === null || t.valableAu === undefined || t.valableAu === '') return true;
  const au = jourISO(t.valableAu);
  return Boolean(au) && jour <= au;
};

// Le taux du code en vigueur à la date (l'objet du contrat), ou null : code
// inconnu, date illisible, date hors de toute période. Jamais de taux deviné.
// Si deux périodes se recouvrent, la plus récente l'emporte.
export function tauxEnVigueur(liste, code, dateISO) {
  const jour = jourISO(dateISO);
  if (!Array.isArray(liste) || !code || !jour) return null;
  let retenu = null;
  liste.forEach((t) => {
    if (!t || t.code !== code || !valableLe(t, jour)) return;
    if (!retenu || jourISO(t.valableDu) > jourISO(retenu.valableDu)) retenu = t;
  });
  return retenu;
}

// Nature d'un code, quelle que soit la date (elle ne change pas d'une
// période à l'autre) ; null si le code est inconnu.
export function natureDuCode(liste, code) {
  if (!Array.isArray(liste) || !code) return null;
  return liste.find((t) => t && t.code === code)?.nature || null;
}
