# P0-A : livraison de l'environnement local isolé

Date : 03.12.2026. Travaux du 02.12.2026.
Branche : `feat/hi-p0a-environnement-local`, partie de `main` 4b7dfd87. Commit local `2bc2b901`, plus ce rapport. Rien n'a été poussé.
Dossier de travail : `C:\Users\jerem\Documents\App-Web\Samper-Consulting-Vite-hi-p0a` (worktree séparé du dossier principal).

## 1. Résumé

L'application tourne maintenant sur une base Supabase locale, sur la machine du fondateur, sans aucun lien avec la production.

- La structure de la base locale est identique à celle de la production du 02.12.2026 : 21 513 lignes comparées, aucun écart inexpliqué.
- Les données sont inventées : deux maisons (Alpha, restaurant ; Bêta, hôtel), 19 comptes de test qui couvrent les onze rôles, des horaires sur quatre semaines, des contrats et des absences. Aucune personne ni adresse réelle.
- Les droits d'accès sont testés avec de vrais comptes : 20 tests passent, 2 défauts connus de la production restent visibles pour P0-B.
- Les parcours dans le navigateur (connexion, planning, pointage, absences, comptes refusés, démo, ancienne app) passent : 8 sur 8. Aucun ne fait de requête hors de la machine.
- Lint, 1 536 tests unitaires et build : verts. `npm run dev` et le build de production gardent leur comportement.
- Aucune écriture dans la base de production, aucun essai SQL en production, aucun déploiement, aucun service payant.

Recommandation : **GO pour P0-B**, sous les conditions de la section 13.

## 2. Architecture installée

```
Machine Windows 11
  WSL 2 + Docker Desktop
    Pile Supabase locale « samper-hi-local » (10 conteneurs)
      Postgres 17   127.0.0.1:54322
      API (Kong)    127.0.0.1:54321   REST, Auth, Realtime, Storage
      Studio        127.0.0.1:54323
      Mailpit       127.0.0.1:54324   courriels de test
  Vite en mode localdb   127.0.0.1:5175   (npm run dev:localdb)
  Vite normal            127.0.0.1:5173   (npm run dev, inchangé : base de production)
```

- Tout ce qui concerne la base locale vit dans `devenv/`. Le CLI Supabase y est appelé avec `--workdir devenv` : les 263 migrations historiques de `supabase/` ne sont jamais rejouées.
- La structure vient d'un export de la production (schéma seulement, aucune donnée), nettoyé puis versionné comme migration unique.
- Les données sont produites par un générateur à graine fixe, pour la semaine en cours, à chaque remise à zéro.
- Les fonctions Edge et l'analytique sont coupées. L'inscription libre est coupée.

## 3. Versions

| Élément | Version |
|---|---|
| Windows | 11 Pro 10.0.26200 |
| WSL | 3.0.5.0, noyau 6.18.58.1-1 |
| Docker Desktop | 4.101.0, moteur 29.10.1 |
| Node | 22.22.0 |
| CLI Supabase | 3.5.0 (par npx, version figée dans `supabase-local.mjs`) |
| Postgres | 17.12 (image supabase/postgres 17.12.0.006) |
| PostgREST | v16.6 |
| GoTrue | v2.199.0 |
| Realtime | v2.181.0 |
| Storage | v1.103.0 |
| Kong | 2.8.1 |
| Studio | 2026.11.30 |
| Mailpit | v1.31.3 |
| Playwright | 1.65.2 (Chromium, build 1255) |
| Vite | 5.4.21 |

## 4. Commandes

Démarrage de la journée (détail dans `devenv/README.md`) :

```powershell
npm.cmd run db:local
```

```powershell
npm.cmd run db:reset:local
```

```powershell
npm.cmd run dev:localdb
```

```powershell
npm.cmd run db:stop
```

| Commande | Rôle |
|---|---|
| `garde:local` | Vérifie la configuration locale. |
| `db:local` | Démarre la pile locale et écrit `.env.localdb` (non versionné). |
| `db:reset:local` | Vérifie le marqueur de la base, régénère les données, remet à zéro, revérifie. |
| `db:stop`, `db:status` | Arrête la pile, affiche son état. |
| `db:donnees` | Génère les données seules (`--taille`, `--graine`, `--reference`). |
| `db:nettoyer-schema` | Nettoie un export brut placé hors du dépôt. |
| `db:comparer-schema` | Compare la base locale à la structure de référence. |
| `db:reproductibilite` | Deux remises à zéro, mêmes empreintes. |
| `dev:localdb` | Application sur la base locale, port 5175. |
| `test:rls` | Gardes, droits d'accès, migration avec retour arrière. |
| `test:e2e` | Parcours Playwright. |
| `test:all` | Lint, unitaires, test:rls, test:e2e, build. |

