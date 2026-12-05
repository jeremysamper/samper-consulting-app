// Empreintes attendues des relevés R-01 à R-18 (B1-QA, QA-PAR-1), calculées sur
// la base locale, pour les interventions A à D (plan B1-QA, section 5).
//
//   node devenv/scripts/releves-attendus.mjs calculer
//       Reconstruit la base locale (synchroniser.mjs), la relève, puis joue les
//       retours arrière de la chaîne en ordre inverse et relève chaque état
//       qu'une intervention doit trouver en production. Reconstruit la base à la
//       fin et vérifie qu'elle a retrouvé son état. Écrit
//       devenv/supabase/releves-attendus.json (versionné). Base locale seulement.
//   node devenv/scripts/releves-attendus.mjs sql <A|B|C|D|fin>
//       Imprime ce que l'intervention colle dans l'éditeur SQL de production, sur
//       accord écrit de Jérémy : la requête unique des empreintes des relevés de
//       schéma, puis les requêtes lisibles des relevés de données. Lecture seule.
//   node devenv/scripts/releves-attendus.mjs comparer <A|B|C|D|fin> <fichier>
//       Compare le résultat de la requête des empreintes (export CSV de l'éditeur
//       SQL, ou JSON du connecteur : releve, requete, empreinte) aux attendus.
//       Code 1 s'il reste un écart ; une requête lue par sa règle (parRegle de
//       releves.mjs) est affichée sans compter. Aucune connexion : le fichier est
//       lu sur le poste.
//   node devenv/scripts/releves-attendus.mjs lignes <etat> <R-xx> [requete]
//       Imprime les rangées attendues d'un relevé (diagnostic d'un écart : la même
//       requête en lignes se joue par « node devenv/scripts/releves.mjs sql »).
//
// États relevés (du plus récent au plus ancien) :
//   chaine-locale : base reconstruite, Contract de P0-B-03 compris (référence de
//                   la garde de la batterie) ;
//   fin-de-chaine : retour du Contract joué : état visé après M15 (sortie de QA-P) ;
//   avant-m15     : retour de M15 : intervention D ;
//   apres-g3      : retours de M14 à M10 (et démantèlement du journal de M10) :
//                   M1 à M9 posées, intervention C ;
//   avant-m6      : retours de M9 à M6 : M1 à M5 et RH-R1 posées, comme la
//                   production depuis le 05.12.2026 : intervention A ;
//   avant-chaine  : retours de M5 à M1 : intervention B.
// L'étage P0 (20261205_etablissements_suppression_fermee) et les migrations du
// manifeste hors chaîne restent posés dans tous les états : ils sont en production.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CONTENEUR_DB } from './garde-local.mjs';
import { prendre, liberer, decrire } from './verrou.mjs';
import { RELEVES, GARDE_BATTERIE, releverLocal, requeteEmpreintes, empreinteEnsemble, trouver } from './releves.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FICHIER = path.join(RACINE, 'devenv', 'supabase', 'releves-attendus.json');
const MANIFESTE = path.join(RACINE, 'devenv', 'supabase', 'manifeste-reference.json');
const MIGRATIONS = path.join(RACINE, 'supabase', 'migrations');
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);

/** Retours arrière joués, dans l'ordre, et l'état relevé après chaque groupe. */
export const MARCHE = [
  { etat: 'fin-de-chaine', retours: ['20261203_absences_motifs_contract'] },
  { etat: 'avant-m15', retours: ['20261204c_planning_garde_chevauchement'] },
  {
    etat: 'apres-g3',
    retours: [
      '20261203_horaires_affectation_garde', '20261204b_planning_fermeture_suppression', '20261204_compatibilite_clients',
      '20261204_planning_supprimer', '20261204_planning_operations_atomiques', '20261204_planning_operations_atomiques#demantelement',
    ],
  },
  {
    etat: 'avant-m6',
    retours: [
      '20261203_absences_motifs_expand', '20261205e_documents_fichiers_correctif', '20261205d_inventaire_droits_gestes',
      '20261205c_achats_pieces_confidentialite', '20261205b_achats_documents_droits',
    ],
  },
  {
    etat: 'avant-chaine',
    retours: [
      '20261203_comptes_desactives', '20261204_documents_fichiers_orphelins',
      '20261203_documents_ecriture_droits', '20261203_hotel_affectation_garde', '20261203_historiques_rh_restrict',
    ],
  },
];

