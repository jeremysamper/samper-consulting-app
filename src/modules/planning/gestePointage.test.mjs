// node --test : geste du pointage depuis un compte (lot D de l'audit du
// planning) : bascule de la carte et deux confirmations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { confirmationAvant, confirmationDepart, confirmationHorsPlanning, gesteDuJour, heureBascule, textesConfirmation } from './gestePointage.js';

const min = (t) => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
const h = (id, debut, fin, pointageDebut = null, pointageFin = null, extra = {}) => ({ id, debut, fin, pointageDebut, pointageFin, ...extra });

test('bascule : la plus tôt de fin + 30 et début suivant - 30, jamais avant la fin', () => {
  // Midi de 09:00 à 14:15, soir à 18:00 : 14:45.
  assert.equal(heureBascule(h('m', '09:00', '14:15'), h('s', '18:00', '23:00')), min('14:45'));
  // Soir proche : début du soir moins 30 minutes (15:00 pour un soir à 15:30).
  assert.equal(heureBascule(h('m', '09:00', '14:30'), h('s', '15:30', '22:00')), min('15:00'));
  // Soir collé au midi : jamais avant la fin prévue du midi.
  assert.equal(heureBascule(h('m', '09:00', '14:30'), h('s', '14:45', '22:00')), min('14:30'));
  assert.equal(heureBascule(h('m', '09:00', null), h('s', '18:00', '23:00')), null);
});

test('service coupé : départ du midi en grand, puis arrivée du soir après la marge', () => {
  const midi = h('m', '09:00', '14:30', '09:02');
  const soir = h('s', '17:30', '22:00');
  // Avant la bascule (15:00) : le départ du midi.
  let g = gesteDuJour([soir, midi], min('14:59'));
  assert.equal(g.principal.shift.id, 'm');
  assert.equal(g.principal.action, 'depart');
  assert.deepEqual(g.precedents, []);
  // Un départ pointé juste après la fin prévue ne tombe pas sur l'arrivée du soir.
  g = gesteDuJour([midi, soir], min('14:40'));
  assert.equal(g.principal.action, 'depart');
  // À la bascule : l'arrivée du soir, le midi garde son départ en second.
  g = gesteDuJour([midi, soir], min('15:00'));
  assert.equal(g.principal.shift.id, 's');
  assert.equal(g.principal.action, 'arrivee');
  assert.deepEqual(g.precedents.map((s) => s.id), ['m']);
  // Sans heure, pas de bascule.
  assert.equal(gesteDuJour([midi, soir]).principal.action, 'depart');
});

test('deux horaires ouverts : le départ du dernier en grand, le premier en second', () => {
  const g = gesteDuJour([h('m', '09:00', '14:30', '09:02'), h('s', '17:30', '22:00', '17:28')], min('18:00'));
  assert.equal(g.principal.shift.id, 's');
  assert.equal(g.principal.action, 'depart');
  assert.deepEqual(g.precedents.map((s) => s.id), ['m']);
});

test('arrivée du premier horaire sans arrivée, puis rien quand tout est pointé', () => {
  let g = gesteDuJour([h('s', '17:30', '22:00'), h('m', '09:00', '14:30', '09:00', '14:31')], min('17:20'));
  assert.equal(g.principal.shift.id, 's');
  assert.equal(g.principal.action, 'arrivee');
  g = gesteDuJour([h('m', '09:00', '14:30', '09:00', '14:31')], min('17:20'));
  assert.equal(g.principal, null);
  assert.equal(gesteDuJour([], min('10:00')).principal, null);
});

