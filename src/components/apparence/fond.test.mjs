import assert from 'node:assert/strict';
import test from 'node:test';
import { apparenceCoque, fondValide, normaliserFond } from './fond.mjs';

const image = 'data:image/jpeg;base64,/9j/AA==';
test('un compte sans réglage conserve la coque intacte', () => {
  assert.deepEqual(normaliserFond(null), { mode: 'opaque', image: null });
  assert.equal(apparenceCoque(normaliserFond(null)).mode, undefined);
});
test('Opaque conserve l’image sans la transmettre aux styles de la coque', () => {
  const choix = normaliserFond({ mode: 'opaque', image });
  assert.equal(choix.image, image);
  assert.equal(apparenceCoque(choix).style, undefined);
});
test('le même fond est disponible dans les deux modes vitrés', () => {
  for (const mode of ['depoli', 'contraste']) {
    const coque = apparenceCoque(normaliserFond({ mode, image }));
    assert.equal(coque.mode, mode);
    assert.equal(coque.style['--jouanet-image-fond'], 'url("' + image + '")');
  }
});
test('pas d’URL distante, de SVG, de chaînes CSS ni d’image hors budget', () => {
  for (const valeur of ['https://example.com/image.jpg', 'data:image/svg+xml;base64,abc=', image + '");color:red', 'data:image/jpeg;base64,/9j/' + 'a'.repeat(400000)]) {
    assert.equal(fondValide(valeur), false);
    assert.equal(normaliserFond({ mode: 'depoli', image: valeur }).image, null);
  }
});
