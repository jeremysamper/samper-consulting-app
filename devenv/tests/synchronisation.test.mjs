// Synchronisation du schéma (lot P0-B1-E2) : manifeste, refus fermés par défaut,
// mode plan, verrou, état d'échec, comparaison attribuée, protections après
// reconstruction.
//
// Les refus se testent sur un manifeste et une séquence fabriqués dans un
// dossier temporaire, avec des sources injectées : jamais la séquence réelle,
// le verrou réel du poste ni l'état réel de la synchronisation. Le dernier
// groupe lit la base locale reconstruite (lecture seule).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  chargerManifeste, verifierSources, planifier, empreinte, controlerContenu, versionsAttendues,
  effetsStatiques, RefusManifeste,
} from '../scripts/manifeste.mjs';
import { planifierSynchronisation, ecrireCopies, ecrireEtat, verifierEtat, RefusSynchro } from '../scripts/synchroniser.mjs';
import { decouper, attribuer, correspond, verifierSnapshot, comparerTextes } from '../scripts/comparer-schema.mjs';
import { prendre, fichierVerrou } from '../scripts/verrou.mjs';
import { REF_PROD } from '../scripts/garde-local.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(RACINE, 'devenv', 'scripts', 'synchroniser.mjs');
const DOSSIER_REEL = path.join(RACINE, 'devenv', 'supabase', 'migrations');

const PRIV = '-- droits par défaut\n';
const SNAP = '-- snapshot\ncreate table public.t (id int);\n';
const PROT = '-- protection\n';
const MIG_A = 'alter table public.t add column if not exists a int;\n';
const MIG_B = 'create index if not exists idx_t_a on public.t(a);\n';

function entree(id, texte, numero, extra = {}) {
  return {
    id,
    source: { chemin: `supabase/migrations/${id}.sql` },
    sha256: empreinte(texte),
    sha256Local: empreinte(texte),
    fichierLocal: `202612021${String(numero).padStart(5, '0')}_app_${id}.sql`,
    dependances: [],
    adaptations: [],
    inspection: { statut: 'approuvee' },
    production: { statut: 'inconnue' },
    effets: effetsStatiques(texte),
    ...extra,
  };
}

/** Manifeste, séquence et sources fabriqués dans un dossier temporaire. */
function fabriquer(modifier = () => {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'samper-synchro-'));
  const dossier = path.join(d, 'migrations');
  fs.mkdirSync(dossier);
  fs.writeFileSync(path.join(dossier, '20261201000000_privileges.sql'), PRIV);
  fs.writeFileSync(path.join(dossier, '20261202000000_schema_reference.sql'), SNAP);
  fs.writeFileSync(path.join(dossier, '20261203000000_protection.sql'), PROT);
  const sources = new Map([['supabase/migrations/20261210_a.sql', MIG_A], ['supabase/migrations/20261211_b.sql', MIG_B]]);
  const manifeste = {
    manifestVersion: 1,
    snapshot: { date: '2026-12-02', fichiers: [{ fichier: '20261202000000_schema_reference.sql', sha256: empreinte(SNAP) }] },
    target: { gitRef: 'essai', gitCommit: 'a'.repeat(40), productionVerification: 'non-verifiee' },
    migrations: [entree('20261210_a', MIG_A, 1), entree('20261211_b', MIG_B, 2, { dependances: ['20261210_a'] })],
    sandboxOverlays: [
      { fichier: '20261201000000_privileges.sql', sha256: empreinte(PRIV), position: 'avant-snapshot' },
      { fichier: '20261203000000_protection.sql', sha256: empreinte(PROT), position: 'apres-migrations' },
    ],
  };
  modifier({ manifeste, sources, dossier });
  const fichier = path.join(d, 'manifeste.json');
  fs.writeFileSync(fichier, JSON.stringify(manifeste, null, 2));
  const lire = (commit, chemin) => {
    if (!sources.has(chemin)) throw new RefusManifeste(`${chemin} absent du commit cible.`);
    return { texte: sources.get(chemin), blob: null };
  };
  return { d, dossier, fichier, lire, nettoyer: () => fs.rmSync(d, { recursive: true, force: true }) };
}

const lister = (dossier) => fs.readdirSync(dossier).sort().join(' ');

