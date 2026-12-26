// Essai des six fonctions Edge qui contrôlent l'établissement elles-mêmes avec
// la clé de service. Les vraies fonctions tournent sous Node avec une base et un
// stockage simulés : aucun appel ne sort du poste (fetch lève une erreur).
//
//   node supabase/essais/etablissement-desactive/fonctions.mjs [dossier des fonctions]
//
// Sans dossier : celles du dépôt. Avec la variable ANCIENNE=1, le banc attend le
// comportement d'avant (établissement désactivé encore ouvert à son équipe) : il
// prouve ainsi qu'il voit le défaut.
//
// Couvre aussi la caisse Lightspeed : relier, choisir le restaurant, tester,
// délier et importer sont réservés au consultant et au patron, et le retour de
// Lightspeed n'accepte qu'un state signé par pos-oauth depuis moins d'un quart
// d'heure. Lightspeed est simulé.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const FONCTIONS = path.resolve(process.argv[2] || path.join(ICI, '../../functions'));
const ANCIENNE = process.env.ANCIENNE === '1';
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fonctions-ferme-'));

// ── Base simulée ────────────────────────────────────────────────────────────
const CONN = (etab) => ({ id: `conn-${etab}`, etablissement_id: etab, provider_id: 'prov', status: 'disconnected' });
const ETABS = ['ouvert', 'ferme', 'vide', 'autre'];
let base, gestes, panne;
function remettre() {
  gestes = [];
  panne = new Set();
  base = {
    etablissements: [
      { id: 'ouvert', actif: true }, { id: 'ferme', actif: false }, { id: 'vide', actif: null }, { id: 'autre', actif: true },
    ],
    profiles: [
      { id: 'consultant', role: 'consultant', actif: true, etablissement_ids: ['ouvert', 'ferme'] },
      { id: 'patron', role: 'patron', actif: true, etablissement_ids: ['ouvert', 'ferme', 'vide'] },
      { id: 'cuisine', role: 'resp_cuisine', actif: null, etablissement_ids: ['ouvert', 'ferme', 'vide'] },
      { id: 'coupe', role: 'patron', actif: false, etablissement_ids: ['ouvert', 'ferme'] },
      { id: 'etranger', role: 'patron', actif: true, etablissement_ids: ['autre'] },
      { id: 'sansetab', role: 'patron', actif: true, etablissement_ids: null },
    ],
    pos_providers: [{ id: 'prov', slug: 'lightspeed' }],
    pos_connections: ETABS.map(CONN),
    haccp_tracabilite: ETABS.map((e) => ({ id: `trace-${e}`, etablissement_id: e, storage_path: `${e}/x.jpg` })),
  };
}

