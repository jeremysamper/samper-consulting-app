# Samper Human Intelligence : audit Phase 0 du dépôt

Date : 2 décembre 2026. Auteur : Lead Software Engineer (Claude Code), pour transmission au Product Architect par le fondateur.
Entrées : `MASTER_SPECIFICATION.md` (v0.1) et `CLAUDE_CODE_HANDOFF.md`, rangés dans ce dossier.
Périmètre : lecture seule. Aucun fichier métier, aucune table, aucune configuration modifiés, rien déployé. Seuls fichiers ajoutés : ce rapport et les deux documents d'entrée.
Annexes A à F (schéma, politiques RLS, alertes de sécurité, risques de régression, dépendances entre lots, environnement de test) ajoutées le même jour à la demande du Product Architect.

Conventions de lecture :
- **Constat** : vu dans le dépôt (référence `fichier:ligne`) ou dans la base de production par une requête en lecture le 02.12.2026 (référence « base »).
- **Hypothèse** : déduction ou estimation non vérifiée. Elle est toujours marquée comme telle.
- Aucune donnée personnelle n'a été lue ni exportée : seuls des noms de colonnes, des politiques, des noms de fonctions et des comptes agrégés par établissement ont été relevés.

---

## 0. Résumé en dix lignes

1. Le Core RH de la spécification existe déjà en grande partie : planning, pointage serveur, borne de pointage, contrats, absences et congés, soldes d'heures, coût du personnel, conformité CCNT et LTr sourcée, échanges de services, boîte « À traiter », vue mobile de l'employé.
2. Ce qui manque pour AutoPilot : disponibilités, compétences, besoins par créneau, versions de planning (brouillon puis publié), journal des corrections de pointage.
3. Talent Hunter n'a aucune base : pas une table, pas un écran. C'est un domaine neuf, et le plus exposé juridiquement.
4. Les données réelles sont très minces. 86 % des horaires et 100 % des contrats appartiennent à l'établissement de démonstration, qui est synthétique. Dans les vraies maisons, on compte 7 horaires pointés et aucun contrat saisi.
5. Kitchen DNA n'a pas de matière première : 2 fiches sur 1047 ont un temps de préparation dans la maison la plus active.
6. Le modèle multi-tenant actuel, c'est l'établissement, plus un rôle « consultant » qui voit tout. Il n'y a pas de niveau « organisation ».
7. La couche IA est déjà indépendante du fournisseur (`ai-proxy`, Anthropic ou OpenAI), mais elle n'a pas de plafond de coût par établissement.
8. Les jobs : `pg_cron` est installé ; `pgmq` (Supabase Queues) et `vector` sont disponibles mais pas installés.
9. Le solveur CP-SAT peut tourner chez un fournisseur déjà en place (fonction Python Vercel), sans nouveau sous-traitant. C'est à prouver par un banc.
10. Conflit de méthode bloquant : le handoff exige des migrations testées hors production, or le projet n'a aucune base de staging (règle du CLAUDE.md). Une décision est nécessaire (ADR-10).

Baseline : lint vert, 1300 tests unitaires verts, build vert en 9,9 s, dépôt inchangé après exécution.

---

## 1. Inventaire factuel

### 1.1 Dépôt et stack (constat)

| Élément | Constat | Référence |
|---|---|---|
| Branche courante | `feat/roles-hotel-droits-gerer`, dernier commit `6787f3aa` | git |
| État | propre hors 10 documents non suivis sous `docs/` (antérieurs à cet audit) | `git status` |
| Front | React 18.3, Vite 5.4, PWA (`vite-plugin-pwa`, `registerType: 'prompt'`) | `package.json`, `vite.config.js:145`, `:162` |
| Dépendances métier | supabase-js 2.45, jsPDF, html2canvas, xlsx, pdfjs-dist, qrcode, lucide-react | `package.json` |
| Tests | `node --test` sur 138 fichiers `*.test.mjs` ; aucun framework E2E (ni Playwright, ni Cypress) | `package.json` script `test:unit` |
| Lint | eslint plus cinq contrôles maison (bordures, glossaires, couleurs de capture, couleurs sur fond, couverture de la démo) | `package.json` script `lint` |
| Démo publique | vraie app sur un faux Supabase (`src/demo/fauxSupabase.js`, `postgrest.js`, `rpc.js`) ; `lint:demo` échoue si une table appelée n'y est pas servie | `scripts/check-demo-coverage.mjs:1` |
| Bancs | pages de vérification hors app sous `__harness__/` | dossier |
| Hébergement | Vercel (front, routes `api/`, 3 crons) | `vercel.json:116-128` |
| Base | Supabase, projet unique de production, Postgres 17, région eu-central-1 | base |
| Migrations | 263 fichiers dans `supabase/migrations/`, dont des `.rollback.sql` pour les plus récentes | dossier |
| Edge Functions | 19 dans le dépôt (dont `ai-proxy`, `create-user`, `update-user`, `delete-user`, `notifications`, `envoi-documents`, `pos-*`, `print-agent`) | `supabase/functions/` |
| Routes Vercel | `api/meteo.ts`, `api/spa-oauth.ts`, `api/spa-desinscription.ts`, `api/cron/*` | `api/` |
| Config Supabase locale | absente (`supabase/config.toml` introuvable) : pas de pile locale prête | dossier |

### 1.2 Navigation, rôles et droits (constat)

- Pas de routeur : une page est une chaîne, rendue par un `switch` dans `src/modules/LegacyModuleHost.jsx` (cas `planning` à la ligne 219).
- 11 rôles avec droits par défaut : consultant, patron, resp_cuisine, cuisinier, serveur, hote, praticien_spa, receptionniste, gouvernante, femme_de_chambre, technicien (`src/modules/moduleConfig.js:28-55`).
- Droit de gestion du planning par défaut : consultant, patron, resp_cuisine, gouvernante (`moduleConfig.js:76`). La page `pointage` est rattachée au droit `planning` (`moduleConfig.js:397`).
- En base, la gestion passe par `user_peut_gerer(module, rôles_par_défaut)`. Ordre de résolution : consultant toujours autorisé, puis surcharge personnelle (`permissions_utilisateurs`), puis droit du rôle (`permissions`), puis liste par défaut (base, définition de la fonction).
- L'accès à un établissement passe par `user_can_access_etab(etab)` : l'établissement doit figurer dans `profiles.etablissement_ids`, et un compte `actif = false` est refusé (base).
- **Un rôle par personne, pas par établissement** : `profiles.role` est unique alors que `etablissement_ids` est un tableau (base, colonnes de `profiles`).

### 1.3 Modules RH et opérationnels existants (constat)