test('synchronisation : le plan liste la séquence sans rien écrire ; les copies écrites, la séquence est conforme', () => {
  const f = fabriquer();
  try {
    const avant = lister(f.dossier);
    const { etapes, sources, manifeste } = planifierSynchronisation({ fichier: f.fichier, dossier: f.dossier, lire: f.lire });
    assert.equal(lister(f.dossier), avant, 'le plan a écrit dans la séquence');
    assert.deepEqual(etapes.map((e) => `${e.nature}:${e.etat}`), ['protection:conforme', 'snapshot:conforme', 'migration:a-ecrire', 'migration:a-ecrire', 'protection:conforme']);
    assert.throws(() => planifier(manifeste, { dossier: f.dossier, exigerComplet: true }), /copie locale absente/);
    assert.equal(ecrireCopies({ etapes, sources, dossier: f.dossier }).length, 2);
    assert.ok(planifier(manifeste, { dossier: f.dossier, exigerComplet: true }).every((e) => e.etat === 'conforme'));
    assert.deepEqual(versionsAttendues(manifeste), ['20261201000000', '20261202000000', '20261202100001', '20261202100002', '20261203000000']);
  } finally { f.nettoyer(); }
});

test('synchronisation : une migration hors manifeste dans la séquence est refusée', () => {
  const f = fabriquer();
  try {
    fs.writeFileSync(path.join(f.dossier, '20261202100009_app_inconnue.sql'), 'select 1;\n');
    assert.throws(() => planifierSynchronisation({ fichier: f.fichier, dossier: f.dossier, lire: f.lire }), /migration hors manifeste/);
  } finally { f.nettoyer(); }
});

test('synchronisation : une empreinte modifiée est refusée (source, copie locale, snapshot)', () => {
  const source = fabriquer(({ sources }) => sources.set('supabase/migrations/20261210_a.sql', MIG_A + '-- ajout\n'));
  try {
    assert.throws(() => planifierSynchronisation({ fichier: source.fichier, dossier: source.dossier, lire: source.lire }), /empreinte modifiée pour 20261210_a/);
  } finally { source.nettoyer(); }
  const copie = fabriquer();
  try {
    const p = planifierSynchronisation({ fichier: copie.fichier, dossier: copie.dossier, lire: copie.lire });
    ecrireCopies({ ...p, dossier: copie.dossier });
    fs.appendFileSync(path.join(copie.dossier, '20261202100001_app_20261210_a.sql'), 'drop table public.t;\n');
    assert.throws(() => planifier(p.manifeste, { dossier: copie.dossier }), /empreinte modifiée pour 20261202100001_app_20261210_a\.sql/);
  } finally { copie.nettoyer(); }
  const snap = fabriquer(({ dossier }) => fs.appendFileSync(path.join(dossier, '20261202000000_schema_reference.sql'), '-- retouche\n'));
  try {
    assert.throws(() => planifierSynchronisation({ fichier: snap.fichier, dossier: snap.dossier, lire: snap.lire }), /empreinte modifiée pour 20261202000000_schema_reference\.sql/);
  } finally { snap.nettoyer(); }
  const crlf = fabriquer(({ dossier }) => fs.writeFileSync(path.join(dossier, '20261202000000_schema_reference.sql'), SNAP.replace(/\n/g, '\r\n')));
  try {
    assert.doesNotThrow(() => planifierSynchronisation({ fichier: crlf.fichier, dossier: crlf.dossier, lire: crlf.lire }), 'une extraction en CRLF change l\'empreinte');
  } finally { crlf.nettoyer(); }
});

test('synchronisation : un fichier de retour arrière est refusé, au manifeste comme dans la séquence', () => {
  const auManifeste = fabriquer(({ manifeste }) => { manifeste.migrations[0].source.chemin = 'supabase/migrations/20261210_a.rollback.sql'; });
  try {
    assert.throws(() => chargerManifeste(auManifeste.fichier), /retour arrière refusé/);
  } finally { auManifeste.nettoyer(); }
  const dansSequence = fabriquer(({ dossier }) => fs.writeFileSync(path.join(dossier, '20261202100001_app_x.rollback.sql'), 'drop table public.t;\n'));
  try {
    assert.throws(() => planifierSynchronisation({ fichier: dansSequence.fichier, dossier: dansSequence.dossier, lire: dansSequence.lire }), /retour arrière dans la séquence locale/);
  } finally { dansSequence.nettoyer(); }
});

