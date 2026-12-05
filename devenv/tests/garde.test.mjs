// Gardes du lot P0-A : adresses, options, configuration, fichiers du bootstrap,
// isolation réseau des scripts, mode Vite localdb, générateur reproductible.
// Les destinations distantes sont factices (.example, domaine réservé) : aucun
// test n'appelle la production.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {
  verifierAdresse, verifierArguments, verifierEnvironnement, verifierConfiguration,
  verifierFichiersBootstrap, hotesExternes, RefusGarde, REF_PROD, DOSSIER_DEVENV,
} from '../scripts/garde-local.mjs';
import { generer, TAILLES, PERSONAS } from '../scripts/generer-donnees.mjs';
import { gardeLocaldb } from '../vite-garde-localdb.mjs';
import { configLocale } from './outils.mjs';

const DISTANT_FACTICE = 'https://prod-factice.example';

test('une adresse Supabase distante ou non locale arrête tout', () => {
  assert.throws(() => verifierAdresse(`https://${REF_PROD}.supabase.co`), RefusGarde);
  assert.throws(() => verifierAdresse('https://autre-projet.supabase.co'), RefusGarde);
  assert.throws(() => verifierAdresse(DISTANT_FACTICE), RefusGarde);
  assert.throws(() => verifierAdresse(''), /configuration locale manquante/);
  assert.doesNotThrow(() => verifierAdresse('http://127.0.0.1:54321'));
  assert.doesNotThrow(() => verifierAdresse('http://localhost:54321'));
});

test('les options et commandes distantes du CLI sont refusées', () => {
  for (const a of ['--linked', '--remote', '--remote=abc', '--db-url=postgresql://x', '--project-ref', 'link', 'push', 'deploy']) {
    assert.throws(() => verifierArguments(['db', a]), RefusGarde, a);
  }
  assert.doesNotThrow(() => verifierArguments(['db', 'reset', '--local']));
});

test('une variable d\'environnement distante est refusée', () => {
  assert.throws(() => verifierEnvironnement({ VITE_SUPABASE_URL: `https://${REF_PROD}.supabase.co` }), RefusGarde);
  assert.throws(() => verifierEnvironnement({ SUPABASE_DB_URL: 'postgresql://postgres:x@db.prod-factice.example:5432/postgres' }), RefusGarde);
  assert.doesNotThrow(() => verifierEnvironnement({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321' }));
});

function dossierTemporaire() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'garde-p0a-'));
}

test('configuration locale manquante, mauvais projet ou projet lié : arrêt immédiat', () => {
  const d = dossierTemporaire();
  assert.throws(() => verifierConfiguration(d), /configuration locale manquante/);
  fs.writeFileSync(path.join(d, 'config.jsonc'), '{ "project_id": "autre", "api": { "port": 54321 }, "db": { "port": 54322 } }');
  assert.throws(() => verifierConfiguration(d), /project_id/);
  fs.writeFileSync(path.join(d, 'config.jsonc'), '{ "project_id": "samper-hi-local", "api": { "port": 54321 }, "db": { "port": 54322 } }');
  assert.doesNotThrow(() => verifierConfiguration(d));
  fs.mkdirSync(path.join(d, '.temp'));
  fs.writeFileSync(path.join(d, '.temp', 'project-ref'), 'abc');
  assert.throws(() => verifierConfiguration(d), /lié à un projet distant/);
  assert.doesNotThrow(() => verifierConfiguration(), 'la vraie configuration de devenv/ passe');
});

test('un secret ou une adresse de production dans le bootstrap : arrêt immédiat', () => {
  const cas = {
    'identifiant de prod': `select 'https://${REF_PROD}.supabase.co';`,
    'JWT': "select 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.abc';",
    'clé de service': "select 'sb_secret_abcdefghijklmnop';",
    'hôte externe': `select '${DISTANT_FACTICE}/hook';`,
  };
  for (const [nom, contenu] of Object.entries(cas)) {
    const d = dossierTemporaire();
    fs.mkdirSync(path.join(d, 'seed'));
    fs.writeFileSync(path.join(d, 'seed', '99-essai.sql'), contenu);
    assert.throws(() => verifierFichiersBootstrap(d), RefusGarde, nom);
  }
  assert.ok(verifierFichiersBootstrap() >= 5, 'les vrais fichiers du bootstrap passent (5 versionnés, plus les 2 semés à la remise à zéro)');
});

