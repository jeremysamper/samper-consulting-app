// node --test : ce que l'écran du planning montre de la publication (lot C).
// Les écarts viennent du module partagé avec la base (planningPublie.js),
// essayé à part dans planningPublie.test.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  avanceJours, semainesDes, publicationsParSemaine, etatSemaine, etatBarre,
  marquesChangement, constatsDelai, etatEmploye, messageConfirmation,
  messageErreurPublication, MESSAGES_PUBLICATION, ERREURS_PUBLICATION, jourZurich,
  DELAI_CCNT_JOURS,
} from './publicationPlanning.js';
import { instantaneSemaine } from '../../../supabase/functions/notifications/planningPublie.js';

// Horaires du front (mapShiftFromDB) : userId, heures en HH:MM.
const h = (id, userId, date, debut, fin, pause = 0) => ({ id, userId, date, debut, fin, pause, typeShift: 'simple', statut: 'confirmé' });
const LUNDI = '2026-12-21';
const HORAIRES = [
  h('s1', 'u1', '2026-12-21', '09:00', '14:30', 30),
  h('s2', 'u2', '2026-12-22', '17:00', '23:00'),
  h('s3', 'u1', '2026-12-27', '10:00', '15:00'),
  h('s4', 'u3', '2026-12-28', '09:00', '17:00', 30), // semaine suivante
];
const pub = (semaine, numero, publieAt, horaires, extra = {}) => ({
  id: `p-${semaine}-${numero}`,
  semaine,
  numero,
  publie_at: publieAt,
  instantane: instantaneSemaine(horaires, semaine),
  destinataires: [],
  ...extra,
});

test('avanceJours : jours de Zurich entre la publication et le lundi', () => {
  // 2 décembre 2026 à 10 h à Zurich, pour la semaine du 21 décembre.
  assert.equal(avanceJours('2026-12-02T09:00:00Z', LUNDI), 19);
  // 20 décembre à 23 h 30 à Zurich (22 h 30 UTC) : la veille, pas le jour UTC.
  assert.equal(avanceJours('2026-12-20T22:30:00Z', LUNDI), 1);
  // 20 décembre à 23 h 30 UTC : déjà le 21 à Zurich, le lundi même.
  assert.equal(avanceJours('2026-12-20T23:30:00Z', LUNDI), 0);
  assert.equal(avanceJours('2026-12-23T08:00:00Z', LUNDI), -2);
  assert.equal(avanceJours(null, LUNDI), null);
  assert.equal(jourZurich('pas une date'), null);
});

test('semainesDes : lundis des jours affichés, une fois chacun et dans l\'ordre', () => {
  assert.deepEqual(semainesDes(['2026-12-23', '2026-12-24', '2026-12-29', '2026-12-21']), ['2026-12-21', '2026-12-28']);
  assert.deepEqual(semainesDes([]), []);
});

test('publicationsParSemaine : première et dernière publication de chaque semaine', () => {
  const lignes = [
    pub(LUNDI, 2, '2026-12-10T09:00:00Z', HORAIRES),
    pub(LUNDI, 1, '2026-12-02T09:00:00Z', HORAIRES),
    pub(LUNDI, 3, '2026-12-15T09:00:00Z', HORAIRES),
    pub('2026-12-28', 1, '2026-12-15T09:00:00Z', HORAIRES),
  ];
  const m = publicationsParSemaine(lignes);
  assert.equal(m.get(LUNDI).premiere.numero, 1);
  assert.equal(m.get(LUNDI).derniere.numero, 3);
  assert.equal(m.get('2026-12-28').premiere.numero, 1);
});

