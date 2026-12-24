// node --test : logique pure du tableau de bord (tableauLogique.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aFaire, chiffresGestion, equipeParService, etatDuService, jourIso, mesHoraires, minutesEcoulees, nomDuJour, pertesParSemaine, relevesDuJour,
  relevesParCreneau, reperesDuJour, serviceDuShift,
} from './tableauLogique.js';

const JOUR = '2026-10-30'; // un vendredi
const DEMAIN = '2026-10-31';
const h = (hhmm) => { const [a, b] = hhmm.split(':').map(Number); return a * 60 + b; };
const sh = (id, userId, debut, fin, typeShift = 'simple', extra = {}) => ({
  id, userId, date: JOUR, debut, fin, pause: 30, poste: '', typeShift, pointageDebut: null, pointageFin: null, note: '', ...extra,
});

// Midi 12:00 à 13:30, soir 19:00 à 21:00, tous les jours de la semaine.
const PARAMETRES = {
  horaires: Object.fromEntries(['1', '2', '3', '4', '5', '6', '7'].map((j) => [j, { midi: { de: '12:00', a: '13:30' }, soir: { de: '19:00', a: '21:00' } }])),
  jours_fermes: [],
  services_fermes: {},
};
const COUVERTS = { midi: 42, soir: 68, brunch: 0, total: 110 };
const COUVERTS_DEMAIN = { midi: 35, soir: 54, brunch: 0, total: 89 };
const etat = (heure, extra = {}) => etatDuService({
  couverts: COUVERTS, couvertsDemain: COUVERTS_DEMAIN, parametres: PARAMETRES, aujourdhui: JOUR, maintenant: h(heure), ...extra,
});

test('mesHoraires : sept jours, ses services seuls et dans l\'ordre, son absence', () => {
  const shifts = [sh('b', 'u1', '17:30', '22:00'), sh('a', 'u1', '09:00', '14:30'), sh('c', 'u2', '09:00', '14:30'), sh('d', 'u1', '10:00', '15:00', 'simple', { date: '2026-11-07' })];
  const absences = [{ id: 'x', userId: 'u1', motif: 'conge', dateDebut: DEMAIN, dateFin: DEMAIN }];
  const jours = mesHoraires({ shifts, absences, userId: 'u1', aujourdhui: JOUR });
  assert.equal(jours.length, 7);
  assert.deepEqual(jours.map((j) => j.date)[0], JOUR);
  assert.deepEqual(jours[0].shifts.map((x) => x.id), ['a', 'b'], 'dans l\'ordre de la journée, sans ceux des autres');
  assert.equal(jours[1].absence.motif, 'conge');
  assert.ok(jours.slice(1).every((j) => !j.shifts.length), 'rien au delà des sept jours');
  assert.equal(nomDuJour(JOUR), 'Vendredi');
  // Lecture vide : sept jours sans rien, jamais une erreur.
  assert.equal(mesHoraires({ shifts: null, absences: null, userId: 'u1', aujourdhui: JOUR }).length, 7);
});

test('minutesEcoulees : horloge en retard, service passé minuit', () => {
  assert.equal(minutesEcoulees(h('10:52'), h('11:30')), 38);
  // Pointage confirmé à 10:52, appareil à 10:50 : 0, jamais 23 h 58.
  assert.equal(minutesEcoulees(h('10:52'), h('10:50')), 0);
  assert.equal(minutesEcoulees(h('10:52'), h('09:52')), 0);
  // Arrivée à 22:00, il est 01:30 : 3 h 30.
  assert.equal(minutesEcoulees(h('22:00'), h('01:30')), 210);
});

test('serviceDuShift : le type posé, sinon le début avant 16 h', () => {
  assert.equal(serviceDuShift(sh('a', 'u', '18:00', '22:00', 'midi')), 'midi');
  assert.equal(serviceDuShift(sh('a', 'u', '09:00', '14:00', 'soir')), 'soir');
  assert.equal(serviceDuShift(sh('a', 'u', '08:00', '15:00')), 'midi');
  assert.equal(serviceDuShift(sh('a', 'u', '17:00', '23:00')), 'soir');
});