| Domaine de la spec | Ce qui existe | Références |
|---|---|---|
| Planning manuel | grille, glisser-déposer, modèles d'horaires, duplication, masques, groupes et postes, saisie rapide, export PDF et XLSX | `src/modules/planning/Planning.jsx` (2554 lignes), `planningModeles.js`, `planningDuplication.js`, `planningExport.js:4`, `:132` |
| Conformité légale | contrôle CCNT et LTr à l'écran et avant enregistrement, seuils sourcés et datés (relevés le 18.11.2026) | `src/modules/planning/conformiteCcnt.js:8-15`, `:46-55` |
| Pointage | RPC serveur à l'heure de Zurich (`pointer_arrivee`, `pointer_depart`, `pointer_hors_planning`, `pointer_offline`), file hors ligne idempotente, clôture d'office des départs oubliés | base ; `src/modules/planning/pointageRegles.js:39`, `:45` |
| Pointeuse tablette | borne à jeton haché, codes personnels, révocation (`borne_declarer`, `borne_revoquer`, `pointer_borne`) | `src/modules/planning/borne/` ; base |
| Contrats | `contrats_travail` (taux, heures par semaine, jours de vacances, début, fin) | base ; `src/modules/planning/contratsService.js` |
| Absences et congés | `absences` (motif, statut `demande` ou `acceptee`), demandes de congé par l'employé | base ; `demandesConge.js`, `MesConges.jsx` |
| Soldes d'heures | solde par personne et période, motifs crédités (congé, vacances, formation, férié) | `src/modules/planning/soldesHeures.js:27`, `:122` |
| Coût du personnel | taux horaire depuis `salaires_estimes` ou le contrat, charges sociales de la Comptabilité (16 % par défaut) | `src/modules/planning/coutPersonnel.js:10-23` |
| Rescue (amorce) | échanges de services entre employés, repris par un collègue, décidés par le gestionnaire (`echange_proposer`, `echange_reprendre`, `echange_decider`) | `src/modules/planning/echanges.js:2-4` ; base |
| Zero Admin (amorce) | carte « À traiter » : demandes de congé et échanges en attente de décision | `src/modules/planning/ATraiter.jsx:2-6` |
| Mobile salarié | « Mon planning », « Mes congés », pointage | `MonPlanning.jsx`, `MesConges.jsx` |
| Prévision d'activité | couverts prévus par service : moyenne sur 8 semaines, effet météo testé statistiquement (Welch) | `src/modules/previsions/previsionCouverts.js:6-8`, `:34`, `:37-43` |
| SOP et Academy (amorce) | SOP par rôle désigné, rappels, exécutions cochées par étape | base (`sops`, `sop_executions`, `sop_step_states`) ; `src/modules/sop/` |
| Mise en route | étapes de démarrage d'un établissement | `src/modules/demarrage/` ; base `demarrage_etapes` |
| Audit | `journal_activite` (avant et après en jsonb), lisible par consultant et patron | base ; `supabase/migrations/20261015_journal_activite.sql:53-57` |
| Mesure du temps gagné | table `temps_gagne` et barème par geste, tableau de bord du patron | `src/services/tempsGagne.js:4-6`, `tempsGagneBareme.js` |
| Messagerie et notifications | canaux d'équipe, messages privés, push | base (`canaux_messages`, `private_messages`, `push_abonnements`) ; Edge Function `notifications` |
| Comptes | création, mise à jour et suppression côté serveur | Edge Functions `create-user`, `update-user`, `delete-user` |
| Gamification | points, boutique, classement | `src/modules/points/classement.js` ; base `points_*` |
| Opérations | Caisse native, KDS (Lightspeed), recettes et fiches, réservations, MEP, HACCP | `src/modules/caisse`, `kds`, `recettes`, `previsions`, `mep`, `haccp` |

### 1.4 Données réellement disponibles (constat, base, comptes exacts par établissement)

| Établissement | Nature | Horaires | dont pointés | Contrats | Absences | Profils actifs | Réservations | Tickets caisse | Commandes KDS | Fiches avec temps / total |
|---|---|---|---|---|---|---|---|---|---|---|
| Démo | **synthétique** (vitrine semée et avancée chaque jour par `pg_cron`) | 1445 (19.08 au 12.12.2026) | 1306 | 10 | 4 | 14 | 1317 | 1230 | 13 | 27 / 1193 |
| Woodland Village | réel, brasserie | 201 (03.06 au 01.12.2026) | **7** | **0** | 2 | 16 | 375 | 55 | 15 | **2 / 1047** |
| Le Rucher d'Evolène | réel, hôtel | 22 (27.07 au 10.08.2026) | 0 | 0 | 0 | 10 | 11 | 17 | 16 | 7 / 212 |
| Hôtel Panorama | réel | 13 | 0 | 0 | 0 | 3 | 1 | 1 | 1 | 9 / 126 |
| 4 autres maisons | réelles, vides en RH | 0 | 0 | 0 | 0 | 2 ou 3 | 0 | 0 | 0 | 0 |

Autres constats sur les données :
- Tous les horaires ont `statut = 'confirmé'` : aucun brouillon, aucune publication (base, 1681 lignes).
- Types d'horaire : `midi` 703, `soir` 682, `simple` 296 (base).
- Aucune table de candidat, de mission, de compétence, de disponibilité ou de besoin par créneau (base, liste complète des tables publiques).
- Les données de caisse portent l'auteur de chaque geste (`caisse_lignes.envoye_par`, `remise_par`), et les données KDS aussi (`kds_order_items.bumped_by`). Les horodatages `envoye_at`, `annonce_at`, `pret_at` permettraient de mesurer des temps par poste (base, colonnes).
- `recettes` porte `temps_preparation`, `temps_cuisson`, `temps_total` et un `complexity_score`, presque jamais remplis dans les vraies maisons (base).

**Conséquence (hypothèse forte)** : aucun moteur ne peut être calibré sur des données réelles aujourd'hui. Les phases P2 et P4 doivent partir de données synthétiques (la démo s'y prête), et le pilote P5 doit d'abord créer les données de base (contrats, disponibilités, pointages réguliers, temps standards).

---

## 2. Architecture actuelle (constat)

```
Navigateur (React, PWA, styles en ligne, traduction du DOM)
  ├─ pages par chaîne → LegacyModuleHost (lazy) → modules métier
  ├─ pont legacy SB (window.SB) et dbService → supabase-js (clé anon + JWT)
  └─ démo : même app sur fauxSupabase (src/demo)

Supabase (production unique, eu-central-1)
  ├─ Postgres 17, RLS active sur toutes les tables publiques
  ├─ fonctions SECURITY DEFINER avec search_path fixé (pointage, échanges, borne, caisse…)
  ├─ pg_cron (3 jobs), pg_net, vault, pgcrypto
  ├─ Storage : documents (privé), messages-vocaux (privé), haccp-photos, recette-photos, site-medias (publics)
  └─ Edge Functions Deno (ai-proxy, comptes, notifications, envois Brevo, POS…)

Vercel
  ├─ front statique et routes api/ (TypeScript)
  └─ crons : pos-sync (4 h), alerts-evaluator (horaire), spa-anniversaires (7 h et 11 h)
```

Points d'architecture qui comptent pour le projet :
- **Tenant = établissement** (`etablissement_id` en `text` sur chaque table). Pas d'organisation ni de groupe d'établissements en base (constat).
- **Consultant = super-administrateur transversal** : la politique `profiles_consultant_all` lui donne tous les droits sur tous les profils, et `user_peut_gerer` lui renvoie toujours vrai (constat, base). C'est cohérent avec le modèle « cabinet de conseil ». Pour un SaaS vendu à des inconnus, ce n'est pas suffisant (§7).
- **Identifiants** : `profiles.id` et la plupart des clés primaires sont en `text` ; en SQL, toujours comparer avec `auth.uid()::text` (constat, définitions des fonctions).
- **Temps** : les horaires sont stockés en date locale plus heure murale sans fuseau (`shifts.date date`, `debut`/`fin`/`pointage_*` en `time without time zone`). Le pointage écrit l'heure de Zurich côté serveur (constat, `pointer_arrivee`). Une fin avant le début vaut passage de minuit : on ajoute 1440 minutes (`src/modules/planning/dureeHoraire.js:25-31`). **Le changement d'heure n'est pas traité** : une nuit de 22 h à 6 h la nuit du changement compte une heure de trop ou de moins (constat sur le code ; impact réel non mesuré).
- **IA** : un seul point d'entrée serveur, `ai-proxy`, qui choisit le fournisseur par variable d'environnement (`supabase/functions/ai-proxy/index.ts:28-29`). Liste de rôles autorisés par tâche (`:462-490`), plafond de jetons par tâche (`:442-447`). **Aucun plafond de coût ni quota par établissement** (constat : aucune occurrence de quota ou de limite de débit dans le fichier).
- **Audit** : `journal_activite_log` ne couvre que `recettes`, `produits`, `pertes`, `inventaires` (`20261015_journal_activite.sql:53-57`) et les bons cadeaux. **Ni `shifts`, ni `contrats_travail`, ni `absences`, ni `salaires_estimes` ne sont journalisés** : une heure de pointage corrigée ne laisse pas de trace (constat, déclencheurs de `shifts` relevés en base).
- **Déploiement** : chaque push sur `main` part en production ; aucune base de staging ; migrations en expand/contract (CLAUDE.md, « Deployment safety »).

---

## 3. Gaps entre la spécification et l'existant

