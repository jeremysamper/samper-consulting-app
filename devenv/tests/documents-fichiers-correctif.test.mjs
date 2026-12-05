// Migration 20261205e_documents_fichiers_correctif (P0-B-23, correctif ;
// décisions L-C-1 et L-C-2 du Lead) : rejeu, retour arrière, reprise, gardes
// de forme et de droits, garde d'ordre du retour arrière, refus du rejeu de
// P0-B-23 et de l'étape 2 de P0-B-24 par-dessus. Garde de volatilité
// (L-E-1, revue 0dc62728) : documents_stockage_ecriture exigée en STABLE ;
// témoin mesuré du déplacement en STABLE, en VOLATILE et avec les corps de
// l'étape 2.
//
// Chaque essai se construit dans une transaction psql annulée à la fin : rien
// n'est jamais validé. L'état livré est relu après chaque essai. Phase schéma
// seulement (DDL sur des objets partagés), base locale seulement, aucune
// donnée. Le comportement (QALC-1 à QALC-4 corrigés) est prouvé par
// stockage-deplacements.test.mjs (QA-B3) et documents-reserves-p0b23.test.mjs
// (QA-B6).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { persona, psql, testSchema } from './outils.mjs';

const fichier = (nom) => new URL(`../../supabase/migrations/${nom}`, import.meta.url);
// Les migrations posent un search_path local ; l'essai le rend après chacune,
// pour que les relevés se lisent toujours sous le même.
const sql = (nom) => `${fs.readFileSync(fichier(nom), 'utf8').split(/\r?\n/)
  .filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n')}
set local search_path to default;`;

const EX = sql('20261205e_documents_fichiers_correctif.sql');
const RX = sql('20261205e_documents_fichiers_correctif.rollback.sql');
const E2 = sql('20261205c_achats_pieces_confidentialite.sql');
const R2 = sql('20261205c_achats_pieces_confidentialite.rollback.sql');
const M23 = sql('20261204_documents_fichiers_orphelins.sql');
const R23 = sql('20261204_documents_fichiers_orphelins.rollback.sql');
// Témoin : le même retour arrière sans sa garde d'ordre.
const RX_SANS_GARDE = RX.replace(/do \$garde\$[\s\S]*?\$garde\$;/, '');
// Le retour de l'étape 2 sans sa garde d'ordre (QALE-2) : pose l'état d'un
// retour joué avant celui du correctif, que la garde du correctif doit voir.
const R2_SANS_GARDE = R2.replace(/do \$garde\$[\s\S]*?\$garde\$;/, '');
// Une forme inconnue de document_fichier_lisible : la définition du correctif,
// corps retouché d'une ligne de commentaire.
const DEF_LECTURE_INCONNUE = (() => {
  const texte = fs.readFileSync(fichier('20261205e_documents_fichiers_correctif.sql'), 'utf8');
  const debut = texte.indexOf('create or replace function public.document_fichier_lisible');
  const fin = texte.indexOf('\n$$;', debut);
  return texte.slice(debut, fin + 4).replace(/\r?\nbegin\r?\n/, '\nbegin\n  -- variante inconnue\n');
})();

// Empreintes des corps (md5 sans retour chariot).
const APRES = {
  document_fichier_lisible: 'c66095ec9a638c6d9938e37d5132078e',
  documents_stockage_ecriture: '2c634a148540051dbfd949eaa02f7f35',
  documents_garde_fichier: 'f20e2afc6d46899d599db5d5584df532',
};
const AVANT = {
  document_fichier_lisible: '1bb3f759968c15f449baec80f25d8a73',
  documents_stockage_ecriture: 'c11565f410853be28e0f34834508f61c',
  documents_garde_fichier: '12a2138a95431d1fadc5e7f637f038c5',
};
const POLICIES_P0B23 = '796190aa121ad28a59296569e9106a61';

const FONCTIONS = `(select coalesce(string_agg(p.proname || ':' || md5(replace(p.prosrc, chr(13), '')) || ':' || p.prosecdef || ':' || coalesce(array_to_string(p.proconfig, ','), '-') || ':' || coalesce(array_to_string(p.proacl, ','), '-'), ' ' order by p.proname), '')
    from pg_proc p where p.pronamespace = 'public'::regnamespace
     and p.proname in ('document_fichier_lisible', 'documents_stockage_ecriture', 'documents_garde_fichier', 'document_objet_visible'))`;
