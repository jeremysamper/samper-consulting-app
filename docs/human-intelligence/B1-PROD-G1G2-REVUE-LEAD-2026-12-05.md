# B1-PROD-G1G2 : revue du Lead et pose de M1 à M5 en production (05.12.2026)

Revue rendue par le Lead Software Engineer, sans ChatGPT (décision de Jérémy du 04.12.2026). Livraison relue : `B1-PROD-G1G2-2026-12-05.md`, commits `56329306` et `26eb6c11` sur la branche locale `hi-b1qa`, jamais poussée.

Accord écrit de Jérémy, le 05.12.2026 dans la nuit : « M1 à M5, arrêt au 1er écart » ; effets de M1 et de M5 acceptés ; sauvegarde du projet confirmée ; cinq lignes anciennes de documents laissées en place ; relevés R-01 à R-09 en lecture seule autorisés. Rien d'autre n'est couvert : ni M6 à M15, ni le front, ni un push, ni R-18 (publication Realtime), resté hors des requêtes.

## 1. Résultat

Les cinq migrations sont posées en production, dans l'ordre du dossier. Chaque contrôle d'après est conforme aux empreintes de la base de référence locale.

| | Fichier | sha256 vérifié avant la pose | Version inscrite | Contrôle d'après |
| --- | --- | --- | --- | --- |
| M1 | `20261203_historiques_rh_restrict` | `5ae4c765…3c931a` | `20261205021545` | `G1G2-M1` conforme |
| M2 | `20261203_hotel_affectation_garde` | `146976a5…3af0` | `20261205021729` | `G1G2-M2` conforme |
| M3 | `20261203_documents_ecriture_droits` | `9f6a9335…6ec1da3` | `20261205022003` | `G1G2-M3` conforme |
| M4 | `20261204_documents_fichiers_orphelins` | `08224080…6ddead3a` | `20261205022347` | `G1G2-M4` conforme |
| M5 | `20261203_comptes_desactives` | `b2d526d9…3f728c67` | `20261205022652` | `G1G2-M5` conforme |

