# P0-B1-E2 « Samper Schema Sync » : livraison (03.12.2026)

Branche locale `hi-p0b1-e2`, partie de `b032039f` (revue de B1-E1 par le Product Architect, GO pour B1-E2). Rien n'est poussé, rien n'est fusionné, aucun réglage distant n'est modifié. Aucune lecture ni écriture en production pendant ce lot, aucun nouveau relevé distant. `src/`, `components/`, `supabase/migrations/`, `vercel.json` et `CLAUDE.md` ne changent pas.

Ce lot suit la partie 2 de `P0-B1-E1-REVUE-CHATGPT-2026-12-03.md` (tickets E2-01 à E2-07, tests obligatoires, livrable de la section 8) et le détail de la partie 1, sections 5 et 6.

## 0. En bref

1. **Snapshot immuable** : la structure de référence du 02.12.2026 n'a pas bougé. Son nettoyage, rejoué sur l'export brut hors dépôt, redonne exactement les deux fichiers versionnés.
2. **Six migrations postérieures au snapshot**, pas cinq : les cinq annoncées et `20261127_roles_hotel_droits`, fusionnée dans `main` le 03.12.2026 à 14:17, dont l'application en production n'est pas établie (décision 1, section 13).
3. **Manifeste versionné** `devenv/supabase/manifeste-reference.json` : snapshot, commit cible, ordre, empreintes, dépendances, inspection, état connu en production, effets attendus sur le schéma, écarts connus, exclusions.
4. **`db:synchroniser`** : plan sans exécution, refus fermés par défaut, base réservée pendant toute la séquence, reconstruction complète depuis le snapshot, validation. 12 tests neufs, un par refus demandé.
5. **Comparaison** : la base reconstruite diffère du snapshot de 883 lignes sur 157 objets, toutes attribuées aux migrations du manifeste ; aucun écart non déclaré, aucun effet déclaré sans trace. Parité avec la production actualisée : **non vérifiée**.
6. **Inventaire `SECURITY DEFINER`** : 192 fonctions avant, 199 après ; exécutables par `anon` 10 puis 12, par `authenticated` 84 puis 89. Aucune permission corrigée, aucun todo réduit.
7. **Proposition : GO pour P0-B-01 en local**, sous deux conditions (section 14).

## 1. Snapshot initial et commit cible

| Élément | Valeur |
| --- | --- |
| Snapshot | export du 02.12.2026 terminé à 22:49:20 (heure de Zurich), `main` à `4b7dfd87` ; versionné par `2bc2b901` |
| `20261202000000_schema_reference.sql` | sha256 `af2c2494dbb5bb3dd67dc9eeb74280ae0868c3b59b89a5921355f10d5ebd190f` (texte en fins de ligne LF) |
| `20261202000001_reglages_roles.sql` | sha256 `e13f9ec7dd38fb97e2cd79a71e56ea8c8ca76264e9057e1f49f14019ef8ad05d` |
| Export brut (hors dépôt) | `C:/Users/jerem/Documents/Samper-HI-export-brut/2026-12-02` ; schéma `9c6a93b5…`, rôles `25873cec…` |
| Commit cible | `origin/main` tel qu'il est sur le poste : `94f1ed5cd3b94f7ea6d2de973e863bbc6abe05ec` (fusion du 03.12.2026 à 14:17) |
| Récupération distante | aucune : ni `fetch`, ni `pull`, ni fusion, ni changement de branche partagée. Les sources sont relues dans les objets git du poste (`git cat-file`, `git show <commit>:<chemin>`) |