test('le schéma de référence ne garde aucune adresse de production ni hôte externe', () => {
  const s = fs.readFileSync(path.join(DOSSIER_DEVENV, 'supabase', 'migrations', '20261202000000_schema_reference.sql'), 'utf8');
  assert.equal(s.includes(REF_PROD), false);
  assert.deepEqual(hotesExternes(s), []);
  assert.match(s, /host\.docker\.internal:54399\/functions\/v1\/notifications/);
});

test('isolation réseau : un appel HTTP externe depuis un script est bloqué et consigné', async () => {
  const avant = globalThis.__tentativesReseau?.length ?? -1;
  assert.notEqual(avant, -1, 'les tests tournent avec --import ./devenv/scripts/reseau-local.mjs');
  await assert.rejects(fetch(`${DISTANT_FACTICE}/rest/v1/profiles`), { code: 'E_APPEL_EXTERNE_BLOQUE' });
  await new Promise((ok) => {
    const s = net.connect({ host: 'db.prod-factice.example', port: 5432 });
    s.on('error', (e) => { assert.equal(e.code, 'E_APPEL_EXTERNE_BLOQUE'); ok(); });
  });
  assert.equal(globalThis.__tentativesReseau.length, avant + 2);
  const { url } = configLocale();
  const r = await fetch(`${url}/auth/v1/health`);
  assert.equal(r.ok, true, 'la pile locale reste joignable');
});

test('mode Vite localdb : inerte ailleurs, refuse une base distante, une clé absente et le build', () => {
  const sauvegarde = { url: process.env.VITE_SUPABASE_URL, cle: process.env.VITE_SUPABASE_ANON_KEY };
  try {
    assert.equal(gardeLocaldb().config({}, { mode: 'development', command: 'serve' }), undefined);
    assert.equal(gardeLocaldb().config({}, { mode: 'production', command: 'build' }), undefined);
    process.env.VITE_SUPABASE_URL = `https://${REF_PROD}.supabase.co`;
    process.env.VITE_SUPABASE_ANON_KEY = 'cle-locale';
    assert.throws(() => gardeLocaldb().config({}, { mode: 'localdb', command: 'serve' }), /distant/);
    process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:54321';
    assert.throws(() => gardeLocaldb().config({}, { mode: 'localdb', command: 'build' }), /ne se construit pas/);
    const r = gardeLocaldb().config({}, { mode: 'localdb', command: 'serve' });
    assert.equal(r.server.port, 5175);
  } finally {
    if (sauvegarde.url === undefined) delete process.env.VITE_SUPABASE_URL; else process.env.VITE_SUPABASE_URL = sauvegarde.url;
    if (sauvegarde.cle === undefined) delete process.env.VITE_SUPABASE_ANON_KEY; else process.env.VITE_SUPABASE_ANON_KEY = sauvegarde.cle;
  }
});

test('générateur : même graine, mêmes fichiers ; tailles 8 à 150 ; aucune adresse réelle', () => {
  const a = generer({ taille: 8, graine: 20261202, reference: '2026-12-07' });
  const b = generer({ taille: 8, graine: 20261202, reference: '2026-12-07' });
  assert.equal(a.personas + a.donnees, b.personas + b.donnees);
  const c = generer({ taille: 8, graine: 7, reference: '2026-12-07' });
  assert.notEqual(a.donnees, c.donnees);
  for (const taille of TAILLES) {
    const g = generer({ taille, graine: 1, reference: '2026-12-07' });
    const transversaux = PERSONAS.filter((p) => p.role && p.etabs.length !== 1).length;
    assert.equal(g.comptes.collaborateurs, taille * 2 + transversaux, `taille ${taille}`);
  }
  const adresses = [...(a.personas.matchAll(/'([^'@\s]+@[^'\s]+)'/g))].map((m) => m[1]);
  assert.ok(adresses.length > 0 && adresses.every((e) => e.endsWith('.test')), 'toutes les adresses sont en .test');
  const roles = new Set(PERSONAS.map((p) => p.role).filter(Boolean));
  assert.equal(roles.size, 11, 'les onze rôles ont un persona');
});
