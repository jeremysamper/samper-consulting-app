// ─────────────────────────────────────────────────────────────────────────────
// Dates et téléphone d'une demande : ce que l'écran calcule lui-même, avec ou
// sans la lecture d'une note. Aucun motif récent ici : ce fichier s'ouvre sur
// tous les appareils (voir lecture.js).
// ─────────────────────────────────────────────────────────────────────────────

const deux = (n) => String(n).padStart(2, '0');

// Une date écrite, ou null si le jour n'existe pas (31 juin).
export function dateIso(annee, mois, jour) {
  const d = new Date(Date.UTC(annee, mois - 1, jour));
  if (d.getUTCFullYear() !== annee || d.getUTCMonth() !== mois - 1 || d.getUTCDate() !== jour) return null;
  return `${annee}-${deux(mois)}-${deux(jour)}`;
}

// Jour de la semaine d'une date, 1 pour lundi, 7 pour dimanche.
export function jourSemaine(iso) {
  const [a, m, j] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, j)).getUTCDay() || 7;
}

export const NOMS_JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
export const JOURS_EN_BREF = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

// La clé d'une demande ou d'un groupe, posée par l'appareil : l'envoi peut se
// refaire sans créer de double. Le repli sert aux navigateurs d'avant 2022.
export function cleNeuve() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const chiffre = (n) => Math.floor(Math.random() * n);
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => (c === 'x' ? chiffre(16) : 8 + chiffre(4)).toString(16));
}

// Chiffres attendus après l'indicatif d'un pays.
export const LONGUEURS = { 41: 9, 33: 9, 32: 9, 31: 9, 34: 9, 351: 9, 44: 10, 1: 10 };

// Un chiffre manque, ou il y en a un de trop : on le voit avant de raccrocher.
// Rend null quand le numéro est bon, ou d'un pays dont on ne sait rien.
export function ecartTelephone(telephone) {
  const brut = String(telephone || '').trim();
  const chiffres = brut.replace(/\(0\)/g, '').replace(/\D/g, '');
  if (!chiffres) return null;
  const international = /^(?:\+|00)/.test(brut);
  if (!international) return chiffres[0] === '0' && chiffres.length < 10 ? chiffres.length - 10 : null;
  const sans = brut.startsWith('00') ? chiffres.slice(2) : chiffres;
  const pays = Object.keys(LONGUEURS).sort((a, b) => b.length - a.length).find((k) => sans.startsWith(k));
  if (!pays) return null;
  const ecart = sans.length - pays.length - LONGUEURS[pays];
  return ecart || null;
}
