// Simulation locale des protections de déploiement proposées (lots P0-A.1 et P0-B1-E1).
//
// Un build Vercel ne se vérifie pas avant d'exister : ces tests rejouent en
// local, avec des variables d'environnement factices, ce que Vercel ferait.
// Rien n'est poussé, rien ne contacte Vercel. Dans la branche, vercel.json ne
// porte que la garde des branches Human Intelligence (981339e6) : les diffs A
// et B restent des propositions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { minimatch } from 'minimatch';
import { verdictBuildVercel, REF_PRODUCTION, estCleSecrete } from '../../scripts/garde-preview.mjs';
import { REF_PROD } from '../scripts/garde-local.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GARDE = path.join(RACINE, 'scripts', 'garde-preview.mjs');
const URL_PROD = `https://${REF_PROD}.supabase.co`;
const preview = (branche) => ({ VERCEL: '1', VERCEL_ENV: 'preview', ...(branche === undefined ? {} : { VERCEL_GIT_COMMIT_REF: branche }) });
const production = (plus = {}) => ({ VERCEL: '1', VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main', ...plus });
// Jetons factices, construits ici (aucune vraie clé) : seule la charge utile compte.
const jeton = (charge) => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify(charge)).toString('base64url'), 'signature-factice'].join('.');

test('garde des builds Vercel : toute preview est refusée, quelle que soit la branche', () => {
  for (const b of ['hi-p0a1-sandbox', 'feat/hi-p0a-environnement-local', 'feat/carte-qr-interactive', 'fix/preload-error-recovery', 'demo/planche-mouvement', 'main', '', undefined]) {
    assert.ok(verdictBuildVercel(preview(b)), `preview de ${b} acceptée`);
    assert.ok(verdictBuildVercel({ ...preview(b), VITE_SUPABASE_URL: URL_PROD }), `preview de ${b} sur la production acceptée`);
  }
  assert.ok(verdictBuildVercel({ VERCEL: '1', VERCEL_ENV: 'development' }), 'cible development acceptée');
  assert.ok(verdictBuildVercel({ VERCEL: '1' }), 'cible absente acceptée');
  assert.ok(verdictBuildVercel({ VERCEL: '1', VERCEL_ENV: 'staging' }), 'cible inconnue acceptée');
});

test('garde des builds Vercel : la production depuis main passe, avec ou sans variables cohérentes ; le poste local passe', () => {
  assert.equal(verdictBuildVercel(production()), null, 'production sans variable (repli de src/)');
  assert.equal(verdictBuildVercel(production({ VITE_SUPABASE_URL: URL_PROD })), null);
  assert.equal(verdictBuildVercel(production({ VITE_SUPABASE_URL: `${URL_PROD}/` })), null, 'barre finale');
  assert.equal(verdictBuildVercel(production({ VITE_SUPABASE_URL: URL_PROD, VITE_SUPABASE_ANON_KEY: 'sb_publishable_cle-factice' })), null);
  assert.equal(verdictBuildVercel(production({ VITE_SUPABASE_ANON_KEY: jeton({ ref: REF_PROD, role: 'anon' }) })), null);
  assert.equal(verdictBuildVercel({}), null, 'poste local');
  assert.equal(verdictBuildVercel({ VERCEL_ENV: 'preview' }), null, 'hors de Vercel (VERCEL absent)');
});

