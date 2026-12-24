import test from 'node:test';
import assert from 'node:assert/strict';
import { ecartTelephone } from './jours.js';
import { chargerLecture } from './lecture.js';
import { lireDemande, nomDeLAdresse, valeurNombre } from './lireDemande.js';

// Mercredi 23 décembre 2026.
const lire = (texte) => lireDemande(texte, { aujourdhui: '2026-12-23' });
const jours = (texte) => (lire(texte).dates || []).map((d) => (d.fin ? `${d.date}/${d.fin}` : d.date));

test('un rappel dit après une période ne devient pas un jour demandé', () => {
  const lu = lireDemande('mariage un samedi de juin, une cinquantaine, Laura Blanc, rappeler jeudi à 10h', { aujourdhui: '2026-12-23' });
  assert.deepEqual(lu.periode, { mois: ['2027-06'], jours: [6], partie: null });
  assert.deepEqual(lu.rappel, { date: '2026-12-24', heure: '10:00' });
  assert.deepEqual(lireDemande('elle rappelle pour un samedi de juin', { aujourdhui: '2026-12-23' }).periode.jours, [6]);
});

test('les questions que le client pose par la voix de l’équipe', () => {
  const q = (t) => lireDemande(t, { aujourdhui: '2026-12-23' });
  const deux = q('Mariage le 12 juin 45 personnes. Elle demande si on peut danser et où garer un car');
  assert.deepEqual(deux.demandes, ['On peut danser ?', 'Où garer un car ?']);
  assert.equal(deux.reste, undefined);
  assert.deepEqual(q('30 personnes, aimerait savoir s’il y a un parking, combien coûte le menu enfant').demandes, ['Il y a un parking ?', 'Combien coûte le menu enfant ?']);
  assert.deepEqual(q('demande si on peut amener le gâteau ou le vin').demandes, ['On peut amener le gâteau ou le vin ?']);
  assert.equal(q('demande un devis pour 30 personnes').demandes, undefined);
  assert.deepEqual(q('mariage, cocktail dehors, elle demande si les chiens sont acceptés').reste, ['cocktail dehors']);
});

test('« samedi prochain » : les deux dates, au client de choisir', () => {
  assert.deepEqual(jours('table de 25 samedi prochain'), ['2026-12-26', '2027-01-02']);
  assert.deepEqual(jours('dinner for 25 next friday'), ['2026-12-25', '2027-01-01']);
  assert.deepEqual(jours('table de 25 samedi'), ['2026-12-26']);
  assert.deepEqual(jours('table de 25 samedi en huit'), ['2027-01-02']);
});

test('un rendez-vous n’est pas la date du repas', () => {
  const r = (note) => { const x = lire(note); return [jours(note), x.heure || '', x.rappel || null, x.reste || []]; };
  const visite = (date, heure) => ({ date, heure, rdv: true });
  assert.deepEqual(r('mariage le 12 juin 80 personnes, ils viennent visiter samedi à 10h'), [['2027-06-12'], '', visite('2026-12-26', '10:00'), []]);
  assert.deepEqual(r('rdv samedi 10h pour voir la salle, mariage le 12 juin 80 personnes à 17h'), [['2027-06-12'], '17:00', visite('2026-12-26', '10:00'), []]);
  assert.deepEqual(r('Hochzeit am 12. Juni, 80 Personen, Besichtigung am 9. Januar um 10 Uhr'), [['2027-06-12'], '', visite('2027-01-09', '10:00'), []]);
  assert.deepEqual(r('séminaire 3 mars 20 personnes, passe demain à 15h voir la salle'), [['2027-03-03'], '', visite('2026-12-24', '15:00'), []]);
  assert.deepEqual(r('wedding June 12, 80 guests, they would like to visit on Saturday at 10am'), [['2027-06-12'], '', visite('2026-12-26', '10:00'), []]);
  // La cuisine doit le savoir : la phrase reste entière.
  assert.deepEqual(r('mariage 12 juin 80 pers, dégustation le 15 avril à 18h'), [['2027-06-12'], '', visite('2027-04-15', '18:00'), ['dégustation le 15 avril à 18h']]);
  // Aucune date de mariage : la visite n'en devient pas une.
  assert.deepEqual(r('mariage 80 personnes, visite samedi à 10h'), [[], '', visite('2026-12-26', '10:00'), []]);
  // Le groupe vient visiter : c'est sa date.
  assert.deepEqual(jours('visite de la cave le 12 juin puis repas, 30 personnes'), ['2027-06-12']);
  assert.deepEqual(jours('we would like to visit on June 12 with 30 people'), ['2027-06-12']);
  assert.equal(lire('le 12 juin, 45 personnes en car, rendez-vous à 12h devant').heure, '12:00');
});

test('le mot « rappeler » ne vaut que pour son jour', () => {
  const x = lire('rappeler samedi 10h, mariage le 12 juin 80 personnes');
  assert.deepEqual([jours('rappeler samedi 10h, mariage le 12 juin 80 personnes'), x.rappel], [['2027-06-12'], { date: '2026-12-26', heure: '10:00' }]);
  assert.deepEqual(lire('mariage en juin, rappeler le 12 ou le 13 janvier').rappel, { date: '2027-01-12', heure: null });
  assert.equal(jours('mariage en juin, rappeler le 12 ou le 13 janvier').length, 0);
  // Les deux : le plus proche attend quelqu'un.
  assert.deepEqual(lire('mariage le 12 juin, visite le 20 janvier à 14h, rappeler mardi').rappel, { date: '2026-12-29', heure: null });
});

