// Comparaison structurelle de la base locale avec le schéma de référence (lots P0-A et P0-B1-E2).
//
//   node devenv/scripts/comparer-schema.mjs [--rapport chemin.json]
//
// Trois niveaux de preuve, sans aucune connexion distante :
// 1. Snapshot : les fichiers du snapshot ont l'empreinte du manifeste, et le
//    nettoyage de l'export brut du 02.12.2026 (hors dépôt, catalogue
//    indépendant de la base locale) redonne exactement le snapshot.
// 2. Base locale contre snapshot : le schéma local est exporté avec le même
//    outil (supabase db dump, cible locale), découpé en instructions, chaque
//    ligne rattachée à son objet (table, colonne, contrainte, index,
//    déclencheur, policy, fonction). Tout écart avec le snapshot doit être
//    attribué à un effet déclaré d'une migration du manifeste (effets écrits
//    depuis le texte des migrations, jamais depuis la base) ; tout effet
//    déclaré doit laisser une trace. La référence n'est jamais régénérée
//    depuis la base contrôlée.
// 3. Stockage : buckets et policies de storage.objects comparés au relevé de
//    production en lecture seule du 03.12.2026. Le relevé n'est jamais modifié :
//    un écart doit être attribué, comme au niveau 2, à un effet déclaré
//    d'une migration du manifeste (policy:storage.objects.<nom>, depuis
//    P0-B-11) ; tout écart non déclaré fait échouer la comparaison.
// La parité avec la production actualisée n'est pas établie par cette
// commande : elle demanderait un relevé distant récent, que seul Jérémy autorise.
//
// Écarts de forme écartés et comptés : CHECK aplatis au rechargement,
// SET/RESET SESSION AUTHORIZATION, instructions du schéma devenv (propre à la
// base locale), virgule finale d'une ligne de CREATE TABLE (une colonne ajoutée
// en fin de table la déplace).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DOSSIER_DEVENV, verifierTout } from './garde-local.mjs';
import { VERSION_CLI } from './supabase-local.mjs';
import { chargerManifeste, empreinte, lf, RACINE_DEPOT } from './manifeste.mjs';
import { nettoyerExport } from './nettoyer-schema.mjs';

const REFERENCE = path.join(DOSSIER_DEVENV, 'supabase', 'migrations', '20261202000000_schema_reference.sql');

// ─── Découpage en instructions ──────────────────────────────────────────────

const Q = '"([^"]+)"';
const R = (s) => new RegExp(s);
const MOTIFS = [
  [R(`^CREATE (?:OR REPLACE )?FUNCTION ${Q}\\.${Q}\\(`), (m) => `fonction:${m[1]}.${m[2]}`],
  [R(`^ALTER FUNCTION ${Q}\\.${Q}\\(`), (m) => `fonction:${m[1]}.${m[2]}`],
  [R(`^(?:GRANT|REVOKE) [\\s\\S]*? ON FUNCTION ${Q}\\.${Q}\\(`), (m) => `fonction:${m[1]}.${m[2]}`],
  [R(`^COMMENT ON FUNCTION ${Q}\\.${Q}\\(`), (m) => `fonction:${m[1]}.${m[2]}`],
  [R(`^CREATE (?:UNIQUE )?INDEX ${Q} ON (?:ONLY )?${Q}\\.${Q}`), (m) => `index:${m[2]}.${m[3]}.${m[1]}`],
  [R(`^CREATE (?:OR REPLACE )?(?:CONSTRAINT )?TRIGGER ${Q} [\\s\\S]*? ON ${Q}\\.${Q}`), (m) => `declencheur:${m[2]}.${m[3]}.${m[1]}`],
  [R(`^CREATE POLICY ${Q} ON ${Q}\\.${Q}`), (m) => `policy:${m[2]}.${m[3]}.${m[1]}`],
  [R(`^(?:GRANT|REVOKE) [\\s\\S]*? ON TABLE ${Q}\\.${Q}`), (m) => `table:${m[1]}.${m[2]}`],
  [R(`^(?:GRANT|REVOKE) [\\s\\S]*? ON SEQUENCE ${Q}\\.${Q}`), (m) => `sequence:${m[1]}.${m[2]}`],
  [R(`^COMMENT ON TABLE ${Q}\\.${Q}`), (m) => `table:${m[1]}.${m[2]}`],
  [R(`^COMMENT ON COLUMN ${Q}\\.${Q}\\.${Q}`), (m) => `colonne:${m[1]}.${m[2]}.${m[3]}`],
  [R(`^ALTER PUBLICATION ${Q} ADD TABLE ONLY ${Q}\\.${Q}`), (m) => `publication:${m[2]}.${m[3]}`],
  [R(`^(?:CREATE|ALTER) SEQUENCE (?:IF NOT EXISTS )?${Q}\\.${Q}`), (m) => `sequence:${m[1]}.${m[2]}`],
  [R(`^CREATE (?:OR REPLACE )?(?:MATERIALIZED )?VIEW ${Q}\\.${Q}`), (m) => `table:${m[1]}.${m[2]}`],
];