test('equipeParService : un service coupé dans les deux groupes, groupe vide retiré', () => {
  const shifts = [
    sh('k1', 'karim', '09:00', '14:30', 'midi'),
    sh('k2', 'karim', '18:00', '22:30', 'soir'),
    sh('l1', 'lea', '08:00', '15:00', 'midi'),
    { ...sh('x', 'autre', '10:00', '15:00', 'midi'), date: DEMAIN },
  ];
  const groupes = equipeParService(shifts, JOUR);
  assert.deepEqual(groupes.map((g) => g.id), ['midi', 'soir']);
  assert.deepEqual(groupes[0].personnes.map((p) => p.userId), ['lea', 'karim']);
  assert.deepEqual(groupes[0].personnes[1].shifts.map((s) => s.id), ['k1']);
  assert.deepEqual(groupes[1].personnes.map((p) => p.userId), ['karim']);
  assert.deepEqual(groupes[1].personnes[0].shifts.map((s) => s.id), ['k2']);

  const midiSeul = equipeParService([sh('l1', 'lea', '08:00', '15:00', 'midi')], JOUR);
  assert.deepEqual(midiSeul.map((g) => g.id), ['midi']);
  assert.deepEqual(equipeParService([], JOUR), []);
});

test('etatDuService : compte à rebours, service en cours, journée terminée', () => {
  assert.deepEqual(etat('10:50'), { etat: 'a_venir', service: 'midi', dans: 70, heure: '12:00', couverts: 42, demain: null });
  assert.deepEqual(etat('08:00'), { etat: 'a_venir', service: 'midi', dans: 240, heure: '12:00', couverts: 42, demain: null });
  assert.deepEqual(etat('12:30'), { etat: 'en_cours', service: 'midi', dans: null, heure: '12:00', couverts: 42, demain: null });
  // Fin estimée du midi : 13:30 + 90 min = 15:00 ; à 15:30 vient le soir.
  assert.deepEqual(etat('14:59').etat, 'en_cours');
  assert.deepEqual(etat('15:30'), { etat: 'a_venir', service: 'soir', dans: 210, heure: '19:00', couverts: 68, demain: null });
  const fin = etat('23:00');
  assert.equal(fin.etat, 'termine');
  assert.equal(fin.service, null);
  assert.deepEqual(fin.demain, COUVERTS_DEMAIN);
});

test('etatDuService : jour fermé, service fermé ce jour', () => {
  const vide = { midi: 0, soir: 0, brunch: 0, total: 0 };
  const soirSeul = { midi: 0, soir: 68, brunch: 0, total: 68 };
  assert.equal(etat('10:50', { couverts: vide, parametres: { ...PARAMETRES, jours_fermes: [JOUR] } }).etat, 'ferme');
  const sansMidi = etat('10:50', { couverts: soirSeul, parametres: { ...PARAMETRES, services_fermes: { [JOUR]: ['midi'] } } });
  assert.deepEqual(sansMidi, { etat: 'a_venir', service: 'soir', dans: 490, heure: '19:00', couverts: 68, demain: null });
  // Fermé un autre jour : rien ne change aujourd'hui.
  assert.equal(etat('10:50', { parametres: { ...PARAMETRES, services_fermes: { [DEMAIN]: ['midi'] } } }).service, 'midi');
});

test("etatDuService : une ouverture exceptionnelle l'emporte, à ses heures", () => {
  const vide = { midi: 0, soir: 0, brunch: 0, total: 0 };
  const ouvertures = { [JOUR]: { soir: { de: '18:00', a: '23:00', couverts: 80 } } };
  const ferme = etat('10:50', { couverts: vide, parametres: { ...PARAMETRES, jours_fermes: [JOUR], ouvertures_exceptionnelles: ouvertures } });
  assert.deepEqual([ferme.etat, ferme.service, ferme.heure], ['a_venir', 'soir', '18:00']);
  const soirFerme = etat('17:00', { couverts: vide, parametres: { ...PARAMETRES, services_fermes: { [JOUR]: ['soir'] }, ouvertures_exceptionnelles: ouvertures } });
  assert.deepEqual([soirFerme.service, soirFerme.heure], ['soir', '18:00']);
});

