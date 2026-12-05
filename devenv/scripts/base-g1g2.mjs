// Base locale de référence de G1 et G2 (M1 à M5), décision du Lead du 05.12.2026.
//
//   node devenv/scripts/base-g1g2.mjs plan
//        séquence et contrôles des sources, sans rien écrire ni toucher à la base
//   node devenv/scripts/base-g1g2.mjs construire
//        reconstruit la base locale : snapshot du 02.12.2026, migrations de origin/main
//        (6dcc042a) postérieures au snapshot, étage P0 de P0-B-E3-B, semis des tests ;
//        aucune migration de la chaîne
//   node devenv/scripts/base-g1g2.mjs appliquer <M1|M2|M3|M4|M5>
//        joue le fichier de la migration tel quel (psql, ON_ERROR_STOP), après contrôle de son
//        sha256 au manifeste, de son lock_timeout et de l'ordre ; une garde qui refuse arrête tout
//   node devenv/scripts/base-g1g2.mjs releves <etat>
//        range les relevés R-02 à R-09 de la base courante dans releves-attendus.json, à l'état
//        g1g2-avant ou g1g2-apres-m1 à g1g2-apres-m5
//   node devenv/scripts/base-g1g2.mjs verifier <etat>
//        relève la base courante et la compare aux attendus rangés de l'état, sans rien écrire
//   node devenv/scripts/base-g1g2.mjs retours
//        exercice des retours arrière : M5 à M1 retirées (retour rejoué), puis reposées (rejeu),
//        relevés comparés après chaque geste aux attendus de l'état visé
//   node devenv/scripts/base-g1g2.mjs comparer-prod <releves-prod.md>
//        joue sur la base courante les requêtes exactes de R-03 et R-04 du relevé de production
//        (blocs sql du fichier) et compare ligne à ligne aux tableaux du même fichier
//
// Base locale seulement, sous le verrou (verrou.mjs), après la garde locale. Aucune connexion
// distante : les fichiers de origin/main sont lus dans les objets git du poste (référence locale,
// jamais de fetch). La séquence est écrite dans un dossier de travail temporaire : la séquence
// versionnée de devenv/supabase/migrations et le manifeste ne changent pas. L'état de
// synchronisation passe à « base-g1g2 » : npm run test:rls et test:e2e refusent de partir sur
// cette base, et « npm run db:synchroniser » rend la base de la chaîne.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  CONTENEUR_DB, DOSSIER_DEVENV, PROJET_LOCAL, verifierTout, verifierConfiguration,
  verifierFichiersBootstrap, lireIdentiteBase,
} from './garde-local.mjs';
import { VERSION_CLI } from './supabase-local.mjs';
import { prendre, liberer, decrire } from './verrou.mjs';
import { PARAMETRES_TESTS } from './parametres-tests.mjs';
import { releverLocal } from './releves.mjs';
import { empreinte as empreinteLf } from './manifeste.mjs';

const RACINE = path.resolve(DOSSIER_DEVENV, '..');
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);
const SEQUENCE_VERSIONNEE = path.join(DOSSIER_DEVENV, 'supabase', 'migrations');
const MANIFESTE = path.join(DOSSIER_DEVENV, 'supabase', 'manifeste-reference.json');
const FICHIER_RELEVES = path.join(DOSSIER_DEVENV, 'supabase', 'releves-attendus.json');
const FICHIER_ETAT = path.join(DOSSIER_DEVENV, '.synchronisation-etat.json');
const TRAVAIL = process.env.SAMPER_BASE_G1G2 || path.join(os.tmpdir(), 'samper-base-g1g2');
const JOURNAUX = path.join(DOSSIER_DEVENV, '.batterie', 'base-g1g2');

export const REF_MAIN = '6dcc042a';
export const RELEVES_G1G2 = ['R-02', 'R-03', 'R-04', 'R-05', 'R-06', 'R-18', 'R-07', 'R-08', 'R-09'];

