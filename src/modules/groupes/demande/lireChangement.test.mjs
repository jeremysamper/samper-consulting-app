import test from 'node:test';
import assert from 'node:assert/strict';
import { lireChangement } from './lireChangement.js';

// Le groupe enregistré : la famille Dupont, samedi 12 juin 2027 à 18 h, 60
// personnes dont 4 enfants et 2 végétariens, un coeliaque.
const base = {
  nom: 'Famille Dupont', menus: [{ numero: 1, prix: 72 }, { numero: 2, prix: 85 }, { numero: 3, prix: 98 }], date: '2027-06-12', heure: '18:00', nb: 60, enfants: 4, vegetariens: 2,
  telephone: '079 123 45 67', email: '', allergenesIds: ['gluten'], allergiesNote: '1 coeliaque',
};
const lire = (note, autre = {}) => lireChangement(note, { aujourdhui: '2026-12-23', base: { ...base, ...autre } });
const attendu = (note, valeurs) => {
  const lu = lire(note);
  Object.entries(valeurs).forEach(([champ, v]) => assert.deepEqual(lu[champ] ?? null, v, `${note} : ${champ}`));
};
const jours = (note) => (lire(note).dates || []).map((x) => x.date);

test('le nombre : dit en entier, en plus, en moins, ou à la place de l’ancien', () => {
  [
    ['finalement 45 personnes', 45], ['45', 45], ['45 au lieu de 60', 45], ['passer de 60 à 45 personnes', 45], ['Dupont -> 45 pers', 45],
    ['nombre final 58', 58], ['confirmé à 58 personnes', 58], ['ils seront 45 dont 5 en fauteuil', 45],
    ['5 personnes de plus', 65], ['+5', 65], ['un convive de plus', 61], ['3 de moins', 57], ['3 désistements', 57], ['-3 personnes', 57],
    ['moins 5 personnes', 55], ['une dizaine de personnes en moins', 50],
  ].forEach(([note, nb]) => attendu(note, { nb }));
});

test('les enfants et les végétariens se comptent depuis ceux du groupe', () => {
  attendu('5 de plus dont 2 enfants', { nb: 65, enfants: 6 });
  attendu('2 enfants de plus', { nb: 62, enfants: 6 });
  attendu('10 enfants en plus des 60', { nb: 70, enfants: 14 });
  attendu('2 végétariens de plus, une allergie aux noix', { vegetariens: 4 });
  assert.ok(lire('2 végétariens de plus, une allergie aux noix').allergenesIds.includes('fruits_coque'));
  // Une allergie de plus s'ajoute à la note, sans double point.
  assert.equal(lire('une allergie aux noix', { allergiesNote: 'Voir la liste jointe.' }).allergiesNote, 'Voir la liste jointe. Une allergie aux noix');
  attendu('plus de végétariens', { vegetariens: 0 });
});

test('la date se compte depuis celle du groupe', () => {
  [
    'décaler au 19', 'le 19 au lieu du 12', "on décale d'une semaine", 'la semaine suivante', 'plutôt le samedi suivant', 'reporter au samedi 19 juin',
  ].forEach((note) => assert.deepEqual(jours(note), ['2027-06-19'], note));
  ["avancer d'un jour", 'vendredi au lieu de samedi'].forEach((note) => assert.deepEqual(jours(note), ['2027-06-11'], note));
  ['déplacer au dimanche', 'on passe de samedi à dimanche'].forEach((note) => assert.deepEqual(jours(note), ['2027-06-13'], note));
  assert.deepEqual(jours('le 19 ou le 26 juin'), ['2027-06-19', '2027-06-26']);
});

test('un jour qui ne tombe pas sur sa date se signale', () => {
  const [seule] = lire('samedi 14 juin').dates;
  assert.equal(seule.date, '2027-06-14');
  assert.equal(seule.jourDit, 6);
});

test('reporté sans jour précis : une période à parcourir', () => {
  const plusTard = lire('reporter en septembre');
  assert.equal(plusTard.dates ?? null, null);
  assert.ok(JSON.stringify(plusTard.periode).includes('2027-09'));
  assert.ok(JSON.stringify(lire("reporté d'un an").periode).includes('2028-06'));
});

test('reporté, sans aucune date', () => {
  ['reporté', 'repoussé', 'postponed', 'date à définir', 'sans date'].forEach((note) => assert.equal(Boolean(lire(note).reporte), true, note));
  assert.equal(Boolean(lire('décaler au 19').reporte), false);
});

