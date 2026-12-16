import { test } from 'node:test';
import assert from 'node:assert/strict';
import { besoinPlanning, besoinReprendre, contexteConstats, contexteEcriture, debutDuMois, plusAncienne } from './fenetreHoraires.js';
import { infractionsCreees } from './conformiteCcnt.js';

test('plusAncienne ignore les vides et garde la plus ancienne', () => {
  assert.equal(plusAncienne(), null);
  assert.equal(plusAncienne(null, false, ''), null);
  assert.equal(plusAncienne('2026-12-14', null, '2026-11-30', '2026-12-01'), '2026-11-30');
  assert.equal(debutDuMois('2026-12-16'), '2026-12-01');
});

test('contextes CCNT : lundi moins 28 jours pour la grille, moins 14 pour les constats', () => {
  assert.equal(contexteEcriture('2026-12-14'), '2026-11-16');
  assert.equal(contexteEcriture('2026-12-20'), '2026-11-23');
  assert.equal(contexteConstats('2026-12-14'), '2026-11-30');
  assert.equal(contexteConstats('2026-12-16'), '2026-11-30');
});

test('besoin à l\'ouverture : qui gère lit le contexte CCNT, qui lit commence au 1er du mois', () => {
  const base = { semaine: '2026-12-14', jourMobile: '2026-12-16', jourPointage: '2026-12-16', aujourdhui: '2026-12-16', lundi: '2026-12-14', debutSolde: '2026-12-01' };
  assert.equal(besoinPlanning({ ...base, ecrit: true }), '2026-11-16');
  assert.equal(besoinPlanning({ ...base, ecrit: false }), '2026-12-01');
  // Semaine sur deux mois : le 1er du mois de la semaine compte.
  assert.equal(besoinPlanning({ ...base, semaine: '2026-11-30', ecrit: false }), '2026-11-01');
  // Une demande de congé passée recule la fenêtre.
  assert.equal(besoinPlanning({ ...base, ecrit: false, demandes: [{ dateDebut: '2026-11-20' }, null] }), '2026-11-20');
  // Pointages à vérifier (lot D) : qui gère lit depuis le 1er du mois
  // précédent ; qui ne gère pas, non.
  assert.equal(besoinPlanning({ ...base, ecrit: true, verifierDepuis: '2026-11-01' }), '2026-11-01');
  assert.equal(besoinPlanning({ ...base, ecrit: false, verifierDepuis: '2026-11-01' }), '2026-12-01');
  assert.equal(besoinReprendre('2026-12-14'), '2026-10-19');
});

// Les infractions qu'une écriture crée ne dépendent que des horaires lus
// depuis contexteEcriture : la fenêtre ne change pas la réponse des règles.
test('infractionsCreees : même réponse avec tout l\'historique ou depuis le contexte d\'écriture', () => {
  const jours = [];
  for (let i = 0; i < 70; i++) {
    const d = new Date(Date.UTC(2026, 9, 5 + i)).toISOString().slice(0, 10);
    jours.push(d);
  }
  const existants = jours.flatMap((date, i) => (i % 7 === 6 ? [] : [
    { id: `m${i}`, userId: 'u1', date, debut: '07:00', fin: '15:30', pause: 30, etablissementId: 'e' },
    { id: `s${i}`, userId: 'u1', date, debut: '17:00', fin: i % 3 ? '23:30' : '00:30', pause: 0, etablissementId: 'e' },
  ]));
  // Un dimanche jusque-là libre, au matin d'un soir qui finit tard.
  const ecriture = { ajouts: [{ id: 'n1', userId: 'u1', date: '2026-12-06', debut: '06:00', fin: '14:00', pause: 30, etablissementId: 'e' }] };
  const debut = contexteEcriture('2026-12-06');
  const reglages = { heuresSemaine: 42, saisonnier: false, absences: [] };
  const tout = infractionsCreees({ ...reglages, existants, ...ecriture });
  const borne = infractionsCreees({ ...reglages, existants: existants.filter((s) => s.date >= debut), ...ecriture });
  assert.deepEqual(borne, tout);
  assert.ok(tout.length > 0);
});
