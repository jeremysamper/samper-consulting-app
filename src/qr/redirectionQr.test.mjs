// Lancer : node --test src/qr/redirectionQr.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CSP_QR, cibleSure, corpsResolution, echapper, estRobot, hoteDe, lireLien, lireResolution,
  pageMaintenance, pageNeutre, pageSecours, preparerQr, reponseQr, retenirDestination,
} from './redirectionQr.js';

const PROD = 'https://jouanet.com/q/woodland/carte';
const NAVIGATEUR = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

test('chemin : espace et code, majuscules et barre finale tolérées', () => {
  assert.deepEqual(lireLien(PROD), { espace: 'woodland', code: 'carte' });
  assert.deepEqual(lireLien('https://jouanet.com/q/Woodland/Reservation/'), { espace: 'woodland', code: 'reservation' });
  assert.deepEqual(lireLien('https://jouanet.com/Q/WOODLAND/CARTE?essai'), { espace: 'woodland', code: 'carte' });
  assert.deepEqual(lireLien('https://jouanet.com/q/woodland/carte%2D2'), { espace: 'woodland', code: 'carte-2' });
});

test('chemin : paramètres posés par la réécriture quand le chemin est /api/q', () => {
  assert.deepEqual(lireLien('https://jouanet.com/api/q?espace=woodland&code=reservation&essai'), { espace: 'woodland', code: 'reservation' });
  assert.equal(lireLien('https://jouanet.com/api/q'), null);
});

test('chemin : formes refusées sans appel à la base', () => {
  for (const url of [
    'https://jouanet.com/q/woodland',
    'https://jouanet.com/q/woodland/carte/plus',
    'https://jouanet.com/q/-woodland/carte',
    'https://jouanet.com/q/woodland/carte-',
    'https://jouanet.com/q/wo/carte',
    `https://jouanet.com/q/${'a'.repeat(41)}/carte`,
    'https://jouanet.com/q/wood_land/carte',
    'https://jouanet.com/q/wood%20land/carte',
    'https://jouanet.com/q/woodland/%E0%A4%A',
    'https://jouanet.com/q/woodland/caf%C3%A9',
  ]) assert.equal(lireLien(url), null, url);
});

test('hôte : port et liste retirés, minuscules', () => {
  assert.equal(hoteDe('JOUANET.com:443'), 'jouanet.com');
  assert.equal(hoteDe('www.jouanet.com, proxy'), 'www.jouanet.com');
  assert.equal(hoteDe(''), '');
});