/** Objet d'une instruction du dump (hors CREATE TABLE, traité ligne par ligne). */
export function cleInstruction(texte) {
  const alter = texte.match(R(`^ALTER TABLE (?:ONLY )?${Q}\\.${Q}`));
  if (alter) {
    const t = `${alter[1]}.${alter[2]}`;
    const c = texte.match(/ADD CONSTRAINT "([^"]+)"/);
    if (c) return `contrainte:${t}.${c[1]}`;
    const col = texte.match(/ALTER COLUMN "([^"]+)"/);
    if (col) return `colonne:${t}.${col[1]}`;
    return `table:${t}`;
  }
  for (const [motif, cle] of MOTIFS) {
    const m = texte.match(motif);
    if (m) return cle(m);
  }
  return `autre:${texte.split('\n')[0].slice(0, 80)}`;
}

/**
 * Découpe un dump en lignes rattachées à leur objet. Rend une table
 * « objet \u0001 ligne normalisée » vers son nombre d'occurrences.
 */
export function decouper(texte, formes = { check: 0, session: 0, devenv: 0, virgules: 0 }) {
  const compte = new Map();
  const ajouter = (cle, ligne) => {
    const k = `${cle}\u0001${ligne}`;
    compte.set(k, (compte.get(k) || 0) + 1);
  };
  let courante = [];
  let dollar = null;
  const fermer = () => {
    if (!courante.length) return;
    const texteInstr = courante.join('\n');
    const lignes = courante;
    courante = [];
    if (/"devenv"|\bdevenv\./.test(texteInstr)) { formes.devenv += lignes.length; return; }
    if (/^(SET|RESET) SESSION AUTHORIZATION/.test(lignes[0])) { formes.session += lignes.length; return; }
    const table = lignes[0].match(R(`^CREATE TABLE (?:IF NOT EXISTS )?${Q}\\.${Q}`));
    if (table) {
      const t = `${table[1]}.${table[2]}`;
      for (const brute of lignes) {
        let l = brute;
        if (/^\s+\S.*,$/.test(l)) { l = l.slice(0, -1); formes.virgules += 1; }
        const col = l.match(/^\s+"([^"]+)" /);
        const contrainte = l.match(/^\s+CONSTRAINT "([^"]+)" /);
        if (/^\s+CONSTRAINT "[^"]+" CHECK /.test(l)) { l = l.replace(/[()\s]/g, ''); formes.check += 1; }
        ajouter(contrainte ? `contrainte:${t}.${contrainte[1]}` : col ? `colonne:${t}.${col[1]}` : `table:${t}`, l);
      }
      return;
    }
    const cle = cleInstruction(texteInstr);
    for (const l of lignes) ajouter(cle, l);
  };
  for (const brute of lf(texte).split('\n')) {
    const l = brute.trimEnd();
    if (dollar === null && (!l.trim() || l.startsWith('--'))) continue;
    courante.push(l);
    for (const m of l.matchAll(/\$[A-Za-z_]*\$/g)) {
      if (dollar === null) dollar = m[0];
      else if (m[0] === dollar) dollar = null;
    }
    if (dollar === null && /;\s*$/.test(l)) fermer();
  }
  fermer();
  return compte;
}

