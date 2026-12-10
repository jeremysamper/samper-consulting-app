import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluerCandidats, trierCandidats, libelle, lundiDe, bornes, minutesTravaillees, suiviDemande, creneau, peutRemplacer, heuresCH,
} from './regles.js';

const ETAB = 'etab-a';
const G_CUISINE = 'g-cuisine';
const G_SALLE = 'g-salle';
const prof = (id, role, extra = {}) => ({ id, role, etablissement_ids: [ETAB], actif: true, ...extra });
const PROFILS = [
  prof('absent', 'cuisinier'),
  prof('chef', 'resp_cuisine'),
  prof('b', 'cuisinier'),
  prof('desactive', 'cuisinier', { actif: false }),
  prof('serveur', 'serveur'),
  prof('consultant', 'consultant'),
  prof('autre-maison', 'cuisinier', { etablissement_ids: ['etab-b'] }),
  prof('poste', 'cuisinier'),
];
const GROUPES = { absent: G_CUISINE, chef: G_CUISINE, b: G_CUISINE, desactive: G_CUISINE, serveur: G_SALLE, poste: G_CUISINE, 'autre-maison': G_CUISINE };
const sh = (id, user, date, debut, fin, extra = {}) => ({ id, etablissement_id: ETAB, user_id: user, date, debut, fin, pause: 0, ...extra });
const CIBLE = sh('cible', 'absent', '2026-12-10', '09:00', '15:00');

const evaluer = (extra = {}) => evaluerCandidats({
  shift: CIBLE, profils: PROFILS, shifts: [CIBLE], groupeDe: (id) => GROUPES[id] || null,
  nomGroupe: (g) => ({ [G_CUISINE]: 'Cuisine', [G_SALLE]: 'Salle' }[g] || null), postes: ['poste'], ...extra,
});
const de = (liste, id) => liste.find((c) => c.candidat_id === id);

test('même maison, même groupe, compte actif ; ni consultant, ni compte de pointage, ni absent', () => {
  const r = evaluer();
  assert.deepEqual(r.map((c) => c.candidat_id).sort(), ['b', 'chef']);
  const chef = de(r, 'chef');
  assert.equal(chef.eligible, true);
  assert.deepEqual(chef.raisons.map((x) => x.code), ['meme_groupe', 'libre', 'repos_ok', 'heures']);
  assert.equal(chef.raisons[0].groupe, 'Cuisine');
});

test('sans groupe : même rôle', () => {
  const r = evaluerCandidats({ shift: CIBLE, profils: PROFILS, shifts: [CIBLE], groupeDe: () => null, nomGroupe: () => null });
  assert.deepEqual(r.map((c) => c.candidat_id).sort(), ['b', 'poste']);
  assert.deepEqual(de(r, 'b').raisons[0], { code: 'meme_role' });
});

test('absence acceptée écarte, demande de congé avertit', () => {
  const r = evaluer({
    absences: [
      { user_id: 'b', date_debut: '2026-12-10', date_fin: '2026-12-10', statut: 'acceptee' },
      { user_id: 'chef', date_debut: '2026-12-09', date_fin: '2026-12-11', statut: 'demande' },
      { user_id: 'chef', date_debut: '2026-12-10', date_fin: '2026-12-10', statut: 'refusee' },
    ],
  });
  assert.deepEqual(de(r, 'b').blocages, [{ code: 'absence' }]);
  assert.equal(de(r, 'chef').eligible, true);
  assert.ok(de(r, 'chef').avertissements.some((a) => a.code === 'demande_conge'));
});

test('chevauchement écarte, service coupé du même jour permis', () => {
  const r = evaluer({
    shifts: [CIBLE, sh('x', 'chef', '2026-12-10', '14:00', '18:00'), sh('y', 'b', '2026-12-10', '17:00', '22:00')],
  });
  assert.deepEqual(de(r, 'chef').blocages, [{ code: 'chevauchement', horaires: [{ debut: '14:00', fin: '18:00' }] }]);
  assert.equal(de(r, 'b').eligible, true);
});

test('repos de 11 h avant et après, horaire de nuit compris', () => {
  const r = evaluer({
    shifts: [
      CIBLE,
      sh('veille', 'chef', '2026-12-09', '18:00', '00:30'),
      sh('lendemain', 'b', '2026-12-11', '01:00', '05:00'),
    ],
  });
  assert.deepEqual(de(r, 'chef').blocages, [{ code: 'repos_avant', heures: 8.5 }]);
  assert.deepEqual(de(r, 'b').blocages, [{ code: 'repos_apres', heures: 10 }]);
  const ok = evaluer({ shifts: [CIBLE, sh('veille', 'chef', '2026-12-09', '12:00', '22:00')] });
  assert.equal(de(ok, 'chef').eligible, true, '22:00 puis 09:00 : 11 h pile, permis');
});

