// Vérification d'une demande (refonte Hôtel, lot 5, H14). Fonction pure,
// reflet de la garde demandes_avant_ecriture : une demande « à vérifier »
// passe « faite » par une autre personne que celle qui a fait le travail, et
// qui l'a créée, ou gère les Demandes, ou gère les Étages pour une demande du
// pôle Étages.

// Gérer les Étages pour vérifier : rôles par défaut de la base (la femme de
// chambre n'y est pas, même avec le droit Modifier d'Étages).
export const ROLES_VERIFICATION_ETAGES = ['consultant', 'patron', 'gouvernante'];

export function peutVerifier(d, { userId = null, gereDemandes = false, gereEtages = false } = {}) {
  if (!d || d.statut !== 'a_verifier' || !userId) return false;
  if (d.faitePar && d.faitePar === userId) return false;
  return d.creePar === userId || gereDemandes || (d.pole === 'etages' && gereEtages);
}
