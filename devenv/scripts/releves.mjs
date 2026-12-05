// Relevés de B1-QA (plan B1-QA-PLAN-2026-12-05.md, section 5), joués ici sur la
// base locale seulement (lot QA-L-a : QA-B10 et QA-PAR-1).
//
//   node devenv/scripts/releves.mjs local [R-02 R-04 ...]   relève la base locale (JSON)
//   node devenv/scripts/releves.mjs sql R-04                 imprime la requête lisible
//   node devenv/scripts/releves.mjs empreintes R-02 R-04 ... imprime la requête unique des empreintes
//
// Ce module ne parle qu'au conteneur Postgres local, dans une session en lecture
// seule : il n'ouvre aucune connexion distante. En production, les requêtes sont
// collées dans l'éditeur SQL, par Jérémy ou sur son accord écrit, aux
// interventions A à D. Elles n'écrivent rien et ne rendent que des agrégats ou
// des définitions : ni nom de salarié, ni contenu de fichier, ni lien signé. Une
// requête qui lit un réglage (R-13) ne garde que la ligne qui cite l'isolation.
//
// Empreinte d'une requête : calculée par Postgres lui-même, pour être la même
// quel que soit le client (psql, éditeur SQL, connecteur) :
//   md5 des rangées converties en texte (t::text), triées en collation "C",
//   jointes par un saut de ligne.
// Ni la collation de la base, ni le format d'affichage du client ne la changent.
// Empreinte d'un relevé : md5 des empreintes de ses requêtes, dans l'ordre.
// Les ordres de tri ajoutés aux requêtes du plan (R-10, requêtes 2 et 4 ; R-12,
// requête 3) ne servent qu'à la lecture : l'empreinte trie elle-même.
import crypto from 'node:crypto';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CONTENEUR_DB } from './garde-local.mjs';

const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);

/**
 * Nature d'un relevé :
 * - schema : définitions (fonctions, policies, droits, déclencheurs, publication,
 *   réglages). L'attendu de production se calcule sur la base locale ;
 * - donnees : agrégats de données. La base locale ne porte que des données
 *   synthétiques : l'attendu est une règle (zéro, ou un nombre décidé), pas une
 *   empreinte ;
 * - historique : migrations inscrites ; les versions locales et de production
 *   diffèrent par construction, l'attendu est une liste décidée ;
 * - tableau-de-bord : lu au tableau de bord Supabase, sans requête.
 */