Chaque comparaison rend un seul écart, R-18, absent par construction (hors de l'accord). R-07 requête 2 est lue par sa règle : `on_auth_user_deleted` présent sur `auth.users`, avec `handle_user_delete()`, vérifié après M5.

## 2. Méthode de pose

- Comparaison `G1G2-avant` en production avant M1 : conforme, hors R-18.
- Une migration par appel. En tête de l'appel, un bloc vérifie le sha256 du texte exact du fichier et lève une exception s'il diffère : rien n'est appliqué. Pour M3 et M4, les filets de commentaires en U+2500 sont reconstitués dans ce bloc par `repeat(chr(9472), n)` ; la reconstitution donne le même sha256 en local.
- Le texte exécuté est celui du fichier, avec son `begin`, son `lock_timeout` de 3 s, ses gardes et son `commit`. Seuls l'en-tête de commentaires et les commentaires hors des corps de fonction sont omis. Les blocs de relevé de fin de M3 et de M4, qui ne font qu'un `raise notice`, sont joués à part en lecture seule (section 3), parce que l'outil ne rend pas les avis. Les corps de fonction sont identiques au fichier : R-02 et R-03 mesurent `pg_get_functiondef` et concordent.
- Une ligne d'historique par migration dans `supabase_migrations.schema_migrations`, version prise à l'horloge UTC.
- Après chaque pose, relevés R-02 à R-07 et comparaison `G1G2-M<n>` avant de passer à la suivante.

## 3. Relevés d'application (lecture seule, agrégats)

- M2 : les relevés X-M2 rendent tous 0.
- M3 : 5 lignes de documents hors de leur maison ou vers une pièce d'achat, 0 objet sous `achats/` hors de la forme attendue. Attendu du dossier : 5 et 0.
- M4 : 0 fichier sans ligne, 0 chemin suivi par plusieurs lignes, 5 lignes incohérentes, 5 lignes sans fichier. Attendu : 0, 0, 5, 5. Journal `documents_fichiers_retires` : 0 ligne, RLS active, aucun droit de lecture pour `anon` ni `authenticated`.
- M5, juste avant la pose : 0 profil actif sans rôle, 0 `actif` nul, 0 rôle inconnu.

Les cinq lignes sont les lignes anciennes du 10.04.2026 relevées par R-09. Elles restent en place, comme Jérémy l'a choisi.

## 4. Décisions du Lead sur la section 10 du dossier

| N° | Décision |
| --- | --- |
| 1 | Accepté : les 150 échecs de `test:rls` dépendent de M6 à M15 ou de l'état de la base ; l'exercice des retours arrière (20 gestes conformes) couvre ce que ces tests n'atteignent pas. |
| 2 | Accepté : R-03 mesuré sur `prosrc`, R-08 lu « membre ou `supautils.policy_grants` ». L'écart R-07 est clos : 74 clés vers `profiles` en production comme en local, même md5. Le chiffre de 76 donné d'abord par le Lead était une erreur de compte de sa part, corrigée par un `count(*)`. |
| 3 | Fait : `G1G2-avant` conforme avant M1. |
| 4 | Fait : fenêtre de nuit du 05.12.2026, de 2 h 15 à 2 h 27 UTC, ordre M1 à M5, contrôle entre chaque. |
| 5 | Accepté : les trois colonnes Hôtel non gardées et le message brut de M1 à l'écran (« Suppression impossible : … shifts_user_id_fkey ») vont en B2. |

## 5. Remarques sur le dossier

- **Table des empreintes courtes de la section 3.** Ses huit caractères ne suivent pas les attendus du JSON (exemple : R-02 avant `74be1697` dans la table, `d41d8cd9` dans `releves-attendus.json`). La comparaison par `releves-attendus.mjs comparer` fait foi et a seule servi. À corriger ou à retirer à la prochaine reprise du dossier.
- **Avis attendus.** L'outil de production ne rend pas les `raise notice`. Les relevés de fin de fichier se rejouent donc en `select`, comme ici. À noter dans le gabarit des prochains dossiers de pose.

## 6. Ce qui change pour les équipes, dès maintenant

- Supprimer un compte qui a un historique est refusé ; on le désactive. Le message affiché reste brut jusqu'au correctif de B2.
- Un compte désactivé perd ses messages, ses réglages, ses journaux hors ligne, ses messages vocaux, ses appels et le pointage de ses horaires. Il lit encore sa fiche et voit l'écran « compte désactivé ».
- Documents : remplacer, déplacer ou supprimer demande le droit « Modifier » du module ; un fichier sans ligne n'est plus lisible par la maison.
- Hôtel : les affectations passent par la garde de M2.
- Aucun front n'en dépend ; le front en ligne (`6dcc042a`) reste valable.

## 7. Point ouvert à porter à Jérémy

D12 a montré une exposition réelle dans le front en production : sur un appareil partagé, la liste des comptes (huit personnes d'une autre maison) reste lisible dans la session suivante. Le correctif est local (`2a6e8fdf`, sur `hi-b1qa`) et n'est pas poussé. Il partira avec l'accord écrit de Jérémy, après la revue de QA-L-a.

## 8. Retours arrière

Non exercés en production. Fichiers prêts, empreintes au dossier. Ordre inverse seulement (M5 d'abord), sur décision écrite de Jérémy, hors service. Ceux de M3 et M4 rouvrent un défaut ; celui de M1 ne rend aucune donnée.

## 9. Suite

1. P0-B1 inscrit les cinq poses au manifeste (`statut` « appliquee », version de la section 1, preuve « revue du Lead du 05.12.2026, contrôles après application conformes »).
2. Revue de QA-L-a : `fec4679a`, `d410233f`, `c8c93db1`, `2a6e8fdf`, `ab7aec36`.
3. Puis QA-L-b, QA-L-c et QA-L-d. M6 à M15 et le front restent hors production jusqu'à la fin de QA-L et l'accord écrit de Jérémy pour chaque pas.

Fin de la revue de B1-PROD-G1G2.
