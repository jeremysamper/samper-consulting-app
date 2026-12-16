// Lancer : node --test src/carteDigitale/routeMenu.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CACHE_CARTE, CSP_MENU, corpsLecture, lireAdresseMenu, lireCarte, pageBientot, pageIntrouvable, pagePanne, reponseMenu, siteDeLecture,
} from './routeMenu.js';

const carteOk = () => ({
  statut: 'ok', espace: 'woodland', langue: 'fr', jour: '2026-12-16',
  maison: { nom: 'Woodland Village', site: 'https://woodlandvillage.ch/', logo: null, reservation: true },
  identite: null,
  version: { id: 'v1', titre: 'Hiver', mise_en_ligne_le: '2026-12-01T08:00:00Z', contenu: { volets: [] } },
  etats: {}, epuises_caisse: [], suggestions: [], allergenes: { plats: {}, recettes: {} }, traductions: {},
});

test('adresse : espace et langue, majuscules et barre finale tolérées', () => {
  assert.deepEqual(lireAdresseMenu('https://jouanet.com/menu/woodland'), { espace: 'woodland', langue: 'fr' });
  assert.deepEqual(lireAdresseMenu('https://jouanet.com/menu/Woodland/'), { espace: 'woodland', langue: 'fr' });
  assert.deepEqual(lireAdresseMenu('https://jouanet.com/menu/woodland/EN'), { espace: 'woodland', langue: 'en' });
  assert.deepEqual(lireAdresseMenu('https://jouanet.com/menu/woodland/de/'), { espace: 'woodland', langue: 'de' });
  assert.deepEqual(lireAdresseMenu('https://jouanet.com/api/menu?espace=woodland&langue=de'), { espace: 'woodland', langue: 'de' });
  assert.deepEqual(lireAdresseMenu('https://jouanet.com/api/menu?espace=woodland'), { espace: 'woodland', langue: 'fr' });
});

test('adresse : formes refusées, 404 sans appel', () => {
  for (const url of [
    'https://jouanet.com/menu', 'https://jouanet.com/menu/', 'https://jouanet.com/menu/wo', 'https://jouanet.com/menu/woodland/it',
    'https://jouanet.com/menu/woodland/fr', 'https://jouanet.com/menu/woodland/en/x', 'https://jouanet.com/menu/%E0%A4%A',
    'https://jouanet.com/menu/-woodland', 'https://jouanet.com/menu/wood_land', 'https://jouanet.com/api/menu',
    'https://jouanet.com/api/menu?espace=woodland&langue=fr', 'https://jouanet.com/menu/%3Cscript%3E',
  ]) assert.equal(lireAdresseMenu(url), null, url);
});

test('corps de l’appel à carte_digitale_publique', () => {
  assert.deepEqual(JSON.parse(corpsLecture({ espace: 'woodland', langue: 'en' })), { p_espace: 'woodland', p_langue: 'en' });
});

test('réponse de la base lue avec méfiance', () => {
  assert.equal(lireCarte(null), null);
  assert.equal(lireCarte('ok'), null);
  assert.equal(lireCarte({ statut: 'erreur' }), null);
  assert.deepEqual(lireCarte({ statut: 'introuvable' }), { statut: 'introuvable' });
  assert.deepEqual(lireCarte({ statut: 'vide', maison: { nom: 'W', site: 'javascript:alert(1)' } }), { statut: 'vide', maison: { nom: 'W', site: null } });
  assert.equal(lireCarte({ ...carteOk(), version: { contenu: {} } }), null);
  assert.equal(lireCarte({ ...carteOk(), jour: '16.12.2026' }), null);
  assert.equal(lireCarte({ ...carteOk(), maison: null }), null);
  const lu = lireCarte({ ...carteOk(), etats: null, suggestions: 'x', traductions: [] });
  assert.deepEqual([lu.etats, lu.suggestions, lu.traductions], [{}, [], {}]);
  assert.equal(lireCarte({ ...carteOk(), maison: { nom: 'W', site: 'http://x.ch' } }).maison.site, null);
});

