// ─────────────────────────────────────────────────────────────────────────────
// Parité des glossaires de traduction (src/i18n/glossary.js ↔ glossaryEs.js
// ↔ glossaryDe.js ↔ glossaryIt.js ↔ glossaryPt.js).
//
// Les cinq tables sont indexées sur la même chaîne française. Une clé absente
// d'une table ne casse rien, mais la chaîne part à l'IA dans cette langue :
// plus lente, en ligne seulement, et payante à chaque établissement. D'où ce
// contrôle, branché sur `npm run lint`. L'anglais sert de référence : chaque
// autre table doit avoir exactement ses clés.
//
// Les clés sont indexées sur leur cœur, ponctuation d'entourage retirée comme
// le moteur la retire du texte affiché (glossaryEntryCore). Une clé ponctuée
// est donc normalisée d'office ; restent deux cas que l'indexation ne peut pas
// trancher seule, contrôlés ici :
//   · deux clés de même cœur (« Chargement » et « Chargement… ») traduites
//     différemment : une seule des deux peut s'afficher ;
//   · une clé ou une traduction réduite à de la ponctuation : rien à indexer.
//
// Une clé à place (« Dans # jours », « Supprimer {x} », src/i18n/compose.js) garde
// les mêmes places dans les cinq langues, et ses nombres dans le même ordre.
//
// Usage : npm run lint:glossary
// Sortie non nulle si une clé manque d'un côté, si une traduction est vide ou
// si l'un des cas ci-dessus se présente.
// ─────────────────────────────────────────────────────────────────────────────
import { PLACE, UI_GLOSSARY, glossaryEntryCore } from '../src/i18n/glossary.js';
import { tenir } from '../src/i18n/compose.js';
import { UI_GLOSSARY_ES } from '../src/i18n/glossaryEs.js';
import { UI_GLOSSARY_DE } from '../src/i18n/glossaryDe.js';
import { UI_GLOSSARY_IT } from '../src/i18n/glossaryIt.js';
import { UI_GLOSSARY_PT } from '../src/i18n/glossaryPt.js';

const tables = { en: UI_GLOSSARY, es: UI_GLOSSARY_ES, de: UI_GLOSSARY_DE, it: UI_GLOSSARY_IT, pt: UI_GLOSSARY_PT };
const fichiers = { es: 'glossaryEs.js', de: 'glossaryDe.js', it: 'glossaryIt.js', pt: 'glossaryPt.js' };
const problems = [];
const places = (texte) => (texte.match(PLACE) || []).sort().join(' ');
// L'unité de chaque nombre, dans l'ordre : « à # °C à # h # » garde le degré d'abord.
const unites = (texte) => [...texte.matchAll(/(CHF )?#( ?(?:°C|CHF|%|kg))?/g)].map(([, avant, apres]) => (avant || apres || '').trim()).join(',');

const keys = (t) => new Set(Object.keys(t));
const en = keys(UI_GLOSSARY);

for (const [lang, fichier] of Object.entries(fichiers)) {
  const autre = keys(tables[lang]);
  for (const k of en) if (!autre.has(k)) problems.push(`${fichier} : clé manquante ${JSON.stringify(k)}`);
  for (const k of autre) if (!en.has(k)) problems.push(`glossary.js : clé manquante ${JSON.stringify(k)} (présente dans ${fichier})`);
}

let ponctuees = 0;
for (const [lang, table] of Object.entries(tables)) {
  const parCoeur = new Map();   // cœur → [clé, traduction indexée]
  for (const [k, v] of Object.entries(table)) {
    if (typeof v !== 'string' || !v.trim()) {
      problems.push(`${lang} : traduction vide pour ${JSON.stringify(k)}`);
      continue;
    }
    if (places(k) !== places(v)) {
      problems.push(`${lang} : ${JSON.stringify(v)} ne porte pas les places de sa clé ${JSON.stringify(k)}`);
      continue;
    }
    if (unites(k) !== unites(v)) {
      problems.push(`${lang} : ${JSON.stringify(v)} change l'ordre des nombres de sa clé ${JSON.stringify(k)}`);
      continue;
    }
    const { core, out } = glossaryEntryCore(tenir(k), tenir(v));
    if (core !== k && lang === 'en') ponctuees += 1;
    if (!core) {
      problems.push(`${lang} : la clé ${JSON.stringify(k)} n'a ni lettre ni chiffre, aucun texte affiché ne peut l'atteindre`);
      continue;
    }
    if (!out) {
      problems.push(`${lang} : ${JSON.stringify(v)} (clé ${JSON.stringify(k)}) ne garde rien une fois la ponctuation de la clé retirée`);
      continue;
    }
    const deja = parCoeur.get(core);
    if (!deja) { parCoeur.set(core, [k, out]); continue; }
    if (deja[1] !== out) {
      problems.push(
        `${lang} : ${JSON.stringify(deja[0])} et ${JSON.stringify(k)} s'affichent tous deux ${JSON.stringify(core)} `
        + `une fois la ponctuation retirée, mais se traduisent ${JSON.stringify(deja[1])} et ${JSON.stringify(out)} : `
        + 'une seule des deux traductions peut sortir, aligner les deux ou supprimer la clé ponctuée',
      );
    }
  }
}

if (problems.length) {
  console.error(`Glossaires désalignés (${problems.length}) :`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`Glossaires alignés : ${en.size} clés en anglais, en espagnol, en allemand, en italien et en portugais (dont ${ponctuees} ponctuées, indexées sur leur cœur, et ${[...en].filter((k) => places(k)).length} modèles).`);