function difference(a, b, cote) {
  const seulement = [];
  for (const [k, n] of a) {
    const m = b.get(k) || 0;
    const [cle, ligne] = k.split('\u0001');
    for (let i = m; i < n; i++) seulement.push({ cote, cle, ligne });
  }
  return seulement;
}

// ─── Attribution aux migrations du manifeste ────────────────────────────────

/** Un effet « genre:schéma.objet » vise une clé exacte ; « table:schéma.t+ » vise la table et tout ce qui en dépend. */
export function correspond(cle, effet) {
  if (!effet.endsWith('+')) return cle === effet;
  const objet = effet.slice(effet.indexOf(':') + 1, -1);
  const genre = cle.slice(0, cle.indexOf(':'));
  const chemin = cle.slice(cle.indexOf(':') + 1);
  if (genre === 'sequence') return chemin.startsWith(`${objet}_`);
  if (genre === 'fonction' || genre === 'autre') return false;
  return chemin === objet || chemin.startsWith(`${objet}.`);
}

export function attribuer(ecarts, manifeste) {
  const attribues = {};
  const nonAttribues = [];
  const traces = new Set();
  for (const d of ecarts) {
    let trouve = false;
    for (const x of manifeste.migrations) {
      for (const e of x.effets) {
        if (correspond(d.cle, e)) {
          trouve = true;
          traces.add(`${x.id}\u0001${e}`);
        }
      }
      if (x.effets.some((e) => correspond(d.cle, e))) attribues[x.id] = (attribues[x.id] || 0) + 1;
    }
    if (!trouve) nonAttribues.push(d);
  }
  const effetsSansTrace = [];
  for (const x of manifeste.migrations) {
    const permis = new Set((x.effetsSansTrace || []).map((s) => s.effet));
    for (const e of x.effets) {
      if (!traces.has(`${x.id}\u0001${e}`) && !permis.has(e)) effetsSansTrace.push({ migration: x.id, effet: e });
    }
  }
  return { attribues, nonAttribues, effetsSansTrace };
}

// ─── Niveau 1 : snapshot contre export brut ─────────────────────────────────

export function verifierSnapshot(manifeste, { dossierExport = process.env.SAMPER_EXPORT_BRUT || manifeste.snapshot.exportBrut?.emplacementPoste } = {}) {
  const fautes = [];
  for (const f of manifeste.snapshot.fichiers) {
    const p = path.join(DOSSIER_DEVENV, 'supabase', 'migrations', f.fichier);
    if (!fs.existsSync(p) || empreinte(fs.readFileSync(p, 'utf8')) !== f.sha256) fautes.push(`${f.fichier} : empreinte différente du manifeste (le snapshot est immuable)`);
  }
  if (fautes.length) return { statut: 'ecart', fautes };
  const schemaBrut = dossierExport && path.join(dossierExport, 'schema.sql');
  const rolesBrut = dossierExport && path.join(dossierExport, 'roles.sql');
  if (!schemaBrut || !fs.existsSync(schemaBrut) || !fs.existsSync(rolesBrut)) {
    return { statut: 'export-absent', fautes: [`export brut introuvable (${dossierExport || 'emplacement non renseigné'}) : snapshot non confronté au catalogue indépendant sur ce poste`] };
  }
  if (path.resolve(dossierExport).toLowerCase().startsWith(RACINE_DEPOT.toLowerCase())) return { statut: 'ecart', fautes: ['l\'export brut doit rester hors du dépôt'] };
  const brutSchema = fs.readFileSync(schemaBrut, 'utf8');
  const brutRoles = fs.readFileSync(rolesBrut, 'utf8');
  const e = manifeste.snapshot.exportBrut || {};
  if (empreinte(brutSchema) !== e.schemaSha256) fautes.push('schema.sql de l\'export brut : empreinte différente du manifeste');
  if (empreinte(brutRoles) !== e.rolesSha256) fautes.push('roles.sql de l\'export brut : empreinte différente du manifeste');
  const n = nettoyerExport(brutSchema, brutRoles);
  const [schema, roles] = manifeste.snapshot.fichiers.map((f) => lf(fs.readFileSync(path.join(DOSSIER_DEVENV, 'supabase', 'migrations', f.fichier), 'utf8')));
  if (lf(n.schema) !== schema) fautes.push('le nettoyage de l\'export brut ne redonne pas le snapshot');
  if (roles !== undefined && lf(n.roles) !== roles) fautes.push('le nettoyage des rôles ne redonne pas le fichier des réglages de rôles');
  return { statut: fautes.length ? 'ecart' : 'conforme', fautes };
}

