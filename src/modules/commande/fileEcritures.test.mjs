// node --test : file d'écriture de la commande (fileEcritures.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerFile, fusionner } from './fileEcritures.js';

const pause = (ms) => new Promise(r => setTimeout(r, ms));
// Une attente se juge sur l'état, pas sur quelques millisecondes : sous Windows,
// ou quand la machine est chargée, une minuterie courte dure 15 ms et plus.
const jusqua = async (vrai) => { for (let i = 0; i < 400 && !vrai(); i++) await pause(5); };
const vide = (file) => jusqua(() => file.enAttente().size === 0);

// Une base simulée, avec sa lenteur et ses refus.
function base({ lenteur = 0, refuse = () => false } = {}) {
  const lignes = new Map();
  const appels = [];
  return {
    lignes, appels,
    ecrire: async (l) => {
      appels.push(['ecrire', l.id, l.quantite]);
      await pause(lenteur);
      if (refuse(l)) throw new Error('refus');
      lignes.set(l.id, l);
      return { ...l };
    },
    effacer: async (id) => {
      appels.push(['effacer', id]);
      await pause(lenteur);
      if (refuse({ id })) throw new Error('refus');
      lignes.delete(id);
    },
  };
}
const l = (id, quantite) => ({ id, quantite });

test('cinq touchers de suite font une écriture, la dernière', async () => {
  const b = base();
  const file = creerFile({ ...b, delai: 5 });
  for (let q = 1; q <= 5; q++) file.poser('a', l('a', q), null);
  assert.equal(file.enAttente().get('a').quantite, 5);
  await vide(file);
  assert.deepEqual(b.appels, [['ecrire', 'a', 5]]);
  assert.equal(file.enAttente().size, 0);
});

test('un toucher pendant l\'écriture part ensuite, jamais en même temps', async () => {
  const b = base({ lenteur: 60 });
  const file = creerFile({ ...b, delai: 0 });
  file.poser('a', l('a', 1), null);
  await jusqua(() => b.appels.length === 1);
  file.poser('a', l('a', 2), null);
  file.poser('a', l('a', 3), null);
  await vide(file);
  assert.deepEqual(b.appels, [['ecrire', 'a', 1], ['ecrire', 'a', 3]]);
  assert.equal(b.lignes.get('a').quantite, 3);
});

test('refus : l\'état d\'avant est rendu', async () => {
  const b = base({ refuse: () => true });
  const file = creerFile({ ...b, delai: 0 });
  const echecs = [];
  file.ecouter({ onEchec: e => echecs.push([e.id, e.avant, e.erreur.message]) });
  file.poser('a', l('a', 4), l('a', 2));
  file.poser('a', l('a', 5), l('a', 4));
  await vide(file);
  assert.deepEqual(echecs, [['a', l('a', 2), 'refus']]);
  assert.equal(file.enAttente().size, 0);
});

test('créée puis retirée avant l\'écriture : rien ne part', async () => {
  const b = base();
  const file = creerFile({ ...b, delai: 5 });
  file.poser('a', l('a', 1), null);
  file.poser('a', null, l('a', 1));
  await pause(20);
  assert.deepEqual(b.appels, []);
});

test('retirée pendant sa création : elle s\'efface ensuite', async () => {
  const b = base({ lenteur: 60 });
  const file = creerFile({ ...b, delai: 0 });
  file.poser('a', l('a', 1), null);
  await jusqua(() => b.appels.length === 1);
  file.poser('a', null, l('a', 1));
  await vide(file);
  assert.deepEqual(b.appels, [['ecrire', 'a', 1], ['effacer', 'a']]);
  assert.equal(b.lignes.size, 0);
});

test('la base rend un autre id : la suite s\'écrit sur lui', async () => {
  const appels = [];
  const file = creerFile({
    delai: 0,
    effacer: async () => {},
    ecrire: async (ligne) => { appels.push(ligne.id); await pause(60); return { ...ligne, id: 'base' }; },
  });
  const rendus = [];
  file.ecouter({ onEcrit: r => rendus.push([r.id, r.ligne.id, r.aJour]) });
  file.poser('local', l('local', 1), null);
  await jusqua(() => appels.length === 1);
  file.poser('local', l('local', 2), null);
  await vide(file);
  assert.deepEqual(appels, ['local', 'base']);
  assert.deepEqual(rendus, [['local', 'base', false], ['base', 'base', true]]);
});

test('vider écrit tout de suite', async () => {
  const b = base();
  const file = creerFile({ ...b, delai: 10000 });
  file.poser('a', l('a', 1), null);
  file.poser('b', l('b', 2), null);
  await file.vider();
  assert.equal(b.lignes.size, 2);
});

test('au hasard, l\'écran et la base finissent pareils', async () => {
  let graine = 7;
  const alea = (n) => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine % n; };
  const b = base({ lenteur: 2 });
  const file = creerFile({ ...b, delai: 1 });
  const ecran = new Map();
  for (let i = 0; i < 400; i++) {
    const id = 'p' + alea(5);
    const avant = ecran.get(id) || null;
    const voulu = avant && alea(4) === 0 ? null : l(id, i);
    if (voulu) ecran.set(id, voulu); else ecran.delete(id);
    file.poser(id, voulu, avant);
    if (alea(6) === 0) await pause(alea(5));
  }
  await vide(file);
  assert.deepEqual([...b.lignes].sort(), [...ecran].sort());
});

test('une relecture garde ce qui n\'est pas encore écrit', () => {
  const attente = new Map([['a', l('a', 9)], ['b', null], ['neuf', l('neuf', 1)]]);
  assert.deepEqual(fusionner([l('a', 1), l('b', 2), l('c', 3)], attente), [l('a', 9), l('c', 3), l('neuf', 1)]);
  const lues = [l('a', 1)];
  assert.equal(fusionner(lues, new Map()), lues);
});