test('carte en ligne : 200, cache de 60 s au CDN, noindex, CSP sans script', () => {
  const adresse = { espace: 'woodland', langue: 'en' };
  let recu = null;
  const r = reponseMenu({ adresse, lecture: lireCarte(carteOk()), rendre: (d, o) => { recu = o; return '<!DOCTYPE html><p>carte</p>'; } });
  assert.equal(r.statut, 200);
  assert.equal(r.entetes['Cache-Control'], 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
  assert.equal(r.entetes['Cache-Control'], CACHE_CARTE);
  assert.equal(r.entetes['X-Robots-Tag'], 'noindex');
  assert.equal(r.entetes['Content-Type'], 'text/html; charset=utf-8');
  assert.equal(r.entetes['Content-Security-Policy'], "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self' https://ppmtoiqgajwcdkbnrcll.supabase.co; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  assert.doesNotMatch(CSP_MENU, /script/);
  assert.equal(recu.langue, 'en');
  assert.equal(reponseMenu({ adresse, lecture: lireCarte(carteOk()), rendre: () => 'x', tete: true }).corps, null);
});

test('espace inconnu ou mal formé : 404, no-store, page neutre', () => {
  const inconnu = reponseMenu({ adresse: { espace: 'inconnu', langue: 'fr' }, lecture: { statut: 'introuvable' }, rendre: () => 'x' });
  assert.equal(inconnu.statut, 404);
  assert.equal(inconnu.entetes['Cache-Control'], 'no-store');
  const malForme = reponseMenu({ adresse: null, lecture: null, rendre: () => 'x' });
  assert.equal(malForme.statut, 404);
  assert.match(malForme.corps, /ne mène à aucune carte/);
});

test('aucune version en ligne : 200, « La carte sera bientôt en ligne », lien du site', () => {
  const r = reponseMenu({ adresse: { espace: 'woodland', langue: 'fr' }, lecture: lireCarte({ statut: 'vide', maison: { nom: 'Woodland Village', site: 'https://woodlandvillage.ch/' } }), rendre: () => 'x' });
  assert.equal(r.statut, 200);
  assert.equal(r.entetes['Cache-Control'], CACHE_CARTE);
  assert.match(r.corps, /La carte sera bientôt en ligne/);
  assert.match(r.corps, /href="https:\/\/woodlandvillage\.ch\/"/);
  assert.match(r.corps, /<title>Woodland Village, La carte<\/title>/);
});

test('base en panne ou rendu en échec : 503, no-store, trois langues, site connu', () => {
  const r = reponseMenu({ adresse: { espace: 'woodland', langue: 'fr' }, lecture: null, site: 'https://woodlandvillage.ch/', rendre: () => 'x' });
  assert.equal(r.statut, 503);
  assert.equal(r.entetes['Cache-Control'], 'no-store');
  assert.match(r.corps, /lang="fr"[\s\S]*lang="en"[\s\S]*lang="de"/);
  assert.match(r.corps, /woodlandvillage\.ch/);
  const casse = reponseMenu({ adresse: { espace: 'woodland', langue: 'fr' }, lecture: lireCarte(carteOk()), rendre: () => { throw new Error('x'); } });
  assert.equal(casse.statut, 503);
  assert.equal(siteDeLecture(lireCarte(carteOk())), 'https://woodlandvillage.ch/');
  assert.equal(siteDeLecture({ statut: 'introuvable' }), null);
  assert.equal(siteDeLecture(null), null);
});

test('pages neutres : aucun script, texte échappé', () => {
  for (const html of [pageIntrouvable(), pageBientot({ maison: { nom: '<script>alert(1)</script>', site: null } }), pagePanne({})]) {
    assert.doesNotMatch(html, /<script/i);
    assert.match(html, /<meta name="robots" content="noindex">/);
  }
  assert.match(pageBientot({ maison: { nom: '<b>x</b>' } }), /&lt;b&gt;x&lt;\/b&gt;/);
});

test('dépôt : réécritures /menu/ avant la règle générale, en-têtes de /menu/', () => {
  const vercel = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
  const sources = vercel.rewrites.map((r) => r.source);
  const generale = sources.indexOf('/(.*)');
  ['/menu/:espace', '/menu/:espace/', '/menu/:espace/:langue', '/menu/:espace/:langue/', '/menu', '/menu/(.*)'].forEach((s) => {
    assert.ok(sources.indexOf(s) > -1 && sources.indexOf(s) < generale, s);
  });
  assert.equal(vercel.rewrites.find((r) => r.source === '/menu/:espace/:langue').destination, '/api/menu?espace=:espace&langue=:langue');
  assert.match(vercel.headers[0].source, /menu\//, 'la CSP de l’app ne s’applique pas à /menu/');
  const bloc = vercel.headers.find((h) => h.source === '/menu/(.*)');
  const csp = bloc.headers.find((h) => h.key === 'Content-Security-Policy').value;
  assert.equal(csp, CSP_MENU);
  assert.equal(bloc.headers.find((h) => h.key === 'X-Robots-Tag').value, 'noindex');
});

test('route : api/menu.ts tourne en edge, région fra1, clé publique seulement', () => {
  const route = readFileSync(new URL('../../api/menu.ts', import.meta.url), 'utf8');
  assert.match(route, /runtime: 'edge'/);
  assert.match(route, /regions: \['fra1'\]/);
  assert.match(route, /rpc\/carte_digitale_publique/);
  assert.match(route, /DELAI_LECTURE_MS/);
  assert.doesNotMatch(route, /SERVICE_ROLE|service_role/i);
});
