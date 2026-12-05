// Suppression d'horaires par le serveur (lot P0-B-E3, E3-05, étape 1) :
// planning_supprimer (migration 20261204_planning_supprimer), appelée par le
// chemin de l'écran (suppressionHoraires.js) avec le jeton du compte.
//
// Droits comme la policy shifts_delete, compte désactivé refusé, horaire d'une
// autre maison traité comme absent, version relue sous verrou, tout ou rien,
// rejeu sans effet, attente derrière planning_appliquer sur le même jour.
// Aucune écriture directe n'est fermée ici : la policy reste (étape 2, point
// d'arrêt).
//
// Base locale seulement. Maisons d'essai créées et retirées par le test
// (MARQUE), comptes du serveur d'authentification local (@essai.test), profils
// d'essai sans compte.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { clientAnonyme, clientService, psql, psqlEnFond, sqlTexte, testComportement as test } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';
import { supprimerHoraires } from '../../src/modules/planning/suppressionHoraires.js';
import { horaireDepuisLigne } from '../../src/modules/planning/horairesLignes.js';

const MARQUE = `essai-e3s-${Date.now().toString(36)}`;
const L = sqlTexte;
const A = `${MARQUE}-a`;
const B = `${MARQUE}-b`;
const comptes = [];
const clients = [];
const equipe = [];
let service;
let patron;
let patronB;
let cuisinier;
let JOUR;
let n = 0;
const nouvelId = () => `${MARQUE}-h-${(n += 1)}`;
const jour = (debut, i) => {
  const d = new Date(`${debut}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + i);
  return d.toISOString().slice(0, 10);
};
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const codeDe = (e) => (e ? `${e.code || ''} ${e.details || ''}`.trim() : 'aucune');

async function compteEssai(libelle, role, maisons) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  const uid = data.user.id;
  comptes.push(uid);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(uid)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${maisons.map(L).join(',')}]::text[], true);`);
  const client = clientAnonyme();
  clients.push(client);
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
  return { id: uid, client };
}

function personne(maisons, libelle) {
  const id = randomUUID();
  equipe.push(id);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(id)}, ${L(`${MARQUE}-${libelle}-${id.slice(0, 8)}@essai.test`)}, 'Essai', ${L(libelle)}, 'cuisinier', array[${maisons.map(L).join(',')}]::text[], true);`);
  return id;
}

function poser(maison, user, date, debut, fin, extra = '') {
  const id = nouvelId();
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, poste) values (${L(id)}, ${L(maison)}, ${L(user)}, ${L(date)}, ${L(debut)}, ${L(fin)}, 'cuisinier');${extra ? `\n${extra.replace(/:id/g, L(id))}` : ''}`);
  return id;
}
const ligne = (id) => {
  const r = psql(`select row_to_json(s) from public.shifts s where id = ${L(id)};`);
  return r ? horaireDepuisLigne(JSON.parse(r)) : null;
};
const existe = (id) => psql(`select count(*) from public.shifts where id = ${L(id)};`) === '1';

// Le pont de l'écran réduit au nouveau chemin (legacySupabase.js).
const pont = (client) => ({
  async planningSupprimer({ etablissementId, horaires }) {
    const { data, error } = await client.rpc('planning_supprimer', { p_etablissement_id: etablissementId, p_horaires: horaires });
    if (error) throw error;
    return data;
  },
});
async function supprimer(acteur, maison, horaires) {
  try {
    return { res: await supprimerHoraires(pont(acteur.client), { etablissementId: maison, horaires }), err: null };
  } catch (err) {
    return { res: null, err };
  }
}

const commeCompte = (acteur, sql) => `set local role authenticated;
select set_config('request.jwt.claims', ${L(JSON.stringify({ sub: acteur.id, role: 'authenticated' }))}, true);
${sql}`;
async function enFond(etiquette, sql, secondes = 3) {
  const nom = `${MARQUE}-${etiquette}`.slice(0, 60);
  const fin = psqlEnFond(`set application_name = ${L(nom)};
begin;
${sql}
select pg_sleep(${secondes});
commit;`);
  const t0 = Date.now();
  while (psql(`select count(*) from pg_stat_activity where application_name = ${L(nom)} and wait_event = 'PgSleep';`) !== '1') {
    if (Date.now() - t0 > 20000) throw new Error(`session de fond ${etiquette} absente`);
    await pause(100);
  }
  return { fin };
}

before(async () => {
  service = clientService();
  JOUR = psql(`select ((now() at time zone 'Europe/Zurich')::date + 10)::text;`);
  psql(`insert into public.etablissements (id, nom) values (${L(A)}, 'Maison A'), (${L(B)}, 'Maison B');`);
  patron = await compteEssai('patron', 'patron', [A]);
  patronB = await compteEssai('patron-b', 'patron', [B]);
  cuisinier = await compteEssai('cuisinier', 'cuisinier', [A]);
});