export const ETATS = {
  'chaine-locale': 'Base locale reconstruite depuis le snapshot et le manifeste, Contract de P0-B-03 compris. Référence de la garde d\'état de la batterie ; jamais visée en production (le Contract reste hors de B1, D-QA-2).',
  'fin-de-chaine': 'M1 à M15 posées, sans le Contract : état visé en production après M15 (sortie de QA-P, 6.2).',
  'avant-m15': 'M1 à M14 posées : intervention D, avant l\'étape 6.',
  'apres-g3': 'M1 à M9 posées (G1 à G3) : intervention C, avant G4 et le front. Journal planning_operations démantelé : il n\'existe pas avant M10.',
  'avant-m6': 'M1 à M5 posées, RH-R1 et les migrations de origin/main du manifeste posées, rien de M6 à M15 : la production depuis le 05.12.2026, intervention A (étape 0 de QA-P).',
  'avant-chaine': 'Aucune migration de la chaîne, étage P0 posé : intervention B (avant G1 et G2, faite le 05.12.2026).',
};

export const INTERVENTIONS = {
  // Étape 0 de QA-P : M1 à M5 sont en production depuis le 05.12.2026 ;
  // l'intervention A se compare à l'état qui les garde (avant-m6).
  A: { etat: 'avant-m6', donnees: [], historique: ['R-01'] },
  B: { etat: 'avant-chaine', donnees: ['R-08', 'R-09', 'R-10', 'R-11'], tableau: ['R-17'] },
  C: { etat: 'apres-g3', donnees: ['R-12', 'R-16'] },
  D: { etat: 'avant-m15', donnees: ['R-14'] },
  fin: { etat: 'fin-de-chaine', donnees: [] },
  // Dossier B1-PROD-G1G2 (05.12.2026) : base de référence de G1 et G2 (base-g1g2.mjs), états rangés
  // par « base-g1g2.mjs releves ». Seuls les relevés de schéma de M1 à M5 se comparent.
  'G1G2-avant': { etat: 'g1g2-avant', comparees: ['R-02', 'R-03', 'R-04', 'R-05', 'R-06', 'R-18', 'R-07'], donnees: ['R-08', 'R-09'] },
  'G1G2-M1': { etat: 'g1g2-apres-m1', comparees: ['R-02', 'R-03', 'R-04', 'R-05', 'R-06', 'R-18', 'R-07'], donnees: [] },
  'G1G2-M2': { etat: 'g1g2-apres-m2', comparees: ['R-02', 'R-03', 'R-04', 'R-05', 'R-06', 'R-18', 'R-07'], donnees: [] },
  'G1G2-M3': { etat: 'g1g2-apres-m3', comparees: ['R-02', 'R-03', 'R-04', 'R-05', 'R-06', 'R-18', 'R-07'], donnees: [] },
  'G1G2-M4': { etat: 'g1g2-apres-m4', comparees: ['R-02', 'R-03', 'R-04', 'R-05', 'R-06', 'R-18', 'R-07'], donnees: [] },
  'G1G2-M5': { etat: 'g1g2-apres-m5', comparees: ['R-02', 'R-03', 'R-04', 'R-05', 'R-06', 'R-18', 'R-07'], donnees: ['R-08', 'R-09'] },
};
const comparees = (i) => i.comparees || comparables();

