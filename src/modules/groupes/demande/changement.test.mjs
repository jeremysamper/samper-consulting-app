import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aRevoir, baseDeLecture, brouillonDe, changerDeJours, completerAncienne, contenuDuChangement, corriger, dateDuSejour, demandeDepuisGroupe, demandeReportee, differences,
  ecritures, effets, effetsDuSejour, empechements, joursDuGroupe, lireDansLeBrouillon, reprendreReporte, reprendreSaisie,
} from './changement.js';
import { fusionner, nouvelleDemande, versGroupes } from './demande.js';
import { sansSaPlace } from './disponibilite.js';
import { lireChangement } from './lireChangement.js';
import { lireDemande } from './lireDemande.js';

const AUJ = '2026-12-23';
const groupe = {
  id: 'g1', dateEvenement: '2027-06-12', heure: '18:00', typeGroupe: 'mariage', menuNumero: 2, nom: 'Famille Dupont', contact: '079 123 45 67',
  nbPax: 60, nbEnfants: 4, nbVegetariens: 2, allergenesIds: ['gluten'], allergiesNote: '1 coeliaque', commentaires: 'Cocktail dehors', modifications: '',
  statut: 'lu', annule: false, choix: {}, menuPersonnalise: null,
};
const lire = (note, g = groupe, d = brouillonDe(g)) => lireDansLeBrouillon({ ...d, note }, lireChangement(note, { aujourdhui: AUJ, base: baseDeLecture(g, [{ numero: 1, prix: 72 }, { numero: 2, prix: 85 }, { numero: 3, prix: 98 }]) }), g);
const champs = (liste) => liste.map((x) => x.champ);

// Un séminaire de trois jours : trois groupes.
const jour = (i, date, plus = {}) => ({
  ...groupe, id: `s${i}`, typeGroupe: 'seminaire', nom: 'Fiduciaire Alpina', dateEvenement: date, nbPax: 18, nbEnfants: null, nbVegetariens: null, menuNumero: 1,
  allergenesIds: [], allergiesNote: '', heure: '08:30', commentaires: `Jour ${i} sur 3\nEn U`, ...plus,
});
const sejour = [jour(1, '2027-02-09'), jour(2, '2027-02-10'), jour(3, '2027-02-11')];

test('un séjour se retrouve par ses jours, sans se mêler à un autre', () => {
  const autre = [jour(1, '2027-03-02', { id: 'x1' }), jour(2, '2027-03-03', { id: 'x2' })];
  const tous = [...autre, sejour[2], sejour[0], groupe, sejour[1]];
  assert.deepEqual(joursDuGroupe(sejour[1], tous).map((g) => g.id), ['s1', 's2', 's3']);
  assert.deepEqual(joursDuGroupe(groupe, tous), [groupe]);
  assert.deepEqual(dateDuSejour(sejour), { date: '2027-02-09', fin: '2027-02-11', jourDit: null });
  // Un jour annulé ne compte plus ; pour rétablir, on ne cherche que les annulés.
  const coupe = tous.map((g) => (g.id === 's3' ? { ...g, annule: true } : g));
  assert.deepEqual(joursDuGroupe(sejour[0], coupe).map((g) => g.id), ['s1', 's2']);
  assert.deepEqual(joursDuGroupe(sejour[0], coupe, { annules: true }).map((g) => g.id), ['s1', 's3']);
});

test('le brouillon reprend le groupe, sans montrer « Jour 2 sur 3 »', () => {
  const d = brouillonDe(sejour[1]);
  assert.equal(d.brigade, 'En U');
  assert.equal(d.nbMax, 18);
  assert.equal(brouillonDe({ ...groupe, commentaires: 'Langue du client : allemand\nTerrasse' }).langue, 'de');
  assert.deepEqual(differences(brouillonDe(groupe), groupe), []);
});

test('la note change ce qu’elle dit, et rien d’autre', () => {
  const d = lire('45 personnes, le 19 juin à 19h30');
  assert.deepEqual(champs(differences(d, groupe)), ['date', 'heure', 'nombre']);
  assert.deepEqual(differences(d, groupe)[2], { champ: 'nombre', avant: 60, apres: 45 });
  // La note effacée : tout revient comme c'était.
  assert.deepEqual(differences(lire('', groupe, d), groupe), []);
  // Ce qui n'a pas de case s'ajoute à la note de la brigade.
  assert.equal(lire('prévoir un micro').brigade, 'Cocktail dehors\nPrévoir un micro');
});

