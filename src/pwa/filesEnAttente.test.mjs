// Tests de filesEnAttente.js (P0-B-E3, I-8) : partage des files entre la
// session courante et les autres comptes, phrase affichée à part, suivi, et
// parité des règles avec les filtres d'envoi des modules (lus dans leur source).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ETAT_VIDE, FILES, creerSuiviFiles, libelleAutresComptes, partagerFile, retenir } from './filesEnAttente.js';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const A = 'compte-a';
const B = 'compte-b';

test('pointages et inventaire : un élément sans personne part sous toute session, celui d\'un autre compte attend', () => {
  for (const nom of ['pointages', 'inventaire']) {
    const file = [{ userId: A }, { userId: A }, { userId: B }, { userId: null }, {}];
    assert.deepEqual(partagerFile(nom, file, B), { session: 3, autres: 2, comptes: 1 }, nom);
    assert.deepEqual(partagerFile(nom, file, A), { session: 4, autres: 1, comptes: 1 }, nom);
  }
});

test('HACCP et Étages : seule la personne de la session envoie ; un élément sans personne attend', () => {
  for (const nom of ['haccp', 'etages']) {
    const file = [{ userId: A }, { userId: B }, { userId: null }];
    assert.deepEqual(partagerFile(nom, file, B), { session: 1, autres: 2, comptes: 2 }, nom);
  }
});

test('Caisse : seules les ventes en attente comptent ; un refus ne bloque rien', () => {
  const file = [
    { userId: A, etat: 'attente' }, { userId: A, etat: 'refuse' }, { userId: B, etat: 'attente' }, { userId: B, etat: 'refuse' },
  ];
  assert.deepEqual(partagerFile('caisse', file, B), { session: 1, autres: 1, comptes: 1 });
  assert.deepEqual(partagerFile('caisse', [{ userId: A, etat: 'refuse' }], A), ETAT_VIDE.caisse);
});

test('sans session, rien ne part : tout attend la prochaine connexion', () => {
  assert.deepEqual(partagerFile('pointages', [{ userId: A }, { userId: null }], null), { session: 0, autres: 2, comptes: 2 });
});

test('file vide ou illisible : état vide, file inconnue refusée', () => {
  assert.equal(partagerFile('pointages', [], A), ETAT_VIDE.pointages);
  assert.equal(partagerFile('pointages', null, A), ETAT_VIDE.pointages);
  assert.throws(() => partagerFile('autre', [], A), /file inconnue/);
});

test('phrase des autres comptes : nombre, accord, comptes, et rien quand il n\'y a rien', () => {
  const etat = (parties) => ({ ...ETAT_VIDE, ...parties });
  assert.equal(libelleAutresComptes(ETAT_VIDE), '');
  assert.equal(libelleAutresComptes(etat({ pointages: { session: 3, autres: 0, comptes: 0 } })), '');
  assert.equal(libelleAutresComptes(etat({ pointages: { session: 0, autres: 1, comptes: 1 } })),
    '1 pointage d\'un autre compte attend sa prochaine connexion sur cet appareil.');
  assert.equal(libelleAutresComptes(etat({ pointages: { session: 0, autres: 2, comptes: 1 } })),
    '2 pointages d\'un autre compte attendent sa prochaine connexion sur cet appareil.');
  assert.equal(libelleAutresComptes(etat({
    pointages: { session: 0, autres: 2, comptes: 2 }, haccp: { session: 1, autres: 1, comptes: 1 }, caisse: { session: 0, autres: 3, comptes: 1 },
  })), '2 pointages, 1 relevé HACCP et 3 ventes en espèces d\'autres comptes attendent leur prochaine connexion sur cet appareil.');
});

test('retenir : une file lue à jour ne bloque que par la session ; pas lue ou changée depuis, elle bloque entière', () => {
  const totaux = { pointages: 3, inventaire: 0, haccp: 2, etages: 0, caisse: 1 };
  const avantLecture = retenir(ETAT_VIDE, totaux);
  assert.deepEqual(avantLecture.bloquants, totaux, 'avant toute lecture : comme avant le lot');
  assert.equal(libelleAutresComptes(avantLecture.autres), '');
  const lu = {
    ...ETAT_VIDE,
    pointages: { session: 0, autres: 3, comptes: 1 },
    haccp: { session: 1, autres: 1, comptes: 1 },
    caisse: { session: 0, autres: 2, comptes: 1 }, // la file a changé depuis la lecture
  };
  const r = retenir(lu, totaux);
  assert.deepEqual(r.bloquants, { pointages: 0, inventaire: 0, haccp: 1, etages: 0, caisse: 1 });
  assert.deepEqual(r.autres.caisse, ETAT_VIDE.caisse, 'file changée : rien d\'affiché à part');
  assert.equal(libelleAutresComptes(r.autres), '3 pointages et 1 relevé HACCP d\'un autre compte attendent sa prochaine connexion sur cet appareil.');
  assert.deepEqual(retenir(lu, null).bloquants, { pointages: 0, inventaire: 0, haccp: 0, etages: 0, caisse: 0 }, 'totaux absents : files vides');
});