test('une date abandonnée ne revient pas', () => {
  assert.deepEqual(jours('le 12 juin annulé, reporté au 19 juin, 80 personnes'), ['2027-06-19']);
  assert.deepEqual(jours('finalement le 19 juin au lieu du 12, mariage 80 personnes'), ['2027-06-19']);
  assert.deepEqual(jours('mariage reporté du 12 au 19 juin'), ['2027-06-19']);
  assert.deepEqual(jours('le 12 juin pas possible, le 19 juin oui'), ['2027-06-19']);
  assert.deepEqual(jours('pas le 12 juin mais le 19 juin'), ['2027-06-19']);
  assert.deepEqual(jours('séminaire du 12 au 14 juin'), ['2027-06-12/2027-06-14']);
});

test('ce que la brigade relira tient en peu de mots', () => {
  assert.deepEqual(lire('Nous aimerions fêter les 80 ans de notre mère le samedi 17 avril à midi, 35 personnes').reste, ['80 ans de notre mère']);
  assert.deepEqual(lire('enterrement de mon père vendredi, environ 60').reste, ['enterrement de mon père']);
  assert.equal(lire('le 20.02, 18 couverts, sans gluten pour 2').reste, undefined);
  assert.equal(lire('le 20.02, 18 couverts, sans gluten pour 2').allergiesNote, 'sans gluten pour 2');
  assert.equal(lire('mariage le 12 juin 80 personnes, cérémonie à 15h, repas à 19h').reste, undefined);
});

test('une note jetée à la volée remplit tout', () => {
  const d = lire('mariage 12 juin 80 dupont 079 123 45 67');
  assert.equal(d.type, 'mariage');
  assert.deepEqual(d.dates, [{ date: '2027-06-12', fin: null, jourDit: null }]);
  assert.equal(d.nbMax, 80);
  assert.equal(d.nom, 'Dupont');
  assert.equal(d.telephone, '079 123 45 67');
  assert.equal(d.reste, undefined);
});

test('une note vide, ou qui ne dit rien, ne remplit rien', () => {
  assert.deepEqual(lire(''), {});
  assert.deepEqual(lire('   '), {});
  assert.deepEqual(lire(null), {});
  assert.deepEqual(Object.keys(lire('bonjour')), []);
});

test('dates : jour et mois, listes, étendues', () => {
  assert.deepEqual(jours('le 12 ou le 19 juin'), ['2027-06-12', '2027-06-19']);
  assert.deepEqual(jours('12, 19 ou 26 juin 2028'), ['2028-06-12', '2028-06-19', '2028-06-26']);
  assert.deepEqual(jours('le 12 juin ou le 19'), ['2027-06-12', '2027-06-19']);
  assert.deepEqual(jours('le 28 juin ou le 5'), ['2027-06-28', '2027-07-05']);
  assert.deepEqual(jours('du 12 au 14 avril'), ['2027-04-12/2027-04-14']);
  assert.deepEqual(jours('12-14 avril'), ['2027-04-12/2027-04-14']);
  assert.deepEqual(jours('les 12 et 13 juin'), ['2027-06-12/2027-06-13']);
  assert.deepEqual(jours('les 12 et 19 juin'), ['2027-06-12', '2027-06-19']);
  assert.deepEqual(jours('du 30 mai au 2 juin'), ['2027-05-30/2027-06-02']);
  assert.deepEqual(jours('du 12.06 au 14.06.2027'), ['2027-06-12/2027-06-14']);
  assert.deepEqual(jours('samedi 12 ou dimanche 13 juin'), ['2027-06-12', '2027-06-13']);
  assert.deepEqual(jours('le premier mai'), ['2027-05-01']);
  assert.deepEqual(jours('le 1er août'), ['2027-08-01']);
});

test('dates : en chiffres', () => {
  assert.deepEqual(jours('12.06.2027'), ['2027-06-12']);
  assert.deepEqual(jours('12/6'), ['2027-06-12']);
  assert.deepEqual(jours('le 12.6.27 120 personnes'), ['2027-06-12']);
  assert.deepEqual(jours('2027-06-12'), ['2027-06-12']);
  assert.deepEqual(jours('le 12.06'), ['2027-06-12']);
  // Un point sans rien qui dise une date : un prix, une heure.
  assert.deepEqual(jours('menu à 12.10'), []);
  assert.deepEqual(jours('vers 19.30'), []);
  assert.deepEqual(jours('ouvert 24/7'), []);
  assert.deepEqual(jours('31 juin'), []);
});

test("dates : l'année est la prochaine, sauf si elle est dite", () => {
  assert.deepEqual(jours('le 24 décembre'), ['2026-12-24']);
  assert.deepEqual(jours('le 22 décembre'), ['2027-12-22']);
  assert.deepEqual(jours('le 12 juin 2028'), ['2028-06-12']);
  assert.deepEqual(jours("le 5 janvier de l'année prochaine"), ['2027-01-05']);
  assert.deepEqual(jours('le 29 février'), ['2028-02-29']);
  // Une date passée n'est pas celle d'un repas à venir.
  assert.deepEqual(jours('comme le 12 juin 2025'), []);
});

