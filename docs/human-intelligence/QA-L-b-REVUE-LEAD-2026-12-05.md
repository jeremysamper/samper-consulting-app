# QA-L-b : revue du Lead (05.12.2026)

Livraison relue : `QA-L-b-2026-12-05.md`, commits `1b3ad298`, `ced84289`, `39791538`, `191fdbb5`, `876e3989` et `b0191eb2` sur `hi-b1qa`, et la section « Constats de QA-L-b » du backlog P0-B (QALB-1 à QALB-10).

## 1. Verdict

QA-L-b est accepté. QA-L-c peut commencer.

## 2. Ce que j'ai vérifié moi-même

- **Correctif du test de preview (`1b3ad298`).** Ma garde `vercel.json` (`981339e6`) rendait fausse une assertion du banc, qui exigeait un `vercel.json` sans section `git`. Le nouveau test vérifie bien la garde : les branches `hi-*`, `hi/**` et `feat/hi-*` ne se déploient pas, `main` et les autres branches se déploient. Le diff A proposé reste testé comme avant. La garde n'est pas affaiblie. C'est moi qui ai introduit l'écart : à l'avenir, je lance le banc de `devenv` avant de committer un fichier qu'il surveille.
- **Bilan du second lancement** (`devenv/.batterie/2026-12-05_09-39-18/bilan.json`). Les 28 commandes rendent le code 0, aucun verrou mortel. Les deux passages ont les mêmes nombres : 1613 tests unitaires, 281 tests de comportement (13 à faire), 65 tests de schéma, 19 e2e, 35 PWA. La référence `devenv/tests/attendus-batterie.json` est écrite.
- **Backlog.** QALB-1 à QALB-10 sont inscrits, chacun avec sa preuve. Aucun défaut n'est masqué.
- **H-1 dans le front en ligne.** `upsertInventaire` et `upsertAchatsDocument` existent aussi dans `origin/main` (`6960e9b2`). H-1 est donc très probablement présent en production aujourd'hui : un comptage fait sur un appareil peut être validé à 0 depuis un autre appareil. Ce n'est pas mesuré en production.

## 3. Décisions sur la section 8

| N° | Décision |
| --- | --- |
| L-B-1 | Accepté, priorité 1. H-1 (achats et inventaire) se corrige dans le même lot que l'option B complète de H-4, par un contrôle de version et un refus clair. Comme H-1 touche aussi le front en ligne, je propose à Jérémy un lot séparé sur `main`, sans attendre la chaîne (section 5). |
| L-B-2 | Accepté. D-24-1 est rouvert : l'option B complète entre dans ce même lot. |
| L-B-3 | Accepté. R-18 reste sur les tables de la chaîne. Les deux tables de RH-R1 entrent au rapprochement 4.6. |
| L-B-4 | Accepté. `base-g1g2.mjs` reste tel quel. On l'étend seulement si une migration de M6 à M15 part en production avant l'intégration. L'attendu de R-07 en production compte désormais 77 clés. |
| L-B-5 | Accepté, priorité 1. Le relevé R-10 (lignes bancaires rapprochées vers un document absent) se fait en lecture seule, sur l'accord écrit de Jérémy. Il entre dans le lot de la section 5. |
| L-B-6 | Accepté. Le test S5 se joue en QA-L-d, avec RH-R1 posée sur la base de la chaîne, avant toute étape de production de M15. |
| L-B-7 | Accepté pour QA-L-c. PV-04 (file hors ligne), PV-05, PV-06, PV-08, PV-10 et PV-11 entrent dans la batterie, avec des issues imposées, et la référence est réécrite. PV-01 à PV-03 restent des constats jusqu'à leur correction. |
| L-B-8 | QA-L-b est accepté. |

QALB-9 (13 textes de Paramètres envoyés à ai-proxy) : ajoutés aux cinq glossaires en QA-L-c, comme D-QA-12. QALB-5, QALB-6 et QALB-8 vont en B2.

## 4. Points réservés à Jérémy

- R-10 en production, lecture seule (L-B-5).
- Cibles sous 44 px (QALB-10). Je recommande de les agrandir dans un lot d'interface de B2. Ce n'est pas bloquant.
- Le lot séparé H-1, H-4 et H-2 de la section 5.

## 5. Proposition : lot séparé H-1, H-4 et H-2

Ces trois défauts existent déjà dans le front en ligne. Les corriger seulement avec la chaîne les laisserait en production plusieurs semaines. Je propose un lot neuf, tiré d'`origin/main` :
- contrôle de version sur l'enregistrement d'un document d'achat et sur « Terminer le comptage », avec un refus clair ;
- option B complète pour les dépôts simultanés ;
- garde de suppression d'un document rapproché ;
- R-10 lu d'abord, sur l'accord de Jérémy ;
- aucun essai en production, revue du Lead avant tout push.

La chaîne HI reprendra ensuite ce lot à l'intégration.

## 6. Suite

1. QA-L-c sur `hi-b1qa` : PV-13 à PV-27, QA-B3, QA-B5 à QA-B7, L-B-7, QALB-9.
2. QA-L-d : S1 à S5 et R, avec le test S5 de RH-R1 et M15 (L-B-6), puis la batterie finale.
3. Le lot séparé de la section 5, si Jérémy le décide.

Fin de la revue de QA-L-b.