function sources(listes) {
  const rappels = Object.fromEntries(FILES.map((f) => [f, new Set()]));
  return {
    sources: Object.fromEntries(FILES.map((f) => [f, {
      lire: async () => listes[f] || [],
      abonner: (r) => { rappels[f].add(r); return () => rappels[f].delete(r); },
    }])),
    signaler: (f) => rappels[f].forEach((r) => r()),
    rappels,
  };
}

test('suivi : relit à chaque signal, partage selon la session, se tait quand rien ne change', async () => {
  const listes = { pointages: [{ userId: A }] };
  const { sources: src, signaler, rappels } = sources(listes);
  let id = B;
  const rappelsSession = new Set();
  const suivi = creerSuiviFiles({ sources: src, session: { lire: async () => id, abonner: (r) => { rappelsSession.add(r); return () => rappelsSession.delete(r); } } });
  let emissions = 0;
  suivi.abonner(() => { emissions += 1; });
  const arreter = suivi.demarrer();
  await suivi.relire();
  assert.deepEqual(suivi.lire().pointages, { session: 0, autres: 1, comptes: 1 }, 'élément de A sous la session de B');
  const apres = emissions;
  await suivi.relire();
  assert.equal(emissions, apres, 'aucune émission sans changement');
  id = A;
  rappelsSession.forEach((r) => r());
  await suivi.relire();
  assert.deepEqual(suivi.lire().pointages, { session: 1, autres: 0, comptes: 0 }, 'A reconnectée : son élément part');
  listes.pointages = [];
  signaler('pointages');
  await suivi.relire();
  assert.equal(suivi.lire().pointages, ETAT_VIDE.pointages, 'file vidée');
  arreter();
  assert.equal(rappels.pointages.size, 0, 'désabonné des files');
  assert.equal(rappelsSession.size, 0, 'désabonné de la session');
});

test('suivi : une file illisible garde son état connu', async () => {
  const { sources: src } = sources({ caisse: [{ userId: A, etat: 'attente' }] });
  const suivi = creerSuiviFiles({ sources: src, session: { lire: async () => A, abonner: () => () => {} } });
  await suivi.relire();
  assert.equal(suivi.lire().caisse.session, 1);
  src.caisse.lire = async () => { throw new Error('stockage indisponible'); };
  await suivi.relire();
  assert.equal(suivi.lire().caisse.session, 1, 'état connu gardé');
});

// Parité : chaque règle recopie le filtre d'envoi de son module, écrit à
// l'identique. Si un module change son filtre, ce test casse : la règle
// d'ici doit suivre, sans quoi la mise à jour serait proposée trop tôt ou
// jamais.
test('parité : les filtres d\'envoi des modules sont ceux que recopient les règles', () => {
  const lire = (f) => fs.readFileSync(path.join(ICI, '..', 'services', 'offline', f), 'utf8');
  const attendus = {
    'punchSync.js': ['.filter((item) => !item.userId || item.userId === sessionUserId)'],
    // Inventaire (P0-B-24, étape 4) : l'élément sans personne n'est plus
    // envoyé ; il quitte la file sous la session présente, pour la liste à
    // régulariser. La règle d'ici le compte donc avec la session.
    'inventaireSync.js': ['for (const item of file.filter((x) => !x.userId)) {', '.filter((item) => item.userId && item.userId === sessionUserId)'],
    'haccpReleveSync.js': ['.filter((item) => item.userId === sessionUserId)'],
    'etagesSync.js': ['.filter((item) => item.userId === sessionUserId)'],
    'caisseSync.js': [".filter((e) => e.etat === 'attente' && e.userId === sessionUserId)", "pendingCount = items.filter((e) => e.etat === 'attente').length;"],
  };
  for (const [fichier, extraits] of Object.entries(attendus)) {
    const texte = lire(fichier);
    for (const x of extraits) assert.ok(texte.includes(x), `${fichier} : filtre attendu absent : ${x}`);
    assert.ok(texte.includes('if (!sessionUserId) return;'), `${fichier} : sans session, rien ne part`);
  }
});
