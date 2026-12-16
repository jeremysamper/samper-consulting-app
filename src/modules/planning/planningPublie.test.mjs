// node --test : publication du planning (lot C). Les règles sont prises dans
// le fichier même que la fonction notifications importe (action
// planning_publie) : instantané, écarts, destinataires, texte, déroulé de
// l'envoi sur une base simulée. La base fait le même calcul dans le
// déclencheur planning_publication_preparer (migration
// 20261216_planning_publications).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ligneInstantane, instantaneSemaine, ecartsInstantanes, nombreEcarts,
  destinatairesPublication, semaineEnLettres, lundiDe, ajouterJours,
  messagePublication, traiterPublication,
} from '../../../supabase/functions/notifications/planningPublie.js';
import { sujetPush } from '../../../supabase/functions/notifications/platsPrets.js';

const base = (id, user_id, date, debut, fin, pause = 0, extra = {}) =>
  ({ id, user_id, date, debut: `${debut}:00`, fin: `${fin}:00`, pause, ...extra });

test('ligneInstantane : forme de la base et forme du front donnent la même ligne', () => {
  const b = ligneInstantane(base('s1', 'u1', '2026-12-21', '09:00', '14:30', 30, { note: 'x', poste: 'chaud' }));
  const f = ligneInstantane({ id: 's1', userId: 'u1', date: '2026-12-21', debut: '09:00', fin: '14:30', pause: 30, note: 'y' });
  assert.deepEqual(b, { id: 's1', user_id: 'u1', date: '2026-12-21', debut: '09:00', fin: '14:30', pause: 30 });
  assert.deepEqual(f, b);
  assert.equal(ligneInstantane({ id: 1, user_id: 'u', date: '2026-12-21', debut: '09:00:00', fin: '10:00:00', pause: null }).pause, 0);
});

test('instantaneSemaine : du lundi au dimanche inclus, trié comme la base', () => {
  const horaires = [
    base('s9', 'u2', '2026-12-27', '18:00', '23:00'), // dimanche : dedans
    base('s0', 'u1', '2026-12-20', '09:00', '12:00'), // dimanche d'avant : dehors
    base('s8', 'u1', '2026-12-28', '09:00', '12:00'), // lundi d'après : dehors
    base('s2', 'u2', '2026-12-21', '09:00', '12:00'),
    base('s1', 'u1', '2026-12-21', '09:00', '12:00'),
    base('s3', 'u1', '2026-12-21', '07:30', '11:00'),
  ];
  assert.deepEqual(instantaneSemaine(horaires, '2026-12-21').map((l) => l.id), ['s3', 's1', 's2', 's9']);
  assert.deepEqual(instantaneSemaine([], '2026-12-21'), []);
});

test('ecartsInstantanes : ajouté, modifié, retiré ; la note ne compte pas', () => {
  const avant = [
    base('a', 'u1', '2026-12-21', '09:00', '14:00'),
    base('b', 'u2', '2026-12-22', '09:00', '14:00'),
    base('c', 'u3', '2026-12-23', '09:00', '14:00'),
    base('d', 'u4', '2026-12-24', '09:00', '14:00', 0, { note: 'avant' }),
  ];
  const apres = [
    base('a', 'u1', '2026-12-21', '09:00', '15:00'), // fin changée
    base('c', 'u3', '2026-12-23', '09:00', '14:00'), // identique
    base('d', 'u4', '2026-12-24', '09:00', '14:00', 0, { note: 'après' }), // note seule
    base('e', 'u5', '2026-12-25', '10:00', '12:00'), // nouveau
  ];
  assert.deepEqual(ecartsInstantanes(avant, apres), { ajoutes: ['e'], modifies: ['a'], retires: ['b'] });
  assert.equal(nombreEcarts(avant, apres), 3);
  assert.equal(nombreEcarts(apres, apres), 0);
  assert.deepEqual(ecartsInstantanes([], apres).ajoutes, ['a', 'c', 'd', 'e']);
});

test('ecartsInstantanes : la pause, la date et la personne comptent', () => {
  const avant = [base('a', 'u1', '2026-12-21', '09:00', '14:00', 0)];
  assert.deepEqual(ecartsInstantanes(avant, [base('a', 'u1', '2026-12-21', '09:00', '14:00', 30)]).modifies, ['a']);
  assert.deepEqual(ecartsInstantanes(avant, [base('a', 'u1', '2026-12-22', '09:00', '14:00', 0)]).modifies, ['a']);
  assert.deepEqual(ecartsInstantanes(avant, [base('a', 'u2', '2026-12-21', '09:00', '14:00', 0)]).modifies, ['a']);
});

