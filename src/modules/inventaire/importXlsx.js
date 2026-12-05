// Import d'un classeur Excel dans l'Inventaire (B1-QA, I-9).
//
// Un classeur simple (une feuille de produits) fusionne ses lignes dans
// l'inventaire choisi : impossible s'il est validé, car un inventaire validé
// est figé (l'écran et la base le refusent). L'écran le dit donc avant
// d'ouvrir le sélecteur de fichier, au lieu de refuser après le choix.
// Un classeur Samper (feuilles Sec, Positif et Négatif) crée toujours un
// inventaire neuf : il reste permis.
//
// format : 'fusion' (entrée « Importer un classeur XLSX », le format du
// fichier n'est pas encore connu) ou 'multi-feuilles' (classeur Samper).
// Rend 'message' (fenêtre « Inventaire validé ») ou 'selecteur'.
export const FORMATS_IMPORT_XLSX = ['fusion', 'multi-feuilles'];

export function choixImportXlsx({ estValide = false, format = 'fusion' } = {}) {
  return estValide && format !== 'multi-feuilles' ? 'message' : 'selecteur';
}