test('une case corrigée à la main ne bouge plus', () => {
  const d = corriger(lire('45 personnes'), { nbMax: 50 });
  assert.equal(d.nbMin, 50);
  assert.equal(lire('45 personnes, le 19 juin', groupe, d).nbMax, 50);
  assert.equal(lire('45 personnes, le 19 juin', groupe, d).dates[0].date, '2027-06-19');
});

test('reporté à un mois donné : le jour reste à choisir', () => {
  const d = lire('reporter en septembre');
  assert.deepEqual(d.dates, []);
  assert.ok(d.periode);
  assert.deepEqual(empechements(d), ['date']);
  // La date touchée au calendrier retire la période.
  assert.equal(corriger(d, { dates: [{ date: '2027-09-11', fin: null, jourDit: null }] }).periode, null);
});

test('le numéro écrit autrement n’est pas un changement', () => {
  assert.deepEqual(differences(corriger(brouillonDe(groupe), { telephone: '+41 79 123 45 67' }), groupe), []);
  assert.deepEqual(champs(differences(corriger(brouillonDe(groupe), { telephone: '078 111 22 33' }), groupe)), ['contact']);
});

test('un contact écrit en toutes lettres garde ses mots', () => {
  const g = { ...groupe, contact: 'Mme Dupont, 079 123 45 67' };
  assert.equal(contenuDuChangement(lire('45 personnes', g), g).contact, 'Mme Dupont, 079 123 45 67');
  assert.equal(contenuDuChangement(lire('nouveau numéro 078 111 22 33', g), g).contact, 'Mme Dupont, 078 111 22 33');
  assert.equal(contenuDuChangement(corriger(brouillonDe(g), { email: 'marie@exemple.test' }), g).contact, 'Mme Dupont, 079 123 45 67, marie@exemple.test');
});

test('ce qui empêche d’enregistrer', () => {
  const d = brouillonDe(groupe);
  assert.deepEqual(empechements(d), []);
  assert.deepEqual(empechements(corriger(d, { nbMax: null, nom: ' ' })), ['nombre', 'nom']);
  assert.deepEqual(empechements(corriger(d, { enfants: 61 })), ['repartition']);
  // Un enfant peut être végétarien : la somme n'est pas une erreur.
  assert.deepEqual(empechements(corriger(d, { nbMax: 5, enfants: 4, vegetariens: 3 })), []);
  assert.deepEqual(empechements(lire('le 19 ou le 26 juin')), ['choix']);
});

// Un menu de mariage : l'entrée et le plat à la carte, un dessert d'été.
const menu = {
  typeGroupe: 'mariage', numero: 2, nom: 'Menu des alpages', regles: {},
  lignes: [
    { id: 'e1', section: 'entree', libelle: 'Truite fumée', ordre: 1, regime: 'poisson' }, { id: 'e2', section: 'entree', libelle: 'Velouté', ordre: 2, regime: 'vegetarien' },
    { id: 'p1', section: 'plat', libelle: 'Filet de boeuf', ordre: 1, regime: 'viande' }, { id: 'p2', section: 'plat', libelle: 'Risotto', ordre: 2, regime: 'vegetarien' },
    { id: 'd1', section: 'dessert', libelle: 'Abricots rôtis', ordre: 1, saison: 'ete' }, { id: 'd2', section: 'dessert', libelle: 'Tarte aux noix', ordre: 2, saison: 'hiver' },
  ],
};
const choix = {
  sections: {
    entree: { items: [{ id: 'e1', libelle: 'Truite fumée', quantite: 56 }] },
    plat: { items: [{ id: 'p1', libelle: 'Filet de boeuf', quantite: 54 }, { id: 'p2', libelle: 'Risotto', quantite: 2 }] },
    dessert: { items: [{ id: 'd1', libelle: 'Abricots rôtis' }] },
  },
};
const compose = { ...groupe, choix };
const suites = (d, g = compose, plus = {}) => effets(d, g, { menu, menus: [menu], ...plus });
const ids = (liste) => liste.map((x) => x.id);

test('ce qu’un changement entraîne : plats, saison, assiettes', () => {
  assert.deepEqual(suites(brouillonDe(compose)), []);
  // Un autre menu efface les plats choisis.
  assert.deepEqual(ids(suites(lire('menu 3', compose))), ['choix', 'relire']);
  // Le dessert d'été ne se sert pas en décembre.
  const hiver = suites(corriger(brouillonDe(compose), { dates: [{ date: '2027-12-11', fin: null, jourDit: null }] }));
  assert.deepEqual(hiver[0], { id: 'saison', plats: ['Abricots rôtis'] });
  // Moins de convives : les assiettes ne tombent plus juste.
  const moins = suites(lire('45 personnes', compose))[0];
  assert.equal(moins.id, 'quantites');
  assert.equal(moins.assiettes, 56);
  assert.equal(moins.convives, 41);
  // Pas encore lu par la brigade : rien à relire.
  assert.deepEqual(ids(suites(lire('menu 3', compose), { ...compose, statut: 'a_lire' })), ['choix']);
});

