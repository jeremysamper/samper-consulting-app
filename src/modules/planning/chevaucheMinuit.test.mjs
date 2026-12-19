// node --test : le cas de minuit sur les chemins qui héritent de chevauche
// (planningModeles.js) sans le rejouer dans leurs propres tests : le contrôle
// de la fenêtre « Un horaire », la duplication et la saisie groupée. Le glisser
// a le sien (planningGlisser.test.mjs), la pose d'un modèle aussi
// (planningModeles.test.mjs). Sur chaque chemin : un service qui finit après
// minuit chevauche ceux de sa soirée, et le service coupé reste permis.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { controleHoraire } from './controleHoraire.js';
import { indexerHoraires } from './indexHoraires.js';
import { planCopieVers, planVersSuivante } from './planningDuplication.js';
import { chevauche } from './planningModeles.js';

const JOUR = '2026-12-10';
const h = (id, userId, date, debut, fin, plus = {}) => ({
  id, etablissementId: 'e1', userId, date, debut, fin, pause: 0, poste: '', typeShift: 'soir',
  statut: 'confirmé', note: '', pointageDebut: null, pointageFin: null, ...plus,
});
const nuit = h('nuit', 'u1', JOUR, '22:00', '02:00');
const midi = h('midi', 'u1', JOUR, '11:00', '14:30');
const aucuneAbsence = () => false;

// ── Fenêtre « Un horaire » (controleHoraire) ────────────────────────────────

test('fenêtre « Un horaire » : un horaire de la soirée d\'un service qui finit après minuit est refusé', () => {
  const tard = controleHoraire({ horaire: { userId: 'u1', date: JOUR, debut: '23:00', fin: '01:00' }, existants: [nuit], absences: [] });
  assert.equal(tard.conflit, nuit);
  const soir = controleHoraire({ horaire: { userId: 'u1', date: JOUR, debut: '20:00', fin: '23:00' }, existants: [nuit], absences: [] });
  assert.equal(soir.conflit, nuit);
});

test('fenêtre « Un horaire » : un horaire saisi qui finit après minuit est refusé sur le soir déjà posé', () => {
  const soir = h('soir', 'u1', JOUR, '18:00', '23:00');
  const r = controleHoraire({ horaire: { userId: 'u1', date: JOUR, debut: '22:00', fin: '02:00' }, existants: [midi, soir], absences: [] });
  assert.equal(r.conflit, soir);
});

test('fenêtre « Un horaire » : le service coupé reste permis', () => {
  const r = controleHoraire({ horaire: { userId: 'u1', date: JOUR, debut: '18:00', fin: '23:00' }, existants: [midi], absences: [] });
  assert.equal(r.conflit, null);
});

// ── Duplication (planningDuplication.js) ────────────────────────────────────
// Semaine du lundi 26.10.2026, recopiée sur celle du 02.11.
const S1 = '2026-10-26';

test('copie d\'une semaine sur la suivante : un service après minuit en place bloque la copie de sa soirée', () => {
  const src = h('src', 'u1', '2026-10-27', '23:00', '01:00');
  const enPlace = h('enplace', 'u1', '2026-11-03', '22:00', '02:00');
  const plan = planVersSuivante({ semaine: S1, existants: [src, enPlace], estAbsent: aucuneAbsence, etablissementId: 'e1' });
  assert.equal(plan.aCreer.length, 0);
  assert.equal(plan.dejaPresents, 1);
  assert.deepEqual(plan.aSupprimer, []);
});

test('copie d\'une semaine sur la suivante : le service coupé reste permis', () => {
  const src = h('src', 'u1', '2026-10-27', '18:00', '23:00');
  const enPlace = h('enplace', 'u1', '2026-11-03', '11:00', '14:30');
  const plan = planVersSuivante({ semaine: S1, existants: [src, enPlace], estAbsent: aucuneAbsence, etablissementId: 'e1' });
  assert.equal(plan.aCreer.length, 1);
  assert.equal(plan.dejaPresents, 0);
});

