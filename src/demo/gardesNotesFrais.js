// Ce que pose le déclencheur notes_frais_avant_ecriture (migration
// 20261218_notes_de_frais) : auteur, dates, trace du passage à « traitée ».
// La démo l'imite pour que la liste montre qui a saisi et qui a traité.
export function poserNoteFrais(type, ligne, avant, { uid, maintenant }) {
  if (type === 'INSERT') {
    ligne.cree_par = uid || ligne.cree_par || null;
    ligne.cree_le = maintenant;
    ligne.traite_par = ligne.statut === 'traite' ? uid || null : null;
    ligne.traite_le = ligne.statut === 'traite' ? maintenant : null;
  } else {
    ligne.etablissement_id = avant.etablissement_id;
    ligne.cree_par = avant.cree_par;
    ligne.cree_le = avant.cree_le;
    if (ligne.statut !== avant.statut) {
      ligne.traite_par = ligne.statut === 'traite' ? uid || null : null;
      ligne.traite_le = ligne.statut === 'traite' ? maintenant : null;
    } else {
      ligne.traite_par = avant.traite_par ?? null;
      ligne.traite_le = avant.traite_le ?? null;
    }
  }
  ligne.modifie_le = maintenant;
}