test('ce qu’un changement entraîne : menu ajusté, devis, factures', () => {
  const ajuste = { ...compose, menuPersonnalise: { devisNumero: 'D-12' } };
  assert.deepEqual(suites(lire('menu 3', ajuste), ajuste)[0], { id: 'ajuste', devis: 'D-12' });
  const devis = [{ id: 'd', dateEvenement: '2027-06-12', heure: '18:00', nbPax: 60 }];
  const factures = [{ id: 'a', type: 'acompte' }, { id: 's', type: 'solde' }];
  const nombre = suites(lire('45 personnes', compose), compose, { devis, factures });
  assert.deepEqual(nombre.find((x) => x.id === 'facture').factures.map((f) => f.id), ['s']);
  const date = suites(lire('décaler au 19', compose), compose, { devis, factures });
  assert.deepEqual(date.find((x) => x.id === 'facture').factures.map((f) => f.id), ['a', 's']);
  // Le devis dit déjà le nouveau nombre : il est à jour.
  const refait = [{ ...devis[0], nbPax: 45 }];
  assert.equal(suites(lire('45 personnes', compose), compose, { devis: refait }).some((x) => x.id === 'devis'), false);
  // Un numéro de téléphone ne touche ni le devis ni la facture.
  assert.deepEqual(ids(suites(lire('nouveau numéro 078 111 22 33', compose), compose, { devis, factures })), ['relire']);
});

test('sur un séjour, les mêmes effets se disent une fois', () => {
  const d = lireDansLeBrouillon({ ...brouillonDe(sejour[0], 3), note: '20 personnes' }, lireChangement('20 personnes', { aujourdhui: AUJ, base: baseDeLecture(sejour[0], [{ numero: 1, prix: 72 }], 3) }), sejour[0], 3);
  const devis = [{ id: 'd', dateEvenement: '2027-02-09', heure: '08:30', nbPax: 18 }];
  assert.deepEqual(ids(effetsDuSejour(d, sejour, { menuDe: () => null, devis })), ['devis', 'relire']);
});

test('ce qui reste à revoir, une fois écrit', () => {
  const rien = aRevoir([], { menuNumero: 2, choix });
  assert.deepEqual(rien, { choix: null, devis: [], factures: [], relire: false, tables: [] });
  // Aucun plat encore choisi : c'est la prochaine étape.
  assert.deepEqual(aRevoir([], { menuNumero: 2, choix: {} }).choix, {});
  assert.equal(aRevoir([], { menuNumero: null, choix: {} }).choix, null);
  const tout = aRevoir([{ id: 'quantites', assiettes: 56, convives: 41 }, { id: 'relire' }], { menuNumero: 2, choix }, ['4', '7']);
  assert.equal(tout.choix.assiettes, 56);
  assert.equal(tout.relire, true);
  assert.deepEqual(tout.tables, ['4', '7']);
});

test('ce qui part à la base : le rang du jour, et le menu qui change', () => {
  assert.equal(contenuDuChangement(brouillonDe(sejour[1]), sejour[1]).commentaires, 'Jour 2 sur 3\nEn U');
  const meme = contenuDuChangement(lire('45 personnes', compose), compose);
  assert.equal('choix' in meme, false);
  const autre = contenuDuChangement(lire('menu 3', { ...compose, menuPersonnalise: { devisNumero: 'D-12' } }), { ...compose, menuPersonnalise: { devisNumero: 'D-12' } });
  assert.deepEqual(autre.choix, {});
  assert.equal(autre.oublierMenuAjuste, true);
});

const cle = (i) => `cle-${i}`;
const avecDates = (d, date, fin) => corriger(d, { dates: [{ date, fin, jourDit: null }] });

test('un séjour décalé : ses trois jours bougent, le premier en dernier', () => {
  const lot = ecritures(avecDates(brouillonDe(sejour[0], 3), '2027-02-16', '2027-02-18'), sejour, cle);
  assert.deepEqual(lot.map((x) => [x.genre, x.id, x.contenu.dateEvenement]), [
    ['modifier', 's2', '2027-02-17'], ['modifier', 's3', '2027-02-18'], ['modifier', 's1', '2027-02-16'],
  ]);
  assert.equal(lot[0].contenu.commentaires, 'Jour 2 sur 3\nEn U');
});

