// Lancer : node --test src/carteDigitale/identite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import {
  IDENTITE_DEFAUT, PAIRES, PAIRE_DEFAUT, contraste, contrasteTexte, couleurNormalisee, identiteAppliquee, identiteValide, refusIdentite,
} from './identite.js';

test('forme : exactement quatre clés, police et couleurs au format de la base', () => {
  assert.equal(identiteValide(IDENTITE_DEFAUT), true);
  assert.equal(identiteValide(null), false);
  assert.equal(identiteValide([]), false);
  assert.equal(identiteValide({ ...IDENTITE_DEFAUT, logo: 'x' }), false);
  const { accent, ...trois } = IDENTITE_DEFAUT;
  assert.equal(identiteValide(trois), false, accent);
  assert.equal(identiteValide({ ...IDENTITE_DEFAUT, papier: '#FFFFFF' }), false, 'majuscules refusées comme en base');
  assert.equal(identiteValide({ ...IDENTITE_DEFAUT, papier: '#fff' }), false);
  assert.equal(identiteValide({ ...IDENTITE_DEFAUT, police: 'Lora' }), false);
  assert.equal(identiteValide({ ...IDENTITE_DEFAUT, police: 'a'.repeat(41) }), false);
  assert.equal(identiteValide({ ...IDENTITE_DEFAUT, police: 'inconnue' }), true, 'la base accepte une clé inconnue');
});

test('appliquée : identité nulle ou fausse, défaut ; paire inconnue, paire par défaut', () => {
  assert.deepEqual(identiteAppliquee(null), IDENTITE_DEFAUT);
  assert.deepEqual(identiteAppliquee({ papier: '#000000' }), IDENTITE_DEFAUT);
  assert.equal(identiteAppliquee({ ...IDENTITE_DEFAUT, police: 'inconnue' }).police, PAIRE_DEFAUT);
  assert.equal(identiteAppliquee({ ...IDENTITE_DEFAUT, police: 'plex-sans', encre: '#101010' }).encre, '#101010');
});

test('couleur saisie : courte, sans dièse, majuscules, ramenée à #rrggbb', () => {
  assert.equal(couleurNormalisee('#1E6B40'), '#1e6b40');
  assert.equal(couleurNormalisee('1e6b40'), '#1e6b40');
  assert.equal(couleurNormalisee(' #FfF '), '#ffffff');
  assert.equal(couleurNormalisee('vert'), null);
  assert.equal(couleurNormalisee('#12345'), null);
});

test('contraste WCAG : noir sur blanc 21, refus sous 4,5', () => {
  assert.equal(Math.round(contraste('#000000', '#ffffff')), 21);
  assert.equal(contraste('#777777', '#ffffff') < 4.5, true);
  assert.equal(contraste('x', '#ffffff'), 0);
  assert.deepEqual(refusIdentite(IDENTITE_DEFAUT), []);
  assert.equal(refusIdentite({ ...IDENTITE_DEFAUT, encre: '#bbbbbb' }).length, 1);
  assert.match(refusIdentite({ ...IDENTITE_DEFAUT, accent: '#f6f1e7' })[0], /accent/);
  assert.match(refusIdentite({ ...IDENTITE_DEFAUT, police: 'inconnue' })[0], /catalogue/);
  assert.equal(refusIdentite(null).length, 1);
  assert.equal(contrasteTexte(contraste('#000000', '#ffffff')), '21,0 pour 1');
});

test('catalogue : chaque fichier de police est servi par l’app', () => {
  Object.values(PAIRES).forEach((p) => p.fichiers.forEach((f) => {
    assert.ok(existsSync(new URL(`../../public/fonts/menu/${f.fichier}`, import.meta.url)), f.fichier);
  }));
});

test('pile de la page : famille auto-hébergée puis repli, paire inconnue ramenée à la paire par défaut', async () => {
  const { pileCarte, familleCarte, PAIRE_DEFAUT, PAIRES } = await import('./identite.js');
  assert.equal(pileCarte('plex-sans'), `'carte-plex-sans',${PAIRES['plex-sans'].pile}`);
  assert.equal(pileCarte('inconnue'), `'${familleCarte(PAIRE_DEFAUT)}',${PAIRES[PAIRE_DEFAUT].pile}`);
});
