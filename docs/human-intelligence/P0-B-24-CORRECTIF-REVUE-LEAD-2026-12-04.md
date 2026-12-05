# P0-B-24-CORRECTIF : revue du Lead, étapes 1 à 3 acceptées localement, étape 3b puis étape 4 ouvertes (04.12.2026)

Revue rendue par le Lead Software Engineer, sans ChatGPT (décision de Jérémy du 04.12.2026), sur les décisions D-24-1 à D-24-7 de `P0-B-24-REVUE-LEAD-2026-12-04.md`. Livraison : branche locale `hi-p0b24-correctif`, tirée de `e39f4a0c`, sept commits (`e587c230` à `4742578b`), jamais poussée. Document de livraison : `P0-B-24-CORRECTIF-2026-12-04.md`.

## 1. Contrôles du Lead

Batterie du Lead rejouée sur `4742578b`, base locale réservée par le verrou, le 04.12.2026 de 22 h 14 à 22 h 34 (heure de Zurich), tous les codes à 0 :

| Commande | Résultat |
| --- | --- |
| `lint`, `build`, `build:localpwa` | 0 |
| `test:unit` | 1601 réussis, 0 échec, 0 todo |
| `db:synchroniser:plan` | 28 migrations conformes, dont `20261202100022` à `24` (empreintes `d3e5c9367f28`, `c8a0b4fd5553`, `80e48eb90544`) |
| `db:synchroniser`, `db:reproductibilite`, `db:comparer-schema` | 0 ; écart de schéma entièrement attribué, 0 effet déclaré sans trace ; deux remises à zéro donnent la même base |
| `db:reset:tests` puis `test:rls`, deux passages | 348 réussis (287 comportement, 61 schéma), 0 échec, 0 ignoré, 13 todo antérieurs au lot, à chaque passage ; 0 verrou mortel |
| fichiers du lot seuls (`achats-inventaire-audit`, `achats-inventaire-garde`) | 31 réussis, 0 échec, 0 todo |
| `test:e2e` | 19 réussis |
| générations PWA puis `test:pwa` | V0 `1603b15e`, V1 `8070a382`, V2 `4742578b` ; 25 réussis ; générations retirées après |
| `db:inventaire-securite` | 216 fonctions SECURITY DEFINER, 12 exécutables par anon, 100 par authenticated |
| droits de `etablissements` (étage P0 de E3-B, toujours en place) | DELETE refusé à authenticated et à anon ; policies `etabs_insert`, `etabs_read`, `etabs_update` |
| journal du serveur local | 0 « deadlock » |

Les chiffres sont ceux de la livraison, au test près.