const POLICIES_DOCUMENTS = `(select coalesce(md5(string_agg(p.policyname || '/' || p.cmd || '/' || array_to_string(p.roles, ',') || '/' || coalesce(p.qual, '-') || '/' || coalesce(p.with_check, '-'), ';' order by p.policyname)), '-')
    from pg_policies p where p.schemaname = 'storage' and p.tablename = 'objects' and p.policyname like 'documents\\_storage\\_%')`;
const POLICIES_STOCKAGE = `(select coalesce(md5(string_agg(p.policyname || '/' || p.cmd || '/' || array_to_string(p.roles, ',') || '/' || coalesce(p.qual, '-') || '/' || coalesce(p.with_check, '-'), ';' order by p.policyname)), '-')
    from pg_policies p where p.schemaname = 'storage' and p.tablename = 'objects')`;
const DECLENCHEURS = `(select coalesce(string_agg(t.tgname || ':' || t.tgenabled::text, ',' order by t.tgname), '') from pg_trigger t where t.tgrelid = 'public.documents'::regclass and not t.tgisinternal)`;
const ROLES = `(select count(*) from pg_roles where rolname like 'essai\\_qalc\\_%')`;
const ETAT = `select ${FONCTIONS} || '#' || ${POLICIES_DOCUMENTS} || '#' || ${POLICIES_STOCKAGE} || '#' || ${DECLENCHEURS} || '#' || ${ROLES};`;
const DONNEES = `(select md5(coalesce((select string_agg(to_jsonb(d)::text, ',' order by d.id) from public.documents d), '')
  || coalesce((select string_agg(to_jsonb(r)::text, ',' order by r.storage_path, r.retire_le) from public.documents_fichiers_retires r), '')
  || (select count(*) from storage.objects where bucket_id = 'documents')::text))`;

