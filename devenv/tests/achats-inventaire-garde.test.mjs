// Migrations du lot P0-B-24-CORRECTIF (étapes 1 à 3, décisions D-24-1 à D-24-7
// du Lead) : rejeu, retour arrière, reprise, gardes de forme et de droits,
// ordre des retours arrière.
//   20261205b_achats_documents_droits (étape 1)
//   20261205c_achats_pieces_confidentialite (étape 2)
//   20261205d_inventaire_droits_gestes (étape 3)
// et, posé par-dessus l'étape 2, le correctif de P0-B-23 (QALC-1 à QALC-4) :
//   20261205e_documents_fichiers_correctif
// Il change les deux fonctions de l'étape 2 : chaque essai de l'étape 2 commence
// par son retour arrière (RX) et le compare à l'état de l'étape 2 seule.
//
// Chaque essai se construit dans une transaction psql annulée à la fin : rien
// n'est jamais validé. L'état livré est relu après chaque essai. Phase schéma
// seulement (DDL sur des objets partagés), base locale seulement, aucune donnée.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { psql, testSchema } from './outils.mjs';

const fichier = (nom) => new URL(`../../supabase/migrations/${nom}`, import.meta.url);
// Les migrations du lot posent un search_path local ; l'essai le rend après
// chacune, pour que les relevés se lisent toujours sous le même.
const sql = (nom) => `${fs.readFileSync(fichier(nom), 'utf8').split(/\r?\n/)
  .filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n')}
set local search_path to default;`;

const E1 = sql('20261205b_achats_documents_droits.sql');
const R1 = sql('20261205b_achats_documents_droits.rollback.sql');
const E2 = sql('20261205c_achats_pieces_confidentialite.sql');
const R2 = sql('20261205c_achats_pieces_confidentialite.rollback.sql');
const EX = sql('20261205e_documents_fichiers_correctif.sql');
const RX = sql('20261205e_documents_fichiers_correctif.rollback.sql');
const E3 = sql('20261205d_inventaire_droits_gestes.sql');
const R3 = sql('20261205d_inventaire_droits_gestes.rollback.sql');
const R23 = sql('20261204_documents_fichiers_orphelins.rollback.sql');
const M23 = sql('20261204_documents_fichiers_orphelins.sql');
const R11 = sql('20261203_documents_ecriture_droits.rollback.sql');
const M20 = sql('20261203_comptes_desactives.sql');
const R20 = sql('20261203_comptes_desactives.rollback.sql');
// Définition de document_fichier_lisible de P0-B-23, prise dans son fichier :
// sert à poser des états hybrides (lecture de P0-B-23, écriture de l'étape 2)
// ou une forme inconnue (même définition, corps retouché).
const DEF_LECTURE_23 = (() => {
  const texte = fs.readFileSync(fichier('20261204_documents_fichiers_orphelins.sql'), 'utf8');
  const debut = texte.indexOf('create or replace function public.document_fichier_lisible');
  const fin = texte.indexOf('\n$$;', debut);
  return texte.slice(debut, fin + 4);
})();
const DEF_LECTURE_INCONNUE = DEF_LECTURE_23.replace(/\r?\nbegin\r?\n/, '\nbegin\n  -- variante inconnue\n');

const POLICIES = (table) => `(select coalesce(string_agg(policyname || '/' || cmd || '/' || array_to_string(roles, ',') || '/' || coalesce(qual, '-') || '/' || coalesce(with_check, '-'), ';' order by policyname), '')
    from pg_policies where schemaname = 'public' and tablename = '${table}')`;