test('un séjour plus court annule ses derniers jours, un plus long en crée', () => {
  const court = ecritures(avecDates(brouillonDe(sejour[0], 3), '2027-02-09', '2027-02-10'), sejour, cle);
  assert.deepEqual(court.map((x) => [x.genre, x.id]), [['modifier', 's2'], ['annuler', 's3'], ['modifier', 's1']]);
  assert.equal(court[0].contenu.commentaires, 'Jour 2 sur 2\nEn U');
  const long = ecritures(avecDates(brouillonDe(sejour[0], 3), '2027-02-09', '2027-02-12'), sejour, cle);
  const cree = long.find((x) => x.genre === 'creer');
  assert.equal(cree.groupe.id, 'cle-3');
  assert.equal(cree.groupe.dateEvenement, '2027-02-12');
  assert.equal(cree.groupe.commentaires, 'Jour 4 sur 4\nEn U');
  // Un seul jour du séjour, modifié seul, garde son rang.
  const seul = ecritures(corriger(brouillonDe(sejour[1]), { heure: '09:00' }), [sejour[1]], cle);
  assert.equal(seul.length, 1);
  assert.equal(seul[0].contenu.commentaires, 'Jour 2 sur 3\nEn U');
});

test('refaire un groupe : la note passe avant ce que l’on sait du client', () => {
  const d = demandeDepuisGroupe(groupe, { id: 'n1' });
  assert.deepEqual(d.dates, []);
  assert.equal(d.nbMax, 60);
  assert.equal(d.menuNumero, 2);
  const lue = (note) => fusionner({ ...d, note }, lireDemande(note, { aujourdhui: AUJ }));
  assert.equal(lue('le 11 juin 2028').nbMax, 60);
  assert.equal(lue('70 personnes, le 11 juin 2028').nbMax, 70);
  // « Le soir » : l'heure d'avant ne vaut plus.
  assert.equal(lue('le 11 juin 2028, le soir').heure, '');
  // Une allergie connue reste quand une autre est dite.
  assert.deepEqual([...lue('une allergie aux noix').allergenesIds].sort(), ['fruits_coque', 'gluten']);
});

test('reporter sans date, puis dire la nouvelle date : le même groupe revient', () => {
  const d = demandeReportee([compose], { id: 'r1' });
  assert.deepEqual(d.reporteDe, ['g1']);
  assert.equal(d.note, 'Reporté.');
  const pose = (x) => ({ ...x, dates: [{ date: '2027-09-11', fin: null, jourDit: null }] });
  const [revenu] = reprendreReporte(pose(d), [compose], versGroupes(pose(d)));
  assert.equal(revenu.id, 'g1');
  assert.equal(revenu.contenu.annule, false);
  assert.equal(revenu.contenu.dateEvenement, '2027-09-11');
  assert.equal('choix' in revenu.contenu, false);
  // Un autre menu : les plats choisis ne valent plus.
  const autre = { ...pose(d), menuNumero: 3 };
  assert.deepEqual(reprendreReporte(autre, [compose], versGroupes(autre))[0].contenu.choix, {});
});

test('un séjour reporté revient avec tous ses jours, un jour de plus est neuf', () => {
  const d = { ...demandeReportee(sejour, { id: 'r2' }), dates: [{ date: '2027-04-06', fin: '2027-04-09', jourDit: null }] };
  const lot = reprendreReporte(d, sejour, versGroupes(d));
  assert.deepEqual(lot.map((x) => x.id || 'neuf'), ['s1', 's2', 's3', 'neuf']);
  assert.deepEqual(lot.slice(0, 3).map((x) => x.contenu.dateEvenement), ['2027-04-06', '2027-04-07', '2027-04-08']);
  assert.equal(lot[1].contenu.commentaires.startsWith('Jour 2 sur 4'), true);
});

test('une demande commencée pour un client déjà au calendrier devient un changement', () => {
  const demande = { ...nouvelleDemande({ id: 'd' }), note: '45 personnes', nbMax: 45, heure: '19:00', mains: ['heure'] };
  const d = reprendreSaisie(groupe, demande);
  assert.equal(d.note, '45 personnes');
  assert.equal(d.heure, '19:00');
  assert.equal(d.nbMax, 60);
  assert.equal(lire(d.note, groupe, d).nbMax, 45);
});