test('etatDuService : fermé en ligne mais avec des couverts (privatisation, groupe)', () => {
  // Jour fermé à la réservation en ligne, 110 couverts : jamais « fermé »,
  // et sans compte à rebours.
  const jourFerme = etat('10:50', { parametres: { ...PARAMETRES, jours_fermes: [JOUR] } });
  assert.deepEqual(jourFerme, { etat: 'sans_heure', service: 'midi', dans: null, heure: null, couverts: 42, demain: null });
  assert.equal(etat('15:30', { parametres: { ...PARAMETRES, jours_fermes: [JOUR] } }).service, 'soir');
  // Midi fermé en ligne avec 42 couverts midi : le midi reste le prochain service.
  const midiComplet = etat('10:50', { parametres: { ...PARAMETRES, services_fermes: { [JOUR]: ['midi'] } } });
  assert.deepEqual(midiComplet, { etat: 'a_venir', service: 'midi', dans: 70, heure: '12:00', couverts: 42, demain: null });
});

test('etatDuService : sans paramètres, jamais d\'heure inventée', () => {
  const avant = etat('10:50', { parametres: null });
  assert.deepEqual(avant, { etat: 'sans_heure', service: 'midi', dans: null, heure: null, couverts: 42, demain: null });
  const apres = etat('15:30', { parametres: null });
  assert.deepEqual(apres, { etat: 'sans_heure', service: 'soir', dans: null, heure: null, couverts: 68, demain: null });
  assert.equal(etat('22:30', { parametres: null }).etat, 'termine');
  // Paramètres sans horaire pour ce jour : même règle.
  assert.equal(etat('10:50', { parametres: { ...PARAMETRES, horaires: {} } }).etat, 'sans_heure');
  // Brunch seul avant 15 h.
  const brunch = etat('10:00', { parametres: null, couverts: { midi: 0, soir: 0, brunch: 24, total: 24 } });
  assert.equal(brunch.service, 'brunch');
  assert.equal(brunch.couverts, 24);
});

test('etatDuService : aucun couvert', () => {
  const vide = { midi: 0, soir: 0, brunch: 0, total: 0 };
  assert.equal(etat('10:50', { parametres: null, couverts: vide }).etat, 'aucun');
  // Avec des horaires, le compte à rebours reste, à zéro couvert.
  assert.deepEqual(etat('10:50', { couverts: vide }), { etat: 'a_venir', service: 'midi', dans: 70, heure: '12:00', couverts: 0, demain: null });
});

test('etatDuService : un dimanche se lit sur la clé 7', () => {
  const dimanche = '2026-11-01';
  assert.equal(jourIso(dimanche), '7');
  assert.equal(jourIso('2026-11-02'), '1');
  const parametres = { horaires: { 7: { brunch: { de: '10:00', a: '13:00' } } }, jours_fermes: [], services_fermes: {} };
  const r = etatDuService({ couverts: { midi: 0, soir: 0, brunch: 24, total: 24 }, parametres, aujourdhui: dimanche, maintenant: h('09:00') });
  assert.deepEqual(r, { etat: 'a_venir', service: 'brunch', dans: 60, heure: '10:00', couverts: 24, demain: null });
  // Le samedi (clé 6) n'a pas d'horaire : sans heure.
  const samedi = etatDuService({ couverts: { midi: 10, soir: 0, brunch: 0, total: 10 }, parametres, aujourdhui: DEMAIN, maintenant: h('09:00') });
  assert.equal(samedi.etat, 'sans_heure');
});

