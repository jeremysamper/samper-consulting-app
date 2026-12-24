import test from 'node:test';
import assert from 'node:assert/strict';
import { ageSaisie, estUneSaisie, suivreSaisies } from './saisieEnCours.js';

// Un document réduit à ce que le suivi lui demande.
function faireDocument() {
  const ecoutes = {};
  const doc = {
    fenetres: [],
    brouillon: null,
    querySelector: (s) => (s === '[data-brouillon]' ? doc.brouillon : null),
    addEventListener: (type, f) => { ecoutes[type] = f; },
    removeEventListener: (type) => { delete ecoutes[type]; },
    querySelectorAll: () => doc.fenetres,
    entrer: (el) => ecoutes.focusin?.({ target: el }),
    ecrire: (el, texte) => { el.value = texte; ecoutes.input?.({ target: el }); },
  };
  return doc;
}
const champ = (plus = {}) => ({
  tagName: 'INPUT', type: 'text', value: '', isConnected: true, libre: false, fenetre: null,
  getAttribute: () => null,
  closest(s) { return s === '[data-saisie-libre]' ? (this.libre ? this : null) : this.fenetre; },
  ...plus,
});

test('ce qui compte comme une saisie', () => {
  assert.equal(estUneSaisie(champ()), true);
  assert.equal(estUneSaisie(champ({ type: 'number' })), true);
  assert.equal(estUneSaisie(champ({ tagName: 'TEXTAREA' })), true);
  assert.equal(estUneSaisie(champ({ tagName: 'DIV', isContentEditable: true })), true);
  for (const type of ['search', 'checkbox', 'radio', 'file', 'password']) assert.equal(estUneSaisie(champ({ type })), false, type);
  assert.equal(estUneSaisie(champ({ getAttribute: () => 'searchbox' })), false);
  assert.equal(estUneSaisie(champ({ readOnly: true })), false);
  assert.equal(estUneSaisie(champ({ libre: true })), false);
  assert.equal(estUneSaisie(champ({ tagName: 'BUTTON' })), false);
  assert.equal(estUneSaisie(null), false);
});

test('un texte écrit retient, un texte enregistré ou effacé ne retient plus', () => {
  const doc = faireDocument();
  const arreter = suivreSaisies(doc);
  const a = champ({ value: 'Velouté' });
  doc.entrer(a);
  assert.equal(ageSaisie(Date.now(), 0, doc), null);
  doc.ecrire(a, 'Velouté de courge');
  assert.ok(ageSaisie(Date.now(), 0, doc) < 1000);
  assert.ok(ageSaisie(Date.now() + 60000, 0, doc) >= 59000);
  // Revenir dans le champ ne change pas son point de départ.
  doc.entrer(a);
  a.value = 'Velouté';
  assert.equal(ageSaisie(Date.now(), 0, doc), null);
  doc.ecrire(a, 'Velouté froid');
  a.isConnected = false; // la fenêtre s'est fermée
  assert.equal(ageSaisie(Date.now(), 0, doc), null);
  const b = champ();
  doc.entrer(b);
  doc.ecrire(b, 'Bonjour');
  b.value = '  '; // message envoyé
  assert.equal(ageSaisie(Date.now(), 0, doc), null);
  arreter();
});

test('la saisie la plus récente donne son âge', () => {
  const doc = faireDocument();
  const arreter = suivreSaisies(doc);
  const vieux = champ();
  doc.ecrire(vieux, 'hier');
  const plusTard = Date.now() + 5000;
  const neuf = champ();
  const vrai = Date.now;
  Date.now = () => plusTard;
  doc.ecrire(neuf, 'maintenant');
  Date.now = vrai;
  assert.equal(ageSaisie(plusTard + 100, 0, doc), 100);
  arreter();
});

test('une fenêtre ouverte avec un champ a l\'âge du dernier geste', () => {
  const doc = faireDocument();
  const arreter = suivreSaisies(doc);
  const fenetre = (champs) => ({ querySelectorAll: () => champs });
  doc.fenetres = [fenetre([])];
  assert.equal(ageSaisie(10000, 4000, doc), null);
  doc.fenetres = [fenetre([champ({ type: 'search' })])];
  assert.equal(ageSaisie(10000, 4000, doc), null);
  doc.fenetres = [fenetre([champ({ type: 'search' }), champ()])];
  assert.equal(ageSaisie(10000, 4000, doc), 6000);
  arreter();
});

test('une fenêtre où l\'on a choisi quelque chose retient jusqu\'à sa fermeture', () => {
  const doc = faireDocument();
  const arreter = suivreSaisies(doc);
  const fenetre = { isConnected: true };
  // Une recherche et une case libre ne comptent pas.
  doc.ecrire(champ({ type: 'search', fenetre }), 'beurre');
  doc.ecrire(champ({ type: 'checkbox', fenetre, libre: true }), 'on');
  assert.equal(ageSaisie(10000, 4000, doc), null);
  // Hors d'une fenêtre, une case s'enregistre au toucher.
  doc.ecrire(champ({ type: 'checkbox' }), 'on');
  assert.equal(ageSaisie(10000, 4000, doc), null);
  // Étape suivante : la case cochée a quitté l'écran, la fenêtre reste.
  doc.ecrire(champ({ type: 'checkbox', fenetre, isConnected: false }), 'on');
  assert.equal(ageSaisie(10000, 4000, doc), 6000);
  fenetre.isConnected = false;
  assert.equal(ageSaisie(10000, 4000, doc), null);
  arreter();
});

test('un travail gardé en mémoire retient, même sans champ à l\'écran', () => {
  const doc = faireDocument();
  const arreter = suivreSaisies(doc);
  assert.equal(ageSaisie(10000, 4000, doc), null);
  doc.brouillon = {};
  assert.equal(ageSaisie(10000, 4000, doc), 6000);
  doc.brouillon = null; // enregistré
  assert.equal(ageSaisie(10000, 4000, doc), null);
  arreter();
});
