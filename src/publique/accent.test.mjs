import test from 'node:test';
import assert from 'node:assert/strict';
import { accentDuSite, contraste, luminance } from './accent.js';

test('sans couleur, ou couleur illisible, la page garde ses jetons', () => {
  assert.equal(accentDuSite(null), undefined);
  assert.equal(accentDuSite('rouge'), undefined);
  assert.equal(accentDuSite('#fff'), undefined);
});

test('luminance et contraste : les bornes connues', () => {
  assert.equal(luminance('#000000'), 0);
  assert.equal(Math.round(luminance('#ffffff') * 1000), 1000);
  assert.equal(Math.round(contraste('#000000', '#ffffff')), 21);
  assert.equal(contraste('#123456', '#123456'), 1);
});

test('le texte du bouton plein reste lisible sur toute couleur', () => {
  for (const hex of ['#003042', '#7a2e12', '#8a6d3b', '#e2b714', '#f5e4a8', '#ff0000', '#777777', '#ffffff', '#000000', '#2f6f77']) {
    const j = accentDuSite(hex);
    assert.ok(contraste(hex, j['--on-accent']) >= 4.4, `${hex} : ${contraste(hex, j['--on-accent']).toFixed(2)}`);
  }
});

test('le trait d’un choix prend la couleur du site, ou l’encre quand elle ne se voit pas', () => {
  assert.equal(accentDuSite('#7a2e12')['--accent-encre'], '#7a2e12');
  assert.equal(accentDuSite('#f5e4a8')['--accent-encre'], 'var(--text)');
  assert.equal(accentDuSite('#003042', true)['--accent-encre'], 'var(--text)');
  assert.equal(accentDuSite('#98bac2', true)['--accent-encre'], '#98bac2');
});