const lignes = (sortie) => Object.fromEntries(sortie.split(/\r?\n/).map((l) => /^([a-z_0-9]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
const champ = (etat, nomFonction) => {
  const m = new RegExp(`(?:^| )${nomFonction}:([0-9a-f]{32}):(true|false):([^:]*):(\\S*)`).exec(etat);
  return m ? { md5: m[1], definer: m[2], config: m[3], acl: m[4] } : null;
};
const REFUS_FORME = /ERROR:\s+DOCUMENTS_CORRECTIF_FORME/;
const REFUS_DROITS = /ERROR:\s+DOCUMENTS_CORRECTIF_DROITS/;
const REFUS_RETOUR = /ERROR:\s+DOCUMENTS_CORRECTIF_RETOUR_FORME[\s\S]*HINT:\s+Ordre des retours arrière : celui-ci d'abord, puis celui de l'étape 2 de P0-B-24 \(20261205c\), puis celui de P0-B-23/;

/** Joue une préparation puis un fichier, dans une transaction annulée. */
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

testSchema('état de départ (base synchronisée) : le correctif en place, trois fonctions à l\'empreinte d\'après, document_objet_visible hors de l\'API, policies de P0-B-23', () => {
  depart = psql(ETAT);
  const [fonctions, policies] = depart.split('#');
  for (const [f, md5] of Object.entries(APRES)) {
    const c = champ(fonctions, f);
    assert.equal(c?.md5, md5, `${f} : empreinte d'après`);
    assert.equal(c.definer, 'true', `${f} : SECURITY DEFINER`);
    assert.equal(c.config, 'search_path=""', `${f} : search_path vide`);
  }
  assert.match(champ(fonctions, 'document_fichier_lisible').acl, /(^|,)authenticated=X\//, 'lecture exécutable par authenticated (les policies l\'appellent avec ses droits)');
  assert.match(champ(fonctions, 'documents_stockage_ecriture').acl, /(^|,)authenticated=X\//);
  for (const f of ['document_fichier_lisible', 'documents_stockage_ecriture', 'documents_garde_fichier', 'document_objet_visible']) {
    assert.doesNotMatch(champ(fonctions, f).acl, /(^|,)(anon)?=X\//, `${f} : ni anon ni PUBLIC`);
  }
  assert.doesNotMatch(champ(fonctions, 'document_objet_visible').acl, /(^|,)authenticated=/, 'document_objet_visible : plus exécutable par authenticated');
  assert.doesNotMatch(champ(fonctions, 'documents_garde_fichier').acl, /(^|,)authenticated=/);
  assert.equal(policies, POLICIES_P0B23, 'policies documents_storage_* de P0-B-23, inchangées');
});

testSchema('rejeu idempotent ; retour arrière qui rend les trois fonctions de l\'étape 2 de P0-B-24 et de P0-B-23 et l\'exécution de document_objet_visible à authenticated ; retour rejouable ; reprise identique ; policies et données inchangées', () => {
  const r = lignes(psql(`begin;
select 'donnees=' || ${DONNEES};
${EX}
select 'rejeu=' || (${ETAT.slice(7, -1)});
${RX}
select 'retour=' || (${ETAT.slice(7, -1)});
${RX}
select 'retour2=' || (${ETAT.slice(7, -1)});
${EX}
select 'reprise=' || (${ETAT.slice(7, -1)});
select 'donnees_fin=' || ${DONNEES};
rollback;`));
  assert.equal(r.rejeu, depart, 'rejeu : état livré inchangé');
  const [fRetour, polRetour, stockageRetour, declRetour] = r.retour.split('#');
  const [, polDepart, stockageDepart, declDepart] = depart.split('#');
  for (const [f, md5] of Object.entries(AVANT)) {
    const c = champ(fRetour, f);
    assert.equal(c?.md5, md5, `retour : ${f} de l'étape 2 ou de P0-B-23`);
    assert.equal(`${c.definer}:${c.config}`, 'true:search_path=""');
    assert.equal(c.acl, champ(depart.split('#')[0], f).acl, `retour : ${f}, mêmes droits d'exécution`);
  }
  assert.match(champ(fRetour, 'document_objet_visible').acl, /(^|,)authenticated=X\//, 'retour : document_objet_visible exécutable par authenticated, comme avant');
  assert.equal(`${polRetour}#${stockageRetour}#${declRetour}`, `${polDepart}#${stockageDepart}#${declDepart}`, 'retour : policies du stockage et déclencheurs de documents inchangés');
  assert.equal(r.retour2, r.retour, 'retour rejouable');
  assert.equal(r.reprise, depart, 'reprise identique à l\'état livré');
  assert.equal(r.donnees_fin, r.donnees, 'aucune donnée touchée');
  assert.equal(psql(ETAT), depart, 'état livré relu après l\'essai');
});

testSchema('le retour arrière rend exactement l\'état que posent P0-B-23 puis l\'étape 2 de P0-B-24, reconstruits dans la même transaction (corps, attributs, droits d\'exécution)', () => {
  const r = lignes(psql(`begin;
${RX}
select 'retour=' || ${FONCTIONS};
${R2}
${R23}
${M23}
${E2}
select 'reconstruit=' || ${FONCTIONS};
rollback;`));
  assert.equal(r.reconstruit, r.retour);
  assert.equal(psql(ETAT), depart);
});

testSchema('gardes de forme : étape 2 retirée, P0-B-23 retirée, policies du stockage changées, corps inconnu, lecture en SECURITY INVOKER : refus nommés, rien n\'est fait', () => {
  const cas = [
    [`${RX}\n${R2}`, /DOCUMENTS_CORRECTIF_FORME : document_fichier_lisible, documents_stockage_ecriture ou documents_garde_fichier n'est ni sous la forme/],
    [`${RX}\n${R2}\n${R23}`, /DOCUMENTS_CORRECTIF_FORME : une fonction ou le journal de P0-B-23 manque/],
    [`drop policy documents_storage_select on storage.objects;
create policy documents_storage_select on storage.objects for select to authenticated using (bucket_id = 'documents');`, /DOCUMENTS_CORRECTIF_FORME : les policies documents_storage_\* ne sont pas celles de P0-B-23/],
    [DEF_LECTURE_INCONNUE, /DOCUMENTS_CORRECTIF_FORME : document_fichier_lisible, documents_stockage_ecriture ou documents_garde_fichier n'est ni sous la forme/],
    ['alter function public.document_fichier_lisible(text, text, timestamptz) security invoker;', /DOCUMENTS_CORRECTIF_FORME : document_fichier_lisible, documents_stockage_ecriture ou documents_garde_fichier n'est ni sous la forme/],
  ];
  for (const [preparation, attendu] of cas) {
    const refus = essayer(preparation, EX);
    assert.match(refus || '', REFUS_FORME, `refus de forme attendu : ${refus}`);
    assert.match(refus || '', attendu, `refus nommé attendu : ${refus}`);
  }
  assert.equal(psql(ETAT), depart);
});

testSchema('gardes de droits : document_objet_visible ou documents_garde_fichier exécutable par authenticated, lecture exécutable par anon (chaque fois par un rôle hérité) : transaction annulée, aucun rôle d\'essai restant', () => {
  const heritage = (fonction, role) => `create role essai_qalc_heritage nologin;
grant execute on function ${fonction} to essai_qalc_heritage;
grant essai_qalc_heritage to ${role};`;
  const cas = [
    heritage('public.document_objet_visible(text)', 'authenticated'),
    heritage('public.documents_garde_fichier()', 'authenticated'),
    heritage('public.document_fichier_lisible(text, text, timestamptz)', 'anon'),
    heritage('public.documents_stockage_ecriture(text, text, text)', 'anon'),
  ];
  for (const preparation of cas) {
    const refus = essayer(preparation, EX);
    assert.match(refus || '', REFUS_DROITS, `refus nommé attendu : ${refus}`);
  }
  assert.equal(psql(ETAT), depart, 'aucun rôle d\'essai restant');
});

testSchema('garde d\'ordre du retour arrière : refusé après le retour de l\'étape 2 joué sans sa propre garde, ou de l\'étape 2 et de P0-B-23 (refus nommé, ordre rappelé) ; témoin : sans la garde, il reposait l\'étape 2 par-dessus le retour', () => {
  for (const preparation of [R2_SANS_GARDE, `${R2_SANS_GARDE}\n${R23}`]) {
    const refus = essayer(preparation, RX);
    assert.match(refus || '', REFUS_RETOUR, `refus nommé attendu : ${refus}`);
  }
  const r = lignes(psql(`begin;
${R2_SANS_GARDE}
select 'apres_r2=' || ${FONCTIONS};
${RX_SANS_GARDE}
select 'temoin=' || ${FONCTIONS};
rollback;`));
  assert.notEqual(champ(r.apres_r2, 'document_fichier_lisible').md5, AVANT.document_fichier_lisible, 'après le retour de l\'étape 2 : lecture de P0-B-23');
  assert.equal(champ(r.temoin, 'document_fichier_lisible').md5, AVANT.document_fichier_lisible, 'témoin : l\'étape 2 revenait par le retour du correctif');
  assert.equal(psql(ETAT), depart);
});

testSchema('ordre sûr des retours arrière : le correctif, l\'étape 2 de P0-B-24 puis P0-B-23 passent dans cet ordre', () => {
  const r = lignes(psql(`begin;
${RX}
${R2}
${R23}
select 'fin=' || (to_regprocedure('public.document_fichier_lisible(text, text, timestamp with time zone)') is null) || ':' || (to_regprocedure('public.documents_garde_fichier()') is null);
rollback;`));
  assert.equal(r.fin, 'true:true', 'P0-B-23 retirée : fonctions de lecture et de rattachement absentes');
  assert.equal(psql(ETAT), depart);
});

// QALE-2 (décision L-E-5, revue 0dc62728) : garde d'ordre du retour de
// l'étape 2 de P0-B-24, sur le modèle de celle du correctif.
const RETOUR2 = { documents_stockage_ecriture: '87b13eb06c6d1dcb73994923831a211f', document_fichier_lisible: '2b29d5f02603ccbece5498521a49af15' };
const REFUS_RETOUR2 = /ERROR:\s+ACHATS_PIECES_RETOUR_ORDRE[\s\S]*HINT:\s+Ordre des retours arrière : celui du correctif de P0-B-23 \(20261205e\) d'abord, puis celui-ci, puis celui de P0-B-23/;

testSchema('QALE-2 : le retour de l\'étape 2 est refusé tant que le correctif est posé (refus nommé, ordre rappelé), rien ne change ; après le retour du correctif il passe et se rejoue ; témoin : sans sa garde, il écrasait deux fonctions du correctif et laissait la troisième', () => {
  const refus = essayer('', R2);
  assert.match(refus || '', REFUS_RETOUR2, `refus nommé attendu : ${refus}`);
  assert.equal(psql(ETAT), depart, 'refus : rien n\'a changé');
  const r = lignes(psql(`begin;
${RX}
${R2}
select 'ordre_sur=' || ${FONCTIONS};
${R2}
select 'rejeu=' || ${FONCTIONS};
rollback;`));
  for (const [f, md5] of Object.entries(RETOUR2)) assert.equal(champ(r.ordre_sur, f)?.md5, md5, `ordre sûr : ${f} de P0-B-11 ou de P0-B-23`);
  assert.equal(r.rejeu, r.ordre_sur, 'retour de l\'étape 2 rejouable');
  const t = lignes(psql(`begin;
${R2_SANS_GARDE}
select 'temoin=' || ${FONCTIONS};
rollback;`));
  for (const [f, md5] of Object.entries(RETOUR2)) assert.equal(champ(t.temoin, f)?.md5, md5, `témoin : ${f} écrasée par-dessus le correctif`);
  assert.equal(champ(t.temoin, 'documents_garde_fichier')?.md5, APRES.documents_garde_fichier, 'témoin : documents_garde_fichier restait sous la forme du correctif, état hybride');
  assert.equal(psql(ETAT), depart);
});

testSchema('rejeu de P0-B-23 et de l\'étape 2 de P0-B-24 par-dessus le correctif : refusés par leur propre garde, rien ne change ; procédure : retour du correctif, rejeu, correctif reposé à l\'identique', () => {
  const refus23 = essayer('', M23);
  assert.match(refus23 || '', /DETAIL:\s+DOCUMENTS_ORPHELINS_REJEU_REFUSE/, `refus nommé attendu : ${refus23}`);
  const refus2 = essayer('', E2);
  assert.match(refus2 || '', /ACHATS_PIECES_FORME : documents_stockage_ecriture ou document_fichier_lisible n'est ni sous la forme/, `refus nommé attendu : ${refus2}`);
  assert.equal(psql(ETAT), depart, 'rien n\'est fait');
  const r = lignes(psql(`begin;
${RX}
${E2}
${EX}
select 'procedure=' || (${ETAT.slice(7, -1)});
rollback;`));
  assert.equal(r.procedure, depart, 'correctif reposé : état livré');
  assert.equal(psql(ETAT), depart);
});

// L-E-1 (revue 0dc62728) : la garde de droits exige documents_stockage_ecriture
// en STABLE. Variante : le correctif réécrit sans le mot STABLE, comme le
// ferait un create or replace futur qui l'oublierait.
const VOLATILITE = `(select provolatile::text from pg_proc where oid = 'public.documents_stockage_ecriture(text,text,text)'::regprocedure)`;
const EX_SANS_STABLE = EX.replace(/(create or replace function public\.documents_stockage_ecriture[^\n]*\nreturns boolean\nlanguage plpgsql\n)stable\n/, '$1');
const EX_SANS_GARDE_VOLATILITE = EX_SANS_STABLE.replace(/\n\s*or \(select p\.provolatile[^\n]*/, '');

testSchema('L-E-1 : documents_stockage_ecriture livrée en STABLE ; le correctif réécrit sans le mot STABLE est refusé par la garde de droits (DOCUMENTS_CORRECTIF_DROITS), rien ne change ; témoin : sans la ligne de volatilité de la garde, la même variante posait la fonction en VOLATILE', () => {
  assert.equal(psql(`select ${VOLATILITE};`), 's', 'état livré : STABLE');
  assert.notEqual(EX_SANS_STABLE, EX, 'variante : mot STABLE retiré de la définition');
  assert.notEqual(EX_SANS_GARDE_VOLATILITE, EX_SANS_STABLE, 'témoin : ligne de volatilité retirée de la garde');
  assert.match(String(essayer('', EX_SANS_STABLE)), REFUS_DROITS, 'sans STABLE : transaction annulée');
  assert.equal(psql(ETAT), depart, 'refus : rien n\'a changé');
  assert.equal(psql(`select ${VOLATILITE};`), 's');
  const r = lignes(psql(`begin;
${EX_SANS_GARDE_VOLATILITE}
select 'temoin=' || ${VOLATILITE};
rollback;`));
  assert.equal(r.temoin, 'v', 'témoin : sans la ligne de la garde, la fonction passait en VOLATILE sans erreur');
  assert.equal(psql(`select ${VOLATILITE};`), 's');
  assert.equal(psql(ETAT), depart);
});

// Témoin du déplacement, mesuré pour L-E-1 : le patron d'Alpha déplace un
// objet vers un chemin référencé par une autre ligne, sans objet (QA-B3,
// ligne 4), par l'UPDATE que le service Storage passe sous la RLS. Le WITH
// CHECK d'un UPDATE est évalué avant l'écriture de la nouvelle version de la
// ligne : en STABLE comme en VOLATILE, aucune lecture n'y voit le nouveau nom,
// et la règle de destination refuse. Avec les corps de l'étape 2 (retour du
// correctif), le même déplacement passe : le refus tient à la règle, pas à
// la volatilité.
const PATRON_ALPHA = persona('patron_alpha').id;
const SOURCE = 'etab-alpha/essai-lee1-source.pdf';
const CIBLE = 'etab-alpha/essai-lee1-cible.pdf';
const REFUS_RLS = /ERROR:\s+new row violates row-level security policy for table "objects"/;
const RESTES = `(select (select count(*) from storage.objects where name like 'etab-alpha/essai-lee1-%') + (select count(*) from public.documents where id like 'essai-lee1-%'))`;

function deplacer(preparation) {
  const requete = `begin;
${preparation}
insert into storage.objects (bucket_id, name, owner_id, metadata) values ('documents', '${SOURCE}', '${PATRON_ALPHA}', '{}'::jsonb);
insert into public.documents (id, etablissement_id, type, nom, storage_path, mime_type)
  values ('essai-lee1-source', 'etab-alpha', 'file', 'source.pdf', '${SOURCE}', 'application/pdf'),
         ('essai-lee1-cible', 'etab-alpha', 'file', 'cible.pdf', '${CIBLE}', 'application/pdf');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"${PATRON_ALPHA}","role":"authenticated"}', true);
select 'volatilite=' || ${VOLATILITE};
select 'regle=' || public.documents_stockage_ecriture('${CIBLE}', 'destination') || '/' || public.documents_stockage_ecriture('${SOURCE}', 'destination');
update storage.objects set name = '${CIBLE}' where bucket_id = 'documents' and name = '${SOURCE}';
select 'apres=' || count(*) filter (where name = '${CIBLE}') || '/' || count(*) filter (where name = '${SOURCE}') from storage.objects where bucket_id = 'documents' and name in ('${SOURCE}', '${CIBLE}');
rollback;`;
  try {
    return { ...lignes(psql(requete)), erreur: null };
  } catch (e) {
    return { ...lignes(String(e.stdout || '')), erreur: String(e.stderr || e.message) };
  }
}

testSchema('L-E-1, témoin du déplacement vers un chemin référencé sans objet : refusé en STABLE et en VOLATILE (le WITH CHECK d\'un UPDATE est évalué avant l\'écriture, la règle de destination répond faux pour la cible, vrai sur place) ; avec les corps de l\'étape 2, le même déplacement passe ; rien ne reste', () => {
  const stable = deplacer('');
  assert.equal(stable.volatilite, 's');
  assert.equal(stable.regle, 'false/true', 'STABLE : cible refusée, remplacement sur place permis');
  assert.match(String(stable.erreur), REFUS_RLS, 'STABLE : déplacement refusé par la RLS');
  assert.equal(stable.apres, undefined, 'STABLE : rien après le refus');

  const volatile = deplacer('alter function public.documents_stockage_ecriture(text, text, text) volatile;');
  assert.equal(volatile.volatilite, 'v');
  assert.equal(volatile.regle, 'false/true', 'VOLATILE : même réponse de la règle');
  assert.match(String(volatile.erreur), REFUS_RLS, 'VOLATILE : déplacement refusé aussi, la volatilité ne change rien');

  const etape2 = deplacer(RX);
  assert.equal(etape2.erreur, null, `étape 2 : déplacement permis (${etape2.erreur})`);
  assert.equal(etape2.regle, 'true/true', 'étape 2 : la cible référencée passait');
  assert.equal(etape2.apres, '1/0', 'étape 2 : objet renommé vers le chemin de l\'autre ligne');

  assert.equal(psql(`select ${RESTES};`), '0', 'aucune ligne ni aucun objet d\'essai restant');
  assert.equal(psql(ETAT), depart);
});