test('robots d\'aperçu reconnus, navigateurs comptés', () => {
  const robots = [
    'WhatsApp/2.23.20.0 A',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'Facebot',
    'Twitterbot/1.0',
    'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
    'TelegramBot (like TwitterBot)',
    'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
    'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)',
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
    'SomeCrawler/1.0', 'a spider', 'LinkPreview/3', 'bot',
  ];
  for (const a of robots) assert.equal(estRobot(a), true, a);
  for (const a of [NAVIGATEUR, 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36', '', undefined]) {
    assert.equal(estRobot(a), false, String(a));
  }
});

test('comptage : seulement un vrai passage sur jouanet.com', () => {
  const base = { methode: 'GET', url: PROD, hote: 'jouanet.com', agent: NAVIGATEUR };
  assert.equal(preparerQr(base).compter, true);
  assert.equal(preparerQr({ ...base, hote: 'www.jouanet.com' }).compter, true);
  assert.equal(preparerQr({ ...base, url: `${PROD}?essai` }).compter, false);
  assert.equal(preparerQr({ ...base, url: `${PROD}?essai=1` }).compter, false);
  assert.equal(preparerQr({ ...base, methode: 'HEAD' }).compter, false);
  assert.equal(preparerQr({ ...base, methode: 'HEAD' }).tete, true);
  assert.equal(preparerQr({ ...base, hote: 'sc-app-git-qr-samper-consulting.vercel.app' }).compter, false);
  assert.equal(preparerQr({ ...base, hote: 'samperconsulting-app.com' }).compter, false);
  assert.equal(preparerQr({ ...base, hote: 'localhost:3000' }).compter, false);
  assert.equal(preparerQr({ ...base, agent: 'WhatsApp/2.23' }).compter, false);
  assert.equal(preparerQr({ ...base, url: 'https://jouanet.com/q/woodland' }).compter, false);
  assert.equal(preparerQr({ ...base, url: 'https://jouanet.com/q/woodland' }).lien, null);
});

test('corps de l\'appel à qr_resoudre', () => {
  const p = preparerQr({ methode: 'GET', url: PROD, hote: 'jouanet.com', agent: NAVIGATEUR });
  assert.deepEqual(JSON.parse(corpsResolution(p)), { p_espace: 'woodland', p_code: 'carte', p_compter: true, p_source: 'qr' });
  const essai = preparerQr({ methode: 'GET', url: `${PROD}?essai`, hote: 'jouanet.com', agent: NAVIGATEUR });
  assert.equal(JSON.parse(corpsResolution(essai)).p_compter, false);
});

test('réponse de la base lue avec méfiance', () => {
  const cible = 'https://woodlandvillage.ch/woodlandvillage-restaurant/';
  assert.deepEqual(lireResolution({ statut: 'ok', cible }), { statut: 'ok', cible });
  assert.deepEqual(lireResolution({ statut: 'inactif', site: 'https://woodlandvillage.ch/' }), { statut: 'inactif', site: 'https://woodlandvillage.ch/' });
  assert.deepEqual(lireResolution({ statut: 'introuvable' }), { statut: 'introuvable' });
  assert.deepEqual(lireResolution({ statut: 'introuvable', site: 'javascript:alert(1)' }), { statut: 'introuvable' });
  for (const mauvais of [null, [], 'ok', {}, { statut: 'ok' }, { statut: 'ok', cible: 'http://x.ch/' }, { statut: 'ok', cible: 'https://user:pw@x.ch/' },
    { statut: 'ok', cible: 'https://x.ch/a b' }, { statut: 'autre' }, { code: 'PGRST202', message: 'not found' }]) {
    assert.equal(lireResolution(mauvais), null, JSON.stringify(mauvais));
  }
  assert.equal(cibleSure(`https://x.ch/${'a'.repeat(500)}`), false);
});

test('302 vers la destination, sans cache, noindex', () => {
  const cible = 'https://woodlandvillage.ch/woodlandvillage-restaurant/';
  const r = reponseQr({ resolution: { statut: 'ok', cible } });
  assert.equal(r.statut, 302);
  assert.equal(r.entetes.Location, cible);
  assert.equal(r.entetes['Cache-Control'], 'no-store');
  assert.equal(r.entetes['X-Robots-Tag'], 'noindex');
  assert.equal(r.corps, null);
});

test('base muette : dernière destination connue, sinon 503 qui se recharge', () => {
  const cible = 'https://woodlandvillage.ch/';
  const memoire = reponseQr({ resolution: null, derniere: cible });
  assert.equal(memoire.statut, 302);
  assert.equal(memoire.entetes.Location, cible);
  const secours = reponseQr({ resolution: null });
  assert.equal(secours.statut, 503);
  assert.equal(secours.entetes['Retry-After'], '5');
  assert.equal(secours.entetes['Cache-Control'], 'no-store');
  assert.match(secours.corps, /http-equiv="refresh" content="5"/);
  for (const lang of ['fr', 'en', 'de']) assert.match(secours.corps, new RegExp(`lang="${lang}"`));
  assert.equal(reponseQr({ resolution: null, derniere: 'http://x.ch/' }).statut, 503);
  assert.equal(reponseQr({ resolution: null, tete: true }).corps, null);
});

test('lien inactif ou inconnu : page neutre en 200, jamais une 404', () => {
  const inactif = reponseQr({ resolution: { statut: 'inactif', site: 'https://woodlandvillage.ch/' } });
  assert.equal(inactif.statut, 200);
  assert.equal(inactif.entetes['X-Robots-Tag'], 'noindex');
  assert.match(inactif.corps, /href="https:\/\/woodlandvillage\.ch\/"/);
  assert.match(inactif.corps, /woodlandvillage\.ch</);
  const inconnu = reponseQr({ resolution: { statut: 'introuvable' } });
  assert.equal(inconnu.statut, 200);
  assert.doesNotMatch(inconnu.corps, /<a /);
  assert.notEqual(pageNeutre({ statut: 'inactif' }), pageNeutre({ statut: 'introuvable' }));
});

test('pages sans script, texte échappé, CSP stricte', () => {
  for (const html of [pageSecours(), pageNeutre({ statut: 'inactif', site: 'https://x.ch/?a="><script>' })]) {
    assert.doesNotMatch(html, /<script/i);
    assert.match(html, /<meta name="robots" content="noindex">/);
  }
  assert.equal(echapper(`<a href="x">'&`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
  assert.match(CSP_QR, /default-src 'none'/);
  assert.doesNotMatch(CSP_QR, /script-src/);
  assert.equal(reponseQr({ resolution: { statut: 'ok', cible: 'https://x.ch/' } }).entetes['Content-Security-Policy'], CSP_QR);
});

// Gardes du dépôt (Q-16) : la réécriture /q/ passe avant la règle générale
// de vercel.json, et le service worker ne remplace jamais /q/ ni /menu/ par
// l'app.
test('dépôt : réécriture /q/ avant la règle générale, en-têtes de /q/', () => {
  const vercel = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
  const sources = vercel.rewrites.map((r) => r.source);
  const generale = sources.indexOf('/(.*)');
  const q = vercel.rewrites.findIndex((r) => r.source === '/q/:espace/:code' && r.destination.startsWith('/api/q?'));
  assert.ok(q >= 0, 'réécriture /q/:espace/:code absente');
  assert.ok(generale > q, 'la réécriture /q/ doit précéder la règle générale');
  assert.ok(sources.indexOf('/q/(.*)') >= 0 && sources.indexOf('/q/(.*)') < generale);
  const enTetes = vercel.headers.find((h) => h.source === '/q/(.*)');
  assert.ok(enTetes, 'en-têtes de /q/ absents');
  assert.equal(enTetes.headers.find((h) => h.key === 'Content-Security-Policy').value, CSP_QR);
  const app = vercel.headers[0].source;
  assert.match(app, /q\//, "la CSP de l'app ne doit pas s'appliquer à /q/");
});

test('dépôt : /q/ et /menu/ exclus du repli du service worker', () => {
  const config = readFileSync(new URL('../../vite.config.js', import.meta.url), 'utf8');
  const ligne = config.split('\n').find((l) => l.includes('navigateFallbackDenylist'));
  assert.ok(ligne, 'navigateFallbackDenylist absente');
  assert.ok(ligne.includes('/^\\/q\\//'), '/q/ absent de navigateFallbackDenylist');
  assert.ok(ligne.includes('/^\\/menu\\//'), '/menu/ absent de navigateFallbackDenylist');
  assert.match(config, /registerType: 'prompt'/);
});

test('route : api/q.ts tourne en edge, région fra1', () => {
  const route = readFileSync(new URL('../../api/q.ts', import.meta.url), 'utf8');
  assert.match(route, /runtime: 'edge'/);
  assert.match(route, /regions: \['fra1'\]/);
  assert.doesNotMatch(route, /service_role|SERVICE_ROLE/);
});

test('maintenance : statut lu, site gardé seulement s’il est sûr', () => {
  assert.deepEqual(lireResolution({ statut: 'maintenance' }), { statut: 'maintenance' });
  assert.deepEqual(lireResolution({ statut: 'maintenance', site: 'https://woodlandvillage.ch/' }), { statut: 'maintenance', site: 'https://woodlandvillage.ch/' });
  assert.deepEqual(lireResolution({ statut: 'maintenance', site: 'javascript:alert(1)' }), { statut: 'maintenance' });
});

test('maintenance : page en 200, no-store, noindex, sans script, même CSP que la page neutre', () => {
  const r = reponseQr({ resolution: { statut: 'maintenance', site: 'https://woodlandvillage.ch/' } });
  assert.equal(r.statut, 200);
  assert.equal(r.entetes['Cache-Control'], 'no-store');
  assert.equal(r.entetes['X-Robots-Tag'], 'noindex');
  assert.equal(r.entetes['Content-Security-Policy'], CSP_QR);
  assert.equal(r.entetes['Content-Security-Policy'], reponseQr({ resolution: { statut: 'introuvable' } }).entetes['Content-Security-Policy']);
  assert.equal(r.entetes.Location, undefined);
  for (const mot of ['En cours de maintenance', 'Under maintenance', 'In Wartung', 'Revenez dans quelques instants.']) assert.ok(r.corps.includes(mot), mot);
  assert.match(r.corps, /href="https:\/\/woodlandvillage\.ch\/"/);
  assert.doesNotMatch(r.corps, /<script/i);
  assert.doesNotMatch(pageMaintenance({}), /<a /);
  assert.equal(reponseQr({ resolution: { statut: 'maintenance' }, tete: true }).corps, null);
  // Une destination gardée en mémoire ne l'emporte jamais sur la maintenance.
  assert.equal(reponseQr({ resolution: { statut: 'maintenance' }, derniere: 'https://x.ch/' }).statut, 200);
});

test('mémoire de l’instance : oubliée sur maintenance comme sur tout statut autre que ok', () => {
  const memoire = new Map();
  const cle = 'woodland/carte';
  assert.equal(retenirDestination(memoire, cle, { statut: 'ok', cible: 'https://x.ch/' }), null);
  assert.equal(retenirDestination(memoire, cle, null), 'https://x.ch/');
  for (const statut of ['maintenance', 'inactif', 'introuvable']) {
    retenirDestination(memoire, cle, { statut: 'ok', cible: 'https://x.ch/' });
    assert.equal(retenirDestination(memoire, cle, { statut }), null);
    assert.equal(memoire.has(cle), false, statut);
    assert.equal(retenirDestination(memoire, cle, null), null, statut);
  }
});

test('route : la mémoire passe par retenirDestination', () => {
  const route = readFileSync(new URL('../../api/q.ts', import.meta.url), 'utf8');
  assert.match(route, /retenirDestination\(memoire, cle, resolution\)/);
  assert.doesNotMatch(route, /memoire\.set\(/);
});

test('carte digitale (D-6) : adresse /menu/ bâtie sur l’hôte de la requête', () => {
  const p = preparerQr({ methode: 'GET', url: PROD, hote: 'jouanet.com', agent: NAVIGATEUR });
  assert.deepEqual(lireResolution({ statut: 'ok', menu: 'woodland' }, { hote: p.hote }), { statut: 'ok', cible: 'https://jouanet.com/menu/woodland' });
  const apercu = preparerQr({ methode: 'GET', url: PROD, hote: 'sc-app-git-x-samper-consulting.vercel.app', agent: NAVIGATEUR });
  assert.equal(lireResolution({ statut: 'ok', menu: 'woodland' }, { hote: apercu.hote }).cible, 'https://sc-app-git-x-samper-consulting.vercel.app/menu/woodland');
  // Forme refusée : lue comme une panne, jamais une adresse bâtie de travers.
  assert.equal(lireResolution({ statut: 'ok', menu: 'Woodland/../x' }, { hote: 'jouanet.com' }), null);
  // Un hôte qui ne sert pas l'app ne bâtit jamais l'adresse : origine canonique.
  for (const hote of ['evil.com', 'evil.com/x', 'a..b', 'jouanet.com.evil.com', 'sc-app-samper-consulting.vercel.app.evil.com', undefined]) {
    assert.equal(lireResolution({ statut: 'ok', menu: 'woodland' }, { hote }).cible, 'https://jouanet.com/menu/woodland', String(hote));
  }
  assert.equal(lireResolution({ statut: 'ok', menu: 'woodland' }, { hote: 'www.jouanet.com' }).cible, 'https://www.jouanet.com/menu/woodland');
  // Une réponse d'avant le lot 3 garde sa lecture.
  assert.deepEqual(lireResolution({ statut: 'ok', cible: 'https://woodlandvillage.ch/' }, { hote: 'jouanet.com' }), { statut: 'ok', cible: 'https://woodlandvillage.ch/' });
});

test('carte digitale (D-6) : source « carte » pour ?depuis=carte, sinon « qr »', () => {
  const depuisCarte = preparerQr({ methode: 'GET', url: 'https://jouanet.com/q/woodland/reservation?depuis=carte', hote: 'jouanet.com', agent: NAVIGATEUR });
  assert.equal(depuisCarte.source, 'carte');
  assert.equal(depuisCarte.compter, true);
  assert.equal(JSON.parse(corpsResolution(depuisCarte)).p_source, 'carte');
  const scan = preparerQr({ methode: 'GET', url: PROD, hote: 'jouanet.com', agent: NAVIGATEUR });
  assert.equal(JSON.parse(corpsResolution(scan)).p_source, 'qr');
  const autre = preparerQr({ methode: 'GET', url: `${PROD}?depuis=ailleurs`, hote: 'jouanet.com', agent: NAVIGATEUR });
  assert.equal(JSON.parse(corpsResolution(autre)).p_source, 'qr');
  assert.equal(JSON.parse(corpsResolution({ lien: { espace: 'a1b', code: 'c2d' }, compter: true, source: 'x' })).p_source, 'qr');
});

test('route : api/q.ts passe l’hôte à lireResolution et la source à corpsResolution', () => {
  const route = readFileSync(new URL('../../api/q.ts', import.meta.url), 'utf8');
  assert.match(route, /lireResolution\(await r\.json\(\), \{ hote: prep\.hote \}\)/);
  assert.match(route, /source: string/);
  // La mémoire de l'instance est tenue par hôte : un hôte n'en sert jamais un autre.
  assert.match(route, /const cle = `\$\{prep\.hote\}\|/);
});
