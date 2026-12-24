// Ce que pose le déclencheur signalements_avant_ecriture (migration
// 20261224_signalements) : l'auteur, les heures et l'état de départ viennent du
// serveur ; ensuite, seuls le statut et la réponse changent.
const FIGES = ['etablissement_id', 'genre', 'message', 'page', 'bloquant', 'photo_path', 'contexte', 'cree_par', 'cree_le'];

export function poserSignalement(type, ligne, avant, { uid, maintenant }) {
  if (type === 'INSERT') {
    Object.assign(ligne, { cree_par: uid || null, cree_le: maintenant, statut: 'nouveau', reponse: null, traite_par: null, traite_le: null });
    return;
  }
  FIGES.forEach((c) => { ligne[c] = avant[c]; });
  const change = ligne.statut !== avant.statut || (ligne.reponse || null) !== (avant.reponse || null);
  ligne.traite_par = change ? uid || null : avant.traite_par ?? null;
  ligne.traite_le = change ? maintenant : avant.traite_le ?? null;
}
