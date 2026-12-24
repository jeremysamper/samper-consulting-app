import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Les pages vues par les clients n'ont pas app.css : leur feuille en recopie
// les jetons. Quand un jeton change d'un côté, cet essai le dit.
const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\r/g, '');
function jetons(feuille, selecteur) {
  const depart = feuille.indexOf(`\n${selecteur} {`);
  assert.ok(depart >= 0, `${selecteur} introuvable`);
  const corps = feuille.slice(feuille.indexOf('{', depart) + 1, feuille.indexOf('}', depart));
  return new Map([...corps.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, nom, valeur]) => [nom, valeur.replace(/\s+/g, ' ').trim().toLowerCase()]));
}

// oklch(19% 0.012 235) en #rrggbb : app.css écrit ainsi l'encre du texte.
function enHexa(valeur) {
  const m = /^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/.exec(valeur);
  if (!m) return valeur;
  const [L, C, h] = [Number(m[1]) / 100, Number(m[2]), (Number(m[3]) * Math.PI) / 180];
  const [a, b] = [C * Math.cos(h), C * Math.sin(h)];
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const n = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return `#${[
    4.0767416621 * l - 3.3077115913 * n + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * n - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * n + 1.707614701 * s,
  ].map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055))
    .map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('')}`;
}

const app = lire('../styles/app.css');
const pages = lire('./pagesPubliques.css');
// Propres à ces pages : la marge de lecture, la colonne, le voile des fiches, et
// les quatre petites tailles, que l'app a montées pour les lignes de travail.
const A_PART = new Set(['--marge', '--colonne', '--voile', '--t1', '--t2', '--t3', '--t4']);

for (const [bloc, ici, eux] of [
  ['clair', jetons(pages, ':root'), jetons(app, ':root')],
  ['sombre', jetons(pages, '[data-theme="dark"]'), jetons(app, 'html[data-theme="dark"]')],
]) {
  test(`jetons, thème ${bloc} : les valeurs d'app.css`, () => {
    const valeur = (nom) => {
      const v = eux.get(nom);
      const renvoi = /^var\((--[\w-]+)\)$/.exec(v || '');
      return renvoi ? valeur(renvoi[1]) : enHexa(v || 'absent');
    };
    assert.ok(ici.size > 15);
    const ecarts = [...ici].filter(([nom, v]) => !A_PART.has(nom) && valeur(nom) !== v)
      .map(([nom, v]) => `${nom} : ${v} ici, ${valeur(nom)} dans app.css`);
    assert.deepEqual(ecarts, []);
  });
}