function requete(table) {
  const filtres = [];
  let geste = 'lire', seule = null;
  const q = {
    select: () => q, order: () => q, limit: () => q, gte: () => q, lte: () => q, lt: () => q, neq: () => q, not: () => q, or: () => q,
    eq: (c, v) => { filtres.push((l) => l[c] === v); return q; },
    in: (c, v) => { filtres.push((l) => v.includes(l[c])); return q; },
    is: (c, v) => { filtres.push((l) => (l[c] ?? null) === v); return q; },
    insert: () => { geste = 'ajouter'; return q; },
    update: () => { geste = 'modifier'; return q; },
    upsert: () => { geste = 'ajouter'; return q; },
    delete: () => { geste = 'supprimer'; return q; },
    single: () => { seule = 'une'; return q; },
    maybeSingle: () => { seule = 'peut-être'; return q; },
    then: (ok, ko) => Promise.resolve().then(() => {
      if (panne.has(table)) return { data: null, error: { message: 'panne simulée' } };
      const lignes = (base[table] || []).filter((l) => filtres.every((f) => f(l)));
      if (geste !== 'lire') gestes.push(`${geste} ${table} ${lignes.map((l) => l.id).join(',')}`);
      if (geste === 'supprimer') base[table] = (base[table] || []).filter((l) => !lignes.includes(l));
      if (seule) return { data: lignes[0] ?? null, error: seule === 'une' && !lignes.length ? { message: 'aucune ligne' } : null };
      return { data: lignes, error: null };
    }).then(ok, ko),
  };
  return q;
}
globalThis.__createClient = (_url, cle, options) => {
  const entete = options?.global?.headers?.Authorization || '';
  const personne = (jeton) => {
    const id = String(jeton || entete).replace(/^Bearer\s+/i, '');
    return base.profiles.some((p) => p.id === id)
      ? { data: { user: { id, email: `${id}@essai` } }, error: null }
      : { data: { user: null }, error: { message: 'jeton refusé' } };
  };
  return {
    auth: { getUser: async (jeton) => personne(jeton) },
    from: (t) => { if (cle !== 'service') throw new Error(`lecture de ${t} sans la clé de service`); return requete(t); },
    rpc: async () => ({ data: null, error: null }),
    storage: { from: (seau) => ({
      upload: async () => { gestes.push(`déposer ${seau}`); return { error: null }; },
      remove: async () => { gestes.push(`retirer ${seau}`); return { error: null }; },
      getPublicUrl: (p) => ({ data: { publicUrl: `essai://${p}` } }),
    }) },
  };
};
const LIGHTSPEED = [
  [/\/token$/, { access_token: 'jeton', refresh_token: 'suite', expires_in: 3600 }],
  [/\/businesses$/, { businesses: [{ id: 'b1', name: 'Maison' }] }],
  [/\/businesses\/b1\/locations$/, { locations: [{ id: 'l1', name: 'Salle' }] }],
  [/\/business-locations\?/, { ok: true }],
];
globalThis.fetch = async (u) => {
  const vu = LIGHTSPEED.find(([motif]) => motif.test(String(u)));
  if (!vu) throw new Error(`appel sortant refusé par le banc : ${u}`);
  return Response.json(vu[1]);
};

const ENV = { SUPABASE_URL: 'http://essai.test', SUPABASE_ANON_KEY: 'publique', SUPABASE_SERVICE_ROLE_KEY: 'service', CRON_SECRET: 'cron-essai',
  LS_CLIENT_ID: 'client', LS_CLIENT_SECRET: 'secret', LS_REDIRECT_URI: 'http://essai.test/retour', LS_ENV: 'demo' };
let pris;
globalThis.Deno = {
  env: { get: (n) => ENV[n] },
  serve: (f) => { pris = f; },
  readTextFile: async (u) => fs.promises.readFile(path.join(FONCTIONS, 'pos-orders-poll/__fixtures__', path.basename(String(u))), 'utf8'),
};

async function charger(nom) {
  const sortie = path.join(TEMP, `${nom}.mjs`);
  await build({
    entryPoints: [path.join(FONCTIONS, nom, 'index.ts')], outfile: sortie, bundle: true, format: 'esm', platform: 'node', logLevel: 'error',
    plugins: [{ name: 'supabase-simule', setup(b) {
      b.onResolve({ filter: /^(jsr|npm):/ }, (a) => ({ path: a.path, namespace: 'simule' }));
      b.onLoad({ filter: /.*/, namespace: 'simule' }, () => ({ contents: 'export const createClient = globalThis.__createClient;' }));
    } }],
  });
  pris = null;
  await import(pathToFileURL(sortie).href);
  if (!pris) throw new Error(`${nom} n'a pas appelé Deno.serve`);
  return pris;
}

