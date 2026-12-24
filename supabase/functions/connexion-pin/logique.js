// SAMPER CONSULTING - connexion-pin : règles pures, sans réseau ni base.
// Testées par node (logique.test.mjs, à côté) ; importées par index.ts.
//
// Aucune de ces fonctions ne journalise ni ne rend un PIN, un code ou un
// jeton en clair.

// Origines du navigateur admises : l'app et son ancienne adresse. Les
// préversions ne passent que nommées une à une dans PIN_ORIGINES_SUP.
export const ORIGINES = [
  'https://jouanet.com', 'https://www.jouanet.com',
  'https://samperconsulting-app.com', 'https://www.samperconsulting-app.com',
];

const ORIGINE_EXACTE = /^https:\/\/[a-z0-9.-]+(:\d{2,5})?$/;

export function originesAdmises(supplement) {
  const sup = String(supplement ?? '')
    .split(',')
    .map((o) => o.trim().toLowerCase())
    .filter((o) => ORIGINE_EXACTE.test(o));
  return [...ORIGINES, ...sup];
}

export const RE_JETON = /^[0-9a-f]{64}$/;
export const RE_PIN = /^[0-9]{4}$/;
export const RE_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const RE_CODE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;

// Jeton d'un poste neuf : 256 bits au hasard, en hexadécimal.
export function jetonPosteNeuf() {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

// Interrupteur général (secret PIN_ACTIF).
export function interrupteurActif(valeur) {
  return ['1', 'true', 'oui', 'on'].includes(String(valeur ?? '').trim().toLowerCase());
}

// Le poivre du HMAC doit être long : sinon la fonction reste éteinte.
export function poivreValable(poivre) {
  return typeof poivre === 'string' && poivre.length >= 32;
}

// Code d'invitation tapé : minuscules, espaces et tirets admis.
export function normaliserCode(brut) {
  return String(brut ?? '').toUpperCase().replace(/[\s-]+/g, '');
}

// Liste noire des PIN évidents : chiffres répétés, suites croissantes ou
// décroissantes, motifs ABAB et AABB, colonnes et diagonales du pavé, années
// de 1950 à 2029, et quelques codes connus.
const PIN_CONNUS = new Set(['2580', '0852', '1470', '0741', '3690', '0963', '7890', '0987', '1004', '6969', '2468', '1357']);

export function pinEvident(pin) {
  if (typeof pin !== 'string' || !RE_PIN.test(pin)) return true;
  const d = [...pin].map(Number);
  const pas = d[1] - d[0];
  if (d.every((x) => x === d[0])) return true;
  if ((pas === 1 || pas === -1) && d.every((x, i) => i === 0 || x - d[i - 1] === pas)) return true;
  if (d[0] === d[2] && d[1] === d[3]) return true;
  if (d[0] === d[1] && d[2] === d[3]) return true;
  if (PIN_CONNUS.has(pin)) return true;
  const annee = Number(pin);
  return annee >= 1950 && annee <= 2029;
}

// Comparaison de deux empreintes hexadécimales en temps constant : la durée
// ne dépend que de la longueur, fixe (64).
export function egalTempsConstant(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function hex(octets) {
  return [...new Uint8Array(octets)].map((o) => o.toString(16).padStart(2, '0')).join('');
}

// Charge utile d'un jeton d'accès déjà vérifié par GoTrue (getUser) : on n'y
// lit que session_id et la liste des méthodes (amr).
export function chargeJwt(jwt) {
  const morceaux = String(jwt ?? '').split('.');
  if (morceaux.length !== 3) return null;
  try {
    const b64 = morceaux[1].replace(/-/g, '+').replace(/_/g, '/');
    const texte = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const octets = Uint8Array.from(texte, (c) => c.charCodeAt(0));
    const charge = JSON.parse(new TextDecoder().decode(octets));
    return charge && typeof charge === 'object' ? charge : null;
  } catch {
    return null;
  }
}

export function methodesJwt(charge) {
  const amr = Array.isArray(charge?.amr) ? charge.amr : [];
  return amr.map((m) => (typeof m === 'string' ? m : m?.method)).filter((m) => typeof m === 'string');
}

export function jetonPorteur(entete) {
  const m = /^Bearer\s+([A-Za-z0-9._-]+)$/.exec(String(entete ?? '').trim());
  return m ? m[1] : null;
}
