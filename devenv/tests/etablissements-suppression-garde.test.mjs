// Migration 20261205_etablissements_suppression_fermee (lot
// P0-B-E3-B-CORRECTIF, étage P0, décision D-E3B-2 du Lead) : rejeu, retour
// arrière, reprise, et ses gardes.
//
// Gardes de forme : les policies de public.etablissements doivent être dans
// l'état d'avant (etabs_read et etabs_write de l'instantané) ou dans l'état
// d'après ; sinon refus nommé, rien n'est fait. Garde des droits : après le
// revoke, authenticated et anon ne doivent plus avoir DELETE, PUBLIC et rôles
// hérités compris ; sinon la transaction entière est annulée.
//
// Chaque essai se construit dans une transaction psql annulée à la fin : rien
// n'est jamais validé. L'état livré est relu après chaque essai. Phase schéma
// seulement (DDL sur un objet partagé), base locale seulement, aucune donnée.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { psql, testSchema } from './outils.mjs';

const fichier = (nom) => new URL(`../../supabase/migrations/${nom}`, import.meta.url);
const sansTransaction = (nom) => fs.readFileSync(fichier(nom), 'utf8').split(/\r?\n/)
  .filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');

const FERMETURE = sansTransaction('20261205_etablissements_suppression_fermee.sql');
const RETOUR = sansTransaction('20261205_etablissements_suppression_fermee.rollback.sql');

// Policies (nom, commande, rôles, expressions) et droits de la table.
const ETAT_EXPR = `(select coalesce(string_agg(policyname || '/' || cmd || '/' || array_to_string(roles, ',') || '/' || coalesce(qual, '-') || '/' || coalesce(with_check, '-'), ';' order by policyname), '')
    from pg_policies where schemaname = 'public' and tablename = 'etablissements')
  || '|' || has_table_privilege('authenticated', 'public.etablissements', 'DELETE')
  || '|' || coalesce((select array_to_string(relacl, ',') from pg_class where oid = 'public.etablissements'::regclass), '')
  || '|' || (select count(*) from pg_roles where rolname like 'essai\\_e3b\\_%')`;
const ETAT = `select ${ETAT_EXPR};`;
const DONNEES = `(select count(*) || ':' || md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from public.etablissements e)`;