test('de tout le séjour à un seul jour, la saisie suit, pas la date', () => {
  const d = corriger({ ...brouillonDe(sejour[0], 3), note: '20 personnes' }, { heure: '09:00', dates: [{ date: '2027-02-16', fin: '2027-02-18', jourDit: null }] });
  const seul = changerDeJours(sejour[0], d, 1);
  assert.equal(seul.heure, '09:00');
  assert.equal(seul.note, '20 personnes');
  assert.deepEqual(seul.dates, [{ date: '2027-02-09', fin: null, jourDit: null }]);
});

test('déplacé au même service, il ne prend pas sa propre place', () => {
  const couverts = { '2027-06-12': { midi: 10, soir: 70 } };
  assert.deepEqual(sansSaPlace(couverts, { date: '2027-06-12', service: 'soir', nb: 60 }), { '2027-06-12': { midi: 10, soir: 10 } });
  assert.equal(sansSaPlace(couverts, { date: '2027-06-19', service: 'soir', nb: 60 }), couverts);
});

// ── Le déroulé, la fête et le menu d'un autre type ──────────────────────────
const moment = (heure, titre, id, plus = {}) => ({ id, heure, fin: '', titre, lieu: '', nb: null, plats: '', liens: {}, ...plus });
const bapteme = {
  ...groupe, id: 'b1', nom: 'Mme Rey', typeGroupe: 'anniversaire', occasion: 'Baptême', menuNumero: 3, menuType: 'groupe', heure: '19:30',
  choix: { plat: { items: [{ id: 'x', libelle: 'Bœuf', quantite: 60 }], vege: null } },
  deroule: [moment('17:00', 'Apéritif', 'a', { plats: 'Feuilletés' }), moment('19:30', 'Repas', 'r', { plats: 'Bœuf' })],
};

test('« apéro à 18h » dans un changement va à son moment, et s\'enregistre', () => {
  const d = lire('apéro à 18h, 70 personnes', bapteme);
  assert.deepEqual([d.heure, d.nbMax], ['19:30', 70]);
  assert.deepEqual(d.deroule.map((m) => [m.heure, m.titre, m.plats]), [['18:00', 'Apéritif', 'Feuilletés'], ['19:30', 'Repas', 'Bœuf']]);
  // Relire la même note ne change plus rien.
  assert.deepEqual(lire(d.note, bapteme, d).deroule, d.deroule);
});

test('changer le type d\'un séjour : chaque jour garde son menu et ses plats', () => {
  const jours3 = [jour(1, '2027-02-09'), jour(2, '2027-02-10'), jour(3, '2027-02-11')].map((g) => ({ ...g, menuNumero: 2, choix: { plat: { items: [{ id: 'x', libelle: 'Bœuf', quantite: 18 }], vege: null } } }));
  const d = corriger(brouillonDe(jours3[0], 3), { type: 'groupe', menuType: 'seminaire', dates: [{ date: '2027-02-09', fin: '2027-02-11', jourDit: null }] });
  const lot = ecritures(d, jours3, (i) => `n${i}`);
  assert.equal(lot.length, 3);
  lot.forEach(({ contenu }) => {
    assert.deepEqual([contenu.typeGroupe, contenu.menuNumero, contenu.menuType], ['groupe', 2, 'seminaire']);
    assert.equal('choix' in contenu, false);
  });
});

test('reporté sur un ancien appareil : la fête, le menu et le déroulé reviennent du groupe', () => {
  const d = demandeReportee([bapteme], { id: 'r3' });
  const vieille = { ...d, ancienne: true, occasion: '', deroule: [], menuNumero: null, menuType: null, dates: [{ date: '2027-09-11', fin: null, jourDit: null }] };
  const [revenu] = reprendreReporte(vieille, [bapteme], versGroupes(vieille));
  assert.deepEqual([revenu.contenu.occasion, revenu.contenu.menuNumero, revenu.contenu.menuType], ['Baptême', 3, 'groupe']);
  assert.deepEqual(revenu.contenu.deroule.map((m) => m.plats), ['Feuilletés', 'Bœuf']);
  assert.equal('choix' in revenu.contenu, false);
  // Vidé à la main, ou noté sur un appareil à jour : rien ne revient.
  const videe = { ...vieille, mains: [...vieille.mains, 'deroule', 'occasion', 'menuDit'] };
  assert.deepEqual(completerAncienne(videe, bapteme), videe);
  assert.deepEqual(completerAncienne({ ...vieille, ancienne: false }, bapteme).deroule, []);
});
