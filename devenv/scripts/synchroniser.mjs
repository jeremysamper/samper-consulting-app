// Synchronisation du schéma de la base locale (lot P0-B1-E2, Samper Schema Sync).
//
//   npm run db:synchroniser             reconstruit la base locale depuis le snapshot
//                                       et le manifeste, puis la valide
//   npm run db:synchroniser:plan        inspecte la séquence sans rien écrire ni exécuter
//   node devenv/scripts/synchroniser.mjs preparer <supabase/migrations/fichier.sql> [--commit <ref>]
//                                       prépare l'entrée d'une future migration (rien n'est écrit)
//   node devenv/scripts/synchroniser.mjs verifier
//                                       refuse si la dernière synchronisation n'a pas abouti
//
// Déroulé, fermé par défaut, sans aucune connexion distante :
//   1. garde : options, variables d'environnement et configuration locales ;
//   2. manifeste : chaque migration relue dans le commit cible (objets git du
//      poste, jamais de fetch), empreinte, contenu, dépendances ; séquence locale
//      comparée au manifeste (fichier hors manifeste, retour arrière, empreinte) ;
//      en mode plan, on s'arrête ici ;
//   3. verrou : la base locale est réservée pendant toute la séquence (copie,
//      remise à zéro, validation) ; refus si un autre dossier la tient ;
//   4. cible : identité réelle de la base confirmée (marqueur du semis) ;
//   5. copies : les migrations approuvées sont écrites dans la séquence locale ;
//   6. reconstruction : remise à zéro complète depuis le snapshot (aucune
//      application partielle sur une base déjà modifiée) ;
//   7. validation : historique des migrations dans l'ordre du manifeste,
//      protections de la sandbox présentes (liste blanche pg_net, stockage,
//      marqueur, personas, données synthétiques), écart de schéma attribué.
// En cas d'échec, l'état est écrit dans devenv/.synchronisation-etat.json (non
// versionné) et test:rls, test:e2e refusent de partir jusqu'à une
// synchronisation réussie. Une interruption se rattrape en relançant la
// commande : elle repart toujours du snapshot.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DOSSIER_DEVENV, PROJET_LOCAL, RefusGarde, verifierArguments, verifierEnvironnement,
  verifierConfiguration, verifierTout, lireIdentiteBase,
} from './garde-local.mjs';
import {
  FICHIER_MANIFESTE, DOSSIER_MIGRATIONS, RACINE_DEPOT, chargerManifeste, verifierSources,
  planifier, versionsAttendues, lireSourceGit, controlerContenu, effetsStatiques, empreinte,
  verifierCheminSource, RefusManifeste,
} from './manifeste.mjs';
import { prendre, liberer, decrire, RefusVerrou } from './verrou.mjs';

export const DUREE_SYNCHRO_MS = 2 * 3600 * 1000;

export class RefusSynchro extends Error {
  constructor(message) {
    super(`Synchronisation : ${message}`);
    this.name = 'RefusSynchro';
  }
}

/** Fichier d'état de la dernière synchronisation. SAMPER_SYNCHRO_ETAT sert aux tests. */
export function fichierEtat(env = process.env) {
  return env.SAMPER_SYNCHRO_ETAT || path.join(DOSSIER_DEVENV, '.synchronisation-etat.json');
}

export function ecrireEtat(etat, fichier = fichierEtat()) {
  fs.writeFileSync(fichier, JSON.stringify({ ...etat, quand: new Date().toISOString() }, null, 2) + '\n');
}

export function lireEtat(fichier = fichierEtat()) {
  try { return JSON.parse(fs.readFileSync(fichier, 'utf8')); } catch { return null; }
}

/** Les tests de la base refusent de partir quand la dernière synchronisation n'a pas abouti. */
export function verifierEtat(fichier = fichierEtat()) {
  const e = lireEtat(fichier);
  if (e && e.etat !== 'valide') {
    throw new RefusSynchro(`la dernière synchronisation n'a pas abouti (état « ${e.etat} », étape « ${e.etape} », ${e.quand}) : ${e.message || 'interrompue'}. Les tests de la base attendent une synchronisation réussie : relancer « npm run db:synchroniser ».`);
  }
  return e;
}