test('confirmation du départ : moins de 10 minutes après l\'arrivée du même horaire', () => {
  const s = h('s', '17:30', '22:00', '17:20');
  assert.deepEqual(confirmationDepart(s, min('17:20')), { type: 'depart', heure: '17:20' });
  assert.deepEqual(confirmationDepart(s, min('17:29')), { type: 'depart', heure: '17:20' });
  assert.equal(confirmationDepart(s, min('17:30')), null);
  // Horloge de l'appareil un peu en retard sur l'heure posée par le serveur.
  assert.deepEqual(confirmationDepart(s, min('17:19')), { type: 'depart', heure: '17:20' });
  // Après minuit : 23:55 puis 00:03, huit minutes.
  assert.deepEqual(confirmationDepart(h('n', '22:00', '02:00', '23:55'), min('00:03')), { type: 'depart', heure: '23:55' });
  assert.equal(confirmationDepart(h('n', '22:00', '02:00', '23:00'), min('00:30')), null);
  assert.equal(confirmationDepart(h('x', '09:00', '14:00'), min('09:00')), null);
});

test('confirmation hors planning : moins de 10 minutes après le dernier départ pointé du jour', () => {
  const jour = [h('m', '09:00', '14:30', '09:00', '14:31'), h('s', '17:30', '22:00', '17:20', '17:21')];
  assert.deepEqual(confirmationHorsPlanning(jour, min('17:22')), { type: 'horsPlanning', heure: '17:21' });
  assert.equal(confirmationHorsPlanning(jour, min('17:31')), null);
  // Un départ clos d'office n'a pas été pointé par la personne.
  assert.equal(confirmationHorsPlanning([h('m', '09:00', '14:30', '09:00', '14:30', { pointageFinAuto: true })], min('14:35')), null);
  assert.equal(confirmationHorsPlanning([], min('14:35')), null);
});

test('confirmationAvant : rien pour une arrivée prévue', () => {
  const jour = [h('s', '17:30', '22:00', '17:20', '17:21')];
  assert.equal(confirmationAvant({ action: 'arrivee', shift: h('t', '18:00', '22:00') }, jour, min('17:22')), null);
  assert.deepEqual(confirmationAvant({ action: 'horsPlanning' }, jour, min('17:22')), { type: 'horsPlanning', heure: '17:21' });
  assert.deepEqual(confirmationAvant({ action: 'depart', shift: h('t', '18:00', '22:00', '17:58') }, jour, min('18:00')), { type: 'depart', heure: '17:58' });
});

test('textesConfirmation : chaque pointage, pour soi ou pour quelqu\'un d\'autre', () => {
  const arrivee = textesConfirmation({ type: 'arrivee' });
  assert.equal(arrivee.oui, 'Pointer mon arrivée');
  assert.equal(arrivee.titre, 'Voulez-vous pointer votre arrivée ?');
  assert.equal(arrivee.rappel, null);
  assert.equal(textesConfirmation({ type: 'depart' }).oui, 'Pointer mon départ');
  assert.equal(textesConfirmation({ type: 'horsPlanning' }).oui, 'Pointer mon arrivée');
  assert.match(textesConfirmation({ type: 'horsPlanning' }).phrase, /hors planning/);
  assert.equal(textesConfirmation({ type: 'arrivee', pourMoi: false }).oui, 'Pointer son arrivée');
  assert.equal(textesConfirmation({ type: 'depart', pourMoi: false }).titre, 'Voulez-vous pointer le départ de cette personne ?');
  // Les rappels du lot D restent dans la même fenêtre.
  assert.equal(textesConfirmation({ type: 'depart', rappel: { type: 'depart', heure: '17:58' } }).rappel, 'Vous avez pointé votre arrivée à');
  assert.equal(textesConfirmation({ type: 'horsPlanning', rappel: { type: 'horsPlanning', heure: '17:21' } }).rappel, 'Vous avez pointé votre départ à');
  assert.equal(textesConfirmation({ type: 'inconnu' }), null);
  // Aucune heure de l'appareil n'est présentée comme l'heure enregistrée.
  for (const t of ['arrivee', 'depart', 'horsPlanning']) {
    assert.doesNotMatch(Object.values(textesConfirmation({ type: t })).filter(Boolean).join(' '), /\d{1,2}:\d{2}/);
  }
});
