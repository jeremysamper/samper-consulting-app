// ─────────────────────────────────────────────────────────────
// Liste à régulariser de l'Inventaire (décision D-24-5 du Lead, P0-B-24).
//
// Un geste fait hors ligne que le serveur n'a pas pris en compte au rejeu
// (inventaire validé entre-temps, accès retiré, inventaire ou produit
// supprimé, comptage plus récent d'une autre personne, refus répétés), ou que
// l'appareil ne peut plus rejouer sans risque (auteur inconnu), quitte la
// file : rejoué, il serait refusé sans fin, ou appliqué au nom d'une autre
// personne. Il est gardé ici, sur l'appareil, pour que la personne le voie et
// recompte si besoin. La base garde de son côté chaque refus jugé, avec son
// motif (journaux hors ligne, P0-B-24 étape 3).
//
// Stockage : localStorage (clé sc_inventaire_regularisation), pas IndexedDB.
// Un nouveau magasin demanderait de monter DB_VERSION, ce qu'un onglet encore
// ouvert sur un ancien bundle bloquerait. Rien ici n'est jamais rejoué : un
// ancien bundle ne lit pas cette clé.
// ─────────────────────────────────────────────────────────────

import { readJson, writeJson } from '../../utils/storage.js';

export const CLE_REGULARISATION = 'sc_inventaire_regularisation';
// Borne de la liste : au-delà, les plus anciens partent. Une liste qui
// grossit sans fin finirait par remplir le stockage de l'appareil.
const MAX_ELEMENTS = 200;

const listeners = new Set();

// Libellés courts de la carte « À régulariser », par motif. Phrases fixes :
// les glossaires les traduisent sans appel IA.
export const MOTIFS = {
  inventaire_valide: 'Inventaire déjà validé',
  droit_absent: "Accès à l'Inventaire retiré",
  inventaire_absent: 'Inventaire supprimé',
  ligne_absente: "Produit retiré de l'inventaire",
  stale: 'Compté plus tard par une autre personne',
  sans_identite: 'Auteur inconnu sur cet appareil',
  abandon: 'Refusé plusieurs fois par le serveur',
};
export const MOTIF_INCONNU = 'Non pris en compte';
export const libelleMotif = (motif) => MOTIFS[motif] || MOTIF_INCONNU;

export const LIBELLES_OPERATION = {
  ajout: "Ajout d'un produit",
  suppression: "Suppression d'un produit",
  maj: "Modification d'un produit",
  annuler_saisie: "Annulation d'une quantité",
};
export const OPERATION_INCONNUE = "Modification d'un produit";

// Annonce faite à la personne au rejeu, une phrase simple par motif.
const GARDEE = " Elle est gardée dans la liste à régulariser de l'Inventaire.";
export const ANNONCES_SAISIE = {
  inventaire_valide: "Une quantité comptée hors ligne n'a pas été prise en compte : l'inventaire était déjà validé." + GARDEE,
  droit_absent: "Une quantité comptée hors ligne n'a pas été prise en compte : votre compte n'a plus accès à l'Inventaire. Prévenez la direction.",
  inventaire_absent: "Une quantité comptée hors ligne n'a pas été prise en compte : l'inventaire n'existe plus." + GARDEE,
  ligne_absente: "Une quantité comptée hors ligne n'a pas été prise en compte : le produit a été retiré de l'inventaire." + GARDEE,
  stale: "Une quantité comptée hors ligne n'a pas été prise en compte : une autre personne a compté ce produit après vous." + GARDEE,
  sans_identite: "Une quantité comptée hors ligne n'a pas été envoyée : l'appareil ne sait pas qui l'a comptée." + GARDEE,
  abandon: "Une quantité comptée hors ligne n'a pas pu être enregistrée après plusieurs essais." + GARDEE,
};
export const ANNONCE_SAISIE_DEFAUT = "Une quantité comptée hors ligne n'a pas été prise en compte." + GARDEE;
export const ANNONCE_MODIF = "Une modification de produit faite hors ligne n'a pas été prise en compte." + GARDEE;
export const ANNONCE_MODIF_DROIT = "Une modification de produit faite hors ligne n'a pas été prise en compte : votre compte n'a plus accès à l'Inventaire. Prévenez la direction.";
export const ANNONCE_PLUSIEURS = "Plusieurs gestes faits hors ligne n'ont pas été pris en compte. Ils sont gardés dans la liste à régulariser de l'Inventaire.";

