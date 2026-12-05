// Seule porte d'entrée vers le CLI Supabase pour la base locale (lot P0-A).
//
//   node devenv/scripts/supabase-local.mjs demarrer | reinitialiser | reinitialiser-tests | arreter | etat
//
// Chaque commande passe la garde. « reinitialiser » vérifie en plus l'identité
// réelle de la base (marqueur du semis) avant d'effacer, régénère les données
// synthétiques, puis revérifie l'identité après coup.
// - reinitialiser : données de démonstration, calées sur la semaine en cours
//   (--reference=AAAA-MM-JJ, --graine=N, --taille=N pour les fixer) ;
// - reinitialiser-tests : paramètres figés des tests (parametres-tests.mjs).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { DOSSIER_DEVENV, PROJET_LOCAL, verifierTout, verifierAdresse, lireIdentiteBase, RefusGarde } from './garde-local.mjs';
import { PARAMETRES_TESTS, GRAINE_DEMO, lundiCourant } from './parametres-tests.mjs';
import { avecVerrou } from './verrou.mjs';
import { verifierSequenceLocale } from './manifeste.mjs';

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

function genererDonnees({ taille, graine, reference }) {
  const r = spawnSync(process.execPath, [path.join(DOSSIER_DEVENV, 'scripts', 'generer-donnees.mjs'), '--taille', String(taille), '--graine', String(graine), '--reference', reference], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('génération des données échouée.');
}

function option(nom) {
  return process.argv.find((a) => a.startsWith(`--${nom}=`))?.split('=')[1];
}

// Lot P0-B1-E1 : une remise à zéro prend le verrou de la base locale (devenv/scripts/verrou.mjs) ;
// elle est refusée quand un autre dossier de travail le tient.
// Lot P0-B1-E2 : la séquence de devenv/supabase/migrations/ doit être complète et conforme
// au manifeste de référence (fichier hors manifeste, retour arrière, empreinte : refus).
function reinitialiser(parametres) {
  avecVerrou('La remise à zéro', () => {
    verifierTout({ avantDestruction: true });
    const { etapes } = verifierSequenceLocale();
    console.log(`Séquence conforme au manifeste : ${etapes.length} fichiers (${etapes.filter((e) => e.nature === 'migration').length} migrations de l'application).`);
    genererDonnees(parametres);
    supabase(['db', 'reset', '--local']);
    if (lireIdentiteBase() !== PROJET_LOCAL) throw new RefusGarde('après la remise à zéro, le marqueur de la base est introuvable.');
    console.log(`Base locale ${PROJET_LOCAL} remise à zéro (référence ${parametres.reference}, graine ${parametres.graine}, taille ${parametres.taille}).`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const commande = process.argv[2];
  try {
    if (commande === 'demarrer') {
      supabase(['start']);
      ecrireEnvLocal();
    } else if (commande === 'reinitialiser') {
      reinitialiser({ reference: option('reference') || lundiCourant(), graine: Number(option('graine') || GRAINE_DEMO), taille: Number(option('taille') || 8) });
    } else if (commande === 'reinitialiser-tests') {
      reinitialiser(PARAMETRES_TESTS);
    } else if (commande === 'arreter') {
      avecVerrou('L\'arrêt de la pile locale', () => supabase(['stop']));
    } else if (commande === 'etat') {
      supabase(['status']);
    } else {
      console.error('Usage : node devenv/scripts/supabase-local.mjs demarrer | reinitialiser [--reference=AAAA-MM-JJ] [--graine=N] [--taille=8] | reinitialiser-tests | arreter | etat');
      process.exit(2);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