test('destinatairesPublication : première publication, toute personne de la semaine', () => {
  const apres = [
    base('a', 'u2', '2026-12-21', '09:00', '14:00'),
    base('b', 'u1', '2026-12-22', '09:00', '14:00'),
    base('c', 'u2', '2026-12-23', '09:00', '14:00'),
  ];
  assert.deepEqual(destinatairesPublication(1, [], apres), ['u1', 'u2']);
  assert.deepEqual(destinatairesPublication(1, [], []), []);
});

test('destinatairesPublication : annonce, seulement les personnes concernées', () => {
  const avant = [
    base('a', 'u1', '2026-12-21', '09:00', '14:00'),
    base('b', 'u2', '2026-12-22', '09:00', '14:00'),
    base('c', 'u3', '2026-12-23', '09:00', '14:00'),
    base('d', 'u4', '2026-12-24', '09:00', '14:00'),
  ];
  const apres = [
    base('a', 'u1', '2026-12-21', '09:00', '14:00'), // inchangé : u1 non prévenu
    base('c', 'u6', '2026-12-23', '09:00', '14:00'), // passe de u3 à u6 : les deux
    base('d', 'u4', '2026-12-24', '10:00', '14:00'), // modifié : u4
    base('e', 'u5', '2026-12-25', '10:00', '12:00'), // ajouté : u5
  ]; // b retiré : u2
  assert.deepEqual(destinatairesPublication(2, avant, apres), ['u2', 'u3', 'u4', 'u5', 'u6']);
  assert.deepEqual(destinatairesPublication(3, apres, apres), []);
});

test('semaineEnLettres, lundiDe, ajouterJours', () => {
  assert.equal(semaineEnLettres('2026-12-21'), '21 décembre');
  assert.equal(semaineEnLettres('2027-03-01'), '1er mars');
  assert.equal(semaineEnLettres('2027-02-08'), '8 février');
  assert.equal(lundiDe('2026-12-24'), '2026-12-21'); // jeudi
  assert.equal(lundiDe('2026-12-27'), '2026-12-21'); // dimanche
  assert.equal(lundiDe('2026-12-21'), '2026-12-21'); // lundi
  assert.equal(lundiDe('2027-01-01'), '2026-12-28'); // vendredi, année suivante
  assert.equal(ajouterJours('2026-12-28', 6), '2027-01-03');
});

test('messagePublication : textes, lien et étiquette', () => {
  const p1 = messagePublication({ etablissement_id: 'etab-1786798223541', semaine: '2026-12-21', numero: 1 }, 'Hermitage ');
  assert.equal(p1.titre, 'Planning publié');
  assert.equal(p1.corps, 'Votre horaire de la semaine du 21 décembre est en ligne.\nHermitage');
  assert.equal(p1.url, '/?page=planning&etab=etab-1786798223541');
  assert.equal(p1.tag, 'planning-1786798223541-20261221');
  assert.ok(p1.tag.length <= 32);
  assert.equal(sujetPush(p1.tag), p1.tag);

  const p2 = messagePublication({ etablissement_id: 'etab-2', semaine: '2027-03-01', numero: 2 }, 'Woodland Village');
  assert.equal(p2.titre, 'Horaire modifié');
  assert.equal(p2.corps, 'Votre horaire de la semaine du 1er mars a changé.\nWoodland Village');
  assert.equal(p2.tag, 'planning-2-20270301');
  assert.equal(messagePublication({ etablissement_id: 'etab-2', semaine: '2027-03-01', numero: 1 }, null).corps,
    'Votre horaire de la semaine du 1er mars est en ligne.');
  const interdits = new RegExp(`[${String.fromCharCode(0x2013, 0x2014, 0xb7)}]`);
  for (const m of [p1, p2]) assert.doesNotMatch(m.titre + m.corps, interdits);
});

// ── Déroulé de l'envoi, sur une base simulée ──────────────────────────────
function baseSimulee(publications, etablissements) {
  const tables = { planning_publications: publications, etablissements };
  const ecritures = [];
  const from = (table) => {
    const q = { table, op: 'select', valeurs: null, filtres: [], retour: false };
    const lignes = () => tables[table].filter((l) => q.filtres.every(([c, v]) => l[c] === v));
    const executer = () => {
      if (q.op === 'update') {
        const touchees = lignes();
        for (const l of touchees) Object.assign(l, q.valeurs);
        ecritures.push({ table, valeurs: { ...q.valeurs }, n: touchees.length });
        return { data: q.retour ? touchees.map((l) => ({ ...l })) : null, error: null };
      }
      return { data: lignes().map((l) => ({ ...l })), error: null };
    };
    const api = {
      update(v) { q.op = 'update'; q.valeurs = v; return api; },
      select() { if (q.op === 'update') q.retour = true; return api; },
      eq(c, v) { q.filtres.push([c, v]); return api; },
      maybeSingle() { const r = executer(); return Promise.resolve({ data: r.data[0] || null, error: null }); },
      then(ok, ko) { return Promise.resolve(executer()).then(ok, ko); },
    };
    return api;
  };
  return { sb: { from }, ecritures };
}