after(async () => {
  for (const client of clients) {
    await client.removeAllChannels?.();
    client.realtime?.disconnect?.();
  }
  const personnes = [...equipe, ...comptes].map(L).join(',') || `''`;
  psql(`delete from public.planning_operations where etablissement_id in (${L(A)}, ${L(B)});
delete from public.shifts where etablissement_id in (${L(A)}, ${L(B)});
delete from public.profiles where id in (${personnes});
delete from public.etablissements where id in (${L(A)}, ${L(B)});`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
});

test('fonction : SECURITY DEFINER, search_path vide, exécutable par authenticated seulement', () => {
  const r = psql(`select prosecdef, array_to_string(proconfig, ','), array_to_string(proacl, ' ') from pg_proc where oid = 'public.planning_supprimer(text,jsonb)'::regprocedure;`);
  const [definer, config, acl] = r.split('|');
  assert.equal(definer, 't');
  assert.equal(config, 'search_path=""');
  assert.deepEqual(acl.split(' ').map((x) => x.split('=')[0]).sort(), ['authenticated', 'postgres']);
});

test('patron de la maison : une seule écriture pour toute la sélection, versions lues par l\'écran ; un horaire pointé se supprime comme avec la policy', async () => {
  const p = personne([A], 'sel');
  const h1 = poser(A, p, JOUR, '09:00', '14:00');
  const h2 = poser(A, p, jour(JOUR, 1), '09:00', '14:00');
  const h3 = poser(A, p, jour(JOUR, 2), '09:00', '14:00', `update public.shifts set pointage_debut = '09:02' where id = :id;`);
  const r = await supprimer(patron, A, [ligne(h1), ligne(h2), ligne(h3)]);
  assert.equal(r.err, null, codeDe(r.err));
  assert.deepEqual(r.res, { supprimes: [h1, h2, h3].sort(), ignores: 0 });
  assert.equal([h1, h2, h3].some(existe), false);
});

test('autre maison : traité comme un horaire absent, ni effacé ni distingué, même réponse et aucun refus', async () => {
  const pa = personne([A], 'a');
  const pb = personne([B], 'b');
  const chezA = poser(A, pa, JOUR, '10:00', '12:00');
  const chezB = poser(B, pb, JOUR, '10:00', '12:00');
  const avecAutreMaison = await supprimer(patron, A, [ligne(chezA), ligne(chezB)]);
  assert.equal(avecAutreMaison.err, null, codeDe(avecAutreMaison.err));
  assert.deepEqual(avecAutreMaison.res, { supprimes: [chezA], ignores: 1 });
  assert.equal(existe(chezB), true, 'l\'horaire de la maison B est intact');

  const chezA2 = poser(A, pa, jour(JOUR, 1), '10:00', '12:00');
  const avecAbsent = await supprimer(patron, A, [ligne(chezA2), { id: `${MARQUE}-inexistant`, majLe: ligne(chezB).majLe }]);
  assert.deepEqual(avecAbsent.res, { supprimes: [chezA2], ignores: 1 }, 'même réponse qu\'un horaire qui n\'existe pas');

  // L'id de B envoyé seul, avec une version fausse : aucun refus « modifié »
  // qui dirait qu'il existe.
  const seul = await supprimer(patron, A, [{ id: chezB, majLe: '2000-01-01T00:00:00+00:00' }]);
  assert.equal(seul.err, null, codeDe(seul.err));
  assert.deepEqual(seul.res, { supprimes: [], ignores: 1 });
  assert.equal(existe(chezB), true);
  // Envoyé à la maison B par un patron de A : refus de droit, rien ne bouge.
  const ailleurs = await supprimer(patron, B, [ligne(chezB)]);
  assert.equal(ailleurs.err?.details, 'PLANNING_NON_AUTORISE', codeDe(ailleurs.err));
  assert.equal(existe(chezB), true);
});

test('version : un horaire changé depuis sa lecture refuse toute la demande (40001), rien n\'est effacé', async () => {
  const p = personne([A], 'version');
  const h1 = poser(A, p, JOUR, '07:00', '09:00');
  const h2 = poser(A, p, jour(JOUR, 1), '07:00', '09:00');
  const vu = [ligne(h1), ligne(h2)];
  await pause(20);
  psql(`update public.shifts set note = 'changée' where id = ${L(h2)};`);
  const r = await supprimer(patron, A, vu);
  assert.equal(r.err?.code, '40001', codeDe(r.err));
  assert.equal(r.err?.details, 'PLANNING_APERCU_PERIME');
  assert.equal(r.err?.hint, 'modifie');
  assert.equal(existe(h1) && existe(h2), true, 'tout ou rien');
  // Sans version (ancien appel), la suppression passe.
  const sansVersion = await supprimer(patron, A, [{ id: h1 }, { id: h2 }]);
  assert.equal(sansVersion.err, null, codeDe(sansVersion.err));
  assert.equal(existe(h1) || existe(h2), false);
});

test('droits : rôle sans droit Modifier, compte désactivé, sans session, clé de service ; rien n\'est effacé', async () => {
  const p = personne([A], 'droits');
  const h = poser(A, p, JOUR, '15:00', '18:00');
  const r1 = await supprimer(cuisinier, A, [ligne(h)]);
  assert.equal(r1.err?.code, '42501', codeDe(r1.err));
  assert.equal(r1.err?.details, 'PLANNING_NON_AUTORISE');

  const anonyme = clientAnonyme();
  clients.push(anonyme);
  const r2 = await supprimer({ client: anonyme }, A, [ligne(h)]);
  assert.ok(r2.err, 'sans session : refus');
  assert.match(String(r2.err.code), /^(42501|PGRST202)$/, codeDe(r2.err));

  const { error: e3 } = await service.rpc('planning_supprimer', { p_etablissement_id: A, p_horaires: [{ id: h }] });
  assert.ok(e3, 'clé de service : refus (aucune personne à qui rattacher la suppression)');

  const desactive = await compteEssai('desactive', 'patron', [A]);
  psql(`update public.profiles set actif = false where id = ${L(desactive.id)};`);
  const r4 = await supprimer(desactive, A, [ligne(h)]);
  assert.equal(r4.err?.code, '42501', codeDe(r4.err));
  assert.equal(existe(h), true);

  const r5 = await supprimer(patronB, A, [ligne(h)]);
  assert.equal(r5.err?.details, 'PLANNING_NON_AUTORISE', codeDe(r5.err));
  assert.equal(existe(h), true);
});

test('paramètres : doublon, forme et taille refusés avant toute lecture ; rejeu sans effet', async () => {
  const p = personne([A], 'param');
  const h = poser(A, p, JOUR, '19:00', '23:00');
  const appel = (horaires) => patron.client.rpc('planning_supprimer', { p_etablissement_id: A, p_horaires: horaires });
  const { error: e1 } = await appel([{ id: h }, { id: h }]);
  assert.equal(e1?.details, 'PLANNING_PARAMETRES_INVALIDES', codeDe(e1));
  const { error: e2 } = await appel({ id: h });
  assert.equal(e2?.details, 'PLANNING_PARAMETRES_INVALIDES', codeDe(e2));
  const { error: e3 } = await appel([{ id: h, maj: 'pas une date' }]);
  assert.equal(e3?.details, 'PLANNING_PARAMETRES_INVALIDES', codeDe(e3));
  const { error: e4 } = await appel(Array.from({ length: 4001 }, (_, i) => ({ id: `${MARQUE}-x-${i}` })));
  assert.equal(e4?.details, 'PLANNING_PROPOSITION_TROP_GRANDE', codeDe(e4));
  assert.equal(existe(h), true);

  const premier = await supprimer(patron, A, [ligne(h)]);
  assert.deepEqual(premier.res, { supprimes: [h], ignores: 0 });
  const rejeu = await supprimer(patron, A, [{ id: h }]);
  assert.equal(rejeu.err, null, codeDe(rejeu.err));
  assert.deepEqual(rejeu.res, { supprimes: [], ignores: 1 });
});

test('concurrence : la suppression attend planning_appliquer sur le même jour, puis passe ; un horaire modifié pendant l\'attente refuse après relecture sous verrou', async (t) => {
  const p = personne([A], 'conc');
  const q = personne([A], 'conc2');
  const h = poser(A, p, JOUR, '08:00', '12:00');
  const params = { userIds: [q], dates: [JOUR], segments: [{ debut: '18:00', fin: '22:00', pause: 0, typeShift: 'simple' }], poste: '', remplacer: false };
  const creer = [{ userId: q, date: JOUR, debut: '18:00', fin: '22:00', pause: 0, poste: null, typeShift: 'simple', source: null, note: null }];
  const fond = await enFond('appliquer', commeCompte(patron, `select public.planning_appliquer(${L(randomUUID())}::uuid, ${L(A)}, 'saisie', ${L(JSON.stringify(params))}::jsonb, ${L(JSON.stringify({ creer, supprimer: [] }))}::jsonb);`));
  const t0 = Date.now();
  const r = await supprimer(patron, A, [ligne(h)]);
  const attente = Date.now() - t0;
  await fond.fin;
  t.diagnostic(`attente derrière planning_appliquer : ${attente} ms`);
  assert.equal(r.err, null, codeDe(r.err));
  assert.ok(attente >= 2000, `la suppression a attendu le verrou du jour (${attente} ms)`);
  assert.equal(existe(h), false);
  assert.equal(psql(`select count(*) from public.shifts where etablissement_id = ${L(A)} and user_id = ${L(q)} and date = ${L(JOUR)};`), '1', 'la saisie groupée est passée');

  const h2 = poser(A, p, jour(JOUR, 3), '08:00', '12:00');
  const vu = ligne(h2);
  await pause(20);
  const fond2 = await enFond('modifier', `update public.shifts set note = 'pendant' where id = ${L(h2)};`);
  const t1 = Date.now();
  const r2 = await supprimer(patron, A, [vu]);
  const attente2 = Date.now() - t1;
  await fond2.fin;
  assert.equal(r2.err?.details, 'PLANNING_APERCU_PERIME', codeDe(r2.err));
  assert.ok(attente2 >= 2000, `relue après le verrou de ligne (${attente2} ms)`);
  assert.equal(existe(h2), true);
});
