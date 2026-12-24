import test from 'node:test';
import assert from 'node:assert/strict';

// Historique simulé : la pile du navigateur, avec un retour asynchrone.
function installer(etatInitial = null) {
  const pile = [etatInitial];
  let at = 0;
  const ecouteurs = new Set();
  const history = {
    get state() { return pile[at]; },
    pushState(s) { pile.splice(at + 1); pile.push(s); at += 1; },
    replaceState(s) { pile[at] = s; },
    go(n) { at += n; queueMicrotask(() => ecouteurs.forEach((f) => f({ state: pile[at] }))); },
    back() { this.go(-1); },
  };
  globalThis.window = {
    history,
    addEventListener: (_, f) => ecouteurs.add(f),
    removeEventListener: (_, f) => ecouteurs.delete(f),
  };
  return { history, pile };
}
const attendre = () => new Promise((r) => { setTimeout(r, 5); });
let n = 0;
const charger = () => { n += 1; return import(`./historyNav.js?v=${n}`); };

test('retour : la page retrouve l\'espace d\'où elle avait été ouverte', async () => {
  installer();
  const nav = await charger();
  const vues = [];
  nav.startHistory('espace_cuisine', (p) => vues.push(p));
  nav.poserEspace('cuisine');
  nav.pushPage('planning');
  nav.pushPage('espace_salle');
  nav.poserEspace('salle');
  nav.pushPage('caisse');
  assert.equal(nav.espaceCourant(), 'salle');
  nav.goBack();
  await attendre();
  nav.goBack();
  await attendre();
  assert.deepEqual(vues, ['espace_salle', 'planning']);
  assert.equal(nav.espaceCourant(), 'cuisine');
});

test('rechargement : l\'espace tient pour la même page, pas pour une autre', async () => {
  installer({ sc: 1, idx: 3, page: 'planning', espace: 'cuisine' });
  let nav = await charger();
  nav.startHistory('planning', () => {});
  assert.equal(nav.espaceCourant(), 'cuisine');
  assert.equal(window.history.state.idx, 3);

  installer({ sc: 1, idx: 3, page: 'planning', espace: 'cuisine' });
  nav = await charger();
  nav.startHistory('previsions', () => {});
  assert.equal(nav.espaceCourant(), null);
});

test('un calque garde l\'espace, une navigation différée aussi', async () => {
  const { history } = installer();
  const nav = await charger();
  const vues = [];
  nav.startHistory('planning', (p) => vues.push(p));
  nav.poserEspace('administratif');
  const fermer = nav.pushLayer('tiroir', () => {});
  assert.equal(history.state.espace, 'administratif');
  assert.equal(history.state.layer, 'tiroir');
  fermer();
  nav.pushPage('documents');
  await attendre();
  assert.equal(history.state.page, 'documents');
  assert.equal(history.state.espace, 'administratif');
});
