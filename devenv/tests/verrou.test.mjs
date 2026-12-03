// Verrou de la base locale (lot P0-B1-E1) : devenv/scripts/verrou.mjs.
//
// Chaque test travaille dans un dossier temporaire (jamais le verrou réel du
// poste, ~/.samper-hi-local/) et avec des dossiers propriétaires factices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prendre, liberer, verifier, avecVerrou, lireVerrou, fichierVerrou, RefusVerrou, DUREE_COMMANDE_MS } from '../scripts/verrou.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(RACINE, 'devenv', 'scripts', 'verrou.mjs');
const A = path.join(os.tmpdir(), 'session-a');
const B = path.join(os.tmpdir(), 'session-b');

function dansDossier(fn) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'samper-verrou-'));
  try {
    return fn(path.join(d, 'verrou.json'), d);
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
}

test('verrou : pris par un dossier, refusé à un autre, repris par le même sans rien raccourcir', () => dansDossier((fichier) => {
  const t0 = Date.parse('2026-12-03T10:00:00Z');
  const a = prendre({ fichier, proprietaire: A, motif: 'tests', dureeMs: 3_600_000, maintenant: t0, branche: 'hi-a' });
  assert.equal(a.pris, true);
  assert.equal(a.deja, false);
  const b = prendre({ fichier, proprietaire: B, maintenant: t0 + 1000, branche: 'hi-b' });
  assert.equal(b.pris, false, 'un autre dossier prend le verrou');
  assert.equal(b.verrou.proprietaire, A);
  assert.throws(() => verifier({ fichier, proprietaire: B, maintenant: t0 + 1000 }), RefusVerrou);
  assert.doesNotThrow(() => verifier({ fichier, proprietaire: A, maintenant: t0 + 1000 }));
  const encore = prendre({ fichier, proprietaire: A, dureeMs: 60_000, maintenant: t0 + 2000, branche: 'hi-a' });
  assert.equal(encore.deja, true);
  assert.equal(encore.verrou.expire, new Date(t0 + 3_600_000).toISOString(), 'une commande courte raccourcit la réservation');
}));

test('verrou : un verrou expiré se reprend ; un fichier illisible compte comme absent', () => dansDossier((fichier) => {
  const t0 = Date.parse('2026-12-03T10:00:00Z');
  prendre({ fichier, proprietaire: A, dureeMs: 1000, maintenant: t0, branche: null });
  assert.doesNotThrow(() => verifier({ fichier, proprietaire: B, maintenant: t0 + 5000 }), 'verrou expiré encore opposé');
  const b = prendre({ fichier, proprietaire: B, maintenant: t0 + 5000, branche: null });
  assert.equal(b.pris, true);
  assert.equal(lireVerrou(fichier).proprietaire, B);
  fs.writeFileSync(fichier, 'pas du json');
  assert.equal(lireVerrou(fichier), null);
  assert.equal(prendre({ fichier, proprietaire: A, maintenant: t0 + 6000, branche: null }).pris, true);
}));

test('verrou : seul son dossier le libère, sauf --forcer', () => dansDossier((fichier) => {
  prendre({ fichier, proprietaire: A, branche: null });
  assert.throws(() => liberer({ fichier, proprietaire: B }), /Seul ce dossier peut le libérer/);
  assert.ok(fs.existsSync(fichier));
  assert.equal(liberer({ fichier, proprietaire: B, forcer: true }).proprietaire, A);
  assert.equal(fs.existsSync(fichier), false);
  assert.equal(liberer({ fichier, proprietaire: A }), null, 'libérer un verrou absent');
}));

test('verrou : avecVerrou le prend le temps de la commande, le rend, et garde une réservation existante', () => dansDossier((fichier) => {
  let vu = null;
  avecVerrou('La remise à zéro', () => { vu = lireVerrou(fichier); }, { fichier, proprietaire: A, branche: null });
  assert.equal(vu.proprietaire, A);
  assert.ok(Date.parse(vu.expire) - Date.parse(vu.depuis) <= DUREE_COMMANDE_MS);
  assert.equal(fs.existsSync(fichier), false, 'verrou rendu après la commande');
  prendre({ fichier, proprietaire: A, motif: 'réservation', dureeMs: 4 * 3_600_000, branche: null });
  avecVerrou('La remise à zéro', () => {}, { fichier, proprietaire: A, branche: null });
  assert.equal(lireVerrou(fichier).motif, 'réservation', 'la réservation a été rendue par une commande');
  assert.throws(() => avecVerrou('La remise à zéro', () => { throw new Error('ne doit pas tourner'); }, { fichier, proprietaire: B, branche: null }), /La remise à zéro refusée/);
  assert.throws(() => avecVerrou('Essai', () => { throw new Error('échec de la commande'); }, { fichier, proprietaire: A, branche: null }), /échec de la commande/);
  assert.equal(lireVerrou(fichier).proprietaire, A, 'une commande en échec retire la réservation');
}));

test('verrou : la commande en ligne (etat, reserver, verifier, liberer) et ses codes de sortie', () => dansDossier((fichier, dossier) => {
  const env = { ...process.env, SAMPER_VERROU_DOSSIER: dossier };
  const lancer = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { env, encoding: 'utf8' });
  assert.match(lancer('etat').stdout, /libre/);
  assert.equal(fichierVerrou(env).startsWith(dossier), true);
  const r = lancer('reserver', '--motif=essai du verrou', '--heures=1');
  assert.equal(r.status, 0, r.stderr);
  assert.match(lancer('etat').stdout, /motif « essai du verrou »/);
  assert.equal(lancer('verifier').status, 0, 'le dossier qui tient le verrou passe');
  const v = JSON.parse(fs.readFileSync(fichierVerrou(env), 'utf8'));
  fs.writeFileSync(fichierVerrou(env), JSON.stringify({ ...v, proprietaire: B }));
  const refus = lancer('verifier');
  assert.equal(refus.status, 1);
  assert.match(refus.stderr, /tenu par .*session-b/);
  assert.equal(lancer('liberer').status, 1, 'libérer le verrou d\'un autre dossier sans --forcer');
  assert.equal(lancer('liberer', '--forcer').status, 0);
  assert.equal(lancer('reserver', '--heures=99').status, 1, 'durée hors bornes');
  assert.equal(lancer('inconnue').status, 2);
}));

test('verrou : remise à zéro et vérification de reproductibilité refusées avant tout geste quand un autre dossier tient le verrou', () => dansDossier((fichier, dossier) => {
  const env = { ...process.env, SAMPER_VERROU_DOSSIER: dossier };
  prendre({ fichier: fichierVerrou(env), proprietaire: B, motif: 'tests d\'une autre session', branche: null });
  for (const [script, args] of [['supabase-local.mjs', ['reinitialiser-tests']], ['supabase-local.mjs', ['reinitialiser']], ['verifier-reproductibilite.mjs', []]]) {
    const r = spawnSync(process.execPath, [path.join(RACINE, 'devenv', 'scripts', script), ...args], { env, encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 1, `${script} ${args.join(' ')} : code ${r.status}`);
    assert.match(r.stderr, /refusée pour ne pas casser le travail de ce dossier/, `${script} ${args.join(' ')}`);
    assert.doesNotMatch(r.stdout + r.stderr, /Resetting|Données générées/, `${script} a commencé avant le refus`);
  }
}));
