// node --test : dates, nombres et libellés que le glossaire sert sans traducteur.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGlossary, lookupGlossary } from './glossary.js';
import { assembler, motDePlage, ponctuation, sansMot, signeSeul, traduireCompose, traduireDate } from './compose.js';

const LANGUES = ['en', 'es', 'de', 'it', 'pt'];
await Promise.all(LANGUES.slice(1).map(loadGlossary));
// Selon la version du navigateur, une virgule suit le jour de la semaine.
const sansVirgule = (t) => t.replace(/,/g, '');
const partout = (texte) => LANGUES.map((l) => sansVirgule(traduireDate(texte, l)));

test('une date en toutes lettres, avec ou sans jour, garde sa majuscule', () => {
  assert.deepEqual(partout('Mercredi 23 décembre'), ['Wednesday 23 December', 'Miércoles 23 de diciembre', 'Mittwoch 23. Dezember', 'Mercoledì 23 dicembre', 'Quarta-feira 23 de dezembro']);
  assert.deepEqual(partout('21 décembre'), ['21 December', '21 de diciembre', '21. Dezember', '21 dicembre', '21 de dezembro']);
  assert.equal(sansVirgule(traduireDate('vendredi 25 décembre 2026', 'de')), 'Freitag 25. Dezember 2026');
  assert.equal(sansVirgule(traduireDate('jeudi, 24 décembre 2026', 'it')), 'giovedì 24 dicembre 2026');
  assert.equal(traduireDate('1er janvier', 'en'), '1 January');
  assert.equal(traduireDate('Décembre 2026', 'es'), 'Diciembre de 2026');
});

test('une date abrégée reste abrégée, l’heure suit', () => {
  assert.equal(sansVirgule(traduireDate('mer. 23 déc., 22:48', 'en')), 'Wed 23 Dec 22:48');
  assert.equal(traduireDate('22 déc', 'de'), '22. Dez');
  assert.equal(traduireDate('lun 21.12', 'de'), 'Mo 21.12');
  assert.equal(traduireDate('Jeudi 3', 'en'), 'Thursday 3');
});

test('une période', () => {
  assert.equal(traduireDate('du 27 au 31 décembre', 'de'), 'vom 27. bis 31. Dezember');
  assert.equal(traduireDate('Du 28 décembre 2026 au 3 janvier 2027', 'en'), 'From 28 December 2026 to 3 January 2027');
  assert.equal(traduireDate('du 1er au 23 novembre 2026', 'es'), 'del 1 al 23 de noviembre de 2026');
  assert.equal(traduireDate('Du 30 novembre au 6 décembre 2026', 'it'), 'Dal 30 novembre al 6 dicembre 2026');
});

test('une date impossible ne se traduit pas', () => {
  for (const texte of ['31 février', 'lundi 23 décembre 2026', '40 janvier', 'du 31 avril au 3 mai', 'mai', 'Filet mignon']) assert.equal(traduireDate(texte, 'en'), null, texte);
});

test('un nombre garde ses chiffres, tels qu’ils étaient écrits', () => {
  assert.equal(traduireCompose('19 couverts', 'en'), '19 covers');
  assert.equal(traduireCompose('1 couvert', 'de'), '1 Gedeck');
  assert.equal(traduireCompose('Couverts 1\u202f758,94', 'en'), 'Covers 1\u202f758,94');
});

test('une suite de mots connus, chacun à sa place', () => {
  assert.equal(traduireCompose('Fruits à coque, Lait, Poissons', 'en'), 'Tree nuts, Milk, Fish');
  assert.equal(traduireCompose('mercredi 23 décembre, 2 couverts', 'it'), 'mercoledì 23 dicembre, 2 coperti');
});

test('un mot inconnu renvoie tout au traducteur : rien n’est traduit à moitié', () => {
  assert.equal(traduireCompose('Lait, Beurre noisette de Paul', 'en'), null);
  assert.equal(traduireCompose('Beurre noisette de Paul', 'en'), null);
  assert.equal(traduireCompose('Supprimer cette page inconnue', 'en'), null);
});

test('un nom dans un libellé garde son texte', () => {
  assert.equal(traduireCompose('Supprimer Carottes', 'en'), 'Delete Carottes');
  assert.equal(traduireCompose('Supprimer Lait', 'de'), 'Lait löschen');
  assert.equal(traduireCompose('Accès à Pertes pour Rose', 'en'), 'Access to Waste for Rose');
  assert.equal(traduireCompose('Rose Martin, 5 couverts, 19:00', 'de'), 'Rose Martin, 5 Gedecke, 19:00');
});

test('CHF 39.20 et 5 kg n’ont rien à traduire', () => {
  assert.equal(sansMot('CHF 39.20'), true);
  assert.equal(sansMot('5 kg'), true);
  assert.equal(sansMot('19:30'), true);
  assert.equal(sansMot('5 couverts'), false);
});

test('un module renommé par la maison garde son nom, la phrase se traduit', () => {
  assert.equal(traduireCompose('Accès à Nos frigos pour Rose', 'en'), 'Access to Nos frigos for Rose');
  assert.equal(traduireCompose('Total nos frigos', 'en'), null);
});