/** Ordre de pose en production (plan 4.3) ; l'identifiant est celui du manifeste. */
export const CHAINE_G1G2 = {
  M1: '20261203_historiques_rh_restrict',
  M2: '20261203_hotel_affectation_garde',
  M3: '20261203_documents_ecriture_droits',
  M4: '20261204_documents_fichiers_orphelins',
  M5: '20261203_comptes_desactives',
};

/**
 * Séquence de la base de référence. Les migrations de origin/main suivent l'ordre de leurs
 * versions en production (relevé R-01 du 05.12.2026) ; 20261206_bons_cadeaux_hors_caisse,
 * appliqué sans ligne d'historique, vient après l'étage P0.
 */
export const SEQUENCE = [
  { fichier: '20261201000000_privileges_comme_la_prod.sql', nature: 'surcouche' },
  { fichier: '20261202000000_schema_reference.sql', nature: 'snapshot' },
  { fichier: '20261202000001_reglages_roles.sql', nature: 'snapshot' },
  { fichier: '20261202050000_stockage_politiques.sql', nature: 'surcouche' },
  { fichier: '20261202100001_app_20261202_caisse_servi_at.sql', main: '20261202_caisse_servi_at' },
  { fichier: '20261202100002_app_20261202_carte_qr_tables.sql', main: '20261202_carte_qr_tables' },
  { fichier: '20261202100003_app_20261202b_carte_qr_service.sql', main: '20261202b_carte_qr_service' },
  { fichier: '20261202100004_app_20261203_caisse_formation.sql', main: '20261203_caisse_formation' },
  { fichier: '20261202100005_app_20261203_carte_qr_langues_stats.sql', main: '20261203_carte_qr_langues_stats' },
  { fichier: '20261202100006_app_20261127_roles_hotel_droits.sql', main: '20261127_roles_hotel_droits' },
  { fichier: '20261202100031_app_20261204_hotel_h11a_chambres_dimensions.sql', main: '20261204_hotel_h11a_chambres_dimensions' },
  { fichier: '20261202100032_app_20261204_hotel_h11b_interventions.sql', main: '20261204_hotel_h11b_interventions' },
  { fichier: '20261202100033_app_20261204_hotel_h11c_automatisations.sql', main: '20261204_hotel_h11c_automatisations' },
  { fichier: '20261202100034_app_20261204_hotel_h12_vigilances.sql', main: '20261204_hotel_h12_vigilances' },
  { fichier: '20261202100035_app_20261204_hotel_h17_cuisine_recap.sql', main: '20261204_hotel_h17_cuisine_recap' },
  { fichier: '20261202100036_app_20261204_hotel_h13_controles.sql', main: '20261204_hotel_h13_controles' },
  { fichier: '20261202100037_app_20261204_hotel_h14_demandes_verification.sql', main: '20261204_hotel_h14_demandes_verification' },
  { fichier: '20261202100038_app_20261205_etablissements_suppression_fermee.sql', manifeste: '20261205_etablissements_suppression_fermee' },
  { fichier: '20261202100039_app_20261206_bons_cadeaux_hors_caisse.sql', main: '20261206_bons_cadeaux_hors_caisse' },
  { fichier: '20261203000001_pg_net_liste_blanche.sql', nature: 'surcouche' },
];

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const relatif = (p) => path.relative(RACINE, p).split(path.sep).join('/');
const git = (args) => execFileSync('git', args, { cwd: RACINE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gitBlob = (ref, chemin) => execFileSync('git', ['cat-file', 'blob', `${ref}:${chemin}`], { cwd: RACINE, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
const manifeste = () => JSON.parse(fs.readFileSync(MANIFESTE, 'utf8'));
const version = (fichier) => fichier.split('_')[0];

export class RefusG1G2 extends Error {
  constructor(message) {
    super(`Base G1G2 : ${message}`);
    this.name = 'RefusG1G2';
  }
}

/** Texte de chaque fichier de la séquence, contrôlé ; rien n'est écrit. */
export function preparerSequence() {
  const m = manifeste();
  const commit = git(['rev-parse', `${REF_MAIN}^{commit}`]);
  const empreintesConnues = new Map([
    ...m.snapshot.fichiers.map((f) => [f.fichier, f.sha256]),
    ...m.sandboxOverlays.map((f) => [f.fichier, f.sha256]),
  ]);
  return {
    commit,
    fichiers: SEQUENCE.map((e) => {
      if (e.nature) {
        const texte = fs.readFileSync(path.join(SEQUENCE_VERSIONNEE, e.fichier));
        const attendu = empreintesConnues.get(e.fichier);
        if (!attendu || empreinteLf(texte.toString('utf8')) !== attendu) throw new RefusG1G2(`${e.fichier} : sha256 différent du manifeste.`);
        return { ...e, texte, sha256: empreinteLf(texte.toString('utf8')), source: `devenv (${e.nature})` };
      }
      if (e.manifeste) {
        const entree = m.migrations.find((x) => x.id === e.manifeste);
        if (!entree) throw new RefusG1G2(`${e.manifeste} absente du manifeste.`);
        const texte = fs.readFileSync(path.join(SEQUENCE_VERSIONNEE, entree.fichierLocal));
        if (empreinteLf(texte.toString('utf8')) !== entree.sha256Local) throw new RefusG1G2(`${entree.fichierLocal} : sha256 différent du manifeste.`);
        const depot = fs.readFileSync(path.join(RACINE, entree.source.chemin));
        if (empreinteLf(depot.toString('utf8')) !== entree.sha256) throw new RefusG1G2(`${entree.source.chemin} : sha256 différent du manifeste.`);
        return { ...e, texte, sha256: empreinteLf(texte.toString('utf8')), source: `manifeste (${entree.production?.statut}, version ${entree.production?.migrationVersion})` };
      }
      const chemin = `supabase/migrations/${e.main}.sql`;
      const texte = gitBlob(commit, chemin);
      const copie = path.join(SEQUENCE_VERSIONNEE, e.fichier);
      if (fs.existsSync(copie) && empreinteLf(fs.readFileSync(copie, 'utf8')) !== empreinteLf(texte.toString('utf8'))) {
        throw new RefusG1G2(`${e.fichier} : la copie de la séquence versionnée diffère de ${REF_MAIN}:${chemin}.`);
      }
      return { ...e, texte, sha256: empreinteLf(texte.toString('utf8')), source: `${REF_MAIN}:${chemin}` };
    }),
  };
}

function lireEtat() {
  try { return JSON.parse(fs.readFileSync(FICHIER_ETAT, 'utf8')); } catch { return null; }
}

function ecrireEtat(etat) {
  fs.writeFileSync(FICHIER_ETAT, JSON.stringify({ ...etat, quand: new Date().toISOString() }, null, 2) + NL);
}

function psql(requete, { lecture = false } = {}) {
  const entree = (lecture ? 'set default_transaction_read_only = on;' + NL : '') + requete;
  return execFileSync('docker', ['exec', '-i', CONTENEUR_DB, 'psql', '-U', 'postgres', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-tA'], {
    input: entree, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024,
  }).trim();
}

function avecVerrou(motif, travail) {
  const v = prendre({ motif, dureeMs: 2 * 3600 * 1000 });
  if (!v.pris) throw new RefusG1G2(`verrou de la base locale ${decrire(v.verrou)}`);
  try {
    return travail();
  } finally {
    if (!v.deja) {
      try { liberer(); } catch { /* repris après expiration */ }
    }
  }
}

function plan() {
  const { commit, fichiers } = preparerSequence();
  console.log(`origin/main local : ${REF_MAIN} (${commit}), aucune récupération distante.`);
  fichiers.forEach((f, i) => console.log(`  ${String(i + 1).padStart(2)}. ${f.fichier}  [${f.sha256.slice(0, 12)}]  ${f.source}`));
  for (const [m, id] of Object.entries(CHAINE_G1G2)) console.log(`  ${m} : ${id}`);
  return 0;
}

function construire() {
  const { commit, fichiers } = preparerSequence();
  return avecVerrou('base de référence G1G2 (M1 à M5)', () => {
    verifierTout({ avantDestruction: true });
    const supa = path.join(TRAVAIL, 'supabase');
    fs.rmSync(TRAVAIL, { recursive: true, force: true });
    fs.mkdirSync(path.join(supa, 'migrations'), { recursive: true });
    fs.mkdirSync(path.join(supa, 'seed'), { recursive: true });
    fs.copyFileSync(path.join(DOSSIER_DEVENV, 'supabase', 'config.jsonc'), path.join(supa, 'config.jsonc'));
    for (const s of ['00-identite.sql', '10-reference.sql']) fs.copyFileSync(path.join(DOSSIER_DEVENV, 'supabase', 'seed', s), path.join(supa, 'seed', s));
    const g = spawnSync(process.execPath, [path.join(DOSSIER_DEVENV, 'scripts', 'generer-donnees.mjs'),
      '--taille', String(PARAMETRES_TESTS.taille), '--graine', String(PARAMETRES_TESTS.graine),
      '--reference', PARAMETRES_TESTS.reference, '--sortie', path.join(supa, 'seed')], { stdio: 'inherit' });
    if (g.status !== 0) throw new RefusG1G2('génération des données synthétiques en échec.');
    for (const f of fichiers) fs.writeFileSync(path.join(supa, 'migrations', f.fichier), f.texte);
    verifierConfiguration(supa);
    verifierFichiersBootstrap(supa);
    ecrireEtat({ etat: 'base-g1g2', etape: 'reconstruction', commitMain: commit });
    const r = spawnSync('npx', ['-y', `supabase@${VERSION_CLI}`, 'db', 'reset', '--local', '--workdir', TRAVAIL], {
      stdio: 'inherit', shell: process.platform === 'win32',
    });
    if (r.status !== 0) throw new RefusG1G2('remise à zéro en échec (voir ci-dessus) ; la base peut être dans un état intermédiaire.');
    if (lireIdentiteBase() !== PROJET_LOCAL) throw new RefusG1G2('marqueur de la base introuvable après la remise à zéro.');
    const historique = psql('select string_agg(version, \' \' order by version) from supabase_migrations.schema_migrations;', { lecture: true });
    const attendu = fichiers.map((f) => version(f.fichier)).join(' ');
    if (historique !== attendu) throw new RefusG1G2(`historique « ${historique} » au lieu de « ${attendu} ».`);
    ecrireEtat({ etat: 'base-g1g2', etape: 'construite', commitMain: commit, sequence: fichiers.map((f) => ({ fichier: f.fichier, sha256: f.sha256 })), appliquees: [] });
    console.log(`Base G1G2 construite : ${fichiers.length} fichiers, historique conforme, marqueur ${PROJET_LOCAL}. Aucune migration de la chaîne.`);
    return 0;
  });
}

/** lock_timeout posé en tête de transaction, avant le premier ordre qui verrouille. */
export function lireLockTimeout(texte) {
  const t = texte.split(CR).join('');
  const m = t.match(/^set local lock_timeout = '([^']+)';$/m);
  if (!m) return null;
  const debut = t.search(/^begin;$/m);
  const premier = t.search(/^(alter|create|drop|revoke|grant|comment|insert|update|delete)\b/im);
  return { valeur: m[1], apresBegin: debut >= 0 && debut < m.index, avantPremierOrdre: premier < 0 || m.index < premier };
}

function appliquer(cle) {
  const id = CHAINE_G1G2[cle];
  if (!id) throw new RefusG1G2(`migration inconnue : ${cle} (attendu : ${Object.keys(CHAINE_G1G2).join(', ')})`);
  const entree = manifeste().migrations.find((x) => x.id === id);
  // Le texte joué est le blob relu et approuvé (commit source du manifeste), octet pour octet :
  // c'est lui que la production recevra. La copie du dossier et celle de HEAD doivent lui être égales.
  const chemin = path.join(RACINE, entree.source.chemin);
  const blob = git(['rev-parse', `${entree.source.gitCommit}:${entree.source.chemin}`]);
  if (blob !== entree.source.blob) throw new RefusG1G2(`${cle} : blob ${blob}, manifeste ${entree.source.blob}.`);
  if (git(['rev-parse', `HEAD:${entree.source.chemin}`]) !== blob) throw new RefusG1G2(`${cle} : la copie de HEAD diffère du blob approuvé.`);
  const texte = gitBlob(entree.source.gitCommit, entree.source.chemin);
  const empreinte = sha256(texte);
  if (empreinte !== entree.sha256) throw new RefusG1G2(`${cle} : sha256 du blob ${empreinte}, manifeste ${entree.sha256}.`);
  if (empreinteLf(fs.readFileSync(chemin, 'utf8')) !== entree.sha256) throw new RefusG1G2(`${cle} : ${relatif(chemin)} diffère du blob approuvé.`);
  const lt = lireLockTimeout(texte.toString('utf8'));
  if (!lt || !lt.apresBegin || !lt.avantPremierOrdre) throw new RefusG1G2(`${cle} : lock_timeout absent ou mal placé.`);
  const etat = lireEtat();
  if (etat?.etat !== 'base-g1g2' || etat.etape === 'reconstruction') throw new RefusG1G2('la base courante n\'est pas la base G1G2 construite : lancer d\'abord « construire ».');
  const ordre = Object.keys(CHAINE_G1G2);
  const attendues = ordre.slice(0, ordre.indexOf(cle));
  if ((etat.appliquees || []).join(',') !== attendues.join(',')) {
    throw new RefusG1G2(`${cle} attend ${attendues.join(', ') || 'aucune migration'} ; posées : ${(etat.appliquees || []).join(', ') || 'aucune'}.`);
  }
  return avecVerrou(`base G1G2, ${cle}`, () => {
    verifierTout({ avantDestruction: true });
    fs.mkdirSync(JOURNAUX, { recursive: true });
    const debut = Date.now();
    const r = spawnSync('docker', ['exec', '-i', CONTENEUR_DB, 'psql', '-U', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1'], {
      input: texte, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
    const journal = [`${cle} ${id}`, `sha256 ${empreinte}`, `blob ${blob}`, `lock_timeout ${lt.valeur}`, `code ${r.status}`, `durée ${Date.now() - debut} ms`, '--- sortie', r.stdout || '', '--- messages', r.stderr || ''].join(NL);
    const fichierJournal = path.join(JOURNAUX, `${cle}.txt`);
    fs.writeFileSync(fichierJournal, journal);
    const notices = (r.stderr || '').split(NL).filter((l) => /NOTICE|WARNING|ERROR/.test(l));
    if (r.status !== 0) {
      console.error(notices.join(NL));
      throw new RefusG1G2(`${cle} refusée par la base (code ${r.status}) : arrêt, aucune adaptation. Journal : ${relatif(fichierJournal)}.`);
    }
    ecrireEtat({ ...etat, etape: `apres-${cle.toLowerCase()}`, appliquees: [...(etat.appliquees || []), cle] });
    console.log(`${cle} ${id} posée : sha256 ${empreinte.slice(0, 16)}, blob conforme, lock_timeout ${lt.valeur}, ${Date.now() - debut} ms.`);
    for (const n of notices) console.log(`  ${n.trim()}`);
    return 0;
  });
}

const ETATS_G1G2 = {
  'g1g2-avant': 'Base de référence de G1 et G2 : snapshot du 02.12.2026, migrations de origin/main 6dcc042a postérieures au snapshot (Hôtel H11a à H17, carte interactive, Caisse, bons cadeaux hors caisse), étage P0 posé ; aucune migration de la chaîne. Intervention G1G2, avant M1.',
  'g1g2-apres-m1': 'Base G1G2, M1 posée : contrôles d\'après de M1.',
  'g1g2-apres-m2': 'Base G1G2, M1 et M2 posées : contrôles d\'après de M2.',
  'g1g2-apres-m3': 'Base G1G2, M1 à M3 posées : contrôles d\'après de M3.',
  'g1g2-apres-m4': 'Base G1G2, M1 à M4 posées : contrôles d\'après de M4.',
  'g1g2-apres-m5': 'Base G1G2, M1 à M5 posées : contrôles d\'après de M5, état S0.',
};

function ranger(nom) {
  if (!ETATS_G1G2[nom]) throw new RefusG1G2(`état inconnu : ${nom} (attendu : ${Object.keys(ETATS_G1G2).join(', ')})`);
  const etat = lireEtat();
  const attendues = nom === 'g1g2-avant' ? [] : Object.keys(CHAINE_G1G2).slice(0, Number(nom.slice(-1)));
  if (etat?.etat !== 'base-g1g2' || (etat.appliquees || []).join(',') !== attendues.join(',')) {
    throw new RefusG1G2(`la base courante ne correspond pas à l'état ${nom} (posées : ${(etat?.appliquees || []).join(', ') || 'aucune'}).`);
  }
  const rel = releverLocal(RELEVES_G1G2);
  const j = JSON.parse(fs.readFileSync(FICHIER_RELEVES, 'utf8'));
  j.etats[nom] = { description: ETATS_G1G2[nom], base: { commitMain: etat.commitMain, sequence: etat.sequence.map((f) => `${f.fichier} ${f.sha256}`), appliquees: attendues.map((m) => `${m} ${CHAINE_G1G2[m]}`) } };
  for (const id of RELEVES_G1G2) {
    const x = rel[id];
    j.releves[id].etats[nom] = { empreinte: x.empreinte, requetes: x.requetes.map((q) => q.empreinte) };
    for (const q of x.requetes) j.lignes[q.empreinte] ||= q.lignes;
  }
  fs.writeFileSync(FICHIER_RELEVES, JSON.stringify(j, null, 2) + NL);
  console.log(JSON.stringify({ etat: nom, releves: Object.fromEntries(RELEVES_G1G2.map((id) => [id, `${rel[id].empreinte} (${rel[id].requetes.map((q) => q.lignes.length).join('+')} rangées)`])) }, null, 2));
  return 0;
}

/** Blocs sql et tableaux d'une section « ## R-0x » du relevé de production. */
/**
 * Exercice des retours arrière sur la base G1G2 posée jusqu'à M5 : M5 puis M4 à M1 retirées par
 * leur fichier .rollback.sql de HEAD, chaque retour rejoué une fois ; puis M1 à M5 reposées par le
 * blob approuvé, chacune rejouée une fois. Après chaque geste, les relevés sont comparés aux
 * attendus de l'état visé (g1g2-avant, g1g2-apres-m1 à m5). Un refus de la base arrête tout.
 */
function exercerRetours() {
  const ordre = Object.keys(CHAINE_G1G2);
  const etat = lireEtat();
  if (etat?.etat !== 'base-g1g2' || (etat.appliquees || []).join(',') !== ordre.join(',')) {
    throw new RefusG1G2('exercice des retours : la base doit porter M1 à M5 (lancer construire puis appliquer M1 à M5).');
  }
  const attendus = JSON.parse(fs.readFileSync(FICHIER_RELEVES, 'utf8'));
  const vise = (n) => (n === 0 ? 'g1g2-avant' : `g1g2-apres-m${n}`);
  const ecartsA = (nom) => {
    const rel = releverLocal(RELEVES_G1G2);
    return RELEVES_G1G2.filter((id) => rel[id].empreinte !== attendus.releves[id].etats[nom].empreinte);
  };
  return avecVerrou('base G1G2, exercice des retours arrière', () => {
    verifierTout({ avantDestruction: true });
    fs.mkdirSync(JOURNAUX, { recursive: true });
    const fichierJournal = path.join(JOURNAUX, 'retours.txt');
    const journal = [];
    const lignes = [];
    const jouer = (texte, libelle) => {
      const r = spawnSync('docker', ['exec', '-i', CONTENEUR_DB, 'psql', '-U', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1'], {
        input: texte, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
      });
      journal.push(`--- ${libelle} : code ${r.status}`, (r.stderr || '').trim());
      fs.writeFileSync(fichierJournal, journal.join(NL) + NL);
      if (r.status !== 0) throw new RefusG1G2(`${libelle} refusé par la base (code ${r.status}) : arrêt, aucune adaptation. Journal : ${relatif(fichierJournal)}.`);
    };
    const noter = (geste, nom) => {
      const e = ecartsA(nom);
      lignes.push({ geste, etat: nom, ecarts: e });
      console.log(`${geste} : ${e.length ? `écart sur ${e.join(', ')}` : '9 relevés conformes'} à ${nom}`);
    };
    for (let i = ordre.length - 1; i >= 0; i -= 1) {
      const cle = ordre[i];
      const chemin = manifeste().migrations.find((x) => x.id === CHAINE_G1G2[cle]).source.chemin.replace(/\.sql$/, '.rollback.sql');
      const texte = gitBlob('HEAD', chemin);
      const lt = lireLockTimeout(texte.toString('utf8'));
      console.log(`${cle} retour ${chemin} : blob ${git(['rev-parse', `HEAD:${chemin}`])}, sha256 ${sha256(texte)}, lock_timeout ${lt ? `${lt.valeur}${lt.apresBegin && lt.avantPremierOrdre ? '' : ' (mal placé)'}` : 'absent'}`);
      jouer(texte, `${cle} retour`);
      ecrireEtat({ ...etat, etape: `retour-${cle.toLowerCase()}`, appliquees: ordre.slice(0, i) });
      noter(`${cle} retour`, vise(i));
      jouer(texte, `${cle} retour rejoué`);
      noter(`${cle} retour rejoué`, vise(i));
    }
    for (let i = 0; i < ordre.length; i += 1) {
      const cle = ordre[i];
      const entree = manifeste().migrations.find((x) => x.id === CHAINE_G1G2[cle]);
      const texte = gitBlob(entree.source.gitCommit, entree.source.chemin);
      if (sha256(texte) !== entree.sha256) throw new RefusG1G2(`${cle} : sha256 du blob différent du manifeste.`);
      jouer(texte, `${cle} reprise`);
      ecrireEtat({ ...etat, etape: `apres-${cle.toLowerCase()}`, appliquees: ordre.slice(0, i + 1) });
      noter(`${cle} reprise`, vise(i + 1));
      jouer(texte, `${cle} rejeu`);
      noter(`${cle} rejeu`, vise(i + 1));
    }
    const enEcart = lignes.filter((l) => l.ecarts.length);
    console.log(enEcart.length ? `${enEcart.length} geste(s) en écart sur ${lignes.length}.` : `${lignes.length} gestes, tous conformes aux attendus.`);
    return enEcart.length ? 1 : 0;
  });
}

/** Relève la base courante et la compare aux attendus rangés pour un état, sans rien écrire. */
function verifier(nom) {
  if (!ETATS_G1G2[nom]) throw new RefusG1G2(`état inconnu : ${nom} (attendu : ${Object.keys(ETATS_G1G2).join(', ')})`);
  const j = JSON.parse(fs.readFileSync(FICHIER_RELEVES, 'utf8'));
  const rel = releverLocal(RELEVES_G1G2);
  let ecarts = 0;
  for (const id of RELEVES_G1G2) {
    const attendu = j.releves[id]?.etats?.[nom];
    if (!attendu) throw new RefusG1G2(`${id} : aucun attendu rangé pour ${nom}.`);
    const conforme = rel[id].empreinte === attendu.empreinte;
    if (!conforme) ecarts += 1;
    console.log(`${id} ${conforme ? 'conforme' : 'ÉCART'} ${rel[id].empreinte.slice(0, 8)} (attendu ${attendu.empreinte.slice(0, 8)})`);
    if (!conforme) {
      rel[id].requetes.forEach((q, i) => {
        if (q.empreinte !== attendu.requetes[i]) console.log(`  requête ${i + 1} : ${q.empreinte.slice(0, 8)} au lieu de ${String(attendu.requetes[i]).slice(0, 8)}`);
      });
    }
  }
  console.log(ecarts ? `${nom} : ${ecarts} relevé(s) en écart.` : `${nom} : ${RELEVES_G1G2.length} relevés conformes.`);
  return ecarts ? 1 : 0;
}

export function lireSectionProduction(texte, id) {
  const t = texte.split(CR).join('');
  const debut = t.search(new RegExp(`^## ${id}\\b`, 'm'));
  if (debut < 0) throw new RefusG1G2(`section ${id} absente du relevé de production.`);
  const suite = t.slice(debut + 3);
  const fin = suite.search(/^## /m);
  const section = fin < 0 ? suite : suite.slice(0, fin);
  const bloc = section.match(/```sql\n([\s\S]*?)```/);
  if (!bloc) throw new RefusG1G2(`requête de ${id} absente du relevé de production.`);
  const rangs = section.split(NL).filter((l) => l.startsWith('| ') && !/^\|\s*-/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  return { requete: bloc[1].trim(), entete: rangs[0], rangs: rangs.slice(1) };
}

const bool = (v) => ({ oui: 't', non: 'f', true: 't', false: 'f' }[v] ?? v);

function comparerProduction(fichier) {
  const texte = fs.readFileSync(fichier, 'utf8');
  let ecarts = 0;
  const sortie = [];
  for (const id of ['R-03', 'R-04']) {
    const p = lireSectionProduction(texte, id);
    const local = psql(p.requete.replace(/;\s*$/, '') + ';', { lecture: true }).split(NL).filter(Boolean).map((l) => l.split('|'));
    const cle = (r) => r[0];
    const prod = new Map(p.rangs.map((r) => [cle(r), r.map(bool)]));
    const loc = new Map(local.map((r) => [cle(r), r.map(bool)]));
    for (const k of [...new Set([...prod.keys(), ...loc.keys()])].sort()) {
      const a = prod.get(k);
      const b = loc.get(k);
      const diff = !a || !b ? [a ? 'absente en local' : 'absente en production'] : p.entete.map((c, i) => (a[i] !== b[i] ? `${c} prod ${a[i]} local ${b[i]}` : null)).filter(Boolean);
      if (diff.length) ecarts += 1;
      sortie.push(`${diff.length ? 'ÉCART' : 'ok   '} ${id} ${k}${diff.length ? ` : ${diff.join(' ; ')}` : ''}`);
    }
  }
  console.log(sortie.join(NL));
  console.log(ecarts ? `${ecarts} ligne(s) en écart.` : 'Aucun écart.');
  return ecarts ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [commande, ...reste] = process.argv.slice(2);
  try {
    if (commande === 'plan' && !reste.length) process.exitCode = plan();
    else if (commande === 'construire' && !reste.length) process.exitCode = construire();
    else if (commande === 'appliquer' && reste.length === 1) process.exitCode = appliquer(reste[0]);
    else if (commande === 'releves' && reste.length === 1) process.exitCode = ranger(reste[0]);
    else if (commande === 'verifier' && reste.length === 1) process.exitCode = verifier(reste[0]);
    else if (commande === 'retours' && !reste.length) process.exitCode = exercerRetours();
    else if (commande === 'comparer-prod' && reste.length === 1) process.exitCode = comparerProduction(reste[0]);
    else {
      console.error('Usage : node devenv/scripts/base-g1g2.mjs plan | construire | appliquer <M1..M5> | releves <etat> | comparer-prod <releves-prod.md>');
      process.exitCode = 2;
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