Relecture du code :
- Les trois migrations suivent le modèle demandé : une transaction, `lock_timeout` de 3 s, garde de forme avant tout changement (état d'avant ou d'après, tout autre état refusé par un message nommé), garde des droits effectifs après, retour arrière rejouable. Aucune donnée existante n'est touchée.
- Étape 1 : la garde de colonnes juge d'abord la facture réglée (P0-B-24-03 en tête, D-24-2), puis la maison fixe, puis l'exclusion, à la création comme à la modification, puis `created_by`, posé par la base. La correction de la revue de sécurité (création d'un document déjà exclu) garde le renvoi par upsert d'un document déjà exclu : c'est juste, l'upsert passe d'abord par la branche d'insertion avec la ligne proposée.
- Étape 2 : D-24-3 tenu, la pièce d'un document enregistré n'est retirée par aucun compte ; la lecture suit le document (Inventaire ou Comptabilité), sans document le déposant ou « Modifier ».
- Étape 3 : les trois RPC passent en SECURITY DEFINER avec un `search_path` vide, des noms qualifiés, l'identité lue par `auth.uid()` et leurs propres contrôles de maison, de droit et de statut avant toute écriture. Chaque refus est inséré au journal avec sa raison avant la réponse (D-24-5). Le rejeu d'un `client_uuid` déjà jugé rend `duplicate` sans seconde écriture. Exécution retirée à `public` et `anon`.
- Gardes et chemins de service : `achats_documents_garde_colonnes` et `inventaires_garde` laissent passer une écriture sans session (`auth.uid()` nul : clé de service, maintenance, `pg_cron`). Relevé dans le dépôt : aucune Edge Function ni route `api/` n'écrit `achats_documents`, `inventaires` ou les journaux hors ligne (`alerts-evaluator` lit seulement les inventaires validés). La vitrine de démonstration écrit ces tables par ses scripts de semis, sous `postgres` et sans session, et sa tâche horaire `vitrine.rattraper()` avance les dates en `session_replication_role = replica`, déclencheurs éteints : un inventaire validé de la vitrine continue d'avancer. La maintenance et les tâches ne sont donc pas bloquées. Contrepartie, inscrite en réserve R8 : tout futur chemin serveur qui écrit ces tables refait lui-même les contrôles de droit.

## 2. Verdict : étapes 1 à 3 acceptées localement

Les étapes 1 à 3 tiennent D-24-1 à D-24-7. Les deux corrections issues de la revue de sécurité automatique sont réelles et testées. Les neuf todo de l'audit sont devenus de vrais tests, et le vrai V1 installé reçoit des refus propres sans rien perdre côté base.

Réserves :
- R7 : aucune des trois étapes ne peut partir seule en production. Elles attendent P0-B-11, P0-B-23 et P0-B-20, dont aucune n'est en production au 04.12.2026. Les gardes de forme refusent d'elles-mêmes un ordre faux, sans rien faire.
- R8 : chemin sans session, voir la relecture ci-dessus.
- R9 : un comptage hors de la maison du compte répond `inventaire_absent`, mais le journal garde `hors_maison`, et la policy `inventaire_saisies_offline_select_own` laisse l'auteur relire sa propre ligne. Un compte qui devine l'identifiant d'un inventaire d'une autre maison (`'inv-' + Date.now()`) apprend qu'il existe. L'identifiant porte déjà sa date de création, chaque essai est journalisé sous le nom du compte, et rien d'autre ne fuit : accepté en l'état, inscrit au backlog P0-B.
- R10 : parcours non vérifiés de la section 11 de la livraison (lecture IA de l'import, écrans rôle par rôle, export fiduciaire, R3, V0 et V2, iPad, Realtime, H-1 à H-4). L'étape 4 en reprend une partie ; le reste va à B1-QA.

## 3. Décisions du Lead

| N° | Décision |
| --- | --- |
| D-24C-1 | Accepté : réponse `inventaire_absent` à un comptage hors maison, journal `hors_maison` (réserve R9). |
| D-24C-2 | Garde maintenant, pas à l'intégration : une étape 3b de ce lot ajoute à `20261204_documents_fichiers_orphelins.sql` (P0-B-23) une garde de forme qui refuse, par un message nommé et sans rien faire, quand `document_fichier_lisible` ou `documents_stockage_ecriture` ont déjà la forme posée par l'étape 2. P0-B-23 n'est pas en production : son fichier peut encore changer. Une garde remise à l'intégration est une garde oubliée. |
| D-24C-3 | Même décision pour `20261203_comptes_desactives.sql` (P0-B-20) face à l'étape 3. La garde reconnaît la forme des policies posée par l'étape 3, pas la seule colonne `raison`, que le retour arrière de l'étape 3 garde : après ce retour, le rejeu de P0-B-20 doit repasser. |
| D-24C-4 | Accepté dans le lot : création d'un document exclu refusée sans « Modifier », maison fixe d'un inventaire. |
| D-24C-5 | Accepté : insertion des journaux restreinte (`applique = false`, `raison` nulle) plutôt que retirée. |
| D-24C-6 | Accepté : trois SECURITY DEFINER exécutables par `authenticated`, justifiés (section 2.4 de la livraison) et relus. |
| D-24C-7 | Confirmé comme exigence de l'étape 4 : au rejeu, chaque `not_applied` et chaque `stale` est annoncé à la personne en une phrase simple, l'inventaire est relu, la quantité refusée quitte l'écran, et le geste entre dans la liste locale de régularisation (D-24-5). |
| D-24C-8 | Feu vert pour l'étape 4 après l'étape 3b, R3 reproduit en localpwa avant de toucher `inventaireSync.js`. |

## 4. Décisions réservées à Jérémy

Inchangées, à fixer à l'intégration : DJ-24-5 (fenêtre hors service et consigne à la brigade sur les comptages hors ligne en cours), DJ-24-6 (mise en production de P0-B-11, P0-B-23 et P0-B-20 d'abord, chacune sur sa livraison), DJ-24-4 (relevés de production), DJ-24-7 (lecture de `origin` pour R4), DJ-24-3 (durées de conservation, après avis de la fiduciaire).

## 5. Suite

1. Étape 3b, sur `hi-p0b24-correctif` : les deux gardes de D-24C-2 et D-24C-3, empreintes calculées sans retours chariot ou repère équivalent, manifeste mis à jour, tests (rejeu refusé et état inchangé ; première application et rejeu de chaque migration ancienne toujours permis ; rejeu de P0-B-20 permis après le retour arrière de l'étape 3).
2. Étape 4 (front), section 3.4 du plan et D-24C-7, R3 reproduit d'abord, sur la même branche, puis batterie complète en deux passages et essais localpwa sur V1 et V2.
3. P0-B-13, puis B1-QA.

Hors de ce lot : la mise en production anticipée de la migration de l'étage P0 de P0-B-E3-B, seule (DJ-E3B-1, accord écrit de Jérémy), est prévue cette nuit hors service, selon la procédure de la livraison de P0-B-E3-B. Son résultat sera noté dans la revue suivante.

Fin de la revue P0-B-24-CORRECTIF.