test('un message à nom se traduit, même suivi d’une autre phrase', () => {
  assert.equal(traduireCompose('Réservation de Rose Martin confirmée. Le client a reçu un SMS', 'de'), 'Reservation von Rose Martin bestätigt. Der Kunde hat eine SMS erhalten');
  assert.equal(traduireCompose('Résa de la Tour (4 couverts, 19:30) enregistrée', 'en'), 'Booking de la Tour (4 covers, 19:30) saved');
});

test('un nom ne prend jamais la phrase suivante', () => {
  assert.equal(traduireCompose('QR changé pour la table 12. Imprimez son nouveau chevalet', 'en'), 'QR code changed for table 12. Print its new table tent');
  assert.equal(traduireCompose('QR changé pour la table 12. Phrase inconnue de tous', 'en'), null);
  assert.equal(traduireCompose('Réservation de M. Martin confirmée. Le client a reçu un SMS. Le SMS n\'est pas parti', 'en'), 'Booking for M. Martin confirmed. The customer has received an SMS. The SMS was not sent');
});

test('« à » dit une plage entre deux heures, un moment après une date', () => {
  assert.equal(traduireCompose('08:00 à 12:00', 'en'), '08:00 to 12:00');
  assert.equal(traduireCompose('08:00 à 12:00', 'de'), '08:00 bis 12:00');
  assert.equal(traduireCompose('10 h 00 à 15 h 30', 'en'), '10:00 to 15:30');
  assert.equal(traduireCompose('23.12.2026 à 19:30', 'en'), '23.12.2026 at 19:30');
  assert.equal(motDePlage('08:00', '12:00', 'en'), 'to');
  assert.equal(motDePlage('5', '20', 'de'), 'bis');
  assert.equal(motDePlage('23.12', '19:30', 'en'), null);
  assert.equal(motDePlage('Rose', '19:30', 'en'), null);
});

test('un frigo garde sa température et son heure dans chaque langue', () => {
  assert.equal(traduireCompose('Frigo 1 était à 9,5 °C à 10 h 30. Vérifiez-le avant le service', 'de'), 'Frigo 1 lag bei 9,5 °C um 10.30 Uhr. Prüfen Sie es vor dem Service');
});

test('la ponctuation suit la langue, jamais à moitié', () => {
  assert.equal(ponctuation('Ningún plato en «Été »', 'es'), 'Ningún plato en «Été»');
  assert.equal(ponctuation('No dish on “Été »', 'en'), 'No dish on “Été”');
  assert.equal(ponctuation('¿Eliminar «Été » ?', 'es'), '¿Eliminar «Été»?');
  assert.equal(ponctuation('Allergens : milk', 'en'), 'Allergens: milk');
  assert.equal(ponctuation(' :', 'en'), ' :');
  assert.equal(ponctuation('Delete « ', 'en'), 'Delete « ');
});

test('une abréviation ne prend pas deux points', () => {
  assert.equal(assembler('', '1 Wo.', '.', 'de'), '1 Wo.');
  assert.equal(assembler('', '1 wk', '.', 'en'), '1 wk.');
  assert.equal(assembler('', 'Std.', '...', 'de'), 'Std....');
  assert.equal(assembler('', 'heute', '.', 'de', 'auj'), 'heute');
  assert.equal(assembler('', 'Sa', '.', 'de', 'sam'), 'Sa.');
  assert.equal(assembler('', 'Gelesen', '.', 'de', 'Lue'), 'Gelesen.');
});

test('une phrase finit aussi par un mot de trois lettres', () => {
  assert.equal(traduireCompose("l'imprimante ne répond pas. L'impression partira dès son retour", 'en'), 'the printer is not responding. Printing will start as soon as it is back');
});

test('un mot de deux lettres garde son accent', () => {
  assert.equal(lookupGlossary('De', 'de'), 'Von');
  assert.equal(lookupGlossary('Dé', 'de'), null);
  assert.equal(lookupGlossary('A', 'en'), null);
  assert.equal(lookupGlossary('du', 'en'), 'from');
});

test('un deux-points seul perd l\'espace française', () => {
  assert.equal(signeSeul(' : '), ': ');
  assert.equal(signeSeul(' :'), ':');
  assert.equal(signeSeul(', '), ', ');
  assert.equal(signeSeul(' : 3'), ' : 3');
});

test('une liste garde entier le nom qui porte une barre ou un « et »', () => {
  assert.equal(traduireCompose('Consultant culinaire, Patron / Directeur', 'de'), 'Kulinarischer Berater, Inhaber / Direktor');
  assert.equal(traduireCompose('menu 1, 18 couverts à 19 h, vendredi', 'de'), 'Menü 1, 18 Gedecke um 19 Uhr, Freitag');
  assert.equal(traduireCompose('Mariage, menu 2, 14 couverts à 19 h 30, mardi 5 janvier', 'en'), 'Wedding, menu 2, 14 covers at 19:30, Tuesday 5 January');
});
