// Manifeste de référence de la base locale (lot P0-B1-E2, Samper Schema Sync).
//
// devenv/supabase/manifeste-reference.json décrit toute la séquence que la CLI
// applique à la base locale (devenv/supabase/migrations/, dans l'ordre des noms) :
//   1. protections posées avant le snapshot (droits par défaut) ;
//   2. le snapshot immuable du 02.12.2026 (schéma de la production nettoyé,
//      réglages des rôles) ;
//   2 bis. l'état de la production que le snapshot ne contient pas, reconstitué
//      juste après lui (policies de storage.objects, lot P0-A.1 ; rangées ici
//      depuis P0-B-11 pour qu'une migration de l'application qui les corrige
//      ne soit pas écrasée par la reconstitution) ;
//   3. les migrations de l'application postérieures au snapshot, inspectées une
//      par une et approuvées, copiées depuis le commit cible (git, lecture
//      locale seulement) sous un nom local qui les range avant les protections ;
//   4. les protections propres à la sandbox (stockage, liste blanche pg_net),
//      posées après tout le reste.
//
// Fermé par défaut : un fichier présent dans la séquence sans figurer au
// manifeste, une empreinte qui change, un fichier de retour arrière, une source
// hors de supabase/migrations/, une dépendance manquante, un contenu qui
// désigne la production, une destination externe ou une donnée réelle : refus.
// Aucune de ces fonctions ne se connecte à une base ni ne récupère quoi que ce
// soit à distance (pas de git fetch : seuls les objets déjà présents sur le
// poste sont lus).
//
// Empreinte : SHA-256 du texte aux fins de ligne LF, pour qu'elle ne dépende
// pas du réglage autocrlf du poste (le dépôt est extrait en CRLF sous Windows).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DOSSIER_DEVENV, REF_PROD, hotesExternes } from './garde-local.mjs';

export const RACINE_DEPOT = path.resolve(DOSSIER_DEVENV, '..');
export const FICHIER_MANIFESTE = path.join(DOSSIER_DEVENV, 'supabase', 'manifeste-reference.json');
export const DOSSIER_MIGRATIONS = path.join(DOSSIER_DEVENV, 'supabase', 'migrations');
export const VERSION_FORMAT = 1;

export class RefusManifeste extends Error {
  constructor(message) {
    super(`Manifeste de référence : ${message}`);
    this.name = 'RefusManifeste';
  }
}

export const lf = (t) => String(t).replace(/\r\n/g, '\n');
export const empreinte = (t) => crypto.createHash('sha256').update(lf(t), 'utf8').digest('hex');

const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const NOM_LOCAL = /^(\d{14})_[a-z0-9_]+\.sql$/;
// appliquee : relevée dans le catalogue de production (version, objets cités), sans
// prétendre que tous les effets ni l'ordre de déploiement sont vérifiés ;
// non-appliquee : écrite dans un lot local, jamais jouée en production.
const STATUTS_PRODUCTION = new Set(['documentee', 'inconnue', 'verifiee', 'appliquee', 'non-appliquee']);
const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Statut de production d'une migration : une preuve et ses limites, jamais plus que le relevé. */
function verifierProduction(x) {
  const p = x.production;
  if (!STATUTS_PRODUCTION.has(p?.statut)) throw new RefusManifeste(`statut de production inconnu pour ${x.id}.`);
  if (p.statut === 'appliquee') {
    if (!DATE_ISO.test(p.verifiedOn || '') || !p.verification || !Array.isArray(p.preuves) || !p.preuves.length) {
      throw new RefusManifeste(`${x.id} : un statut « appliquee » exige verification, verifiedOn (AAAA-MM-JJ) et des preuves.`);
    }
    if (typeof p.deploymentOrderVerified !== 'boolean') throw new RefusManifeste(`${x.id} : deploymentOrderVerified doit être vrai ou faux.`);
  }
}

// ─── Chargement ─────────────────────────────────────────────────────────────