// ── Appels ──────────────────────────────────────────────────────────────────
const enJson = (corps) => ({ body: JSON.stringify(corps), headers: { 'Content-Type': 'application/json' } });
const enPhoto = (champs) => {
  const f = new FormData();
  f.append('file', new File([new Uint8Array([1, 2, 3])], 'a.jpg', { type: 'image/jpeg' }));
  for (const [c, v] of Object.entries(champs)) f.append(c, v);
  return { body: f, headers: {} };
};
// passe : ce que la fonction répond une fois la garde franchie.
const DIRECTION = ANCIENNE ? null : ['consultant', 'patron'];
const lightspeed = (action, plus) => (e) => enJson({ action, etablissementId: e, providerId: 'prov', ...plus?.(e) });
const APPELS = [
  { nom: 'upload-recette-photo', fait: (e) => enPhoto({ etabId: e, type: 'plat', id: '1' }), passe: 200, geste: /déposer/ },
  { nom: 'upload-haccp-photo', cas: 'dépôt', fait: (e) => enPhoto({ etabId: e }), passe: 200, geste: /déposer/ },
  { nom: 'upload-haccp-photo', cas: 'suppression', fait: (e) => enJson({ action: 'delete', id: `trace-${e}` }), passe: 200, geste: /supprimer/ },
  { nom: 'pos-oauth', cas: 'status', fait: (e) => enJson({ action: 'status', etablissementId: e, providerId: 'prov' }), passe: 200 },
  { nom: 'pos-oauth', cas: 'relier', fait: lightspeed('get_auth_url'), passe: 200, roles: DIRECTION },
  { nom: 'pos-oauth', cas: 'choisir le restaurant', fait: lightspeed('set_location', (e) => ({ connectionId: `conn-${e}`, businessId: 'b1', locationId: 'l1' })), passe: 200, geste: /modifier pos_connections conn-/, roles: DIRECTION },
  { nom: 'pos-oauth', cas: 'tester', fait: lightspeed('test'), passe: 200, geste: /modifier pos_connections conn-/, roles: DIRECTION },
  { nom: 'pos-oauth', cas: 'délier', fait: lightspeed('disconnect'), passe: 200, geste: /modifier pos_connections conn-/, roles: DIRECTION },
  { nom: 'pos-orders-poll', cas: 'à blanc', fait: (e) => enJson({ etablissementId: e, dryRun: true }), passe: 200, roles: ['consultant', 'resp_cuisine'] },
  { nom: 'pos-backfill', cas: 'connexion inactive', fait: (e) => enJson({ connectionId: `conn-${e}`, dryRun: true }), passe: 400, dit: 'Connexion non active', roles: DIRECTION },
  { nom: 'spa-mailer', cas: 'etat', fait: (e) => enJson({ action: 'etat', etablissementId: e }), passe: 200, spa: true },
  { nom: 'spa-mailer', cas: 'boite_smtp', fait: (e) => enJson({ action: 'boite_smtp', etablissementId: e, adresse: 'x' }), passe: 400, dit: 'Vérifiez l’adresse e-mail.', spa: true, roles: ['consultant', 'patron'] },
];

let reussis = 0;
const echecs = [];
const noter = (cas, attendu, obtenu) => {
  if (attendu === obtenu) reussis += 1;
  else echecs.push(`${cas}\n    attendu ${attendu}\n    obtenu  ${obtenu}`);
};
const appeler = async (f, { body, headers }, qui) => {
  const r = await f(new Request('http://essai.test/f', { method: 'POST', body, headers: { ...headers, ...(qui ? { Authorization: `Bearer ${qui}` } : {}) } }));
  const texte = await r.text();
  let dit = ''; try { dit = JSON.parse(texte).error || ''; } catch { dit = texte.slice(0, 80); }
  return { code: r.status, dit };
};

const charges = new Map();
for (const nom of new Set(APPELS.map((a) => a.nom))) charges.set(nom, await charger(nom));
remettre();
const personnes = base.profiles.map((p) => p.id);

for (const a of APPELS) {
  const f = charges.get(a.nom);
  const titre = `${a.nom}${a.cas ? `, ${a.cas}` : ''}`;
  for (const qui of [...personnes, 'inconnu']) {
    for (const etab of ETABS) {
      remettre();
      const p = base.profiles.find((x) => x.id === qui);
      const fermee = etab === 'ferme' && p?.role !== 'consultant' && !ANCIENNE;
      const attache = Boolean(p?.etablissement_ids?.includes(etab));
      let attendu = a.passe;
      if (!p) attendu = 401;
      else if (p.actif === false) attendu = a.spa ? 401 : 403;
      else if (!attache || fermee || (a.roles && !a.roles.includes(p.role))) attendu = 403;
      const r = await appeler(f, a.fait(etab), qui);
      noter(`${titre} : ${qui} sur ${etab}`, attendu, r.code);
      if (attendu === a.passe) {
        if (a.dit) noter(`${titre} : ${qui} sur ${etab}, message`, a.dit, r.dit);
        if (a.geste) noter(`${titre} : ${qui} sur ${etab}, geste fait`, true, gestes.some((g) => a.geste.test(g)));
      } else noter(`${titre} : ${qui} sur ${etab}, aucun geste`, '', gestes.join(', '));
    }
  }
  if (ANCIENNE) continue;
  // Lecture de l'établissement en échec : fermé, avec un code que l'app réessaie.
  remettre(); panne.add('etablissements');
  const r = await appeler(f, a.fait('ouvert'), 'cuisine');
  noter(`${titre} : établissement illisible`, a.spa ? 401 : 500, r.code);
  noter(`${titre} : établissement illisible, aucun geste`, '', gestes.join(', '));
}

