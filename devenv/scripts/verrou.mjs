// Verrou de la base locale (lot P0-B1-E1, décision D04 de l'architecte).
//
//   node devenv/scripts/verrou.mjs etat
//   node devenv/scripts/verrou.mjs reserver [--motif="texte"] [--heures=4]
//   node devenv/scripts/verrou.mjs liberer [--forcer]
//   node devenv/scripts/verrou.mjs verifier
//
// Une seule pile Supabase locale (samper-hi-local) sert tous les dossiers de
// travail du poste. Le verrou empêche une session de remettre à zéro la base
// pendant qu'une autre s'en sert. Ce n'est pas une barrière de sécurité : c'est
// une coordination entre sessions, écrite hors des dossiers de travail (un
// fichier par poste, ~/.samper-hi-local/), donc commune à tous les worktrees.
//
// - Le propriétaire est le dossier de travail (racine du dépôt ou du worktree).
// - Remise à zéro, arrêt de la pile et vérification de reproductibilité
//   prennent le verrou le temps de la commande (30 minutes au plus), sauf s'il
//   est tenu par un autre dossier : refus avec le nom du dossier qui le tient.
// - Une session qui travaille longtemps sur la base le réserve (4 heures par
//   défaut, renouvelable) ; test:rls, test:e2e et dev:localdb refusent de
//   partir quand un autre dossier le tient.
// - Un verrou expiré est repris sans demander. « liberer --forcer » retire le
//   verrou d'un autre dossier : seulement sur décision de Jérémy.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DOSSIER_DEVENV, PROJET_LOCAL } from './garde-local.mjs';

export const DUREE_COMMANDE_MS = 30 * 60 * 1000;
export const DUREE_RESERVATION_H = 4;

export class RefusVerrou extends Error {
  constructor(message) {
    super(`Verrou de la base locale : ${message}`);
    this.name = 'RefusVerrou';
  }
}

/** Fichier du verrou : un par poste, hors des dossiers de travail. SAMPER_VERROU_DOSSIER sert aux tests. */
export function fichierVerrou(env = process.env) {
  const dossier = env.SAMPER_VERROU_DOSSIER || path.join(os.homedir(), '.samper-hi-local');
  return path.join(dossier, `${PROJET_LOCAL}.verrou.json`);
}

/** Dossier de travail courant : la racine qui contient devenv/. */
export function proprietaireCourant() {
  return path.resolve(DOSSIER_DEVENV, '..');
}