test('dates : dites par rapport à aujourd’hui', () => {
  assert.deepEqual(jours('demain midi'), ['2026-12-24']);
  assert.deepEqual(jours('après-demain'), ['2026-12-25']);
  assert.deepEqual(jours('samedi'), ['2026-12-26']);
  assert.deepEqual(jours('mercredi'), ['2026-12-30']);
  assert.deepEqual(jours('samedi en huit'), ['2027-01-02']);
  assert.deepEqual(jours('dans 10 jours'), ['2027-01-02']);
  assert.deepEqual(jours('le 12 à midi'), ['2027-01-12']);
  assert.deepEqual(jours('tomorrow evening'), ['2026-12-24']);
  assert.deepEqual(jours('Guten Morgen'), []);
});

test('un jour de la semaine qui ne tombe pas à cette date se voit', () => {
  assert.equal(lire('dimanche 12 juin').dates[0].jourDit, 7);
  assert.equal(lire('samedi 12 juin').dates[0].jourDit, 6);
  assert.equal(lire('sam. 12 juin').dates[0].jourDit, 6);
});

test('sans jour précis : une période', () => {
  assert.deepEqual(lire('un samedi de juin').periode, { mois: ['2027-06'], jours: [6], partie: null });
  assert.deepEqual(lire('fin août').periode, { mois: ['2027-08'], jours: [], partie: 'fin' });
  assert.deepEqual(lire('mai ou juin 2027').periode.mois, ['2027-05', '2027-06']);
  assert.deepEqual(lire('entre mai et septembre').periode.mois, ['2027-05', '2027-06', '2027-07', '2027-08', '2027-09']);
  assert.deepEqual(lire('cet été').periode.mois, ['2027-06', '2027-07', '2027-08']);
  assert.deepEqual(lire('un week-end de mars').periode.jours, [6, 7]);
  assert.equal(lire('mariage en 2028').periode.annee, 2028);
  // « Nous avons été 40 » ne parle pas de la saison.
  assert.equal(lire('nous avons été 40').periode, undefined);
  assert.equal(lire('we may be 40').periode, undefined);
});

test('un rappel et une limite ne sont pas la date du repas', () => {
  const d = lire('mariage le 12 juin, option jusqu\'au 15 janvier, rappeler lundi à 14h');
  assert.deepEqual(d.dates.map((x) => x.date), ['2027-06-12']);
  assert.equal(d.limite, '2027-01-15');
  assert.deepEqual(d.rappel, { date: '2026-12-28', heure: '14:00' });
  assert.equal(d.heure, undefined);
});

test('heures', () => {
  assert.equal(lire('à 19h').heure, '19:00');
  assert.equal(lire('19h30').heure, '19:30');
  assert.equal(lire('19 h 30').heure, '19:30');
  assert.equal(lire('à 19.30').heure, '19:30');
  assert.equal(lire('19:30').heure, '19:30');
  assert.equal(lire('at 7:30 pm').heure, '19:30');
  assert.equal(lire('um 18 Uhr').heure, '18:00');
  assert.equal(lire('samedi midi').heure, '12:00');
  assert.equal(lire('midi et demi').heure, '12:30');
  assert.equal(lire('samedi après-midi').heure, undefined);
  const d = lire('séminaire de 9h à 17h');
  assert.equal(d.heure, '09:00');
  assert.equal(d.heureFin, '17:00');
  assert.equal(lire('de 9 à 17h').heureFin, '17:00');
  // L'apéritif passe avant la cérémonie, et les deux sont au déroulé.
  const m = lire('cérémonie à 15h, apéro 16h30');
  assert.equal(m.heure, '16:30');
  assert.equal(m.reste, undefined);
  assert.deepEqual(m.deroule.map((x) => [x.heure, x.titre]), [['15:00', 'Cérémonie'], ['16:30', 'Apéritif']]);
  assert.equal(lire('10h 55 personnes').heure, '10:00');
  assert.equal(lire('10h 55 personnes').nbMax, 55);
});

test('convives : un nombre, une fourchette, en lettres', () => {
  const nb = (t) => { const d = lire(t); return [d.nbMin, d.nbMax]; };
  assert.deepEqual(nb('45 personnes'), [45, 45]);
  assert.deepEqual(nb('80p'), [80, 80]);
  assert.deepEqual(nb('entre 40 et 50'), [40, 50]);
  assert.deepEqual(nb('40-50 pers'), [40, 50]);
  assert.deepEqual(nb('40 ou 50 personnes'), [40, 50]);
  assert.deepEqual(nb('une quarantaine'), [40, 40]);
  assert.deepEqual(nb('on sera 45'), [45, 45]);
  assert.deepEqual(nb('nous serons environ 45'), [45, 45]);
  assert.deepEqual(nb('vingt-cinq personnes'), [25, 25]);
  assert.deepEqual(nb('quatre-vingt-dix personnes'), [90, 90]);
  assert.deepEqual(nb('table de 12'), [12, 12]);
  assert.deepEqual(nb('une personne allergique, 80 invités'), [80, 80]);
  assert.deepEqual(nb('80 personnes dont 3 allergiques aux noix'), [80, 80]);
  // Ni un âge, ni une durée, ni des chambres.
  assert.deepEqual(nb('anniversaire 50 ans'), [undefined, undefined]);
  assert.deepEqual(nb('séminaire de 3 jours, 12 chambres'), [undefined, undefined]);
  assert.deepEqual(nb('menu 3'), [undefined, undefined]);
});