export function chargerManifeste(fichier = FICHIER_MANIFESTE) {
  if (!fs.existsSync(fichier)) throw new RefusManifeste(`fichier absent (${fichier}).`);
  let m;
  try {
    m = JSON.parse(fs.readFileSync(fichier, 'utf8'));
  } catch (e) {
    throw new RefusManifeste(`illisible (${e.message}).`);
  }
  if (m.manifestVersion !== VERSION_FORMAT) throw new RefusManifeste(`version du format ${m.manifestVersion}, attendue ${VERSION_FORMAT}.`);
  if (!Array.isArray(m.snapshot?.fichiers) || !m.snapshot.fichiers.length) throw new RefusManifeste('snapshot.fichiers absent.');
  if (!HEX40.test(m.target?.gitCommit || '')) throw new RefusManifeste('target.gitCommit doit être un identifiant de commit complet.');
  if (!Array.isArray(m.migrations) || !Array.isArray(m.sandboxOverlays)) throw new RefusManifeste('migrations et sandboxOverlays doivent être des listes.');
  const vus = new Set();
  for (const f of [...m.snapshot.fichiers, ...m.sandboxOverlays]) {
    if (!NOM_LOCAL.test(f.fichier || '') || !HEX64.test(f.sha256 || '')) throw new RefusManifeste(`entrée de séquence invalide (${f.fichier}).`);
    if (vus.has(f.fichier)) throw new RefusManifeste(`fichier en double (${f.fichier}).`);
    vus.add(f.fichier);
  }
  for (const o of m.sandboxOverlays) {
    if (!['avant-snapshot', 'apres-snapshot', 'apres-migrations'].includes(o.position)) throw new RefusManifeste(`position inconnue pour ${o.fichier} (${o.position}).`);
  }
  const ids = new Set();
  for (const x of m.migrations) {
    if (!x.id || ids.has(x.id)) throw new RefusManifeste(`identifiant de migration absent ou en double (${x.id}).`);
    ids.add(x.id);
    verifierCheminSource(x.source?.chemin);
    if (!NOM_LOCAL.test(x.fichierLocal || '') || /rollback/i.test(x.fichierLocal)) throw new RefusManifeste(`nom local invalide pour ${x.id} (${x.fichierLocal}).`);
    if (vus.has(x.fichierLocal)) throw new RefusManifeste(`fichier en double (${x.fichierLocal}).`);
    vus.add(x.fichierLocal);
    if (!HEX64.test(x.sha256 || '') || !HEX64.test(x.sha256Local || '')) throw new RefusManifeste(`empreintes absentes pour ${x.id}.`);
    if (x.inspection?.statut !== 'approuvee') throw new RefusManifeste(`${x.id} n'est pas approuvée (inspection : ${x.inspection?.statut ?? 'absente'}).`);
    verifierProduction(x);
    if (!Array.isArray(x.dependances) || !Array.isArray(x.effets) || !Array.isArray(x.adaptations || [])) throw new RefusManifeste(`dependances, effets ou adaptations mal formés pour ${x.id}.`);
    const revues = x.ecrituresRevues ?? [];
    if (!Array.isArray(revues) || revues.some((r) => typeof r?.instruction !== 'string' || !r.instruction.trim() || typeof r.raison !== 'string' || !r.raison.trim())) {
      throw new RefusManifeste(`ecrituresRevues mal formées pour ${x.id} : instruction et raison exigées.`);
    }
  }
  return m;
}

/** Une source se lit dans supabase/migrations/ seulement, jamais un retour arrière ni un dossier de correction. */
export function verifierCheminSource(chemin) {
  if (typeof chemin !== 'string' || !chemin) throw new RefusManifeste('source sans chemin.');
  if (/rollback/i.test(chemin)) throw new RefusManifeste(`fichier de retour arrière refusé (${chemin}) : il ne se rejoue jamais automatiquement.`);
  if (!/^supabase\/migrations\/\d{8}[a-z]?_[a-z0-9_]+\.sql$/.test(chemin)) {
    throw new RefusManifeste(`source refusée (${chemin}) : seules les migrations de supabase/migrations/ entrent au manifeste (ni essais, ni vérifications, ni dossiers de correction de données).`);
  }
}

// ─── Sources (git, lecture locale) ──────────────────────────────────────────