export const RELEVES = [
  {
    id: 'R-01', intervention: 'A', nature: 'historique', titre: 'Migrations inscrites depuis l\'instantané',
    requetes: [String.raw`select version, name from supabase_migrations.schema_migrations
 where version >= '20261202' order by version;`],
  },
  {
    id: 'R-02', intervention: 'A', nature: 'schema', titre: 'Fonctions que la chaîne crée (R11)',
    requetes: [String.raw`select p.oid::regprocedure as fonction, md5(replace(pg_get_functiondef(p.oid), chr(13), '')) as empreinte
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = any (array[
   'document_fichier_lisible', 'documents_stockage_ecriture', 'user_peut_ouvrir', 'documents_garde_etablissement',
   'documents_garde_fichier', 'documents_noter_retrait', 'absence_motif_corriger', 'absences_motif_ecrire',
   'absences_motif_neutre', 'hotel_verif_affectation', 'shifts_verif_affectation', 'shifts_verif_chevauchement',
   'inventaires_garde', 'achats_documents_garde_colonnes', 'compatibilite_lire', 'planning_appliquer',
   'planning_annuler', 'planning_supprimer', 'planning_refus', 'planning_resultat', 'planning_verifier_acteur'])
 order by 1;`],
  },
  {
    id: 'R-03', intervention: 'A', nature: 'schema', titre: 'Parité des fonctions que la chaîne remplace ou lit',
    requetes: [String.raw`select p.oid::regprocedure as fonction, p.prosecdef as definer, p.proconfig as reglages,
       md5(replace(pg_get_functiondef(p.oid), chr(13), '')) as empreinte,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = any (array[
   'handle_user_delete', 'appel_battement', 'echange_retirer', 'peut_pointer_pour', 'pointer_arrivee',
   'pointer_depart', 'pointer_offline', 'inventaire_modifier_ligne', 'inventaire_saisir_stock',
   'inventaire_saisir_stock_zone', 'document_visible', 'document_objet_visible', 'user_can_access_etab',
   'current_user_role', 'user_peut_gerer'])
 order by 1;`,
      // Ajoutée au plan : ffd278622ef64f823a03be4608400568, attendu du plan pour
      // handle_user_delete, est l'empreinte du corps seul (prosrc, fins de ligne
      // LF), mesurée comme la garde de M1 la mesure. La requête 1 mesure la
      // définition complète (pg_get_functiondef, en-tête compris) : elle ne peut
      // pas rendre cette valeur.
      String.raw`select p.oid::regprocedure as fonction, md5(replace(p.prosrc, chr(13), '')) as corps_lf
  from pg_proc p where p.oid = to_regprocedure('public.handle_user_delete()');`],
  },
  {
    id: 'R-04', intervention: 'A', nature: 'schema', titre: 'Policies des tables touchées',
    requetes: [String.raw`select schemaname, tablename, policyname, permissive, roles, cmd,
       md5(coalesce(qual, '') || '|' || coalesce(with_check, '')) as empreinte
  from pg_policies
 where (schemaname = 'public' and tablename = any (array[
   'absences', 'absences_motifs', 'achats_documents', 'activites', 'appels', 'chambres', 'contrats_travail',
   'demandes', 'documents', 'documents_fichiers_retires', 'etablissements', 'inventaire_modifs_offline',
   'inventaire_saisies_offline', 'inventaires', 'ordres_travail', 'passation_lectures',
   'planning_operations', 'pointages_offline', 'points_commandes', 'points_mouvements', 'private_messages',
   'profile_contacts', 'profiles', 'salaires_estimes', 'shifts', 'user_settings', 'compatibilite_capacites']))
    or (schemaname = 'storage' and tablename = 'objects')
 order by 1, 2, 3;`],
  },
  {
    id: 'R-05', intervention: 'A', nature: 'schema', titre: 'Droits des tables touchées',
    requetes: [String.raw`select t.relname as table_, r.rolname as role_,
       has_table_privilege(r.rolname, t.oid, 'SELECT') as s, has_table_privilege(r.rolname, t.oid, 'INSERT') as i,
       has_table_privilege(r.rolname, t.oid, 'UPDATE') as u, has_table_privilege(r.rolname, t.oid, 'DELETE') as d,
       has_table_privilege(r.rolname, t.oid, 'TRUNCATE') as tr
  from pg_class t join pg_namespace n on n.oid = t.relnamespace
  cross join (values ('anon'), ('authenticated')) r(rolname)
 where n.nspname = 'public' and t.relkind = 'r' and t.relname = any (array[
   'absences', 'achats_documents', 'chambres', 'demandes', 'activites', 'ordres_travail', 'documents',
   'etablissements', 'inventaires', 'inventaire_saisies_offline', 'inventaire_modifs_offline', 'shifts', 'profiles'])
 order by 1, 2;`],
  },
  {
    id: 'R-06', intervention: 'A', nature: 'schema', titre: 'Déclencheurs des tables touchées',
    requetes: [String.raw`select t.tgrelid::regclass as table_, t.tgname, t.tgenabled, t.tgfoid::regprocedure as fonction
  from pg_trigger t
 where not t.tgisinternal and t.tgrelid = any (array[
   'public.shifts', 'public.chambres', 'public.demandes', 'public.activites', 'public.ordres_travail',
   'public.documents', 'public.achats_documents', 'public.inventaires', 'public.absences', 'public.profiles']::regclass[])
 order by 1, 2;`],
  },
  {
    id: 'R-18', intervention: 'A', nature: 'schema', titre: 'Publication Realtime des tables touchées',
    requetes: [String.raw`select tablename from pg_publication_tables
 where pubname = 'supabase_realtime' and schemaname = 'public'
   and tablename = any (array['absences', 'absences_motifs', 'shifts', 'inventaires', 'achats_documents', 'documents', 'planning_operations'])
 order by 1;`],
  },
  {
    id: 'R-07', intervention: 'B', nature: 'schema', titre: 'Clés vers profiles et déclencheur de suppression d\'Auth (P0-B-01)',
    requetes: [
      String.raw`select c.conrelid::regclass as table_, c.conname, c.confdeltype as mode
  from pg_constraint c where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass order by 1, 2;`,
      String.raw`select tgname, tgenabled, tgfoid::regprocedure as fonction, (tgtype & 2) > 0 as avant
  from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal order by 1;`,
    ],
    // Requêtes lues par leur règle, sans empreinte attendue (numéro : raison).
    parRegle: { 2: 'Le schéma auth de la pile locale n\'a pas le déclencheur on_auth_user_deleted : l\'empreinte locale ne vaut pas pour la production. Règle : on_auth_user_deleted présent, avec handle_user_delete().' },
  },
  {
    id: 'R-08', intervention: 'B', nature: 'donnees', titre: 'Prérequis de P0-B-20 (P0-B-20-J)',
    requetes: [
      String.raw`select count(*) filter (where actif is not false and (role is null or role = '')) as actifs_sans_role,
       count(*) filter (where actif is null) as actif_nul,
       count(*) filter (where role is not null and role <> '' and role <> all (array['consultant', 'patron',
         'resp_cuisine', 'cuisinier', 'hote', 'serveur', 'praticien_spa', 'receptionniste', 'gouvernante',
         'femme_de_chambre', 'technicien'])) as role_inconnu
  from public.profiles;`,
      String.raw`select current_user as role_migration, tableowner as proprietaire,
       pg_has_role(current_user, tableowner, 'MEMBER') as membre
  from pg_tables where schemaname = 'storage' and tablename = 'objects';`,
    ],
  },
  {
    id: 'R-09', intervention: 'B', nature: 'donnees', titre: 'État documentaire (P0-B-11 et P0-B-23-H)',
    requetes: [
      String.raw`select count(*) filter (where split_part(storage_path, '/', 1) <> etablissement_id) as hors_maison,
       count(*) filter (where split_part(storage_path, '/', 2) = 'achats') as vers_achats
  from public.documents where storage_path is not null;`,
      String.raw`select count(*) as pieces_hors_format from storage.objects
 where bucket_id = 'documents' and split_part(name, '/', 2) = 'achats'
   and (split_part(name, '/', 4) = '' or split_part(name, '/', 5) <> '');`,
      String.raw`select count(*) as orphelins from storage.objects o
 where o.bucket_id = 'documents' and split_part(o.name, '/', 2) <> 'achats'
   and not exists (select 1 from public.documents d where d.storage_path = o.name);`,
      String.raw`select count(*) as references_sans_fichier from public.documents d
 where d.storage_path is not null
   and not exists (select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = d.storage_path);`,
      String.raw`select count(*) as chemins_multiples from (select storage_path from public.documents
 where storage_path is not null group by 1 having count(*) > 1) x;`,
      String.raw`select exists (select 1 from information_schema.columns where table_schema = 'storage'
   and table_name = 'objects' and column_name = 'owner_id') as owner_id,
       to_regprocedure('storage.protect_delete()') is not null as protect_delete,
       (select name from storage.migrations order by id desc limit 1) as derniere_migration_storage;`,
    ],
  },
  {
    id: 'R-10', intervention: 'B', nature: 'donnees', titre: 'État des achats (P0-B-24-PLAN, section 9, requêtes 1 à 5, 7 et 8)',
    requetes: [
      String.raw`select type_document, (regle_le is not null) as regle, exclu, count(*)
  from public.achats_documents group by 1, 2, 3 order by 1, 2, 3;`,
      String.raw`select split_part(o.name, '/', 1) as maison, count(*)
  from storage.objects o
 where o.bucket_id = 'documents' and split_part(o.name, '/', 2) = 'achats'
   and not exists (select 1 from public.achats_documents a where a.id = split_part(o.name, '/', 3))
 group by 1 order by 1;`,
      String.raw`select count(*) filter (where a.etablissement_id <> split_part(o.name, '/', 1)) as autre_maison,
       count(*) filter (where split_part(o.name, '/', 4) = '' or split_part(o.name, '/', 5) <> '') as forme
  from storage.objects o left join public.achats_documents a on a.id = split_part(o.name, '/', 3)
 where o.bucket_id = 'documents' and split_part(o.name, '/', 2) = 'achats';`,
      String.raw`select a.source, count(*) from public.achats_documents a
 where not exists (select 1 from storage.objects o where o.bucket_id = 'documents' and o.name like a.etablissement_id || '/achats/' || a.id || '/%')
 group by 1 order by 1;`,
      String.raw`select count(*) from (select etablissement_id, coalesce(fournisseur_id, fournisseur_nom), numero
  from public.achats_documents where numero is not null group by 1, 2, 3 having count(*) > 1) d;`,
      String.raw`select count(*) filter (where perms ? 'inventaire') as page, count(*) filter (where perms ? 'manage:inventaire') as modifier,
       count(*) filter (where perms ? 'manage:factures_achat') as regler from public.permissions_utilisateurs;`,
      String.raw`select count(*) from public.inventaire_saisies_offline s join public.inventaires i on i.id = s.inventaire_id
 where i.statut = 'validé' and s.applique and s.created_at > i.updated_at - interval '1 minute';`,
    ],
  },
  {
    id: 'R-11', intervention: 'B', nature: 'donnees', titre: 'Absences (P0-B-03)',
    requetes: [String.raw`select count(*) as absences,
       count(*) filter (where motif is null) as sans_motif,
       count(*) filter (where motif is not null and motif <> all (array['conge', 'formation', 'absence', 'vacances', 'ferie'])) as hors_liste
  from public.absences;`],
  },
  {
    id: 'R-17', intervention: 'B', nature: 'tableau-de-bord', titre: 'Version du service Storage (Settings, Infrastructure)',
    requetes: [],
  },
  {
    // Droits et réglages des rôles : données de la maison (permissions) et
    // réglages propres à l'hébergement (statement_timeout). Lu par sa règle.
    id: 'R-12', intervention: 'C', nature: 'donnees', titre: 'Planning, prérequis de P0-B-22',
    requetes: [
      String.raw`select role_key, perms -> 'manage:planning' as gerer from public.permissions where perms ? 'manage:planning' order by 1;`,
      String.raw`select count(*) as cases_personnelles from public.permissions_utilisateurs where perms ? 'manage:planning';`,
      String.raw`select r.rolname, c as reglage from pg_roles r, unnest(r.rolconfig) c
 where r.rolname in ('authenticated', 'anon', 'authenticator') and c like 'statement_timeout%' order by 1, 2;`,
    ],
  },
  {
    id: 'R-15', intervention: 'C', nature: 'schema', titre: 'Déclencheurs des tables d\'affectation, appel externe',
    requetes: [String.raw`select t.tgrelid::regclass as table_, t.tgname,
       (pg_get_functiondef(t.tgfoid) ~* 'net\.|http|pg_notify') as appel_externe
  from pg_trigger t
 where not t.tgisinternal and t.tgrelid = any (array['public.shifts', 'public.chambres', 'public.demandes', 'public.ordres_travail']::regclass[])
 order by 1, 2;`],
  },
  {
    id: 'R-16', intervention: 'C', nature: 'donnees', titre: 'Horaires futurs hors règle (B-02A), en nombre',
    requetes: [String.raw`select count(*) as horaires_a_reprendre from public.shifts s left join public.profiles p on p.id = s.user_id
 where (s.date + s.debut) > (now() at time zone 'Europe/Zurich')
   and (p.id is null or p.actif is false or not (s.etablissement_id = any (coalesce(p.etablissement_ids, '{}'))));`],
  },
  {
    id: 'R-13', intervention: 'D', nature: 'schema', titre: 'Isolation READ COMMITTED (procédure E3)',
    requetes: [
      String.raw`show default_transaction_isolation;`,
      String.raw`select coalesce(r.rolname, '(tous)') as role, coalesce(d.datname, '(toutes)') as base, s.setconfig
  from pg_db_role_setting s
  left join pg_roles r on r.oid = s.setrole
  left join pg_database d on d.oid = s.setdatabase
 where array_to_string(s.setconfig, ',') ~* 'isolation';`,
      String.raw`select n.nspname || '.' || p.proname, p.proconfig
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where array_to_string(p.proconfig, ',') ~* 'isolation';`,
      String.raw`select jobname, command from cron.job where command ~* 'isolation|shifts';`,
    ],
  },
  {
    id: 'R-14', intervention: 'D', nature: 'donnees', titre: 'Chevauchements agrégés (E3-C3 refait)',
    requetes: [String.raw`with h as (
  select id, etablissement_id, user_id,
         tsrange(date + debut, date + fin + case when fin < debut then interval '1 day' else interval '0' end, '[)') as r
    from public.shifts where debut is not null and fin is not null and fin <> debut)
select a.etablissement_id, count(*) as paires,
       count(*) filter (where upper(a.r) > (now() at time zone 'Europe/Zurich')) as a_venir
  from h a join h b on a.user_id = b.user_id and a.etablissement_id = b.etablissement_id and a.id < b.id and a.r && b.r
 group by 1 order by 1;`],
  },
];