Comptes de test : `devenv/README.md`. Mot de passe commun `local-test-2026`, valable dans la base locale seulement.

## 5. Fichiers

Modifiés (4) :
- `vite.config.js` : un import et un plugin, inerte hors du mode localdb (3 lignes).
- `package.json` : 13 scripts, `@playwright/test` 1.65.2 en dépendance de développement.
- `package-lock.json` : Playwright.
- `.gitignore` : `.env.localdb`, les deux fichiers de données régénérés, les résultats des parcours.

Créés :
- `devenv/README.md`
- `devenv/supabase/config.jsonc`, `devenv/supabase/.gitignore`
- `devenv/supabase/migrations/20261201000000_privileges_comme_la_prod.sql` : droits par défaut alignés sur la production.
- `devenv/supabase/migrations/20261202000000_schema_reference.sql` : structure de la production, nettoyée.
- `devenv/supabase/migrations/20261202000001_reglages_roles.sql` : délais maximum des requêtes par rôle, comme en production.
- `devenv/supabase/seed/00-identite.sql` (marqueur de la base locale), `10-reference.sql` (taux de TVA suisses, fournisseur de caisse).
- `devenv/scripts/` : `garde-local.mjs`, `supabase-local.mjs`, `nettoyer-schema.mjs`, `generer-donnees.mjs`, `comparer-schema.mjs`, `verifier-reproductibilite.mjs`, `reseau-local.mjs`.
- `devenv/vite-garde-localdb.mjs`
- `devenv/tests/` : `outils.mjs`, `garde.test.mjs`, `rls.test.mjs`, `base.test.mjs`.
- `e2e/` : `playwright.config.mjs`, `garde-reseau.mjs`, `parcours.e2e.mjs`.
- `docs/human-intelligence/` : `AUDIT-PHASE-0-2026-12-02.md`, `P0-A-PLAN-2026-12-02.md`, `P0-A-PROPOSITION-CI-2026-12-02.md`, ce rapport.

Hors du dépôt : l'export brut, `C:\Users\jerem\Documents\Samper-HI-export-brut\2026-12-02\` (`schema.sql`, `roles.sql`).

Non versionnés, régénérés : `.env.localdb`, `devenv/supabase/seed/20-personas.sql`, `devenv/supabase/seed/30-donnees.sql`.

## 6. Résultats des tests

| Vérification | Résultat |
|---|---|
| `npm run lint` | OK. ESLint, bordures, glossaires, captures, couleurs sur aplat (0 site), couverture de la démo complète. |
| `npm run test:unit` | 1 536 tests, 1 536 passent. |
| `npm run build` | OK en 12,2 s, 467 fichiers mis en cache. Aucun élément de la base locale dans le bundle : `local-test-2026` absent ; les identifiants en `00000000-0000-4000-8000` trouvés viennent des données de la démo existante. |
| `npm run test:rls` | 22 tests : 20 passent, 0 échec, 2 « todo » (défauts P0-B, section 11). |
| `npm run test:e2e` | 8 sur 8, en 24 s. Trois passages complets verts après correction ; le parcours planning rejoué trois fois de suite. |
| `db:comparer-schema` | 21 513 lignes comparées. 0 ligne seulement dans la référence, 0 seulement en local. Écarts de forme écartés et comptés : 471 contraintes CHECK de chaque côté (parenthèses réécrites par Postgres), 6 lignes `SESSION AUTHORIZATION` côté référence, 9 lignes du marqueur `devenv` côté local. |
| `db:reproductibilite` | Deux remises à zéro en 43 s. Structure : 4 140 éléments, empreinte c522614c259109c8222fed53b55b30e2 aux deux passages. Données : profils 19, comptes 19, horaires 431, contrats 15, absences 5, empreintes identiques. |
| Mode de développement normal | `/vite-index.html`, `/index.html` et `/demo.html` répondent 200 ; `components/config.js` est servi tel quel (garde inerte). |