function git(args, cwd = RACINE_DEPOT) {
  return spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** Lit un fichier du commit cible dans les objets git du poste. Aucune récupération distante. */
export function lireSourceGit(commit, chemin, cwd = RACINE_DEPOT) {
  if (git(['cat-file', '-e', `${commit}^{commit}`], cwd).status !== 0) {
    throw new RefusManifeste(`commit cible ${commit.slice(0, 12)} absent du poste. Aucune récupération distante n'est faite : demander à Jérémy de mettre le dépôt à jour.`);
  }
  const r = git(['show', `${commit}:${chemin}`], cwd);
  if (r.status !== 0) throw new RefusManifeste(`${chemin} absent du commit cible ${commit.slice(0, 12)}.`);
  const blob = git(['rev-parse', `${commit}:${chemin}`], cwd).stdout.trim();
  return { texte: r.stdout, blob };
}

/** Retire commentaires et corps entre dollars (fonctions, blocs do) : reste ce qui s'exécute au premier niveau. */
export function premierNiveau(texte) {
  return lf(texte)
    .split('\n').map((l) => l.replace(/--.*$/, '')).join('\n')
    .replace(/(\$[A-Za-z0-9_]*\$)[\s\S]*?\1/g, ' <corps> ');
}

/** Une instruction de premier niveau ramenée à une seule ligne, comme le contrôle la lit. */
export const instructionNormalisee = (s) => String(s).replace(/\s+/g, ' ').trim().replace(/;$/, '').trim();

/**
 * Contrôles de contenu d'une migration : production, secrets, destinations,
 * données réelles. ecrituresRevues (étape 0 de QA-P) : écritures littérales de
 * premier niveau relues à l'inspection et déclarées au manifeste, instruction
 * exacte et raison (un remplissage de colonne, la création d'un compartiment).
 * Elles seules sont admises, chacune une fois exactement ; une déclaration
 * absente du texte est un refus. Aucun autre refus n'a d'exception.
 */
export function controlerContenu(texte, nom, { ecrituresRevues = [] } = {}) {
  const revues = new Map(ecrituresRevues.map((r) => [instructionNormalisee(r.instruction), 0]));
  const fautes = [];
  if (texte.includes(REF_PROD)) fautes.push('identifiant du projet de production');
  if (/eyJ[A-Za-z0-9_-]{20,}/.test(texte)) fautes.push('jeton JWT');
  if (/\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]/.test(texte) || /sb_(publishable|secret)_[A-Za-z0-9_-]{10,}/.test(texte)) fautes.push('clé de service');
  const hotes = hotesExternes(texte);
  if (hotes.length) fautes.push(`destination externe non autorisée (${hotes.join(', ')})`);
  const mails = (texte.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g) || [])
    .filter((a) => !/@(example\.(com|org|net)|[a-z0-9-]+\.(invalid|test|localhost|local))$/i.test(a));
  if (mails.length) fautes.push(`adresse électronique (${[...new Set(mails)].join(', ')}) : donnée réelle possible, revue nécessaire`);
  if (/\+41\s?\d{2}|\b0\d{2}[ .]\d{3}[ .]\d{2}[ .]\d{2}\b/.test(texte)) fautes.push('numéro de téléphone : donnée réelle possible, revue nécessaire');
  if (/\bCH\d{2}\s?\d{4}\s?\d{4}/.test(texte)) fautes.push('numéro de compte bancaire : donnée réelle, revue nécessaire');
  const instructions = premierNiveau(texte).split(';').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (const s of instructions) {
    if (/^truncate\b/i.test(s)) fautes.push(`vidage de table au premier niveau (${s.slice(0, 80)})`);
    if (/^(insert|update|delete)\b/i.test(s) && /'[^']*'/.test(s)) {
      if (revues.has(s)) revues.set(s, revues.get(s) + 1);
      else fautes.push(`écriture de données avec valeur littérale au premier niveau (${s.slice(0, 80)}) : correction de données réelles possible, revue nécessaire`);
    }
  }
  for (const [s, n] of revues) {
    if (n !== 1) fautes.push(`écriture revue déclarée au manifeste trouvée ${n} fois au premier niveau, une attendue (${s.slice(0, 80)})`);
  }
  if (fautes.length) throw new RefusManifeste(`${nom} refusée :\n  - ${fautes.join('\n  - ')}`);
}

/** Applique les adaptations locales déclarées, chacune avec un nombre exact d'occurrences. */
export function adapter(texte, adaptations = [], nom = '') {
  let t = lf(texte);
  for (const a of adaptations) {
    const n = t.split(a.de).length - 1;
    if (n !== a.attendu) throw new RefusManifeste(`${nom} : adaptation « ${a.raison} » trouvée ${n} fois, ${a.attendu} attendue(s).`);
    t = t.split(a.de).join(a.vers);
  }
  return t;
}

/**
 * Vérifie chaque migration du manifeste contre sa source dans le commit cible :
 * chemin, empreinte, objet git, adaptations, contenu, dépendances. Rend les
 * textes à copier. `lire(commit, chemin)` est injectable pour les tests.
 */
