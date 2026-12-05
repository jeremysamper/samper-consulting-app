# QA-L-c : revue du Lead (05.12.2026)

Livraison relue : `QA-L-c-2026-12-05.md`, commits `ff61f943`, `cfd20d68`, `446a84ff`, `7156582e`, `af5b066a`, `9a01221d`, `8afedbd8` et `2b9c4ed5` sur `hi-b1qa`, et la section du backlog P0-B pour QALC-1 à QALC-17.

## 1. Verdict

QA-L-c est accepté. QA-L-d peut commencer.

## 2. Ce que j'ai vérifié moi-même

- **Bilan de la batterie** (`devenv/.batterie/2026-12-05_11-54-09/bilan.json`) : les 28 commandes rendent le code 0, aucun verrou mortel. Les deux passages ont les mêmes nombres : 1613 tests unitaires, 307 tests de comportement (13 à faire), 65 tests de schéma, 19 e2e, 52 PWA. La référence est réécrite (`8afedbd8`).
- **Code de l'app.** Seuls les cinq glossaires changent dans `src/` (QALB-9 et PV-26). Aucun fichier d'`api/`, de `supabase/`, `vite.config.js`, `vercel.json` ni `components/` n'est touché.
- **`af5b066a`** : seul le dossier de sortie de `test:e2e` change (`e2e/playwright.config.mjs`).
- **Backlog** : QALC-1 à QALC-17 sont inscrits. Les comportements figés sont annoncés comme tels dans le titre de leur test.
- **État rendu** : verrou de la base libre, base en G1G2.

## 3. Décisions sur la section 11

| N° | Décision |
| --- | --- |
| L-C-1 | Correctif par une opération serveur de déplacement, dans le lot P0-B-23, comme le plan le prévoit. Une policy ne peut pas comparer l'ancien et le nouveau chemin, et un déclencheur sur `storage.objects` toucherait un objet géré par Supabase : écarté. Priorité 2, car aucun droit n'est gagné. Le test passera de « figé » à « refusé ». |
| L-C-2 | Accepté. QALC-2 en priorité 1 (relecture d'un fichier réservé après sa suppression), QALC-3 et QALC-4 en priorité 2, dans le même lot que L-C-1, avant la validation finale de B1. |
| L-C-3 | Risque accepté par écrit pour la durée de validité d'un lien d'envoi signé, à inscrire dans QALC-5. Un lien émis ne se révoque pas un par un. Le lot P0-B-23 vérifie que la durée demandée par l'app est la plus courte utile. |
| L-C-4 | QALC-9 et QALC-11 : purge des caches de données au retrait d'une maison et à « Accès suspendu », priorité 2, avec P0-B-20. QALC-10 : la permission par personne reste un droit d'écran ; la lecture des horaires par toute la maison est voulue. QALC-12 : je recommande d'accepter le risque, puisque la RLS refuse tout. La décision revient à Jérémy (DJ-QA-6). |
| L-C-5 | Accepté par écrit : la vitrine écrit seulement dans Démo, par `vitrine.lignes`. Rappel : RH-R1 est allumable dans Démo. Une demande restée ouverte d'un jour à l'autre sur un horaire semé ne se valide plus, et le chef annule. |
| L-C-6 | Accepté. |
| L-C-7 | QALC-16 s'instruit en QA-L-d sur le banc, comme un constat de cause : clic intercepté ou bouton vraiment inerte. Si le bouton est inerte, un lot séparé sur `main`, avec `samper-web-builder`, puis un iPad (PV-31). Un bouton « Mettre à jour » inerte bloquerait les mises à jour des appareils installés. |
| L-C-8 | PV-22 va en B2. |
| L-C-9 | QA-L-c est accepté. |

## 4. Points réservés à Jérémy, avec ma recommandation

- **QALC-7** : je recommande que la suppression d'un compte reste au consultant. Le plan est corrigé dans ce sens.
- **QALC-8** : je recommande une confirmation qui propose de désactiver le compte quand il a un historique, au lieu de promettre une suppression définitive qui sera refusée.
- **QA-B7** : contrôle planifié de la correspondance des absences en production, en lecture seule. Utile mais pas urgent.
- **DJ-QA-8** : règles de l'horaire en cours et de l'horaire pointé. QA-B5 fige le comportement actuel sans le trancher.
- **QA-B6-F** : relevé de la taille des plus gros dossiers de documents en production, en lecture seule, pour situer la liste de 8 secondes pour 3000 objets.
- **QALC-12** (DJ-QA-6) : risque du jeton renouvelé d'un compte désactivé.

## 5. Suite

1. QA-L-d sur `hi-b1qa` : S1 à S5 et R, PV-24, S5 avec RH-R1 et M15 (L-B-6), constat de cause de QALC-16 (L-C-7), puis batterie finale et livraison de QA-L.
2. Le lot P0-B-23 (L-C-1, L-C-2, L-C-3) se place après QA-L, avant la validation finale de B1.

Fin de la revue de QA-L-c.
