# P0-B-E3-B : autorisations des établissements, reproduction locale (P0-B-24-PRE, 04.12.2026)

Demande : revue de P0-B-E3, partie 3, section D (`P0-B-E3-REVUE-CHATGPT-2026-12-04.md`). Base locale seulement, aucune policy modifiée, aucun essai en production. Test : `devenv/tests/etablissements-consultant.test.mjs` (7 réussis, 3 todo). Le schéma local reproduit l'instantané de production ; la parité de ces policies n'est pas relevée en production dans ce lot.

## Qualification

**P0 démontré en local : un consultant rattaché à une seule maison supprime par l'API REST une maison qui ne lui est pas rattachée, et la cascade efface ses horaires.** Selon la revue, le ticket devient P0 et appelle un correctif ciblé, indépendant de la refonte B3. Aucun correctif n'est appliqué ici.

## Montage

Deux maisons synthétiques, Un et Deux. Un consultant d'essai (`consultant.e3b@essai.test`), rattaché à Un seulement, connecté par le vrai serveur d'authentification local ; chaque geste passe par l'API REST, comme l'écran Paramètres. Deux porte une personne d'essai, un horaire et les groupes du planning posés par le déclencheur de la maison. Tout est retiré à la fin, contrôle à zéro.

## Résultats, point par point

| Point de la revue | Résultat | Preuve |
| --- | --- | --- |
| Lecture de l'autre maison | Permise : fiche complète (nom, adresse, téléphone, email, notes, modules) de Deux et des maisons du semis. Les données de Deux restent fermées : ses horaires sont invisibles (`user_can_access_etab`) | test 6 (constat, décision attendue) et test 3 (légitime) |
| Modification | **Permise** : Deux renommée par le consultant de Un | test todo 8 |
| Suppression | **Permise** : Deux supprimée, une ligne rendue par l'API | test todo 10 |
| Cascades | Fiche, horaire et groupes du planning de Deux effacés (état `1,Maison Deux,1,2` puis `0,,0,0`). En base, 143 tables suivent `etablissements` en `on delete cascade`, dont `shifts`, `absences`, `contrats_travail`, `planning_operations` (journal du moteur), `pointage_codes`, `documents`, `inventaires` ; 4 tables de la Caisse sont en `no action` (`caisse_chaine`, `caisse_clotures`, `caisse_tpe_bouclements`, `caisse_tpe_transactions`) et bloquent la suppression d'une maison qui en porte. Les profils gardent l'identifiant de la maison effacée dans `etablissement_ids` (tableau sans clé étrangère) | test todo 10, relevé `pg_constraint` |
| Accès effectif par REST et fonctions privilégiées | Le chemin est l'API REST sous la RLS : `etabs_write` (ALL, `current_user_role() = 'consultant'`, aucune maison). Aucune fonction du schéma public n'écrit dans `etablissements`. `authenticated` garde `arwdDxtm` sur la table (TRUNCATE compris, sans chemin public démontré : audit TRUNCATE en B2). anon ne lit aucune maison | tests 4 et 5, `pg_class.relacl` |
| Création | Permise : le consultant crée une maison rattachée à personne | test 7 (constat, décision attendue) |
| Contournement | **Le consultant peut se rattacher lui-même à Deux** : `profiles_consultant_all` (ALL, rôle seul) et `profiles_verrou_champs_sensibles` (tout passe pour un consultant) laissent étendre ses propres `etablissement_ids`. Une écriture bornée à `user_can_access_etab` serait donc contournée tant que P0-B-17 n'est pas corrigé | test todo 9 |
| Patron | Ne modifie ni ne supprime aucune maison, même la sienne (écriture réservée au consultant) | test 4 |

## Écran et base

Observé sur le vrai build localpwa V2 (consultant du semis, rattaché à Alpha et Bêta, maison Gamma d'essai ajoutée ; captures hors dépôt, rien supprimé, Annuler cliqué) :
- le sélecteur de maison de la coque ne montre que les maisons du compte (`etablissementService.listForUser` filtre côté client) ;
- **Paramètres liste toutes les maisons rendues par la base** (« Tous les établissements, 3 au total ») avec « Gérer », « Modifier » et « Supprimer l'établissement » pour chacune, Gamma comprise : `listEtablissements` ne filtre pas, `canEdit` ne regarde que le rôle ;
- **la confirmation dit le contraire de la base** : « Les données associées (planning, recettes, inventaires) seront dissociées », alors que la base les efface par la cascade.

## Correctif ciblé proposé (non appliqué)

Deux étages, pour ne pas attendre B3 sur la partie destructrice.

**P0, indépendant de B3 : fermer la suppression.** Aucune suppression d'une maison par `authenticated` ; l'archivage passe par `actif = false`, déjà lu par l'écran. Même un consultant qui se rattache lui-même ne supprime plus rien. Une vraie suppression reste une maintenance relue par Jérémy.

```sql
-- Proposition, non appliquée : 2026XXXX_etablissements_suppression_fermee.sql
begin;
set local lock_timeout = '3s';
drop policy if exists etabs_write on public.etablissements;
create policy etabs_insert on public.etablissements for insert to authenticated
  with check (current_user_role() = 'consultant');                 -- inchangé, décision D-E3B-1
create policy etabs_update on public.etablissements for update to authenticated
  using (current_user_role() = 'consultant')                       -- inchangé à ce stade, voir l'étage P1
  with check (current_user_role() = 'consultant');
-- Aucune policy DELETE : la suppression est refusée à authenticated.
revoke delete on table public.etablissements from authenticated;
commit;
```

Retour arrière : recréer `etabs_write` telle quelle et rendre DELETE, dans une transaction. Compatibilité avec le front en ligne : « Enregistrer » et les interrupteurs de modules passent toujours par `upsert` (INSERT puis UPDATE sur conflit, toutes deux permises au consultant) ; « Supprimer l'établissement » reçoit un refus et affiche « Suppression impossible », sans rien effacer. La migration peut donc partir avant le front. Front ensuite : « Archiver » à la place de « Supprimer », phrase de confirmation exacte.

**P1, avec P0-B-17 et B3 : borner la modification.** `etabs_update` passe à `current_user_role() = 'consultant' and user_can_access_etab(id)` (en `using` et en `with check`), Paramètres liste les seules maisons du compte, et le consultant ne peut plus étendre ses propres maisons (correctif de P0-B-17). Seul, cet étage serait contourné par le rattachement à soi-même (test todo 9).

Tests à adapter avec le correctif : les trois todo de ce fichier deviennent de vrais tests ; `planning-fermeture-suppression.test.mjs` supprime une maison par l'API d'un consultant (ligne 237) et devra passer par l'archivage ou par la maintenance.

## Décisions attendues

| N° | Décision |
| --- | --- |
| D-E3B-1 | Création d'une maison : par tout consultant, rattachée à son auteur par une fonction dédiée, ou réservée à l'administrateur technique (B3) |
| D-E3B-2 | Suppression : fermée à `authenticated` et remplacée par l'archivage (proposé), ou bornée à `user_can_access_etab` |
| D-E3B-3 | Lecture des fiches par un consultant hors de ses maisons : passe-droit gardé (consultant plateforme) ou borné (consultant mandaté), en B3 |
| D-E3B-4 | Ordre avec P0-B-17 : la borne de la modification attend le correctif de `profiles_consultant_all` |
| D-E3B-5 | Relevé de production en lecture seule, sur accord écrit de Jérémy : policies de `etablissements`, nombre de comptes consultant actifs (nombre seul), règles des clés étrangères vers `etablissements` |