test("l'heure : dite, avancée ou retardée", () => {
  [
    ['une heure plus tard', '19:00'], ["décaler d'une heure", '19:00'], ['avancer le repas de 30 minutes', '17:30'], ['à midi au lieu du soir', '12:00'],
    ['arrivée à 19h30 au lieu de 18h', '19:30'], ['19h', '19:00'],
  ].forEach(([note, heure]) => attendu(note, { heure }));
  const deux = lire('apéro 18h, repas 20h');
  assert.equal(deux.heure ?? base.heure, '18:00');
  assert.equal(deux.reste.length, 2);
});

test('le menu, quand il est seul à être dit', () => {
  [['menu 3', 3], ['Changer le menu 2 pour le menu 3', 3], ['nouveau menu 2', 2]].forEach(([note, menuNumero]) => attendu(note, { menuNumero }));
  attendu('menu 2 et 45 personnes', { menuNumero: 2, nb: 45 });
  attendu('menu 2 à 19h', { menuNumero: 2, heure: '19:00' });
  assert.deepEqual(jours('menu 2 et le 19 juin'), ['2027-06-19']);
  // Dit par la personne, ou par son prix.
  [['ils prennent le menu 2', 2], ['Mme Dupont a choisi le menu 1', 1], ['finalement le menu à 98', 3], ['on passe au menu à 72 francs', 1], ['menu à 85 au lieu de 72', 2]].forEach(([note, menuNumero]) => attendu(note, { menuNumero }));
  assert.deepEqual(lire('le menu à 110').reste, ['Le menu à 110']);
  // Deux menus à la fois : la phrase reste à la brigade.
  ['menu 2 et 3', 'menu 2 ou 3', 'menu 2 avec le dessert du menu 1', 'menu 2 pour les adultes, menu 3 pour les enfants'].forEach((note) => {
    const lu = lire(note);
    assert.equal(lu.menuNumero ?? null, null, note);
    assert.ok(lu.reste.length > 0, note);
  });
});

test('dit au téléphone : le nom du client, « et non », le jour seul', () => {
  attendu('nous serons 45 et non 60', { nb: 45 });
  attendu('45 personnes, pas 60', { nb: 45 });
  assert.deepEqual(jours('Mme Dupont préfère venir le vendredi'), ['2027-06-11']);
  assert.deepEqual(lire('ils viennent avec un DJ').reste, ['Ils viennent avec un DJ']);
});

test('ce qui n’est pas un changement du groupe reste en clair, sans rien toucher', () => {
  [
    'le DJ : 078 111 22 33', 'facture à compta@exemple.ch', 'livraison des fleurs le 11 juin à 15h', 'ils passent vendredi déposer la déco',
    '3 personnes arrivent à 20h', 'une personne arrive à 20h', 'cérémonie à 16h30', 'il y a 2 bébés', 'rappeler vendredi pour le nombre final',
    'demande de facture au nom de Dupont SA',
  ].forEach((note) => {
    const { reste, ...lu } = lire(note);
    assert.ok(reste.length > 0, note);
    ['nb', 'heure', 'dates', 'telephone', 'email', 'menuNumero', 'enfants'].forEach((champ) => assert.equal(lu[champ] ?? null, null, `${note} : ${champ}`));
  });
  attendu('nouveau numéro 078 111 22 33', { telephone: '078 111 22 33' });
  ['même heure', 'la date ne change pas'].forEach((note) => {
    const lu = lire(note);
    assert.equal(lu.heure ?? null, null, note);
    assert.equal(lu.dates ?? null, null, note);
  });
});

test('annulé, sauf si une nouvelle date suit', () => {
  assert.equal(Boolean(lire('annulé').annule), true);
  assert.equal(Boolean(lire('ils annulent').annule), true);
  const lu = lire('annulé, reporté au 26 juin');
  assert.equal(Boolean(lu.annule), false);
  assert.deepEqual(lu.dates.map((x) => x.date), ['2027-06-26']);
});

test('plusieurs changements dans la même note', () => {
  attendu('Mme Dupont a rappelé : 45 personnes, le 19 juin', { nb: 45 });
  assert.deepEqual(jours('Mme Dupont a rappelé : 45 personnes, le 19 juin'), ['2027-06-19']);
  attendu('une semaine plus tard, 45 personnes, 19h30', { nb: 45, heure: '19:30' });
});

test('les autres langues des clients', () => {
  attendu('we will be 45 instead of 60, moved to June 19', { nb: 45 });
  assert.deepEqual(jours('we will be 45 instead of 60, moved to June 19'), ['2027-06-19']);
  attendu('wir sind jetzt 45 Personen statt 60, um 19 Uhr', { nb: 45, heure: '19:00' });
  attendu('saremo 45 invece di 60, spostare al 19 giugno', { nb: 45 });
  assert.deepEqual(jours('saremo 45 invece di 60, spostare al 19 giugno'), ['2027-06-19']);
});