test('« Dupliquer vers… » : la copie remplace le service après minuit de la même soirée, jamais s\'il est pointé', () => {
  const tard = h('tard', 'u2', JOUR, '23:00', '01:00');
  const plan = planCopieVers({ sources: [tard], userIds: ['u1'], dates: [JOUR], existants: [nuit, midi, tard], estAbsent: aucuneAbsence, etablissementId: 'e1' });
  assert.deepEqual(plan.aSupprimer, ['nuit']);
  assert.equal(plan.aCreer.length, 1);

  const nuitPointee = { ...nuit, pointageDebut: '22:03' };
  const garde = planCopieVers({ sources: [tard], userIds: ['u1'], dates: [JOUR], existants: [nuitPointee, tard], estAbsent: aucuneAbsence, etablissementId: 'e1' });
  assert.deepEqual(garde.aSupprimer, []);
  assert.equal(garde.aCreer.length, 0);
  assert.equal(garde.pointesGardes, 1);
});

// ── Saisie groupée (SaisieGroupee.jsx) ──────────────────────────────────────
// La fenêtre lit ses conflits deux fois, de la même façon : à la création (ce
// qu'elle saute ou remplace) et dans le compte affiché avant d'enregistrer. Le
// composant est du JSX, il n'est pas chargé ici : la lecture est rejouée telle
// qu'il l'écrit, et le dernier test relit sa source pour que les deux restent
// la même. Sa copie de la règle en minutes du jour laissait passer un soir
// posé sur un service qui finit après minuit.
const LECTURE = 'indexEtab.duJour(uid, date).filter(s => chevauche(s.debut, s.fin, seg.debut, seg.fin))';
const conflits = (indexEtab, uid, date, seg) => indexEtab.duJour(uid, date).filter(s => chevauche(s.debut, s.fin, seg.debut, seg.fin));

test('saisie groupée : un créneau de la soirée d\'un service qui finit après minuit est un conflit', () => {
  const index = indexerHoraires([nuit]);
  assert.deepEqual(conflits(index, 'u1', JOUR, { debut: '23:00', fin: '01:00' }), [nuit]);
  assert.deepEqual(conflits(index, 'u1', JOUR, { debut: '20:00', fin: '23:00' }), [nuit]);
});

test('saisie groupée : un créneau saisi qui finit après minuit recouvre le soir déjà posé, pas le midi', () => {
  const soir = h('soir', 'u1', JOUR, '18:00', '23:00');
  assert.deepEqual(conflits(indexerHoraires([midi, soir]), 'u1', JOUR, { debut: '22:00', fin: '02:00' }), [soir]);
});

test('saisie groupée : le service coupé reste permis, une autre personne n\'est pas comparée', () => {
  assert.deepEqual(conflits(indexerHoraires([midi]), 'u1', JOUR, { debut: '18:00', fin: '23:00' }), []);
  assert.deepEqual(conflits(indexerHoraires([midi, nuit]), 'u2', JOUR, { debut: '23:00', fin: '01:00' }), []);
});

test('saisie groupée : la fenêtre lit ses conflits ainsi, à la création et dans le compte affiché', () => {
  const source = readFileSync(new URL('./SaisieGroupee.jsx', import.meta.url), 'utf8');
  assert.ok(String(conflits).includes(LECTURE), 'la lecture rejouée par ces tests n\'est plus celle qu\'ils cherchent dans la fenêtre');
  assert.equal(source.split(LECTURE).length - 1, 2, 'SaisieGroupee.jsx ne lit plus ses conflits par chevauche aux deux endroits');
  assert.equal(source.split('.duJour(').length - 1, 2, 'SaisieGroupee.jsx lit les horaires du jour à un endroit de plus : il doit passer par chevauche, et ce compte suivre');
});