Détail des tests de droits (`rls.test.mjs`) : connexion réelle des 19 comptes ; cloisonnement Alpha et Bêta en lecture ; écriture dans l'autre maison refusée ; un cuisinier ne lit que son contrat ; modification et création directes par l'API refusées sans droit ; compte désactivé sans accès ; compte sans maison et compte sans profil sans accès ; visiteur anonyme sans accès ; `clore_pointages_oublies` refusée hors rôle de service ; pointer l'arrivée d'un collègue refusé.

Détail des tests de base (`base.test.mjs`) : une table d'essai avec RLS s'applique, se lit et s'écrit dans les bonnes limites, puis se retire ; l'empreinte de structure revient à celle de départ. Aucune fonction, valeur par défaut ni vue du schéma ne vise un hôte hors de la machine.

Détail des tests de garde (`garde.test.mjs`, 9 tests) : adresses distantes, options et commandes distantes du CLI, variables d'environnement, configuration manquante ou liée, secret et adresse dans les fichiers semés, schéma de référence propre, isolation réseau des scripts, mode Vite localdb, générateur reproductible.

## 7. Non testé, et pourquoi

| Point | Raison |
|---|---|
| Fonctions Edge (envois, IA, notifications, traduction) | Coupées en local : il faudrait leurs secrets, hors périmètre. |
| Règles d'accès aux fichiers stockés (`storage.objects`) | Absentes de l'export du schéma public et pas recopiées : les quatre buckets existent, mais seul le rôle de service y accède en local. |
| Trois tâches planifiées (`pg_cron`) | Pas recréées, comme prévu au plan. |
| Simulacre HTTP sur le port 54399 | Pas écrit. Les adresses réécrites y pointent ; personne n'écoute, l'appel échoue en local sans effet. |
| Realtime | Les connexions locales sont permises, mais aucun test ne vérifie une mise à jour en direct. |
| Service worker et file hors ligne | Bloqués dans les parcours pour ne pas mêler un ancien cache. |
| Safari et iPad | Chromium seulement. |
| Taille 150 en remise à zéro réelle | Le générateur est testé aux cinq tailles ; la remise à zéro est faite en taille 8. |
| Preview Vercel de la branche | Aucun push : à vérifier avant le premier push (section 13). |
| Ancienne app (`/index.html`) en entier | Elle charge ses bibliothèques depuis des CDN publics, coupés par la garde. Le test vérifie la configuration locale et l'absence de requête vers la production. |

Le parcours de pointage est sauté, avec un message, les jours où aucun compte d'Alpha ne travaille dans les données générées.

## 8. Protections en place

1. `garde-local.mjs` : refuse le projet de production, toute adresse `*.supabase.co`, toute adresse non locale ; refuse `--linked`, `--remote`, `--db-url`, `--project-ref`, `link`, `push`, `deploy` ; refuse une configuration liée (`.temp/project-ref`, `pooler-url`, `linked-project.json`) ; refuse un fichier semé qui contient une adresse externe, un JWT, une clé `sk_`, `pk_`, `rk_`, `sb_publishable_`, `sb_secret_`.
2. Avant toute remise à zéro : lecture du marqueur `devenv.identite` dans le conteneur local. Pas de marqueur, pas d'effacement.
3. `supabase-local.mjs` : seule porte vers le CLI, version figée, `--workdir devenv`, garde à chaque appel.
4. `nettoyer-schema.mjs` : chaque remplacement attend un nombre exact d'occurrences ; le résultat est rescanné (production, hôtes externes, clés, mots de passe de rôle) ; refuse un dossier d'export placé dans le dépôt.
5. Droits par défaut alignés sur la production (migration `20261201000000`). Sans elle, une fonction réservée au rôle de service était appelable par tous en local. Défaut trouvé par le test 9.
6. `reseau-local.mjs` : les tests Node ne peuvent joindre que la machine ; toute tentative est consignée.
7. `vite-garde-localdb.mjs`, en mode localdb seulement : refuse une base distante, une clé absente, une variable qui nomme la production, le build ; port 5175 à part ; configuration locale servie à l'ancienne app ; en-tête `Content-Security-Policy: connect-src` limité au serveur et à la pile locale.
8. `e2e/garde-reseau.mjs` : le navigateur des parcours coupe toute requête HTTP ou WebSocket hors de la machine et fait échouer le test. La production n'est jamais tolérée.
9. `.gitignore` : clés locales, données générées et résultats jamais versionnés.
10. Données : adresses en `.test`, aucun nom réel, mot de passe valable en local seulement.

