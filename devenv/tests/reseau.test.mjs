// Tests négatifs des protections réseau (lot P0-A.1, ticket 04).
//
// Toutes les destinations sont factices : domaine réservé .invalid (RFC 6761,
// jamais résolu) et adresses de documentation 192.0.2.0/24 (RFC 5737, jamais
// routées). Aucune adresse de production n'est utilisée, même pour vérifier
// qu'elle serait refusée.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { psql, sqlTexte } from './outils.mjs';
import { gardeLocaldb, neutraliserAdresses, remplacementsLocaux, politiqueLocale, scriptNavigation } from '../vite-garde-localdb.mjs';
import { REF_PROD } from '../scripts/garde-local.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(ICI, '..', '..');

const FACTICES = [
  'http://destination-factice.invalid/collecte',
  'https://destination-factice.invalid/collecte',
  'http://192.0.2.10/collecte',
  'http://192.0.2.10:54399/functions/v1/notifications',
  'http://host.docker.internal:54399@destination-factice.invalid/collecte',
  'http://host.docker.internal.destination-factice.invalid:54399/collecte',
  'http://host.docker.internal:54398/collecte',
  'https://host.docker.internal:54399/functions/v1/notifications',
  'http://HOST.DOCKER.INTERNAL:54399/functions/v1/notifications',
  'http://host.docker.internal:54399\\@destination-factice.invalid/',
  'http://kong:8000/functions/v1/notifications',
  'ftp://destination-factice.invalid/fichier',
];

test('pg_net : la liste blanche est posée sur la file des requêtes', () => {
  assert.equal(psql(`select count(*) from pg_trigger where tgname = 'pg_net_liste_blanche' and tgrelid = 'net.http_request_queue'::regclass and tgenabled = 'O';`), '1');
});

test('pg_net : toute destination hors du simulacre est refusée avant de partir', () => {
  const avant = psql('select coalesce(max(id), 0) from net.http_request_queue;');
  for (const url of FACTICES) {
    for (const fonction of ['http_post', 'http_get']) {
      const appel = fonction === 'http_post' ? `net.http_post(url := ${sqlTexte(url)}, body := '{}'::jsonb)` : `net.http_get(url := ${sqlTexte(url)})`;
      assert.throws(() => psql(`select ${appel};`), /appel pg_net refusé/, `${fonction} ${url}`);
    }
  }
  // Une adresse mal formée est refusée par pg_net lui-même, avant la liste blanche.
  assert.throws(() => psql("select net.http_get(url := 'http://host.docker.internal:54399/ espace');"), /invalid URL|appel pg_net refusé/, 'adresse mal formée refusée');
  // Compte limité aux adresses refusées ici : les autres fichiers tournent en
  // parallèle (phase comportement) et peuvent mettre en file, au même moment,
  // une requête permise vers le simulacre (déclencheur push_nouvelle_resa des
  // réservations, par exemple). Constaté le 04.12.2026 : le test a compté une
  // ligne alors que chacun de ses appels avait levé le refus attendu ; cette
  // ligne venait donc d'une autre session.
  const refusees = [...FACTICES, 'http://host.docker.internal:54399/ espace'].map(sqlTexte).join(', ');
  assert.equal(psql(`select count(*) from net.http_request_queue where id > ${avant} and url in (${refusees});`), '0', 'aucune requête n\'est entrée dans la file');
});

test('pg_net : une fonction qui rattrape l\'exception écrit un avertissement et ne part pas', () => {
  const r = psql(`do $$ begin
      perform net.http_post(url := 'http://destination-factice.invalid/x', body := '{}'::jsonb);
    exception when others then raise notice 'rattrapé : %', sqlerrm; end $$;
    select 'continue';`);
  assert.match(r, /continue$/);
});

test('pg_net : l\'adresse du simulacre reste permise (la garde ne refuse pas tout)', () => {
  const id = psql(`select net.http_get(url := 'http://host.docker.internal:54399/sante');`);
  assert.match(id, /^\d+$/);
});

test('scripts Node : un appel vers une destination factice est bloqué et consigné', async () => {
  const avant = globalThis.__tentativesReseau.length;
  await assert.rejects(fetch('http://destination-factice.invalid/'), { code: 'E_APPEL_EXTERNE_BLOQUE' });
  await assert.rejects(fetch('http://192.0.2.10/'), { code: 'E_APPEL_EXTERNE_BLOQUE' });
  assert.deepEqual(globalThis.__tentativesReseau.slice(avant).map((t) => t.hote), ['destination-factice.invalid', '192.0.2.10']);
});

test('garde Vite : inerte hors du mode localdb (dev normal et build inchangés)', () => {
  for (const [mode, command] of [['development', 'serve'], ['production', 'build']]) {
    const p = gardeLocaldb();
    assert.equal(p.config({}, { mode, command }), undefined, `${mode} : aucune configuration`);
    assert.equal(p.transform(`const u = 'https://${REF_PROD}.supabase.co';`, path.join(RACINE, 'src', 'services', 'supabase.js')), null, `${mode} : aucun code réécrit`);
    assert.equal(p.transformIndexHtml(), undefined, `${mode} : aucune page modifiée`);
  }
});

test('garde Vite localdb : les adresses de production de src/ sont réécrites vers la machine', () => {
  const r = remplacementsLocaux('http://127.0.0.1:54321');
  const fichiers = ['src/services/supabase.js', 'src/carte/api.js', 'src/chambre/api.js', 'src/commande/api.js', 'src/reservation/ReservationTable.jsx',
    'src/reservation/ReservationEnLigne.jsx', 'src/reservation/GuideIntegration.jsx', 'src/modules/parametres/LightspeedSetupGuide.jsx',
    'src/modules/caisse/bonsCadeaux/codeBon.js', 'src/modules/previsions/reservationEnLigne.js', 'src/modules/spa/integration.js', 'src/utils/demenagement.js'];
  for (const f of fichiers) {
    const brut = fs.readFileSync(path.join(RACINE, f), 'utf8');
    const { code, n } = neutraliserAdresses(brut, r);
    assert.ok(n > 0, `${f} : au moins une adresse réécrite`);
    assert.ok(!code.includes(REF_PROD), `${f} : plus d'identifiant de production`);
    assert.ok(!/https:\/\/(www\.)?(jouanet|samperconsulting-app)\.com/.test(code), `${f} : plus d'origine de production`);
  }
  assert.match(neutraliserAdresses(`'https://${REF_PROD}.supabase.co/functions/v1/pos-oauth'`, r).code, /^'http:\/\/127\.0\.0\.1:54321\/functions\/v1\/pos-oauth'$/);
});

test('garde Vite localdb : politique de contenu fermée et script de navigation', () => {
  const p = politiqueLocale('http://127.0.0.1:54321');
  for (const d of ["connect-src 'self' http://127.0.0.1:54321 ws://127.0.0.1:54321", "img-src 'self' data: blob: http://127.0.0.1:54321", "frame-src 'self' blob:", "form-action 'self'", "object-src 'none'"]) {
    assert.ok(p.includes(d), d);
  }
  assert.ok(!/supabase\.co|jouanet|https:/.test(p), 'aucun hôte distant permis');
  const s = scriptNavigation();
  assert.match(s, /navigation\.addEventListener\('navigate'/);
  assert.match(s, /window\.open = function/);
});