const FONCTIONS = (noms) => `(select coalesce(string_agg(p.proname || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef || ':' || coalesce(array_to_string(p.proconfig, ','), '-') || ':' || coalesce(array_to_string(p.proacl, ','), '-'), ' ' order by p.proname), '')
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (${noms.map((x) => `'${x}'`).join(', ')}))`;
const DECLENCHEURS = (table) => `(select coalesce(string_agg(t.tgname || ':' || t.tgenabled::text, ',' order by t.tgname), '') from pg_trigger t where t.tgrelid = 'public.${table}'::regclass and not t.tgisinternal)`;
const ACL = (table) => `coalesce((select array_to_string(relacl, ',') from pg_class where oid = 'public.${table}'::regclass), '')`;

const ETAT1 = `${POLICIES('achats_documents')} || '|' || ${DECLENCHEURS('achats_documents')} || '|' || ${FONCTIONS(['achats_documents_garde_colonnes'])} || '|' || ${ACL('achats_documents')}`;
const ETAT2 = `${FONCTIONS(['documents_stockage_ecriture', 'document_fichier_lisible'])}`;
const ETAT3 = `${POLICIES('inventaires')} || '|' || ${POLICIES('inventaire_saisies_offline')} || '|' || ${POLICIES('inventaire_modifs_offline')}
  || '|' || ${FONCTIONS(['inventaire_saisir_stock', 'inventaire_saisir_stock_zone', 'inventaire_modifier_ligne', 'inventaires_garde'])}
  || '|' || ${DECLENCHEURS('inventaires')} || '|' || ${ACL('inventaires')}
  || '|' || (select count(*) from information_schema.columns where table_schema = 'public' and column_name = 'raison' and table_name in ('inventaire_saisies_offline', 'inventaire_modifs_offline'))`;
const ROLES = `(select count(*) from pg_roles where rolname like 'essai\\_p0b24\\_%')`;
const ETAT = `select ${ETAT1} || '#' || ${ETAT2} || '#' || ${ETAT3} || '#' || ${ROLES};`;
const DONNEES = `(select md5(coalesce((select string_agg(to_jsonb(d)::text, ',' order by d.id) from public.achats_documents d), '')
  || coalesce((select string_agg(to_jsonb(i)::text, ',' order by i.id) from public.inventaires i), '')
  || coalesce((select string_agg(to_jsonb(s)::text, ',' order by s.client_uuid) from public.inventaire_saisies_offline s), '')
  || coalesce((select string_agg(to_jsonb(m)::text, ',' order by m.client_uuid) from public.inventaire_modifs_offline m), '')))`;

// Empreintes des corps de fonction (sans retour chariot) : instantané et P0-B-23.
const RPC_AVANT = {
  inventaire_modifier_ligne: '99507e992efb6a8d7e660263ffd19a66',
  inventaire_saisir_stock: '9573a63565bd6153fb418bc91651b4b6',
  inventaire_saisir_stock_zone: '88ffa0c9074abe154fea4a5ab40cd5c0',
};
const STOCKAGE_P0B23 = { document_fichier_lisible: '2b29d5f02603ccbece5498521a49af15', documents_stockage_ecriture: '87b13eb06c6d1dcb73994923831a211f' };