test('etatSemaine : écarts contre la dernière publication, avance depuis la première', () => {
  const lignes = [
    pub(LUNDI, 1, '2026-12-02T09:00:00Z', HORAIRES),
    pub(LUNDI, 2, '2026-12-10T09:00:00Z', HORAIRES),
  ];
  const publications = publicationsParSemaine(lignes);
  const sans = etatSemaine({ semaine: LUNDI, publications, horaires: HORAIRES, aujourdhui: '2026-12-16' });
  assert.equal(sans.publiee, true);
  assert.equal(sans.changements, 0);
  assert.equal(sans.avance, 19);

  // s1 change d'heure, s2 est retiré, s5 est ajouté ; la note ne compte pas.
  const apres = [
    { ...HORAIRES[0], fin: '15:00', note: 'x' },
    HORAIRES[2],
    HORAIRES[3],
    h('s5', 'u4', '2026-12-24', '18:00', '23:00'),
  ];
  const e = etatSemaine({ semaine: LUNDI, publications, horaires: apres, aujourdhui: '2026-12-16' });
  assert.deepEqual(e.ecarts, { ajoutes: ['s5'], modifies: ['s1'], retires: ['s2'] });
  assert.equal(e.changements, 3);

  const non = etatSemaine({ semaine: '2026-12-28', publications, horaires: HORAIRES, aujourdhui: '2026-12-16' });
  assert.equal(non.publiee, false);
  assert.equal(non.changements, 0);

  // Une semaine dont le dimanche est passé ; la semaine en cours ne l'est pas.
  assert.equal(etatSemaine({ semaine: '2026-12-07', publications, horaires: [], aujourdhui: '2026-12-16' }).passee, true);
  assert.equal(etatSemaine({ semaine: '2026-12-14', publications, horaires: [], aujourdhui: '2026-12-20' }).passee, false);
});

test('etatBarre : une semaine, ses trois états et son bouton', () => {
  const aujourdhui = '2026-12-16';
  const publications = publicationsParSemaine([pub(LUNDI, 1, '2026-12-02T09:00:00Z', HORAIRES)]);
  const etat = (horaires, pubs = publications) => etatBarre([etatSemaine({ semaine: LUNDI, publications: pubs, horaires, aujourdhui })]);

  assert.deepEqual(etat(HORAIRES, new Map()), { etat: { type: 'pas_publiee', nombre: 1 }, action: 'publier', cibles: [LUNDI] });
  assert.deepEqual(etat(HORAIRES), { etat: { type: 'publiee', jour: '2026-12-02', avance: 19 }, action: null, cibles: [] });
  const change = etat([{ ...HORAIRES[0], debut: '08:00' }, HORAIRES[1], HORAIRES[2]]);
  assert.deepEqual(change, { etat: { type: 'changements', nombre: 1 }, action: 'prevenir', cibles: [LUNDI] });
});

test('etatBarre : plusieurs semaines, une passée ignorée, « Publier » couvre aussi les changements', () => {
  const aujourdhui = '2026-12-23';
  const publications = publicationsParSemaine([pub(LUNDI, 1, '2026-12-02T09:00:00Z', HORAIRES)]);
  const horaires = [{ ...HORAIRES[0], fin: '15:00' }, ...HORAIRES.slice(1)];
  const etats = ['2026-12-14', LUNDI, '2026-12-28'].map((semaine) => etatSemaine({ semaine, publications, horaires, aujourdhui }));
  const b = etatBarre(etats);
  assert.deepEqual(b.etat, { type: 'en_partie', publiees: 1, total: 2 });
  assert.equal(b.action, 'publier');
  assert.deepEqual(b.cibles, [LUNDI, '2026-12-28']);

  // Tout publié, sans changement : « Publiées ».
  const toutes = publicationsParSemaine([pub(LUNDI, 1, '2026-12-02T09:00:00Z', HORAIRES), pub('2026-12-28', 1, '2026-12-03T09:00:00Z', HORAIRES)]);
  const b2 = etatBarre([LUNDI, '2026-12-28'].map((semaine) => etatSemaine({ semaine, publications: toutes, horaires: HORAIRES, aujourdhui })));
  assert.deepEqual(b2, { etat: { type: 'publiees', nombre: 2 }, action: null, cibles: [] });

  // Que des semaines passées : rien à dire.
  assert.equal(etatBarre([etatSemaine({ semaine: '2026-12-07', publications, horaires: [], aujourdhui })]), null);
});