| Domaine | Couverture | Ce qui manque | Effort relatif |
|---|---|---|---|
| Core RH : collaborateurs | partielle | personnes sans compte (extras, apprentis sans accès) ; rôle par établissement | moyen, à décider |
| Core RH : contrats | bonne | historique et avenants (un contrat est écrasé en place ? hypothèse à vérifier) | faible |
| Core RH : disponibilités | **absente** | table, saisie mobile, lecture par le planning et le solveur | moyen |
| Core RH : compétences | **absente** (seulement `profiles.poste` en texte et des groupes de planning) | référentiel, niveaux, preuves, validation | moyen |
| Core RH : absences | bonne | types configurables, pièces jointes (certificat) | faible |
| Core RH : pointage | bonne | historique brut des pointages et corrections journalisées | faible |
| Core RH : exports prépaie | **absente** (exports PDF et XLSX du planning seulement) | format fiduciaire ou logiciel de paie à choisir | moyen |
| AutoPilot | **absente** | besoins par créneau, versions, solveur, explication des contraintes | élevé |
| Rescue | amorce (échanges) | créneau vacant ouvert à des volontaires, acceptation concurrente sûre | moyen |
| Talent Hunter | **absente** | tout | élevé, et conditionné au juridique |
| Skills Graph et Academy | amorce (SOP) | lien compétence vers poste, recette, équipement, SOP ; parcours | moyen à élevé |
| Kitchen DNA | **pas de données** | temps standards actifs par recette, saisie guidée, agrégation par poste | élevé (données d'abord) |
| Live | amorce (KDS, caisse) | agrégats collectifs par poste ; garde-fou contre la notation individuelle | moyen |
| Profit | bonne amorce (coût du personnel) | rapprochement réel/prévu, clôture de période | moyen |
| Companion et Zero Admin | amorce (« À traiter ») | autres exceptions (pointages oubliés, violations, créneaux vacants), langage naturel avec prévisualisation | moyen puis élevé |
| Digital Twin | absente | scénarios agrégés, intervalles d'incertitude | élevé, en dernier |
| Jobs persistants | partielle (pg_cron, crons Vercel, file `print_jobs`) | file avec reprise bornée, file morte, déduplication, quotas | moyen |
| Audit RH | **absente** sur les tables RH | brancher le déclencheur existant | faible |
| Plafond de coût IA | **absente** | quota par établissement dans `ai-proxy` | faible |
| E2E | **absente** | framework ou banc reproductible | moyen |
| Environnement hors production | **absente** | voir ADR-10 | à décider |

---

## 4. Décisions d'architecture proposées (ADR)

Chaque ADR est une proposition. Le choix final revient au fondateur. Les coûts sont des hypothèses (§9).

### ADR-01 : solveur de planning
- **Options**
  - A. Heuristique déterministe en JavaScript (glouton puis recherche locale), dans le front ou une Edge Function. Aucun nouveau composant. Qualité non garantie sur les cas difficiles.
  - B. OR-Tools CP-SAT dans une **fonction Python Vercel** (`api/`). Fournisseur déjà en place, pas de nouveau sous-traitant. Limites de taille du paquet et de durée d'exécution à vérifier (hypothèse : le paquet OR-Tools tient dans la limite ; à prouver).
  - C. Service Python dédié chez un autre hébergeur. Écarté par la règle maison « pas de nouveau sous-traitant » sauf avis contraire du fondateur.
- **Proposition** : B derrière un contrat d'entrée et de sortie JSON stable (`generate-schedule`), avec A comme repli pour les petits problèmes. **Le validateur reste unique** : la sortie du solveur passe par `conformiteCcnt.js`, qui tranche. Le solveur propose, le validateur existant décide de la conformité.
- **Risque principal** : les règles sont écrites deux fois (contraintes Python et validateur JS) et peuvent diverger. Parade : catalogue de règles en données versionnées, lu par les deux (ADR-09), et tests croisés sur les mêmes cas.
- **Décision finale** : après le banc P2-03 (temps, couverture, violations, sur données synthétiques de 8, 20 et 40 personnes).

### ADR-02 : jobs et automatisations
- **Existant** : `pg_cron` installé (3 jobs : `appels-balayage`, `caisse-purge-tests`, `vitrine-demo-rattraper`), crons Vercel, modèle de file maison `print_jobs`.
- **Proposition** : installer `pgmq` (Supabase Queues) seulement quand le premier job long arrive (génération de planning en P2, extraction de CV en P3). Un worker Edge Function lit la file. Visibilité temporisée, reprise bornée, archive en guise de file morte, clé d'idempotence par job, quota par établissement. Une table `jobs` d'état visible par l'interface.
- **P1 n'a besoin d'aucune file.**

### ADR-03 : IA
- **Proposition** : réutiliser `ai-proxy` (déjà indépendant du fournisseur). Ajouter des tâches à sortie JSON validée par schéma, avec citations des passages et abstention en cas d'ambiguïté. Aucun accès SQL, aucun outil d'envoi. Ajouter un **quota mensuel par établissement** avant toute tâche de recrutement.
- **Gouvernance existante** : l'IA est réservée au consultant, avec quatre usages ouverts aux équipes (décision antérieure du fondateur). L'extraction de CV serait un nouvel usage ouvert : décision du fondateur requise.
- **pgvector** : disponible, non installé. Inutile avant P4. La recherche plein texte de Postgres suffit d'abord pour les SOP.

### ADR-04 : stockage
- **Existant** : bucket privé `documents`, chemins `<etablissementId>/<horodatage>-<nom>`, URL signées d'une heure (CLAUDE.md, section « PDF and file exports »).
- **Proposition** : un **bucket privé distinct `candidatures`**, avec des politiques séparées de celles des documents d'équipe. Suppression des fichiers et des données dérivées par un job de rétention. Jamais de document RH dans un bucket public (`haccp-photos`, `recette-photos` et `site-medias` le sont).

### ADR-05 : intégrations
- **Existant** : Lightspeed (`pos-*`), Brevo (`envoi-documents`), push, MétéoSuisse (`api/meteo.ts`).
- **Proposition P3** : import manuel (PDF, CSV) et formulaire carrière public, sur le modèle déjà éprouvé de la réservation en ligne (page publique, RPC anonyme gardée, limite de débit). Aucun connecteur de job board avant un accord écrit. Aucun scraping.

### ADR-06 : isolation multi-tenant
- **Existant** : tenant = établissement, helpers `user_can_access_etab` et `user_peut_gerer`, consultant transversal.
- **Proposition** : garder l'établissement comme tenant en P1 et P2. Ajouter une table `organisations` seulement si un client multi-sites le demande (question Q1). Les candidats ne vont jamais dans `profiles` : un domaine séparé, avec ses propres politiques, et aucune jointure ouverte vers l'équipe. Avant toute ouverture à des clients inconnus : un lot de sécurité dédié (§7).

### ADR-07 : temps, fuseau et changement d'heure
- **Proposition** : garder le modèle actuel en heure murale (le droit du travail se lit en heure locale), mais calculer les durées via des horodatages Europe/Zurich réels. Tests sur les nuits du 28.03.2027 et du 31.10.2027. Aucune migration pour cette correction.

### ADR-08 : versions de planning
- **Proposition** : table `planning_versions` (brouillon, publiée, archivée), colonne `shifts.version_id` nullable (expand seulement). Publication par une fonction transactionnelle avec verrou optimiste (numéro de version attendu). Sans version, le comportement actuel reste identique.

### ADR-09 : catalogue de règles légales
- **Existant** : seuils dans le code, chacun avec sa source et sa date (`conformiteCcnt.js:46-55`). C'est déjà mieux que la moyenne.
- **Proposition** : déplacer ces seuils dans un fichier de règles versionné du dépôt (version, date de relevé, source par seuil), lu par le validateur et par le solveur. Validation par un spécialiste avant chaque nouvelle version. Une table en base seulement si les règles doivent varier par client.

### ADR-10 : environnement hors production (bloquant)
- **Conflit** : le handoff exige « migration testée sur environnement non production ». Le CLAUDE.md constate qu'il n'en existe aucun.
- **Options** : (a) branche Supabase (coût horaire par branche, à relever sur la grille du jour) ; (b) pile Supabase locale par le CLI et Docker (rien de configuré aujourd'hui) ; (c) essai à blanc en transaction annulée sur la production (`begin` puis `rollback`, pratique déjà utilisée), plus la démo `src/demo` pour le front.
- **Proposition** : (c) pour les migrations additives de P1 ; (a) pour les migrations à risque (P3, données de candidats) et pour les tests inter-tenant avec de vrais rôles. Décision du fondateur requise.

---

## 5. Backlog P0 à P5

Règles communes à chaque ticket : branche dédiée et preview Vercel, migration additive avec son `.rollback.sql`, données de démo mises à jour (sinon `lint:demo` échoue), libellés ajoutés aux cinq glossaires, `npm run lint`, `npm run test:unit` et `npm run build` verts, rapport au format du handoff.

### P0 : audit (ce rapport)
| Ticket | Contenu | Critère d'acceptation |
|---|---|---|
| P0-01 | Validation des ADR 01 à 10 par le fondateur | chaque ADR marquée acceptée, modifiée ou refusée |
| P0-02 | Réponses aux questions bloquantes (§10) | Q1 à Q6 tranchées |
| P0-03 | Lot sécurité préalable : revue des fonctions SECURITY DEFINER signalées (§7), personas de test (chaque rôle, compte désactivé, compte sans profil, compte sans établissement) | rapport signé, aucune ouverture non expliquée |

### P1 : core
| Ticket | Contenu | Fichiers | Critère d'acceptation |
|---|---|---|---|
| P1-01 | Journal des tables RH : brancher `journal_activite_log` sur `shifts`, `contrats_travail`, `absences`, `salaires_estimes` | migration neuve et rollback | une correction de pointage apparaît dans Journal avec l'avant et l'après ; rollback = suppression des déclencheurs |
| P1-02 | Durées justes la nuit du changement d'heure | `dureeHoraire.js`, appelants dans `soldesHeures.js`, `coutPersonnel.js` | tests unitaires sur 28.03.2027 et 31.10.2027 ; les 1300 tests existants restent verts |
| P1-03 | Catalogue de règles versionné (ADR-09) | fichier de règles neuf, `conformiteCcnt.js` | `conformiteCcnt.test.mjs` vert sans changer un seul résultat |
| P1-04 | Référentiel de compétences minimal par établissement | migration (`competences`, `competences_personnes`), écran dans la fiche personne | gestionnaire du planning écrit, l'employé lit les siennes ; tests RLS par persona |
| P1-05 | Disponibilités (récurrentes et ponctuelles) | migration, `MonPlanning.jsx`, lecture dans `Planning.jsx` | l'employé saisit les siennes ; le planning affiche un conflit sans bloquer |
| P1-06 | Versions de planning (ADR-08) | migration, fonction de publication, `Planning.jsx` | publier une semaine crée une version ; deux publications concurrentes : une seule réussit ; sans version, l'écran actuel est inchangé |
| P1-07 | Besoins par créneau saisis à la main, couverts prévus affichés en lecture | migration, écran de réglage | écart besoin/affecté visible par créneau et par poste |
| P1-08 | Export prépaie CSV | `planningExport.js` | format validé par la fiduciaire du pilote (Q4) ; totaux égaux à `soldesHeures` à l'arrondi près, règle d'arrondi écrite |
| P1-09 | Personnes planifiables sans compte | à décider (Q3) | ticket conditionnel |
| P1-10 | Tests inter-tenant automatisés des tables neuves | scripts SQL en transaction annulée avec `request.jwt.claims` | chaque persona tente lecture et écriture hors de son établissement : refus vérifié |

### P2 : automatisation
| Ticket | Contenu | Critère d'acceptation |
|---|---|---|
| P2-01 | Générateur de données synthétiques (8, 20, 40 personnes) sur `src/demo` | jeux reproductibles par graine, sans donnée réelle |
| P2-02 | Prototype CP-SAT en fonction Python Vercel, sur une branche et sa preview | sortie JSON : statut (optimal, faisable, impossible), violations, métriques, temps de calcul |
| P2-03 | Banc heuristique JS contre CP-SAT | tableau temps, couverture, violations ; décision ADR-01 écrite |
| P2-04 | Rescue : créneau vacant ouvert aux volontaires (extension de `echanges_horaires`) | deux acceptations simultanées : une seule gagne ; repos et compétence vérifiés en base ; le gestionnaire valide |
| P2-05 | File `pgmq` et worker (ADR-02) | reprise bornée, file morte, annulation, déduplication testées |
| P2-06 | « À traiter » étendu : pointages oubliés, violations CCNT, créneaux vacants | une carte par exception, chaque action confirmée |
| P2-07 | Coût d'un brouillon (réutilise `coutPersonnel.js`) | écart avec le coût réel affiché sur une semaine close |

### P3 : talent (après l'avis juridique, §8)
| Ticket | Contenu | Critère d'acceptation |
|---|---|---|
| P3-01 | Missions et grilles de critères versionnées, sans score global | aucune liste triable par score ; chaque critère a un identifiant, une définition, une preuve attendue, un statut |
| P3-02 | Formulaire carrière public et information LPD | consentement au vivier distinct et facultatif ; accessible au clavier |
| P3-03 | Bucket privé `candidatures` et import sécurisé | types et tailles bornés ; URL signées courtes ; aucune lecture par l'équipe hors recruteurs désignés |
| P3-04 | Extraction de faits avec citations (`ai-proxy`) | corpus synthétique FR, DE, EN ; abstention sur l'ambigu ; tests d'injection et de document piégé ; quota par établissement |
| P3-05 | Entretiens structurés | grilles, observations, désaccords et corrections conservés |
| P3-06 | Rétention, accès, rectification, retrait | job de suppression testé, données dérivées comprises |
| P3-07 | Décision humaine motivée puis onboarding (`create-user`) | aucun refus automatique ; décision tracée |

### P4 : intelligence
| Ticket | Contenu | Prérequis |
|---|---|---|
| P4-01 | Kitchen DNA : saisie guidée des temps actifs par recette et par poste | temps standards renseignés sur les fiches de la carte du pilote |
| P4-02 | Charge par poste et par créneau, à partir des ventes prévues | P4-01 ; agrégats collectifs seulement |
| P4-03 | Besoins en heures par poste, à partir de `previsionCouverts.js` | historique réel suffisant |
| P4-04 | Academy : parcours par compétence, à partir des SOP | P1-04 |
| P4-05 | Digital Twin : scénarios agrégés avec intervalles | P4-02, P4-03 |

### P5 : pilote
| Ticket | Contenu |
|---|---|
| P5-01 | Mesure avant : 4 semaines, chronométrage des tâches et `temps_gagne` |
| P5-02 | Saisie des données de base du pilote (contrats, compétences, disponibilités, temps standards) |
| P5-03 | Pilote sur un établissement, données synthétiques puis données autorisées |
| P5-04 | Revue de sécurité et revue juridique ; bilan avant/après ; décision d'élargir |

---

## 6. Modèle de données adapté

Principe : réutiliser l'existant, garder les conventions du dépôt (snake_case, `etablissement_id text`, `auth.uid()::text`, RLS par `user_can_access_etab` et `user_peut_gerer`), migrations additives.

| Entité de la spec | Existant | Proposition |
|---|---|---|
| organizations | absent | aucune en P1 (ADR-06, Q1) |
| locations | `etablissements` (avec `timezone`, `ccnt_heures_semaine`, `modules_actifs`) | réutiliser |
| memberships | `profiles.etablissement_ids` et `profiles.role` | réutiliser ; rôle par site seulement si Q2 le demande |
| employees | `profiles` (comptes) | réutiliser ; personnes sans compte selon Q3 |
| contracts | `contrats_travail` | réutiliser ; avenants plus tard |
| skill_definitions, employee_skills | absent | `competences`, `competences_personnes` (niveau, preuve, validé par, date) |
| availability | absent | `disponibilites` (récurrence hebdomadaire ou dates, préférence ou indisponibilité) |
| absences | `absences` | réutiliser |
| shift_requirements | absent (`planning_modeles` = modèles d'horaires, `previsions_jour` = couverts) | `besoins_creneaux` (jour, créneau, poste, effectif minimum et cible) |
| shifts | `shifts` | réutiliser ; ajouter `version_id` nullable |
| schedule_versions | absent | `planning_versions` |
| punches, punch_adjustments | colonnes `pointage_*` de `shifts`, file `pointages_offline` | garder ; corrections tracées par P1-01 |
| pay_periods | absent (périodes calculées par `soldesHeures.js`) | `periodes_paie` (ouverte, close) en même temps que l'export P1-08 |
| rule_sets | constantes sourcées dans `conformiteCcnt.js` | fichier versionné (ADR-09) |
| recruiting_missions … retention_policies | absent | domaine `recrutement_*` séparé, P3 seulement |
| training_modules, training_assignments | `sops`, `sop_executions` | réutiliser les SOP comme modules ; affectations en P4 |
| integration_connections | `pos_connections`, `connexions_brevo` | réutiliser le modèle |
| jobs, outbox_events | `print_jobs` (modèle) | `pgmq` plus une table `jobs` (ADR-02) |
| audit_events | `journal_activite` | réutiliser, étendre aux tables RH (P1-01) |
| communications | envois Brevo, push, messagerie | réutiliser |

---

## 7. Sécurité

### 7.1 Ce qui est solide (constat)
- RLS active sur toutes les tables publiques (base). Les 17 tables sans politique sont fermées par défaut et ne s'atteignent que par des fonctions (avis INFO du conseiller Supabase).
- Les helpers de garde lisent `actif` : un compte désactivé perd l'accès en base, pas seulement à l'écran (`current_user_role`, `user_can_access_etab`).
- Les fonctions SECURITY DEFINER fixent leur `search_path` (définitions relevées).
- Le pointage prend l'heure du serveur, jamais celle du client (`pointer_arrivee`).
- La borne stocke une empreinte de son jeton, pas le jeton (`bornes_pointage.jeton_empreinte`).
- Les salaires (`salaires_estimes`) sont séparés des contrats et réservés au consultant et au patron (politiques relevées).

### 7.2 Points à traiter (constat, non qualifiés comme failles par cet audit)
- Le conseiller Supabase signale 9 fonctions SECURITY DEFINER exécutables par `anon` (borne, commande et demande par QR) et 83 par `authenticated`. Ce sont probablement des portes voulues, gardées dans le corps des fonctions (hypothèse). À revoir une à une dans P0-03 avant d'en ajouter.
- Le consultant est super-administrateur transversal. Pour un SaaS commercialisé, il faut séparer l'administration de la plateforme des données des clients, et le documenter comme sous-traitance LPD.
- `profiles` est lisible par toute l'équipe d'un même établissement (`profiles_read`). Aucune donnée RH sensible ne doit y être ajoutée.
- `shifts` est lisible par toute l'équipe, pointages compris (`shifts_select`). Normal pour un planning d'équipe ; à garder en tête pour les futurs champs (motif d'absence, par exemple).
- Les contrats sont lisibles par les gestionnaires du planning, donc par le responsable de cuisine par défaut. À confirmer comme voulu.
- Aucun journal sur les tables RH (P1-01).
- Aucun quota de coût IA par établissement (ADR-03).
- Les données de caisse et de KDS portent l'auteur de chaque geste. Live et Kitchen DNA ne doivent en tirer que des agrégats collectifs (§8).

### 7.3 Règles pour les tickets à venir
Candidats séparés de l'équipe ; documents en bucket privé ; aucune clé de service dans le navigateur ; entrées IA traitées comme non fiables ; écriture sensible = permission en base, puis confirmation à l'écran ; tests par persona, y compris les trois états de compte.

---

## 8. Exigences juridiques à faire valider avant activation

À faire valider par un juriste suisse, puis par un spécialiste de la CCNT. Rien n'est affirmé ici comme conforme.

| Sujet | Pourquoi c'est bloquant | Phase concernée |
|---|---|---|
| Placement privé (LSE) | si Samper met régulièrement en relation employeurs et candidats contre rémunération, une autorisation peut être nécessaire | P3, modèle commercial |
| LPD et art. 328b CO | le traitement des données d'un candidat ou d'un employé est limité à ce qui sert l'aptitude au poste ou l'exécution du contrat : minimisation, information, durée de conservation, sous-traitants (Supabase, Vercel, fournisseur IA), transferts, analyse d'impact | P1 à P3 |
| Surveillance des travailleurs (OLT 3, art. 26) | un système qui surveille le comportement individuel est interdit ; vise Live, Kitchen DNA, et à vérifier pour le classement existant du module Points | P2, P4, existant |
| Enregistrement du temps de travail (LTr, OLT 1) | durée de conservation des relevés, forme des corrections : touche P1-01 et l'export | P1 |
| CCNT et LTr | catalogue de règles validé et daté par un spécialiste avant que le solveur l'applique | P1-03, P2 |
| AI Act (si marché UE) | l'annexe III vise le recrutement, et aussi l'attribution de tâches et le suivi des travailleurs : AutoPilot pourrait être concerné, pas seulement Talent Hunter | P2, P3 |
| Conditions des plateformes | LinkedIn, Hosco, Indeed, jobs.ch : accès non confirmé, accord écrit requis | P3 |

---

## 9. Matrice de tests, coûts et effort

### 9.1 Matrice de tests
| Domaine | Unitaires (`node --test`) | Base (SQL en transaction annulée, personas) | Navigateur (preview, banc, démo) | Concurrence | Temps |
|---|---|---|---|---|---|
| Journal RH | | déclencheur écrit avant/après | écran Journal | | |
| Durées et DST | nuits du 28.03 et du 31.10.2027, passage de minuit | | | | oui |
| Règles CCNT | résultats identiques avant/après extraction | | | | |
| Compétences, disponibilités | logique de conflit | lecture/écriture par persona, inter-tenant | saisie mobile | | |
| Versions | | publication transactionnelle | publication, retour arrière | deux publications | |
| Rescue | | repos et compétence vérifiés en base | parcours volontaire | deux acceptations | |
| Solveur | contrat JSON, cas impossible | | brouillon affiché | | services de nuit, DST |
| Jobs | | reprise, file morte, déduplication | état visible | double dépôt | |
| Talent | extraction sur corpus synthétique, injection | séparation candidats/équipe, rétention | formulaire public au clavier | | |
| E2E | aucun framework aujourd'hui : bancs et preview, ou ajout d'un outil (Q6) | | | | |

### 9.2 Coûts (hypothèses, à confirmer)
| Poste | Hypothèse | Ordre de grandeur |
|---|---|---|
| Supabase | plan actuel non relevé ; `pgmq` et `pg_cron` sont des extensions sans surcoût direct | surcoût marginal faible tant que le volume reste celui d'une dizaine de maisons |
| Stockage CV | 200 dossiers d'environ 1 Mo par maison et par an | 0,2 Go par maison et par an, négligeable |
| Solveur (fonction Python Vercel) | quelques secondes de calcul par génération, 10 générations par semaine et par maison | marginal sur un plan payant ; à mesurer en P2-03 |
| IA, extraction de CV | 4 000 jetons en entrée et 1 000 en sortie par dossier ; coût = dossiers × (entrée × prix d'entrée + sortie × prix de sortie) ; prix à relever le jour du choix | de l'ordre de quelques centimes par dossier (hypothèse non vérifiée) |
| Branche Supabase (ADR-10 a) | facturée à l'heure de vie de la branche | à relever ; supprimer la branche après chaque test |

### 9.3 Effort (hypothèse, en jours de travail effectif, validation comprise)
| Phase | Estimation | Ce qui la fait varier |
|---|---|---|
| P1 | 10 à 15 jours | Q3 (personnes sans compte), format de l'export |
| P2 | 12 à 20 jours | issue du banc solveur |
| P3 | 15 à 25 jours, plus le délai juridique | avis LSE et LPD |
| P4 | 15 à 25 jours | qualité des temps standards saisis |
| P5 | 4 à 8 semaines calendaires | disponibilité de l'établissement pilote |

---

## 10. Questions bloquantes

1. **Q1. Modèle commercial** : SaaS vendu à des établissements inconnus, ou outil des clients du cabinet ? Cela change le modèle de menace, le rôle du consultant et le besoin d'une table `organisations`.
2. **Q2. Rôle par établissement** : une même personne peut-elle être cheffe dans une maison et cuisinière dans une autre ?
3. **Q3. Personnes sans compte** : faut-il planifier des extras ou des apprentis qui n'ont pas d'accès ?
4. **Q4. Paie** : quel logiciel ou quelle fiduciaire reçoit l'export du pilote, et sous quel format ?
5. **Q5. Environnement de test** : quelle option d'ADR-10 ? Accepter le coût d'une branche Supabase pour les lots à risque ?
6. **Q6. E2E** : ajouter une dépendance de test (Playwright), ou rester sur les bancs et les previews ?
7. **Q7. Recrutement** : Samper sera-t-il rémunéré au placement ? Marché UE visé, et quand ?
8. **Q8. IA** : ouvrir l'extraction de CV à un rôle autre que consultant ?
9. **Q9. Pilote** : quel établissement ? Woodland est le plus actif, mais il n'a ni contrats ni pointages réguliers aujourd'hui.
10. **Q10. Règles** : qui valide le catalogue CCNT et LTr, et à quel rythme ?

---

## 11. Baseline build et tests (constat, 02.12.2026)

| Commande | Résultat |
|---|---|
| `npm run lint` | sortie 0 (eslint et cinq contrôles maison) |
| `npm run test:unit` | 1300 tests, 1300 réussis, 0 échec, 1,9 s |
| `npm run build` | sortie 0, construit en 9,9 s ; avertissement Vite sur la taille de certains fragments (connu, non bloquant) |
| `git status` après exécution | identique à avant (seuls `dist/` et `dist-vite/`, ignorés par git, sont écrits) |
| Non exécuté | tests de sécurité en base sur des personas réels (pas de compte de test fourni) ; E2E (aucun outil) ; benchmark solveur (rien n'existe encore) |

---

## Format de retour (handoff)

- **Ticket** : P0, audit.
- **État** : terminé, en attente de validation.
- **Fichiers** : `docs/human-intelligence/AUDIT-PHASE-0-2026-12-02.md`, `MASTER_SPECIFICATION.md`, `CLAUDE_CODE_HANDOFF.md` (documents seulement).
- **Décisions** : aucune prise ; dix ADR proposées.
- **Tests et résultats** : §11.
- **Risques** : données réelles insuffisantes ; absence de base hors production ; exposition juridique de P3.
- **Questions** : §10.
- **Prochaine action** : validation des ADR et réponses à Q1 à Q5, puis P0-03 et P1-01.

---

# Annexes (ajoutées le 02.12.2026 à la demande du Product Architect)

Même méthode : lecture seule, relevés en base le 02.12.2026, aucune donnée personnelle. Légende des gardes utilisée en annexe B :
- **A** = `user_can_access_etab(etablissement_id)` : la personne est rattachée à l'établissement et son compte est actif.
- **G** = A et `user_peut_gerer('planning', consultant, patron, resp_cuisine)` : gestionnaire du planning (surcharges par rôle et par personne possibles).
- **D** = A et `current_user_role()` vaut consultant ou patron : direction.

## Annexe A : schéma des tables RH et de leurs voisines (constat, base)

### A.1 Tables et colonnes

| Table | Colonnes (type) | Clés et contraintes |
|---|---|---|
| `etablissements` | id text, nom, type, adresse, tel, email, couleur, actif bool, notes, ccnt_heures_semaine numeric, timezone text, modules_actifs text[], logo_url, created_at, updated_at | PK id ; c'est le tenant |
| `profiles` | id text (= auth.uid), email, prenom, nom, avatar, role text, poste text, etablissement_ids text[], actif bool, created_at, updated_at | PK id ; déclencheur `trg_profiles_verrou_champs_sensibles` (protège les champs sensibles contre l'auto-modification ; périmètre exact non relu) |
| `shifts` | id text, etablissement_id text, user_id text, date date, debut time, fin time, pause int (minutes), poste text, type_shift text, statut text, pointage_debut time, pointage_fin time, pointage_fin_auto bool, note text, created_at, updated_at | PK id ; FK etablissements et profiles en **ON DELETE CASCADE** ; **aucune contrainte d'unicité ni d'exclusion** (la base accepte deux horaires qui se chevauchent pour une même personne) ; déclencheurs `trg_shifts_fin_auto`, `trg_shifts_updated`, `trg_points_shifts_*` (module Points) |
| `contrats_travail` | id text, etablissement_id, profile_id, taux numeric, heures_semaine numeric, vacances_jours numeric, debut date, fin date, note, created_by, created_at, updated_at | PK id ; FK CASCADE ; taux entre 0 et 100, heures entre 0 et 60, fin après début |
| `absences` | id text, etablissement_id, user_id, motif text, date_debut date, date_fin date, statut text, created_by, created_at, updated_at | PK id ; FK CASCADE ; motif parmi conge, formation, absence, vacances, ferie ; statut parmi demande, acceptee, refusee ; 366 jours au plus |
| `salaires_estimes` | id text, etablissement_id, profile_id, mode text, montant numeric, treizieme bool, debut, fin, note, created_by, created_at, updated_at | PK id ; FK CASCADE ; mode mensuel ou horaire ; montant positif borné |
| `echanges_horaires` | id uuid, etablissement_id, shift_id, demandeur, repreneur, statut, message, decide_par, decide_le, created_at, updated_at | FK shifts CASCADE ; statut parmi propose, repris, valide, refuse, annule ; message de 300 caractères au plus |
| `planning_groupes` | id uuid, etablissement_id, nom, famille, ordre, created_at | les groupes à `famille` non nulle sont fixes (protégés par les politiques) |
| `planning_groupe_membres` | etablissement_id, user_id, groupe_id, updated_at | PK (etablissement_id, user_id) : **une personne = un seul groupe par établissement** ; FK composite (groupe_id, etablissement_id) qui garantit la cohérence du tenant |
| `pointage_postes` | etablissement_id, user_id, groupe_id, created_at | PK (user_id, groupe_id) ; FK composite comme ci-dessus |
| `planning_masques` | etablissement_id, user_id, autres colonnes non relevées | FK CASCADE |
| `planning_modeles` | id uuid, etablissement_id, nom, segments jsonb, ordre | FK CASCADE |
| `pointages_offline` | client_uuid uuid, shift_id, user_id, etablissement_id, type_pointage, event_at, applied, created_at | PK client_uuid (idempotence du rejeu hors ligne) ; type arrivee ou depart |
| `pointage_codes`, `pointage_codes_refus` | codes personnels de borne | aucune politique : accès par fonctions seulement |
| `bornes_pointage` | id uuid, etablissement_id, nom, jeton_empreinte, creee_par, creee_le, revoquee_le, dernier_usage_le | FK CASCADE, creee_par SET NULL |
| `reglages_maison` | etablissement_id, fermetures jsonb, pointage jsonb, updated_at | règles de pointage (dont `cloture_auto_h`, entier de 8 à 16) |
| `permissions` | role_key, perms jsonb | droits par rôle (`manage:<module>`) |
| `permissions_utilisateurs` | user_id, perms jsonb | surcharges par personne |
| `journal_activite` | id uuid, created_at, etablissement_id, acteur_id, acteur_nom, acteur_role, module, operation, ligne_id, libelle, colonnes_modifiees text[], avant jsonb, apres jsonb | écrit par déclencheur seulement |
| `sops` | id text, etablissement_id, titre, description, categorie, frequence, sections jsonb, tags, is_template, roles_designes text[], rappels, actif | FK CASCADE |
| `sop_executions`, `sop_step_states` | exécutions et étapes cochées | `sop_executions.operateur_id` est un **uuid vers auth.users**, alors que partout ailleurs une personne est un `text` vers `profiles` |
| `previsions_jour` | etablissement_id, date_service, couverts_midi, couverts_soir, couverts_brunch, nb_groupes, tags_critiques | FK CASCADE |
| `temps_gagne` | id uuid, etablissement_id, geste, quantite, fait_par, created_at | mesure du temps gagné par geste |
| `documents` | id text, etablissement_id, parent_id, type, nom, storage_path, mime_type, taille, uploaded_by, description, roles_visibles text[] | visibilité par `document_visible(id)` |

### A.2 Relations

```
etablissements 1 -> n  shifts, contrats_travail, absences, salaires_estimes, echanges_horaires,
                       planning_groupes, planning_masques, planning_modeles, pointage_codes,
                       bornes_pointage, reglages_maison, sops, sop_executions, previsions_jour,
                       temps_gagne, documents            (toutes en ON DELETE CASCADE)
profiles       1 -> n  shifts.user_id, contrats_travail.profile_id, absences.user_id,
                       salaires_estimes.profile_id, planning_groupe_membres, pointage_postes,
                       pointage_codes, planning_masques, permissions_utilisateurs
                       (toutes en ON DELETE CASCADE)
profiles       n <- n  etablissements, par le tableau profiles.etablissement_ids (pas de table de liaison)
shifts         1 -> n  echanges_horaires (CASCADE)
planning_groupes 1 -> n planning_groupe_membres, pointage_postes (FK composite avec l'établissement)
sops           1 -> n  sop_executions 1 -> n sop_step_states
```

### A.3 Constats de schéma qui comptent pour la suite
1. **Supprimer un compte efface son historique de travail.** `delete-user` supprime la ligne `profiles` (`supabase/functions/delete-user/index.ts:108`), et les clés étrangères en cascade suppriment ses horaires, pointages, contrats, absences et salaires. C'est probablement incompatible avec l'obligation de conserver les relevés de temps (à faire confirmer, §8). La désactivation (`actif = false`) existe et coupe déjà l'accès en base.
2. Le rattachement d'une personne à un établissement est un tableau dans `profiles`. Il n'y a pas de table de liaison, donc pas de date d'entrée ni de sortie par établissement, et pas de rôle par établissement.
3. `shifts` n'a pas de contrainte anti-chevauchement. Le contrôle se fait à l'écran (`conformiteCcnt.js`). L'extension `btree_gist`, qui permettrait une contrainte d'exclusion, est disponible mais pas installée.
4. Les identifiants de personne sont des `text`, sauf `sop_executions.operateur_id` (uuid vers auth.users) et `user_settings.user_id` (uuid). Toute jointure RH vers ces tables demande un cast.

## Annexe B : politiques RLS des tables RH (constat, base)

| Table | Lecture | Création | Modification | Suppression |
|---|---|---|---|---|
| `shifts` | A | G | G | G |
| `contrats_travail` | soi, ou G | G, créé par soi, personne rattachée à l'établissement | G | G |
| `absences` | A, et (acceptée, ou soi, ou G) | A, personne rattachée, et (G, ou demande pour soi créée par soi) | G, personne rattachée | A, et (G, ou sa propre demande encore en attente) |
| `salaires_estimes` | D | D, créé par soi, personne rattachée | D | D |
| `echanges_horaires` | A | fonctions `echange_*` seulement | idem | idem |
| `planning_groupes` | A | G, groupes libres seulement | G | G, groupes libres seulement |
| `planning_groupe_membres` | A | G, personne rattachée | G, personne rattachée | G |
| `planning_masques` | A | D, personne rattachée | aucune politique | D |
| `planning_modeles` | A | G | G | G |
| `pointage_postes` | A | D, personne rattachée | aucune politique | D |
| `pointages_offline` | les siennes | fonction `pointer_offline` | idem | idem |
| `bornes_pointage` | D | fonctions `borne_*` | idem | idem |
| `pointage_codes` | aucune politique | fonctions `pointage_code_*` | idem | idem |
| `reglages_maison` | A | D | D | D |
| `profiles` | consultant, ou soi, ou un établissement en commun | consultant | soi (champs sensibles verrouillés par déclencheur), ou consultant | consultant |
| `permissions` | tous les connectés | consultant | consultant | consultant |
| `permissions_utilisateurs` | soi, ou consultant | consultant | consultant | consultant |
| `journal_activite` | A, et consultant ou patron | déclencheur seulement | aucune | aucune |
| `sops` | A | **A** | **A** | **A** |
| `sop_executions` | A | A | A | A |
| `documents` | A et `document_visible` | A et parent visible | A et visible | A et visible |

Les écritures de pointage par l'employé passent par des fonctions SECURITY DEFINER (`pointer_arrivee`, `pointer_depart`, `pointer_hors_planning`, `pointer_offline`, `pointer_borne`) qui vérifient la personne ou `peut_pointer_pour`, et refusent quand la maison impose la borne (`pointage_borne_seulement`).

Constats sur les politiques :
1. **Motif des absences visible par toute l'équipe** : une absence acceptée est lisible par tous les membres de l'établissement, motif compris. Le motif `absence` peut recouvrir une maladie, donnée sensible au sens de la LPD (hypothèse sur l'usage réel du motif).
2. **SOP modifiables et supprimables par tout membre de l'établissement** (`sops_write` = A pour toutes les opérations). À durcir avant d'en faire le socle d'Academy.
3. **`shifts_insert` ne vérifie pas que la personne appartient à l'établissement**, contrairement à `absences`, `contrats_travail` et `salaires_estimes`. Un gestionnaire peut créer un horaire pour un identifiant extérieur à sa maison. Impact faible (ni lecture ni écriture hors de son établissement), mais l'intégrité n'est pas garantie.
4. Le gestionnaire du planning (resp_cuisine par défaut) lit les contrats mais pas les salaires : la séparation existe déjà.
5. Les politiques appellent les helpers via `(select ...)`, ce qui évite une réévaluation par ligne, sauf sur `planning_groupes`, `planning_groupe_membres` et `planning_modeles` (appel direct de `user_peut_gerer`). Effet de performance mineur sur de petites tables.

## Annexe C : alertes du conseiller de sécurité Supabase (relevé du 02.12.2026)

Niveau = celui de Supabase. Criticité = proposition de cet audit, à confirmer en P0-03.

| Alerte | Niveau | Nombre | Criticité proposée | Lecture |
|---|---|---|---|---|
| `rls_enabled_no_policy` | INFO | 17 | faible | tables fermées par défaut, atteintes par des fonctions ; à documenter une par une |
| `anon_security_definer_function_executable` | WARN | 9 | **moyenne, à vérifier en premier** | portes publiques voulues (borne, QR, table en ligne) ; chaque corps doit valider un jeton, borner le débit et ne rien renvoyer de trop |
| `authenticated_security_definer_function_executable` | WARN | 83 | faible à moyenne | chaque fonction doit vérifier l'établissement et le rôle dans son corps ; à prouver par un test par persona |

Listes complètes :
- **INFO, 17 tables** : caisse_chaine, caisse_commandes_qr_sources, caisse_compteurs, caisse_prets_avis, caisse_retraits_jour, connexions_brevo_sms, demandes_qr_sources, groupe_docs_compteurs, pointage_codes, pointage_codes_refus, points_shifts_suivi, push_config, site_editeurs, sms_passerelles, spa_boites_mail, spa_demandes_en_ligne, spa_oauth_etats.
- **WARN anon, 9 fonctions** : borne_etat, commande_qr_carte, commande_qr_envoyer, demande_chambre_envoyer, demande_chambre_ouvrir, demande_chambre_suivi, pointer_borne, table_en_ligne_plan, table_en_ligne_questions.
- **WARN authenticated, 83 fonctions** : appel_battement, appel_lancer, appel_refuser, appel_repondre, appel_terminer, borne_declarer, borne_etat, borne_revoquer, caisse_annuler_ticket, caisse_bon_cadeau_annuler, caisse_bon_cadeau_emettre, caisse_bon_cadeau_prolonger, caisse_cloturer_jour, caisse_corriger_reservation, caisse_encaisser, caisse_encaisser_hors_ligne, caisse_envoyer_bon, caisse_journee, caisse_ouvrir_ticket, caisse_poser_disponibilite, caisse_poser_formule, caisse_poser_rupture, caisse_pourboires_direction, caisse_rapport_donnees, caisse_reclamer_suite, caisse_remise, caisse_retirer_formule, caisse_test_entrer, caisse_test_etat, caisse_test_sortir, caisse_tpe_bouclement_poser, caisse_tpe_lecteur, caisse_tpe_rapport, caisse_verifier_chaine, caisse_vider_tests, commande_qr_accepter, commande_qr_carte, commande_qr_envoyer, commande_qr_refuser, current_user_etab_ids, current_user_role, demande_chambre_envoyer, demande_chambre_ouvrir, demande_chambre_suivi, demandes_qr_preparer, demandes_qr_renouveler, document_objet_visible, document_visible, echange_decider, echange_proposer, echange_reprendre, echange_retirer, est_editeur_site, kds_bump_item, kds_complete_order, kds_lightspeed_actif, kds_set_suite, pointage_code_definir, pointage_code_etat, pointage_code_reinitialiser, pointage_codes_equipe, pointer_arrivee, pointer_borne, pointer_depart, pointer_hors_planning, pointer_offline, points_ajuster, points_annuler_commande, points_classement, points_commander, points_etat, points_gere, points_indicateurs, points_regler, points_regler_plafonds, points_soldes, points_traiter_commande, sejour_porter_ticket, sejour_reports_verifier, sejour_tickets_a_porter, table_en_ligne_plan, table_en_ligne_questions, user_can_access_etab.

Stratégie proposée :
1. Les 9 fonctions anonymes d'abord : relecture du corps, test d'appel sans jeton, avec un jeton révoqué, avec un jeton d'un autre établissement.
2. Puis les fonctions RH parmi les 83 : `pointer_*`, `echange_*`, `pointage_code_*`, `borne_*`. Test automatique par persona (chaque rôle, compte désactivé, compte sans profil, compte sans établissement) : un appel hors de son établissement doit être refusé.
3. Les helpers (`current_user_role`, `current_user_etab_ids`, `user_can_access_etab`, `document_visible`) sont exécutables par conception : les politiques en ont besoin. Ils ne renvoient que des informations sur l'appelant.
4. Les avis de performance n'ont pas été relevés (hors périmètre).

## Annexe D : risques de régression par lot

`shifts` est lu par au moins 14 fichiers hors tests : tableau de bord (`TableauDeBord.jsx`, `tableauLogique.js`, `useDonneesTableau.js`, `ChiffresGestion.jsx`, `CeQuiVousAttend.jsx`, `widgets/Widgets.jsx`), briefing (`briefing/donneesBriefing.js`), mise en route (`demarrage/demarrageService.js`), messagerie (`messages/Messages.jsx`), planning (`Planning.jsx`, `ShiftCell.jsx`, `contratsService.js`), le pont (`services/legacySupabase.js`, `services/dbService.js`) et la démo (`demo/rpc.js`). Le module Points y est branché par déclencheurs.

| Lot | Ce qui peut casser | Parade |
|---|---|---|
| Journal RH (P1-01) | un déclencheur de plus à chaque pointage (latence, volume du journal) ; cohabitation avec les déclencheurs Points | mesurer avant et après ; le déclencheur existant avale ses erreurs (`raise warning`), il ne bloque donc jamais un pointage |
| Changement d'heure (P1-02) | soldes, coût du personnel, conformité, points : tous dépendent de `dureeMinutes` | les 1300 tests existants plus des cas de nuit datés |
| Catalogue de règles (P1-03) | un résultat de conformité qui change sans bruit | égalité stricte des sorties de `conformiteCcnt.test.mjs` avant et après |
| Disponibilités et compétences (P1-04, P1-05) | `lint:demo` (tables neuves à servir par la démo), cinq glossaires, `Planning.jsx` de 2554 lignes | ajouter les tables à la démo ; composants à part plutôt que grossir `Planning.jsx` |
| Versions (P1-06) | tous les lecteurs de `shifts` ci-dessus verraient les brouillons | `version_id` nul = publié ; filtrer les brouillons à la lecture dans le pont ; sessions ouvertes sur l'ancien bundle (PWA) : le schéma doit rester lisible par le front déployé |
| Rescue (P2-04) | les fonctions `echange_*` existantes et leur carte « À traiter » | étendre par de nouveaux statuts, sans changer les existants |
| Solveur (P2-02) | rien tant qu'il n'écrit que des brouillons | aucune publication automatique |
| Talent (P3) | `ai-proxy` partagé par toute l'app | déployer `ai-proxy` avant le front (règle du CLAUDE.md) ; tâches neuves seulement |
| Kitchen DNA (P4) | lecture des lignes de caisse et du KDS | agrégats par poste seulement, jamais par personne |
| Suppression de compte (correctif de A.3) | `delete-user` et le parcours de départ d'un employé | passer par la désactivation ; décision juridique préalable sur la durée de conservation |

## Annexe E : dépendances entre lots

```
ADR-10 (environnement de test) -----> toute migration
P0-03 (lot sécurité) ---------------> tout lot qui ajoute une porte (Rescue, Talent, formulaire public)
P1-01 journal RH -------------------> P1-06 versions (les publications sont tracées)
P1-03 catalogue de règles ----------> P2-02 solveur (mêmes règles des deux côtés)
P1-04 compétences, P1-05 disponibilités, P1-07 besoins
                    ----------------> P2-02 solveur -> P2-03 banc -> décision ADR-01
P1-06 versions ---------------------> P2-02 (le solveur écrit un brouillon)
P2-01 données synthétiques ---------> P2-02, P2-03
P2-05 file de jobs -----------------> P3-04 extraction (job long)
avis juridique (§8) ----------------> P3 entier
P1-04 compétences ------------------> P4-04 Academy
P4-01 temps standards -> P4-02 charge par poste -> P4-05 Digital Twin
P5-02 données réelles du pilote ----> P4-03 prévision des besoins
```

Correspondance avec la feuille de route en 16 lots proposée par le Product Architect :

| Lot proposé | Tickets de cet audit | Remarque |
|---|---|---|
| 1. Environnement de test et sécurité | ADR-10, P0-03 | voir annexe F |
| 2. Consolidation RH existante | P1-02, P1-03, et les correctifs des annexes A.3 et B (suppression en cascade, SOP ouvertes à tous, `shifts_insert`, motif des absences) | |
| 3. Disponibilités et préférences | P1-05 | |
| 4. Skills Graph | P1-04 | |
| 5. Historique et versions | P1-06 | |
| 6. Traçabilité des corrections de pointage | P1-01 | proposé **avant** le lot 5 : un seul déclencheur, et les versions en profitent |
| 7. Zero Admin | P2-06 | |
| 8. AutoPilot | P1-07, P2-01, P2-02, P2-03, P2-05 | |
| 9. Rescue | P2-04 | |
| 10. Talent Hunter | P3-01, P3-02, P3-03, P3-06, P3-07 | après l'avis juridique |
| 11. Smart Scoring et entretiens | P3-04, P3-05 | sans score global ni tri automatique |
| 12. Companion IA | ADR-03 | |
| 13. Academy | P4-04 | après durcissement des SOP |
| 14. Kitchen DNA | P4-01, P4-02 | données à créer d'abord |
| 15. Sourcing externe | ADR-05 | accords écrits requis |
| 16. Digital Twin | P4-03, P4-05 | |
| absent de la feuille de route | P1-08 export prépaie | à placer, probablement dans le lot 2 |

## Annexe F : faisabilité d'un environnement de test isolé (ADR-10)

Constats :
- Ni Docker ni le CLI Supabase ne sont installés sur le poste de développement (commandes introuvables le 02.12.2026). Il n'y a pas de `supabase/config.toml`.
- Le projet Supabase a été créé le 22.04.2026, et la plus ancienne migration du dépôt date du 14.05.2026 (`20260514_drop_kit_items.sql`). **Le schéma de départ n'est pas dans le dépôt** : rejouer les 263 migrations sur une base vide échouera très probablement (hypothèse forte).
- Le dossier des migrations contient aussi des corrections de données réelles (`data-2026.../`) et un dossier `a-appliquer-apres-totp/` qui ne doivent pas être rejoués tels quels.

Conséquences pour l'option « Supabase local » recommandée par le Product Architect :
1. Installer Docker Desktop et le CLI Supabase sur le poste (action du fondateur, ou de Claude Code avec son accord).
2. Reconstituer le schéma par un export du schéma seul de la production (`supabase db dump`, sans données). L'export demande le mot de passe de la base : le fondateur le saisit lui-même, il ne passe jamais par Claude Code ni par ChatGPT.
3. Versionner cet export comme migration de base, puis vérifier que les migrations RH neuves s'y appliquent et s'y annulent.
4. Remplir la base locale avec le jeu synthétique de la démo (`src/demo/donnees`), jamais avec des données réelles.
5. Pour les tests d'intégration distants (staging), une branche Supabase reste possible, avec le même export comme point de départ. Coût horaire à relever le jour du choix.

Effort estimé (hypothèse) : une demi-journée à une journée pour l'installation et la reconstitution du schéma, plus une journée pour les tests de persona automatisés.
