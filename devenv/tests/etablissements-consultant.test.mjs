// Autorisations des établissements pour un consultant (ticket P0-B-E3-B,
// revue de P0-B-E3, partie 3, section D). Reproduit au lot P0-B-24-PRE ;
// étage P0 corrigé au lot P0-B-E3-B-CORRECTIF par
// 20261205_etablissements_suppression_fermee (suppression fermée à
// authenticated, décision D-E3B-2 du Lead).
//
// Deux maisons synthétiques, Un et Deux, et un consultant d'essai rattaché à
// Un seulement, connecté par le vrai serveur d'authentification local : chaque
// geste passe par l'API REST, comme l'écran Paramètres. Deux porte une
// personne et un horaire, pour mesurer la cascade d'une suppression.
//
// Deux sortes de tests, comme p0b1.test.mjs :
// - « P0-B : ... » marqués todo : l'état attendu par le ticket et pas encore
//   livré. La borne de la modification et le rattachement à soi-même partent
//   ensemble avec l'étage P1 (D-E3B-4, P0-B-17) ;
// - les autres passent : comportements légitimes, correctif de l'étage P0
//   (aucune suppression, enregistrement de Paramètres intact) et constats dont
//   la décision reste à prendre en B3 (lecture et création par un consultant).
//
// Base locale seulement. Maisons, personne, horaire et compte d'essai sont
// retirés à la fin ; une maison effacée par un essai n'est pas recréée.
import { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { clientAnonyme, connecter, psql, sqlTexte, testComportement as test } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';

const UN = 'essai-e3b-un';
const DEUX = 'essai-e3b-deux';
const TROIS = 'essai-e3b-trois';
const CONSULTANT = { id: '00000000-0000-4000-8000-0000000e3b01', email: 'consultant.e3b@essai.test' };
const MEMBRE_DEUX = { id: '00000000-0000-4000-8000-0000000e3b02', email: 'membre.deux.e3b@essai.test' };
const HORAIRE = 'essai-e3b-horaire-1';
const MAISONS = [UN, DEUX, TROIS].map(sqlTexte).join(', ');
const COMPTES = [CONSULTANT.id, MEMBRE_DEUX.id].map(sqlTexte).join(', ');
const c = {};

/** Fiche, horaires, groupes du planning et journal de Deux. */
const etatDeux = () => psql(`select (select count(*) from public.etablissements where id = '${DEUX}')
  || ',' || coalesce((select nom from public.etablissements where id = '${DEUX}'), '')
  || ',' || (select count(*) from public.shifts where etablissement_id = '${DEUX}')
  || ',' || (select count(*) from public.planning_groupes where etablissement_id = '${DEUX}');`);

function retirer() {
  psql(`delete from public.etablissements where id in (${MAISONS});
delete from public.profiles where id in (${COMPTES});
delete from auth.identities where user_id::text in (${COMPTES});
delete from auth.users where id::text in (${COMPTES});`);
}

before(async () => {
  retirer();
  psql(`begin;
insert into public.etablissements (id, nom) values ('${UN}', 'Maison Un (essai local)'), ('${DEUX}', 'Maison Deux (essai local)');
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', ${sqlTexte(CONSULTANT.id)}, 'authenticated', 'authenticated', ${sqlTexte(CONSULTANT.email)},
          extensions.crypt(${sqlTexte(MOT_DE_PASSE_LOCAL)}, extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '');
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (${sqlTexte(CONSULTANT.id)}, ${sqlTexte(CONSULTANT.id)}, jsonb_build_object('sub', ${sqlTexte(CONSULTANT.id)}, 'email', ${sqlTexte(CONSULTANT.email)}, 'email_verified', true), 'email', now(), now(), now());
insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif) values
  (${sqlTexte(CONSULTANT.id)}, ${sqlTexte(CONSULTANT.email)}, 'Essai', 'Consultant Un', 'consultant', array['${UN}'], true),
  (${sqlTexte(MEMBRE_DEUX.id)}, ${sqlTexte(MEMBRE_DEUX.email)}, 'Essai', 'Membre Deux', 'cuisinier', array['${DEUX}'], true);
insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, type_shift, statut)
  values ('${HORAIRE}', '${DEUX}', ${sqlTexte(MEMBRE_DEUX.id)}, '2027-06-07', '09:00', '14:00', 0, 'simple', 'confirmé');
commit;`);
  const client = clientAnonyme();
  const { error } = await client.auth.signInWithPassword({ email: CONSULTANT.email, password: MOT_DE_PASSE_LOCAL });
  if (error) throw new Error(`connexion du consultant d'essai refusée : ${error.message}`);
  c.consultantUn = client;
  c.patron_alpha = await connecter('patron_alpha');
  c.anonyme = clientAnonyme();
});

after(() => {
  retirer();
  assert.equal(psql(`select (select count(*) from public.etablissements where id in (${MAISONS}))
    + (select count(*) from public.profiles where id in (${COMPTES}))
    + (select count(*) from auth.users where id::text in (${COMPTES}))
    + (select count(*) from public.shifts where id = '${HORAIRE}');`), '0', 'maisons, personnes, compte et horaire d\'essai retirés');
});

test('état de départ : Deux porte une personne, un horaire et ses groupes du planning ; le consultant d\'essai n\'est rattaché qu\'à Un', () => {
  const [maison, , horaires, groupes] = etatDeux().split(',');
  assert.equal(maison, '1');
  assert.equal(horaires, '1');
  assert.ok(Number(groupes) > 0, 'groupes du planning posés par le déclencheur de la maison');
  assert.equal(psql(`select array_to_string(etablissement_ids, ',') from public.profiles where id = ${sqlTexte(CONSULTANT.id)};`), UN);
});

test('légitime : le consultant modifie la fiche de sa maison (Un)', async () => {
  const { data, error } = await c.consultantUn.from('etablissements').update({ notes: 'note d\'essai' }).eq('id', UN).select('id');
  assert.equal(error, null);
  assert.equal(data.length, 1);
});

test('légitime : le consultant ne lit pas les horaires d\'une maison qui ne lui est pas rattachée (Deux)', async () => {
  const { data, error } = await c.consultantUn.from('shifts').select('id').eq('etablissement_id', DEUX);
  assert.equal(error, null);
  assert.equal(data.length, 0);
});

test('légitime : un patron ne modifie ni ne supprime une maison, même la sienne ; anon ne lit aucune maison', async () => {
  // Maisons du semis seulement : les autres fichiers posent et retirent leurs
  // maisons en parallèle.
  const avant = psql('select md5(string_agg(id || nom || coalesce(notes, \'\'), \',\' order by id)) from public.etablissements where id in (\'etab-alpha\', \'etab-beta\');');
  for (const id of ['etab-alpha', 'etab-beta']) {
    const maj = await c.patron_alpha.from('etablissements').update({ notes: 'modifié par un patron' }).eq('id', id).select('id');
    assert.equal(maj.data?.length ?? 0, 0, `${id} modifiée par patron_alpha`);
    const sup = await c.patron_alpha.from('etablissements').delete().eq('id', id).select('id');
    assert.equal(sup.data?.length ?? 0, 0, `${id} supprimée par patron_alpha`);
  }
  const lu = await c.anonyme.from('etablissements').select('id');
  assert.equal(lu.data?.length ?? 0, 0, 'anon lit des maisons');
  assert.equal(psql('select md5(string_agg(id || nom || coalesce(notes, \'\'), \',\' order by id)) from public.etablissements where id in (\'etab-alpha\', \'etab-beta\');'), avant);
});

test('constat : aucune fonction du schéma public n\'écrit dans etablissements (le seul chemin est l\'API REST, sous la RLS)', () => {
  const fonctions = psql(`select coalesce(string_agg(p.oid::regprocedure::text, ', '), '') from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosrc ~* '(insert\\s+into|update|delete\\s+from)\\s+(public\\.)?etablissements\\M';`);
  assert.equal(fonctions, '');
});

// Décision attendue (consultant plateforme ou mandaté, B3) : la lecture de
// toutes les fiches (nom, adresse, téléphone, email, notes, modules) et la
// création d'une maison rattachée à personne sont permises aujourd'hui.
test('constat, décision attendue : le consultant lit la fiche complète d\'une maison qui ne lui est pas rattachée (passe-droit de etabs_read)', async () => {
  const { data, error } = await c.consultantUn.from('etablissements').select('id, nom, adresse, tel, email, notes, modules_actifs').in('id', [DEUX, 'etab-alpha', 'etab-beta']);
  assert.equal(error, null);
  assert.deepEqual(data.map((e) => e.id).sort(), [DEUX, 'etab-alpha', 'etab-beta'].sort());
});

test('constat, décision attendue : le consultant crée une maison rattachée à personne (création décidée à part dans le ticket)', async () => {
  try {
    const { data, error } = await c.consultantUn.from('etablissements').insert({ id: TROIS, nom: 'Maison Trois (essai local)' }).select('id');
    assert.equal(error, null);
    assert.equal(data.length, 1);
    assert.equal(psql(`select count(*) from public.profiles where '${TROIS}' = any(etablissement_ids);`), '0', 'rattachée à personne');
  } finally {
    psql(`delete from public.etablissements where id = '${TROIS}';`);
  }
});

test('P0-B : un consultant ne devrait pas pouvoir modifier une maison qui ne lui est pas rattachée', { todo: 'P0-B-E3-B, étage P1 avec P0-B-17 (D-E3B-4) : etabs_update garde la condition du rôle seul, la fiche de Deux est modifiée par un consultant de Un ; la borne user_can_access_etab(id) serait contournée par le rattachement à soi-même (todo suivant)' }, async () => {
  const avant = etatDeux();
  try {
    const { data } = await c.consultantUn.from('etablissements').update({ nom: 'Maison Deux renommée hors périmètre' }).eq('id', DEUX).select('id');
    assert.equal(data?.length ?? 0, 0, `Deux modifiée par l'API (${data?.length} ligne) ; état ${avant} puis ${etatDeux()}`);
  } finally {
    psql(`update public.etablissements set nom = 'Maison Deux (essai local)' where id = '${DEUX}';`);
  }
});

// Un correctif de etabs_write borné à user_can_access_etab serait contourné
// tant que le consultant peut étendre ses propres maisons : le verrou des
// champs sensibles laisse tout passer à un consultant (profiles_consultant_all).
test('P0-B : un consultant ne devrait pas pouvoir se rattacher lui-même à une maison (contournement d\'une écriture bornée à ses maisons)', { todo: 'P0-B-E3-B avec P0-B-17, étage P1 (D-E3B-4) : profiles_consultant_all et profiles_verrou_champs_sensibles laissent un consultant ajouter Deux à ses propres établissements' }, async () => {
  try {
    const { data } = await c.consultantUn.from('profiles').update({ etablissement_ids: [UN, DEUX] }).eq('id', CONSULTANT.id).select('etablissement_ids');
    const enBase = psql(`select array_to_string(etablissement_ids, ',') from public.profiles where id = ${sqlTexte(CONSULTANT.id)};`);
    assert.equal(enBase, UN, `rattachement étendu par le consultant lui-même (${data?.length} ligne, maisons : ${enBase})`);
  } finally {
    psql(`update public.profiles set etablissement_ids = array['${UN}'] where id = ${sqlTexte(CONSULTANT.id)};`);
  }
});

// Étage P0 (20261205_etablissements_suppression_fermee). Si la fermeture
// manquait, la suppression partirait vraiment (base locale, maison
// synthétique) et la cascade serait mesurée par l'état de Deux.
test('correctif P0 : un consultant ne supprime pas une maison qui ne lui est pas rattachée (Deux) : refus 42501, fiche, horaire et groupes du planning intacts', async () => {
  const avant = etatDeux();
  const { data, error } = await c.consultantUn.from('etablissements').delete().eq('id', DEUX).select('id');
  const apres = etatDeux();
  assert.equal(error?.code, '42501', `refus attendu, reçu ${JSON.stringify(error)} (${data?.length ?? 0} ligne) ; fiche, nom, horaires, groupes : ${avant} puis ${apres}`);
  assert.equal(apres, avant, 'rien n\'est effacé');
});

test('correctif P0 : un consultant ne supprime pas non plus sa propre maison (Un) : refus 42501, la fiche reste', async () => {
  const { data, error } = await c.consultantUn.from('etablissements').delete().eq('id', UN).select('id');
  assert.equal(error?.code, '42501', `refus attendu, reçu ${JSON.stringify(error)} (${data?.length ?? 0} ligne)`);
  assert.equal(psql(`select count(*) from public.etablissements where id = '${UN}';`), '1');
});

test('correctif P0 : l\'enregistrement de Paramètres passe toujours, upsert comme l\'écran (INSERT ON CONFLICT UPDATE) sur une maison existante (Un), la ligne enregistrée est rendue', async () => {
  const ligne = psql(`select row_to_json(e)::text from (select id, nom, type, adresse, tel, email, couleur, actif, notes from public.etablissements where id = '${UN}') e;`);
  const fiche = { ...JSON.parse(ligne), notes: 'enregistrée par upsert' };
  try {
    const { data, error } = await c.consultantUn.from('etablissements').upsert(fiche).select().single();
    assert.equal(error, null);
    assert.equal(data?.id, UN);
    assert.equal(psql(`select notes from public.etablissements where id = '${UN}';`), 'enregistrée par upsert');
  } finally {
    psql(`update public.etablissements set notes = null where id = '${UN}';`);
  }
});

test('correctif P0 : droits effectifs, authenticated et anon sans DELETE sur etablissements (PUBLIC et héritages compris) ; authenticated garde SELECT, INSERT et UPDATE ; aucune policy DELETE ni ALL', () => {
  const droit = (role, p) => psql(`select has_table_privilege('${role}', 'public.etablissements', '${p}');`);
  assert.equal(droit('authenticated', 'DELETE'), 'f');
  assert.equal(droit('anon', 'DELETE'), 'f');
  for (const p of ['SELECT', 'INSERT', 'UPDATE']) assert.equal(droit('authenticated', p), 't', p);
  assert.equal(psql(`select count(*) from aclexplode((select relacl from pg_class where oid = 'public.etablissements'::regclass)) a where a.grantee = 0 and a.privilege_type = 'DELETE';`), '0', 'DELETE accordé à PUBLIC');
  assert.equal(psql(`select coalesce(string_agg(policyname || ':' || cmd, ',' order by policyname), '') from pg_policies where schemaname = 'public' and tablename = 'etablissements';`), 'etabs_insert:INSERT,etabs_read:SELECT,etabs_update:UPDATE');
});
