// ─────────────────────────────────────────────────────────────────────────────
// Un titre est le nom de la chose, jamais une phrase parlée.
//
// « C'est combien ? », « Ce qu'il faut dire », « Qui est à cette table ? » ont
// été refusés par Jérémy (23.12.2026) : « Menus et prix », « Réponses de la
// maison », « Client de la table ». La règle entière : .claude/rules/textes.md.
//
// Ce contrôle lit les titres de src/ : balises h1 à h6, summary et legend,
// composants TitreSection, attribut ou propriété `titre`, `title` d'un composant.
// Il refuse un titre qui commence comme une question ou une phrase (Ce que, Qui,
// Quoi, Où, Comment, Combien, Pourquoi, D'où, À quoi, Je, J', C'est, On), et une
// question qui n'est pas une confirmation (« Supprimer la fiche ? » reste permis,
// elle commence par son verbe).
//
// Dans les titres et dans les libellés courts (tuiles, onglets, états, tables
// TITRES), il refuse aussi l'article de trop : « Les arrivées du jour » s'écrit
// « Arrivées du jour ». Une phrase garde son article (« Le bon offre »).
//
// Partout dans src/, il refuse un pluriel qui n'est pas un mot entier :
// « 3 fiche(s) », ou un « s » ajouté dans le JSX, que la traduction lit comme un
// mot à part (« Gedeck s »). S'écrit `n > 1 ? 'couverts' : 'couvert'`.
//
// Usage :
//   npm run lint:titres
//   node scripts/check-titres.mjs [racine]   # défaut : ./src
//
// Exception assumée : `titre-libre : la raison` en commentaire, sur la ligne ou
// sur celle d'avant.
//
// Angle mort : un titre assemblé (`${n} fiches`, morceaux de JSX) n'est lu que
// par son premier morceau de texte.
// ─────────────────────────────────────────────────────────────────────────────
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.argv[2] || 'src';

