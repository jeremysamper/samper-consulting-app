# P0-B-E3-B-CORRECTIF : suppression des établissements fermée, étage P0 (04.12.2026)

Demande : revue du Lead sur P0-B-24 (`P0-B-24-REVUE-LEAD-2026-12-04.md`, sections 5, 6 et 8), décision D-E3B-2. Branche locale `hi-p0b-e3b`, tirée de `08d6d604`, jamais poussée. Base locale seulement. Aucune lecture distante, aucun essai en production. La migration est écrite et **non appliquée en production**.

## 1. En bref

| Point | Résultat |
| --- | --- |
| Migration | `20261205_etablissements_suppression_fermee.sql` : `etabs_write` (ALL) remplacée par `etabs_insert` et `etabs_update`, à condition inchangée (rôle consultant). Aucune policy DELETE, `revoke delete` à `authenticated`. Lecture inchangée |
| Droits effectifs après la migration | `authenticated` et `anon` sans DELETE, PUBLIC et héritages compris ; `authenticated` garde SELECT, INSERT et UPDATE ; `service_role` et le propriétaire inchangés |
| `etablissements.actif` | A déjà un sens : maison **éteinte pour le public**. Six fonctions publiques de la carte, de la commande par QR et des demandes de chambre la lisent. L'application ne masque pas une maison inactive. **Pas d'archivage dans ce lot** |
| Écran Paramètres | Plus aucun chemin qui supprime une maison. « Supprimer l'établissement » ouvre une phrase de maintenance ; rien n'est effacé, aucune requête ne part. `deleteEtablissement` est retiré du pont |
| Ancien bundle | Vrai V1 installé : sa confirmation part, la base refuse (42501), l'écran affiche « Suppression impossible. Vous n'avez pas le droit de faire cette action. », rien n'est effacé |
| Tests | Le todo de la suppression devient un vrai test, plus trois tests neufs. La borne de la modification et le rattachement à soi-même restent todo (étage P1, D-E3B-4). Neuf tests de la migration et de ses gardes ; cascade par la clé de service dans `planning-fermeture-suppression` ; un test PWA (V1 et V2) |

## 2. Lecteurs de `etablissements.actif` (inventaire avant tout archivage)

Relevé sur la base locale (catalogue des fonctions, vues, policies et tâches pg_cron) et dans le dépôt (`src/`, `supabase/functions/`, `api/`, `supabase/migrations/`, `src/demo/`).

