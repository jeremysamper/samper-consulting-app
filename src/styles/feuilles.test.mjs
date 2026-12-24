import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Une liste de sélecteurs qui a perdu son bloc se colle à la règle suivante :
// « .a, » puis un commentaire puis « .b { ... } » donne à .a la règle de .b.
// La feuille reste valide : ni eslint ni la construction ne le voient. Vu le
// 24.12.2026, le repère du menu restait à l'écran. D'où la règle : ni ligne
// vide ni commentaire dans une liste de sélecteurs.
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function feuilles(dossier) {
  return fs.readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
    const chemin = path.join(dossier, e.name);
    if (e.isDirectory()) return feuilles(chemin);
    return e.name.endsWith('.css') ? [chemin] : [];
  });
}

// Le dernier sélecteur avant chaque coupure.
function listesCoupees(css) {
  const texte = css.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '/**/');
  const trouvees = [];
  for (const m of texte.matchAll(/([^\n]*),[ \t]*(?:\/\*\*\/[ \t]*)?\n[ \t]*(?:\n|\/\*\*\/)/g)) {
    const suite = texte.slice(m.index + m[0].length).match(/[{};]/);
    if (suite && suite[0] === '{') trouvees.push(m[1].trim());
  }
  return trouvees;
}

test('une liste coupée se voit, une valeur sur plusieurs lignes passe', () => {
  assert.deepEqual(listesCoupees('.a:not([b]),\n.c .a,\n\n/* la suite */\n.d { top: 0; }'), ['.c .a']);
  assert.deepEqual(listesCoupees('.a,\n/* la suite */\n.d { top: 0; }'), ['.a']);
  assert.deepEqual(listesCoupees('.a,\n.b { transition: top 1s,\n\n  left 1s; }\n.c { top: 0; }'), []);
  assert.deepEqual(listesCoupees('/* un mot,\n\n un autre */\n.a { top: 0; }'), []);
});

test('aucune liste de sélecteurs coupée dans les feuilles de l\'app', () => {
  const lues = feuilles(SRC);
  assert.ok(lues.length > 30, `seulement ${lues.length} feuilles lues`);
  const fautes = lues.flatMap((f) => listesCoupees(fs.readFileSync(f, 'utf8')).map((s) => `${path.relative(SRC, f)} : ${s},`));
  assert.deepEqual(fautes, []);
});