test('marquesChangement : ajoutés et modifiés, jamais les retirés', () => {
  const publications = publicationsParSemaine([pub(LUNDI, 1, '2026-12-02T09:00:00Z', HORAIRES)]);
  const apres = [{ ...HORAIRES[0], pause: 45 }, HORAIRES[2], h('s5', 'u4', '2026-12-24', '18:00', '23:00')];
  const m = marquesChangement([etatSemaine({ semaine: LUNDI, publications, horaires: apres, aujourdhui: '2026-12-16' })]);
  assert.deepEqual([...m.entries()].sort(), [['s1', 'modifie'], ['s5', 'ajoute']]);
});

test('constatsDelai : sous 14 jours, un point d\'attention par semaine publiée', () => {
  const publications = publicationsParSemaine([
    pub(LUNDI, 1, '2026-12-08T09:00:00Z', HORAIRES), // 13 jours avant
    pub('2026-12-28', 1, '2026-12-14T09:00:00Z', HORAIRES), // 14 jours avant
  ]);
  const etats = [LUNDI, '2026-12-28', '2027-01-04'].map((semaine) => etatSemaine({ semaine, publications, horaires: HORAIRES, aujourdhui: '2026-12-16' }));
  const c = constatsDelai(etats, 'texte');
  assert.equal(DELAI_CCNT_JOURS, 14);
  assert.deepEqual(c, [{ cle: `delaiPublication|${LUNDI}`, regle: 'delaiPublication', niveau: 'attention', portee: 'semaine', date: LUNDI, valeur: null, texte: 'texte' }]);
});

test('etatEmploye : rien avant la première publication, provisoire ou publié ensuite', () => {
  const lignes = [pub(LUNDI, 1, '2026-12-02T09:00:00Z', HORAIRES), pub(LUNDI, 2, '2026-12-10T09:00:00Z', HORAIRES)];
  const publications = publicationsParSemaine(lignes);
  const base = { publications, horaires: HORAIRES, aujourdhui: '2026-12-16' };
  assert.equal(etatEmploye({ ...base, semaine: LUNDI, aPublie: false }), null);
  // Semaine passée : rien.
  assert.equal(etatEmploye({ ...base, semaine: '2026-12-07', aPublie: true }), null);
  // Semaine en cours, non publiée : provisoire.
  assert.deepEqual(etatEmploye({ ...base, semaine: '2026-12-14', aPublie: true }), { provisoire: true });
  const e = etatEmploye({ ...base, semaine: LUNDI, aPublie: true });
  assert.equal(e.provisoire, false);
  assert.equal(e.jour, '2026-12-10');
  assert.equal(e.marques.size, 0);
  const change = etatEmploye({ ...base, horaires: [{ ...HORAIRES[1], fin: '22:00' }, HORAIRES[0]], semaine: LUNDI, aPublie: true });
  assert.deepEqual([...change.marques.entries()], [['s2', 'modifie']]);
});

test('messageConfirmation : publication, semaine sans horaire, annonce', () => {
  assert.equal(messageConfirmation([{ numero: 1, destinataires: ['u1'] }]), MESSAGES_PUBLICATION.publiee);
  assert.equal(messageConfirmation([{ numero: 1, destinataires: [] }]), MESSAGES_PUBLICATION.publieeSansHoraire);
  assert.equal(messageConfirmation([{ numero: 2, destinataires: ['u1'] }]), MESSAGES_PUBLICATION.annonce);
  assert.equal(messageConfirmation([{ numero: 1, destinataires: [] }, { numero: 2, destinataires: ['u2'] }]), MESSAGES_PUBLICATION.publiee);
});

test('messageErreurPublication : refus du contrat de la base', () => {
  assert.equal(messageErreurPublication({ code: '42501' }), ERREURS_PUBLICATION.droit);
  assert.equal(messageErreurPublication({ code: 'P0001', hint: 'planning_publication_sans_changement' }), ERREURS_PUBLICATION.sansChangement);
  assert.equal(messageErreurPublication({ code: 'P0001', hint: 'planning_publication_semaine_passee' }), ERREURS_PUBLICATION.passee);
  assert.equal(messageErreurPublication({ code: 'PGRST205' }), ERREURS_PUBLICATION.absente);
  assert.equal(messageErreurPublication({ message: 'Failed to fetch' }), ERREURS_PUBLICATION.autre);
});