/** Relevés de schéma relus par la batterie entre deux commandes (garde d'état). */
export const GARDE_BATTERIE = ['R-02', 'R-03', 'R-04', 'R-05', 'R-06', 'R-18'];

export function trouver(id) {
  const r = RELEVES.find((x) => x.id === id);
  if (!r) throw new Error(`Relevé inconnu : ${id} (attendu : ${RELEVES.map((x) => x.id).join(', ')})`);
  return r;
}

export const md5 = (texte) => crypto.createHash('md5').update(texte, 'utf8').digest('hex');

/**
 * Chemin de recherche posé avant les relevés, ici comme en production : le texte
 * d'un regclass ou d'un regprocedure (public.shifts ou shifts) en dépend, donc
 * l'empreinte aussi.
 */
export const CHEMIN = 'set search_path = public;';

/** Requête sans son point-virgule final ; « show x » devient le select équivalent. */
function sousRequete(sql) {
  const s = sql.trim().replace(/;\s*$/, '');
  const m = s.match(/^show\s+(\w+)$/i);
  return m ? `select current_setting('${m[1]}') as ${m[1]}` : s;
}

/**
 * Rangées d'une requête en texte, une par ligne, dans l'ordre de l'empreinte.
 * Sauts de ligne et retours chariot affichés \n et \r : une rangée tient sur une
 * ligne. L'empreinte, elle, porte le texte brut.
 */