// ─── Niveau 2 : base locale contre snapshot ─────────────────────────────────

export function exporterSchemaLocal() {
  verifierTout({ args: ['db', 'dump'] });
  const sortie = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'schema-local-')), 'local.sql');
  const r = spawnSync('npx', ['-y', `supabase@${VERSION_CLI}`, 'db', 'dump', '-f', sortie, '--workdir', DOSSIER_DEVENV], { encoding: 'utf8', shell: process.platform === 'win32' });
  if (r.status !== 0) throw new Error(`export du schéma local échoué : ${r.stderr}`);
  return fs.readFileSync(sortie, 'utf8');
}

export function comparerTextes(texteReference, texteLocal, manifeste) {
  const formesReference = { check: 0, session: 0, devenv: 0, virgules: 0 };
  const formesLocal = { check: 0, session: 0, devenv: 0, virgules: 0 };
  const ref = decouper(texteReference, formesReference);
  const loc = decouper(texteLocal, formesLocal);
  const seulementReference = difference(ref, loc, 'reference');
  const seulementLocal = difference(loc, ref, 'local');
  return {
    seulementReference,
    seulementLocal,
    lignesReference: [...ref.values()].reduce((s, n) => s + n, 0),
    formesReference,
    formesLocal,
    attribution: attribuer([...seulementReference, ...seulementLocal], manifeste),
  };
}

export function comparer({ manifeste = chargerManifeste() } = {}) {
  return comparerTextes(fs.readFileSync(REFERENCE, 'utf8'), exporterSchemaLocal(), manifeste);
}

// ─── Niveau 3 : stockage ────────────────────────────────────────────────────

// Stockage (lot P0-A.1) : l'export du schéma ne contient ni les buckets ni les
// policies de storage.objects. Ils sont comparés à part au relevé de production
// fait en lecture seule (devenv/supabase/stockage-production-<date>.json).
export const RELEVE_STOCKAGE = path.join(DOSSIER_DEVENV, 'supabase', 'stockage-production-2026-12-03.json');

const REQUETE_STOCKAGE = `select json_build_object(
  'buckets', (select coalesce(json_agg(json_build_object('id', id, 'public', public, 'file_size_limit', file_size_limit, 'allowed_mime_types', allowed_mime_types) order by id), '[]') from storage.buckets),
  'policies', (select coalesce(json_agg(json_build_object('nom', policyname, 'cmd', cmd, 'roles', array_to_string(roles, ','), 'using', coalesce(qual, ''), 'with_check', coalesce(with_check, '')) order by policyname), '[]') from pg_policies where schemaname = 'storage')
);`;

const espaces = (t) => String(t).replace(/\s+/g, ' ').trim();

function cleStockage(genre, o) {
  if (genre === 'bucket') return `bucket ${o.id} public=${o.public} plafond=${o.file_size_limit} types=${[...(o.allowed_mime_types || [])].sort().join(',')}`;
  return `policy ${o.nom} ${o.cmd} ${o.roles} using=${espaces(o.using)} check=${espaces(o.with_check)}`;
}