test('heures de la semaine et contrat : avertissement, jamais blocage', () => {
  const r = evaluer({
    shifts: [CIBLE, sh('lun', 'b', '2026-12-07', '08:00', '18:00', { pause: 60 }), sh('autre-sem', 'b', '2026-12-14', '08:00', '18:00')],
    contrats: [{ profile_id: 'b', etablissement_id: ETAB, heures_semaine: 20, taux: 50, debut: '2026-01-01', fin: null }],
  });
  const b = de(r, 'b');
  assert.equal(b.eligible, true);
  assert.equal(b.heures_semaine, 9);
  assert.equal(b.heures_apres, 15);
  assert.equal(b.heures_contrat, 10);
  assert.deepEqual(b.avertissements, [{ code: 'heures_depassees', heures: 15, contrat: 10 }]);
  assert.deepEqual(de(r, 'chef').avertissements, [{ code: 'sans_contrat' }]);
});

test('compte sans connexion écarté ; ordre : disponibles puis le moins d\'heures', () => {
  const r = evaluer({
    aCompte: (id) => id !== 'chef',
    shifts: [CIBLE, sh('lun', 'b', '2026-12-07', '08:00', '12:00')],
  });
  assert.deepEqual(de(r, 'chef').blocages, [{ code: 'sans_compte' }]);
  const tri = trierCandidats([
    { candidat_id: 'z', eligible: true, heures_semaine: 30 },
    { candidat_id: 'y', eligible: false, heures_semaine: 0 },
    { candidat_id: 'x', eligible: true, heures_semaine: 12 },
  ]);
  assert.deepEqual(tri.map((c) => c.candidat_id), ['x', 'z', 'y']);
});

test('durées, bornes et semaine', () => {
  assert.equal(minutesTravaillees({ debut: '22:00', fin: '02:00', pause: 30 }), 210);
  assert.equal(minutesTravaillees({ debut: '09:00', fin: '09:00', pause: 0 }), 0);
  const b = bornes({ date: '2026-12-10', debut: '22:00', fin: '02:00' });
  assert.equal(b.t1 - b.t0, 240);
  assert.equal(lundiDe('2026-12-10'), '2026-12-07');
  assert.equal(lundiDe('2026-12-13'), '2026-12-07');
  assert.equal(lundiDe('2026-12-07'), '2026-12-07');
});

test('libellés : texte fixe et valeur à part', () => {
  assert.deepEqual(libelle({ code: 'meme_groupe', groupe: 'Cuisine' }), { texte: 'Même catégorie', valeur: 'Cuisine' });
  assert.deepEqual(libelle({ code: 'repos_avant', heures: 9.5 }), { texte: 'Repos trop court avant', valeur: '9,5 h' });
  assert.deepEqual(libelle({ code: 'chevauchement', horaires: [{ debut: '18:00', fin: '23:00' }] }), { texte: 'Déjà au planning', valeur: '18:00-23:00' });
  assert.equal(libelle({ code: 'heures' }), null);
  assert.equal(heuresCH(42), '42 h');
});

test('suivi d\'une demande, créneau et bouton Remplacer', () => {
  const d = { id: 'd1', statut: 'ouverte' };
  assert.deepEqual(suiviDemande(d, [{ demande_id: 'd1', statut: 'refusee' }, { demande_id: 'd1', statut: 'envoyee' }]), { cle: 'attente', total: 2, attente: 1, refus: 1 });
  assert.deepEqual(suiviDemande(d, [{ demande_id: 'd1', statut: 'refusee' }]), { cle: 'tous_refusent', total: 1 });
  assert.deepEqual(suiviDemande({ id: 'd1', statut: 'acceptee', remplacant_id: 'b' }, []), { cle: 'acceptee', remplacant: 'b' });
  assert.deepEqual(creneau({ date: '2026-12-06', debut: '09:00:00', fin: '17:00:00' }), { jour: 'dimanche', date: '06.12', heures: '09:00-17:00' });
  const shift = { date: '2026-12-06', pointageDebut: null };
  assert.equal(peutRemplacer({ actif: true, chef: true, shift, aujourdhui: '2026-12-06' }), true);
  assert.equal(peutRemplacer({ actif: false, chef: true, shift, aujourdhui: '2026-12-06' }), false);
  assert.equal(peutRemplacer({ actif: true, chef: false, shift, aujourdhui: '2026-12-06' }), false);
  assert.equal(peutRemplacer({ actif: true, chef: true, shift, aujourdhui: '2026-12-07' }), false);
  assert.equal(peutRemplacer({ actif: true, chef: true, shift: { ...shift, pointageDebut: '09:01' }, aujourdhui: '2026-12-06' }), false);
});
