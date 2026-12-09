// Lot A, A6 : la base refuse une saisie ou une modification dans un inventaire
// validé (réponse `not_applied` avec `raison: 'inventaire_valide'`, migration
// 20261209). La personne le lit en clair, en ligne comme au rejeu de la file,
// et l'écran se recharge. Une base d'avant la migration ne donne pas de
// raison : l'écran garde alors sa phrase d'avant.

export const PHRASE_INVENTAIRE_VALIDE = "Cet inventaire est validé. La quantité n'est pas enregistrée.";
export const PHRASE_INVENTAIRE_VALIDE_MODIF = "Cet inventaire est validé. La modification n'est pas enregistrée.";

export const refusInventaireValide = (reponse) => reponse?.status === 'not_applied' && reponse?.raison === 'inventaire_valide';

// Phrase du refus pour un geste (`type` 'modif' pour une modification du
// produit, une saisie de quantité sinon), null quand la base n'a pas refusé
// pour cette raison.
export function phraseRefusValide(reponse, type) {
  if (!refusInventaireValide(reponse)) return null;
  return type === 'modif' ? PHRASE_INVENTAIRE_VALIDE_MODIF : PHRASE_INVENTAIRE_VALIDE;
}

// Décision B-1 : au rejeu de la file, un refus (inventaire validé, ligne
// absente) ou un `duplicate` fait relire l'inventaire. `duplicate` veut dire
// « déjà reçue », pas « appliquée » : une saisie refusée dont la réponse s'est
// perdue en route revient ainsi, et seule la base sait ce qu'elle a gardé.
export const relireApresRejeu = (reponse) => reponse?.status === 'not_applied' || reponse?.status === 'duplicate';