test('convives : enfants, végétariens, apéritif plus large que le repas', () => {
  const d = lire('80 personnes dont 6 enfants et 4 végétariens');
  assert.deepEqual([d.nbMax, d.enfants, d.vegetariens], [80, 6, 4]);
  assert.equal(lire('45 adultes et 6 enfants').nbMax, 51);
  assert.equal(lire('45 personnes + 6 enfants').nbMax, 51);
  assert.equal(lire('45 personnes, 6 enfants').nbMax, 45);
  assert.equal(lire('30 personnes sans enfants').enfants, 0);
  assert.equal(lire('35 personnes. Deux personnes sont végétariennes').vegetariens, 2);
  const m = lire('apéro 120 personnes, repas 80, mariage');
  assert.deepEqual([m.nbMax, m.nbApero, m.type], [80, 120, 'mariage']);
});

const moments = (note) => (lire(note).deroule || []).map((m) => [m.heure, m.fin, m.titre, m.lieu, m.nb]);

test("le déroulé d'un mariage : chaque moment garde son heure, son lieu, son nombre", () => {
  const note = "Mariage de Mme Dupont le 12 juin 2027, 80 personnes. Apéro à 17h sur la terrasse avec 120 personnes, repas à 19h30 en salle, soirée jusqu'à 2h avec soupe à l'oignon à minuit. 079 123 45 67";
  const d = lire(note);
  assert.deepEqual([d.nbMin, d.nbMax, d.nbApero, d.heure, d.heureFin], [80, 80, 120, '19:30', '02:00']);
  assert.equal(d.reste, undefined);
  assert.deepEqual(moments(note), [
    ['17:00', '', 'Apéritif', 'Terrasse', 120], ['19:30', '', 'Repas', 'Salle', null],
    ['', '02:00', 'Soirée', '', null], ['00:00', '', 'En-cas', '', null],
  ]);
  assert.equal(d.deroule[3].plats, "Soupe à l'oignon");
});

test('le déroulé : pauses, lieu au nom propre, heure devant le mot', () => {
  assert.deepEqual(moments("séminaire, café d'accueil 8h30, pause 10h, lunch 12h, pause 15h30, apéro 18h au carnotzet").map((m) => [m[0], m[2], m[3]]), [
    ['08:30', "Café d'accueil", ''], ['10:00', 'Pause du matin', ''], ['12:00', 'Repas de midi', ''], ['15:30', "Pause de l'après-midi", ''], ['18:00', 'Apéritif', 'Carnotzet'],
  ]);
  assert.deepEqual(moments('17h apéro 19h30 repas').map((m) => [m[0], m[2]]), [['17:00', 'Apéritif'], ['19:30', 'Repas']]);
  const d = lire('Mariage 12 juin 2027, apéritif de 16h à 18h, souper à 19h avec 90 personnes en salle Mont Blanc, brunch du lendemain à 10h');
  assert.deepEqual([d.heure, d.heureFin, d.nom, d.nbMax], ['19:00', undefined, undefined, 90]);
  assert.deepEqual(d.deroule.map((m) => [m.heure, m.fin, m.lieu]), [['16:00', '18:00', ''], ['19:00', '', 'Salle Mont Blanc'], ['10:00', '', '']]);
  // Un repas précédé d'un apéritif n'est pas un apéritif dînatoire.
  assert.equal(lire('apéro 18h, repas 20h').type, undefined);
});

test("pas de déroulé sur un seul moment, une question ou deux jours", () => {
  [
    "Repas d'entreprise 40 personnes le 3 décembre 2027 à 19h", 'repas à midi, gâteau apporté par la famille', 'contemporains 1957, apéro puis raclette',
    'Est-ce possible un apéro à 18h puis un repas à 20h ?', 'Vendredi 11 juin 2027 apéro à 18h, samedi 12 juin repas à 19h',
  ].forEach((note) => assert.equal(lire(note).deroule, undefined, note));
  assert.deepEqual(lire('repas à midi, gâteau apporté par la famille').reste, ['gâteau apporté par la famille']);
});

test('téléphone : suisse, étranger, jamais une date', () => {
  assert.equal(lire('0791234567').telephone, '079 123 45 67');
  assert.equal(lire('079/123.45.67').telephone, '079 123 45 67');
  assert.equal(lire('+41791234567').telephone, '+41 79 123 45 67');
  assert.equal(lire('0041 79 123 45 67').telephone, '+41 79 123 45 67');
  assert.equal(lire('+41 (0)79 123 45 67').telephone, '+41 79 123 45 67');
  assert.equal(lire('06.12.34.56.78').telephone, '06 12 34 56 78');
  assert.equal(lire('+33 6 12 34 56 78 40 personnes').telephone, '+33 6 12 34 56 78');
  assert.equal(lire('+33 6 12 34 56 78 40 personnes').nbMax, 40);
  assert.equal(lire('079 123 45 67\n8 personnes').telephone, '079 123 45 67');
  assert.equal(lire('le 05.06.2027 à 19h30').telephone, undefined);
  assert.equal(lire('05.06.27 120 personnes').telephone, undefined);
  assert.equal(lire('05/06 079 123 45 67').telephone, '079 123 45 67');
});

