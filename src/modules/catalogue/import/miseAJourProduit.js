// Un fichier de fournisseur met à jour un produit déjà au catalogue : ce qu'il
// apporte remplace, ce qu'il ne dit pas reste. Il ne connaît jamais les
// allergènes, les notes ni la sous-catégorie saisis par la maison.
import { tokenize } from '../../../services/recipeProductMatching.js';

// Deux fournisseurs donnent parfois le même numéro à deux articles : un numéro ne
// désigne le produit que si les deux noms ont au moins un mot en commun.
export function memeReference(nomImporte, existant) {
  const mots = new Set(tokenize(nomImporte));
  return tokenize(existant?.nom).some(t => mots.has(t));
}

// Ce qui s'envoie à la base pour mettre à jour `existant`. Une clé absente n'est
// pas écrite (upsertProduit). Le prix et son unité vont ensemble : sans prix lu,
// ou si la maison a verrouillé le sien, les deux restent ceux du catalogue.
export function miseAJourProduit(importe, existant) {
  const suite = { ...importe, id: existant.id };
  ['conditionnement', 'referenceFourn', 'fournisseurId'].forEach(cle => { if (!suite[cle]) delete suite[cle]; });
  if (!suite.categorie || suite.categorie === 'Autres') suite.categorie = existant.categorie || 'Autres';
  if (existant.prixVerrouille || !(Number(suite.prixUnitaire) > 0)) {
    suite.uniteRef = existant.uniteRef;
    suite.prixUnitaireManuel = existant.prixUnitaireManuel ?? null;
  }
  return suite;
}