export function requeteLignes(sql) {
  return `select replace(replace(t::text, chr(13), '\\r'), chr(10), '\\n') as ligne from (${NL}${sousRequete(sql)}${NL}) t order by t::text collate "C";`;
}

/** Empreinte d'une requête, calculée par Postgres : la même dans tout client. */
export function requeteEmpreinte(sql) {
  return `select md5(coalesce(string_agg(t::text, chr(10) order by t::text collate "C"), '')) as empreinte from (${NL}${sousRequete(sql)}${NL}) t`;
}

/** Empreinte d'un relevé : md5 des empreintes de ses requêtes, dans l'ordre. */
export const empreinteReleve = (empreintes) => md5(empreintes.join(NL));

/**
 * Requête unique qui rend l'empreinte de chaque requête des relevés donnés, une
 * rangée par requête (releve, requete, empreinte). Lecture seule, agrégats seuls.
 */
export function requeteEmpreintes(ids) {
  const parts = [];
  for (const r of ids.map(trouver)) {
    r.requetes.forEach((sql, i) => {
      parts.push(`  select '${r.id}' as releve, ${i + 1} as requete, (${requeteEmpreinte(sql)}) as empreinte`);
    });
  }
  return `${CHEMIN}${NL}select releve, requete, empreinte from (${NL}${parts.join(`${NL}  union all${NL}`)}${NL}) x order by 1, 2;`;
}

