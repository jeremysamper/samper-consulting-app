// Seule porte d'entrée vers le CLI Supabase pour la base locale (lot P0-A).
//
//   node devenv/scripts/supabase-local.mjs demarrer | reinitialiser | arreter | etat
//
// Chaque commande passe la garde. « reinitialiser » vérifie en plus l'identité
// réelle de la base (marqueur du semis) avant d'effacer, régénère les données
// synthétiques pour la semaine en cours, puis revérifie l'identité après coup.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { DOSSIER_DEVENV, PROJET_LOCAL, verifierTout, verifierAdresse, lireIdentiteBase, RefusGarde } from './garde-local.mjs';

export const VERSION_CLI = '3.5.0';

function supabase(args) {
  verifierTout({ args });
  const r = spawnSync('npx', ['-y', `supabase@${VERSION_CLI}`, ...args, '--workdir', DOSSIER_DEVENV], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, SUPABASE_PROJECT_ID: PROJET_LOCAL },
  });
  if (r.status !== 0) throw new Error(`supabase ${args.join(' ')} a échoué (code ${r.status}).`);
}

// Écrit .env.localdb (non versionné) depuis l'état de la pile locale, après contrôle de l'adresse.
export function lireEtatLocal() {
  verifierTout({ args: ['status'] });
  const r = spawnSync('npx', ['-y', `supabase@${VERSION_CLI}`, 'status', '-o', 'json', '--workdir', DOSSIER_DEVENV], { encoding: 'utf8', shell: process.platform === 'win32' });
  const texte = r.stdout || '';
  const j = JSON.parse(texte.slice(texte.indexOf('{'), texte.lastIndexOf('}') + 1));
  const url = j.API_URL;
  const cle = j.ANON_KEY || j.PUBLISHABLE_KEY;
  verifierAdresse(url, 'API_URL de la pile locale');
  if (!cle) throw new RefusGarde('clé publique locale introuvable dans supabase status.');
  return { url, cle, db: j.DB_URL };
}

function ecrireEnvLocal() {
  const { url, cle } = lireEtatLocal();
  const cible = path.join(DOSSIER_DEVENV, '..', '.env.localdb');
  fs.writeFileSync(cible, `# Écrit par npm run db:local : base locale seulement, jamais versionné.\nVITE_SUPABASE_URL=${url}\nVITE_SUPABASE_ANON_KEY=${cle}\n`);
  console.log(`.env.localdb écrit (${url}).`);
}

function lundiCourant() {
  const d = new Date();
  const jds = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - jds);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function genererDonnees(taille) {
  const r = spawnSync(process.execPath, [path.join(DOSSIER_DEVENV, 'scripts', 'generer-donnees.mjs'), '--taille', String(taille), '--reference', lundiCourant()], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('génération des données échouée.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const commande = process.argv[2];
  const taille = Number(process.argv.find((a) => a.startsWith('--taille='))?.split('=')[1] || 8);
  try {
    if (commande === 'demarrer') {
      supabase(['start']);
      ecrireEnvLocal();
    } else if (commande === 'reinitialiser') {
      verifierTout({ avantDestruction: true });
      genererDonnees(taille);
      supabase(['db', 'reset', '--local']);
      if (lireIdentiteBase() !== PROJET_LOCAL) throw new RefusGarde('après la remise à zéro, le marqueur de la base est introuvable.');
      console.log(`Base locale ${PROJET_LOCAL} remise à zéro (taille ${taille}).`);
    } else if (commande === 'arreter') {
      supabase(['stop']);
    } else if (commande === 'etat') {
      supabase(['status']);
    } else {
      console.error('Usage : node devenv/scripts/supabase-local.mjs demarrer | reinitialiser [--taille=8] | arreter | etat');
      process.exit(2);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