test('un numéro incomplet se voit avant de raccrocher', () => {
  assert.equal(ecartTelephone('079 123 45 67'), null);
  assert.equal(ecartTelephone('079 123 45 6'), -1);
  assert.equal(ecartTelephone('+41 79 123 45 67'), null);
  assert.equal(ecartTelephone('+41 79 123 45'), -2);
  assert.equal(ecartTelephone('+33 6 12 34 56 78 9'), 1);
  assert.equal(ecartTelephone('0171 1234567'), null);
  assert.equal(ecartTelephone('+7 123'), null);
  assert.equal(ecartTelephone(''), null);
});

test('la lecture se charge à part, une seule fois', async () => {
  const lire1 = await chargerLecture();
  assert.equal(typeof lire1, 'function');
  assert.equal(await chargerLecture(), lire1);
});

test('nom', () => {
  const nom = (t) => lire(t).nom;
  assert.equal(nom('mme dupont, 30 personnes'), 'Mme Dupont');
  assert.equal(nom('Monsieur et Madame Rey'), 'Monsieur et Madame Rey');
  assert.equal(nom('famille Bonvin samedi'), 'Famille Bonvin');
  assert.equal(nom('séminaire Raiffeisen 25 personnes'), 'Raiffeisen');
  assert.equal(nom('mariage Julie et Thomas 079 123 45 67'), 'Julie et Thomas');
  assert.equal(nom('mariage de Julie et Thomas'), 'Julie et Thomas');
  assert.equal(nom("les 50 ans de Paul d'Amico"), "Paul d'Amico");
  assert.equal(nom('un groupe arrive de Genève en car'), undefined);
  assert.equal(nom("jusqu'au bout de la nuit"), undefined);
  assert.equal(nom('mariage, terrasse si beau temps'), undefined);
  // Le nom du téléphone l'emporte sur la personne que l'on fête.
  assert.equal(nom('50 ans de Paul, surprise, Léa 078 765 43 21'), 'Léa');
  // Le nom s'arrête au verbe, et une ville n'est pas un client.
  assert.equal(nom('Mme Rey vient de rappeler, ils seront 42'), 'Mme Rey');
  assert.equal(nom('mme rey préfère le menu à 98'), 'Mme Rey');
  assert.equal(nom('Nous sommes une entreprise de Sion et cherchons une salle'), undefined);
  assert.equal(nom('vu avec Paul au bureau, groupe 30 personnes'), undefined);
  assert.equal(nom("repas d'entreprise, hôtel Bellevue pour dormir"), undefined);
  // Une société garde son nom entier, avec la personne qui appelle.
  assert.equal(nom('commune de Sion, 45 personnes'), 'Commune de Sion');
  assert.equal(nom('entreprise Dupont SA 30 personnes'), 'Entreprise Dupont SA');
  assert.equal(nom('société de tir de Fully 28 personnes, contact Mme Rey 079 555 12 34'), 'Société de tir de Fully, Mme Rey');
  assert.equal(nom("fanfare L'Avenir, 60 personnes, Jean Roduit 079 555 88 11"), "Fanfare L'Avenir, Jean Roduit");
  assert.equal(nom("demande de l'office du tourisme : 25 journalistes"), 'Office du tourisme');
  assert.equal(nom('Meilleures salutations Pierre Favre, Fiduciaire Alpina'), 'Fiduciaire Alpina, Pierre Favre');
  // Un courriel recopié sur une seule ligne.
  assert.equal(nom('Merci de me rappeler au 079 555 12 34. Cordialement Julie Morand'), 'Julie Morand');
  assert.equal(nom('Hochzeit, 12. Juni, 70 Personen. Freundliche Grüsse Thomas Zimmermann'), 'Thomas Zimmermann');
  assert.equal(nomDeLAdresse('marie.dupont@gmail.com'), 'Marie Dupont');
  assert.equal(nomDeLAdresse('info.reservation@hotel.ch'), '');
  assert.equal(nomDeLAdresse('mdupont@gmail.com'), '');
});

test('les formules d’appel et de courriel ne vont pas à la brigade', () => {
  const reste = (t) => { const d = lire(t); return [d.reste, d.demandes]; };
  const rien = [undefined, undefined];
  assert.deepEqual(reste('Suite à notre échange téléphonique, je vous confirme notre venue le 12 juin avec 45 personnes.'), rien);
  assert.deepEqual(reste("Je vous contacte au sujet de notre repas de fin d'année le 11 décembre, 35 personnes."), rien);
  assert.deepEqual(reste('Mme Dupont a rappelé : finalement 90 personnes le 12 juin'), rien);
  assert.deepEqual(reste('M. Rey a rappelé, il confirme pour 40 personnes le 14 mars à midi'), rien);
  assert.deepEqual(reste('Pouvez-vous me faire une offre pour un apéritif dînatoire de 50 personnes le 4 mars ?'), rien);
  assert.deepEqual(reste('Do you have availability on 5 June for 40 people? Could you send me a quote?'), rien);
  // Ce qui dit quelque chose reste, avec sa négation.
  assert.deepEqual(reste('Je me permets de vous contacter pour organiser le mariage de ma fille le 19 juin')[0], ['mariage de ma fille']);
  assert.deepEqual(reste('Mme Rey, elle ne sait pas encore combien ils seront')[0], ['elle ne sait pas encore combien ils seront']);
  assert.deepEqual(reste('menu à confirmer, 30 personnes le 8 mai')[0], ['menu à confirmer']);
});

