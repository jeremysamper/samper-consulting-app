// Essais de la migration 20261205_rh_remplacement sur la BASE LOCALE seulement
// (pile samper-hi-local, devenv de la branche hi-b1qa, base G1G2 : origin/main
// et M1 à M5). Jamais sur la production : le script refuse de partir sans le
// conteneur local et son marqueur devenv.identite.
//
//   node --test supabase/essais/rh-remplacement/essai-local.test.mjs
//
// Prérequis : base locale réservée (verrou.mjs), migration appliquée. Les
// horaires d'essai portent le préfixe rhr1- et des dates à J+30 et au-delà ;
// tout ce que l'essai écrit est retiré à la fin (horaires, demandes,
// messages, absence, contrat, réglage de la maison).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';

const CONTENEUR = 'supabase_db_samper-hi-local';
const ALPHA = 'etab-alpha';
const BETA = 'etab-beta';
const P = (n) => `00000000-0000-4000-8000-0000000000${n}`;
const CHEF = P('11');        // resp.cuisine@alpha.test, groupe Cuisine
const ABSENT = P('12');      // cuisinier@alpha.test
const CUISINIERE_B = P('13');
const DESACTIVE = P('17');
const SERVEUR = P('14');
const PATRON_BETA = P('20');
const PATRON_ALPHA = P('10');
const GOUVERNANTE_BETA = P('24');
const SANS_COMPTE_BETA = '00000000-0000-4000-8000-000000000101';

const NL = String.fromCharCode(10);

