import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cssImpressionPage, estAppareilAndroid, regrouperIdentiques } from './impressionPage.js';

const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 15; SM-X230) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const SAMSUNG_INTERNET = 'Mozilla/5.0 (Linux; Android 15; SM-X230) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Safari/537.36';
const CHROME_ANDROID_VERSION_ORDINATEUR = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const IPAD_VERSION_ORDINATEUR = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const CHROMEBOOK = 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';

test('Android reconnu, navigateur Chrome ou Samsung Internet', () => {
  assert.equal(estAppareilAndroid({ userAgent: CHROME_ANDROID, maxTouchPoints: 5 }), true);
  assert.equal(estAppareilAndroid({ userAgent: SAMSUNG_INTERNET, maxTouchPoints: 5 }), true);
});

test('tablette Android en version pour ordinateur : Linux et écran tactile', () => {
  assert.equal(estAppareilAndroid({ userAgent: CHROME_ANDROID_VERSION_ORDINATEUR, maxTouchPoints: 5 }), true);
  assert.equal(estAppareilAndroid({ userAgent: CHROME_ANDROID_VERSION_ORDINATEUR, maxTouchPoints: 0, userAgentData: { platform: 'Android' } }), true);
});

test('iPad, Chromebook, ordinateur et Linux sans écran tactile gardent leur chemin', () => {
  assert.equal(estAppareilAndroid({ userAgent: IPAD_VERSION_ORDINATEUR, maxTouchPoints: 5 }), false);
  assert.equal(estAppareilAndroid({ userAgent: CHROMEBOOK, maxTouchPoints: 10 }), false);
  assert.equal(estAppareilAndroid({ userAgent: WINDOWS, maxTouchPoints: 10 }), false);
  assert.equal(estAppareilAndroid({ userAgent: CHROME_ANDROID_VERSION_ORDINATEUR, maxTouchPoints: 0 }), false);
  assert.equal(estAppareilAndroid(null), false);
});

test('une image par étiquette différente, l\'ordre du lot conservé', () => {
  const a = ['Guacamole'];
  const b = ['Abricots'];
  const lot = [{ lignes: a }, { lignes: a }, { lignes: b }, { lignes: a }, { lignes: b }];
  const { uniques, ordre } = regrouperIdentiques(lot, e => e.lignes);
  assert.equal(uniques.length, 2);
  assert.equal(uniques[0].lignes, a);
  assert.equal(uniques[1].lignes, b);
  assert.deepEqual(ordre, [0, 0, 1, 0, 1]);
  assert.deepEqual(regrouperIdentiques([]), { uniques: [], ordre: [] });
});

test('la page imprimée a la taille exacte de l\'étiquette, sans marge', () => {
  const css = cssImpressionPage({ largeurMm: 62.00001, hauteurMm: 28.99999 });
  assert.match(css, /@page \{ size: 62mm 29mm; margin: 0; \}/);
  assert.match(css, /#impression-page img \{ display: block; width: 62mm; height: 29mm;/);
  assert.match(css, /body > :not\(#impression-page\) \{ display: none !important; \}/);
});