const lignes = (sortie) => Object.fromEntries(sortie.split(/\r?\n/).map((l) => /^([a-z_0-9]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));

/** Joue la fermeture après une préparation, dans une transaction annulée. */
function essayer(preparation) {
  try {
    const sortie = psql(`begin;
${preparation}
${FERMETURE}
select 'etat=' || ${ETAT_EXPR};
rollback;`);
    return { refus: null, etat: lignes(sortie).etat };
  } catch (e) {
    return { refus: String(e.stderr || e.message), etat: null };
  }
}

let depart;

testSchema('état de départ : fermeture en place (base synchronisée) : etabs_insert, etabs_read, etabs_update, authenticated sans DELETE', () => {
  depart = psql(ETAT);
  const [policies, delete_] = depart.split('|');
  assert.equal(policies.split(';').map((p) => p.split('/').slice(0, 2).join('/')).join(','), 'etabs_insert/INSERT,etabs_read/SELECT,etabs_update/UPDATE');
  assert.equal(delete_, 'false');
});

testSchema('rejeu idempotent ; retour arrière qui rend etabs_write et DELETE à l\'identique de l\'instantané ; retour rejouable ; reprise identique à l\'état livré ; aucune donnée touchée', () => {
  const r = lignes(psql(`begin;
select 'donnees=' || ${DONNEES};
${FERMETURE}
select 'rejeu=' || ${ETAT_EXPR};
${RETOUR}
select 'retour=' || ${ETAT_EXPR};
${RETOUR}
select 'retour2=' || ${ETAT_EXPR};
${FERMETURE}
select 'reprise=' || ${ETAT_EXPR};
select 'donnees_fin=' || ${DONNEES};
rollback;`));
  assert.equal(r.rejeu, depart, 'rejeu : état livré inchangé');
  const [policies, delete_, acl] = r.retour.split('|');
  assert.equal(policies.split(';').map((p) => p.split('/').slice(0, 2).join('/')).join(','), 'etabs_read/SELECT,etabs_write/ALL', 'retour : etabs_write recréée');
  assert.match(policies, /etabs_write\/ALL\/authenticated\/\(current_user_role\(\) = 'consultant'::text\)\/\(current_user_role\(\) = 'consultant'::text\)/);
  assert.equal(delete_, 'true', 'retour : DELETE rendu');
  assert.match(acl, /authenticated=arwdDxtm\/postgres/, 'retour : droits de l\'instantané');
  assert.equal(r.retour2, r.retour, 'retour rejouable');
  assert.equal(r.reprise, depart, 'reprise identique à l\'état livré');
  assert.equal(r.donnees_fin, r.donnees, 'aucune donnée touchée');
  assert.equal(psql(ETAT), depart, 'état livré relu après l\'essai');
});

testSchema('garde de forme : une policy de plus sur etablissements (ici une policy DELETE) : refus nommé, rien n\'est fait', () => {
  const { refus } = essayer(`create policy essai_e3b_suppression on public.etablissements for delete to authenticated using (true);`);
  assert.match(refus, /ETABLISSEMENTS_FERMETURE_FORME/, `refus nommé attendu : ${refus}`);
  assert.match(refus, /aucun état connu/);
  assert.equal(psql(ETAT), depart);
});

testSchema('garde de forme : etabs_write qui n\'est pas celle de l\'instantané (déjà bornée aux maisons) : refus nommé', () => {
  const { refus } = essayer(`${RETOUR}
drop policy etabs_write on public.etablissements;
create policy etabs_write on public.etablissements for all to authenticated
  using (current_user_role() = 'consultant' and user_can_access_etab(id))
  with check (current_user_role() = 'consultant' and user_can_access_etab(id));`);
  assert.match(refus, /ETABLISSEMENTS_FERMETURE_FORME/, `refus nommé attendu : ${refus}`);
  assert.equal(psql(ETAT), depart);
});

testSchema('garde de forme : etabs_read changée : refus nommé (la lecture ne change pas dans ce lot)', () => {
  const { refus } = essayer(`drop policy etabs_read on public.etablissements;
create policy etabs_read on public.etablissements for select to authenticated using (user_can_access_etab(id));`);
  assert.match(refus, /ETABLISSEMENTS_FERMETURE_FORME : etabs_read/, `refus nommé attendu : ${refus}`);
  assert.equal(psql(ETAT), depart);
});

testSchema('garde des droits : DELETE accordé à PUBLIC : transaction annulée, refus nommé', () => {
  const { refus } = essayer(`${RETOUR}
grant delete on table public.etablissements to public;`);
  assert.match(refus, /ETABLISSEMENTS_FERMETURE_DROITS/, `refus nommé attendu : ${refus}`);
  assert.equal(psql(ETAT), depart);
});

testSchema('garde des droits : DELETE par un rôle hérité par authenticated : transaction annulée, refus nommé', () => {
  const { refus } = essayer(`${RETOUR}
create role essai_e3b_heritage nologin;
grant delete on table public.etablissements to essai_e3b_heritage;
grant essai_e3b_heritage to authenticated;`);
  assert.match(refus, /ETABLISSEMENTS_FERMETURE_DROITS/, `refus nommé attendu : ${refus}`);
  assert.equal(psql(ETAT), depart, 'aucun rôle d\'essai restant');
});

testSchema('garde des droits : DELETE gardé par anon : transaction annulée, refus nommé', () => {
  const { refus } = essayer(`${RETOUR}
grant delete on table public.etablissements to anon;`);
  assert.match(refus, /ETABLISSEMENTS_FERMETURE_DROITS/, `refus nommé attendu : ${refus}`);
  assert.equal(psql(ETAT), depart);
});

testSchema('depuis l\'état d\'avant (instantané) : la fermeture s\'applique et donne exactement l\'état livré', () => {
  const { refus, etat } = essayer(RETOUR);
  assert.equal(refus, null, refus);
  assert.equal(etat, depart);
  assert.equal(psql(ETAT), depart);
});