test('reperesDuJour : chiffres, détail en parties', () => {
  const r = reperesDuJour({
    couverts: COUVERTS,
    groupes: [{ id: 'g', nbPax: 14, heure: '19:30' }],
    equipe: [{ userId: 'a' }, { userId: 'b' }],
    absents: [{ userId: 'c' }],
    absencesLues: true,
    avecCouverts: true, avecGroupes: true, avecPlanning: true,
  });
  assert.deepEqual(r.map((x) => [x.id, x.page, x.valeur, x.vide, x.echec]), [
    ['couverts', 'previsions', 110, false, false],
    ['groupes', 'groupes', 1, false, false],
    ['equipe', 'planning', 2, false, false],
  ]);
  assert.deepEqual(r[0].detail, [{ n: 42 }, { t: 'à midi' }, { t: ',' }, { n: 68 }, { t: 'le soir' }]);
  assert.deepEqual(r[1].detail, [{ n: 14 }, { t: 'couverts à' }, { n: '19 h 30' }]);
  assert.equal(r[1].libelle, 'groupe aujourd\'hui');
  assert.deepEqual(r[2].detail, [{ n: 1 }, { t: 'absence' }]);
});

test('reperesDuJour : vide, non lu, absences en échec', () => {
  const vide = reperesDuJour({
    couverts: { midi: 0, soir: 0, brunch: 0, total: 0 }, groupes: [], equipe: [], absents: [], absencesLues: true,
    avecCouverts: true, avecGroupes: true, avecPlanning: true,
  });
  assert.deepEqual(vide.map((x) => [x.vide, x.echec, x.texte]), [
    [true, false, 'Vous n’avez pas de réservation aujourd’hui.'],
    [true, false, 'Vous n’avez aucun groupe aujourd’hui.'],
    [true, false, 'Personne au planning aujourd’hui'],
  ]);
  assert.deepEqual(vide[2].detail, [{ t: 'Vous n’avez aucune absence.' }]);

  const nonLu = (s) => s === 'shifts' || s === 'couverts';
  const echec = reperesDuJour({
    couverts: { midi: 0, soir: 0, brunch: 0, total: 0 }, groupes: [], equipe: [], absents: [], absencesLues: false,
    avecCouverts: true, avecGroupes: true, avecPlanning: true, nonLu,
  });
  assert.deepEqual(echec.map((x) => [x.id, x.vide, x.echec, x.texte]), [
    ['couverts', false, true, 'Les réservations ne sont pas disponibles pour l’instant.'],
    ['groupes', true, false, 'Vous n’avez aucun groupe aujourd’hui.'],
    ['equipe', false, true, 'Vous ne pouvez pas consulter le planning pour le moment.'],
  ]);
  // Absences en échec : rien n'est dit des absences.
  assert.equal(echec[2].detail, null);

  // Modules désactivés : aucun repère.
  assert.deepEqual(reperesDuJour({ avecCouverts: false, avecGroupes: false, avecPlanning: false }), []);
});

test('aFaire et chiffresGestion : inchangés', () => {
  const items = aFaire({
    aujourdhui: JOUR,
    maintenant: h('10:50'),
    haccp: {
      zones: [{ id: 'z1', actif: true }, { id: 'z2', actif: true }],
      creneaux: [{ id: 'c1', heure: '08:00', label: 'Ouverture', actif: true }],
      releves: [{ date: JOUR, zoneId: 'z1', heure: '08:05' }],
    },
    groupes: [{ id: 'g1', nom: 'Séminaire', statut: 'a_lire', dateEvenement: DEMAIN, typeGroupe: 'seminaire', nbPax: 22, heure: '12:00' }],
    shifts: [sh('k1', 'karim', '09:00', '14:30', 'midi')],
    absences: [],
    nbMessages: 1,
    pertes: [{ valide: false }],
    avecHaccp: true, avecGroupes: true, avecPlanning: true, direction: true,
    nomDe: () => 'Karim',
  });
  assert.deepEqual(items.map((i) => [i.id, i.ton, i.page]), [
    ['haccp-c1', 'danger', 'haccp'],
    ['groupe-g1', 'danger', 'groupes'],
    ['retard-k1', 'warning', 'pointage'],
    ['messages', 'info', 'messages'],
    ['pertes', 'info', 'pertes'],
  ]);
  assert.equal(items[0].titre, 'Relevé de 08:00 pas terminé');
  assert.equal(items[0].detail, '1 zone sur 2, Ouverture');
  assert.equal(items[2].titre, 'Karim n’a pas pointé');

  const c = chiffresGestion({
    pertes: [{ date: '2026-10-02', quantite: 2, valeurUnit: 7.5, valide: false }, { date: '2026-09-28', quantite: 1, valeurUnit: 10, valide: true }],
    shifts: [sh('k1', 'karim', '09:00', '14:30'), sh('k2', 'karim', '18:00', '22:30')],
    couverts: [{ couverts_midi: 42, couverts_soir: 68 }, { couverts_midi: 35, couverts_soir: 54, couverts_brunch: 0 }],
    aujourdhui: JOUR,
  });
  assert.deepEqual(c, { valeurPertes: 15, aValider: 1, heures: 9, couvertsSemaine: 199 });
});

