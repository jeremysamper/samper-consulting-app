// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive : les versions d'une carte dans d'autres langues (lot 4).
// Règles pures de l'éditeur, testées dans versionsCarte.test.mjs.
//
// La clé d'une traduction est le texte français sans ses blancs de bord
// (espaces, tabulations, retours à la ligne), comme carte_publique la cherche
// (btrim avec ces quatre signes) : jamais String.trim, qui retire aussi les
// espaces insécables et ne trouverait plus la ligne.
// ─────────────────────────────────────────────────────────────────────────────
import { LANGUES } from '../../../carte/langues.js';

export const cleTraduction = (texte) => String(texte ?? '').replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');

const langueDe = (v) => v?.langue || 'fr';

// Les versions dans l'ordre des langues de la page publique.
export function versionsEnOrdre(versions) {
  return [...(Array.isArray(versions) ? versions : [])]
    .sort((a, b) => LANGUES.indexOf(langueDe(a)) - LANGUES.indexOf(langueDe(b)));
}

// Les langues qu'on peut encore ajouter à la carte.
export function languesAjoutables(versions) {
  const prises = new Set((Array.isArray(versions) ? versions : []).map(langueDe));
  return LANGUES.filter((l) => !prises.has(l));
}

// La version de référence : la française, sinon la plus ancienne.
export function versionFrancaise(versions) {
  const liste = Array.isArray(versions) ? versions : [];
  return liste.find((v) => langueDe(v) === 'fr') || liste[0] || null;
}

// L'adresse proposée pour une version : celle de la carte suivie de la langue
// (« woodland-automne-en »), dans la limite de 40 signes.
export function adresseVersion(base, langue) {
  const b = String(base || '').replace(/-+$/g, '');
  if (!langue || langue === 'fr') return b;
  const suffixe = `-${langue}`;
  return `${b.slice(0, 40 - suffixe.length).replace(/-+$/g, '')}${suffixe}`;
}

// Les textes à traduire : le nom et la description de chaque plat de la
// carte, chacun une fois, dans l'ordre de la carte.
export function textesDesPlats(plats) {
  const vus = new Set();
  const textes = [];
  (Array.isArray(plats) ? plats : []).forEach((p) => {
    if (!p || p.actif === false) return;
    ['nom', 'description'].forEach((champ) => {
      const source = cleTraduction(p[champ]);
      if (!source || vus.has(source)) return;
      vus.add(source);
      textes.push({ platId: p.id, champ, source });
    });
  });
  return textes;
}

// Les lots envoyés au traducteur : 40 textes au plus par appel.
export function lotsATraduire(sources, taille = 40) {
  const liste = [...new Set((sources || []).filter(Boolean))];
  const lots = [];
  for (let i = 0; i < liste.length; i += taille) lots.push(liste.slice(i, i + taille));
  return lots;
}