// Ces pages parlent au client : une question y est à sa place. La FAQ est en
// pause, la démo et les glossaires n'affichent rien eux-mêmes.
const HORS = /[\\/](i18n|demo|legacy|faq)[\\/]|^src[\\/](reservation|carte|carteDigitale|chambre)[\\/]|[\\/](?:CommandeQr\.jsx|redirectionQr\.js)$|\.test\.m?js$/;
// « Où » finit par un accent : la fin de mot se lit par l'absence de lettre.
const PARLE = /^(?:Ce (?:que|qui|dont)|Ce qu['’]|Qui|Quoi|Quel(?:le)?s?|Où|Comment|Combien|Pourquoi|Quand|D['’]où|À (?:qui|quoi)|De quoi|Je|J['’]|C['’]est|On|Est-ce)(?:(?<=['’])|(?!\p{L}))/u;
// « Les arrivées du jour » : un article, puis quatre mots au plus, sans verbe.
const ARTICLE = /^(?:(?:Le|La|Les|Un|Une)\s|L['’])/;
const PHRASE = /\s(?:est|sont|sera|seront|a|ont|n['’]\S*|ne|se|passe|finit|offre|couvre|compte|reste|garde|vient|part|suit|devient|plus|moins|fois)(?:\s|$)|^(?:Les?|La)\s\S+(?:er|ir|tre|dre)(?:\s|$)/;
const articleDeTrop = (t) => ARTICLE.test(t) && t.split(/\s/).length <= 6 && !/[.;:]/.test(t) && !PHRASE.test(t);
const CONFIRMATION = /^(?:Ne plus |Se |S['’]|Tout |Déjà )?[A-ZÀ-Üa-zà-ü]+(?:er|ir|re|oir)\b/;

const CITE = `(?:"([^"\\n]+)"|'((?:[^'\\\\\\n]|\\\\.)+)'|\`([^\`$\\n]+))`;
const LUS = [
  new RegExp(`<(?:h[1-6]|summary|legend|TitreSection|SectionTitre)\\b[^>]*>\\s*([^<{\\n][^<{]*)`, 'g'),
  new RegExp(`<(?:h[1-6]|summary|legend|TitreSection|SectionTitre)\\b[^>]*>\\s*\\{[^}\\n]{0,80}?${CITE}`, 'g'),
  new RegExp(`\\btitre=(?:\\{[^}\\n]{0,80}?)?${CITE}`, 'g'),
  new RegExp(`<[A-Z][\\w.]*\\b[^>\\n]*?\\btitle=(?:\\{[^}\\n]{0,80}?)?${CITE}`, 'g'),
  new RegExp(`\\btitre\\s*:\\s*(?:[^,\\n'"\`]{0,80}?\\?\\s*)?${CITE}`, 'g'),
];
// Les libellés courts : seul l'article de trop y est lu.
const COURTS = [
  new RegExp(`\\b(?:libelle|label|sous|sousTitre|etat|nom)(?:=|\\s*:\\s*)${CITE}`, 'g'),
  new RegExp(`<(?:Btn|option)\\b[^>]*>\\s*([^<{\\n]+)`, 'g'),
];
const TABLES = /\b(?:const|let)\s+TITRES?\w*\s*=\s*\{([^}]*)\}/g;
const ENTITES = { '&apos;': "'", '&#39;': "'", '&nbsp;': ' ', '&laquo;': '«', '&raquo;': '»', '&amp;': '&' };
const net = (t) => t.replace(/&[a-z#0-9]+;/g, (m) => ENTITES[m] ?? m).replace(/\\(['"])/g, '$1').replace(/\s+/g, ' ').trim();

const fichiers = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name);
  if (e.isDirectory()) return fichiers(p);
  return /\.jsx?$/.test(e.name) && !HORS.test(p) ? [p] : [];
});

// Un pluriel est un mot entier : ni « (s) », ni un « s » dans son propre nœud.
const PARENTHESE = /\p{L}{2,}\([sx]\)\s+\p{L}{2,}/u;
const COLLE = /(?:\p{L}|\$?\{[^{}\n]*\})\{[^{}\n]*\?\s*(['"])(?:s|x|e|es|nt)\1\s*:\s*(?:''|"")\s*\}/u;

let lus = 0;
const refus = [];
for (const f of fichiers(ROOT)) {
  const code = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  const lignes = code.split('\n');
  const vus = new Set();
  lignes.forEach((ligne, i) => {
    if (/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(ligne) || [ligne, lignes[i - 1] || ''].some((x) => x.includes('titre-libre'))) return;
    const m = ligne.replace(/`[^`]*`/g, '').match(COLLE) || ligne.match(PARENTHESE);
    if (m) refus.push(`${f.split(path.sep).join('/')}:${i + 1}  pluriel à écrire en entier : ${m[0]}`);
  });
  for (const re of LUS) {
    for (const m of code.matchAll(re)) {
      const titre = net(m.slice(1).find(Boolean) || '');
      if (!/[a-zà-ÿ]{2}/i.test(titre)) continue;
      const l = code.slice(0, m.index + m[0].length).split('\n').length;
      if (/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(lignes[l - 1]) || vus.has(`${l} ${titre}`)) continue;
      vus.add(`${l} ${titre}`);
      lus += 1;
      const question = /\?$/.test(titre) && !CONFIRMATION.test(titre);
      if (!question && !PARLE.test(titre) && !articleDeTrop(titre)) continue;
      if ([l, l - 1].some((n) => (lignes[n - 1] || '').includes('titre-libre'))) continue;
      refus.push(`${f.split(path.sep).join('/')}:${l}  ${titre}`);
    }
  }
  const courts = COURTS.flatMap((re) => [...code.matchAll(re)].map((m) => [m.index + m[0].length, net(m.slice(1).find(Boolean) || '')]));
  for (const m of code.matchAll(TABLES)) {
    for (const x of m[1].matchAll(new RegExp(`:\\s*${CITE}`, 'g'))) courts.push([m.index + m[0].indexOf(x[0]) + x[0].length, net(x.slice(1).find(Boolean) || '')]);
  }
  for (const [place, titre] of courts) {
    lus += 1;
    if (!articleDeTrop(titre) && !(/\?$/.test(titre) && PARLE.test(titre))) continue;
    const l = code.slice(0, place).split('\n').length;
    if (/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(lignes[l - 1]) || vus.has(`${l} ${titre}`)) continue;
    if ([l, l - 1].some((n) => (lignes[n - 1] || '').includes('titre-libre'))) continue;
    vus.add(`${l} ${titre}`);
    refus.push(`${f.split(path.sep).join('/')}:${l}  ${titre}`);
  }
}

if (!lus) { console.error('Aucun titre lu : le contrôle est en panne.'); process.exit(1); }
if (refus.length) {
  console.error(`${refus.length} titre(s) à écrire comme le nom de la chose (.claude/rules/textes.md) :\n${refus.map((r) => `  ${r}`).join('\n')}`);
  process.exit(1);
}
console.log(`Titres : 0 à reprendre, ${lus} lus.`);