function brancheDe(dossier) {
  const r = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dossier, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** Verrou en cours, ou null. Un fichier illisible compte comme absent (il sera remplacé). */
export function lireVerrou(fichier = fichierVerrou()) {
  try {
    const v = JSON.parse(fs.readFileSync(fichier, 'utf8'));
    return v && typeof v.proprietaire === 'string' && typeof v.expire === 'string' ? v : null;
  } catch {
    return null;
  }
}

const memeDossier = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const actif = (v, maintenant) => Boolean(v) && Date.parse(v.expire) > maintenant;

/** Décrit le verrou pour un message (jamais de secret : dossier, branche, motif, échéance). */
export function decrire(v) {
  if (!v) return 'libre';
  return `tenu par ${v.proprietaire}${v.branche ? ` (branche ${v.branche})` : ''}${v.motif ? `, motif « ${v.motif} »` : ''}, jusqu'au ${v.expire}`;
}

function ecrireExclusif(fichier, verrou) {
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  const fd = fs.openSync(fichier, 'wx');
  try { fs.writeSync(fd, JSON.stringify(verrou, null, 2) + '\n'); } finally { fs.closeSync(fd); }
}

/**
 * Prend le verrou pour le dossier donné.
 * Renvoie { pris, deja, verrou } : pris faux si un autre dossier le tient ; deja vrai
 * si ce dossier le tenait déjà (l'échéance est alors seulement prolongée, jamais raccourcie).
 */
export function prendre({ fichier = fichierVerrou(), proprietaire = proprietaireCourant(), motif = '', dureeMs = DUREE_COMMANDE_MS, maintenant = Date.now(), branche } = {}) {
  const neuf = {
    proprietaire,
    branche: branche === undefined ? brancheDe(proprietaire) : branche,
    motif,
    pid: process.pid,
    depuis: new Date(maintenant).toISOString(),
    expire: new Date(maintenant + dureeMs).toISOString(),
  };
  for (let essai = 0; essai < 2; essai += 1) {
    const v = lireVerrou(fichier);
    if (actif(v, maintenant)) {
      if (!memeDossier(v.proprietaire, proprietaire)) return { pris: false, deja: false, verrou: v };
      const expire = new Date(Math.max(Date.parse(v.expire), maintenant + dureeMs)).toISOString();
      const prolonge = { ...v, expire, motif: v.motif || motif };
      fs.writeFileSync(fichier, JSON.stringify(prolonge, null, 2) + '\n');
      return { pris: true, deja: true, verrou: prolonge };
    }
    if (fs.existsSync(fichier)) fs.rmSync(fichier, { force: true }); // expiré ou illisible
    try {
      ecrireExclusif(fichier, neuf);
      return { pris: true, deja: false, verrou: neuf };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e; // une autre session vient de le prendre : relire
    }
  }
  return { pris: false, deja: false, verrou: lireVerrou(fichier) };
}

/** Libère le verrou s'il appartient au dossier (ou toujours, avec forcer). Renvoie le verrou retiré, ou null. */
export function liberer({ fichier = fichierVerrou(), proprietaire = proprietaireCourant(), forcer = false } = {}) {
  const v = lireVerrou(fichier);
  if (!v) {
    fs.rmSync(fichier, { force: true });
    return null;
  }
  if (!forcer && !memeDossier(v.proprietaire, proprietaire)) {
    throw new RefusVerrou(`${decrire(v)}. Seul ce dossier peut le libérer (ou Jérémy, avec --forcer).`);
  }
  fs.rmSync(fichier, { force: true });
  return v;
}

/** Lève RefusVerrou si un autre dossier tient un verrou actif. Ne prend rien. */
export function verifier({ fichier = fichierVerrou(), proprietaire = proprietaireCourant(), maintenant = Date.now() } = {}) {
  const v = lireVerrou(fichier);
  if (actif(v, maintenant) && !memeDossier(v.proprietaire, proprietaire)) {
    throw new RefusVerrou(`${decrire(v)}. Attendre sa libération, ou travailler sur la démo (npm run dev:demo).`);
  }
  return v;
}

/**
 * Exécute fn sous le verrou : refus si un autre dossier le tient ; sinon le prend
 * le temps de fn et le rend ensuite, sauf si ce dossier le tenait déjà (réservation).
 */
export function avecVerrou(motif, fn, options = {}) {
  const r = prendre({ motif, ...options });
  if (!r.pris) throw new RefusVerrou(`${decrire(r.verrou)}. ${motif} refusée pour ne pas casser le travail de ce dossier.`);
  try {
    return fn();
  } finally {
    if (!r.deja) {
      try { liberer({ fichier: options.fichier, proprietaire: options.proprietaire }); } catch { /* déjà repris après expiration */ }
    }
  }
}

function option(nom) {
  return process.argv.find((a) => a.startsWith(`--${nom}=`))?.slice(nom.length + 3);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const commande = process.argv[2];
  try {
    if (commande === 'etat') {
      const v = lireVerrou();
      console.log(`Verrou de la base locale : ${actif(v, Date.now()) ? decrire(v) : 'libre'} (${fichierVerrou()}).`);
    } else if (commande === 'reserver') {
      const heures = Number(option('heures') || DUREE_RESERVATION_H);
      if (!(heures > 0 && heures <= 24)) throw new RefusVerrou('--heures attend un nombre entre 0 et 24.');
      const r = prendre({ motif: option('motif') || 'réservation', dureeMs: heures * 3600 * 1000 });
      if (!r.pris) throw new RefusVerrou(decrire(r.verrou));
      console.log(`Verrou de la base locale : ${decrire(r.verrou)}. Le libérer à la fin : npm run db:liberer.`);
    } else if (commande === 'liberer') {
      const v = liberer({ forcer: process.argv.includes('--forcer') });
      console.log(v ? `Verrou de la base locale libéré (${decrire(v)}).` : 'Verrou de la base locale : déjà libre.');
    } else if (commande === 'verifier') {
      verifier();
    } else {
      console.error('Usage : node devenv/scripts/verrou.mjs etat | reserver [--motif="texte"] [--heures=4] | liberer [--forcer] | verifier');
      process.exit(2);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
