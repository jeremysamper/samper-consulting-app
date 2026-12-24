// node --test : ce que les écrans montrent du prévu et du pointé.
import test from 'node:test';
import assert from 'node:assert/strict';
import { etatPointage, heuresPointeesPar, sansHorairePrevu } from './prevuPointe.js';
import { heuresFaites, soldePersonne } from './soldesHeures.js';

const h = (o) => ({ id: 'x', userId: 'a', date: '2026-12-22', debut: '09:00', fin: '14:00', pause: 0, ...o });

test('état du pointage : rien, en poste, pointé, clos d\'office', () => {
  assert.equal(etatPointage(null), null);
  assert.equal(etatPointage(h()), null);
  assert.equal(etatPointage(h({ pointageDebut: '09:02' })), 'enPoste');
  assert.equal(etatPointage(h({ pointageDebut: '09:02', pointageFin: '14:05' })), 'pointe');
  assert.equal(etatPointage(h({ pointageDebut: '09:02', pointageFin: '14:00', pointageFinAuto: true })), 'clos');
});

test('un pointage hors planning n\'a pas d\'heure prévue', () => {
  assert.equal(sansHorairePrevu(h({ debut: '15:12', fin: '15:12' })), true);
  assert.equal(sansHorairePrevu(h()), false);
  assert.equal(sansHorairePrevu({}), false);
});

const LISTE = [
  h({ id: '1', pointageDebut: '09:00', pointageFin: '14:30' }),
  h({ id: '2', debut: '18:00', fin: '23:00', pointageDebut: '18:00', pointageFin: '22:00' }),
  h({ id: '3', userId: 'b', pointageDebut: '09:00' }),
  h({ id: '4', userId: 'b', date: '2026-12-23', pointageDebut: '09:00', pointageFin: '14:00' }),
  // À vérifier : départ pointé à plus de deux heures du prévu.
  h({ id: '5', userId: 'b', date: '2026-12-23', debut: '08:00', fin: '12:00', pointageDebut: '08:00', pointageFin: '23:00' }),
];

const JOURS = ['2026-12-22', '2026-12-23'];

test('heures pointées par personne et par jour : la mesure du solde', () => {
  assert.deepEqual(heuresPointeesPar('userId', LISTE, JOURS), { a: 9.5, b: 5 });
  assert.deepEqual(heuresPointeesPar('date', LISTE, JOURS), { '2026-12-22': 9.5, '2026-12-23': 5 });
  assert.deepEqual(heuresPointeesPar('userId', null, JOURS), {});
  const parPersonne = heuresPointeesPar('userId', LISTE, JOURS);
  for (const userId of ['a', 'b']) {
    const solde = soldePersonne({ userId, debut: '2026-12-22', fin: '2026-12-23', contrats: [], shifts: LISTE, absences: [] });
    assert.equal(parPersonne[userId], solde.heuresFaites);
  }
  // Un horaire chargé hors des jours affichés ne compte pas.
  const autreSemaine = h({ id: '6', date: '2026-12-15', pointageDebut: '09:00', pointageFin: '14:00' });
  assert.deepEqual(heuresPointeesPar('userId', [...LISTE, autreSemaine], JOURS), parPersonne);
  assert.equal(Object.values(parPersonne).reduce((t, x) => t + x, 0), heuresFaites(LISTE));
});
