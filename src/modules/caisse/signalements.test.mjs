// Essais de ce que le passe affiche d'une table (signalementsDe, clients.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allergenesIdsDe, allergiesDe, allergieDeLaNote, clientApresReunion, rienASignaler, signalementsDe,
} from './clients.js';

const tag = (type_tag, valeur) => ({ type_tag, valeur });

test('les allergies de la fiche client et de la réservation sont réunies, les régimes à part', () => {
  const r = signalementsDe({
    resa_clients: null,
    reservations: {
      reservation_tags: [tag('allergene', 'crustacés'), tag('regime', 'végétarien'), tag('occasion', 'anniversaire')],
      resa_clients: { allergies: 'Gluten' },
    },
  });
  assert.deepEqual(r, { allergies: ['Gluten', 'crustacés'], regimes: ['végétarien'] });
});

test('une allergie déjà dite par la fiche client ne se répète pas', () => {
  const r = signalementsDe({
    resa_clients: { allergies: 'Gluten, lactose' },
    reservations: { reservation_tags: [tag('allergene', 'lactose'), tag('allergene', 'gluten')], resa_clients: { allergies: 'gluten, lactose' } },
  });
  assert.deepEqual(r.allergies, ['gluten, lactose']);
});

test('un texte que le référentiel ne connaît pas reste affiché tel quel', () => {
  assert.deepEqual(signalementsDe({ resa_clients: { allergies: 'kiwi' } }).allergies, ['kiwi']);
  assert.deepEqual(signalementsDe({ reservations: { reservation_tags: [tag('allergene', 'kiwi')] } }).allergies, ['kiwi']);
});

test('« aucune » et une table sans réservation ne lèvent pas d\'alerte', () => {
  assert.deepEqual(signalementsDe({ resa_clients: { allergies: 'Aucune' } }), { allergies: [], regimes: [] });
  assert.deepEqual(signalementsDe({ reservations: null, resa_clients: null }), { allergies: [], regimes: [] });
  assert.deepEqual(signalementsDe(null), { allergies: [], regimes: [] });
});

const fiche = (allergies) => ({ resa_clients: { allergies } });
const resa = (notes_libres, extra = {}) => ({ notes_libres, reservation_tags: [], ...extra });

test('un texte qui commence par « sans » ou « non » reste une alerte', () => {
  for (const texte of ['Sans gluten', 'sans lactose', 'Sans arachides ni fruits à coque', 'aucun kiwi', 'non au kiwi', 'Non tolérance au fructose', '?']) {
    assert.deepEqual(signalementsDe(fiche(texte)).allergies, [texte], texte);
  }
});

test('un texte qui dit en entier « rien » se tait', () => {
  for (const texte of ['Aucune', 'non', 'RAS', 'r.a.s', 'n/a', '/', '-', '0', 'Néant', "Pas d'allergie", 'Pas d’allergie connue', 'aucune allergie connue', 'Rien à signaler', 'sans allergies ni intolérances']) {
    assert.equal(rienASignaler(texte), true, texte);
    assert.deepEqual(signalementsDe(fiche(texte)), { allergies: [], regimes: [] }, texte);
  }
});

test('une fiche qui ne dit qu\'un régime est un régime', () => {
  assert.deepEqual(signalementsDe(fiche('végétarien')), { allergies: [], regimes: ['végétarien'] });
  assert.deepEqual(signalementsDe(fiche('Aucune allergie, végane')), { allergies: [], regimes: ['végane'] });
  assert.deepEqual(signalementsDe(fiche('Gluten, végétarien')), { allergies: ['Gluten, végétarien'], regimes: [] });
});

test('une étiquette ne disparaît pas derrière un aliment de la même famille', () => {
  const dit = (texte, valeur) => signalementsDe({ reservations: { reservation_tags: [tag('allergene', valeur)], resa_clients: { allergies: texte } } }).allergies;
  assert.deepEqual(dit('Crevettes', 'crustacés'), ['Crevettes', 'crustacés']);
  assert.deepEqual(dit('Noix', 'noix de cajou, anaphylaxie, EpiPen'), ['Noix', 'noix de cajou, anaphylaxie, EpiPen']);
  assert.deepEqual(dit('Traces de gluten acceptées', 'gluten'), ['Traces de gluten acceptées', 'gluten']);
  assert.deepEqual(dit('Lait, noix', 'lactose'), ['Lait, noix']);
  assert.deepEqual(dit('OEUFS', 'œufs'), ['OEUFS']);
});

