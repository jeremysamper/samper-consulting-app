// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive publique : règles de comptage des consultations (lot 4).
//
// Une ouverture par chargement de la page, une fiche au plus une fois par plat
// et par chargement. Les événements attendent ici, puis partent par lots de
// 50 au plus (le plafond de carte_compter), chacun avec l'adresse de la carte
// où il a eu lieu. Rien n'est gardé sur l'appareil : un nouveau chargement
// repart de zéro. Pur : la page décide quand envoyer, l'envoi ne retarde rien.
// ─────────────────────────────────────────────────────────────────────────────

export const PLAFOND_LOT = 50;

export function creerCompteur() {
  let ouvert = false;
  const fiches = new Set();
  let attente = [];

  return {
    // Rend vrai quand l'événement est retenu.
    ouverture(adresse) {
      if (ouvert || !adresse) return false;
      ouvert = true;
      attente.push({ adresse, evenement: { type: 'ouverture' } });
      return true;
    },
    fiche(adresse, platId) {
      if (!adresse || !platId || fiches.has(platId)) return false;
      fiches.add(platId);
      attente.push({ adresse, evenement: { type: 'fiche', plat: String(platId) } });
      return true;
    },
    // Les lots à envoyer, puis la file vide : [{ adresse, evenements }].
    prendre() {
      const lots = [];
      for (const { adresse, evenement } of attente) {
        let lot = lots.find((l) => l.adresse === adresse && l.evenements.length < PLAFOND_LOT);
        if (!lot) {
          lot = { adresse, evenements: [] };
          lots.push(lot);
        }
        lot.evenements.push(evenement);
      }
      attente = [];
      return lots;
    },
    get enAttente() {
      return attente.length;
    },
  };
}