## 9. Écarts par rapport au plan

1. **Export du schéma fait par Claude Code**, avec le CLI déjà authentifié, sur accord du fondateur (« Oui, lance-le ») au lieu de l'accord 2 initial. Lecture seule du schéma et des rôles.
2. **Rôle de connexion du CLI** : pendant l'export, le CLI Supabase a affiché « Initialising login role ». Il crée ou réutilise en production un rôle de connexion temporaire pour lire le schéma. Aucune table, policy ni donnée n'a été touchée, mais c'est une action du CLI sur les rôles de la production : à connaître, et à éviter au prochain export (export fait par le fondateur depuis le tableau de bord, ou par une méthode sans création de rôle). Vérifié le 03.12.2026, en lecture seule : le rôle `cli_login_postgres` existe toujours, avec connexion permise, membre de `postgres`, sans superutilisateur ni contournement des règles d'accès. Son mot de passe a expiré le 02.12.2026 à 21 h 54 UTC, il ne permet donc plus de se connecter. Le CLI le réactive à chaque export distant. Le supprimer serait une écriture en production : décision du fondateur, hors service.
3. **Quatre remplacements d'adresses** dans le schéma : l'adresse des notifications (2 fois) et celle de la passerelle SMS vers un port local sans service ; le motif d'adresse du stockage et le contact des notifications vers des adresses locales.
4. **Migration de droits par défaut** ajoutée (protection 5), non prévue au plan, imposée par un test.
5. **Données générées non versionnées** : elles changent chaque semaine ; versionnées, elles auraient fait un diff à chaque remise à zéro.
6. **Ligne `#!/usr/bin/env node` retirée** des scripts : `vite.config.js` importe la garde, et Vite ne savait plus lire sa configuration. Sans correction, `npm run dev` et le build auraient été cassés. Trouvé par le premier passage Playwright, avant tout commit.
7. **En-tête CSP du mode localdb** : protection ajoutée, non prévue au plan (section 10).
8. **Règles du stockage non recopiées** depuis les migrations du dépôt, contrairement au plan (section 7).
9. **Documents sources** (`CLAUDE_CODE_HANDOFF.md`, `MASTER_SPECIFICATION.md`, `SAMPER_PHASE_0_ARBITRAGES.md`) laissés hors du commit, non suivis, tels que reçus.
10. **Rapport daté du 03.12**, travaux du 02.12.

## 10. Risques restants

1. `npm run dev` et les previews Vercel travaillent toujours sur la base de production. C'est la réserve 1 acceptée : leur protection est proposée à part, pas faite dans P0-A.
2. Les conteneurs Docker gardent un accès à internet. Aucune adresse externe n'est inscrite dans le schéma (test), mais une fonction comme `pg_net` pourrait appeler une adresse fournie à l'exécution.
3. En usage manuel de `dev:localdb`, la CSP bloque les connexions (fetch, WebSocket) vers l'extérieur, pas les navigations : un lien ou un retour OAuth vers une page de production reste possible. Il demanderait de se connecter à la production pour avoir un effet.
4. Adresses de production écrites en dur dans `src/` : replis de `src/services/supabase.js`, `src/carte/api.js`, `src/chambre/api.js`, `src/commande/api.js`, `src/reservation/` (inactifs en localdb, l'adresse locale passe d'abord) ; `REDIRECT_URI` de `LightspeedSetupGuide.jsx` (toujours la production).
5. `vite.config.js` importe `devenv/` : ce dossier doit rester envoyé à Vercel. Le build local passe ; un build Vercel de la branche n'a pas encore été observé.
6. La structure de référence vieillit à chaque migration de production. La comparaison détecte un écart avec la référence, pas avec la production : refaire l'export après chaque lot de migrations.
7. Fusion dans `main` : le dossier principal contient des copies non suivies de `AUDIT-PHASE-0-2026-12-02.md` et `P0-A-PLAN-2026-12-02.md`. Git refusera de les écraser : les retirer du dossier principal juste avant la fusion.