const appareil = (id, user_id) => ({ id, user_id, endpoint: `https://push/${id}`, p256dh: 'k', auth: 'a' });

test('traiterPublication : une seule prise, envoi aux seuls destinataires abonnés, solde', async () => {
  const pub = {
    id: 'p1', etablissement_id: 'etab-2', semaine: '2026-12-21', numero: 2,
    destinataires: ['u1', 'u3'], push_etat: 'a_envoyer', push_at: null,
  };
  const { sb } = baseSimulee([pub], [{ id: 'etab-2', nom: 'Woodland Village' }]);
  const tous = [appareil('d1', 'u1'), appareil('d2', 'u2'), appareil('d3', 'u3'), appareil('d4', 'u3')];
  const envois = [];
  const deps = {
    sb,
    abonnes: async (etabId, garde) => {
      assert.equal(etabId, 'etab-2');
      return tous.filter((a) => garde({ id: a.user_id }));
    },
    envoyer: async (appareils, message) => { envois.push({ appareils, message }); return { envoyes: appareils.length, echecs: 0, expires: 0 }; },
  };

  const r1 = await traiterPublication(deps, 'p1');
  assert.equal(r1.pris, true);
  assert.equal(r1.envoyes, 3);
  assert.equal(r1.personnes, 2);
  assert.equal(envois.length, 1);
  assert.deepEqual(envois[0].appareils.map((a) => a.id), ['d1', 'd3', 'd4']);
  assert.equal(envois[0].message.titre, 'Horaire modifié');
  assert.equal(envois[0].message.corps, 'Votre horaire de la semaine du 21 décembre a changé.\nWoodland Village');
  assert.equal(pub.push_etat, 'envoye');

  const r2 = await traiterPublication(deps, 'p1');
  assert.deepEqual(r2, { pris: false });
  assert.equal(envois.length, 1);
});

test('traiterPublication : sans appareil abonné, aucun envoi et solde sans_envoi', async () => {
  const pub = { id: 'p2', etablissement_id: 'etab-2', semaine: '2026-12-21', numero: 1, destinataires: ['u9'], push_etat: 'a_envoyer' };
  const { sb } = baseSimulee([pub], [{ id: 'etab-2', nom: 'Woodland Village' }]);
  let appels = 0;
  const r = await traiterPublication({
    sb,
    abonnes: async (_e, garde) => [appareil('d1', 'u1')].filter((a) => garde({ id: a.user_id })),
    envoyer: async () => { appels++; return { envoyes: 1, echecs: 0, expires: 0 }; },
  }, 'p2');
  assert.equal(r.pris, true);
  assert.equal(r.envoyes, 0);
  assert.equal(appels, 0);
  assert.equal(pub.push_etat, 'sans_envoi');
});

test('traiterPublication : destinataires vides, ni lecture des abonnés ni envoi', async () => {
  const pub = { id: 'p3', etablissement_id: 'etab-2', semaine: '2026-12-21', numero: 1, destinataires: [], push_etat: 'a_envoyer' };
  const { sb } = baseSimulee([pub], []);
  const r = await traiterPublication({
    sb,
    abonnes: async () => { throw new Error('ne doit pas être appelé'); },
    envoyer: async () => { throw new Error('ne doit pas être appelé'); },
  }, 'p3');
  assert.equal(r.pris, true);
  assert.equal(pub.push_etat, 'sans_envoi');
});

test('traiterPublication : envoi refusé partout, solde sans_envoi', async () => {
  const pub = { id: 'p4', etablissement_id: 'etab-2', semaine: '2026-12-21', numero: 1, destinataires: ['u1'], push_etat: 'a_envoyer' };
  const { sb } = baseSimulee([pub], []);
  const r = await traiterPublication({
    sb,
    abonnes: async () => [appareil('d1', 'u1')],
    envoyer: async () => ({ envoyes: 0, echecs: 1, expires: 0 }),
  }, 'p4');
  assert.equal(r.echecs, 1);
  assert.equal(pub.push_etat, 'sans_envoi');
});