function psqlBrut(sql) {
  return execFileSync('docker', ['exec', '-i', CONTENEUR, 'psql', '-U', 'postgres', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-tA'], {
    input: '\\set VERBOSITY verbose' + NL + sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
}

const enPersona = (uid, sql) => [
  'begin;',
  `select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);`,
  'set local role authenticated;',
  sql,
  'commit;',
].join(NL);

// Rend { ok, sortie } ou { ok: false, code, message }.
function sous(uid, sql) {
  try {
    const sortie = psqlBrut(enPersona(uid, sql));
    return { ok: true, sortie: sortie.split(NL).filter((l) => l && !/^set_config|^\{"sub"/.test(l) && l !== uid).join(NL) };
  } catch (e) {
    const texte = String(e.stderr || e.message);
    const m = /ERROR:\s+([0-9A-Z]{5}):\s+(.*)/.exec(texte);
    return { ok: false, code: m ? m[1] : null, message: m ? m[2] : texte };
  }
}

const valeur = (uid, sql) => {
  const r = sous(uid, sql);
  if (!r.ok) throw new Error(`${r.code} ${r.message}`);
  // set_config rend une ligne (les claims) : la dernière ligne est le résultat.
  const lignes = r.sortie.split(NL).filter(Boolean);
  return lignes[lignes.length - 1];
};

const jour = (n) => psqlBrut(`select ((now() at time zone 'Europe/Zurich')::date + ${n})::text;`);
let J30;
let J29;
let J31;
let debutEssai;

function horaire(id, user, date, debut, fin, etab = ALPHA) {
  psqlBrut(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, poste)
            values ('${id}', '${etab}', '${user}', '${date}', '${debut}', '${fin}', 0, 'Essai RH-R1');`);
}

function nettoyer() {
  psqlBrut(`
    delete from public.remplacement_demandes where shift_id like 'rhr1-%' or poste = 'Essai RH-R1';
    delete from public.private_messages where created_at >= '${debutEssai}' and (message like 'Pouvez-vous remplacer%' or message like 'Je ne peux pas remplacer%'
      or message like 'J''accepte de remplacer%' or message like 'Le remplacement % est pourvu.%' or message like 'C''est validé%'
      or message like 'Votre service % est repris par%' or message like 'La demande de remplacement%');
    delete from public.shifts where id like 'rhr1-%';
    delete from public.absences where id like 'rhr1-%';
    delete from public.contrats_travail where id like 'rhr1-%';
    update public.profiles set actif = true where id = '${CUISINIERE_B}';
    update public.etablissements set modules_actifs = null where id in ('${ALPHA}', '${BETA}');
  `);
}

before(() => {
  const marqueur = psqlBrut("select valeur from devenv.identite where cle = 'projet';");
  assert.equal(marqueur, 'samper-hi-local', 'base locale samper-hi-local attendue : refus');
  assert.equal(psqlBrut("select count(*) from pg_proc where proname = 'remplacement_proposer';"), '1', 'migration RH-R1 non appliquée');
  debutEssai = psqlBrut('select now()::text;');
  J29 = jour(29);
  J30 = jour(30);
  J31 = jour(31);
  nettoyer();
  psqlBrut(`update public.etablissements set modules_actifs = array['remplacements'] where id = '${ALPHA}';`);
});

after(() => nettoyer());

const candidats = (uid, shift) => sous(uid, `select public.remplacement_candidats('${shift}');`);
const json = (r) => JSON.parse(r.sortie.split(NL).filter(Boolean).pop());
const candidat = (res, id) => res.candidats.find((c) => c.candidat_id === id);

test('un chef liste les candidats avec leurs raisons ; un salarié est refusé', () => {
  horaire('rhr1-a', ABSENT, J30, '09:00', '15:00');
  const r = candidats(CHEF, 'rhr1-a');
  assert.ok(r.ok, r.message);
  const res = json(r);
  assert.equal(res.shift.absent_id, ABSENT);
  const chef = candidat(res, CHEF);
  assert.ok(chef && chef.eligible, 'le chef, même groupe et libre, est candidat');
  assert.deepEqual(chef.raisons.map((x) => x.code), ['meme_groupe', 'libre', 'repos_ok', 'heures']);
  assert.equal(chef.raisons[0].groupe, 'Cuisine');
  assert.ok(!res.candidats.some((c) => c.candidat_id === ABSENT), 'la personne absente n\'est pas candidate');
  assert.ok(!res.candidats.some((c) => c.candidat_id === SERVEUR), 'un autre groupe n\'est pas listé');

  const refus = candidats(SERVEUR, 'rhr1-a');
  assert.equal(refus.ok, false);
  assert.equal(refus.code, '42501');
  const refusAbsent = candidats(ABSENT, 'rhr1-a');
  assert.equal(refusAbsent.code, '42501');
});

test('une autre maison ne voit rien et ne peut rien', () => {
  const r = candidats(PATRON_BETA, 'rhr1-a');
  assert.equal(r.code, '42501');
  assert.equal(valeur(PATRON_BETA, 'select count(*) from public.remplacement_demandes;'), '0');
  assert.equal(valeur(PATRON_BETA, 'select count(*) from public.remplacement_propositions;'), '0');
  // Maison Bêta sans la clé remplacements : refus même pour son patron.
  horaire('rhr1-beta', P('22'), J30, '09:00', '15:00', BETA);
  const off = candidats(PATRON_BETA, 'rhr1-beta');
  assert.equal(off.code, '42501');
  assert.match(off.message, /pas activé/);
  // La gouvernante de Bêta, chef du planning, une fois la clé posée : liste rendue.
  psqlBrut(`update public.etablissements set modules_actifs = array['remplacements'] where id = '${BETA}';`);
  const on = candidats(GOUVERNANTE_BETA, 'rhr1-beta');
  assert.ok(on.ok, on.message);
  // Compte sans connexion : écarté avec sa raison (même rôle, sans groupe dans Bêta).
  psqlBrut(`update public.etablissements set modules_actifs = null where id = '${BETA}';`);
});

test('un compte désactivé est exclu, une absence et un compte sans connexion écartent', () => {
  horaire('rhr1-b', ABSENT, J30, '16:00', '22:00');
  psqlBrut(`insert into public.absences (id, etablissement_id, user_id, motif, date_debut, date_fin, statut)
            values ('rhr1-abs', '${ALPHA}', '${CUISINIERE_B}', 'conge', '${J30}', '${J30}', 'acceptee');`);
  const res = json(candidats(CHEF, 'rhr1-b'));
  assert.ok(!res.candidats.some((c) => c.candidat_id === DESACTIVE), 'compte désactivé absent de la liste');
  const b = candidat(res, CUISINIERE_B);
  assert.equal(b.eligible, false);
  assert.deepEqual(b.blocages.map((x) => x.code), ['absence']);
  psqlBrut("delete from public.absences where id = 'rhr1-abs';");
});

test('chevauchement exclu, service coupé permis', () => {
  horaire('rhr1-c', ABSENT, J30, '18:00', '23:00');
  horaire('rhr1-c-chef', CHEF, J30, '20:00', '23:30');
  horaire('rhr1-c-b', CUISINIERE_B, J30, '10:00', '14:00');
  const res = json(candidats(CHEF, 'rhr1-c'));
  const chef = candidat(res, CHEF);
  assert.equal(chef.eligible, false);
  assert.equal(chef.blocages[0].code, 'chevauchement');
  assert.deepEqual(chef.blocages[0].horaires, [{ debut: '20:00', fin: '23:30' }]);
  const b = candidat(res, CUISINIERE_B);
  assert.ok(b.eligible, 'midi et soir du même jour : service coupé permis');
});

test('repos de 11 h avant et après', () => {
  horaire('rhr1-d', ABSENT, jour(40), '08:00', '14:00');
  horaire('rhr1-d-veille', CHEF, jour(39), '15:00', '23:00');
  horaire('rhr1-d-lendemain', CUISINIERE_B, jour(41), '00:30', '06:00');
  horaire('rhr1-d-avant-b', CUISINIERE_B, jour(39), '10:00', '20:00');
  const res = json(candidats(CHEF, 'rhr1-d'));
  const chef = candidat(res, CHEF);
  assert.equal(chef.eligible, false);
  assert.deepEqual(chef.blocages, [{ code: 'repos_avant', heures: 9 }]);
  const b = candidat(res, CUISINIERE_B);
  assert.equal(b.eligible, false);
  assert.deepEqual(b.blocages.map((x) => x.code), ['repos_apres']);
  assert.equal(b.blocages[0].heures, 10.5);
});

test('heures du contrat dépassées : avertissement, jamais blocage', () => {
  horaire('rhr1-e', ABSENT, jour(50), '09:00', '17:00');
  psqlBrut(`insert into public.contrats_travail (id, etablissement_id, profile_id, taux, heures_semaine, debut, fin)
            values ('rhr1-ctr', '${ALPHA}', '${CUISINIERE_B}', 50, 10, '${jour(49)}', '${jour(55)}');`);
  const res = json(candidats(CHEF, 'rhr1-e'));
  const b = candidat(res, CUISINIERE_B);
  assert.ok(b.eligible);
  assert.equal(Number(b.heures_contrat), 5);
  assert.ok(b.avertissements.some((x) => x.code === 'heures_depassees'));
  psqlBrut("delete from public.contrats_travail where id = 'rhr1-ctr';");
});

test('écritures directes refusées, anon sans droit', () => {
  const ins = sous(CHEF, `insert into public.remplacement_demandes (etablissement_id, absent_id, jour, debut, fin, cree_par)
                          values ('${ALPHA}', '${ABSENT}', '${J30}', '09:00', '10:00', '${CHEF}');`);
  assert.equal(ins.ok, false);
  assert.equal(ins.code, '42501');
  let anon;
  try {
    psqlBrut(`begin; set local role anon; select public.remplacement_candidats('rhr1-a'); commit;`);
  } catch (e) {
    anon = String(e.stderr);
  }
  assert.match(anon || '', /42501|permission denied/);
});

test('proposer : candidat non disponible refusé, envoi à deux, messages internes', () => {
  horaire('rhr1-f', ABSENT, jour(60), '07:00', '12:00');
  horaire('rhr1-f-chef', CHEF, jour(60), '06:00', '08:00');
  const refus = sous(CHEF, `select public.remplacement_proposer('rhr1-f', array['${CHEF}']);`);
  assert.equal(refus.code, '22023');
  psqlBrut("delete from public.shifts where id = 'rhr1-f-chef';");
  const salarie = sous(ABSENT, `select public.remplacement_proposer('rhr1-f', array['${CUISINIERE_B}']);`);
  assert.equal(salarie.code, '42501');
  const id = valeur(CHEF, `select public.remplacement_proposer('rhr1-f', array['${CHEF}', '${CUISINIERE_B}'], 'Merci');`);
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(psqlBrut(`select count(*) from public.remplacement_propositions where demande_id = '${id}';`), '2');
  // Le chef ne s'écrit pas à lui-même : un seul message, pour la cuisinière B.
  assert.equal(psqlBrut(`select count(*) from public.private_messages where created_at >= '${debutEssai}' and sender_id = '${CHEF}' and recipient_id = '${CUISINIERE_B}' and message like 'Pouvez-vous remplacer%Merci';`), '1');
  // La personne sollicitée lit sa proposition et la demande ; un collègue non sollicité, rien.
  assert.equal(valeur(CUISINIERE_B, `select count(*) from public.remplacement_propositions where demande_id = '${id}';`), '1');
  assert.equal(valeur(CUISINIERE_B, `select count(*) from public.remplacement_demandes where id = '${id}';`), '1');
  assert.equal(valeur(SERVEUR, `select count(*) from public.remplacement_demandes where id = '${id}';`), '0');
  assert.equal(valeur(PATRON_ALPHA, `select count(*) from public.remplacement_propositions where demande_id = '${id}';`), '2');
});

function enFond(uid, sql, attente) {
  return new Promise((resoudre) => {
    const debut = Date.now();
    const p = spawn('docker', ['exec', '-i', CONTENEUR, 'psql', '-U', 'postgres', '-X', '-q', '-tA'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let err = '';
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', () => resoudre({ ms: Date.now() - debut, err, out }));
    p.stdin.end('\\set VERBOSITY verbose' + NL + enPersona(uid, sql + (attente ? NL + `select pg_sleep(${attente});` : '')));
  });
}

test('deux acceptations simultanées : une seule gagne, la seconde a attendu le verrou', async () => {
  const id = psqlBrut("select id from public.remplacement_demandes where shift_id = 'rhr1-f';");
  const pChef = psqlBrut(`select id from public.remplacement_propositions where demande_id = '${id}' and candidat_id = '${CHEF}';`);
  const pB = psqlBrut(`select id from public.remplacement_propositions where demande_id = '${id}' and candidat_id = '${CUISINIERE_B}';`);
  // A accepte et garde sa transaction ouverte 3 s ; B accepte pendant ce temps.
  const a = enFond(CUISINIERE_B, `select public.remplacement_repondre('${pB}', true);`, 3);
  await new Promise((r) => setTimeout(r, 800));
  const b = await enFond(CHEF, `select public.remplacement_repondre('${pChef}', true);`, 0);
  const ra = await a;
  assert.equal(ra.err.includes('ERROR'), false, ra.err);
  assert.match(b.err, /22023: Ce remplacement est déjà pourvu/);
  assert.ok(b.ms > 1500, `B devait attendre la fin de A (${b.ms} ms)`);
  assert.equal(psqlBrut(`select statut || '|' || remplacant_id from public.remplacement_demandes where id = '${id}';`), `acceptee|${CUISINIERE_B}`);
  assert.equal(psqlBrut(`select string_agg(statut, ',' order by statut) from public.remplacement_propositions where demande_id = '${id}';`), 'acceptee,fermee');
  assert.equal(psqlBrut(`select count(*) from public.private_messages where created_at >= '${debutEssai}' and sender_id = '${CUISINIERE_B}' and recipient_id = '${CHEF}' and message like 'J''accepte de remplacer%';`), '1');
});

test('valider : salarié refusé, chef réattribue l\'horaire et garde la personne d\'origine', () => {
  const id = psqlBrut("select id from public.remplacement_demandes where shift_id = 'rhr1-f';");
  const refus = sous(CUISINIERE_B, `select public.remplacement_valider('${id}');`);
  assert.equal(refus.code, '42501');
  const ok = sous(PATRON_ALPHA, `select public.remplacement_valider('${id}');`);
  assert.ok(ok.ok, ok.message);
  assert.equal(psqlBrut("select user_id from public.shifts where id = 'rhr1-f';"), CUISINIERE_B);
  assert.equal(psqlBrut(`select statut || '|' || absent_id || '|' || valide_par from public.remplacement_demandes where id = '${id}';`), `validee|${ABSENT}|${PATRON_ALPHA}`);
  assert.equal(psqlBrut(`select count(*) from public.private_messages where created_at >= '${debutEssai}' and sender_id = '${PATRON_ALPHA}' and recipient_id in ('${CUISINIERE_B}', '${ABSENT}');`), '2');
  const encore = sous(PATRON_ALPHA, `select public.remplacement_annuler('${id}');`);
  assert.equal(encore.code, '22023');
});

test('annuler avant validation ; répondre ensuite est refusé', () => {
  horaire('rhr1-g', ABSENT, jour(70), '12:00', '14:00');
  const id = valeur(CHEF, `select public.remplacement_proposer('rhr1-g', array['${CUISINIERE_B}']);`);
  const pB = psqlBrut(`select id from public.remplacement_propositions where demande_id = '${id}';`);
  const doublon = sous(CHEF, `select public.remplacement_proposer('rhr1-g', array['${CUISINIERE_B}']);`);
  assert.ok(doublon.ok, 'renvoyer à la même personne ne crée ni doublon ni erreur');
  assert.equal(psqlBrut(`select count(*) from public.remplacement_demandes where shift_id = 'rhr1-g';`), '1');
  assert.ok(sous(CHEF, `select public.remplacement_annuler('${id}');`).ok);
  assert.equal(psqlBrut(`select statut from public.remplacement_demandes where id = '${id}';`), 'annulee');
  assert.equal(psqlBrut(`select statut from public.remplacement_propositions where id = '${pB}';`), 'fermee');
  const tard = sous(CUISINIERE_B, `select public.remplacement_repondre('${pB}', true);`);
  assert.equal(tard.code, '22023');
  assert.match(tard.message, /annulée/);
});

test('refuser, puis un compte désactivé ne peut plus répondre', () => {
  horaire('rhr1-h', ABSENT, jour(80), '15:00', '17:00');
  const id = valeur(CHEF, `select public.remplacement_proposer('rhr1-h', array['${CUISINIERE_B}', '${CHEF}']);`);
  const pChef = psqlBrut(`select id from public.remplacement_propositions where demande_id = '${id}' and candidat_id = '${CHEF}';`);
  const pB = psqlBrut(`select id from public.remplacement_propositions where demande_id = '${id}' and candidat_id = '${CUISINIERE_B}';`);
  assert.equal(valeur(CHEF, `select public.remplacement_repondre('${pChef}', false);`), 'refusee');
  const autre = sous(CHEF, `select public.remplacement_repondre('${pB}', true);`);
  assert.equal(autre.code, '42501', 'on ne répond pas pour un autre');
  psqlBrut(`update public.profiles set actif = false where id = '${CUISINIERE_B}';`);
  const desact = sous(CUISINIERE_B, `select public.remplacement_repondre('${pB}', true);`);
  assert.equal(desact.ok, false);
  assert.equal(desact.code, '42501');
  psqlBrut(`update public.profiles set actif = true where id = '${CUISINIERE_B}';`);
  assert.equal(psqlBrut(`select statut from public.remplacement_demandes where id = '${id}';`), 'ouverte');
});

test('horaire changé après acceptation : validation refusée', () => {
  horaire('rhr1-i', ABSENT, jour(90), '13:00', '16:00');
  const id = valeur(CHEF, `select public.remplacement_proposer('rhr1-i', array['${CUISINIERE_B}']);`);
  const pB = psqlBrut(`select id from public.remplacement_propositions where demande_id = '${id}';`);
  assert.equal(valeur(CUISINIERE_B, `select public.remplacement_repondre('${pB}', true);`), 'acceptee');
  psqlBrut("update public.shifts set debut = '13:30' where id = 'rhr1-i';");
  const r = sous(CHEF, `select public.remplacement_valider('${id}');`);
  assert.equal(r.code, '22023');
  assert.match(r.message, /changé/);
  assert.equal(psqlBrut("select user_id from public.shifts where id = 'rhr1-i';"), ABSENT);
});

test('compte sans connexion écarté (Bêta, même rôle)', () => {
  psqlBrut(`update public.etablissements set modules_actifs = array['remplacements'] where id = '${BETA}';`);
  horaire('rhr1-j', P('23'), J30, '07:00', '15:00', BETA);
  const res = json(candidats(PATRON_BETA, 'rhr1-j'));
  const sansCompte = candidat(res, SANS_COMPTE_BETA);
  assert.ok(sansCompte, 'le collègue réceptionniste sans compte est listé');
  assert.equal(sansCompte.eligible, false);
  assert.equal(sansCompte.blocages[0].code, 'sans_compte');
  assert.deepEqual(sansCompte.raisons[0], { code: 'meme_role' });
});

test('vitrine : avancer ou effacer un horaire sous replica ne casse rien ; suppression ordinaire, la demande garde le créneau', () => {
  horaire('rhr1-k', ABSENT, jour(100), '09:00', '12:00');
  horaire('rhr1-l', ABSENT, jour(103), '09:00', '12:00');
  const k = valeur(CHEF, `select public.remplacement_proposer('rhr1-k', array['${CUISINIERE_B}']);`);
  const l = valeur(CHEF, `select public.remplacement_proposer('rhr1-l', array['${CUISINIERE_B}']);`);
  // Geste de vitrine.avancer puis de vitrine.effacer : session_replication_role = replica.
  psqlBrut(`begin; set local session_replication_role = replica;
            update public.shifts set date = date + 1 where id = 'rhr1-k';
            delete from public.shifts where id = 'rhr1-k'; commit;`);
  assert.equal(psqlBrut(`select statut || '|' || jour from public.remplacement_demandes where id = '${k}';`), `ouverte|${jour(100)}`);
  // Suppression ordinaire par le planning : la clé passe à NULL, l'historique reste.
  psqlBrut("delete from public.shifts where id = 'rhr1-l';");
  assert.equal(psqlBrut(`select coalesce(shift_id, 'null') || '|' || absent_id || '|' || jour from public.remplacement_demandes where id = '${l}';`), `null|${ABSENT}|${jour(103)}`);
  const pB = psqlBrut(`select id from public.remplacement_propositions where demande_id = '${l}';`);
  const r = sous(CUISINIERE_B, `select public.remplacement_repondre('${pB}', true);`);
  assert.equal(r.code, '22023');
  assert.match(r.message, /changé/);
  psqlBrut(`delete from public.remplacement_demandes where id in ('${k}', '${l}');`);
});