export function verifierSources(m, { lire = (c, p) => lireSourceGit(c, p) } = {}) {
  const deja = new Set();
  const resultat = [];
  for (const x of m.migrations) {
    verifierCheminSource(x.source.chemin);
    const commit = x.source.gitCommit || m.target.gitCommit;
    const { texte, blob } = lire(commit, x.source.chemin);
    const e = empreinte(texte);
    if (e !== x.sha256) throw new RefusManifeste(`empreinte modifiée pour ${x.id} : ${e.slice(0, 16)} au lieu de ${x.sha256.slice(0, 16)}. La source a changé depuis son inspection : relire avant de mettre le manifeste à jour.`);
    if (x.source.blob && blob && blob !== x.source.blob) throw new RefusManifeste(`objet git différent pour ${x.id} (${blob.slice(0, 12)} au lieu de ${x.source.blob.slice(0, 12)}).`);
    const local = adapter(texte, x.adaptations, x.id);
    if (empreinte(local) !== x.sha256Local) throw new RefusManifeste(`empreinte de la copie locale inattendue pour ${x.id}.`);
    controlerContenu(local, x.id, { ecrituresRevues: x.ecrituresRevues });
    for (const d of x.dependances) {
      if (!deja.has(d)) throw new RefusManifeste(`dépendance manquante pour ${x.id} : ${d} doit figurer plus haut dans le manifeste.`);
    }
    deja.add(x.id);
    resultat.push({ migration: x, texteLocal: local });
  }
  return resultat;
}

// ─── Séquence locale ────────────────────────────────────────────────────────

/** Séquence attendue, dans l'ordre d'application voulu. */
export function sequenceAttendue(m) {
  return [
    ...m.sandboxOverlays.filter((o) => o.position === 'avant-snapshot').map((o) => ({ fichier: o.fichier, sha256: o.sha256, nature: 'protection' })),
    ...m.snapshot.fichiers.map((f) => ({ fichier: f.fichier, sha256: f.sha256, nature: 'snapshot' })),
    ...m.sandboxOverlays.filter((o) => o.position === 'apres-snapshot').map((o) => ({ fichier: o.fichier, sha256: o.sha256, nature: 'protection' })),
    ...m.migrations.map((x) => ({ fichier: x.fichierLocal, sha256: x.sha256Local, nature: 'migration', id: x.id })),
    ...m.sandboxOverlays.filter((o) => o.position === 'apres-migrations').map((o) => ({ fichier: o.fichier, sha256: o.sha256, nature: 'protection' })),
  ];
}

/** Versions que l'historique de la base locale doit lister, dans l'ordre. */
export const versionsAttendues = (m) => sequenceAttendue(m).map((e) => e.fichier.match(NOM_LOCAL)[1]);

/**
 * Compare le dossier de la séquence au manifeste. Refuse un fichier hors
 * manifeste, un retour arrière, une empreinte modifiée, un ordre faux, un
 * fichier du snapshot ou d'une protection absent. Une copie de migration
 * absente est « a-ecrire » ; avec exigerComplet, c'est un refus.
 */
export function planifier(m, { dossier = DOSSIER_MIGRATIONS, exigerComplet = false } = {}) {
  const attendus = sequenceAttendue(m);
  const noms = attendus.map((e) => e.fichier);
  const tries = [...noms].sort();
  if (tries.join('\n') !== noms.join('\n')) {
    throw new RefusManifeste(`ordre des noms incohérent : la CLI appliquerait ${tries.join(', ')}.`);
  }
  const presents = fs.existsSync(dossier) ? fs.readdirSync(dossier) : [];
  for (const f of presents) {
    if (/rollback/i.test(f)) throw new RefusManifeste(`fichier de retour arrière dans la séquence locale (${f}) : refusé.`);
    if (f.endsWith('.sql') && !noms.includes(f)) throw new RefusManifeste(`migration hors manifeste dans la séquence locale (${f}) : refusée.`);
  }
  return attendus.map((e) => {
    const p = path.join(dossier, e.fichier);
    if (!fs.existsSync(p)) {
      if (e.nature !== 'migration') throw new RefusManifeste(`fichier ${e.nature} absent de la séquence locale (${e.fichier}).`);
      if (exigerComplet) throw new RefusManifeste(`copie locale absente (${e.fichier}) : lancer « npm run db:synchroniser ».`);
      return { ...e, etat: 'a-ecrire' };
    }
    const reel = empreinte(fs.readFileSync(p, 'utf8'));
    if (reel !== e.sha256) throw new RefusManifeste(`empreinte modifiée pour ${e.fichier} : ${reel.slice(0, 16)} au lieu de ${e.sha256.slice(0, 16)}.`);
    return { ...e, etat: 'conforme' };
  });
}

/** Contrôle appelé avant toute remise à zéro : séquence complète et conforme au manifeste. */
export function verifierSequenceLocale({ fichier = FICHIER_MANIFESTE, dossier = DOSSIER_MIGRATIONS } = {}) {
  const m = chargerManifeste(fichier);
  const etapes = planifier(m, { dossier, exigerComplet: true });
  return { manifeste: m, etapes };
}