test('« le menu à 98 » est un prix, « jeudi soir 18 février » une seule date', () => {
  const d = lire('mme rey préfère le menu à 98');
  assert.deepEqual([d.nbMax, d.budget, d.menuDit, d.reste], [undefined, { min: null, max: 98, par: 'personne' }, { prix: 98 }, undefined]);
  assert.deepEqual([lire('Nous prendrons le menu à 58. Merci').menuDit, lire('Nous prendrons le menu à 58. Merci').nbMax], [{ prix: 58 }, undefined]);
  // « Menu 2 » se choisit ; deux menus, ou un menu enfant, se lisent.
  const m = lire('mariage 12 juin 80 personnes, ils prennent le menu 2');
  assert.deepEqual([m.nbMax, m.menuDit, m.reste], [80, { numero: 2 }, undefined]);
  assert.deepEqual(jours('40 personnes, menu 2, 6 mars'), ['2027-03-06']);
  ['menu 2 ou 3 à voir', 'menu 2 pour les adultes et menu 3 pour les enfants', '2 menus enfants', 'menu 3 plats'].forEach((t) => {
    const x = lire(t);
    assert.equal(x.menuDit, undefined, t);
    assert.ok(x.reste.length, t);
  });
  assert.deepEqual(jours('repas jeudi soir 18 février, 18 personnes'), ['2027-02-18']);
  assert.deepEqual(jours('samedi midi 12 juin ou samedi midi 19 juin'), ['2027-06-12', '2027-06-19']);
});

test('type et occasion', () => {
  const type = (t) => { const d = lire(t); return [d.type, d.occasion]; };
  assert.deepEqual(type('Marie Dupont, 12 personnes'), [undefined, undefined]);
  assert.deepEqual(type('50 ans de mariage'), ['anniversaire', undefined]);
  assert.deepEqual(type('mariage, apéritif sur la terrasse'), ['mariage', undefined]);
  assert.deepEqual(type('baptême'), ['groupe', 'Baptême']);
  assert.deepEqual(type("souper d'entreprise"), ['groupe', "Repas d'entreprise"]);
  assert.deepEqual(type('réunion de famille'), ['groupe', 'Repas de famille']);
  assert.deepEqual(type('réunion du comité'), ['seminaire', undefined]);
  assert.deepEqual(type('apéro dînatoire'), ['apero_dinatoire', undefined]);
  assert.deepEqual(type('Hochzeit'), ['mariage', undefined]);
});

test('budget', () => {
  assert.deepEqual(lire('budget 90.- par personne').budget, { min: null, max: 90, par: 'personne' });
  assert.deepEqual(lire('entre 60 et 80 francs').budget, { min: 60, max: 80, par: 'personne' });
  assert.deepEqual(lire("budget total 5'000 francs").budget, { min: null, max: 5000, par: 'total' });
  assert.deepEqual(lire('CHF 85 pp').budget, { min: null, max: 85, par: 'personne' });
  assert.equal(lire('acompte de 500 francs').budget, undefined);
  assert.equal(lire('70 personnes, 95 francs max').nbMax, 70);
});

test('allergies : seulement ce qui est annoncé', () => {
  const d = lire('un enfant allergique aux arachides et au gluten, menu poisson');
  assert.deepEqual(d.allergenesIds, ['gluten', 'arachides']);
  assert.equal(d.allergiesNote, 'un enfant allergique aux arachides et au gluten');
  assert.deepEqual(lire('allergies : noix, lactose').allergenesIds, ['lactose', 'fruits_coque']);
  assert.deepEqual(lire('2 coeliaques').allergenesIds, ['gluten']);
  assert.deepEqual(lire('sans gluten pour 2').allergenesIds, ['gluten']);
  assert.deepEqual(lire('one guest has a nut allergy').allergenesIds, ['fruits_coque']);
  assert.deepEqual(lire('allergic to peanuts and milk').allergenesIds, ['lactose', 'arachides']);
  assert.equal(lire('menu poisson ou viande').allergenesIds, undefined);
  // Une allergie que l'app ne connaît pas reste écrite.
  const k = lire('allergique au kiwi');
  assert.equal(k.allergenesIds, undefined);
  assert.equal(k.allergiesNote, 'allergique au kiwi');
});

test("un e-mail collé : l'en-tête donne le nom, jamais la date", () => {
  const d = lire('De : Marie Dupont <marie.dupont@gmail.com>\nEnvoyé : mardi 22 décembre 2026 14:32\nÀ : info@restaurant.ch\nObjet : Séminaire mars 2027\n\nBonjour,\nNous cherchons une salle pour 18 personnes. Avez-vous un projecteur ?\nMeilleures salutations\nMarie Dupont');
  assert.equal(d.nom, 'Marie Dupont');
  assert.equal(d.email, 'marie.dupont@gmail.com');
  assert.equal(d.type, 'seminaire');
  assert.equal(d.dates, undefined);
  assert.deepEqual(d.periode.mois, ['2027-03']);
  assert.equal(d.heure, undefined);
  assert.equal(d.nbMax, 18);
  assert.deepEqual(d.demandes, ['Avez-vous un projecteur']);
});

