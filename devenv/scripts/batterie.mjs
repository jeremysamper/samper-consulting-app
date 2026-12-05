// Lanceur de la batterie complète (B1-QA, QA-B10).
//
//   node devenv/scripts/batterie.mjs [--passages=2] [--generations] [--enregistrer]
//                                    [--seulement=lint,test:unit,...]
//
// Joue chaque commande une fois par passage, dans l'ordre, sans relance. Une
// commande en échec n'arrête pas la batterie : les suivantes sont jouées, et le
// bilan la porte. La batterie échoue (code 1) si :
//   - une commande rend un code non nul ;
//   - une phase de tests n'exécute pas tous ses tests attendus. Chaque fichier de
//     test attendu (liste statique, plus bas) doit avoir au moins un test exécuté
//     dans sa phase, à chaque passage. La trace vient des rapporteurs (variable
//     SAMPER_BATTERIE_TRACE, devenv/tests/trace-rapporteur.mjs) ;
//   - le nombre de tests exécutés d'un fichier varie d'un passage à l'autre, ou
//     passe sous la référence versionnée devenv/tests/attendus-batterie.json ;
//   - un verrou mortel apparaît au journal du conteneur Postgres local.
//
// Elle ne s'arrête qu'entre deux commandes, jamais pendant une commande, qui peut
// tenir la base dans un état transitoire (observation 0514) :
//   - fichier devenv/.batterie/ARRET : la commande en cours finit, puis arrêt
//     propre (code 3). C'est la seule façon sûre d'arrêter la batterie. Le
//     lanceur traite Ctrl+C et SIGTERM de la même façon. Sous Linux et macOS,
//     chaque commande tourne dans son propre groupe de processus, hors de portée
//     du signal. Sous Windows, Ctrl+C atteint toute la console, commande en
//     cours comprise : un processus détaché y perd sa sortie redirigée (essai
//     du 05.12.2026), donc la commande n'est pas détachée ;
//   - garde d'état (code 4) : avant chaque commande et à la fin, les relevés de
//     schéma R-02 à R-06 et R-18 (devenv/scripts/releves.mjs) doivent garder
//     l'empreinte de référence. Elle est prise juste après le premier
//     db:synchroniser (base reconstruite depuis le snapshot et le manifeste), ou
//     au départ si la sélection n'a pas db:synchroniser. Un test qui aurait
//     laissé une policy, un droit, un déclencheur ou une fonction arrête la
//     batterie avant la commande suivante ;
//   - verrou de la base locale (code 6) : pris au départ s'il est libre, prolongé
//     avant chaque commande, rendu à la fin s'il a été pris ici. Refus au départ
//     si un autre dossier le tient.
//
// --generations : construit V0, V1 et V2 (devenv/scripts/generations-pwa.mjs)
// avant le premier passage, et retire leurs worktrees à la fin. V2 est le
// dossier courant : à lancer après le dernier commit de src/.
// --enregistrer : si tout est vert, écrit la référence des nombres de tests par
// fichier (devenv/tests/attendus-batterie.json), à versionner.
// --seulement : sous-ensemble des commandes, pour un essai court ; seules leurs
// phases sont vérifiées, et la référence n'est jamais écrite.
//
// Sorties dans devenv/.batterie/<horodatage>/ (non versionné) : un journal et une
// trace par commande, bilan.json, et un résumé ligne à ligne sur la sortie.
// Aucune connexion distante : commandes locales, docker local.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CONTENEUR_DB } from './garde-local.mjs';
import { prendre, liberer, lireVerrou, decrire, proprietaireCourant } from './verrou.mjs';
import { releverLocal, empreinteEnsemble, GARDE_BATTERIE } from './releves.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOSSIER = path.join(RACINE, 'devenv', '.batterie');
const FICHIER_ARRET = path.join(DOSSIER, 'ARRET');
const FICHIER_REFERENCE = path.join(RACINE, 'devenv', 'tests', 'attendus-batterie.json');
const NL = String.fromCharCode(10);
const WINDOWS = process.platform === 'win32';
const NPM = WINDOWS ? 'npm.cmd' : 'npm';
const NPX = WINDOWS ? 'npx.cmd' : 'npx';
const PROLONGATION_MS = 3 * 3600 * 1000;