## 11. Anomalies pour P0-B

Révélées par les tests (marquées « todo », non corrigées) :
1. `absences_select` : le motif d'une absence acceptée est lisible par toute l'équipe de la maison.
2. `shifts_insert` : un patron peut créer un horaire pour une personne d'une autre maison.

Déjà relevées par l'audit Phase 0 :
3. Suppression d'un utilisateur : effets en cascade à revoir.
4. Fonctions `SECURITY DEFINER` signalées par l'outil de conseil : 9 appelables par anonyme, 83 par tout compte connecté.
5. Policy `sops_write` trop large.

Constatées pendant P0-A :
6. L'ancienne app charge `@supabase/supabase-js@2` et `@babel/standalone` depuis unpkg sans version figée (développement seulement : le `index.html` de production n'en charge aucun).
7. Les adresses de production écrites en dur du risque 4 : à remplacer par la configuration.

## 12. Diff

Commit `2bc2b901` : 30 fichiers, 36 486 lignes ajoutées, 1 retirée. Dont 33 494 pour la structure de référence et 504 pour la configuration générée par le CLI. Code applicatif touché : `vite.config.js`, 3 lignes. Aucun fichier de `src/`, de `components/`, de `api/` ni de `supabase/` modifié.

## 13. GO ou NO-GO pour P0-B

**GO**, aux conditions suivantes :
1. Validation du fondateur et de l'architecte produit (aucun passage à P0-B sans elle).
2. Avant le premier push de la branche : vérifier la preview Vercel (build vert, application qui démarre).
3. Décider à part de la protection de `npm run dev` et des previews (risque 1).
4. Toute correction de RLS issue de la section 11 est d'abord écrite et testée sur la base locale (le test « todo » devient un test qui passe), puis appliquée en production selon les règles de déploiement : migration compatible avec le front en place, hors service.
5. Les points 1, 3 et 4 de la section 14 sont faits avant de commencer P0-B, ou explicitement reportés.

## 14. Points de la validation intermédiaire du 02.12.2026

| Demande | État |
|---|---|
| Nettoyer le dump avant Git, garder l'original hors du dépôt | Fait. |
| Neutraliser les appels vers la production et les services externes | Fait dans le schéma (4 remplacements, test qui le vérifie). Brevo, Lightspeed, push et IA ne partent pas : les fonctions Edge ne tournent pas en local. |
| Vérifier fonctions, déclencheurs, valeurs par défaut | Fait (test `base.test.mjs`, comparaison de structure). |
| 1. Reconstituer les politiques Storage | **Pas fait.** Les quatre buckets existent, sans leurs règles. À recopier depuis les migrations du dépôt, puis tester avec les comptes de test. |
| Ne pas réactiver les crons | Respecté : aucun cron en local. |
| 2. Vérifier le rôle temporaire de l'export, en lecture seule | Fait le 03.12.2026 (section 9, point 2). |
| 3. Simulacres avec journal local des événements simulés | **Fondation seulement.** Les notifications et les SMS visent `host.docker.internal:54399`, un port réservé au simulacre. Aucun service n'y écoute encore : l'appel échoue sans effet et rien n'est journalisé. Les courriels de l'authentification arrivent déjà dans Mailpit (54324). |
| 4. Document commun de gouvernance des développements | **Pas fait.** À écrire dans le dépôt, pour toutes les sessions. |
| Incident de l'essai SQL de la session Carte QR | Consigné par cette session dans le journal des observations (0470). Pas de document d'incident séparé dans le dépôt. Rien n'a été reproduit. |
| Vérifier `package.json`, `package-lock.json`, `vite.config.js` avant toute fusion | Noté : les trois fichiers sont modifiés par cette branche (section 5). À revoir contre `main` le jour de la fusion. |
| Branche et worktree séparés, travail des autres sessions préservé | Fait. Aucun fichier du dossier principal n'a été modifié. |
| Architecture extensible vers une « Samper Sandbox » | Prévue : générateur à tailles variables, port de simulacre réservé, gardes réutilisables par d'autres chantiers. Rien de plus construit, comme demandé. |

Proposition : un complément court de P0-A pour les points 1, 3 et 4 (règles Storage reconstituées et testées, petit serveur local sur le port 54399 qui journalise les notifications et SMS simulés, document de gouvernance), avant d'ouvrir P0-B.