// ─── Effets statiques d'une migration ───────────────────────────────────────

const nom = (s) => s.replace(/"/g, '').replace(/^public\./, '');

/**
 * Objets qu'une migration crée ou modifie, lus dans son texte seul (jamais
 * dans une base) : sert à écrire les effets attendus du manifeste, que la
 * comparaison du schéma confronte à l'écart réel. Les changements faits par
 * du SQL dynamique (execute) n'y figurent pas : ils s'ajoutent à la main,
 * après lecture.
 */
export function effetsStatiques(texte) {
  const t = lf(texte).split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
  const e = new Set();
  const id = '"?[A-Za-z0-9_]+"?(?:\\."?[A-Za-z0-9_]+"?)?';
  const re = (s) => new RegExp(s, 'gi');
  for (const m of t.matchAll(re(`create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?(${id})`))) e.add(`table:public.${nom(m[1])}+`);
  for (const m of t.matchAll(re(`alter\\s+table\\s+(?:only\\s+)?(?:if\\s+exists\\s+)?(${id})\\s+([^;]+)`))) {
    const table = nom(m[1]);
    const suite = m[2];
    for (const c of suite.matchAll(/add\s+column\s+(?:if\s+not\s+exists\s+)?"?([A-Za-z0-9_]+)"?/gi)) e.add(`colonne:public.${table}.${c[1]}`);
    for (const c of suite.matchAll(/alter\s+column\s+"?([A-Za-z0-9_]+)"?/gi)) e.add(`colonne:public.${table}.${c[1]}`);
    for (const c of suite.matchAll(/(?:add|drop)\s+constraint\s+(?:if\s+exists\s+)?"?([A-Za-z0-9_]+)"?/gi)) e.add(`contrainte:public.${table}.${c[1]}`);
    if (/row\s+level\s+security/i.test(suite)) e.add(`table:public.${table}`);
  }
  for (const m of t.matchAll(re(`create\\s+(?:unique\\s+)?index\\s+(?:concurrently\\s+)?(?:if\\s+not\\s+exists\\s+)?"?([A-Za-z0-9_]+)"?\\s+on\\s+(?:only\\s+)?(${id})`))) e.add(`index:public.${nom(m[2])}.${m[1]}`);
  for (const m of t.matchAll(re(`(?:create\\s+(?:or\\s+replace\\s+)?|drop\\s+)trigger\\s+(?:if\\s+exists\\s+)?"?([A-Za-z0-9_]+)"?[\\s\\S]*?\\son\\s+(${id})`))) e.add(`declencheur:public.${nom(m[2])}.${m[1]}`);
  for (const m of t.matchAll(re(`(?:create|drop|alter)\\s+policy\\s+(?:if\\s+exists\\s+)?"?([A-Za-z0-9_]+)"?\\s+on\\s+(${id})`))) e.add(`policy:public.${nom(m[2])}.${m[1]}`);
  for (const m of t.matchAll(re(`(?:create\\s+(?:or\\s+replace\\s+)?|drop\\s+)function\\s+(?:if\\s+exists\\s+)?(${id})\\s*\\(`))) e.add(`fonction:public.${nom(m[1])}`);
  for (const m of t.matchAll(re(`(?:grant|revoke)\\s+[^;]*?\\son\\s+function\\s+(${id})\\s*\\(`))) e.add(`fonction:public.${nom(m[1])}`);
  for (const m of t.matchAll(re(`comment\\s+on\\s+function\\s+(${id})\\s*\\(`))) e.add(`fonction:public.${nom(m[1])}`);
  for (const m of t.matchAll(re(`(?:grant|revoke)\\s+[^;]*?\\son\\s+(?:table\\s+)?(?!function\\b)(${id})\\s+(?:to|from)\\b`))) e.add(`table:public.${nom(m[1])}`);
  for (const m of t.matchAll(re(`comment\\s+on\\s+table\\s+(${id})`))) e.add(`table:public.${nom(m[1])}`);
  for (const m of t.matchAll(/comment\s+on\s+column\s+(?:public\.)?"?([A-Za-z0-9_]+)"?\."?([A-Za-z0-9_]+)"?/gi)) e.add(`colonne:public.${m[1]}.${m[2]}`);
  for (const m of t.matchAll(re(`alter\\s+publication\\s+"?[A-Za-z0-9_]+"?\\s+add\\s+table\\s+(?:only\\s+)?(${id})`))) e.add(`publication:public.${nom(m[1])}`);
  return [...e].sort();
}