// npm.cmd et npx.cmd passent par le shell sous Windows (exigé par Node pour un .cmd).
const npm = (nom, phases = []) => ({ nom, exe: NPM, args: ['run', nom], phases, shell: WINDOWS });
export const COMMANDES = [
  npm('lint'),
  npm('test:unit', ['unit']),
  npm('build'),
  { nom: 'build:demo', exe: NPX, args: ['vite', 'build', '--mode', 'demo'], phases: [], shell: WINDOWS },
  npm('build:localpwa'),
  npm('db:synchroniser:plan'),
  npm('db:synchroniser'),
  npm('db:comparer-schema'),
  npm('db:reproductibilite'),
  npm('db:inventaire-securite'),
  npm('db:reset:tests'),
  npm('test:rls', ['comportement', 'schema']),
  npm('test:e2e', ['e2e']),
  npm('test:pwa', ['pwa']),
];

// Rapporteur de trace ajouté à test:unit seulement : le script npm reste tel quel.
const TRACE_UNIT = [
  '--test-reporter=spec', '--test-reporter-destination=stdout',
  '--test-reporter=./devenv/tests/trace-rapporteur.mjs', '--test-reporter-destination=stdout',
].join(' ');

class Refus extends Error {
  constructor(message, code = 2) {
    super(message);
    this.code = code;
  }
}

function options(argv) {
  const o = { passages: 2, generations: false, enregistrer: false, seulement: null };
  for (const a of argv) {
    let m;
    if ((m = a.match(/^--passages=(\d+)$/))) o.passages = Number(m[1]);
    else if (a === '--generations') o.generations = true;
    else if (a === '--enregistrer') o.enregistrer = true;
    else if ((m = a.match(/^--seulement=(.+)$/))) o.seulement = m[1].split(',').map((s) => s.trim()).filter(Boolean);
    else throw new Refus(`option inconnue : ${a}. Usage : node devenv/scripts/batterie.mjs [--passages=2] [--generations] [--enregistrer] [--seulement=lint,test:unit]`);
  }
  if (o.passages < 1 || o.passages > 9) throw new Refus('--passages : entre 1 et 9');
  if (o.seulement) {
    const inconnues = o.seulement.filter((n) => !COMMANDES.some((c) => c.nom === n));
    if (inconnues.length) throw new Refus(`--seulement : commande inconnue ${inconnues.join(', ')} (attendu : ${COMMANDES.map((c) => c.nom).join(', ')})`);
  }
  if (o.seulement && o.enregistrer) throw new Refus('--enregistrer demande la batterie complète, sans --seulement');
  return o;
}

// ---------------------------------------------------------------- attendus

function parcourir(dossier, filtre, acc = []) {
  for (const e of fs.readdirSync(dossier, { withFileTypes: true })) {
    const p = path.join(dossier, e.name);
    if (e.isDirectory()) parcourir(p, filtre, acc);
    else if (filtre(e.name)) acc.push(path.relative(RACINE, p).split(path.sep).join('/'));
  }
  return acc;
}