export function comparerStockage(psqlLocal, { releve = JSON.parse(fs.readFileSync(RELEVE_STOCKAGE, 'utf8')) } = {}) {
  const local = JSON.parse(psqlLocal(REQUETE_STOCKAGE));
  const objets = new Map();
  const lister = (s) => [
    ...s.buckets.map((b) => { const l = cleStockage('bucket', b); objets.set(l, `bucket:storage.buckets.${b.id}`); return l; }),
    ...s.policies.map((p) => { const l = cleStockage('policy', p); objets.set(l, `policy:storage.objects.${p.nom}`); return l; }),
  ];
  const ref = new Set(lister(releve));
  const loc = new Set(lister(local));
  const seulementProduction = [...ref].filter((l) => !loc.has(l));
  const seulementLocal = [...loc].filter((l) => !ref.has(l));
  return {
    elements: ref.size,
    seulementProduction,
    seulementLocal,
    // Même forme que les écarts du niveau 2, pour l'attribution au manifeste.
    ecarts: [
      ...seulementProduction.map((ligne) => ({ cote: 'reference', cle: objets.get(ligne), ligne })),
      ...seulementLocal.map((ligne) => ({ cote: 'local', cle: objets.get(ligne), ligne })),
    ],
  };
}

/** Attribution commune des écarts du schéma (niveau 2) et du stockage (niveau 3). */
export function attribuerTout(d, s, manifeste) {
  return attribuer([...d.seulementReference, ...d.seulementLocal, ...s.ecarts], manifeste);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const manifeste = chargerManifeste();
    const sn = verifierSnapshot(manifeste);
    const d = comparer({ manifeste });
    const { psql } = await import('../tests/outils.mjs');
    const s = comparerStockage(psql);
    const i = process.argv.indexOf('--rapport');
    if (i > 0) fs.writeFileSync(process.argv[i + 1], JSON.stringify({ snapshot: sn, ...d, stockage: s }, null, 2));
    const a = attribuerTout(d, s, manifeste);
    const stockageNonAttribues = a.nonAttribues.filter((x) => s.ecarts.includes(x)).length;
    console.log(sn.statut === 'conforme'
      ? 'Snapshot : empreintes conformes au manifeste ; l\'export brut du 02.12.2026 (hors dépôt) a ses empreintes et son nettoyage redonne exactement le snapshot.'
      : `Snapshot : ${sn.statut === 'export-absent' ? 'NON VÉRIFIÉ sur ce poste' : 'ÉCART'} (${sn.fautes.join(' ; ')}).`);
    console.log(`Lignes comparées : ${d.lignesReference}. Écarts avec le snapshot : ${d.seulementReference.length} seulement dans le snapshot, ${d.seulementLocal.length} seulement en local.`);
    console.log(`Attribués aux migrations du manifeste : ${Object.entries(a.attribues).map(([k, n]) => `${k} ${n}`).join(', ') || 'aucun'}. Non attribués : ${a.nonAttribues.length}. Effets déclarés sans trace : ${a.effetsSansTrace.length}.`);
    console.log(`Écarts de forme écartés (snapshot/local) : CHECK normalisés ${d.formesReference.check}/${d.formesLocal.check}, SESSION AUTHORIZATION ${d.formesReference.session}/${d.formesLocal.session}, lignes devenv ${d.formesReference.devenv}/${d.formesLocal.devenv}, virgules finales ${d.formesReference.virgules}/${d.formesLocal.virgules}.`);
    for (const x of a.nonAttribues.slice(0, 30)) console.log(`  non attribué > [${x.cote}] ${x.cle} : ${x.ligne.slice(0, 140)}`);
    for (const x of a.effetsSansTrace) console.log(`  sans trace > ${x.migration} : ${x.effet}`);
    console.log(`Stockage (buckets et policies) comparé au relevé de production : ${s.elements} éléments. Seulement en production : ${s.seulementProduction.length}. Seulement en local : ${s.seulementLocal.length}. Non attribués : ${stockageNonAttribues}.`);
    for (const l of s.seulementProduction) console.log('  production > ' + l.slice(0, 200));
    for (const l of s.seulementLocal) console.log('  local      > ' + l.slice(0, 200));
    console.log(`Parité avec la production actualisée : ${manifeste.target.productionVerification === 'verifiee' ? 'vérifiée' : 'non vérifiée'} (cible ${manifeste.target.gitCommit.slice(0, 12)}, aucun relevé distant postérieur au snapshot du ${manifeste.snapshot.date}).`);
    if (sn.statut === 'ecart' || a.nonAttribues.length || a.effetsSansTrace.length) process.exit(1);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