test('garde des builds Vercel : production refusée hors de main, sans branche, ou avec des variables d\'une autre cible', () => {
  assert.match(verdictBuildVercel(production({ VERCEL_GIT_COMMIT_REF: 'feat/carte-qr-interactive' })), /seule main/);
  assert.match(verdictBuildVercel(production({ VERCEL_GIT_COMMIT_REF: '' })), /sans branche connue/);
  assert.match(verdictBuildVercel(production({ VITE_SUPABASE_URL: 'https://autreprojetabcdefghij.supabase.co' })), /VITE_SUPABASE_URL/);
  assert.match(verdictBuildVercel(production({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321' })), /VITE_SUPABASE_URL/, 'bundle de production sur la base locale');
  assert.match(verdictBuildVercel(production({ VITE_SUPABASE_URL: 'pas une adresse' })), /VITE_SUPABASE_URL/);
  assert.match(verdictBuildVercel(production({ VITE_SUPABASE_ANON_KEY: jeton({ ref: 'autreprojetabcdefghij', role: 'anon' }) })), /autre projet/);
  assert.match(verdictBuildVercel(production({ VITE_SUPABASE_ANON_KEY: jeton({ ref: REF_PROD, role: 'service_role' }) })), /clé secrète/);
  assert.match(verdictBuildVercel(production({ VITE_AUTRE: 'sb_secret_cle-factice' })), /VITE_AUTRE porte une clé secrète/);
  const message = verdictBuildVercel(production({ VITE_SUPABASE_URL: 'https://autreprojetabcdefghij.supabase.co' }));
  assert.ok(!message.includes('autreprojetabcdefghij'), 'le message ne recopie jamais une valeur');
  assert.ok(estCleSecrete(jeton({ role: 'service_role' })) && !estCleSecrete(jeton({ role: 'anon' })) && !estCleSecrete('sb_publishable_x'));
});

test('garde des builds Vercel : identifiant du projet égal à celui de la garde locale', () => {
  assert.equal(REF_PRODUCTION, REF_PROD);
});

test('garde des builds Vercel : le script arrête le build (code 1) et laisse passer sinon (code 0)', () => {
  const lancer = (env) => spawnSync(process.execPath, [GARDE], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
  const refus = lancer(preview('feat/carte-qr-interactive'));
  assert.equal(refus.status, 1);
  assert.match(refus.stderr, /build arrêté/);
  assert.equal(lancer(production({ VITE_SUPABASE_URL: 'https://autreprojetabcdefghij.supabase.co' })).status, 1);
  assert.equal(lancer(production()).status, 0);
  assert.equal(lancer({}).status, 0, 'poste local');
});

// Règle documentée par Vercel : une branche visée par plusieurs motifs se déploie
// si au moins l'un vaut true ; une branche visée par aucun motif se déploie.
const deploiePar = (motifs) => (b) => {
  const regles = Object.entries(motifs).filter(([motif]) => minimatch(b, motif));
  return regles.length === 0 || regles.some(([, v]) => v === true);
};

test('vercel.json de la branche : garde des branches Human Intelligence posée (981339e6), diff B non appliqué ; diff A proposé : motifs git.deploymentEnabled au sens de minimatch (celui de Vercel)', () => {
  const actuel = JSON.parse(fs.readFileSync(path.join(RACINE, 'vercel.json'), 'utf8'));
  assert.deepEqual(actuel.git?.deploymentEnabled, { 'hi-b1qa': false, 'hi-*': false, 'hi/**': false, 'feat/hi-*': false }, 'garde des branches Human Intelligence (revue de QA-L-a, 981339e6)');
  assert.equal(actuel.buildCommand, 'npm run build', 'commande de build inchangée (diff B non appliqué)');
  // Garde en place : aucune branche du chantier ne se déploie ; main et les autres
  // branches se déploient encore (P0-B-16 reste ouvert tant que le diff A n'est pas posé).
  const enPlace = deploiePar(actuel.git.deploymentEnabled);
  for (const b of ['hi-b1qa', 'hi-p0a1-sandbox', 'hi/a/b', 'feat/hi-p0a-environnement-local']) assert.ok(!enPlace(b), `${b} se déploierait`);
  for (const b of ['main', 'feat/carte-qr-interactive', 'demo/planche-mouvement']) assert.ok(enPlace(b), `${b} ne se déploierait plus`);
  // Diff A proposé : seule main se déploie.
  const propose = deploiePar({ '**': false, main: true });
  assert.ok(propose('main'), 'main se déploie');
  for (const b of ['hi-p0a1-sandbox', 'feat/hi-p0a-environnement-local', 'feat/carte-qr-interactive', 'fix/a/b/c', 'demo/planche-mouvement', 'mainline', 'main2']) assert.ok(!propose(b), `${b} se déploierait`);
});