// Un appel de test hors schéma : test(, it(, describe( ou testComportement(, pas
// précédé d'un point ni d'un identifiant (regex.test( ou testSchema( exclus).
const APPEL_COMPORTEMENT = /(?<![\w.$])(test|it|describe|testComportement)(\.(only|todo|skip))?\(/;

/**
 * Fichiers attendus par phase, relus sur le disque à chaque lancement :
 * - unit : src/**\/*.test.mjs (test:unit) ;
 * - comportement : devenv/tests/*.test.mjs qui déclarent un test hors testSchema ;
 * - schema : devenv/tests/*.test.mjs qui déclarent testSchema( (même règle que
 *   devenv/scripts/tests-securite.mjs) ;
 * - e2e : e2e/*.e2e.mjs ; pwa : e2e/pwa/*.pwa.mjs (testMatch des configurations).
 */
export function attendusStatiques() {
  const rls = fs.readdirSync(path.join(RACINE, 'devenv', 'tests')).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `devenv/tests/${f}`);
  const contenu = (f) => fs.readFileSync(path.join(RACINE, f), 'utf8');
  return {
    unit: parcourir(path.join(RACINE, 'src'), (n) => n.endsWith('.test.mjs')).sort(),
    comportement: rls.filter((f) => APPEL_COMPORTEMENT.test(contenu(f))),
    schema: rls.filter((f) => contenu(f).includes('testSchema(')),
    e2e: fs.readdirSync(path.join(RACINE, 'e2e')).filter((f) => f.endsWith('.e2e.mjs')).sort().map((f) => `e2e/${f}`),
    pwa: fs.readdirSync(path.join(RACINE, 'e2e', 'pwa')).filter((f) => f.endsWith('.pwa.mjs')).sort().map((f) => `e2e/pwa/${f}`),
  };
}

function lireTrace(fichier) {
  if (!fs.existsSync(fichier)) return [];
  return fs.readFileSync(fichier, 'utf8').split(NL).filter(Boolean).map((l) => JSON.parse(l));
}

/**
 * Compte par phase et par fichier : exécutés (réussis + échoués), ignorés, todo.
 * Un élément « fichier » (fichier sans test dans la phase, trace-rapporteur.mjs)
 * ne compte pas : il ne crée aucune entrée.
 */
function compter(trace) {
  const r = {};
  for (const t of trace) {
    if (t.statut === 'fichier') continue;
    const f = ((r[t.phase] ||= {})[t.fichier] ||= { executes: 0, reussis: 0, echoues: 0, ignores: 0, todo: 0 });
    if (t.statut === 'reussi') { f.reussis += 1; f.executes += 1; } else if (t.statut === 'echoue') { f.echoues += 1; f.executes += 1; } else if (t.statut === 'ignore') f.ignores += 1;
    else f.todo += 1;
  }
  return r;
}

// ------------------------------------------------------------------ outils

const horodatage = () => new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
const secondes = (ms) => Math.round(ms / 1000);

let arretDemande = false;
function demandeArret(signal) {
  if (!arretDemande) console.log(JSON.stringify({ arret: 'demandé', signal, effet: 'la commande en cours finit, puis la batterie s\'arrête' }));
  arretDemande = true;
}

/** Joue une commande, sortie dans un journal (propre groupe de processus hors Windows). */
function jouer(commande, journal, env) {
  return new Promise((resolve) => {
    const fd = fs.openSync(journal, 'w');
    const debut = Date.now();
    const enfant = spawn(commande.exe, commande.args, {
      cwd: RACINE, env, shell: Boolean(commande.shell), detached: !WINDOWS, windowsHide: true, stdio: ['ignore', fd, fd],
    });
    enfant.on('error', (e) => { fs.closeSync(fd); resolve({ code: null, erreur: e.message, dureeMs: Date.now() - debut }); });
    enfant.on('close', (code) => { fs.closeSync(fd); resolve({ code, dureeMs: Date.now() - debut }); });
  });
}

function etatBase() {
  const r = releverLocal(GARDE_BATTERIE);
  return { empreinte: empreinteEnsemble(r, GARDE_BATTERIE), parReleve: Object.fromEntries(GARDE_BATTERIE.map((id) => [id, r[id].empreinte])) };
}

function verrousMortels(depuis) {
  const r = spawnSync('docker', ['logs', '--since', depuis, CONTENEUR_DB], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) return { erreur: (r.stderr || '').trim() || `code ${r.status}` };
  return { nombre: (`${r.stdout}${NL}${r.stderr}`.match(/deadlock detected/gi) || []).length };
}

// ---------------------------------------------------------------- batterie