test('relevés du jour : un relevé compte pour la tournée la plus proche, zones et tournées inactives écartées', () => {
  const haccp = {
    zones: [{ id: 'z1', actif: true }, { id: 'z2', actif: true }, { id: 'z3', actif: false }],
    creneaux: [{ id: 'soir', heure: '17:00', actif: true }, { id: 'matin', heure: '07:00', actif: true }, { id: 'nuit', heure: '23:00', actif: false }],
    releves: [
      { date: JOUR, zoneId: 'z1', heure: '07:20' },
      { date: JOUR, zoneId: 'z2', heure: '08:40' },
      { date: JOUR, zoneId: 'z1', heure: '07:50' },
      { date: JOUR, zoneId: 'z3', heure: '07:10' },
      { date: DEMAIN, zoneId: 'z2', heure: '17:00' },
    ],
  };
  const r = relevesParCreneau(haccp, JOUR);
  assert.deepEqual(r.creneaux.map((c) => c.id), ['matin', 'soir']);
  assert.deepEqual([...r.parCreneau.get('matin')].sort(), ['z1', 'z2']);
  assert.equal(r.parCreneau.get('soir').size, 0);
  assert.deepEqual(relevesDuJour(haccp, JOUR, h('12:00')), { faits: 2, attendus: 4, prochain: '17:00' });
  assert.deepEqual(relevesDuJour(haccp, JOUR, h('18:00')), { faits: 2, attendus: 4, prochain: null });
  assert.deepEqual(relevesDuJour({ zones: [], creneaux: [], releves: [] }, JOUR, h('12:00')), { faits: 0, attendus: 0, prochain: null });
  // À faire garde sa règle : la tournée du matin est complète, celle du soir pas encore passée.
  assert.equal(aFaire({ aujourdhui: JOUR, maintenant: h('12:00'), haccp, avecHaccp: true, direction: false, nomDe: (x) => x }).length, 0);
  assert.equal(aFaire({ aujourdhui: JOUR, maintenant: h('17:45'), haccp, avecHaccp: true, direction: false, nomDe: (x) => x })[0].detail, '0 zone sur 2');
});

test("pertes par semaine : tranches de sept jours du mois, jusqu'à la tranche du jour", () => {
  const pertes = [
    { date: '2026-10-02', valide: true }, { date: '2026-10-07', valide: false }, { date: '2026-10-08', valide: true },
    { date: '2026-10-29', valide: true }, { date: '2026-10-31', valide: true }, { date: '2026-09-30', valide: false },
    { date: '2026-10-30T10:00:00Z', valide: true },
  ];
  assert.deepEqual(pertesParSemaine(pertes, JOUR), { nombres: [2, 1, 0, 0, 2], total: 5, aValider: 2 });
  assert.deepEqual(pertesParSemaine(pertes, '2026-10-03'), { nombres: [1], total: 1, aValider: 2 });
  assert.deepEqual(pertesParSemaine([], '2026-10-15'), { nombres: [0, 0, 0], total: 0, aValider: 0 });
});