// Retour de Lightspeed, sans session : seul un state signé par pos-oauth, en
// cours de validité et intact, relie la caisse, et à son seul établissement.
if (!ANCIENNE) {
  const oauth = charges.get('pos-oauth');
  const retour = async (state) => {
    remettre();
    const r = await oauth(new Request(`http://essai.test/f?code=c&state=${encodeURIComponent(state)}`));
    return { code: r.status, texte: await r.text(), gestes: gestes.join(', ') };
  };
  remettre();
  const lien = await oauth(new Request('http://essai.test/f', { method: 'POST', ...enJson({ action: 'get_auth_url', etablissementId: 'ouvert', providerId: 'prov' }), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer patron' } }));
  const bon = new URL((await lien.json()).url).searchParams.get('state');
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const vise = { etablissementId: 'autre', providerId: 'prov', expire: Date.now() + 60_000 };
  const ok = await retour(bon);
  noter('retour Lightspeed, state signé', 'modifier pos_connections conn-ouvert', ok.gestes);
  noter('retour Lightspeed, state signé, réussite dite', true, ok.texte.includes('pos_oauth_success'));
  const refus = {
    'écrit à la main, ancien format': Buffer.from(JSON.stringify(vise)).toString('base64'),
    'sans signature': b64(vise),
    'signature vide': `${b64(vise)}.`,
    'signature d’un autre state': `${b64(vise)}.${bon.split('.')[1]}`,
    'signature abîmée': `${bon.slice(0, -4)}AAAA`,
    'illisible': '%%%.%%%',
  };
  const maintenant = Date.now;
  for (const [cas, state] of Object.entries(refus)) {
    const r = await retour(state);
    noter(`retour Lightspeed, ${cas}`, '400 et aucun geste', `${r.code} et ${r.gestes || 'aucun geste'}`);
  }
  for (const [cas, minutes, attendu] of [['après 14 minutes', 14, 'modifier pos_connections conn-ouvert'], ['après 16 minutes', 16, '']]) {
    Date.now = () => maintenant() + minutes * 60_000;
    try { noter(`retour Lightspeed, ${cas}`, attendu, (await retour(bon)).gestes); } finally { Date.now = maintenant; }
  }
}

// Ce qui ne dépend pas d'une session de l'équipe ne change pas : tâche planifiée
// sans son secret refusée, avec son secret acceptée, page publique joignable.
remettre();
const spa = charges.get('spa-mailer');
noter('spa-mailer, anniversaires sans secret', 401, (await appeler(spa, enJson({ action: 'anniversaires' }), null)).code);
noter('spa-mailer, anniversaires avec secret', 200, (await appeler(spa, enJson({ action: 'anniversaires' }), 'cron-essai')).code);
const publique = await appeler(spa, enJson({ action: 'public_table_infos', slug: 'maison' }), null);
noter('spa-mailer, page publique sans session', true, publique.code !== 401 && publique.code !== 403);

fs.rmSync(TEMP, { recursive: true, force: true });
for (const e of echecs) console.log('ÉCHEC', e);
console.log(`${ANCIENNE ? 'version d’avant' : 'version corrigée'} : ${reussis} réussis, ${echecs.length} en échec`);
process.exit(echecs.length ? 1 : 0);