async function batterie(o) {
  if (fs.existsSync(FICHIER_ARRET)) throw new Refus(`le fichier ${path.relative(RACINE, FICHIER_ARRET)} existe déjà : retirez-le avant de lancer la batterie`);
  const commandes = o.seulement ? COMMANDES.filter((c) => o.seulement.includes(c.nom)) : COMMANDES;
  const toucheBase = commandes.some((c) => c.nom.startsWith('db:') || ['test:rls', 'test:e2e', 'test:pwa'].includes(c.nom));
  const sortie = path.join(DOSSIER, horodatage());
  fs.mkdirSync(sortie, { recursive: true });
  const debut = new Date();
  const depuisDocker = new Date(debut.getTime() - 1000).toISOString();
  const bilan = { debut: debut.toISOString(), options: o, sortie: path.relative(RACINE, sortie).split(path.sep).join('/'), commandes: [], gardes: [], echecs: [], notes: [] };
  const ecrireBilan = () => fs.writeFileSync(path.join(sortie, 'bilan.json'), JSON.stringify(bilan, null, 2) + NL);
  const annoncer = (ligne) => { console.log(JSON.stringify(ligne)); };

  // Verrou de la base locale.
  let verrouPrisIci = false;
  if (toucheBase) {
    const r = prendre({ motif: 'batterie B1-QA (devenv/scripts/batterie.mjs)', dureeMs: PROLONGATION_MS });
    if (!r.pris) throw new Refus(`verrou de la base locale ${decrire(r.verrou)} : batterie refusée`, 6);
    verrouPrisIci = !r.deja;
    bilan.verrou = { proprietaire: proprietaireCourant(), prisIci: verrouPrisIci };
  }

  const finir = (code, raison) => {
    bilan.fin = new Date().toISOString();
    bilan.code = code;
    if (raison) bilan.raison = raison;
    if (toucheBase) {
      const v = verrousMortels(depuisDocker);
      bilan.verrousMortels = v;
      if (v.erreur) bilan.echecs.push(`journal du conteneur ${CONTENEUR_DB} illisible : ${v.erreur}`);
      else if (v.nombre) bilan.echecs.push(`${v.nombre} verrou(s) mortel(s) au journal du conteneur ${CONTENEUR_DB}`);
      if (bilan.echecs.length && bilan.code === 0) bilan.code = 1;
    }
    if (verrouPrisIci) {
      try { liberer(); } catch (e) { bilan.notes.push(`verrou non rendu : ${e.message}`); }
    }
    ecrireBilan();
    annoncer({ fin: true, code: bilan.code, raison: bilan.raison, echecs: bilan.echecs, notes: bilan.notes, bilan: path.relative(RACINE, path.join(sortie, 'bilan.json')).split(path.sep).join('/') });
    return bilan.code;
  };

  // Garde d'état : référence au départ, remplacée après le premier db:synchroniser.
  let reference = null;
  let referenceDepart = null;
  const syncDansSelection = commandes.some((c) => c.nom === 'db:synchroniser');
  if (toucheBase) {
    try {
      referenceDepart = etatBase();
    } catch (e) {
      return finir(4, `garde d'état illisible au départ : ${e.message}`);
    }
    bilan.gardes.push({ quand: 'départ', ...referenceDepart });
    if (!syncDansSelection) reference = referenceDepart;
  }
  const garder = (passage, avant) => {
    if (!reference) return null;
    let etat;
    try { etat = etatBase(); } catch (e) { return `garde d'état illisible avant ${avant} (passage ${passage}) : ${e.message}`; }
    if (etat.empreinte === reference.empreinte) return null;
    const differents = GARDE_BATTERIE.filter((id) => etat.parReleve[id] !== reference.parReleve[id]);
    bilan.gardes.push({ quand: `avant ${avant}, passage ${passage}`, ...etat, differents });
    return `état de la base changé avant ${avant} (passage ${passage}) : ${differents.join(', ')} différent(s) de la référence`;
  };

  // Générations PWA (V0, V1, V2), avant le premier passage.
  if (o.generations) {
    const journal = path.join(sortie, 'generations.txt');
    annoncer({ commande: 'generations-pwa', etat: 'en cours' });
    const r = await jouer({ exe: process.execPath, args: [path.join('devenv', 'scripts', 'generations-pwa.mjs')] }, journal, process.env);
    bilan.generations = { code: r.code, secondes: secondes(r.dureeMs), journal: path.basename(journal) };
    annoncer({ commande: 'generations-pwa', code: r.code, secondes: secondes(r.dureeMs) });
    if (r.code !== 0) bilan.echecs.push('générations PWA en échec : test:pwa ne peut pas tout jouer');
  }

  const attendus = attendusStatiques();
  bilan.attendus = Object.fromEntries(Object.entries(attendus).map(([p, l]) => [p, l.length]));
  const comptes = [];

  // Rend { code, raison } pour un arrêt entre deux commandes, null si tout a été joué.
  const passages = async () => {
    for (let passage = 1; passage <= o.passages; passage += 1) {
      const comptesPassage = {};
      comptes.push(comptesPassage);
      for (const c of commandes) {
        if (arretDemande || fs.existsSync(FICHIER_ARRET)) return { code: 3, raison: `arrêt demandé avant ${c.nom} (passage ${passage})` };
        const g = garder(passage, c.nom);
        if (g) return { code: 4, raison: g };
        if (toucheBase) {
          const v = prendre({ motif: 'batterie B1-QA (devenv/scripts/batterie.mjs)', dureeMs: PROLONGATION_MS });
          if (!v.pris) return { code: 6, raison: `verrou de la base locale ${decrire(v.verrou)} avant ${c.nom}` };
        }
        const base = `p${passage}-${c.nom.replace(/:/g, '_')}`;
        const fichierTrace = path.join(sortie, `${base}.trace.jsonl`);
        const env = { ...process.env, SAMPER_BATTERIE_TRACE: fichierTrace };
        if (c.nom === 'test:unit') env.NODE_OPTIONS = [process.env.NODE_OPTIONS, TRACE_UNIT].filter(Boolean).join(' ');
        annoncer({ passage, commande: c.nom, etat: 'en cours' });
        const r = await jouer(c, path.join(sortie, `${base}.txt`), env);
        const ligne = { passage, commande: c.nom, code: r.code, secondes: secondes(r.dureeMs), journal: `${base}.txt` };
        if (r.erreur) ligne.erreur = r.erreur;
        if (r.code !== 0) bilan.echecs.push(`${c.nom} (passage ${passage}) : code ${r.code}${r.erreur ? `, ${r.erreur}` : ''}`);

        if (c.phases.length) {
          const parPhase = compter(lireTrace(fichierTrace));
          ligne.phases = {};
          for (const phase of c.phases) {
            const fichiers = parPhase[phase] || {};
            comptesPassage[phase] = Object.fromEntries(Object.entries(fichiers).map(([f, n]) => [f, n.executes]));
            const somme = (cle) => Object.values(fichiers).reduce((s, n) => s + n[cle], 0);
            const manquants = attendus[phase].filter((f) => !(fichiers[f]?.executes > 0));
            const horsListe = Object.keys(fichiers).filter((f) => !attendus[phase].includes(f));
            ligne.phases[phase] = { fichiers: Object.keys(fichiers).length, attendus: attendus[phase].length, executes: somme('executes'), reussis: somme('reussis'), echoues: somme('echoues'), ignores: somme('ignores'), todo: somme('todo') };
            if (manquants.length) {
              ligne.phases[phase].manquants = manquants;
              bilan.echecs.push(`${phase} (passage ${passage}) : ${manquants.length} fichier(s) attendu(s) sans test exécuté : ${manquants.join(', ')}`);
            }
            if (somme('ignores')) bilan.echecs.push(`${phase} (passage ${passage}) : ${somme('ignores')} test(s) ignoré(s)`);
            if (horsListe.length) bilan.notes.push(`${phase} (passage ${passage}) : fichier(s) hors de la liste attendue : ${horsListe.join(', ')}`);
          }
        }
        bilan.commandes.push(ligne);
        ecrireBilan();
        annoncer(ligne);

        // Référence de la garde d'état : la base vient d'être reconstruite. Si la
        // reconstruction a échoué, la garde continue sur l'état du départ.
        if (c.nom === 'db:synchroniser' && passage === 1) {
          if (r.code !== 0) {
            reference = referenceDepart;
          } else {
            try { reference = etatBase(); } catch (e) { return { code: 4, raison: `garde d'état illisible après db:synchroniser : ${e.message}` }; }
            bilan.gardes.push({ quand: 'référence, après db:synchroniser (passage 1)', ...reference });
            if (referenceDepart && referenceDepart.empreinte !== reference.empreinte) {
              const differents = GARDE_BATTERIE.filter((id) => referenceDepart.parReleve[id] !== reference.parReleve[id]);
              bilan.notes.push(`la base n'était pas dans l'état synchronisé au départ (${differents.join(', ')}) : une session précédente l'avait laissée modifiée`);
            }
          }
        }
      }
    }
    const g = garder(o.passages, 'la fin');
    return g ? { code: 4, raison: g } : null;
  };

  let arret;
  try {
    arret = await passages();
  } finally {
    if (o.generations) {
      const r = spawnSync(process.execPath, [path.join('devenv', 'scripts', 'generations-pwa.mjs'), '--nettoyer'], { cwd: RACINE, encoding: 'utf8' });
      if (r.status !== 0) bilan.notes.push(`nettoyage des générations PWA : code ${r.status}`);
    }
  }
  if (arret) return finir(arret.code, arret.raison);

  // Constance d'un passage à l'autre et référence versionnée.
  for (const phase of Object.keys(comptes[0] || {})) {
    for (let p = 1; p < comptes.length; p += 1) {
      const a = comptes[0][phase] || {};
      const b = comptes[p][phase] || {};
      const ecarts = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]);
      if (ecarts.length) bilan.echecs.push(`${phase} : nombre de tests différent entre le passage 1 et le passage ${p + 1} : ${ecarts.map((f) => `${f} ${a[f] ?? 0}/${b[f] ?? 0}`).join(', ')}`);
    }
  }
  if (fs.existsSync(FICHIER_REFERENCE)) {
    const ref = JSON.parse(fs.readFileSync(FICHIER_REFERENCE, 'utf8')).phases || {};
    for (const phase of Object.keys(comptes[0] || {})) {
      for (const [f, n] of Object.entries(ref[phase] || {})) {
        const vu = comptes[0][phase]?.[f] ?? 0;
        if (vu < n) bilan.echecs.push(`${phase} : ${f} exécute ${vu} test(s), la référence en attend ${n}`);
        else if (vu > n) bilan.notes.push(`${phase} : ${f} exécute ${vu} test(s), la référence en attend ${n} (à réenregistrer)`);
      }
      for (const f of Object.keys(comptes[0][phase] || {})) if (!(f in (ref[phase] || {}))) bilan.notes.push(`${phase} : ${f} absent de la référence (à réenregistrer)`);
    }
  } else {
    bilan.notes.push('référence devenv/tests/attendus-batterie.json absente : seules la liste statique et la constance entre passages sont vérifiées');
  }

  const code = bilan.echecs.length ? 1 : 0;
  if (o.enregistrer && code === 0) {
    const phases = Object.fromEntries(Object.entries(comptes[0]).map(([p, f]) => [p, Object.fromEntries(Object.entries(f).sort())]));
    fs.writeFileSync(FICHIER_REFERENCE, JSON.stringify({
      description: 'Nombre de tests exécutés par fichier et par phase, relevé par devenv/scripts/batterie.mjs --enregistrer (B1-QA, QA-B10). Un fichier sous ce nombre fait échouer la batterie.',
      enregistre: new Date().toISOString().slice(0, 10),
      phases,
    }, null, 2) + NL);
    bilan.notes.push('référence devenv/tests/attendus-batterie.json enregistrée');
  }
  return finir(code);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.on('SIGINT', () => demandeArret('SIGINT'));
  process.on('SIGTERM', () => demandeArret('SIGTERM'));
  try {
    process.exitCode = await batterie(options(process.argv.slice(2)));
  } catch (e) {
    if (!(e instanceof Refus)) throw e;
    console.error(`Batterie : ${e.message}`);
    const v = lireVerrou();
    if (v && e.code === 6) console.error(`Verrou : ${decrire(v)}`);
    process.exitCode = e.code;
  }
}