test('les étiquettes rangées par identifiant se lisent en clair', () => {
  const r = signalementsDe({ reservations: { reservation_tags: [tag('allergene', 'fruits_coque'), tag('allergene', 'oeufs'), tag('allergene', 'fruits_de_mer'), tag('regime', 'vegetarien')] } });
  assert.deepEqual(r, { allergies: ['fruits à coque', 'œufs', 'fruits de mer'], regimes: ['végétarien'] });
});

test('la note d\'un groupe dit ses précisions', () => {
  const note = 'Mariage, menu n°2. Dont 2 végétariens. Allergies : 1 personne kiwi, choc anaphylactique\n2 personnes sans lactose';
  assert.equal(allergieDeLaNote(resa(note, { groupe_evenement_id: 'g' })), '1 personne kiwi, choc anaphylactique, 2 personnes sans lactose');
  assert.equal(allergieDeLaNote(resa('Groupe. Allergies : aucune', { groupe_evenement_id: 'g' })), '');
  assert.equal(allergieDeLaNote(resa('Mariage, menu n°2. Heure à définir', { groupe_evenement_id: 'g' })), '');
});

test('la note d\'une réservation en ligne : allergènes cochés, puis le mot du client', () => {
  const enLigne = (note, tags = []) => signalementsDe({ reservations: { origine: 'en_ligne', notes_libres: note, reservation_tags: tags } }).allergies;
  assert.deepEqual(enLigne('Allergies : Lait'), ['Lait']);
  assert.deepEqual(enLigne('Allergies : Gluten, Lait, lactose\nFormule : Menu du marché', [tag('allergene', 'gluten'), tag('allergene', 'lactose')]), ['gluten', 'lait']);
  assert.deepEqual(enLigne('Formule : À la carte\n\nBonjour. Mon fils est allergique au kiwi.'), ['Mon fils est allergique au kiwi.']);
  assert.deepEqual(enLigne('Une allergie ? : Non\n\nMerci'), []);
});

test('la note libre de l\'équipe : à partir du mot qui annonce l\'allergie', () => {
  assert.equal(allergieDeLaNote(resa('Table près de la fenêtre. Allergie sévère. Kiwi et mangue.')), 'Allergie sévère. Kiwi et mangue.');
  assert.equal(allergieDeLaNote(resa('Allergies :\n- noix\n- kiwi\n\nAnniversaire')), '- noix, - kiwi');
  assert.equal(allergieDeLaNote(resa("Anniversaire. Pas d'allergie. Table calme.")), '');
  assert.equal(allergieDeLaNote(resa('Anniversaire de Léa')), '');
  assert.equal(allergieDeLaNote(null), '');
});

test('la caisse et le passe disent la même chose', () => {
  const r = { reservation_tags: [tag('allergene', 'crustacés'), tag('regime', 'vegan')], resa_clients: { allergies: 'Aucune' }, notes_libres: 'Allergie au kiwi' };
  assert.deepEqual(allergiesDe(r), ['crustacés', 'Allergie au kiwi', 'vegan']);
  assert.deepEqual(allergiesDe(null), []);
});

test('l\'alerte sur les plats lit « sans gluten » et la note', () => {
  assert.deepEqual(allergenesIdsDe(fiche('Sans gluten')), ['gluten']);
  assert.deepEqual(allergenesIdsDe(fiche('Sans arachides ni fruits à coque')), ['fruits_coque', 'arachides']);
  assert.deepEqual(allergenesIdsDe(fiche("pas d'œufs")), ['oeufs']);
  assert.deepEqual(allergenesIdsDe(fiche('Aucune')), []);
  assert.deepEqual(allergenesIdsDe(resa('Allergies : Lait', { origine: 'en_ligne' })), ['lactose']);
});

test('réunir deux tickets : la réservation suit, ou la perte se dit', () => {
  const passage = { qui: 'passage', reservation_id: 'p' };
  const table = { qui: 'reservation', reservation_id: 'r' };
  assert.deepEqual(clientApresReunion(passage, table), { rattacher: 'r', perte: false });
  assert.deepEqual(clientApresReunion({ qui: null }, table), { rattacher: 'r', perte: false });
  assert.deepEqual(clientApresReunion(table, passage), { rattacher: null, perte: false });
  assert.deepEqual(clientApresReunion(table, { qui: 'reservation', reservation_id: 'r2' }), { rattacher: null, perte: true });
  assert.deepEqual(clientApresReunion(passage, { qui: 'compte', reservation_id: null, client_id: 'c' }), { rattacher: null, perte: true });
  assert.deepEqual(clientApresReunion(table, { ...table }), { rattacher: null, perte: false });
});