const lignes = (sortie) => Object.fromEntries(sortie.split(/\r?\n/).map((l) => /^([a-z_0-9]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
const empreinte = (etat, nomFonction) => new RegExp(`${nomFonction}:([0-9a-f]{32}):`).exec(etat)?.[1];

/** Joue une préparation puis une migration, dans une transaction annulée. */
function essayer(preparation, migration) {
  try {
    psql(`begin;
${preparation}
${migration}
rollback;`);
    return null;
  } catch (e) {
    return String(e.stderr || e.message);
  }
}

let depart;

testSchema('état de départ (base synchronisée) : les trois étapes en place', () => {
  depart = psql(ETAT);
  const [e1, e2, e3] = depart.split('#');
  assert.match(e1, /^achats_doc_del\/DELETE\/authenticated\/.*user_peut_gerer\('inventaire'/);
  assert.match(e1, /achats_documents_garde_colonnes:O/);
  assert.match(e1, /trg_journal_activite:O/);
  assert.match(e1, /achats_documents_garde_colonnes:[0-9a-f]{32}:false:search_path="":postgres=X\/postgres\|/, 'fonction de garde : ni SECURITY DEFINER, ni droit d\'exécution accordé');
  assert.notEqual(empreinte(e2, 'document_fichier_lisible'), STOCKAGE_P0B23.document_fichier_lisible);
  assert.notEqual(empreinte(e2, 'documents_stockage_ecriture'), STOCKAGE_P0B23.documents_stockage_ecriture);
  for (const f of Object.keys(RPC_AVANT)) {
    assert.match(e3, new RegExp(`${f}:[0-9a-f]{32}:true:search_path="":postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres`), `${f} : SECURITY DEFINER, search_path vide, mêmes droits d'exécution`);
  }
  assert.match(e3, /inventaires_garde:O/);
  assert.match(e3, /\|2$/, 'colonne raison sur les deux journaux');
});

testSchema('étape 1 : rejeu idempotent ; retour arrière qui rend les quatre policies maison seule sans garde ni journal ; retour rejouable ; reprise identique ; aucune donnée touchée', () => {
  const r = lignes(psql(`begin;
select 'donnees=' || ${DONNEES};
${E1}
select 'rejeu=' || ${ETAT1};
${R1}
select 'retour=' || ${ETAT1};
${R1}
select 'retour2=' || ${ETAT1};
${E1}
select 'reprise=' || ${ETAT1};
select 'donnees_fin=' || ${DONNEES};
rollback;`));
  const e1 = depart.split('#')[0];
  assert.equal(r.rejeu, e1, 'rejeu : état livré inchangé');
  assert.equal(r.retour.split('|')[0], 'achats_doc_del/DELETE/public/user_can_access_etab(etablissement_id)/-;achats_doc_ins/INSERT/public/-/user_can_access_etab(etablissement_id);achats_doc_sel/SELECT/public/user_can_access_etab(etablissement_id)/-;achats_doc_upd/UPDATE/public/user_can_access_etab(etablissement_id)/user_can_access_etab(etablissement_id)', 'retour : policies de l\'instantané');
  assert.doesNotMatch(r.retour, /achats_documents_garde_colonnes|trg_journal_activite/, 'retour : garde et journal retirés');
  assert.equal(r.retour2, r.retour, 'retour rejouable');
  assert.equal(r.reprise, e1, 'reprise identique à l\'état livré');
  assert.equal(r.donnees_fin, r.donnees, 'aucune donnée touchée');
  assert.equal(psql(ETAT), depart, 'état livré relu après l\'essai');
});

testSchema('étape 2 (sous le correctif retiré) : rejeu idempotent ; retour arrière qui rend les deux fonctions de P0-B-23 à l\'identique ; retour rejouable ; reprise identique ; le correctif se repose à l\'identique', () => {
  const r = lignes(psql(`begin;
${RX}
select 'etape2=' || ${ETAT2};
${E2}
select 'rejeu=' || ${ETAT2};
${R2}
select 'retour=' || ${ETAT2};
${R2}
select 'retour2=' || ${ETAT2};
${E2}
select 'reprise=' || ${ETAT2};
${EX}
select 'correctif=' || ${ETAT2};
rollback;`));
  const e2 = r.etape2;
  assert.notEqual(e2, depart.split('#')[1], 'le correctif change les deux fonctions de l\'étape 2');
  assert.equal(r.rejeu, e2);
  assert.equal(empreinte(r.retour, 'document_fichier_lisible'), STOCKAGE_P0B23.document_fichier_lisible, 'retour : document_fichier_lisible de P0-B-23');
  assert.equal(empreinte(r.retour, 'documents_stockage_ecriture'), STOCKAGE_P0B23.documents_stockage_ecriture, 'retour : documents_stockage_ecriture de P0-B-11');
  assert.equal(r.retour.replace(/[0-9a-f]{32}/g, 'x'), e2.replace(/[0-9a-f]{32}/g, 'x'), 'retour : mêmes attributs et mêmes droits d\'exécution');
  assert.equal(r.retour2, r.retour);
  assert.equal(r.reprise, e2);
  assert.equal(r.correctif, depart.split('#')[1], 'correctif reposé : état livré');
  assert.equal(psql(ETAT), depart);
});

testSchema('étape 3 : rejeu idempotent ; retour arrière qui rend les RPC de l\'instantané (SECURITY INVOKER), les policies d\'avant et retire le déclencheur, la colonne raison restant ; retour rejouable ; reprise identique ; aucune donnée touchée', () => {
  const r = lignes(psql(`begin;
select 'donnees=' || ${DONNEES};
${E3}
select 'rejeu=' || ${ETAT3};
${R3}
select 'retour=' || ${ETAT3};
${R3}
select 'retour2=' || ${ETAT3};
${E3}
select 'reprise=' || ${ETAT3};
select 'donnees_fin=' || ${DONNEES};
rollback;`));
  const e3 = depart.split('#')[2];
  assert.equal(r.rejeu, e3);
  for (const [f, md5] of Object.entries(RPC_AVANT)) {
    assert.match(r.retour, new RegExp(`${f}:${md5}:false:search_path=public, pg_temp:postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres`), `retour : ${f} de l'instantané`);
  }
  assert.match(r.retour, /^inventaires_delete\/DELETE\/authenticated\/user_can_access_etab\(etablissement_id\)\/-;inventaires_insert\/INSERT\/authenticated\/-\/user_can_access_etab\(etablissement_id\);/);
  assert.match(r.retour, /inventaire_saisies_offline_update_own\/UPDATE\/public/, 'retour : policy de modification du journal rendue');
  assert.doesNotMatch(r.retour, /inventaires_garde/, 'retour : déclencheur et fonction retirés');
  assert.match(r.retour, /\|2$/, 'retour : la colonne raison reste (additive)');
  assert.equal(r.retour2, r.retour);
  assert.equal(r.reprise, e3);
  assert.equal(r.donnees_fin, r.donnees);
  assert.equal(psql(ETAT), depart);
});

testSchema('depuis l\'état d\'avant les trois étapes et le correctif : 1, 2, 3 puis le correctif donnent exactement l\'état livré', () => {
  const r = lignes(psql(`begin;
${RX}
${R3}
${R2}
${R1}
${E1}
${E2}
${E3}
${EX}
select 'etat=' || ${ETAT1} || '#' || ${ETAT2} || '#' || ${ETAT3} || '#' || ${ROLES};
rollback;`));
  assert.equal(r.etat, depart);
});

testSchema('étape 1, gardes de forme : une policy de plus, un déclencheur de TVA éteint, user_peut_ouvrir absente : refus nommés, rien n\'est fait', () => {
  const cas = [
    ['create policy essai_p0b24 on public.achats_documents for delete to authenticated using (true);', /ACHATS_DROITS_FORME : les policies/],
    [`${R1}\nalter table public.achats_documents disable trigger achats_documents_garde_tva;`, /ACHATS_DROITS_FORME : les déclencheurs/],
    [`${R3}\n${R1}\ndrop function public.user_peut_ouvrir(text, text[]);`, /ACHATS_DROITS_FORME : une fonction/],
  ];
  for (const [preparation, attendu] of cas) {
    const refus = essayer(preparation, E1);
    assert.match(refus || '', attendu, `refus nommé attendu : ${refus}`);
  }
  assert.equal(psql(ETAT), depart);
});

testSchema('étape 1, gardes de droits : anon avec un droit sur la table, ou authenticated sans DELETE : transaction annulée', () => {
  for (const preparation of ['grant select on public.achats_documents to anon;', 'revoke delete on public.achats_documents from authenticated;']) {
    const refus = essayer(preparation, E1);
    assert.match(refus || '', /ACHATS_DROITS_EFFECTIFS/, `refus nommé attendu : ${refus}`);
  }
  assert.equal(psql(ETAT), depart);
});

testSchema('étape 2, gardes de forme et de droits : sans P0-B-23, ou policies du stockage changées : refus nommé ; exécution ouverte à anon par un rôle hérité : transaction annulée', () => {
  const sansP0b23 = essayer(`${RX}\n${R2}\n${R23}`, E2);
  assert.match(sansP0b23 || '', /ACHATS_PIECES_FORME/, `refus nommé attendu : ${sansP0b23}`);
  const stockage = essayer(`${RX}
drop policy documents_storage_select on storage.objects;
create policy documents_storage_select on storage.objects for select to authenticated using (bucket_id = 'documents');`, E2);
  assert.match(stockage || '', /ACHATS_PIECES_FORME : les policies documents_storage_\*/, `refus nommé attendu : ${stockage}`);
  const anon = essayer(`${RX}
create role essai_p0b24_heritage nologin;
grant execute on function public.document_fichier_lisible(text, text, timestamptz) to essai_p0b24_heritage;
grant essai_p0b24_heritage to anon;`, E2);
  assert.match(anon || '', /ACHATS_PIECES_DROITS/, `refus nommé attendu : ${anon}`);
  assert.equal(psql(ETAT), depart, 'aucun rôle d\'essai restant');
});

testSchema('étape 3, gardes de forme : RPC d\'une autre forme, policy de plus sur inventaires ou sur un journal, colonne raison d\'un autre type, user_peut_ouvrir absente : refus nommés, rien n\'est fait', () => {
  const cas = [
    [`${R3}\ncomment on function public.inventaire_saisir_stock(text, text, numeric, timestamptz, uuid) is 'essai';
create or replace function public.inventaire_saisir_stock(p_inventaire_id text, p_ligne_id text, p_stock_reel numeric, p_compte_le timestamptz, p_client_uuid uuid)
returns jsonb language sql as $f$ select '{}'::jsonb $f$;`, /INVENTAIRE_DROITS_FORME : les RPC/],
    ['create policy essai_p0b24 on public.inventaires for delete to authenticated using (true);', /INVENTAIRE_DROITS_FORME : les policies de public\.inventaires/],
    ['create policy essai_p0b24 on public.inventaire_modifs_offline for update using (true);', /INVENTAIRE_DROITS_FORME : les policies de public\.inventaire_modifs_offline/],
    [`${R3}\nalter table public.inventaire_saisies_offline alter column raison type integer using null;`, /INVENTAIRE_DROITS_FORME : une colonne raison/],
    [`${R3}\n${R1}\ndrop function public.user_peut_ouvrir(text, text[]);`, /INVENTAIRE_DROITS_FORME : une fonction de droits/],
  ];
  for (const [preparation, attendu] of cas) {
    const refus = essayer(preparation, E3);
    assert.match(refus || '', attendu, `refus nommé attendu : ${refus}`);
  }
  assert.equal(psql(ETAT), depart);
});

testSchema('étape 3, gardes de droits : RPC exécutable par anon (rôle hérité), anon avec un droit sur inventaires ou sur un journal, authenticated sans DELETE sur inventaires : transaction annulée', () => {
  const cas = [
    `create role essai_p0b24_heritage nologin;
grant execute on function public.inventaire_saisir_stock(text, text, numeric, timestamptz, uuid) to essai_p0b24_heritage;
grant essai_p0b24_heritage to anon;`,
    'grant select on public.inventaires to anon;',
    'grant insert on public.inventaire_saisies_offline to anon;',
    'revoke delete on public.inventaires from authenticated;',
  ];
  for (const preparation of cas) {
    const refus = essayer(preparation, E3);
    assert.match(refus || '', /INVENTAIRE_DROITS_EFFECTIFS/, `refus nommé attendu : ${refus}`);
  }
  assert.equal(psql(ETAT), depart, 'aucun rôle d\'essai restant');
});

testSchema('ordre des retours arrière : celui de P0-B-11 est refusé par la base tant que les étapes 1 et 3 lisent user_peut_ouvrir (dépendance), même P0-B-23 retirée ; rien ne change', () => {
  // Retours dans l'ordre sûr : correctif, étape 2 (sa garde d'ordre, QALE-2,
  // refuse de passer avant le correctif), P0-B-23, puis celui de P0-B-11.
  const refus = essayer(`${RX}\n${R2}\n${R23}`, R11);
  assert.match(refus || '', /cannot drop function user_peut_ouvrir\(text,text\[\]\) because other objects depend on it/);
  assert.match(refus || '', /policy achats_doc_ins on table achats_documents/);
  assert.match(refus || '', /policy inventaires_insert on table inventaires/);
  assert.equal(psql(ETAT), depart);
});

// Étape 3b (décisions D-24C-2 et D-24C-3 du Lead) : les deux migrations plus
// anciennes que les étapes 2 et 3 refusent leur propre rejeu par-dessus elles.
// Les deux constats (b) et (d) de la livraison sont devenus ces refus.
const REFUS_23 = /DETAIL:\s+DOCUMENTS_ORPHELINS_REJEU_REFUSE[\s\S]*HINT:\s+Procédure exceptionnelle : retirer l'étape 2 de P0-B-24 rouvre la lecture des pièces d'achat à toute la maison\./;
const REFUS_20 = /DETAIL:\s+COMPTES_DESACTIVES_REJEU_REFUSE[\s\S]*HINT:\s+Procédure exceptionnelle : retirer l'étape 3 de P0-B-24 rouvre l'écriture des journaux hors ligne\./;

testSchema('étape 3b, P0-B-23 : son rejeu sous l\'étape 2 est refusé par un refus nommé, les deux fonctions restent sous la forme de l\'étape 2 (ancien constat b)', () => {
  const refus = essayer('', M23);
  assert.match(refus || '', REFUS_23, 'rejeu sous l\'étape 2 : refus nommé avec la procédure');
  assert.match(refus || '', /forme plus récente que P0-B-23/);
  assert.equal(psql(ETAT), depart, 'rien n\'est fait : fonctions, policies et droits inchangés');
});

testSchema('étape 3b, P0-B-23 : chaque repère refuse seul (écriture de l\'étape 2 avec la lecture de P0-B-23 ; lecture d\'une forme inconnue avec l\'écriture de P0-B-11)', () => {
  const hybride = essayer(`${RX}\n${DEF_LECTURE_23}`, M23);
  assert.match(hybride || '', REFUS_23, 'documents_stockage_ecriture de l\'étape 2 suffit à refuser');
  const inconnue = essayer(`${RX}\n${R2}\n${DEF_LECTURE_INCONNUE}`, M23);
  assert.match(inconnue || '', REFUS_23, 'un corps de document_fichier_lisible inconnu est refusé');
  assert.equal(psql(ETAT), depart);
});

testSchema('étape 3b, P0-B-23 : rejeu permis après le retour arrière de l\'étape 2 ; première application et rejeu permis ; l\'étape 2 se repose ensuite à l\'identique', () => {
  const r = lignes(psql(`begin;
${RX}
select 'etape2=' || ${ETAT2};
${R2}
select 'sans2=' || ${ETAT2};
${M23}
select 'rejeu23=' || ${ETAT2};
${M23}
select 'rejeu23_bis=' || ${ETAT2};
${R23}
select 'sans23=' || (to_regprocedure('public.document_fichier_lisible(text, text, timestamp with time zone)') is null);
${M23}
select 'premiere=' || ${ETAT2};
${M23}
select 'premiere_rejeu=' || ${ETAT2};
${E2}
select 'reprise=' || ${ETAT2};
rollback;`));
  assert.equal(empreinte(r.sans2, 'document_fichier_lisible'), STOCKAGE_P0B23.document_fichier_lisible);
  assert.equal(r.rejeu23, r.sans2, 'rejeu après le retour arrière de l\'étape 2 : permis, état inchangé');
  assert.equal(r.rejeu23_bis, r.sans2);
  assert.equal(r.sans23, 'true', 'retour arrière de P0-B-23 : fonction de lecture retirée');
  assert.equal(r.premiere, r.sans2, 'première application : forme de P0-B-23');
  assert.equal(r.premiere_rejeu, r.sans2, 'rejeu de la première application');
  assert.equal(r.reprise, r.etape2, 'étape 2 reposée : état de l\'étape 2 seule (correctif retiré)');
  assert.equal(psql(ETAT), depart);
});

testSchema('étape 3b, P0-B-20 : son rejeu sous l\'étape 3 est refusé par un refus nommé, les policies des journaux restent en insertion seule (ancien constat d)', () => {
  const refus = essayer('', M20);
  assert.match(refus || '', REFUS_20, 'rejeu sous l\'étape 3 : refus nommé avec la procédure');
  assert.match(refus || '', /portent déjà la forme de 20261205d_inventaire_droits_gestes/);
  assert.equal(psql(ETAT), depart, 'rien n\'est fait : policies, fonctions et droits inchangés');
});

testSchema('étape 3b, P0-B-20 : une seule table sous la forme de l\'étape 3 suffit à refuser', () => {
  const refus = essayer(`${R3}
drop policy inventaire_modifs_offline_insert_own on public.inventaire_modifs_offline;
create policy inventaire_modifs_offline_insert_own on public.inventaire_modifs_offline for insert
  with check (user_id = (select auth.uid())::text and (select public.current_user_role()) <> '' and applique = false and raison is null);`, M20);
  assert.match(refus || '', REFUS_20);
  assert.equal(psql(ETAT), depart);
});

testSchema('étape 3b, P0-B-20 : rejeu permis après le retour arrière de l\'étape 3 (qui garde la colonne raison) ; première application et rejeu permis ; l\'étape 3 se repose ensuite à l\'identique', () => {
  const JOURNAUX = `${POLICIES('inventaire_saisies_offline')} || '|' || ${POLICIES('inventaire_modifs_offline')}`;
  const r = lignes(psql(`begin;
${R3}
select 'sans3=' || ${JOURNAUX};
select 'raison=' || (select count(*) from information_schema.columns where table_schema = 'public' and column_name = 'raison' and table_name in ('inventaire_saisies_offline', 'inventaire_modifs_offline'));
${M20}
select 'rejeu20=' || ${JOURNAUX};
${M20}
select 'rejeu20_bis=' || ${JOURNAUX};
${R20}
select 'avant20=' || ${JOURNAUX};
${M20}
select 'premiere=' || ${JOURNAUX};
${M20}
select 'premiere_rejeu=' || ${JOURNAUX};
${E3}
select 'reprise=' || ${ETAT3};
rollback;`));
  assert.equal(r.raison, '2', 'le retour arrière de l\'étape 3 garde la colonne raison');
  assert.match(r.sans3, /inventaire_saisies_offline_update_own\/UPDATE\//, 'retour arrière de l\'étape 3 : policies de P0-B-20');
  assert.equal(r.rejeu20, r.sans3, 'rejeu après le retour arrière de l\'étape 3 : permis, état inchangé');
  assert.equal(r.rejeu20_bis, r.sans3);
  assert.notEqual(r.avant20, r.sans3, 'retour arrière de P0-B-20 : policies d\'avant');
  assert.equal(r.premiere, r.sans3, 'première application : forme de P0-B-20');
  assert.equal(r.premiere_rejeu, r.sans3);
  assert.equal(r.reprise, depart.split('#')[2], 'étape 3 reposée : état livré');
  assert.equal(psql(ETAT), depart);
});
