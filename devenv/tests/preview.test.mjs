// Simulation locale des protections de preview proposées (lot P0-A.1, ticket 04).
//
// Une preview Vercel ne se vérifie pas avant d'exister : ces tests rejouent en
// local, avec des variables d'environnement factices, ce que Vercel ferait.
// Rien n'est poussé, rien ne contacte Vercel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { minimatch } from 'minimatch';
import { verdictPreview } from '../../scripts/garde-preview.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GARDE = path.join(RACINE, 'scripts', 'garde-preview.mjs');
const preview = (branche) => ({ VERCEL: '1', VERCEL_ENV: 'preview', ...(branche === undefined ? {} : { VERCEL_GIT_COMMIT_REF: branche }) });

test('garde des previews : branches du chantier refusées, branche inconnue refusée', () => {
  for (const b of ['hi-p0a1-sandbox', 'feat/hi-p0a-environnement-local', 'hi/essai']) assert.ok(verdictPreview(preview(b)), b);
  assert.ok(verdictPreview(preview(undefined)), 'branche inconnue');
  assert.ok(verdictPreview(preview('')), 'branche vide');
});

test('garde des previews : les autres branches, la production et le poste local passent', () => {
  for (const b of ['feat/carte-qr-interactive', 'fix/preload-error-recovery', 'demo/planche-mouvement', 'chilien']) assert.equal(verdictPreview(preview(b)), null, b);
  assert.equal(verdictPreview({ VERCEL: '1', VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main' }), null);
  assert.equal(verdictPreview({}), null, 'poste local');
});

test('garde des previews : le script arrête le build (code 1) et laisse passer sinon (code 0)', () => {
  const lancer = (env) => spawnSync(process.execPath, [GARDE], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
  const refus = lancer(preview('hi-p0a1-sandbox'));
  assert.equal(refus.status, 1);
  assert.match(refus.stderr, /build arrêté/);
  assert.equal(lancer(preview('feat/carte-qr-interactive')).status, 0);
  assert.equal(lancer({ VERCEL: '1', VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main' }).status, 0);
});

test('vercel.json proposé : motifs git.deploymentEnabled au sens de minimatch (celui de Vercel)', () => {
  const actuel = JSON.parse(fs.readFileSync(path.join(RACINE, 'vercel.json'), 'utf8'));
  assert.equal(actuel.git, undefined, 'vercel.json n\'a pas encore de section git (proposition non appliquée)');
  const propose = { ...actuel, git: { deploymentEnabled: { 'hi-*': false, 'feat/hi-*': false, 'hi/**': false } } };
  JSON.parse(JSON.stringify(propose));
  const desactive = (b) => Object.entries(propose.git.deploymentEnabled).some(([motif, v]) => v === false && minimatch(b, motif));
  for (const b of ['hi-p0a1-sandbox', 'feat/hi-p0a-environnement-local', 'hi/essai/plus']) assert.ok(desactive(b), `${b} sans preview`);
  for (const b of ['main', 'feat/carte-qr-interactive', 'fix/hi', 'chilien', 'feat/hiver']) assert.ok(!desactive(b), `${b} garde sa preview`);
  assert.ok(!minimatch('feat/hi-x', 'hi-*'), 'rappel : * ne traverse pas « / », d\'où le motif feat/hi-* à part');
});
