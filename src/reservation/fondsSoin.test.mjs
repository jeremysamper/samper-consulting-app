import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FONDS_SOIN } from './fondsSoin.js';
import { accentDuSite, contraste } from '../publique/accent.js';

const feuille = fs.readFileSync(new URL('./soin.css', import.meta.url), 'utf8');
// Les jetons d'une règle de la feuille.
const jetons = (selecteur) => {
  const debut = feuille.indexOf(`\n${selecteur} {`);
  assert.ok(debut >= 0, `règle absente : ${selecteur}`);
  const bloc = feuille.slice(debut, feuille.indexOf('}', debut));
  return Object.fromEntries([...bloc.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
};
const themes = { light: jetons('.soin'), dark: jetons('.soin[data-theme="dark"]') };

test('les fonds du trait d’un choix sont ceux de la feuille', () => {
  for (const [theme, j] of Object.entries(themes)) assert.deepEqual(FONDS_SOIN[theme], [j['--zone'], j['--selection'], j['--bg']], theme);
});

test('la palette du spa se lit : textes à 4,5, trait d’un choix à 3', () => {
  for (const [theme, j] of Object.entries(themes)) {
    const lisible = (encre, fond, seuil) => assert.ok(contraste(j[encre], j[fond]) >= seuil, `${theme} ${encre} sur ${fond} : ${contraste(j[encre], j[fond]).toFixed(2)}`);
    for (const fond of ['--bg', '--zone', '--ton-doux', '--selection', '--piste']) {
      for (const encre of ['--text', '--text2', '--text3']) lisible(encre, fond, 4.5);
      lisible('--accent-encre', fond, 3);
    }
    lisible('--on-accent', '--accent', 4.5);
    lisible('--danger-text', '--danger-bg', 4.5);
    for (const fond of ['--zone', '--ton-doux', '--selection']) lisible('--danger-text', fond, 4.5);
    lisible('--carte-ciel-texte', '--carte-ciel', 4.5);
  }
});

test('couleur du site : gardée quand elle se voit, sinon l’encre de la page', () => {
  assert.equal(accentDuSite('#7a2e12', false, FONDS_SOIN.light)['--accent-encre'], '#7a2e12');
  assert.equal(accentDuSite('#e8c9a0', false, FONDS_SOIN.light)['--accent-encre'], 'var(--text)');
  assert.equal(accentDuSite('#003042', true, FONDS_SOIN.dark)['--accent-encre'], 'var(--text)');
});