const MARQUE = '==releve==';

/**
 * Relève la base locale. Une seule session psql, en lecture seule, pour tous les
 * relevés demandés. Lève une erreur si psql échoue : aucun relevé partiel.
 * Rend { 'R-02': { titre, nature, intervention, requetes: [{ lignes, empreinte }], empreinte }, ... }.
 */
export function releverLocal(ids = RELEVES.filter((r) => r.requetes.length).map((r) => r.id), { conteneur = CONTENEUR_DB } = {}) {
  const choisis = ids.map(trouver).filter((r) => r.requetes.length);
  const entree = ["set client_encoding = 'UTF8';", 'set default_transaction_read_only = on;', CHEMIN];
  for (const r of choisis) {
    r.requetes.forEach((sql, i) => {
      entree.push(`\\echo ${MARQUE} ${r.id} ${i} lignes`, requeteLignes(sql));
      entree.push(`\\echo ${MARQUE} ${r.id} ${i} empreinte`, `${requeteEmpreinte(sql)};`);
    });
  }
  const res = spawnSync('docker', ['exec', '-i', conteneur, 'psql', '-U', 'postgres', '-tAqX', '-v', 'ON_ERROR_STOP=1'], {
    input: entree.join(NL) + NL, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  if (res.error) throw new Error(`Relevés : docker injoignable (${res.error.message})`);
  if (res.status !== 0) throw new Error(`Relevés : psql a échoué (code ${res.status}) : ${(res.stderr || '').trim()}`);
  const sorties = new Map();
  let courant = null;
  for (const ligne of (res.stdout || '').split(CR).join('').split(NL)) {
    if (ligne.startsWith(`${MARQUE} `)) {
      courant = ligne.slice(MARQUE.length + 1);
      sorties.set(courant, []);
    } else if (courant && ligne !== '') {
      sorties.get(courant).push(ligne);
    }
  }
  const resultat = {};
  for (const r of choisis) {
    const requetes = r.requetes.map((_, i) => {
      const lignes = sorties.get(`${r.id} ${i} lignes`);
      const empreinte = sorties.get(`${r.id} ${i} empreinte`);
      if (!lignes || !empreinte || empreinte.length !== 1 || !/^[0-9a-f]{32}$/.test(empreinte[0])) {
        throw new Error(`Relevés : sortie illisible pour ${r.id}, requête ${i + 1}`);
      }
      return { lignes, empreinte: empreinte[0] };
    });
    resultat[r.id] = { titre: r.titre, nature: r.nature, intervention: r.intervention, requetes, empreinte: empreinteReleve(requetes.map((q) => q.empreinte)) };
  }
  return resultat;
}

/** Empreinte d'un ensemble de relevés (ordre des identifiants donnés). */
export function empreinteEnsemble(resultat, ids = Object.keys(resultat)) {
  return md5(ids.map((id) => `${id}=${resultat[id]?.empreinte ?? 'absent'}`).join(NL));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [commande, ...reste] = process.argv.slice(2);
  try {
    if (commande === 'local') {
      const r = releverLocal(reste.length ? reste : undefined);
      console.log(JSON.stringify(r, null, 2));
    } else if (commande === 'empreintes' && reste.length) {
      console.log(requeteEmpreintes(reste));
    } else if (commande === 'sql' && reste.length === 1) {
      const r = trouver(reste[0]);
      console.log(r.requetes.length ? r.requetes.join(`${NL}${NL}`) : `${r.id} : ${r.titre}. Lu au tableau de bord, sans requête.`);
    } else {
      console.error('Usage : node devenv/scripts/releves.mjs local [R-02 ...] | sql R-04 | empreintes R-02 R-03 ...');
      process.exit(2);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
