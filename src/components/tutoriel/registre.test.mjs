import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES_TUTORIEL, SANS_INVITATION } from './pagesTutoriel.js';
import { TUTORIELS } from './registre.js';
import { aplatir, lierGuillemets, selecteurs } from './tutorielLogique.js';
import { VIDEOS } from './videos.js';
import { splitAffixes } from '../../i18n/affixes.js';
import { assembler } from '../../i18n/compose.js';
import { loadGlossary, lookupGlossary } from '../../i18n/glossary.js';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const etapes = Object.entries(TUTORIELS).flatMap(([page, liste]) => aplatir(liste).map((e) => ({ ...e, page })));

test('la liste lue par la coque est celle du registre', () => {
  assert.deepEqual([...PAGES_TUTORIEL].sort(), Object.keys(TUTORIELS).sort());
  assert.ok(SANS_INVITATION.has('kds') && SANS_INVITATION.has('caisse'));
});

test('une étape : un titre, deux phrases courtes, une cible ; un écran ouvert se referme', () => {
  etapes.forEach((e) => {
    const nom = `${e.page}, ${e.titre}`;
    assert.ok(e.titre && e.texte && selecteurs(e.cible).length, nom);
    assert.equal(Boolean(e.ouvre), Boolean(e.fermer), `${nom} : dedans et fermer vont ensemble`);
    assert.match(e.texte, /^\p{Lu}.*\.$/u, nom);
    const phrases = e.texte.split(/(?:\.)\s+/);
    assert.ok(phrases.length <= 2, `${nom} : deux phrases au plus`);
    phrases.forEach((p) => assert.ok(p.split(/\s+/).length <= 25, `${nom} : ${p}`));
    // Les deux-points d'une heure (19:00) ne sont pas une ponctuation.
    assert.doesNotMatch(e.texte, /[;()]|:(?!\d\d)|veuillez|impossible/i, nom);
  });
});

// Un écran repris peut perdre le repère qu'un tutoriel vise : l'étape
// disparaîtrait sans un mot. Chaque classe, attribut et valeur d'un sélecteur
// est donc cherché dans les fichiers de src/.
const lire = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => {
  const p = path.join(d, f.name);
  if (f.isDirectory()) return f.name === 'i18n' || f.name === 'tutoriel' ? [] : lire(p);
  return /\.jsx?$/.test(f.name) ? [fs.readFileSync(p, 'utf8')] : [];
});

test('chaque cible existe encore dans l’app', () => {
  const code = lire(SRC).join('\n');
  // Un attribut posé d'un nom assemblé : `data-choix-${nom}`, `pertes-${nom}`,
  // `mep-jeter-${i.id}`, data-geste={id}.
  const assembles = { 'pertes-motif': 'pertes-${nom}', 'mep-jeter-': 'mep-jeter-${', 'ui-btn--success': 'ui-btn--${' };
  const perdus = [];
  etapes.forEach((e) => {
    [...selecteurs(e.cible), ...selecteurs(e.fermer)].forEach((s) => {
      const noms = [
        ...[...s.matchAll(/\.([\w-]+)/g)].map((m) => m[1]),
        ...[...s.matchAll(/\[([\w-]+)/g)].map((m) => m[1]),
        ...[...s.matchAll(/="([^"]+)"/g)].map((m) => m[1]),
      ];
      noms.forEach((n) => { if (!code.includes(assembles[n] || n)) perdus.push(`${e.page} : ${s} (${n})`); });
    });
  });
  assert.deepEqual(perdus, []);
});

test('chaque texte est dans les cinq glossaires', async () => {
  await Promise.all(['es', 'de', 'it', 'pt'].map((l) => loadGlossary(l)));
  const textes = new Set([
    'Tutoriel', 'Fermer le tutoriel', 'Retour', 'Suivant', 'Terminer', 'Commencer', 'Plus tard', 'sur',
    'Découvrez cet écran en quelques étapes.',
    'Nous n’avons pas pu afficher le tutoriel sur cet écran. Vous pouvez l’ouvrir depuis l’accueil du module.',
    ...etapes.flatMap((e) => [e.titre, e.texte]),
  ]);
  const manquants = [...textes].flatMap((t) => ['en', 'es', 'de', 'it', 'pt'].filter((l) => !lookupGlossary(t, l)).map((l) => `${l} : ${t}`));
  assert.deepEqual(manquants, []);
});

// L'écran remet derrière une traduction la ponctuation du français : une phrase
// qui finit par un nom entre guillemets les garde dans toutes les langues.
test('chaque phrase affichée ferme les guillemets de sa langue', async () => {
  await Promise.all(['es', 'de', 'it', 'pt'].map((l) => loadGlossary(l)));
  const faux = etapes.flatMap((e) => ['en', 'es', 'de', 'it', 'pt'].flatMap((l) => {
    const { pre, core, post } = splitAffixes(lierGuillemets(e.texte)); // tel que l'écran l'affiche
    const dit = assembler(pre, lookupGlossary(core, l) || '', post, l, core);
    const [ouvre, ferme, etranger] = l === 'en' ? ['“', '”', /[«»]/] : ['«', '»', /« | »|[“”]/];
    return etranger.test(dit) || dit.split(ouvre).length !== dit.split(ferme).length ? [`${l} : ${dit}`] : [];
  }));
  assert.deepEqual(faux, []);
});

test('chaque tutoriel a sa vidéo, son image et des phrases tirées de ses étapes', () => {
  const dossier = path.resolve(SRC, '../public/tutoriels');
  assert.deepEqual(Object.keys(VIDEOS).sort(), Object.keys(TUTORIELS).sort());
  Object.entries(VIDEOS).forEach(([page, { duree, phrases }]) => {
    ['mp4', 'jpg'].forEach((x) => assert.ok(fs.statSync(path.join(dossier, `${page}.${x}`)).size > 5000, `${page}.${x}`));
    const titres = new Set(aplatir(TUTORIELS[page]).map((e) => e.titre));
    phrases.forEach(([, titre]) => assert.ok(titres.has(titre), `${page} : ${titre}`));
    assert.equal(phrases[0][0], 0, page);
    phrases.forEach(([t], i) => assert.ok(t < duree && (!i || t > phrases[i - 1][0]), `${page} : instants`));
  });
});
