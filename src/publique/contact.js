// ─────────────────────────────────────────────────────────────────────────────
// Les coordonnées d'une réservation en ligne : les mêmes quatre champs sur
// toutes les pages, et ce qui leur manque avant l'envoi. Fonction pure.
// ─────────────────────────────────────────────────────────────────────────────

const EMAIL_OK = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// `suffixe` : la fin de l'id du champ (« t-tel », « r-tel »).
export const CHAMPS_CONTACT = [
  { cle: 'prenom', suffixe: 'prenom', libelle: 'Prénom', attributs: { autoComplete: 'given-name' } },
  { cle: 'nom', suffixe: 'nom', libelle: 'Nom', attributs: { autoComplete: 'family-name' } },
  { cle: 'email', suffixe: 'email', libelle: 'E-mail', attributs: { type: 'email', inputMode: 'email', autoComplete: 'email' } },
  { cle: 'telephone', suffixe: 'tel', libelle: 'Téléphone', attributs: { type: 'tel', inputMode: 'tel', autoComplete: 'tel' } },
];

// Le premier champ à reprendre et sa phrase, ou null.
export function manqueContact(f) {
  if (!f.prenom.trim()) return { suffixe: 'prenom', texte: 'Indiquez votre prénom.' };
  if (!f.nom.trim()) return { suffixe: 'nom', texte: 'Indiquez votre nom.' };
  if (!EMAIL_OK.test(f.email.trim())) return { suffixe: 'email', texte: 'Vérifiez votre adresse e-mail. Elle semble incorrecte.' };
  if (f.telephone.replace(/\D/g, '').length < 6) return { suffixe: 'tel', texte: 'À quel numéro pouvons-nous vous joindre ?' };
  return null;
}