/** Étapes 1 et 2 : lecture seule, sans base ni verrou. */
export function planifierSynchronisation({ fichier = FICHIER_MANIFESTE, dossier = DOSSIER_MIGRATIONS, lire } = {}) {
  const manifeste = chargerManifeste(fichier);
  const sources = verifierSources(manifeste, lire ? { lire } : undefined);
  const etapes = planifier(manifeste, { dossier });
  return { manifeste, sources, etapes };
}

export function ecrireCopies({ etapes, sources, dossier = DOSSIER_MIGRATIONS }) {
  const ecrites = [];
  for (const e of etapes.filter((x) => x.etat === 'a-ecrire')) {
    const s = sources.find((x) => x.migration.fichierLocal === e.fichier);
    if (!s) throw new RefusSynchro(`copie ${e.fichier} sans source vérifiée.`);
    fs.writeFileSync(path.join(dossier, e.fichier), s.texteLocal);
    ecrites.push(e.fichier);
  }
  return ecrites;
}

function decrireEtapes(etapes) {
  return etapes.map((e, i) => `  ${String(i + 1).padStart(2)}. ${e.fichier}  [${e.nature}${e.id ? ` ${e.id}` : ''}, ${e.etat}, ${e.sha256.slice(0, 12)}]`).join('\n');
}

/** Étape 7 : la base reconstruite correspond au manifeste et garde ses protections. */
export async function validerBase(manifeste) {
  const { psql } = await import('../tests/outils.mjs');
  const { comparer, comparerStockage, attribuerTout } = await import('./comparer-schema.mjs');
  const { PERSONAS } = await import('./generer-donnees.mjs');
  const { PARAMETRES_TESTS } = await import('./parametres-tests.mjs');
  const fautes = [];
  const rapport = {};

  const historique = psql('select string_agg(version, \' \' order by version) from supabase_migrations.schema_migrations;');
  rapport.historique = historique.split(' ').length;
  if (historique !== versionsAttendues(manifeste).join(' ')) fautes.push(`historique des migrations « ${historique} » au lieu de « ${versionsAttendues(manifeste).join(' ')} »`);

  const listeBlanche = psql("select coalesce((select tgenabled::text from pg_trigger where tgname = 'pg_net_liste_blanche' and tgrelid = 'net.http_request_queue'::regclass), 'absent') || ' ' || (to_regprocedure('devenv.pg_net_liste_blanche()') is not null)::text;");
  rapport.listeBlanchePgNet = listeBlanche;
  if (listeBlanche !== 'O true') fautes.push(`liste blanche pg_net absente ou désactivée (${listeBlanche})`);

  const s = comparerStockage(psql);
  rapport.stockage = { elements: s.elements, seulementProduction: s.seulementProduction.length, seulementLocal: s.seulementLocal.length };

  const identite = lireIdentiteBase();
  if (identite !== PROJET_LOCAL) fautes.push(`marqueur de la base : ${identite ?? 'absent'}`);

  const courriels = PERSONAS.map((p) => `'${p.email.replace(/'/g, "''")}'`).join(', ');
  const personas = Number(psql(`select count(*) from auth.users where email in (${courriels});`));
  rapport.personas = `${personas}/${PERSONAS.length}`;
  if (personas !== PERSONAS.length) fautes.push(`personas : ${personas} sur ${PERSONAS.length}`);

  const parametres = psql("select string_agg(cle || '=' || valeur, ' ' order by cle) from devenv.identite where cle in ('reference', 'graine', 'taille');");
  const attendus = `graine=${PARAMETRES_TESTS.graine} reference=${PARAMETRES_TESTS.reference} taille=${PARAMETRES_TESTS.taille}`;
  const shifts = Number(psql('select count(*) from public.shifts;'));
  rapport.donnees = { parametres, shifts };
  if (parametres !== attendus || !(shifts > 0)) fautes.push(`données synthétiques inattendues (${parametres}, ${shifts} shifts)`);

  const d = comparer({ manifeste });
  // Schéma et stockage attribués ensemble : un effet sur une policy de
  // storage.objects laisse sa trace au niveau du stockage (P0-B-11).
  const a = attribuerTout(d, s, manifeste);
  const stockageNonAttribues = a.nonAttribues.filter((x) => s.ecarts.includes(x)).length;
  rapport.stockage.nonAttribues = stockageNonAttribues;
  rapport.schema = {
    lignesReference: d.lignesReference,
    ecarts: d.seulementReference.length + d.seulementLocal.length,
    attribues: a.attribues,
    nonAttribues: a.nonAttribues.length - stockageNonAttribues,
    effetsSansTrace: a.effetsSansTrace.length,
  };
  if (stockageNonAttribues) fautes.push(`stockage différent du relevé de production sans migration du manifeste qui le déclare (${stockageNonAttribues} écarts)`);
  if (a.nonAttribues.length - stockageNonAttribues) fautes.push(`${a.nonAttribues.length - stockageNonAttribues} écarts de schéma non attribués à une migration du manifeste`);
  if (a.effetsSansTrace.length) fautes.push(`${a.effetsSansTrace.length} effets déclarés sans trace dans le schéma ni le stockage`);

  if (fautes.length) {
    const e = new RefusSynchro(`validation refusée :\n  - ${fautes.join('\n  - ')}`);
    e.rapport = rapport;
    e.comparaison = { ...d, attribution: a };
    throw e;
  }
  return rapport;
}

