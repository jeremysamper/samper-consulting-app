// ─────────────────────────────────────────────────────────────────────────────
// Un texte neuf suit la façon d'écrire de Jérémy.
//
// La règle était écrite (.claude/rules/textes.md) et un lot est pourtant parti
// avec « Il manque raison sociale. » et « Adresse : non renseigné »
// (26.12.2026). Ce contrôle lit les textes ajoutés depuis origin/main, travail
// en cours compris, et refuse les fautes qu'une machine sait voir. Il affiche
// ensuite ces textes : ils se relisent à voix haute avant de partir.
//
// Refusé : les mots de la table « Mots à remplacer », un point-virgule, un tiret
// long, un point médian, une flèche, une apostrophe droite, « on », une phrase
// de plus de 25 mots, « Il manque » sans article.
// Signalé, sans refus : deux-points, parenthèse, pronom en tête de texte.
//
// Un texte déjà présent sur origin/main n'est pas relu : les textes validés le
// 24.12.2026 se reprennent mot pour mot.
//
// Usage :
//   npm run lint:textes
//   node scripts/check-textes.mjs [base]   # défaut : origin/main
//
// Exception assumée : `texte-libre : la raison` en commentaire, sur la ligne ou
// sur celle d'avant.
//
// Angles morts : une phrase sans verbe, un accord entre deux morceaux, un texte
// assemblé, et les textes des fonctions Edge et de la base. L'oreille les voit.
// ─────────────────────────────────────────────────────────────────────────────
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import * as espree from 'espree';

const HORS = /^src\/(?:i18n|legacy|data)\/|\.test\.m?js$/;
const signe = (...codes) => String.fromCharCode(...codes);
const SIGNES = new RegExp(`[${signe(0x2013, 0x2014, 0x00b7, 0x2190, 0x2191, 0x2192, 0x2193)}]`);
const L = '\\p{L}';
const mot = (m) => new RegExp(`(?:^|[^${L}])(?:${m})(?![${L}])`, 'iu');