test('les langues des clients', () => {
  const en = lire('Hello, we would like to book a dinner for our wedding on June 19th 2027, we will be around 60 people. Best regards,\nSarah Miller\n+44 7911 123456');
  assert.deepEqual([en.langue, en.type, en.nbMax, en.nom, en.dates[0].date], ['en', 'mariage', 60, 'Sarah Miller', '2027-06-19']);
  const de = lire('Guten Tag, wir möchten am Samstag, 12. Juni 2027 unsere Hochzeit bei Ihnen feiern. Wir sind ca. 70 Personen. Freundliche Grüsse\nThomas Zimmermann');
  assert.deepEqual([de.langue, de.type, de.nbMax, de.nom, de.dates[0].date], ['de', 'mariage', 70, 'Thomas Zimmermann', '2027-06-12']);
  const it = lire('Buongiorno, vorremmo prenotare una cena per 25 persone sabato 13 marzo alle 20. Grazie\nMarco Rossi');
  assert.deepEqual([it.langue, it.nbMax, it.nom, it.dates[0].date, it.heure], ['it', 25, 'Marco Rossi', '2027-03-13', '20:00']);
  assert.equal(lire('mariage le 12 juin, parle anglais').langue, 'en');
});

test('rien ne se perd : ce qui n’est pas rangé revient mot pour mot', () => {
  assert.deepEqual(lire('12/06 mariage 80p terrasse si beau temps, gâteau apporté').reste, ['terrasse si beau temps', 'gâteau apporté']);
  assert.deepEqual(lire("50 ans de Paul, c'est une surprise").reste, ['50 ans de Paul', "c'est une surprise"]);
  assert.equal(lire("50 ans de Paul, c'est une surprise").surprise, true);
  assert.deepEqual(lire('contemporains 1957, apéro puis raclette').reste, ['contemporains 1957', 'apéro puis raclette']);
  // Une phrase d'argent ne va pas à la brigade.
  assert.equal(lire('budget 90 francs par personne').reste, undefined);
});

test('durée : un séminaire de deux jours a deux jours', () => {
  assert.deepEqual(jours('séminaire de 2 jours le 3 mars'), ['2027-03-03/2027-03-04']);
  assert.equal(lire('séminaire de 2 jours').nbJours, 2);
});

test('nombres en lettres', () => {
  const cas = { 'quatre-vingt-dix': 90, 'soixante et onze': 71, 'cent vingt': 120, 'deux cents': 200, septante: 70, funfundvierzig: 45, 'forty-five': 45, 'vingt et un': 21 };
  Object.entries(cas).forEach(([ecrit, n]) => assert.equal(valeurNombre(ecrit), n, ecrit));
  assert.equal(valeurNombre('bonjour'), null);
});

test('un long texte se lit vite, quel qu’il soit', () => {
  const morceaux = ['le 12 ', '12, 13 et 14 ', '079 ', '80 personnes ', 'allergique aux ', 'entre 40 et ', 'mariage de Julie ', '19h30 ', 'dont 6 enfants ', "l'apéro ", '\n', '5000.- ', 'vingt et un ', 'a b c ', '0', '....', "''''", 'samedi '];
  for (let graine = 1; graine <= 40; graine += 1) {
    let n = graine * 7919;
    let texte = '';
    while (texte.length < 8000) { n = (n * 1103515245 + 12345) % 2147483648; texte += morceaux[n % morceaux.length]; }
    const debut = performance.now();
    lire(texte);
    assert.ok(performance.now() - debut < 1500, `graine ${graine}`);
  }
});

// ── Les moments, tels que les clients les écrivent ──────────────────────────
const momentsLus = (note) => (lire(note).deroule || []).map((m) => `${m.heure || '?'} ${m.titre}${m.lieu ? ` @${m.lieu}` : ''}${m.nb ? ` x${m.nb}` : ''}`);
const reste = (note) => (lire(note).reste || []).map((x) => x.charAt(0).toUpperCase() + x.slice(1));

test('le nombre du groupe est celui du repas, pas celui de l\'apéritif', () => {
  const anglais = lire('Aperitif at 5pm for 120 people and dinner at 7:30pm for 80 people on 12 June 2027');
  assert.deepEqual([anglais.nbMax, anglais.heure], [80, '19:30']);
  assert.deepEqual(momentsLus('Aperitif at 5pm for 120 people and dinner at 7:30pm for 80 people on 12 June 2027'), ['17:00 Apéritif x120', '19:30 Repas']);
  assert.equal(lire("Apéro à 18h suivi d'une raclette pour 45 personnes le 12 mars 2027, 2 personnes en chaise roulante").nbMax, 45);
  assert.equal(lire('Aperitivo alle 17 per 120 persone, pranzo alle 19 per 80 persone').nbMax, 80);
  assert.equal(lire("Mariage le 12 juin 2027, vin d'honneur à 16h pour 150 personnes, repas à 19h pour 80 personnes").nbMax, 80);
});