/** Attendu de production de chaque relevé, repris du plan (section 5). */
export const ATTENDUS = {
  'R-01': 'Liste décidée par Jérémy (4.6, étape 3) : 20261203132420, 20261204215756 et une version par fichier de origin/main postérieur au 02.12. Les versions locales diffèrent par construction : aucune empreinte. Toute version inconnue arrête l\'intégration.',
  'R-02': 'Empreinte de l\'état de l\'intervention. Intervention A (avant-m6, L-QAP0-3) : les sept fonctions posées par M1 à M5 (document_fichier_lisible, documents_garde_etablissement, documents_garde_fichier, documents_noter_retrait, documents_stockage_ecriture, hotel_verif_affectation, user_peut_ouvrir), aucune de M6 à M15. Avant la chaîne : aucune ligne. Une de ces fonctions à une autre empreinte : arrêt, lecture de son corps sur accord. Toute autre ligne : arrêt de la migration qui la crée.',
  'R-03': 'Empreinte de l\'état de l\'intervention. Requête 2 : corps de handle_user_delete (prosrc, LF) à ffd278622ef64f823a03be4608400568 avant M1, mesuré comme la garde de M1 ; après M1 (intervention A, avant-m6), le corps posé par M1. Un écart arrête la migration qui remplace la fonction.',
  'R-04': 'Empreinte de l\'état de l\'intervention. Un écart sur une table touchée par une migration faite hors de la chaîne depuis le 02.12.2026 entre dans le rapprochement (4.6). Tout autre écart arrête la migration concernée.',
  'R-05': 'Empreinte de l\'état de l\'intervention ; etablissements sans DELETE pour anon et authenticated dans tous les états. TRUNCATE relevé sans décision (B2).',
  'R-06': 'Empreinte de l\'état de l\'intervention. Un déclencheur venu d\'un lot Hôtel entre dans le rapprochement (4.6) avant M2.',
  'R-07': 'Les sept clés de M1 sous leur nom, en c (CASCADE) avant M1 ; on_auth_user_deleted présent avec sa fonction. Jérémy décide du GO de M1. Intervention A (avant-m6) : les sept clés en r et les trois de RH-R1 en r (empreinte de l\'état).',
  'R-08': 'Règle : 0, 0, 0, et le rôle de migration membre du propriétaire de storage.objects, ou storage.objects dans supautils.policy_grants de ce rôle (relevé de production du 05.12.2026 : postgres non membre, policies de storage.objects accordées par policy_grants ; M3, M4 et M5 n\'y font que drop policy, create policy et des lectures). Données locales synthétiques : aucune empreinte.',
  'R-09': 'Règle : nombres à zéro, ou décidés un par un ; owner_id vrai. Données locales synthétiques : aucune empreinte.',
  'R-10': 'Règle : agrégats seuls, décidés par Jérémy (GO de M6 à M8, DJ-24-5). Données locales synthétiques : aucune empreinte.',
  'R-11': 'Règle : hors_liste à 0, sinon la garde de l\'Expand refuserait. Données locales synthétiques : aucune empreinte.',
  'R-12': 'Règle : lignes manage:planning conformes aux droits par défaut, gouvernante comprise ; statement_timeout relevé. Lignes de permissions = données : aucune empreinte.',
  'R-13': 'read committed, et aucune ligne aux trois requêtes suivantes (empreinte de l\'état). Ne jamais recopier setconfig en entier dans un rapport.',
  'R-14': 'Règle : selon le relevé du 04.12, 23 paires toutes dans la maison Démo, 0 à venir. Données locales synthétiques : aucune empreinte.',
  'R-15': 'appel_externe faux partout (empreinte de l\'état). Jérémy décide du GO de M2 et de M14.',
  'R-16': 'Règle : un nombre, décidé avant M14, relevé avant et après M14. Données locales synthétiques : aucune empreinte.',
  'R-17': 'Lu au tableau de bord (Settings, Infrastructure), avec la dernière migration de R-09.',
  'R-18': 'Empreinte de l\'état. absences_motifs et planning_operations absentes avant la chaîne.',
};