test('un message signé ne laisse pas sa signature à la brigade', () => {
  const lu = lire('Bonjour, nous serons finalement 52 personnes dont 6 enfants. Pouvez-vous prévoir un menu végétarien de plus ? Merci, Marie Dupont');
  assert.equal(lu.nb, 52);
  assert.equal(lu.enfants, 6);
  assert.equal((lu.reste || []).some((x) => /Marie Dupont|Bonjour|Merci/.test(x)), false);
});

// ── Un groupe qui a son déroulé ─────────────────────────────────────────────
const M = (heure, titre, id) => ({ id, heure, fin: '', titre, lieu: '', nb: null, plats: '', liens: {} });
const MARIAGE = { type: 'mariage', heure: '19:30', deroule: [M('17:00', 'Apéritif', 'a'), M('19:30', 'Repas', 'r'), M('23:00', 'Gâteau', 'g')] };
const SEMINAIRE = { type: 'seminaire', heure: '08:30', deroule: [M('08:30', "Café d'accueil", 'c'), M('10:00', 'Pause du matin', 'p'), M('12:30', 'Repas de midi', 'm'), M('19:00', 'Repas du soir', 's')] };

test('l\'heure de l\'apéritif ne déplace pas le groupe', () => {
  ['apéro à 18h', 'Aperitif at 6pm', 'Apéro um 18 Uhr', "apéro décalé d'une heure"].forEach((note) => {
    const lu = lire(note, MARIAGE);
    assert.equal(lu.heure, undefined, note);
    assert.deepEqual(lu.moments, [{ id: 'a', heure: '18:00' }], note);
    assert.equal(lu.reste, undefined, note);
  });
});

test('l\'heure du repas est celle du groupe', () => {
  const lu = lire('apéro 18h, repas 20h', MARIAGE);
  assert.equal(lu.heure, '20:00');
  assert.deepEqual(lu.moments, [{ id: 'a', heure: '18:00' }, { id: 'r', heure: '20:00' }]);
  assert.equal(lire('finalement 20h', MARIAGE).heure, '20:00');
  assert.equal(lire('une heure plus tard', MARIAGE).heure, '20:30');
});

test('dans un séminaire, chaque repas garde le sien', () => {
  assert.deepEqual(lire('lunch à 12h', SEMINAIRE).moments, [{ id: 'm', heure: '12:00' }]);
  assert.equal(lire('lunch à 12h', SEMINAIRE).heure, undefined);
  assert.deepEqual(lire('repas du soir à 20h', SEMINAIRE).moments, [{ id: 's', heure: '20:00' }]);
  assert.deepEqual(lire('pause du matin à 10h15', SEMINAIRE).moments, [{ id: 'p', heure: '10:15' }]);
});

test('un moment que le déroulé n\'a pas ne se perd pas et ne déplace rien', () => {
  const note = 'finalement cérémonie à 15h dans le jardin et gâteau à 22h';
  const lu = lire(note, MARIAGE);
  assert.equal(lu.heure, undefined);
  assert.deepEqual(lu.reste, ['Finalement cérémonie à 15h dans le jardin et gâteau à 22h']);
  assert.deepEqual(lire('livraison du gâteau à 15h', MARIAGE).reste, ['Livraison du gâteau à 15h']);
  assert.equal(lire('livraison du gâteau à 15h', MARIAGE).moments, undefined);
  assert.deepEqual(lire("pas d'apéro finalement", MARIAGE).reste, ["Pas d'apéro finalement"]);
});

test('le nombre dit pour l\'apéritif ne change pas le nombre à table', () => {
  const lu = lire('apéro sur la terrasse avec 120 personnes', MARIAGE);
  assert.equal(lu.nb, undefined);
  assert.deepEqual(lu.moments, [{ id: 'a', lieu: 'Terrasse', nb: 120 }]);
  const plus = lire("12 personnes de plus à l'apéro", MARIAGE);
  assert.equal(plus.nb, undefined);
  assert.deepEqual(plus.reste, ["12 personnes de plus à l'apéro"]);
  assert.equal(lire('gâteau à 22h, 85 personnes', MARIAGE).nb, 85);
  assert.equal(lire('finalement 75 personnes et repas à 20h', SEMINAIRE).nb, 75);
});

test('sans déroulé, l\'heure dite reste celle du groupe', () => {
  assert.equal(lire('repas à 20h').heure, '20:00');
  assert.equal(lire('repas à 20h').moments, undefined);
  assert.equal(lire('apéro à 18h30, 70 personnes').nb, 70);
});