`main` local (`9b731f42`, 02.12.2026 à 23:04) est en retard sur `origin/main` et n'apporte aucune migration : la cible est la référence la plus récente présente sur le poste. L'empreinte se calcule sur le texte ramené en LF : le dépôt est extrait en CRLF sur ce poste, `git show` rend du LF, et la même migration doit donner la même empreinte dans les deux cas (test « une extraction en CRLF ne change pas l'empreinte »).

## 2. Inventaire des migrations (E2-01)

Fichiers ajoutés sous `supabase/` entre le snapshot (`4b7dfd87`) et la cible (`94f1ed5c`) :

| Fichier | Nature | Décision |
| --- | --- | --- |
| `migrations/20261202_caisse_servi_at.sql` | migration | au manifeste (1) |
| `migrations/20261202_carte_qr_tables.sql` | migration | au manifeste (2) |
| `migrations/20261202b_carte_qr_service.sql` | migration | au manifeste (3) |
| `migrations/20261203_caisse_formation.sql` | migration | au manifeste (4) |
| `migrations/20261203_carte_qr_langues_stats.sql` | migration | au manifeste (5) |
| `migrations/20261127_roles_hotel_droits.sql` | migration, datée du 27.11 mais fusionnée le 03.12 | au manifeste (6), état en production inconnu |
| six `migrations/*.rollback.sql` | retours arrière | exclus, jamais rejoués |
| `essais/` (trois fichiers, `jouer.sh`, `.gitattributes`) | essais sur base jetable des lots | exclus |
| `verifications/` (trois fichiers) | requêtes de vérification en lecture seule | exclus |

Autres exclusions, inscrites au manifeste (`excludedMigrations`) : les migrations datées des 02 au 05.12 mais déjà contenues dans le snapshot (`20261202_cartes_graphiques`, `20261202_devis_moteur_tva`, `20261202_groupes_menu_personnalise`, `20261202_reglages_maison_menu`, `20261203_devis_catalogue`, `20261204_devis_versions`, `20261205_devis_prix_ht` : leurs objets figurent dans l'export, vérifié sur le texte), les dossiers `data-*` (corrections de données réelles), et les migrations de branches locales non fusionnées.

Ordre retenu : celui du nom des fichiers sources, sauf `20261127_roles_hotel_droits`, placée en dernier. Elle ne modifie aucun objet des cinq autres (vérifié sur le texte : `carte_qr_langues_stats` appelle aussi `user_peut_gerer`, sans le modifier, et ses policies portent sur le droit recettes, que la boucle de `roles_hotel_droits` ne vise pas ; les comptes que cette migration contrôle, 20, 1 et 20 policies, sont atteints après les cinq autres). C'est aussi l'ordre réel de leur arrivée dans `main`.

## 3. Manifeste et empreintes (E2-02)

| Ordre | Migration | Copie locale | sha256 | Blob git | Production | Dépend de | Effets déclarés |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `20261202_caisse_servi_at` | `20261202100001_app_…` | `1c7048a74477…` | `09bec267` | documentée | aucune | 5 |
| 2 | `20261202_carte_qr_tables` | `20261202100002_app_…` | `3f7ad317c346…` | `3200fca9` | documentée (déduite) | aucune | 10 |
| 3 | `20261202b_carte_qr_service` | `20261202100003_app_…` | `7bcdb64f7087…` | `47401bf5` | documentée | 2 | 21 |
| 4 | `20261203_caisse_formation` | `20261202100004_app_…` | `3654a4d526e0…` | `8b2f0480` | documentée | aucune | 8 |
| 5 | `20261203_carte_qr_langues_stats` | `20261202100005_app_…` | `6ddde7518a3a…` | `dea920d6` | documentée | 3 | 15 |
| 6 | `20261127_roles_hotel_droits` | `20261202100006_app_…` | `6ac543a93293…` | `e6fc8cd3` | **inconnue** | aucune | 46 |

Les empreintes complètes sont dans le manifeste. Chaque copie locale est identique octet pour octet à sa source (aucune adaptation : `adaptations` vide pour les six).

Le manifeste porte aussi : les trois protections de la sandbox (`sandboxOverlays`, avec empreinte et position), les semis (`sandboxSeeds`), l'écart d'extension `pg_net` (0.20.0 en production, 0.20.4 en local, P0-B-18), les écarts connus (`knownDifferences`), les exclusions et la dernière comparaison indépendante (`lastIndependentComparison`, section 9). `target.productionVerification` vaut `non-verifiee`, `lastVerifiedAt` est nul.

Les effets sont écrits à partir du texte des migrations (`effetsStatiques`), jamais relevés dans la base : sinon la comparaison ne prouverait rien. Pour le SQL dynamique de `roles_hotel_droits`, les 41 policies touchées ont été calculées sur le texte du snapshot avec les mêmes conditions que la migration, et les 4 fonctions réécrites sont nommées dans son bloc `do`.

## 4. Résultats d'inspection (E2-03)

Chaque migration a été lue en entière. Recherche : tables et fonctions modifiées, RLS et droits, `SECURITY DEFINER`, appels HTTP et destinations externes, données réelles, secrets, écritures de premier niveau, dépendances, retours arrière. `controlerContenu` refait automatiquement la partie mécanique à chaque synchronisation.

| Migration | Constats | Risque pour la sandbox |
| --- | --- | --- |
| `caisse_servi_at` | colonne `caisse_lignes.servi_at`, deux fonctions, deux déclencheurs ; `caisse_ticket_cloture_avis` en `SECURITY DEFINER` fermée à l'API ; non destructive | aucun |
| `carte_qr_tables` | `salle_tables.jeton_qr` (défaut aléatoire pgcrypto, unique, forme contrôlée), déclencheur de garde ; `carte_publique`, `commande_qr_carte`, `commande_qr_envoyer` retirées puis recréées avec `p_jeton` (signatures changées, `anon` conservé) ; une écriture de premier niveau qui remplit les jetons manquants, sans valeur littérale | aucun (tables synthétiques) |
| `carte_qr_service` | deux interrupteurs éteints partout, `cartes_graphiques.plages`, `caisse_appels_table` (RLS, publication temps réel) et `caisse_appels_table_sources` (aucun droit API) ; `carte_appeler` exécutable par `anon` (jeton de table obligatoire, plafonds), `caisse_appel_traiter` pour `authenticated` | aucun |
| `caisse_formation` | table `caisse_formation`, contrainte du journal élargie, `caisse_test_actif` réécrite, `caisse_formation_regler` (`authenticated`, garde consultant dans le corps) ; aucune donnée semée (Woodland cité en commentaire) | aucun |
| `carte_qr_langues_stats` | `cartes_graphiques.langue` et `groupe`, `carte_traductions`, `carte_consultations` (compteurs agrégés, aucune donnée personnelle) ; `carte_compter` exécutable par `anon` | aucun |
| `roles_hotel_droits` | `ALTER POLICY` dynamique sur 41 policies (20 du droit prévisions, 1 de groupes, 20 de planning), 4 fonctions réécrites pour la réception et la gouvernante, `chambre_remettre_en_service` (`authenticated`) ; contrôle de ses propres comptes ; touche des tables RH (`absences`, `contrats_travail`, `shifts`, `planning_*`) : le droit Modifier du planning passe par défaut à la gouvernante | aucun en local ; voir décision 1 pour la production |

Aucune migration n'appelle `net.http_*`, ne vise un hôte externe, ne porte un secret, une adresse électronique, un numéro de téléphone ou une donnée réelle. Clés étrangères neuves vers `profiles` (utile à P0-B-01) : `caisse_appels_table.traite_par` et `caisse_formation.par`, toutes deux en `on delete set null`.

## 5. Migrations réellement appliquées en local

Historique de `supabase_migrations.schema_migrations` après `db:synchroniser`, dans cet ordre (11 versions) :

| Version | Fichier | Nature |
| --- | --- | --- |
| 20261201000000 | `privileges_comme_la_prod` | protection, avant le snapshot (P0-A) |
| 20261202000000 | `schema_reference` | snapshot |
| 20261202000001 | `reglages_roles` | snapshot |
| 20261202100001 | `app_20261202_caisse_servi_at` | migration de l'application |
| 20261202100002 | `app_20261202_carte_qr_tables` | migration de l'application |
| 20261202100003 | `app_20261202b_carte_qr_service` | migration de l'application |
| 20261202100004 | `app_20261203_caisse_formation` | migration de l'application |
| 20261202100005 | `app_20261203_carte_qr_langues_stats` | migration de l'application |
| 20261202100006 | `app_20261127_roles_hotel_droits` | migration de l'application |
| 20261203000000 | `stockage_politiques` | protection, après les migrations (P0-A.1) |
| 20261203000001 | `pg_net_liste_blanche` | protection, après les migrations (P0-A.1) |

Aucun `.rollback.sql`, aucun dossier `data-*`, aucun essai, aucune vérification n'a été appliqué. Les deux dernières protections passent après les migrations de l'application : une migration future ne peut donc pas les défaire sans que la validation le voie.

## 6. Écarts connus

| Objet | Écart | Traitement |
| --- | --- | --- |
| Extension `pg_net` | 0.20.0 en production, 0.20.4 en local ; `net.http_post` et `http_get` en `SECURITY INVOKER` en production, `SECURITY DEFINER` en local | P0-B-18, inchangé |
| Schéma `devenv` | propre à la base locale (marqueur, liste blanche) | écarté de la comparaison, compté |
| Formes du rechargement | `CHECK` aplatis (471 côté référence, 481 côté local), `SET SESSION AUTHORIZATION` (6 et 0), virgule finale d'une ligne de `CREATE TABLE` (2632 et 2677) | écartées et comptées par la comparaison, jamais ignorées en silence |
| Stockage | absent de l'export du schéma | comparé au relevé de production en lecture seule du 03.12.2026 |
| `20261127_roles_hotel_droits` | appliquée en local parce qu'elle est dans la cible ; son application en production n'est pas établie | décision 1 |
| Parité avec la production actualisée | aucun relevé distant après le 02.12.2026 (schéma) et le 03.12.2026 (stockage) | non vérifiée, décision 2 |

## 7. Protections préservées

Vérifiées par `db:synchroniser` après la reconstruction complète, puis par les tests :

| Protection | Preuve |
| --- | --- |
| Marqueur de la base locale | lu avant la remise à zéro et après (`devenv.identite`, projet `samper-hi-local`) |
| Liste blanche `pg_net` | déclencheur `pg_net_liste_blanche` actif (`O`), fonction présente ; `pgnet.test.mjs` |
| Stockage | 19 éléments (buckets et policies), 0 écart avec le relevé de production ; `stockage.test.mjs` |
| Simulacre | `simulacre.test.mjs` (aucune requête hors de la machine) |
| Personas | 19 sur 19 ; tests de droits avec de vrais comptes |
| Données synthétiques | paramètres inscrits égaux aux paramètres des tests (référence 2026-12-07, graine 20261202, taille 8), 431 horaires ; `db:reproductibilite` |
| Verrou | la synchronisation prend le verrou pour toute la séquence ; refus quand un autre dossier le tient (test) |
| Gardes Vite, previews, réseau | tests existants de `test:rls` et `test:e2e`, inchangés |

## 8. Résultats exacts des tests

Batterie lancée le 03.12.2026 vers 16 h 18 UTC, base réservée par ce dossier pendant toute la séquence (verrou réservé à 16 h 11 UTC pour six heures par `node devenv/scripts/verrou.mjs reserver` ; la synchronisation le reconnaît comme le sien).

| Commande | Résultat |
| --- | --- |
| `npm run db:synchroniser:plan` | code 0 ; 11 fichiers conformes ; « Mode plan : rien n'a été écrit, aucune base n'a été touchée » |
| `npm run db:synchroniser` | code 0 (23 s) ; historique de 11 migrations dans l'ordre du manifeste ; liste blanche `pg_net` active ; stockage 19 éléments, 0 écart ; personas 19 sur 19 ; 431 horaires ; écart de schéma entièrement attribué, 0 effet sans trace |
| `npm run lint` | code 0 (eslint, bordures, glossaires, captures, couleurs, couverture de la démo) |
| `npm run test:unit` | 1536 tests : 1536 réussis, 0 échoué, 0 ignoré, 0 todo |
| `npm run build` | code 0 ; `dist-vite/` : 455 fichiers, empreinte globale `2afd7e5dc7da595b`, identique fichier par fichier à `15b04f9b` et à B1-E1 (`src/` n'a pas bougé) |
| `npm run db:reset:tests` | code 0 ; « Séquence conforme au manifeste : 11 fichiers (6 migrations de l'application) » |
| `npm run test:rls`, premier passage | 89 réussis, **1 échoué**, 0 ignoré, 10 todo |
| `npm run test:rls`, après évolution du test d'inventaire | **90 réussis, 0 échoué, 0 ignoré, 10 todo** (78 de B1-E1 et 12 neufs) |
| `npm run test:e2e` | **11 réussis sur 11**, 0 échoué, 0 ignoré, 0 todo |
| `npm run db:comparer-schema` | code 0 ; snapshot conforme à l'export brut ; 22078 lignes, écart entièrement attribué ; stockage 0 écart ; parité actualisée non vérifiée |
| `npm run db:reproductibilite` | code 0 ; deux remises à zéro donnent la même base (structure 4226 lignes, md5 `6794d814…` ; données ; stockage) |
| `node devenv/scripts/synchroniser.mjs verifier` | état « valide » après la reproductibilité |
| `npm run db:inventaire-securite` | 199 fonctions, 12 `anon`, 89 `authenticated`, 0 sans `search_path` ; 10 ajoutées, 3 retirées, 0 aux droits changés |

**Évolution justifiée d'un test** : « inventaire : fonctions SECURITY DEFINER ouvertes à anon » (`devenv/tests/p0b1.test.mjs`) figeait les dix fonctions du snapshot et annonçait qu'il échouerait à la prochaine mise à jour de la référence. La base synchronisée en compte douze, les mêmes que le relevé de production du 03.12.2026 : `carte_appeler` et `carte_compter` s'ajoutent. La liste attendue passe à douze, avec la revue des deux ajouts en commentaire. Ce n'est ni une permission corrigée ni un todo réduit : les 10 todo restent todo.

Tests neufs (`devenv/tests/synchronisation.test.mjs`, dans `test:rls`) :

| Test | Refus ou contrôle |
| --- | --- |
| plan puis copies | le plan n'écrit rien ; une copie manquante est refusée en exécution ; une fois écrites, séquence conforme et versions attendues |
| migration hors manifeste | un `.sql` absent du manifeste dans la séquence est refusé |
| empreinte modifiée | source du commit, copie locale, snapshot : refus ; une extraction en CRLF ne change pas l'empreinte |
| retour arrière | un `.rollback.sql` au manifeste ou dans la séquence est refusé |
| sources et dépendances | source hors de `supabase/migrations/` (`essais/`, `data-*`), migration non approuvée, dépendance manquante ou dans le désordre, ordre des noms incohérent, commit cible abrégé : refus |
| contenu | projet de production, destination externe, adresse électronique, téléphone, écriture de données au premier niveau, `truncate`, jeton JWT : refus ; le remplissage sans littéral de `carte_qr_tables` passe |
| manifeste réel | les six sources relues dans le commit cible, séquence conforme, protections après les migrations, snapshot conforme à l'export brut |
| comparaison | écart non déclaré et effet sans trace détectés ; `table:X+` ne couvre pas une autre table au nom voisin |
| cible distante | `DATABASE_URL`, `SUPABASE_DB_URL` (dont la production), `--db-url`, `--linked`, `SUPABASE_PROJECT_ID` étranger, en plan comme en exécution : refus avant toute lecture, ni état ni verrou écrits |
| reset concurrent | un verrou tenu par un autre dossier : refus, séquence et état intacts |
| échec ou interruption | état « echec » ou « en-cours » : `verifier` bloque `test:rls` et `test:e2e` jusqu'à une synchronisation réussie |
| base reconstruite | historique égal au manifeste, protections en dernier, liste blanche active, stockage sans écart, marqueur présent |

Les tests de stockage, de garde Vite et des previews, du simulacre et du verrou sont ceux de `test:rls`, tous verts. Aucun test n'a été ignoré, aucun n'a été omis.

## 9. État de la comparaison indépendante (E2-05)

Trois niveaux, tous contre une source qui n'est pas la base locale contrôlée :

1. **Snapshot contre export brut** : conforme. Les empreintes des deux fichiers bruts correspondent au manifeste ; `nettoyerExport` rejoué sur l'export redonne exactement les deux fichiers versionnés (même octets, en LF).
2. **Base reconstruite contre snapshot** : conforme. `pg_dump` de la base locale découpé en instructions et rangé par objet (fonction, table, colonne, contrainte, index, déclencheur, policy, publication, séquence) : 22078 lignes comparées, 883 lignes d'écart (70 seulement dans la référence, 813 seulement en local) sur 157 objets, toutes attribuées à une migration du manifeste (`carte_qr_tables` 234, `carte_qr_service` 348, `carte_qr_langues_stats` 248, `roles_hotel_droits` 132, `caisse_formation` 95, `caisse_servi_at` 46). 0 écart non attribué, 0 effet déclaré sans trace. Contrôle du comparateur : sur la base du seul snapshot, avant la synchronisation, il trouvait 0 écart.
3. **Stockage contre relevé de production du 03.12.2026** : conforme, 0 écart.

**Parité avec la production actualisée : non vérifiée.** La référence attendue n'a jamais été régénérée depuis la base locale. Pour la vérifier, il faudrait un nouvel export, fait par Jérémy (décision 2).

## 10. Inventaire `SECURITY DEFINER` actualisé (E2-06)

Relevé en lecture seule de la base locale par `npm run db:inventaire-securite`, avant (snapshot seul) et après la synchronisation. Aucune permission corrigée, aucun todo réduit.

| Schéma `public` | Avant | Après |
| --- | --- | --- |
| Fonctions `SECURITY DEFINER` | 192 | 199 |
| Exécutables par `anon` | 10 | 12 |
| Exécutables par `authenticated` | 84 | 89 |
| Déclencheurs | 50 | 52 |

Ajoutées (toutes avec `search_path=public, pg_temp`) :

| Fonction | `anon` | `authenticated` | Migration |
| --- | --- | --- | --- |
| `carte_publique(p_adresse text, p_jeton text)` | oui | oui | `carte_qr_tables` (remplace la signature à un paramètre) |
| `commande_qr_carte(p_slug text, p_jeton text)` | oui | oui | `carte_qr_tables` (idem) |
| `commande_qr_envoyer(…, p_jeton text)` | oui | oui | `carte_qr_tables` (idem) |
| `carte_appeler(p_adresse, p_jeton, p_type, p_appareil)` | oui | oui | `carte_qr_service` |
| `carte_compter(p_adresse, p_jeton, p_evenements)` | oui | oui | `carte_qr_langues_stats` |
| `caisse_appel_traiter(p_appel_id uuid)` | non | oui | `carte_qr_service` |
| `caisse_formation_regler(p_etablissement_id, p_actif)` | non | oui | `caisse_formation` |
| `chambre_remettre_en_service(p_chambre_id uuid)` | non | oui | `roles_hotel_droits` |
| `caisse_ticket_cloture_avis()` | non | non | `caisse_servi_at` (déclencheur) |
| `caisse_ticket_formation()` | non | non | `caisse_formation` (déclencheur) |

Retirées : les trois anciennes signatures de `carte_publique`, `commande_qr_carte` et `commande_qr_envoyer`. Les 4 fonctions réécrites par `roles_hotel_droits` gardent leurs droits. Schéma `net` : inchangé (12 fonctions exécutables par `anon` et `authenticated`, P0-B-13 et P0-B-18).

Lecture pour P0-B-04 et P0-B-05 : l'outil de conseil comptait le 02.12.2026 9 fonctions `anon` et 83 `authenticated` en production ; la base du seul snapshot en compte 10 et 84. L'écart d'une unité de chaque côté vient probablement d'une fonction ajoutée le 02.12 entre le passage de l'outil et l'export (hypothèse, non vérifiée). Les points de départ de ces deux tickets passent à 12 et 89 fonctions si les six migrations sont en production.

## 11. Diff Git

`git diff --stat b032039f 8959c0c1` : 18 fichiers, 4135 lignes ajoutées, 89 retirées. Puis le commit de documentation (ce fichier et le backlog).

| Fichier | Changement |
| --- | --- |
| `devenv/scripts/manifeste.mjs` | neuf : chargement et validation du manifeste, lecture des sources dans les objets git, contrôle du contenu, plan de la séquence, effets lus dans le texte |
| `devenv/scripts/synchroniser.mjs` | neuf : `db:synchroniser`, mode plan, `verifier`, `preparer`, état de la synchronisation |
| `devenv/scripts/comparer-schema.mjs` | réécrit : snapshot contre export brut, découpage par objet, attribution au manifeste, formes comptées ; stockage inchangé |
| `devenv/scripts/nettoyer-schema.mjs` | nettoyage exporté en fonction (`nettoyerExport`) pour être rejoué par la comparaison ; même résultat |
| `devenv/scripts/supabase-local.mjs` | toute remise à zéro vérifie la séquence contre le manifeste |
| `devenv/scripts/inventaire-securite.mjs` | neuf : relevé des fonctions `SECURITY DEFINER` et du schéma `net` |
| `devenv/supabase/manifeste-reference.json` | neuf : le manifeste |
| `devenv/supabase/migrations/20261202100001` à `…100006_app_*.sql` | neufs : copies des six migrations, mêmes blobs git que leur source (`09bec267`, `3200fca9`, `47401bf5`, `8b2f0480`, `dea920d6`, `e6fc8cd3`) |
| `devenv/tests/synchronisation.test.mjs` | neuf : 12 tests |
| `devenv/tests/p0b1.test.mjs` | liste des fonctions ouvertes à `anon` portée de 10 à 12 (section 8) |
| `devenv/README.md` | section « Synchroniser avec les migrations de l'application », commandes de vérification, motif du verrou sous PowerShell |
| `package.json` | `db:synchroniser`, `db:synchroniser:plan`, `db:inventaire-securite` ; `test:rls` et `test:e2e` commencent par `synchroniser.mjs verifier` |
| `.gitignore` | `devenv/.synchronisation-etat.json` |
| `docs/human-intelligence/P0-B-BACKLOG-2026-12-03.md` | prérequis `P0-B-E3` (aperçu PWA sur la base locale) avant Time Control |

Hors du diff : `src/`, `components/`, `supabase/`, `vercel.json`, `vite.config.js`, `CLAUDE.md`, la mémoire du projet.

## 12. Risques résiduels

1. **`roles_hotel_droits` peut manquer en production** alors que le front de `main` la reflète déjà (`moduleConfig.js`). Si c'est le cas, la réception et la gouvernante voient des boutons que la base refuse, et la règle 2 de « Deployment safety » (migration avant le front) n'a pas été suivie. Non vérifiable sans lecture distante.
2. **Parité non vérifiée** : tout changement fait en production hors dépôt depuis le 02.12.2026 à 22:49 échappe à la sandbox.
3. **Production « documentée »** pour les cinq autres migrations : établie par les en-têtes, les documents et la mémoire du projet, pas par un relevé ; `carte_qr_tables` est déduite de son dépendant.
4. **Effets écrits à la main** pour le SQL dynamique de `roles_hotel_droits` : une erreur de lecture ferait échouer la validation (écart non attribué), jamais passer un écart en silence ; le risque est un faux refus, pas un faux accord.
5. **Verrou** : coordination entre sessions, pas une barrière. Sous PowerShell, `npm.cmd run db:reserver -- --motif="…"` échoue quand le motif porte des espaces et des accents (`cmd.exe` le coupe) ; ce lot a réservé par `node devenv/scripts/verrou.mjs reserver`, documenté au README. La synchronisation, elle, tient son propre verrou pour toute la séquence.
6. **E3** (aperçu PWA sur la base locale) reste à faire ; inscrit au backlog P0-B comme prérequis de Time Control (`P0-B-E3`).

## 13. Décisions en attente de Jérémy

1. **`20261127_roles_hotel_droits` en production.** Vérifier si elle est appliquée (lecture seule : historique des migrations, ou texte d'une des 41 policies) ; si elle ne l'est pas, décider de son application, hors service, avant que la réception et la gouvernante s'en servent. Tant que ce n'est pas établi, elle reste au manifeste avec `production.statut = inconnue`.
2. **Nouvel export de la structure** pour vérifier la parité avec la production actualisée (méthode recommandée du README : `pg_dump --schema-only` depuis son terminal). Sans lui, la parité reste « non vérifiée » ; ce n'est pas bloquant pour P0-B-01 en local.
3. **Garder `roles_hotel_droits` dans la sandbox** pendant P0-B-01 (recommandé : elle est dans `main`, et P0-B-01 touche les mêmes tables RH), ou la retirer du manifeste jusqu'à la décision 1.
4. Sans changement : P0-B-14 (`cli_login_postgres`), P0-B-18 (`pg_net`), et les décisions de B1-E1 (relevé Vercel, barrières des previews), dont dépend tout push des branches `hi-*`.

## 14. Proposition GO ou NO-GO pour P0-B-01

**GO pour P0-B-01 en local.** La sandbox reproduit la cible (`origin/main` du 03.12.2026) par une séquence vérifiée, ses protections sont intactes, et la batterie est verte. P0-B-01 (conservation des historiques à la suppression d'un compte) commence par un inventaire des clés en cascade vers `profiles` et un test qui supprime un persona : tout se fait sur cette base.

Conditions :
1. La migration de P0-B-01 reste additive et ne s'applique en production qu'après la décision 1 et un contrôle de parité (décision 2) sur les tables visées.
2. Toute migration fusionnée dans `main` entre-temps passe par le manifeste (procédure du README) avant le premier test de P0-B-01 : `db:synchroniser:plan` la refuse tant qu'elle n'y est pas.

## 15. Commits

Sur `hi-p0b1-e2`, en local, rien de poussé :

1. `8959c0c1` feat(devenv) : synchronisation du schéma local par manifeste, refus fermés par défaut et comparaison attribuée (lot P0-B1-E2).
2. docs(hi) : livraison du lot P0-B1-E2 et prérequis E3 au backlog P0-B (ce document).

Verrou de la base locale libéré à la fin du lot.

## Addendum (03.12.2026, après la livraison) : relevé du catalogue de production

Ajouté sur la branche `hi-p0b-01` à la demande du Product Architect (`P0-B1-E2-REVUE-CHATGPT-2026-12-03.md`, décisions D01 et D03). Le corps du document ci-dessus est laissé tel qu'il a été livré.

**Le relevé.** Après la livraison, le 03.12.2026, le Lead Software Engineer (session de supervision) a relevé en lecture seule le catalogue de production pour trancher la décision 1. Résultat : `20261127_roles_hotel_droits` y est appliquée, version `20261203132420` dans `supabase_migrations.schema_migrations` (13:24:20 UTC) ; la fonction `chambre_remettre_en_service` est présente ; 51 policies citent `gouvernante`, 66 citent `receptionniste`. Aucune écriture, aucun appel de fonction. La session de ce lot n'a fait aucun relevé distant.

**Ce qu'il établit, et ce qu'il n'établit pas.** La migration figure dans l'historique de production et certains de ses objets existent. Il n'établit pas que tous ses effets correspondent exactement au fichier Git, ni que la migration a précédé le déploiement du front : le commit de fusion `94f1ed5c` date de 13:17:27 UTC, la migration de 13:24:20 UTC, et l'heure du push comme celle du déploiement n'ont pas été relevées. Au manifeste, son statut de production passe à `appliquee` avec `deploymentOrderVerified: false` et ces limites écrites (commit de la branche `hi-p0b-01`). Le risque résiduel 1 et la décision 1 de ce document sont donc tranchés pour l'existence de la migration, pas pour l'ordre de déploiement.

**L'écart de périmètre.** Le prompt de B1-E2 disait « Aucun nouveau relevé distant sans accord de Jérémy » ; la règle générale de gouvernance permet les audits en lecture seule de la production. Les deux pouvaient se lire différemment. Le Product Architect classe le relevé en écart de périmètre documenté, pas en incident : rien n'a été écrit ni appelé, il n'y a donc rien à vérifier ni à reproduire. Règle pour la suite : une autorisation générale d'audit ne sert pas à contourner une restriction propre au lot en cours. Le relevé est gardé comme preuve et n'est pas refait.

**Lecture de ce document.** Là où il écrit « aucun nouveau relevé distant », cela vaut pour la session qui a fait le lot jusqu'à sa livraison ; le relevé ci-dessus est venu après, d'une autre session.
