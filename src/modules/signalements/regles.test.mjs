// node --test : règles de « Bugs et idées ».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GENRES, STATUTS, contexteAppareil, dernierRetour, ecranDepart, etatDe, libelleGenre, optionsEcran, peutBloquer,
  retoursNonVus, sectionsConsultant, tailleEcran, triEquipe,
} from './regles.js';

const s = (id, champs = {}) => ({ id, statut: 'nouveau', bloquant: false, creeLe: '2026-12-20T10:00:00Z', traiteLe: null, ...champs });
const ids = (liste) => liste.map((x) => x.id);

test('les identifiants sont ceux de la base', () => {
  assert.deepEqual(ids(GENRES), ['bug', 'gene', 'idee', 'autre']);
  assert.deepEqual(ids(STATUTS), ['nouveau', 'en_cours', 'fait', 'sans_suite']);
  assert.equal(libelleGenre('inconnu'), 'Autre');
});

test('un envoi pas encore lu : « Envoyé » pour son auteur, « À traiter » pour le consultant', () => {
  assert.equal(etatDe(s(1)).label, 'Envoyé');
  assert.equal(etatDe(s(1), { consultant: true }).label, 'À traiter');
  assert.equal(etatDe(s(1, { statut: 'fait' })).label, 'Fait');
});

test('seuls un bug et une gêne bloquent le travail', () => {
  assert.deepEqual(GENRES.filter((g) => peutBloquer(g.id)).map((g) => g.id), ['bug', 'gene']);
});

test('l\'écran de départ vient de la page quittée, si elle est dans la liste', () => {
  const options = optionsEcran([{ id: 'planning', label: 'Planning' }, { id: 'caisse', label: 'Caisse' }], (id, l) => (id === 'caisse' ? 'Ma caisse' : l));
  assert.deepEqual(options.map((o) => o.label), ["Toute l'application", 'Planning', 'Ma caisse', 'Réglages']);
  assert.equal(ecranDepart('caisse', options), 'caisse');
  assert.equal(ecranDepart('pointage', options), 'planning');
  assert.equal(ecranDepart('espace_salle', options), '');
  assert.equal(ecranDepart(null, options), '');
});

test('chez l\'équipe, une réponse reçue remonte en tête', () => {
  const liste = [s('ancien', { traiteLe: '2026-12-23T08:00:00Z' }), s('recent', { creeLe: '2026-12-22T10:00:00Z' })];
  assert.deepEqual(ids(triEquipe(liste)), ['ancien', 'recent']);
});

test('chez le consultant, ce qui bloque passe d\'abord, puis le plus ancien', () => {
  const r = sectionsConsultant([
    s('b', { creeLe: '2026-12-21T10:00:00Z' }), s('a'), s('bloque', { creeLe: '2026-12-22T10:00:00Z', bloquant: true }),
    s('cours', { statut: 'en_cours', traiteLe: '2026-12-22T10:00:00Z' }),
    s('fait', { statut: 'fait', traiteLe: '2026-12-21T10:00:00Z' }), s('sans', { statut: 'sans_suite', traiteLe: '2026-12-22T10:00:00Z' }),
  ]);
  assert.deepEqual(ids(r.aTraiter), ['bloque', 'a', 'b']);
  assert.deepEqual(ids(r.enCours), ['cours']);
  assert.deepEqual(ids(r.traites), ['sans', 'fait']);
});

test('retours non vus : comparés à l\'heure du serveur, quel que soit le format de la date', () => {
  const dates = ['2026-12-23T08:00:00.123456+00:00', '2026-12-22T08:00:00+00:00'];
  assert.equal(retoursNonVus(dates, null), 2);
  assert.equal(retoursNonVus(dates, '2026-12-22T09:00:00+01:00'), 1);
  assert.equal(retoursNonVus(dates, dates[0]), 0);
  assert.equal(dernierRetour(dates.map((d, i) => s(i, { traiteLe: d }))), dates[0]);
  assert.equal(dernierRetour([s(1)]), null);
});

test('le contexte de l\'appareil tient dans la borne de la base et ne casse pas sans navigateur', () => {
  const fenetre = { innerWidth: 390.4, innerHeight: 844, navigator: { userAgent: 'x'.repeat(900) }, matchMedia: () => ({ matches: true }) };
  const c = contexteAppareil({ mode: 'telephone', langue: 'fr', fenetre });
  assert.equal(tailleEcran(c), '390 × 844');
  assert.equal(c.installee, true);
  assert.ok(JSON.stringify(c).length < 4000);
  assert.equal(tailleEcran(contexteAppareil({ fenetre: {} })), null);
});
