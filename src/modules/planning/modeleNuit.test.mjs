// node --test : modèle d'horaires de nuit (22:00 à 02:00). La fenêtre des
// modèles l'accepte (refusModele), la démo l'enregistre avec les refus de la
// fonction de base migrée (20261219_planning_modeles_nuit.sql), sa durée suit
// dureeHoraire.js, et sa pose (saisie en un geste et remplissage de la
// grille, qui passent tous deux par horairesDuModele) laisse de côté un
// horaire de la même soirée.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDuree, heuresModele, horairesDuModele, libelleModele, refusModele } from './planningModeles.js';
import { executerRpc } from '../../demo/rpc.js';

const nuit = { nom: 'Nuit', segments: [{ typeShift: 'soir', debut: '22:00', fin: '02:00', pause: 0 }] };

test('fenêtre des modèles : une fin avant le début est un service de nuit, accepté', () => {
  assert.equal(refusModele(nuit), null);
  assert.equal(refusModele({ nom: 'Fermeture', segments: [{ typeShift: 'soir', debut: '18:00', fin: '00:00', pause: 0 }] }), null);
  assert.equal(refusModele({
    nom: 'Coupure tardive',
    segments: [{ typeShift: 'midi', debut: '10:00', fin: '14:30', pause: 0 }, { typeShift: 'soir', debut: '19:00', fin: '01:00', pause: 0 }],
  }), null);
});

test('fenêtre des modèles : une fin égale au début reste refusée, sur chaque créneau', () => {
  const egal = 'Pour « Nuit », le début et la fin sont à la même heure. Changez l’une des deux.';
  assert.equal(refusModele({ nom: 'Nuit', segments: [{ typeShift: 'soir', debut: '22:00', fin: '22:00', pause: 0 }] }), egal);
  assert.equal(refusModele({
    nom: 'Nuit',
    segments: [{ typeShift: 'midi', debut: '10:00', fin: '15:00', pause: 0 }, { typeShift: 'soir', debut: '00:00', fin: '00:00', pause: 0 }],
  }), egal);
});

test('fenêtre des modèles : une heure vide reste refusée, nom ou pas', () => {
  assert.equal(refusModele({ nom: 'Soir', segments: [{ typeShift: 'soir', debut: '17:00', fin: '', pause: 0 }] }),
    'Pour « Soir », indiquez l’heure de début et l’heure de fin.');
  assert.equal(refusModele({ nom: '  ', segments: [{ typeShift: 'soir', debut: '', fin: '23:00', pause: 0 }] }),
    'Pour un modèle sans nom, indiquez l’heure de début et l’heure de fin.');
});

test('durée d\'un modèle de nuit : 4 h, pause déduite, comme un horaire saisi', () => {
  assert.equal(heuresModele(nuit), 4);
  assert.equal(formatDuree(heuresModele(nuit)), '4 h');
  assert.equal(heuresModele({ segments: [{ debut: '22:00', fin: '02:00', pause: 30 }] }), 3.5);
  assert.equal(libelleModele(nuit), '22:00 à 02:00');
});

const base = { userId: 'u1', date: '2026-12-19', etablissementId: 'e1' };

test('pose d\'un modèle de nuit sur un jour libre : l\'horaire est créé tel quel', () => {
  const r = horairesDuModele(nuit, { ...base, existants: [] });
  assert.equal(r.ignores, 0);
  assert.deepEqual(r.aCreer.map(s => [s.date, s.debut, s.fin, s.typeShift, s.pause]), [['2026-12-19', '22:00', '02:00', 'soir', 0]]);
});

test('pose d\'un modèle de nuit : refusée sur un horaire de la même soirée', () => {
  for (const [debut, fin] of [['20:00', '23:00'], ['23:30', '01:00'], ['18:00', '00:00'], ['21:00', '03:00']]) {
    const r = horairesDuModele(nuit, { ...base, existants: [{ userId: 'u1', date: '2026-12-19', debut, fin }] });
    assert.equal(r.aCreer.length, 0, `${debut} à ${fin}`);
    assert.equal(r.ignores, 1, `${debut} à ${fin}`);
  }
});

test('pose d\'un modèle de nuit : posée à côté d\'un horaire qui finit à son début, ou chez une autre personne', () => {
  const adjacent = horairesDuModele(nuit, { ...base, existants: [{ userId: 'u1', date: '2026-12-19', debut: '17:00', fin: '22:00' }] });
  assert.equal(adjacent.aCreer.length, 1);
  const autre = horairesDuModele(nuit, { ...base, existants: [{ userId: 'u2', date: '2026-12-19', debut: '22:00', fin: '02:00' }] });
  assert.equal(autre.aCreer.length, 1);
});

// Faux serveur de la démo : planning_modeles_remplacer rejoue les refus de la
// fonction de base, avant tout effacement.
function demo() {
  const db = { planning_modeles: [] };
  return {
    db,
    inserer(table, ligne) { const l = { id: `m${db[table].length + 1}`, ...ligne }; db[table].push(l); return l; },
  };
}
const remplacer = (ctx, modeles) => executerRpc(ctx, 'planning_modeles_remplacer', { p_etablissement_id: 'e1', p_modeles: modeles });

test('démo : le modèle de nuit s\'enregistre', () => {
  const ctx = demo();
  remplacer(ctx, [nuit]);
  assert.deepEqual(ctx.db.planning_modeles.map(m => [m.nom, m.segments[0].debut, m.segments[0].fin, m.etablissement_id]), [['Nuit', '22:00', '02:00', 'e1']]);
});

test('démo : une fin égale au début est refusée (22023) et la liste d\'avant reste', () => {
  const ctx = demo();
  remplacer(ctx, [nuit]);
  const vide = { nom: 'Vide', segments: [{ typeShift: 'soir', debut: '22:00', fin: '22:00', pause: 0 }] };
  assert.throws(() => remplacer(ctx, [vide]), (e) => e.code === '22023' && e.message === 'Vérifiez le créneau indiqué dans « Vide ».');
  assert.deepEqual(ctx.db.planning_modeles.map(m => m.nom), ['Nuit']);
});

test('démo : les autres refus de la base sont rejoués', () => {
  const ctx = demo();
  const seg = { typeShift: 'soir', debut: '17:00', fin: '23:00', pause: 0 };
  for (const modele of [
    { nom: 'Heure', segments: [{ ...seg, fin: '24:00' }] },
    { nom: 'Type', segments: [{ ...seg, typeShift: 'nuit' }] },
    { nom: 'Pause', segments: [{ ...seg, pause: 1000 }] },
    { nom: 'Trois', segments: [seg, seg, seg] },
  ]) {
    assert.throws(() => remplacer(ctx, [modele]), (e) => e.code === '22023', modele.nom);
  }
  assert.throws(() => remplacer(ctx, Array.from({ length: 21 }, (_, i) => ({ nom: `M${i}`, segments: [seg] }))), (e) => e.code === '22023');
  assert.equal(ctx.db.planning_modeles.length, 0);
});
