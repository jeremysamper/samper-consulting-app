import { LIMITES } from './regles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Commande par QR : les messages du client, un par code de réponse de
// commande_qr_envoyer. Partagés par la page de commande (/commande/<adresse>)
// et par la carte d'une table (/carte/<adresse>?t=, lot 3 de la carte par QR).
// ─────────────────────────────────────────────────────────────────────────────

const FINE = ' ';

export const MESSAGES_COMMANDE = {
  introuvable: "Ce lien ne permet pas de commander en ligne. Vous pouvez passer commande auprès de notre équipe.",
  ferme: 'Les commandes en ligne viennent de fermer. Notre équipe peut prendre votre commande directement.',
  table: `Nous n’avons pas trouvé votre table. Vérifiez le numéro inscrit sur la table ou choisissez «${FINE}Au bar${FINE}».`,
  tableQr: `Ce QR code n’indique plus de table. Entrez votre numéro de table ou choisissez «${FINE}Au bar${FINE}».`,
  prenom: `Indiquez votre prénom en ${LIMITES.prenom} caractères maximum.`,
  panier: `Par commande en ligne, comptez au maximum ${LIMITES.parProduit} exemplaires par produit et ${LIMITES.articles} articles au total.`,
  rupture: "Un produit vient de s’épuiser. Nous l’avons retiré de votre panier.",
  produit: 'La carte vient de changer. Nous avons mis votre panier à jour.',
  format: 'Les formats d’une boisson ont changé. Nous avons ajusté votre panier.',
  trop_vite: "Nous venons de recevoir une commande depuis ce téléphone. Vous pourrez en envoyer une autre dans une minute.",
  en_attente: "Notre équipe doit encore traiter vos commandes précédentes. Merci de patienter un instant.",
  occupe: 'Le bar reçoit beaucoup de commandes. Réessayez dans quelques minutes ou commandez auprès de l’équipe.',
  vide: 'Votre panier est vide. Choisissez un article sur la carte.',
  reseau: "Nous n’avons pas pu envoyer votre commande. Vérifiez votre connexion et réessayez.",
};