// Une phrase pour tout un rejeu : une seule annonce, même pour dix refus.
export function annonceRejeu(elements) {
  const liste = Array.isArray(elements) ? elements : [];
  if (!liste.length) return null;
  if (liste.length > 1) return ANNONCE_PLUSIEURS;
  const [e] = liste;
  if (e.type === 'modif') return e.motif === 'droit_absent' ? ANNONCE_MODIF_DROIT : ANNONCE_MODIF;
  return ANNONCES_SAISIE[e.motif] || ANNONCE_SAISIE_DEFAUT;
}

// Refus d'un geste fait en ligne : la personne est devant l'écran, le message
// suffit (pas d'entrée dans la liste). Le produit est nommé, comme les autres
// messages du comptage.
export function messageComptageRefuse(raison, produit, zone = '') {
  const nom = `« ${produit || ''} »${zone ? ` (${zone})` : ''}`;
  if (raison === 'inventaire_valide') return `Quantité non enregistrée pour ${nom} : l'inventaire a été validé entre-temps.`;
  if (raison === 'droit_absent') return `Quantité non enregistrée pour ${nom} : votre compte n'a plus accès à l'Inventaire.`;
  if (raison === 'inventaire_absent') return `Quantité non enregistrée pour ${nom} : l'inventaire n'existe plus.`;
  return `${nom} n'existe plus dans cet inventaire : quantité non enregistrée.`;
}

export const MODIF_REFUSEE = {
  inventaire_valide: "Modification non enregistrée : l'inventaire a été validé entre-temps.",
  droit_absent: "Modification non enregistrée : votre compte n'a plus accès à l'Inventaire.",
};
export const MODIF_REFUSEE_DEFAUT = "Modification non enregistrée : le produit ou l'inventaire a changé entre-temps.";
export const messageModifRefusee = (raison) => MODIF_REFUSEE[raison] || MODIF_REFUSEE_DEFAUT;

// Élément de la liste, tiré d'un élément de la file (même forme que
// queueSaisie et queueModif).
export function elementDepuisFile(item, motif, maintenant = new Date()) {
  const modif = item?.type === 'modif';
  const geste = item?.compteLe || item?.faitLe
    || (Number.isFinite(item?.createdAt) ? new Date(item.createdAt).toISOString() : null);
  return {
    id: String(item?.clientUuid || item?.cle || `${Date.now()}-${Math.random()}`),
    type: modif ? 'modif' : 'saisie',
    motif: motif || 'inconnu',
    inventaireId: item?.inventaireId || null,
    ligneId: item?.ligneId || null,
    zone: item?.zone || '',
    produit: item?.produit || item?.valeurs?.produit || '',
    unite: item?.unite || item?.valeurs?.unite || '',
    stockReel: modif ? null : (item?.stockReel ?? null),
    operation: modif ? (item?.operation || '') : '',
    geste,
    userId: item?.userId || null,
    etablissementId: item?.etablissementId || null,
    gardeLe: maintenant.toISOString(),
  };
}

export function listerRegularisation() {
  const liste = readJson(CLE_REGULARISATION, []);
  return Array.isArray(liste) ? liste.filter((e) => e && e.id) : [];
}

function ecrire(liste) {
  writeJson(CLE_REGULARISATION, liste.slice(-MAX_ELEMENTS));
  listeners.forEach((listener) => {
    try { listener(); } catch { /* abonné défaillant : ignoré */ }
  });
}

// Ajoute sans doublon (même geste = même client_uuid).
export function ajouterRegularisation(elements) {
  const nouveaux = (Array.isArray(elements) ? elements : [elements]).filter((e) => e && e.id);
  if (!nouveaux.length) return listerRegularisation();
  const ids = new Set(nouveaux.map((e) => e.id));
  const liste = [...listerRegularisation().filter((e) => !ids.has(e.id)), ...nouveaux];
  ecrire(liste);
  return liste;
}

export function retirerRegularisation(id) {
  const liste = listerRegularisation().filter((e) => e.id !== id);
  ecrire(liste);
  return liste;
}

// Ce que la personne connectée voit : ses gestes, et ceux dont l'auteur est
// inconnu (n'importe qui sur l'appareil peut les lire et les retirer), dans
// l'établissement ouvert.
export function pourPersonne(liste, { userId, etablissementId } = {}) {
  return (Array.isArray(liste) ? liste : []).filter((e) => (!e.userId || e.userId === userId)
    && (!etablissementId || !e.etablissementId || e.etablissementId === etablissementId));
}

// Abonnement pour l'écran ; un autre onglet qui écrit la liste prévient aussi.
export function abonnerRegularisation(listener) {
  listeners.add(listener);
  const surStockage = (e) => { if (e.key === CLE_REGULARISATION) listener(); };
  if (typeof window !== 'undefined') window.addEventListener('storage', surStockage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', surStockage);
  };
}