/** Entrée de manifeste pour une future migration : à relire et à compléter, jamais approuvée d'office. */
export function preparerEntree(chemin, { commit, manifeste }) {
  verifierCheminSource(chemin);
  const { texte, blob } = lireSourceGit(commit, chemin);
  let contenu = 'aucun refus';
  try { controlerContenu(texte, chemin); } catch (e) { contenu = e.message; }
  const numero = manifeste.migrations.length + 1;
  const base = path.basename(chemin, '.sql');
  return {
    controleContenu: contenu,
    entree: {
      id: base,
      source: { gitCommit: commit, chemin, blob },
      sha256: empreinte(texte),
      sha256Local: empreinte(texte),
      fichierLocal: `202612021${String(numero).padStart(5, '0')}_app_${base}.sql`,
      dependances: [],
      adaptations: [],
      inspection: { statut: 'a-inspecter', date: null, par: null, constats: [] },
      production: { statut: 'inconnue', preuves: [] },
      effets: effetsStatiques(texte),
    },
  };
}

function option(nom) {
  const i = process.argv.indexOf(`--${nom}`);
  return i > 0 ? process.argv[i + 1] : null;
}

async function synchroniser({ planSeul }) {
  // 1. Garde, sans base : une cible distante est refusée avant toute lecture.
  verifierArguments(process.argv.slice(2));
  verifierEnvironnement();
  verifierConfiguration();
  // 2. Manifeste et séquence.
  const { manifeste, sources, etapes } = planifierSynchronisation();
  console.log(`Manifeste v${manifeste.manifestVersion} : snapshot du ${manifeste.snapshot.date}, cible ${manifeste.target.gitCommit.slice(0, 12)} (${manifeste.target.gitRef}), ${manifeste.migrations.length} migrations approuvées.`);
  console.log(`Séquence de la base locale (${etapes.length} fichiers) :\n${decrireEtapes(etapes)}`);
  console.log(`Parité avec la production actualisée : ${manifeste.target.productionVerification === 'verifiee' ? 'vérifiée' : 'non vérifiée'}.`);
  if (planSeul) {
    console.log('Mode plan : rien n\'a été écrit, aucune base n\'a été touchée.');
    return;
  }
  // 3. Verrou pendant toute la séquence.
  const r = prendre({ motif: 'synchronisation du schéma (db:synchroniser)', dureeMs: DUREE_SYNCHRO_MS });
  if (!r.pris) throw new RefusVerrou(`${decrire(r.verrou)}. La synchronisation est refusée pour ne pas casser le travail de ce dossier.`);
  let etape = 'cible';
  try {
    ecrireEtat({ etat: 'en-cours', etape, manifeste: empreinte(fs.readFileSync(FICHIER_MANIFESTE, 'utf8')) });
    // 4. Cible locale vérifiée.
    verifierTout({ avantDestruction: true });
    // 5. Copies.
    etape = 'copies';
    ecrireEtat({ etat: 'en-cours', etape });
    const ecrites = ecrireCopies({ etapes, sources });
    planifier(manifeste, { exigerComplet: true });
    console.log(ecrites.length ? `Copies écrites : ${ecrites.join(', ')}.` : 'Copies locales déjà conformes au manifeste.');
    // 6. Reconstruction complète depuis le snapshot.
    etape = 'reconstruction';
    ecrireEtat({ etat: 'en-cours', etape });
    const reset = spawnSync(process.execPath, [path.join(DOSSIER_DEVENV, 'scripts', 'supabase-local.mjs'), 'reinitialiser-tests'], { stdio: 'inherit' });
    if (reset.status !== 0) throw new RefusSynchro('remise à zéro échouée (voir ci-dessus).');
    // 7. Validation.
    etape = 'validation';
    ecrireEtat({ etat: 'en-cours', etape });
    const rapport = await validerBase(manifeste);
    ecrireEtat({ etat: 'valide', etape: 'terminee', rapport });
    console.log(`Validation : historique ${rapport.historique} migrations dans l'ordre du manifeste ; liste blanche pg_net ${rapport.listeBlanchePgNet} ; stockage ${rapport.stockage.elements} éléments, ${rapport.stockage.seulementProduction + rapport.stockage.seulementLocal} écart(s) avec le relevé de production, ${rapport.stockage.nonAttribues} non attribué(s) ; personas ${rapport.personas} ; ${rapport.donnees.shifts} shifts (${rapport.donnees.parametres}).`);
    console.log(`Schéma : ${rapport.schema.ecarts} lignes d'écart avec le snapshot, toutes attribuées (${Object.entries(rapport.schema.attribues).map(([k, n]) => `${k} ${n}`).join(', ')}), 0 effet déclaré sans trace.`);
    console.log('Synchronisation réussie. Parité avec la production actualisée : non vérifiée (aucun relevé distant).');
  } catch (e) {
    ecrireEtat({ etat: 'echec', etape, message: e.message.split('\n')[0] });
    if (e.comparaison) {
      for (const x of e.comparaison.attribution.nonAttribues.slice(0, 30)) console.error(`  non attribué > [${x.cote}] ${x.cle} : ${x.ligne.slice(0, 140)}`);
      for (const x of e.comparaison.attribution.effetsSansTrace) console.error(`  sans trace > ${x.migration} : ${x.effet}`);
    }
    throw new RefusSynchro(`${e.message}\nÉtat : échec à l'étape « ${etape} ». La base locale peut être dans un état intermédiaire : relancer « npm run db:synchroniser » (reconstruction complète depuis le snapshot). Aucune connexion distante n'a été tentée.`);
  } finally {
    if (!r.deja) {
      try { liberer(); } catch { /* repris après expiration */ }
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const premier = process.argv[2];
  const commande = premier && !premier.startsWith('--') ? premier : 'synchroniser';
  try {
    if (commande === 'synchroniser') {
      await synchroniser({ planSeul: process.argv.includes('--plan') });
    } else if (commande === 'verifier') {
      const e = verifierEtat();
      if (e) console.log(`Synchronisation : dernière synchronisation réussie (${e.quand}).`);
    } else if (commande === 'preparer') {
      const chemin = process.argv[3];
      const manifeste = chargerManifeste();
      const ref = option('commit') || manifeste.target.gitCommit;
      const r = spawnSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], { cwd: RACINE_DEPOT, encoding: 'utf8' });
      if (r.status !== 0) throw new RefusManifeste(`référence ${ref} inconnue sur ce poste (aucune récupération distante n'est faite).`);
      const p = preparerEntree(chemin, { commit: r.stdout.trim(), manifeste });
      console.log(`Contrôle du contenu : ${p.controleContenu}`);
      console.log('Entrée à relire, inspecter et compléter avant de la verser au manifeste (inspection.statut reste « a-inspecter » tant que la revue n\'est pas faite) :');
      console.log(JSON.stringify(p.entree, null, 2));
    } else {
      console.error('Usage : node devenv/scripts/synchroniser.mjs [--plan] | verifier | preparer <supabase/migrations/fichier.sql> [--commit <ref>]');
      process.exit(2);
    }
  } catch (e) {
    console.error(e instanceof RefusGarde || e instanceof RefusManifeste || e instanceof RefusVerrou || e instanceof RefusSynchro ? e.message : `Synchronisation : ${e.message}`);
    process.exit(1);
  }
}