test('carte de l\'équipe : le service en cours, sinon le prochain, sinon le dernier', async () => {
  const { serviceEnVue, phraseGroupe } = await import('./tableauLogique.js');
  const jour = '2026-11-22';
  const midiFini = { date: jour, debut: '11:00', fin: '14:30', pointageDebut: '10:58', pointageFin: '14:34' };
  const soir = { date: jour, debut: '18:00', fin: '23:00' };
  assert.equal(serviceEnVue([midiFini, soir], jour, 17 * 60), 'soir');
  assert.equal(serviceEnVue([{ ...midiFini, pointageFin: null }, soir], jour, 12 * 60), 'midi');
  // Un midi oublié au pointage ne retient pas la carte une fois l'horaire fini.
  assert.equal(serviceEnVue([{ ...midiFini, pointageDebut: null, pointageFin: null }, soir], jour, 17 * 60), 'soir');
  assert.equal(serviceEnVue([midiFini], jour, 20 * 60), 'midi');
  assert.equal(serviceEnVue([], jour, 600), null);
  // Groupes : le menu et les couverts, le client étant nommé à côté.
  assert.equal(phraseGroupe({ typeGroupe: 'groupe', menuNumero: 1, nbPax: 18, heure: '19:00' }), 'menu 1, 18 couverts à 19 h');
  assert.equal(phraseGroupe({ typeGroupe: 'mariage', menuNumero: 2, nbPax: 1 }), 'Mariage, menu 2, 1 couvert');
});

test('aFaire : le client à rappeler, le rendez-vous, la date gardée, la demande commencée', () => {
  const demandes = [
    { id: 'd1', statut: 'a_rappeler', date: JOUR, heure: '14:30', nom: 'Mme Theytaz', typeGroupe: 'anniversaire', nb: 30 },
    { id: 'd2', statut: 'a_rappeler', rdv: true, date: JOUR, heure: '10:00', nom: 'Mme Favre', typeGroupe: 'mariage', nb: 80 },
    { id: 'd3', statut: 'option', date: '2026-10-29', nom: 'Fiduciaire du Rhône', typeGroupe: 'seminaire', nb: 18 },
    { id: 'd4', statut: 'en_cours', nom: '', typeGroupe: 'anniversaire', nb: null },
    { id: 'd5', statut: 'option', date: DEMAIN, nom: 'Pas encore', typeGroupe: 'groupe', nb: 12 },
  ];
  const items = aFaire({ aujourdhui: JOUR, maintenant: h('09:00'), demandes, avecGroupes: true, direction: false, nomDe: (x) => x });
  const par = Object.fromEntries(items.map((i) => [i.id, i]));
  // Demain n'attend pas aujourd'hui.
  assert.deepEqual(Object.keys(par).sort(), ['demande-d1', 'demande-d2', 'demande-d3', 'demande-d4']);
  assert.equal(par['demande-d1'].titre, 'Client à rappeler :');
  assert.equal(par['demande-d1'].nom, 'Mme Theytaz');
  assert.equal(par['demande-d1'].detail, 'Anniversaire, 30 personnes, à 14 h 30');
  assert.equal(par['demande-d2'].titre, 'Rendez-vous :');
  assert.deepEqual([par['demande-d3'].titre, par['demande-d3'].ton], ['Date gardée à confirmer :', 'danger']);
  assert.match(par['demande-d3'].detail, /délai passé$/);
  // Sans nom, la demande se nomme par son type.
  assert.deepEqual([par['demande-d4'].titre, par['demande-d4'].nom, par['demande-d4'].ton], ['Demande à terminer :', 'Anniversaire', 'info']);
  // Sans accès aux groupes, rien.
  assert.deepEqual(aFaire({ aujourdhui: JOUR, maintenant: h('09:00'), demandes, avecGroupes: false, direction: false, nomDe: (x) => x }), []);
});
