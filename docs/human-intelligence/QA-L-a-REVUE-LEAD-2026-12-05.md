# QA-L-a : revue du Lead (05.12.2026)

Livraison relue : `QA-L-a-2026-12-05.md` et le plan `B1-QA-PLAN-2026-12-05.md` à `02b84d67`, avec les commits `fec4679a`, `d410233f`, `c8c93db1`, `2a6e8fdf`, `ab7aec36`, `a349669a`, `56329306` et `f9fc41fa` sur `hi-b1qa`.

## 1. Verdict

QA-L-a est accepté. QA-L-b attend la mise en ligne de RH-R1 dans Démo, puis mon signal.

## 2. Ce que j'ai vérifié moi-même

- **Manifeste (`f9fc41fa`).** Les fiches de M1 à M5 sont au statut `appliquee`, avec les versions `20261205021545`, `20261205021729`, `20261205022003`, `20261205022347` et `20261205022652` : ce sont celles de ma pose. L'étage P0 de P0-B-E3-B garde `20261204215756`. `node --test devenv/tests/synchronisation.test.mjs` passe 14 tests sur 14.
- **Table des empreintes du dossier B1-PROD-G1G2.** J'ai refait le calcul depuis `devenv/supabase/releves-attendus.json` pour les six états G1G2 : chaque case correspond, requête par requête. Ma remarque de la revue de B1-PROD-G1G2 (section 5) est levée.
- **Bilan de la batterie de reprise** (`devenv/.batterie/2026-12-05_02-34-08/bilan.json`). Le premier passage a quatorze commandes à code 0. Les nombres sont ceux du dossier : 1613 tests unitaires, 281 tests RLS et 13 à faire, 65 tests de schéma, 19 e2e, 35 PWA.
- **Recherche de secrets** sur `origin/main...hi-b1qa` (295 fichiers). Deux motifs trouvés, tous deux factices : ce sont les cas d'essai du détecteur dans `devenv/tests/garde.test.mjs`, lignes 63 et 64. Aucun fichier `.env`, aucune clé réelle.

Je n'ai pas rejoué ma batterie. La base locale est réservée à RH-R1 cet après-midi. Le passage complet et vert de P0-B1, avec le bilan lisible, suffit pour ce lot.

## 3. Arrêt de la batterie au second passage

L'arrêt vers 3 h 19 UTC tombe en même temps que la remise de mon message à P0-B1 (consigne « livre QA-L-a puis arrête-toi, libère la base »). Le lien n'est pas établi, mais la coïncidence suffit à poser une règle. À l'avenir, je n'envoie pas de message à une session qui tient le verrou de la base pendant une batterie. J'attends que le verrou soit rendu, ou je pose le fichier `ARRET`.

La remise en état est correcte : worktrees retirés par la commande du dépôt, base reconstruite et remise au semis, schéma comparé sans écart, empreinte de garde `88cb1550…` retrouvée, verrou rendu ensuite. Le verrou mortel non vérifié est accepté : aucune commande ne tournait encore sur la base au moment de la remise en état.

## 4. Décisions sur la section 10

| N° | Décision |
| --- | --- |
| 1 | Accepté : R-03 requête 2, R-07 requête 2 lue par sa règle, R-12 en données. À reporter au plan à sa prochaine retouche, au début de QA-L-b. |
| 2 | Accepté. C'est le correctif en ligne depuis `c009c9d8`. |
| 3 | Accepté. Inscrit en B2-AUTH, sans changement ici. |
| 4 | Accepté. Sur le poste du consultant, la vraie liste se relit après la connexion. |
| 5 | Accepté. La batterie complète, deux passages avec `--enregistrer`, ouvre QA-L-b et écrit la référence `attendus-batterie.json`. |

## 5. Section 11, point 1 : pousser `hi-b1qa`

La gouvernance interdit de pousser une branche HI tant qu'une preview peut tourner sur la base de production. Le commit suivant pose une garde dans `vercel.json` : `git.deploymentEnabled` à `false` pour `hi-b1qa`, `hi-*`, `hi/**` et `feat/hi-*`. Vercel ne crée alors aucun déploiement pour ces branches. La garde est lue dans le commit poussé : toute branche tirée de `hi-b1qa` en hérite. Sur `main`, elle ne change rien, car aucune de ces règles ne vise `main`.

Le push vaut sauvegarde de la branche, sur l'accord écrit de Jérémy (« commit et push »). Je vérifie ensuite sur Vercel qu'aucun déploiement n'a été créé. Si la garde ne tenait pas, j'annule le déploiement et je le signale à Jérémy.

## 6. Suite

1. RH-R1 a la base locale. P0-B1 reste à l'arrêt.
2. Après la mise en ligne de RH-R1 : QA-L-b, en commençant par la batterie de la décision 5.
3. P0-B-13 attend la réponse du support Supabase.

Fin de la revue de QA-L-a.