test('synchronisation : source hors de supabase/migrations/, migration non approuvée, dépendance manquante, ordre faux : refus', () => {
  for (const [modifier, attendu] of [
    [({ manifeste }) => { manifeste.migrations[0].source.chemin = 'supabase/essais/20261210_a.sql'; }, /seules les migrations de supabase\/migrations\//],
    [({ manifeste }) => { manifeste.migrations[0].source.chemin = 'supabase/migrations/data-20261210-x/01-apply.sql'; }, /seules les migrations de supabase\/migrations\//],
    [({ manifeste }) => { manifeste.migrations[1].inspection.statut = 'a-inspecter'; }, /n'est pas approuvée/],
    [({ manifeste }) => { manifeste.migrations.reverse(); }, /dépendance manquante pour 20261211_b/],
    [({ manifeste }) => { manifeste.migrations[1].dependances = ['20261299_absente']; }, /dépendance manquante/],
    [({ manifeste }) => { manifeste.migrations[1].fichierLocal = '20261204000000_app_20261211_b.sql'; }, /ordre des noms incohérent/],
    [({ manifeste }) => { manifeste.target.gitCommit = 'main'; }, /identifiant de commit complet/],
  ]) {
    const f = fabriquer(modifier);
    try {
      assert.throws(() => planifierSynchronisation({ fichier: f.fichier, dossier: f.dossier, lire: f.lire }), attendu);
    } finally { f.nettoyer(); }
  }
});

test('synchronisation : un statut de production « appliquee » porte sa preuve et ses limites, sans plus', () => {
  const preuve = { statut: 'appliquee', verification: 'catalogue-production-lecture-seule', verifiedOn: '2026-12-03', preuves: ['version relevée'], deploymentOrderVerified: false };
  const bon = fabriquer(({ manifeste }) => { manifeste.migrations[0].production = { ...preuve }; manifeste.migrations[1].production = { statut: 'non-appliquee' }; });
  try {
    assert.doesNotThrow(() => chargerManifeste(bon.fichier));
  } finally { bon.nettoyer(); }
  for (const [production, attendu] of [
    [{ statut: 'appliquee-et-verifiee' }, /statut de production inconnu/],
    [{ ...preuve, verifiedOn: undefined }, /exige verification, verifiedOn/],
    [{ ...preuve, preuves: [] }, /exige verification, verifiedOn/],
    [{ ...preuve, deploymentOrderVerified: undefined }, /deploymentOrderVerified doit être vrai ou faux/],
  ]) {
    const f = fabriquer(({ manifeste }) => { manifeste.migrations[0].production = production; });
    try {
      assert.throws(() => chargerManifeste(f.fichier), attendu);
    } finally { f.nettoyer(); }
  }
  const reel = chargerManifeste().migrations.find((x) => x.id === '20261127_roles_hotel_droits').production;
  assert.equal(reel.statut, 'appliquee');
  assert.equal(reel.deploymentOrderVerified, false, 'l\'ordre migration avant front n\'est pas établi');
});

test('synchronisation : production, secret, destination externe ou donnée réelle dans une migration : refus et revue', () => {
  const cas = [
    [`select '${REF_PROD}';`, /identifiant du projet de production/],
    ['select net.http_post(\'https://exemple.com/x\');', /destination externe non autorisée/],
    ['comment on table public.t is \'contact : chef@restaurant.ch\';', /adresse électronique/],
    ['comment on table public.t is \'+41 79 000 00 00\';', /numéro de téléphone/],
    ['update public.etablissements set nom = \'Maison réelle\' where id = \'etab-2\';', /valeur littérale au premier niveau/],
    ['insert into public.profiles (id, nom) values (\'u1\', \'Nom\');', /valeur littérale au premier niveau/],
    ['truncate public.shifts;', /vidage de table/],
    ['select \'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30\';', /jeton JWT/],
  ];
  for (const [sql, attendu] of cas) assert.throws(() => controlerContenu(sql, 'essai'), attendu, sql);
  assert.doesNotThrow(() => controlerContenu('update public.salle_tables set jeton_qr = public.salle_table_jeton_neuf() where jeton_qr is null;\ncreate function public.f() returns void language plpgsql as $$ begin update public.t set a = \'x\'; end $$;', 'essai'));
});

test('synchronisation : une écriture littérale revue et déclarée au manifeste passe, seule, une fois ; elle n\'excuse aucun autre refus', () => {
  const ecriture = "update public.t set a = 1\n where b = 'x'";
  const revue = { instruction: "update public.t set a = 1 where b = 'x'", raison: 'remplissage de colonne relu' };
  assert.throws(() => controlerContenu(`${ecriture};`, 'essai'), /valeur littérale au premier niveau/, 'sans déclaration : refus');
  assert.doesNotThrow(() => controlerContenu(`${ecriture};`, 'essai', { ecrituresRevues: [revue] }), 'déclarée : admise');
  assert.throws(() => controlerContenu(`${ecriture};\n${ecriture};`, 'essai', { ecrituresRevues: [revue] }), /trouvée 2 fois/, 'deux fois : refus');
  assert.throws(() => controlerContenu('select 1;', 'essai', { ecrituresRevues: [revue] }), /trouvée 0 fois/, 'déclaration absente du texte : refus');
  assert.throws(() => controlerContenu("update public.t set a = 2 where b = 'x';", 'essai', { ecrituresRevues: [revue] }), /valeur littérale au premier niveau/, 'une autre écriture reste refusée');
  assert.throws(() => controlerContenu(`${ecriture};\nselect '${REF_PROD}';`, 'essai', { ecrituresRevues: [revue] }), /identifiant du projet de production/, 'les autres refus restent');
  const avecRevue = fabriquer(({ manifeste, sources }) => {
    sources.set('supabase/migrations/20261210_a.sql', MIG_A + `${ecriture};\n`);
    Object.assign(manifeste.migrations[0], { sha256: empreinte(MIG_A + `${ecriture};\n`), sha256Local: empreinte(MIG_A + `${ecriture};\n`), ecrituresRevues: [revue] });
  });
  try {
    assert.doesNotThrow(() => planifierSynchronisation({ fichier: avecRevue.fichier, dossier: avecRevue.dossier, lire: avecRevue.lire }));
  } finally { avecRevue.nettoyer(); }
  const malFormee = fabriquer(({ manifeste }) => { manifeste.migrations[0].ecrituresRevues = [{ instruction: ecriture }]; });
  try {
    assert.throws(() => chargerManifeste(malFormee.fichier), /ecrituresRevues mal formées/);
  } finally { malFormee.nettoyer(); }
});

test('synchronisation : le manifeste réel se vérifie contre le commit cible du poste, séquence conforme, snapshot intact', (t) => {
  const m = chargerManifeste();
  const sources = verifierSources(m);
  assert.equal(sources.length, m.migrations.length);
  const etapes = planifier(m, { dossier: DOSSIER_REEL, exigerComplet: true });
  assert.ok(etapes.every((e) => e.etat === 'conforme'));
  assert.deepEqual(etapes.map((e) => e.nature), ['protection', 'snapshot', 'snapshot', 'protection', ...m.migrations.map(() => 'migration'), 'protection'], 'reconstitution du stockage juste après le snapshot (P0-B-11), liste blanche pg_net après les migrations de l\'application');
  const sn = verifierSnapshot(m);
  if (sn.statut === 'export-absent') {
    t.skip('export brut du 02.12.2026 absent de ce poste : snapshot non confronté au catalogue indépendant');
    return;
  }
  assert.equal(sn.statut, 'conforme', sn.fautes.join(' ; '));
});

test('synchronisation : comparaison attribuée, écart non déclaré et effet sans trace détectés', () => {
  const reference = 'CREATE TABLE IF NOT EXISTS "public"."t" (\n    "id" integer NOT NULL,\n    "nom" "text"\n);\n\nCREATE POLICY "t_select" ON "public"."t" FOR SELECT USING (true);\n';
  const local = 'CREATE TABLE IF NOT EXISTS "public"."t" (\n    "id" integer NOT NULL,\n    "nom" "text",\n    "a" integer\n);\n\nCREATE POLICY "t_select" ON "public"."t" FOR SELECT USING (false);\n';
  const manifeste = { migrations: [{ id: 'm1', effets: ['colonne:public.t.a', 'index:public.t.idx_t_a'] }] };
  const d = comparerTextes(reference, local, manifeste);
  assert.equal(d.seulementLocal.filter((x) => x.cle === 'colonne:public.t.a').length, 1, 'une colonne ajoutée en fin de table : une seule ligne d\'écart');
  assert.deepEqual(d.attribution.nonAttribues.map((x) => x.cle).sort(), ['policy:public.t.t_select', 'policy:public.t.t_select']);
  assert.deepEqual(d.attribution.effetsSansTrace, [{ migration: 'm1', effet: 'index:public.t.idx_t_a' }]);
  assert.equal(correspond('colonne:public.caisse_appels_table.id', 'table:public.caisse_appels_table+'), true);
  assert.equal(correspond('colonne:public.caisse_appels_table_sources.id', 'table:public.caisse_appels_table+'), false);
  assert.equal(correspond('fonction:public.caisse_appels_table', 'table:public.caisse_appels_table+'), false);
  assert.equal(attribuer([{ cle: 'fonction:public.f', ligne: 'x', cote: 'local' }], { migrations: [] }).nonAttribues.length, 1);
  const formes = { check: 0, session: 0, devenv: 0, virgules: 0 };
  decouper('CREATE TABLE "devenv"."identite" (\n    "cle" "text"\n);\nSET SESSION AUTHORIZATION "postgres";\n', formes);
  assert.equal(formes.devenv, 3);
  assert.equal(formes.session, 1);
});

test('synchronisation : un écart du stockage s\'attribue à un effet déclaré, jamais au relevé ; non déclaré ou sans trace, il est signalé (P0-B-11)', async () => {
  const { comparerStockage, attribuerTout } = await import('../scripts/comparer-schema.mjs');
  const policy = (nom, using) => ({ nom, cmd: 'DELETE', roles: 'authenticated', using, with_check: '' });
  const releve = { buckets: [{ id: 'documents', public: false, file_size_limit: null, allowed_mime_types: ['application/pdf'] }], policies: [policy('p_a', 'avant'), policy('p_b', 'b')] };
  const local = { buckets: releve.buckets, policies: [policy('p_a', 'après'), policy('p_b', 'b'), policy('p_c', 'nouvelle')] };
  const s = comparerStockage(() => JSON.stringify(local), { releve });
  assert.equal(s.seulementProduction.length, 1);
  assert.equal(s.seulementLocal.length, 2);
  assert.deepEqual(s.ecarts.map((e) => `${e.cote}:${e.cle}`).sort(), ['local:policy:storage.objects.p_a', 'local:policy:storage.objects.p_c', 'reference:policy:storage.objects.p_a']);
  const vide = { seulementReference: [], seulementLocal: [] };
  const a = attribuerTout(vide, s, { migrations: [{ id: 'm1', effets: ['policy:storage.objects.p_a', 'policy:storage.objects.p_z'] }] });
  assert.equal(a.attribues.m1, 2);
  assert.deepEqual(a.nonAttribues.map((x) => x.cle), ['policy:storage.objects.p_c'], 'une policy que rien ne déclare reste un écart');
  assert.deepEqual(a.effetsSansTrace, [{ migration: 'm1', effet: 'policy:storage.objects.p_z' }]);
  const t = comparerStockage(() => JSON.stringify({ buckets: [], policies: releve.policies }), { releve });
  assert.deepEqual(attribuerTout(vide, t, { migrations: [{ id: 'm1', effets: ['policy:storage.objects.p_a'] }] }).nonAttribues.map((x) => x.cle), ['bucket:storage.buckets.documents'], 'un bucket manquant n\'est jamais couvert par un effet de policy');
});

test('synchronisation : une cible distante est refusée avant toute lecture, en plan comme en exécution', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'samper-synchro-cli-'));
  try {
    const env = { ...process.env, SAMPER_VERROU_DOSSIER: d, SAMPER_SYNCHRO_ETAT: path.join(d, 'etat.json') };
    const avant = lister(DOSSIER_REEL);
    for (const [args, envPlus] of [
      [['--plan'], { DATABASE_URL: 'postgresql://postgres@db.exemple.supabase.co:5432/postgres' }],
      [[], { SUPABASE_DB_URL: `postgresql://postgres@db.${REF_PROD}.supabase.co:5432/postgres` }],
      [['--plan', '--db-url=postgresql://postgres@exemple.invalid:5432/postgres'], {}],
      [['--linked'], {}],
      [[], { SUPABASE_PROJECT_ID: 'un-autre-projet' }],
    ]) {
      const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...env, ...envPlus } });
      assert.equal(r.status, 1, `${args.join(' ')} ${JSON.stringify(envPlus)} : ${r.stdout}`);
      assert.match(r.stderr, /Garde locale/);
      assert.doesNotMatch(r.stdout, /Séquence de la base locale/, 'le manifeste a été lu avant le refus');
    }
    assert.equal(lister(DOSSIER_REEL), avant);
    assert.equal(fs.existsSync(path.join(d, 'etat.json')), false, 'un état a été écrit');
    assert.equal(fs.existsSync(fichierVerrou({ SAMPER_VERROU_DOSSIER: d })), false, 'le verrou a été pris');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('synchronisation : refusée quand un autre dossier tient la base locale (pas de reset concurrent)', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'samper-synchro-verrou-'));
  try {
    const fichier = fichierVerrou({ SAMPER_VERROU_DOSSIER: d });
    prendre({ fichier, proprietaire: path.join(os.tmpdir(), 'autre-session'), motif: 'tests d\'une autre session', dureeMs: 600_000, branche: 'hi-autre' });
    const avant = lister(DOSSIER_REEL);
    const r = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', env: { ...process.env, SAMPER_VERROU_DOSSIER: d, SAMPER_SYNCHRO_ETAT: path.join(d, 'etat.json') } });
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stderr, /Verrou de la base locale : tenu par .*autre-session/);
    assert.doesNotMatch(r.stdout, /Copies écrites|remise à zéro/);
    assert.equal(lister(DOSSIER_REEL), avant);
    assert.equal(fs.existsSync(path.join(d, 'etat.json')), false, 'l\'état a été touché avant le verrou');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('synchronisation : un échec ou une interruption bloque les tests de la base jusqu\'à une synchronisation réussie', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'samper-synchro-etat-'));
  try {
    const fichier = path.join(d, 'etat.json');
    assert.equal(verifierEtat(fichier), null, 'aucun état : rien ne bloque');
    for (const etat of [{ etat: 'echec', etape: 'validation', message: 'écart non attribué' }, { etat: 'en-cours', etape: 'reconstruction' }]) {
      ecrireEtat(etat, fichier);
      assert.throws(() => verifierEtat(fichier), RefusSynchro);
      const r = spawnSync(process.execPath, [SCRIPT, 'verifier'], { encoding: 'utf8', env: { ...process.env, SAMPER_SYNCHRO_ETAT: fichier } });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /n'a pas abouti/);
    }
    ecrireEtat({ etat: 'valide', etape: 'terminee' }, fichier);
    assert.equal(verifierEtat(fichier).etat, 'valide');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('synchronisation : après reconstruction, historique dans l\'ordre du manifeste et protections de la sandbox en place', async () => {
  const { psql } = await import('./outils.mjs');
  const { comparerStockage, attribuer } = await import('../scripts/comparer-schema.mjs');
  const m = chargerManifeste();
  const historique = psql('select string_agg(version, \' \' order by version) from supabase_migrations.schema_migrations;').split(' ');
  assert.deepEqual(historique, versionsAttendues(m), 'base locale non synchronisée : lancer npm run db:synchroniser');
  const fin = m.sandboxOverlays.filter((o) => o.position === 'apres-migrations').map((o) => o.fichier.slice(0, 14));
  assert.deepEqual(historique.slice(-fin.length), fin, 'les protections de la sandbox passent après les migrations de l\'application');
  const apresSnapshot = m.sandboxOverlays.filter((o) => o.position === 'apres-snapshot').map((o) => o.fichier.slice(0, 14));
  const debut = m.sandboxOverlays.filter((o) => o.position === 'avant-snapshot').length + m.snapshot.fichiers.length;
  assert.deepEqual(historique.slice(debut, debut + apresSnapshot.length), apresSnapshot, 'la reconstitution du stockage passe juste après le snapshot, avant les migrations qui la corrigent');
  assert.equal(psql("select tgenabled::text from pg_trigger where tgname = 'pg_net_liste_blanche' and tgrelid = 'net.http_request_queue'::regclass;"), 'O');
  const s = comparerStockage(psql);
  assert.deepEqual(attribuer(s.ecarts, m).nonAttribues, [], 'tout écart du stockage avec le relevé de production est déclaré par une migration du manifeste');
  assert.equal(psql("select valeur from devenv.identite where cle = 'projet';"), 'samper-hi-local');
  for (const x of m.migrations) {
    assert.equal(psql(`select count(*) from supabase_migrations.schema_migrations where version = '${x.fichierLocal.slice(0, 14)}';`), '1', x.id);
  }
});
