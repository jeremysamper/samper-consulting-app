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
export const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Heure du geste d'un pointage gardé sans réseau : null pour un pointage en
// ligne, une date ISO sinon, undefined si elle est illisible.
export function heureDuGeste(brut) {
  if (brut === undefined || brut === null) return null;
  if (typeof brut !== 'string' || brut.length > 40) return undefined;
  const t = Date.parse(brut);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}

// Jeton d'un poste neuf : 256 bits au hasard, en hexadécimal.
export function jetonPosteNeuf() {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

// Réseau d'un visiteur, pour compter ses refus. Une adresse IPv6 change à
// volonté dans son réseau : seuls ses 64 premiers bits comptent. Une IPv4
// écrite en IPv6 redevient une IPv4. Rend null si ce n'est pas une adresse.
export function reseauDe(brut) {
  const ip = String(brut ?? '').trim().toLowerCase();
  if (ip.length > 45) return null;
  if (!ip.includes(':')) return octetsIPv4(ip)?.join('.') ?? null;
  const fin = ip.slice(ip.lastIndexOf(':') + 1);
  const octets = fin.includes('.') ? octetsIPv4(fin) : null;
  if (fin.includes('.') && !octets) return null;
  const pleine = octets
    ? ip.slice(0, -fin.length) + [octets[0] * 256 + octets[1], octets[2] * 256 + octets[3]].map((n) => n.toString(16)).join(':')
    : ip;
  const moities = pleine.split('::').map((m) => (m === '' ? [] : m.split(':')));
  const ecrits = moities.flat();
  if (moities.length > 2 || !ecrits.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  if (moities.length === 1 ? ecrits.length !== 8 : ecrits.length > 7) return null;
  const zeros = Array(8 - ecrits.length).fill('0');
  const groupes = [...moities[0], ...zeros, ...(moities[1] ?? [])].map((g) => parseInt(g, 16));
  if (groupes.slice(0, 5).every((g) => g === 0) && groupes[5] === 0xffff) {
    return groupes.slice(6).flatMap((g) => [g >> 8, g & 255]).join('.');
  }
  return groupes.slice(0, 4).map((g) => g.toString(16)).join(':') + '::/64';
}

function octetsIPv4(texte) {
  const octets = texte.split('.');
  return octets.length === 4 && octets.every((o) => /^\d{1,3}$/.test(o) && Number(o) <= 255) ? octets.map(Number) : null;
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