test('une partie du groupe n\'est pas le nombre d\'un moment', () => {
  [
    'Mariage Dupont 12 juin 2027. Apéro à 17h, repas à 19h avec 80 adultes et 12 enfants',
    '80 personnes, apéro 17h, repas à 19h30 avec 3 personnes sans gluten',
    'Mariage 12 juin 2027, apéro 17h, repas à 19h30 en tables de 8 personnes, 80 personnes',
    '80 personnes, apéro 17h, repas à 19h30, dont 5 personnes en chaise roulante',
  ].forEach((note) => assert.deepEqual((lire(note).deroule || []).map((m) => m.nb), [null, null], note));
  assert.equal(lire('Repas à 19h30 avec 80 personnes, 30 personnes en plus pour la soirée dès 22h').nbMax, 80);
  assert.deepEqual(reste('80 personnes, apéro 17h, repas à 19h30 avec 3 personnes sans gluten'), ['Repas à 19h30 avec 3 personnes sans gluten']);
});

test('un séminaire commence à son arrivée, pas à sa première pause', () => {
  assert.equal(lire("séminaire 20 personnes le 10 mars 2027 de 9h à 17h, pause du matin à 10h, pause de l'après-midi à 15h").heure, '09:00');
  assert.equal(lire('Séminaire 15 personnes 4 mars 2027 dès 8h30, pause à 10h, lunch à 12h').heure, '08:30');
  assert.equal(lire('séminaire 20 personnes le 10 mars 2027, livraison du matériel à 7h, pause à 10h, lunch à 12h').heure, '10:00');
});

test('un moment annulé, en option ou impossible n\'entre pas au déroulé, la brigade le lit', () => {
  const annule = 'Mariage 12 juin 2027, 80 personnes, apéro annulé, repas à 19h30, gâteau à 22h';
  assert.deepEqual(momentsLus(annule), ['19:30 Repas', '22:00 Gâteau']);
  assert.deepEqual(reste(annule), ['Apéro annulé']);
  assert.deepEqual(momentsLus('Mariage 80 personnes 12 juin 2027, apéro impossible avant 18h, repas à 20h, gâteau 22h'), ['20:00 Repas', '22:00 Gâteau']);
  assert.deepEqual(reste('apéro en option à 17h, repas à 19h30, gâteau 22h'), ['Apéro en option à 17h']);
  assert.deepEqual(momentsLus('Le client hésite entre un apéro à 17h et un repas à 19h'), []);
});

test('un repas corrigé dans la note n\'en fait pas deux, la correction reste à lire', () => {
  const note = 'Apéro à 17h, repas à 19h. Finalement repas à 20h';
  assert.deepEqual(momentsLus(note), ['17:00 Apéritif', '19:00 Repas']);
  assert.deepEqual(reste(note), ['Finalement repas à 20h']);
});

test('deux heures dans la même phrase : la première, et la phrase reste à lire', () => {
  assert.deepEqual(momentsLus('apéro à 17h ou 17h30, repas à 19h ou 19h30'), ['17:00 Apéritif', '19:00 Repas']);
  assert.deepEqual(reste('apéro à 17h ou 17h30, repas à 19h ou 19h30'), ['Apéro à 17h ou 17h30', 'Repas à 19h ou 19h30']);
  assert.deepEqual(momentsLus('apéro à 17h, repas à 19h30 avec discours à 21h'), ['17:00 Apéritif', '19:30 Repas']);
  assert.deepEqual(reste('apéro à 17h, repas à 19h30 avec discours à 21h'), ['Repas à 19h30 avec discours à 21h']);
  assert.deepEqual(reste("apéro à 17h, repas à 19h30 et feu d'artifice à 22h30"), ["Repas à 19h30 et feu d'artifice à 22h30"]);
});

test('le DJ, les livraisons et le repas du chauffeur ne sont pas des moments du groupe', () => {
  const coulisses = 'Mariage Dupont 12 juin 2027, 80 personnes, apéro 17h, repas à 19h30, arrivée du DJ à 16h, livraison du gâteau à 15h';
  assert.deepEqual(momentsLus(coulisses), ['17:00 Apéritif', '19:30 Repas']);
  assert.deepEqual(reste(coulisses), ['Arrivée du DJ à 16h', 'Livraison du gâteau à 15h']);
  assert.equal(lire('40 personnes, repas à 12h, repas chauffeur à 11h30, en car').heure, '12:00');
  assert.deepEqual(momentsLus('mariage, arrivée des fleurs à 10h, apéro à 17h, repas à 19h'), ['17:00 Apéritif', '19:00 Repas']);
  assert.deepEqual(momentsLus('mariage 80 personnes, repas à 19h, soirée avec DJ dès 22h'), ['19:00 Repas', '22:00 Soirée']);
});

test('« souper » est un repas, « puis » ne reste pas à lire', () => {
  assert.deepEqual(momentsLus('apéro 17h, souper 19h30'), ['17:00 Apéritif', '19:30 Repas']);
  assert.deepEqual(reste('apéro à 11h30 puis repas à 12h30'), []);
  assert.deepEqual(reste('Aperitif at 5pm followed by dinner at 7pm for 40 people'), []);
});

test('ce qu\'un moment dit de plus reste écrit en entier', () => {
  assert.deepEqual(reste('apéro 17h avec huîtres et champagne, repas 19h30 sans porc'), ['Apéro 17h avec huîtres et champagne', 'Repas 19h30 sans porc']);
});

test('une salle n\'est pas le nom du client', () => {
  assert.equal(lire('45 pers salle Mont Blanc le 12 mars 2027').nom || '', '');
  assert.equal(lire('mariage 12 juin 2027 80 pers terrasse rey 0791234567').nbMax, 80);
});
