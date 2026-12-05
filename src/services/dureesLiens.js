// Durée des liens signés du bucket documents que l'app demande (P0-B-23,
// décision L-C-3 du Lead) : la plus courte utile pour chaque usage. Un lien
// émis ne se révoque pas un par un : il reste valable après un retrait de
// droits, jusqu'à son échéance.
//   - téléchargement : le lien est suivi dès sa création (clic posé par le
//     code), une minute couvre un réseau lent ;
//   - aperçu (PDF ou image dans la fenêtre, lien « Plein écran », pièces d'un
//     achat) : le lecteur de PDF peut relire le fichier par morceaux pendant
//     la lecture, et le lien « Plein écran » se suit plus tard ; une heure.
// L'app ne demande aucun lien d'envoi signé (createSignedUploadUrl).
export const DUREE_LIEN_TELECHARGEMENT = 60;
export const DUREE_LIEN_APERCU = 3600;

/** Durée, en secondes, d'un lien de lecture d'un document : courte pour un téléchargement. */
export const dureeLienDocument = ({ download = null } = {}) => (download ? DUREE_LIEN_TELECHARGEMENT : DUREE_LIEN_APERCU);