const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const relatif = (p) => path.relative(RACINE, p).split(path.sep).join('/');
const comparables = () => RELEVES.filter((r) => r.nature === 'schema').map((r) => r.id);

function journaliser(dossier, nom, r) {
  fs.writeFileSync(path.join(dossier, `${nom}.txt`), `${r.stdout || ''}${NL}${r.stderr || ''}`);
}

function synchroniser(dossier, nom) {
  const r = spawnSync(process.execPath, [path.join('devenv', 'scripts', 'synchroniser.mjs')], { cwd: RACINE, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  journaliser(dossier, nom, r);
  if (r.status !== 0) throw new Error(`synchronisation en échec (code ${r.status}), journal ${relatif(path.join(dossier, `${nom}.txt`))}`);
}

/** Joue un retour arrière sur la base locale, dans une session, arrêt à la première erreur. */
function jouerRetour(dossier, retour) {
  const [id, variante] = retour.split('#');
  const fichier = path.join(MIGRATIONS, variante === 'demantelement' ? `${id}.rollback-demantelement.sql` : `${id}.rollback.sql`);
  if (!fs.existsSync(fichier)) throw new Error(`retour arrière absent : ${relatif(fichier)}`);
  const entree = [
    "set client_encoding = 'UTF8';",
    ...(variante === 'demantelement' ? ["set samper.planning_demantelement = 'confirme';"] : []),
    fs.readFileSync(fichier, 'utf8').split(CR).join(''),
  ].join(NL);
  const r = spawnSync('docker', ['exec', '-i', CONTENEUR_DB, 'psql', '-U', 'postgres', '-X', '-q', '-v', 'ON_ERROR_STOP=1'], { input: entree, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  journaliser(dossier, `retour-${retour.replace('#', '-')}`, r);
  if (r.status !== 0) throw new Error(`retour arrière ${retour} en échec (code ${r.status}) : ${(r.stderr || '').trim().split(NL).slice(-3).join(' ')}`);
  return { retour, fichier: relatif(fichier), sha256: sha256(fichier) };
}

function git(args) {
  const r = spawnSync('git', args, { cwd: RACINE, encoding: 'utf8' });
  return (r.stdout || '').trim();
}

/** Contrôles de vraisemblance des états relevés, repris des attendus du plan. */
function controler(etats) {
  const c = [];
  const lignes = (etat, id, i = 0) => etats[etat][id].requetes[i].lignes;
  const ajouter = (controle, ok, detail) => c.push({ controle, ok, ...(detail ? { detail } : {}) });
  ajouter('avant-chaine, R-02 : aucune fonction de la chaîne', lignes('avant-chaine', 'R-02').length === 0, lignes('avant-chaine', 'R-02').join(' ; ') || undefined);
  const hud = lignes('avant-chaine', 'R-03', 1).find((l) => l.includes('handle_user_delete()'));
  ajouter('avant-chaine, R-03 requête 2 : corps de handle_user_delete à ffd278622ef64f823a03be4608400568', Boolean(hud && hud.includes('ffd278622ef64f823a03be4608400568')), hud);
  const r18 = lignes('avant-chaine', 'R-18');
  ajouter('avant-chaine, R-18 : absences_motifs et planning_operations absentes', !r18.some((l) => /absences_motifs|planning_operations/.test(l)), r18.join(' ; '));
  for (const etat of Object.keys(etats)) {
    const etab = lignes(etat, 'R-05').filter((l) => l.startsWith('(etablissements,'));
    ajouter(`${etat}, R-05 : etablissements sans DELETE pour anon et authenticated`, etab.length === 2 && etab.every((l) => /^\(etablissements,\w+,[tf],[tf],[tf],f,[tf]\)$/.test(l)), etab.join(' ; '));
  }
  const cles = lignes('avant-chaine', 'R-07', 0);
  ajouter('avant-chaine, R-07 : clés vers profiles relevées', cles.length > 0, `${cles.length} clé(s), ${cles.filter((l) => l.endsWith(',c)')).length} en CASCADE`);
  return c;
}

async function calculer() {
  const dossier = path.join(RACINE, 'devenv', '.batterie', `releves-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`);
  fs.mkdirSync(dossier, { recursive: true });
  const v = prendre({ motif: 'releves-attendus (QA-PAR-1)', dureeMs: 2 * 3600 * 1000 });
  if (!v.pris) throw new Error(`verrou de la base locale ${decrire(v.verrou)}`);
  const prisIci = !v.deja;
  const etats = {};
  const joues = {};
  try {
    synchroniser(dossier, 'synchronisation-depart');
    etats['chaine-locale'] = releverLocal();
    joues['chaine-locale'] = [];
    for (const pas of MARCHE) {
      joues[pas.etat] = pas.retours.map((r) => jouerRetour(dossier, r));
      etats[pas.etat] = releverLocal();
    }
  } finally {
    // Retour à l'état synchronisé, même après un échec de la marche.
    try {
      synchroniser(dossier, 'synchronisation-fin');
    } finally {
      if (prisIci) liberer();
    }
  }
  const apres = releverLocal(GARDE_BATTERIE);
  const retrouve = empreinteEnsemble(apres, GARDE_BATTERIE) === empreinteEnsemble(etats['chaine-locale'], GARDE_BATTERIE);
  if (!retrouve) throw new Error('la base reconstruite n\'a pas retrouvé l\'état de départ (garde de la batterie)');

  // Rangées stockées une fois par empreinte de requête.
  const lignes = {};
  const releves = {};
  // Les états g1g2-* viennent de base-g1g2.mjs (autre base de référence) : gardés tels quels.
  // Une requête de releves.mjs qui change les rend caducs : les relever de nouveau par
  // « base-g1g2.mjs releves <etat> ».
  const ancien = fs.existsSync(FICHIER) ? JSON.parse(fs.readFileSync(FICHIER, 'utf8')) : null;
  const gardes = (o) => Object.entries(o || {}).filter(([e]) => e.startsWith('g1g2-'));
  for (const r of RELEVES) {
    const entree = { titre: r.titre, intervention: r.intervention, nature: r.nature, attendu: ATTENDUS[r.id], requetes: r.requetes, ...(r.parRegle ? { parRegle: r.parRegle } : {}) };
    if (r.requetes.length) {
      entree.etats = {};
      for (const [etat, rel] of Object.entries(etats)) {
        const x = rel[r.id];
        entree.etats[etat] = { empreinte: x.empreinte, requetes: x.requetes.map((q) => q.empreinte) };
        for (const q of x.requetes) lignes[q.empreinte] ||= q.lignes;
      }
      for (const [etat, x] of gardes(ancien?.releves?.[r.id]?.etats)) {
        entree.etats[etat] = x;
        for (const q of x.requetes) lignes[q] ||= ancien.lignes[q];
      }
    }
    releves[r.id] = entree;
  }
  const controles = controler(etats);
  const sortie = {
    description: 'Empreintes attendues des relevés R-01 à R-18 de B1-QA (QA-PAR-1), calculées sur la base locale par devenv/scripts/releves-attendus.mjs calculer. Lues par les interventions A à D (sql, comparer).',
    calcule: new Date().toISOString().slice(0, 10),
    commit: git(['rev-parse', 'HEAD']),
    manifesteSha256: sha256(MANIFESTE),
    format: 'Empreinte d\'une requête : md5, calculé par Postgres, des rangées converties en texte (t::text), triées en collation "C", jointes par un saut de ligne (releves.mjs, requeteEmpreinte). Empreinte d\'un relevé : md5 des empreintes de ses requêtes, jointes par un saut de ligne. Seuls les relevés de nature schema se comparent par empreinte ; les autres ont un attendu par règle.',
    limites: [
      'La base locale n\'a pas les migrations faites hors de la chaîne depuis le 02.12.2026 (Hôtel H11a à H17 au moins, carte interactive, Caisse). Avant l\'intégration, un écart sur une table qu\'elles touchent entre dans le rapprochement (4.6) : ce n\'est pas une panne. Après l\'étape 0 de QA-P, ce fichier se recalcule sur hi-integration (A1).',
      'Les états antérieurs sont obtenus par les retours arrière versionnés, joués en ordre inverse sur la base locale. Un retour arrière qui laisserait un objet (la colonne raison de M8, par construction) apparaît seulement s\'il touche un objet relevé.',
      'Les données locales sont synthétiques : les relevés de données (R-08 à R-12, R-14, R-16) n\'ont pas d\'empreinte attendue, seulement une règle. R-12 en fait partie : ses lignes de permissions sont des données de la maison, et statement_timeout est un réglage de l\'hébergement.',
      'Certaines requêtes d\'un relevé de schéma lisent un objet que la pile locale n\'a pas (parRegle) : R-07, requête 2, déclencheur on_auth_user_deleted du schéma auth. Elles se lisent par leur règle ; « comparer » ne les compte pas comme un écart.',
    ],
    etats: {
      ...Object.fromEntries(Object.keys(etats).map((e) => [e, { description: ETATS[e], retoursJoues: joues[e] }])),
      ...Object.fromEntries(gardes(ancien?.etats)),
    },
    interventions: Object.fromEntries(Object.entries(INTERVENTIONS).map(([k, i]) => [k, { etat: i.etat, comparees: comparees(i), donnees: i.donnees, ...(i.historique ? { historique: i.historique } : {}), ...(i.tableau ? { tableau: i.tableau } : {}) }])),
    controles,
    releves,
    lignes,
  };
  fs.writeFileSync(FICHIER, JSON.stringify(sortie, null, 2) + NL);
  console.log(JSON.stringify({ ecrit: relatif(FICHIER), journaux: relatif(dossier), controles: controles.map((x) => `${x.ok ? 'ok' : 'ÉCART'} ${x.controle}`) }, null, 2));
  return controles.every((x) => x.ok) ? 0 : 1;
}

function lire() {
  if (!fs.existsSync(FICHIER)) throw new Error(`${relatif(FICHIER)} absent : lancer d'abord « calculer »`);
  return JSON.parse(fs.readFileSync(FICHIER, 'utf8'));
}

function intervention(cle) {
  const i = INTERVENTIONS[cle];
  if (!i) throw new Error(`intervention inconnue : ${cle} (attendu : ${Object.keys(INTERVENTIONS).join(', ')})`);
  return i;
}

function sql(cle) {
  const i = intervention(cle);
  const blocs = [
    `-- Intervention ${cle} (état attendu : ${i.etat}). Lecture seule, agrégats seuls.`,
    '-- 1. Empreintes des relevés de schéma : exporter le résultat (CSV) pour « comparer ».',
    requeteEmpreintes(comparees(i)),
  ];
  for (const id of comparees(i)) {
    const r = trouver(id);
    for (const [n, raison] of Object.entries(r.parRegle || {})) blocs.push(`-- ${id}, requête ${n}, lue par sa règle. ${raison}`, r.requetes[Number(n) - 1]);
  }
  for (const id of [...(i.historique || []), ...i.donnees]) {
    const r = trouver(id);
    blocs.push(`-- ${id}, ${r.titre}. Attendu : ${ATTENDUS[id]}`, ...r.requetes);
  }
  for (const id of i.tableau || []) blocs.push(`-- ${id}, ${trouver(id).titre} : ${ATTENDUS[id]}`);
  console.log(blocs.join(`${NL}${NL}`));
  return 0;
}

/** Lit le résultat de la requête des empreintes : CSV (en-tête) ou JSON. */
export function lireResultat(texte) {
  const t = texte.trim().replace(/^﻿/, '');
  if (t.startsWith('[') || t.startsWith('{')) {
    const j = JSON.parse(t);
    const rangs = Array.isArray(j) ? j : (j.rows || j.result || []);
    return rangs.map((x) => ({ releve: String(x.releve), requete: Number(x.requete), empreinte: String(x.empreinte) }));
  }
  const [entete, ...rangs] = t.split(/\r?\n/).filter(Boolean);
  const cols = entete.split(',').map((c) => c.replace(/"/g, '').trim());
  const idx = (n) => cols.indexOf(n);
  if (idx('releve') < 0 || idx('requete') < 0 || idx('empreinte') < 0) throw new Error('colonnes releve, requete, empreinte attendues');
  return rangs.map((l) => {
    const v = l.split(',').map((c) => c.replace(/"/g, '').trim());
    return { releve: v[idx('releve')], requete: Number(v[idx('requete')]), empreinte: v[idx('empreinte')] };
  });
}

function comparer(cle, fichier) {
  const i = intervention(cle);
  const attendus = lire();
  const rendus = lireResultat(fs.readFileSync(fichier, 'utf8'));
  let ecarts = 0;
  for (const id of comparees(i)) {
    const a = attendus.releves[id]?.etats?.[i.etat];
    if (!a) throw new Error(`attendu absent pour ${id} à l'état ${i.etat}`);
    const regles = trouver(id).parRegle || {};
    a.requetes.forEach((e, n) => {
      const vu = rendus.find((x) => x.releve === id && x.requete === n + 1);
      if (regles[n + 1]) {
        console.log(`règle  ${id} requête ${n + 1} : rendu ${vu ? vu.empreinte : 'absent'}, lu par sa règle. ${regles[n + 1]}`);
        return;
      }
      const ok = vu && vu.empreinte === e;
      if (!ok) ecarts += 1;
      console.log(`${ok ? 'ok    ' : 'ÉCART '} ${id} requête ${n + 1} : attendu ${e}, rendu ${vu ? vu.empreinte : 'absent'}${ok ? '' : `  (rangées attendues : node devenv/scripts/releves-attendus.mjs lignes ${i.etat} ${id} ${n + 1})`}`);
    });
  }
  console.log(ecarts ? `${ecarts} écart(s) : Jérémy décide (plan, section 5 ; rapprochement 4.6 avant l'intégration).` : 'Aucun écart.');
  return ecarts ? 1 : 0;
}

function lignes(etat, id, requete = '1') {
  const a = lire();
  const e = a.releves[id]?.etats?.[etat];
  if (!e) throw new Error(`aucun attendu pour ${id} à l'état ${etat} (états : ${Object.keys(a.etats).join(', ')})`);
  const empreinte = e.requetes[Number(requete) - 1];
  if (!empreinte) throw new Error(`${id} n'a pas de requête ${requete}`);
  console.log(`-- ${id}, requête ${requete}, état ${etat}, empreinte ${empreinte}`);
  console.log((a.lignes[empreinte] || []).join(NL));
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [commande, ...reste] = process.argv.slice(2);
  try {
    if (commande === 'calculer' && !reste.length) process.exitCode = await calculer();
    else if (commande === 'sql' && reste.length === 1) process.exitCode = sql(reste[0]);
    else if (commande === 'comparer' && reste.length === 2) process.exitCode = comparer(reste[0], reste[1]);
    else if (commande === 'lignes' && (reste.length === 2 || reste.length === 3)) process.exitCode = lignes(...reste);
    else {
      console.error('Usage : node devenv/scripts/releves-attendus.mjs calculer | sql <A|B|C|D|fin> | comparer <A|B|C|D|fin> <fichier> | lignes <etat> <R-xx> [requete]');
      process.exitCode = 2;
    }
  } catch (e) {
    console.error(`Relevés attendus : ${e.message}`);
    process.exitCode = 1;
  }
}