| Lieu | Lecteur | Ce que fait `actif = false` |
| --- | --- | --- |
| Base, fonctions publiques (anon) | `carte_publique`, `carte_compter`, `carte_appeler` | La carte par QR, ses comptages et l'appel du personnel se ferment |
| Base, fonctions publiques (anon) | `commande_qr_carte`, `commande_qr_envoyer` | La commande par QR se ferme |
| Base, fonction publique (anon) | `demandes_qr_chambre_du_jeton` | Les demandes de chambre ne s'ouvrent plus |
| Base, réservation de table en ligne | `table_en_ligne_questions`, `table_en_ligne_plan` | **Ne la lisent pas** : une maison éteinte sert encore ses questions et son plan (constat C2 de P0-B-04, P2, todo dans `anon.test.mjs`) |
| Base, borne de pointage | `borne_etat` | Ne la lit pas |
| Base, policies, vues, pg_cron | aucune | Aucune policy ni vue ne lit `etablissements` ; aucune tâche locale (la vitrine de production lance `vitrine.rattraper()`, qui ne la lit pas) |
| Edge Functions | `spa-mailer` (réservation d'un soin), `notifications`, `connexions`, `pos-sync`, `pos-backfill`, `envoi-documents` | Aucune ne lit l'`actif` d'une maison (leurs `actif` sont ceux des profils, terminaux ou fournisseurs) |
| Routes `api/` | aucune | Aucune ne lit `etablissements` |
| Front, Paramètres | interrupteur « Établissement actif (visible dans l'application) », compteur des actives, badge « Inactif », ligne à demi-opacité | Affichage seulement |
| Front, Chiffrage | `Chiffrage.jsx:350` | Une maison inactive n'est plus proposée comme cible d'une copie |
| Front, coque | `listForUser`, sélecteur de maison, modules | **Ne la lisent pas** : une maison inactive reste visible et utilisable par son équipe |
| Démo | `src/demo/donnees/base.js` (`actif: true`) | Aucun lecteur |

Conclusion : `actif = false` veut déjà dire « maison éteinte pour le public ». Ce n'est pas un masquage : l'équipe garde la maison dans l'application. En faire un archivage détournerait ce sens, et l'écran promettrait un masquage que rien ne fait. Selon la consigne, aucun archivage dans ce lot.

## 3. Migration

`supabase/migrations/20261205_etablissements_suppression_fermee.sql`, et son retour arrière `20261205_etablissements_suppression_fermee.rollback.sql`.

- **Gardes de forme, avant tout changement.** La table existe et la RLS est active. Les policies doivent être dans l'un de deux états :
  - l'état d'avant : `etabs_read` et `etabs_write` telles qu'à l'instantané du 02.12.2026 ;
  - l'état d'après : `etabs_read`, `etabs_insert` et `etabs_update`.
  
  `etabs_read` doit aussi être celle de l'instantané. Sinon : refus nommé `ETABLISSEMENTS_FERMETURE_FORME`, rien n'est fait.
- **Changement.**
  - `drop policy etabs_write` ;
  - `create policy etabs_insert` (INSERT) et `etabs_update` (UPDATE, `using` et `with check`), avec `current_user_role() = 'consultant'` ;
  - `revoke delete on public.etablissements from authenticated`.
- **Garde des droits, après le changement.** `authenticated` et `anon` sans DELETE, par `has_table_privilege`, qui lit les droits effectifs (PUBLIC et rôles hérités compris). `authenticated` doit garder SELECT, INSERT et UPDATE. Sinon la transaction entière est annulée (`ETABLISSEMENTS_FERMETURE_DROITS`). La migration ne révoque rien d'autre.
- **Exécution.** `lock_timeout` de 3 s, une seule transaction, aucune donnée touchée. Rejouable : l'état d'après est reconduit à l'identique.
- **Retour arrière.**
  - Ce qu'il fait : il recrée `etabs_write` et rend DELETE. Policies et `relacl` reviennent octet pour octet à l'état d'avant (comparé sur la base locale).
  - Quand : il rouvre le chemin destructeur. Seulement sur décision écrite de Jérémy, hors service. Jamais pour accompagner un retour arrière du front, qui reste compatible avec la fermeture.

**Contrôles du catalogue local après la migration** (tests en section 5) :

- Le consultant lit toujours toutes les fiches, Deux et le semis compris (D-E3B-3).
- L'upsert de l'écran (`upsert(...).select().single()`, INSERT ON CONFLICT UPDATE) passe et rend la ligne.
- `has_table_privilege` rend faux pour DELETE à `authenticated` et `anon`.
- Aucune entrée PUBLIC ne porte DELETE.
- Appartenances : `authenticated` n'est membre d'aucun rôle ; ses membres sont `postgres`, `authenticator` et `supabase_realtime_admin`.

Restent hors de ce lot : TRUNCATE encore accordé à `authenticated` (audit TRUNCATE en B2), la borne de la modification (étage P1 avec P0-B-17), la création rattachée à son auteur (B3).

**Banc local.** Entrée au manifeste (`20261202100021_app_20261205_etablissements_suppression_fermee.sql`, inspection approuvée, production `non-appliquee`, bloc `livraison` hors chaîne HI). Synchronisation réussie :

- 25 migrations dans l'ordre ;
- 2192 lignes d'écart avec le snapshot, toutes attribuées, dont 5 à cette migration ;
- 0 effet sans trace.

## 4. Écran Paramètres

`src/modules/parametres/Parametres.jsx` et `src/services/legacySupabase.js` :

- `confirmDelete` et l'appel à `deleteEtablissement` sont retirés ; `deleteEtablissement` est retiré du pont. Aucun autre appelant dans `src/` (l'application historique `components/` garde le sien, non modifiée, et reçoit le même refus).
- « Supprimer l'établissement » reste dans « Gérer », sans le style de danger, avec le détail « Se fait en maintenance. Rien n'est effacé ici. ». Il ouvre une fenêtre (même balisage que l'ancienne confirmation, `role="dialog"`, aucun composant neuf) :
  - « La suppression d'un établissement ne se fait pas dans l'application. »
  - « Elle effacerait toutes ses données : planning, contrats, recettes, inventaires, réservations et documents. Cet effacement serait définitif. »
  - « Pour supprimer [nom], adressez la demande à l'administrateur de l'application. Elle se fait en maintenance, après une sauvegarde. »
  - « Rien n'a été effacé. », bouton « Compris ».
- La liste des données vient du catalogue : `shifts`, `absences`, `contrats_travail`, `recettes`, `cartes`, `plats`, `reservations`, `inventaires` et `documents` sont en `on delete cascade` (143 tables en tout ; 4 tables de la Caisse en `no action`).
- Le sous-titre de l'écran disait « Ajoutez, modifiez ou archivez » : « archivez » est retiré, aucun archivage n'existe.
- Le front en ligne et tout ancien bundle affichent déjà un refus propre avant la livraison du nouveau front : la base répond 42501, `messageErreur` le traduit (section 5, test PWA).

## 5. Tests

| Fichier | Contenu | Résultat seul |
| --- | --- | --- |
| `devenv/tests/etablissements-consultant.test.mjs` | Suppression de Deux (non rattachée) refusée 42501, fiche, horaire et groupes intacts (ancien todo 10) ; suppression de sa propre maison refusée ; upsert de l'écran intact ; droits effectifs et liste des policies. Todo 8 (modification de Deux) et todo 9 (rattachement à soi-même) restent todo, raison : étage P1 avec P0-B-17 (D-E3B-4) | 11 réussis, 2 todo, 0 échec |
| idem, sans la migration (retour arrière posé le temps d'un passage, puis migration rejouée) | Les tests neufs échouent : suppressions acceptées, droits, et l'upsert parce que la suppression a effacé Un | 7 réussis, 4 échecs, 2 todo |
| `devenv/tests/etablissements-suppression-garde.test.mjs` (phase schéma) | Rejeu, retour arrière à l'identique, retour rejouable, reprise, aucune donnée touchée ; refus de forme : policy de plus, `etabs_write` différente, `etabs_read` changée ; refus des droits : DELETE à PUBLIC, par un rôle hérité, à anon ; application depuis l'état d'avant | 9 réussis |
| `devenv/tests/planning-fermeture-suppression.test.mjs` (ligne 237) | La maison d'essai n'est plus supprimée par le consultant : son essai est refusé (42501, horaires intacts), puis la clé de service la retire comme une maintenance et la cascade est mesurée, sous a2, sans fermeture et sous a1 | 2 réussis |
| `e2e/pwa/etablissement-suppression-fermee.pwa.mjs` | Vrai V1 installé : refus 42501 affiché, une requête refusée (403), confirmation restée ouverte, rien d'effacé. V2 : phrase de maintenance, aucune requête de suppression, rien d'effacé | 2 réussis, seul, au premier passage ; captures hors dépôt |

Autres suppressions de maison par `authenticated` cherchées dans `devenv/`, `e2e/`, `src/` et les semis : aucune autre. Le test du patron (`etablissements-consultant`, test 4) passe toujours : sa suppression reçoit maintenant un refus au lieu de zéro ligne.

Batterie complète sur `bcaf790b`, deux passages consécutifs sans relance (04.12.2026, de 19 h 57 à 20 h 20), tous les codes à 0 :

| Commande | Passage 1 | Passage 2 |
| --- | --- | --- |
| `lint`, `build`, `build:demo`, `build:localpwa` | 0 | 0 |
| `test:unit` | 1601 réussis, 0 échec | 1601 réussis, 0 échec |
| `db:synchroniser:plan`, `db:synchroniser`, `db:comparer-schema`, `db:reproductibilite` | 0 | 0 |
| `db:inventaire-securite` | 213 fonctions SECURITY DEFINER, 12 exécutables par anon, 97 par authenticated, 0 sans search_path | identique |
| `db:reset:tests` puis `test:rls` | 316 réussis (268 comportement, 48 schéma), 0 échec, 0 ignoré, 22 todo | identique |
| `test:e2e` | 19 réussis | 19 réussis |
| `test:pwa` (générations V0 1603b15e, V1 8070a382, V2 dossier courant) | 20 réussis | 20 réussis |

Écarts avec le relevé de `08d6d604` (test:rls 302, dont 263 comportement et 39 schéma, 23 todo ; pwa 18) : comportement +5, soit quatre tests réels (ancien todo de la suppression, sa propre maison, upsert de l'écran, droits effectifs) et l'entrée du fichier de garde, écrit tout en phase schéma, que la phase comportement compte comme un fichier réussi sans test dedans ; schéma +9 (garde de la migration) ; todo -1 ; pwa +2.

Verrous mortels : aucun 40P01 réel. Les seules mentions dans les sorties sont des titres de tests qui simulent l'erreur (`planning-refus-ecran.pwa.mjs`, test unitaire 1135). Journal du serveur local sur toute la fenêtre de la batterie : 0 « deadlock ».

Relevé des droits effectifs après la batterie (lecture seule, base locale) : sur `etablissements`, anon n'a aucun droit ; authenticated a SELECT, INSERT, UPDATE et TRUNCATE, pas DELETE ; PUBLIC n'a rien ; policies `etabs_insert`, `etabs_read`, `etabs_update` ; ni anon ni authenticated ne sont membres d'un autre rôle. `shifts` est inchangée (authenticated sans DELETE, comme avant ce lot). TRUNCATE reste hors lot (section 3).

## 6. Relevé D-E3B-5, préparé et non exécuté

Lecture seule, sur accord écrit de Jérémy, juste avant DJ-E3B-1. Aucune écriture, aucune donnée nominative (nombre seul pour les comptes).

```sql
-- D-E3B-5 : relevé de production en lecture seule, public.etablissements.
-- 1. Policies (la garde de forme attend etabs_read et etabs_write de l'instantané).
select policyname, cmd, permissive, roles, qual, with_check
  from pg_policies where schemaname = 'public' and tablename = 'etablissements' order by policyname;
-- 2. Droits de la table et droits effectifs.
select relacl, relrowsecurity, relforcerowsecurity, pg_get_userbyid(relowner) as proprietaire
  from pg_class where oid = 'public.etablissements'::regclass;
select r as role, p as droit, has_table_privilege(r, 'public.etablissements', p) as accorde
  from unnest(array['anon', 'authenticated', 'service_role']) r,
       unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p order by 1, 2;
select a.privilege_type from aclexplode((select relacl from pg_class where oid = 'public.etablissements'::regclass)) a
  where a.grantee = 0;                                                    -- droits de PUBLIC
select m.roleid::regrole as role_herite, m.member::regrole as membre
  from pg_auth_members m where m.member in ('authenticated'::regrole, 'anon'::regrole);
-- 3. Comptes consultant actifs : nombre seul.
select count(*) as consultants_actifs from public.profiles where role = 'consultant' and actif is not false;
-- 4. Règles des clés étrangères vers etablissements.
select confdeltype as regle, count(*) from pg_constraint
  where contype = 'f' and confrelid = 'public.etablissements'::regclass group by 1 order by 1;
select conrelid::regclass as table_non_cascade, confdeltype as regle from pg_constraint
  where contype = 'f' and confrelid = 'public.etablissements'::regclass and confdeltype <> 'c' order by 1;
-- 5. Fonctions lues par les policies (empreintes comparées au banc local).
select md5(pg_get_functiondef('public.current_user_role()'::regprocedure)) as current_user_role,
       md5(pg_get_functiondef('public.user_can_access_etab(text)'::regprocedure)) as user_can_access_etab;
-- 6. Déclencheurs de la table, et migration déjà inscrite ou non.
select tgname, pg_get_triggerdef(oid) from pg_trigger where tgrelid = 'public.etablissements'::regclass and not tgisinternal;
select version, name from supabase_migrations.schema_migrations where name ilike '%etablissements_suppression%';
```

Attendu au banc local :

- policies `etabs_read` (consultant ou `user_can_access_etab(id)`) et `etabs_write` (ALL, rôle consultant) ;
- `authenticated=arwdDxtm/postgres` ;
- aucun droit PUBLIC ;
- `authenticated` et `anon` membres d'aucun rôle ;
- 143 clés en cascade et 4 en `no action` (`caisse_chaine`, `caisse_clotures`, `caisse_tpe_bouclements`, `caisse_tpe_transactions`) ;
- empreintes `dc19c688b191dd6bfa429e3e080aa5c4` et `da96824546c58180e5515c8de9c35099` ;
- deux déclencheurs (`etablissements_planning_groupes`, `trg_etablissements_updated`) ;
- migration non inscrite.

Un écart sur les points 1 ou 2 arrête la procédure : la garde de forme refuserait de toute façon. Il faut alors adapter la migration, sans la forcer.

## 7. Procédure de mise en production anticipée de l'étage P0 (DJ-E3B-1), écrite et non exécutée

Hors de la chaîne HI. La migration ne dépend d'aucune autre et n'attend aucun front.

**Avant**
1. Feu vert écrit de Jérémy, fenêtre hors service.
2. Relevé D-E3B-5 (section 6), comparé à l'attendu. Tout écart sur les policies ou les droits arrête la procédure.
3. Sauvegarde du jour présente dans le tableau de bord Supabase, vérifiée par Jérémy. La migration ne touche aucune donnée, mais une suppression faite juste avant ne se rattrape que par elle.
4. Fichier appliqué identique à celui du dépôt, contrôlé par empreinte :
   - sha256 `c14f420e5b7fe82f35e9a5d3182678ed8493e5612983b4abd64c8a3c5ba20f6c` ;
   - blob `e9824cd1`, commit `2bd455d8`.

**Pendant**
5. Appliquer le fichier tel quel : une transaction, `lock_timeout` de 3 s.
   - Délai de verrou dépassé : rien n'est appliqué, réessayer plus tard.
   - Refus nommé (`ETABLISSEMENTS_FERMETURE_FORME` ou `_DROITS`) : rien n'est appliqué, s'arrêter et rapporter.

**Après** (lecture seule)
6. Relire les points 1 et 2 du relevé. Attendu :
   - policies `etabs_insert`, `etabs_read` et `etabs_update`, sans `etabs_write` ;
   - `has_table_privilege('authenticated', …, 'DELETE')` faux ;
   - SELECT, INSERT et UPDATE vrais ;
   - `anon` sans DELETE.
7. Aucun geste d'essai en production : ni suppression d'essai, ni maison d'essai. Le refus d'un ancien bundle et l'enregistrement de l'écran sont prouvés en local (section 5).
8. Les jours suivants, Jérémy suit les journaux de l'API en lecture : un 403 sur `DELETE /rest/v1/etablissements` est une tentative refusée, attendue et sans effet.
9. Le front de ce lot (phrase de maintenance) suit avec la chaîne HI, ou part avec cet étage si Jérémy le décide (D-E3B-9). D'ici là, l'écran en ligne affiche le refus propre.

**Retour arrière**
10. Le fichier `20261205_etablissements_suppression_fermee.rollback.sql`, dans une transaction, rend `etabs_write` et DELETE à l'identique.
    - Il rouvre la suppression destructrice. À n'appliquer que sur décision écrite de Jérémy, hors service, et jamais pour accompagner un Instant Rollback du front : tous les fronts fonctionnent avec la fermeture.
    - Une suppression faite après un retour arrière ne se rattrape que par la sauvegarde.

## 8. Décisions attendues du Lead

| N° | Décision |
| --- | --- |
| D-E3B-6 | Pas d'archivage par `actif` : ce champ veut déjà dire « maison éteinte pour le public » (section 2), et l'application ne masque pas une maison inactive. Un vrai archivage demanderait son propre état (masquage dans la coque, lectures des équipes, réservations), en B3. Proposé : confirmé |
| D-E3B-7 | Écart à la consigne « les trois todo deviennent de vrais tests » : seul le todo de la suppression devient un vrai test. Celui de la modification de Deux (todo 8) ne peut pas passer sans la borne de la modification, qui est hors de ce lot ; il reste todo avec le rattachement à soi-même, et part avec l'étage P1 (D-E3B-4). Trois tests neufs couvrent le reste de l'étage P0 |
| D-E3B-8 | L'interrupteur « Établissement actif (visible dans l'application) » dit faux : une maison inactive reste visible et utilisable. Seuls la carte, la commande par QR et les demandes de chambre se ferment au public, et pas encore la réservation de table (C2). Libellé proposé, non appliqué : « Maison ouverte au public (carte et commande par QR) ». À trancher avec C2 |
| D-E3B-9 | Le front de ce lot part-il avec l'étage P0 anticipé, ou avec la chaîne HI ? Les deux sont sûrs : sans lui, l'écran affiche le refus de la base |

## 9. Décisions réservées à Jérémy

| N° | Décision | Recommandation |
| --- | --- | --- |
| DJ-E3B-1 | Mise en production anticipée de l'étage P0 (section 7) | oui, hors service, relevé D-E3B-5 juste avant |
| D-E3B-5 | Relevé de production en lecture seule (section 6) | oui, avant DJ-E3B-1 |
| DJ-E3B-2 | À qui s'adresse une demande de suppression : la fenêtre dit « l'administrateur de l'application », sans nom | un contact nommé si Jérémy le souhaite |

## 10. Parcours non vérifiés

- Parité de production des policies, des droits et des clés étrangères : relevé D-E3B-5 non exécuté.
- Application réelle de la migration et ses journaux en production.
- Paramètres sur iPad et au téléphone (le parcours PWA tourne dans Chromium de bureau).
- L'application historique (`components/`, développement seulement) : son refus suit le même chemin REST, non rejoué à l'écran.
- La fenêtre de maintenance en anglais et en espagnol (traduction par le moteur du DOM, phrases neuves hors glossaire).
- Réserves maintenues de P0-B-24 (R2), sans lien avec ce lot : import avec la lecture IA, anciens clients V1 contre une base des achats corrigée, écrans des achats rôle par rôle, rejeu de la file I-5 en navigateur, H-1 à H-4, changement d'établissement.
