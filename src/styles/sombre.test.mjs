import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Le mode sombre se lit aussi facilement que le clair (demande de Jérémy du
// 24.12.2026). Une retouche faite en regardant le clair seul éteint vite une
// limite ou un petit texte en sombre : cet essai le dit avant la mise en ligne.
const css = readFileSync(new URL('./app.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\r/g, '');
function bloc(selecteur) {
  const depart = css.indexOf(`${selecteur} {`);
  assert.ok(depart >= 0, `${selecteur} introuvable`);
  const corps = css.slice(css.indexOf('{', depart) + 1, css.indexOf('}', depart));
  return new Map([...corps.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, nom, v]) => [nom, v.replace(/\s+/g, ' ').trim()]));
}
const clair = bloc('\n:root');
const sombre = bloc('\nhtml[data-theme="dark"]');
const systeme = bloc(':root:not([data-theme="light"])');

const lineaire = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
function contraste(a, b) {
  const [haut, bas] = [a, b].map((x) => { const [r, v, l] = lineaire(x); return 0.2126 * r + 0.7152 * v + 0.0722 * l; }).sort((x, y) => y - x);
  return (haut + 0.05) / (bas + 0.05);
}
// Écart entre deux fonds tel que l'œil le voit (OKLab, sur 100).
function oklab(hex) {
  const [r, v, b] = lineaire(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * v + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * v + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * v + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
const ecart = (a, b) => 100 * Math.hypot(...oklab(a).map((x, i) => x - oklab(b)[i]));
const teinte = (theme, nom) => { const v = theme.get(nom); const renvoi = /^var\((--[\w-]+)\)$/.exec(v || ''); return renvoi ? teinte(theme, renvoi[1]) : v; };

test('les deux blocs sombres disent la même chose', () => {
  assert.deepEqual([...systeme].sort(), [...sombre].sort());
});

test('en sombre, un petit texte se lit sur tous les fonds de l\'app', () => {
  const faibles = [];
  for (const encre of ['--text', '--text2', '--text3']) for (const fond of ['--bg', '--zone', '--ton-doux', '--selection', '--damier', '--carte-soleil', '--carte-ciel']) {
    const c = contraste(teinte(sombre, encre), teinte(sombre, fond));
    if (c < 6) faibles.push(`${encre} sur ${fond} : ${c.toFixed(1)}`);
  }
  assert.deepEqual(faibles, []);
});

test('une limite visible en clair le reste en sombre', () => {
  const faibles = [];
  for (const [a, b] of [
    ['--bg', '--zone'], ['--bg', '--ton-doux'], ['--zone', '--ton-doux'], ['--zone', '--selection'], ['--zone', '--damier'],
    ['--zone', '--carte-soleil'], ['--zone', '--carte-ciel'], ['--carte-soleil', '--carte-ciel'],
  ]) {
    const [c, s] = [clair, sombre].map((t) => ecart(teinte(t, a), teinte(t, b)));
    if (s < 0.6 * c) faibles.push(`${a} et ${b} : ${c.toFixed(1)} en clair, ${s.toFixed(1)} en sombre`);
  }
  for (const voisin of ['--bg', '--zone', '--carte-soleil', '--carte-ciel']) {
    const s = ecart(teinte(sombre, '--carte-nuit'), teinte(sombre, voisin));
    if (s < 4.5) faibles.push(`--carte-nuit et ${voisin} : ${s.toFixed(1)} en sombre`);
  }
  assert.deepEqual(faibles, []);
});