const REFUS = [
  [mot('impossible|introuvable|invalides?|non valables?|a échoué|erreur inconnue'), 'dites « Nous n’avons pas pu… », puis le geste'],
  [mot('veuillez'), 'l’impératif seul'],
  [mot('non renseignée?s?'), 'écrivez « À compléter », qui s’accorde partout'],
  [mot('réservée?s? (?:à|au|aux)'), 'dites « Seule la direction peut… »'],
  [mot('shifts?'), 'dites « service »'],
  [mot('l[’\']app'), 'dites « Jouanet » ou « l’application »'],
  [mot('(?:la|votre|cette|une) maison'), 'dites « l’établissement »'],
  [/(?:^|[^\p{L}])au plus(?! tard| tôt| vite| près)(?!\p{L})/iu, 'dites « au maximum »'],
  [/(?:^|[^\p{L}])Réessayez(?! dans un instant)(?:[.!]|$)/u, 'dites « Réessayez dans un instant »'],
  [/(?:^|[\s(«])[Oo]n\s\p{L}/u, 'dites « vous » ou « nous »'],
  [/Il manque (?!(?:le|la|les|un|une|des|du|de|au|encore|votre|vos|son|sa|ses|ce|cette|ces|\d+)\s|l[’'])\p{L}/u, 'il manque un article'],
  [/;/, 'coupez en deux phrases'],
  [SIGNES, 'ni tiret long, ni point médian, ni flèche'],
  [/\p{L}'\p{L}/u, 'apostrophe courbe (’)'],
];
const SIGNALE = [
  [/\p{L}\s?: \p{L}/u, 'deux-points : une deuxième phrase dit-elle mieux ?'],
  [/\(/, 'parenthèse : une deuxième phrase dit-elle mieux ?'],
  [/^(?:Elles?|Ils|Celui-ci|Celle-ci)\s/u, 'commence par un pronom : nommez la chose'],
  [/^Vous (?:l[ae]s?|l[’'])\s?\p{L}/u, 'commence par un pronom : nommez la chose'],
];

export function fautes(texte) {
  const t = String(texte).replace(/\s+/g, ' ').trim();
  const liste = REFUS.filter(([re]) => re.test(t)).map(([, dit]) => dit);
  for (const phrase of t.split(/[.!?…]+(?:\s|$)/)) {
    const mots = phrase.split(/\s+/).filter((m) => /[\p{L}\d]/u.test(m)).length;
    if (mots > 25) liste.push(`phrase de ${mots} mots, 25 au maximum`);
  }
  return liste;
}
export const remarques = (texte) => SIGNALE.filter(([re]) => re.test(String(texte).trim())).map(([, dit]) => dit);

// Ce qui ne s'affiche pas : une clé, un import, une classe, un attribut technique.
const MUETS = /^(?:className|style|id|htmlFor|type|name|role|key|href|src|rel|target|autoComplete|inputMode|d|viewBox|fill|stroke|cle|permKey|motsCles|alias|variant|ton|data-.*|aria-(?!label$).*)$/;
const ressembleAUnTexte = (t) => /\p{Ll}{2}/u.test(t) && (/\s/.test(t) || /^\p{Lu}/u.test(t))
  && !/^[\w-]+(?:,\s?[\w-]+)+$/.test(t) && !/[{}=<>]|\bvar\(|\d(?:px|vh|vw|fr|ms)\b|^(?:https?:|\/|\.|#)/.test(t);

export function textesDe(source) {
  const arbre = espree.parse(source, { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true }, loc: true });
  const sortie = [];
  // `cle` : ce qui se cherche dans la base. Un texte à trous se retrouve par son
  // plus long morceau.
  const garder = (noeud, texte, morceaux = [texte]) => {
    const t = texte.replace(/\s+/g, ' ').trim();
    const cle = morceaux.map((m) => m.trim()).sort((a, b) => b.length - a.length)[0];
    if (ressembleAUnTexte(t)) sortie.push({ texte: t, cle, debut: noeud.loc.start.line, fin: noeud.loc.end.line });
  };
  const visiter = (n) => {
    if (!n || typeof n.type !== 'string') return;
    if (/^(?:Import|ExportAll)/.test(n.type)) return;
    if (n.type === 'JSXAttribute' && MUETS.test(n.name.name || '')) return;
    if (n.type === 'Property' && !n.computed) {
      if (MUETS.test(n.key.name || String(n.key.value ?? ''))) return;
      visiter(n.value);
      return;
    }
    if (n.type === 'CallExpression' && /^console$|^querySelector|^matchMedia$|^select$|^rpc$/.test(n.callee.object?.name || n.callee.property?.name || '')) {
      if (n.callee.object) visiter(n.callee.object);
      return;
    }
    if (n.type === 'JSXText') garder(n, n.value);
    else if (n.type === 'Literal' && typeof n.value === 'string') garder(n, n.value);
    else if (n.type === 'TemplateLiteral') {
      const morceaux = n.quasis.map((q) => q.value.cooked ?? '');
      garder(n, morceaux.join('0'), morceaux);
    }
    for (const [cle, v] of Object.entries(n)) {
      if (cle === 'loc' || cle === 'range') continue;
      if (Array.isArray(v)) v.forEach(visiter);
      else if (v && typeof v === 'object') visiter(v);
    }
  };
  visiter(arbre);
  return sortie;
}

const lancer = (args, input) => execFileSync('git', args, { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['pipe', 'pipe', 'ignore'] });
const git = (...args) => lancer(args);

// Les lignes ajoutées depuis la base, fichier par fichier.
function lignesAjoutees(base) {
  const parFichier = new Map();
  let fichier = null;
  for (const l of git('diff', '--unified=0', '--no-color', '--no-ext-diff', base, '--', 'src').split('\n')) {
    if (l.startsWith('+++ ')) { fichier = l.startsWith('+++ b/') ? l.slice(6).trim() : null; continue; }
    const m = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (!m || !fichier) continue;
    const lignes = parFichier.get(fichier) ?? new Set();
    for (let i = 0; i < Number(m[2] ?? 1); i += 1) lignes.add(Number(m[1]) + i);
    parFichier.set(fichier, lignes);
  }
  for (const f of git('ls-files', '--others', '--exclude-standard', '--', 'src').split('\n').filter(Boolean)) parFichier.set(f, null);
  return [...parFichier].filter(([f]) => /\.jsx?$/.test(f) && !HORS.test(f) && fs.existsSync(f));
}

function principal() {
  let base;
  try { base = git('merge-base', process.argv[2] || 'origin/main', 'HEAD').trim(); } catch {
    console.log('lint:textes : origin/main n’est pas connue ici, aucun texte n’a été relu.');
    return 0;
  }
  const candidats = [];
  const fichiers = lignesAjoutees(base);
  for (const [f, lignes] of fichiers) {
    const source = fs.readFileSync(f, 'utf8');
    const brutes = source.split(/\r?\n/);
    for (const t of textesDe(source)) {
      const ajoutee = !lignes || Array.from({ length: t.fin - t.debut + 1 }, (_, i) => t.debut + i).some((n) => lignes.has(n));
      if (!ajoutee || /texte-libre\s*:/.test(`${brutes[t.debut - 2] ?? ''}\n${brutes[t.debut - 1]}`)) continue;
      if (!candidats.some((c) => c.texte === t.texte)) candidats.push({ ...t, fichier: f });
    }
  }
  // Tout ce qui se lisait déjà : le code et les glossaires de la base, lus en une
  // fois (un appel de git par texte prenait neuf secondes).
  let connues = '';
  if (candidats.length) {
    const cles = candidats.map((c) => c.cle.split(/\r?\n/)[0]).filter(Boolean);
    try { connues = lancer(['grep', '-hF', '-f', '-', base, '--', 'src'], `${cles.join('\n')}\n`); } catch { connues = ''; }
  }
  const neufs = candidats.filter((c) => !connues.includes(c.cle));
  const refus = neufs.flatMap((n) => fautes(n.texte).map((dit) => `  ${n.fichier}:${n.debut}\n    « ${n.texte} »\n    ${dit}`));
  console.log(`lint:textes : ${neufs.length} texte${neufs.length > 1 ? 's neufs' : ' neuf'} dans ${fichiers.length} fichier${fichiers.length > 1 ? 's changés' : ' changé'}, ${refus.length} refus.`);
  if (refus.length) { console.log(refus.join('\n')); return 1; }
  if (neufs.length) {
    console.log('À relire à voix haute avec Formulation.md, un par un :');
    for (const n of neufs) console.log(`  - ${n.texte}${remarques(n.texte).map((r) => `\n      ${r}`).join('')}`);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = principal();
