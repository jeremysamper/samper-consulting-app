import { normalizeSearch } from '../../utils/searchText.js';

// ─────────────────────────────────────────────────────────────────────────────
// Compte d'un établissement (24.12.2026) : l'identifiant proposé et le mot de
// passe tiré au sort. Fonctions pures ; la base garde ses propres règles
// (etablissement_acces_definir) et refuse d'elle-même.
// ─────────────────────────────────────────────────────────────────────────────

// « Hôtel du Lac & Spa » donne « hotel-du-lac-spa ».
export function identifiantPropose(nom) {
  const mot = normalizeSearch(nom)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, 40)
    .replace(/-$/, '');
  return mot.length >= 3 ? mot : ['etablissement', mot].filter(Boolean).join('-');
}

// Douze signes en trois groupes, faciles à recopier sur une tablette : ni i, ni
// l, ni o, ni 0, ni 1. Un tirage hors du dernier multiple est rejeté, sans quoi
// les premiers signes sortiraient plus souvent.
const SIGNES = 'abcdefghjkmnpqrstuvwxyz23456789';
const LONGUEUR = 12;

export function genererMotDePasse(tirer = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
  const plafond = 256 - (256 % SIGNES.length);
  let mot = '';
  while (mot.length < LONGUEUR) {
    for (const octet of tirer(LONGUEUR * 2)) {
      if (octet < plafond && mot.length < LONGUEUR) mot += SIGNES[octet % SIGNES.length];
    }
  }
  return mot.match(/.{4}/g).join('-');
}

// Les appareils connectés : ni déconnectés, ni arrivés au bout de leurs 30 jours.
export function appareilsConnectes(postes, maintenant = Date.now()) {
  return (postes || []).filter((p) => !p.revoque_le && !(Date.parse(p.expire_le) <= maintenant));
}
