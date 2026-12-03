import { LIMITES } from './regles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Commande par QR : les messages du client, un par code de réponse de
// commande_qr_envoyer. Partagés par la page de commande (/commande/<adresse>)
// et par la carte d'une table (/carte/<adresse>?t=, lot 3 de la carte par QR).
// ─────────────────────────────────────────────────────────────────────────────

const FINE = ' ';

export const MESSAGES_COMMANDE = {
  introuvable: "Cette adresse ne mène à aucune commande en ligne. Demandez au personnel.",
  ferme: 'La commande en ligne vient de fermer. Commandez auprès du personnel.',
  table: `Nous ne trouvons pas cette table. Vérifiez le numéro écrit sur la table, ou choisissez «${FINE}Au bar${FINE}».`,
  tableQr: `Ce QR ne mène plus à une table. Indiquez le numéro écrit sur la table, ou choisissez «${FINE}Au bar${FINE}».`,
  prenom: `Indiquez votre prénom, en ${LIMITES.prenom} signes au plus.`,
  panier: `Une commande en ligne porte au plus ${LIMITES.parProduit} fois le même produit et ${LIMITES.articles} articles.`,
  rupture: "Un produit vient d'être épuisé. Nous l'avons retiré de votre panier.",
  produit: 'La carte vient de changer. Votre panier a été mis à jour.',
  format: 'Les formats d\'une boisson viennent de changer. Votre panier a été mis à jour.',
  trop_vite: "Une commande vient de partir de ce téléphone. Patientez une minute avant d'en envoyer une autre.",
  en_attente: "Vos commandes précédentes attendent encore l'équipe. Patientez un instant.",
  occupe: 'Le bar reçoit beaucoup de commandes. Réessayez dans quelques minutes, ou commandez auprès du personnel.',
  vide: 'Votre panier est vide.',
  reseau: "L'envoi n'a pas abouti. Vérifiez la connexion, puis réessayez.",
};
