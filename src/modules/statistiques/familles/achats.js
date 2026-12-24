// Famille Achats du catalogue des Statistiques : chaque mesure lit un chiffre
// rendu par depensesParTranche (analysesAchats.js), par la règle des Analyses
// des dépenses (facture non exclue ; total hors TVA, à défaut TVA comprise, à
// défaut somme des lignes lues ; date de facture). Sans React ni service.
//
// Une tranche sans facture chiffrée vaut « n/a », jamais 0.

import { depensesParTranche, parFournisseur, parRayon, perimetreDe, prixParProduit, trierDocuments } from '../../factures-achats/analysesAchats.js';
import { reglementsParTranche } from '../../inventaire/facturesLogic.js';

const NON_REPARTI = 'Factures sans ligne lue';

// Dernier prix d'un produit dans les factures d'une tranche (prixParProduit,
// la série des Analyses des dépenses), null sans achat du produit.
function dernierPrix(p, cle) {
  const serie = prixParProduit(p.factures || []).find((x) => x.cle === cle);
  return serie && serie.points.length ? serie.points[serie.points.length - 1].prix : null;
}

export const familleAchats = {
  id: 'achats',
  libelle: 'Achats',
  journee: 'Le calcul retient la date de votre facture.',
  // Filtre de périmètre de la vue (S3, celui des Analyses des dépenses) :
  // vide, tous les périmètres ; sinon les pièces de ce périmètre seulement.
  calculer(donnees, tranches, ctx) {
    const perimetre = ctx?.filtres?.perimetre || '';
    const docs = perimetre ? (donnees.docs || []).filter((d) => perimetreDe(d) === perimetre) : donnees.docs;
    const { factures } = trierDocuments(docs, perimetre);
    const reglements = reglementsParTranche(docs, tranches);
    return depensesParTranche(factures, tranches).map((p, i) => ({ ...p, catalogue: donnees.catalogue || [], reglements: reglements[i] }));
  },
  mesures: [
    {
      id: 'achats.depenses', libelle: 'Dépenses d\'achat', unite: 'chf', nature: 'flux',
      valeur: (p) => p.valeur,
      ventilations: [
        { id: 'fournisseur', libelle: 'Par fournisseur', parts: (p) => parFournisseur(p.factures).filter((f) => f.montant != null).map((f) => ({ cle: f.cle, libelle: f.label, donnee: true, valeur: f.montant })) },
        { id: 'rayon', libelle: 'Par rayon', parts: (p) => {
          const r = parRayon(p.factures, p.catalogue);
          const parts = r.rayons.map((x) => ({ cle: x.cle, libelle: x.label, valeur: x.montant }));
          if (r.montantNonReparti != null) parts.push({ cle: '__non_reparti__', libelle: NON_REPARTI, valeur: r.montantNonReparti });
          return parts;
        } },
      ],
      phrase: 'Retrouvez vos achats à la date de chaque facture. Le montant est hors TVA quand cette information est connue.',
    },
    {
      id: 'achats.factures', libelle: 'Factures chiffrées', unite: 'nombre', nature: 'flux',
      valeur: (p) => (p.total ? p.n : null),
      phrase: 'Seules les factures d’achat avec montant sont incluses. Les bons de livraison et de commande sont exclus.',
    },
    {
      id: 'achats.prix_produit', libelle: 'Prix d\'achat d\'un produit', unite: 'chf', nature: 'stock',
      choix: {
        libelle: 'Produit acheté',
        options: (total) => prixParProduit(total.factures || []).map((x) => ({ cle: x.cle, libelle: `${x.nom} (${x.unite})` })),
      },
      valeur: (p, cle) => dernierPrix(p, cle),
      phrase: 'Voici le dernier prix facturé par unité pour le produit que vous avez choisi.',
    },
    {
      id: 'achats.reglees', libelle: 'Factures réglées', unite: 'chf', nature: 'flux', reserve: 'factures_achat',
      valeur: (p) => (p.reglements?.n ? p.reglements.montant : null),
      phrase: 'Vos factures payées sont comptées le jour du paiement, si leur montant TTC est connu.',
    },
    {
      id: 'achats.delai', libelle: 'Délai de paiement', unite: 'jour', nature: 'taux', reserve: 'factures_achat',
      valeur: (p) => (p.reglements?.nbDelais ? p.reglements.joursTotal / p.reglements.nbDelais : null),
      phrase: 'Voyez combien de jours s’écoulent en moyenne entre la date de la facture et son paiement.',
    },
  ],
};
