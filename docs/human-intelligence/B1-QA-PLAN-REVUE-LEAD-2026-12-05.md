# B1-QA-PLAN : revue du Lead, plan accepté avec quatre ajustements, QA-L ouvert par son premier lot (05.12.2026)

Revue rendue par le Lead Software Engineer, sans ChatGPT (décision de Jérémy du 04.12.2026). Livraison : `B1-QA-PLAN-2026-12-05.md`, commit `5a60dc4e` sur la branche locale `hi-b1qa`, tirée de `4f27a603`, jamais poussée. Document seul : aucun code, aucune migration, aucune lecture distante.

## 1. Contrôles du Lead

- Relecture complète du plan, sections 0 à 9.
- Manifeste relu : `20261205_etablissements_suppression_fermee` y est bien encore `non-appliquee`, alors qu'elle est en production depuis le 04.12.2026 à 22 h 57 (inscrite `20261204215756`). Le constat de la section 0 est juste.
- Compte des migrations : 20 fichiers datés du 03 au 05.12.2026, hors retours arrière. Trois ne sont pas de la chaîne : les devis de Groupes (`20261203_devis_catalogue`, `20261204_devis_versions`, `20261205_devis_prix_ht`), écrits le 02.12.2026 avec des dates à venir et déjà présents dans la base commune `4b7dfd87`. Restent 17 fichiers de la chaîne. Moins le Contract, exclu, et l'étage P0, déjà posé, il en reste bien 15 à appliquer (M1 à M15). Le rapprochement de 4.6 vérifiera que ces trois devis sont bien inscrits en production.
- Dépendances de la séquence 4.3 recoupées avec les gardes de forme et les livraisons :
  - M4 suit M3, et M6 à M8 suivent M3 ;
  - M7 suit M4, et M8 suit M5 ;
  - le front suit M9 à M12 ;
  - M13 à M15 suivent le front, dans cet ordre ;
  - les interdits de retour arrière de 4.7 reprennent ceux des lots.
- Relevés de la section 5 : `select` seuls, résultats agrégés, aucune fonction qui écrit, attendus calculés en local. Conformes à la règle « aucun essai en production ».

## 2. Verdict : plan accepté, avec quatre ajustements

Le plan rassemble sans doublon ce que chaque lot avait laissé ouvert. Il range les 41 parcours selon l'endroit où ils peuvent se jouer, et il fixe un ordre de production qui protège la brigade : l'ancien front reste valable jusqu'à M13, et rien de destructeur ne part avant que les appareils soient à jour. Il est accepté avec ces ajustements :

- **A1. États intermédiaires rejoués après l'intégration.** En QA-L, S1 à S5 et R se jouent sur une base locale qui n'a pas les migrations faites hors de la chaîne depuis le 02.12.2026 (Hôtel H11a à H17 au moins, carte interactive, Caisse). La production les a. Après l'étape 0 de QA-P, sur `hi-integration` avec la reconstitution, S1 et S2 se rejouent avec V1 et V2, et S3 si M2 ou M14 touchent une table hôtelière changée. Coût : une demi-journée de plus.
- **A2. QA-B4 va en B2.** Les quatre tests de mutation restants vérifient l'outil de test, pas le produit, et la batterie actuelle a déjà fait ses preuves sur ce chantier. Ils vont en B2, avec OUT-BANC.
- **A3. QA-L se livre en lots, chacun avec point d'arrêt et revue du Lead**, au lieu d'un bloc de dix jours :
  - QA-L-a : premier geste D-QA-11, puis QA-B10 et QA-PAR-1, puis D12 et I-9 (parties 1 et 4 de la section 7) ;
  - QA-L-b : parcours PV-01 à PV-12 (achats, Inventaire, Documents, changement de maison, Realtime, langues, formats) ;
  - QA-L-c : PV-13 à PV-27 et QA-B3, QA-B5 à QA-B7 ;
  - QA-L-d : S1 à S5 et R, puis batterie finale et livraison de QA-L.
- **A4. Le support Supabase a été saisi.** DJ-13-1 est fait : la demande pg_net est partie le 05.12.2026 vers 1 h 14, projet SamperconsultingApp, type « Other ». L'option d'accès du support au projet était restée activée à l'envoi ; Jérémy la retire par une réponse au ticket. P0-B-13 reste hors de B1-QA jusqu'à la réponse.

## 3. Décisions du Lead

| N° | Décision |
| --- | --- |
| D-QA-1 | Accepté : deux phases, QA-L puis QA-P, critères de 6.1 et 6.2, avec A1 et A3. |
| D-QA-2 | Accepté : le Contract de P0-B-03 reste hors de la mise en production de B1. L'Expand part avec la chaîne, avant le front. |
| D-QA-3 | Accepté : ordre de 4.3. G1 et G2 peuvent partir des jours avant le front ; M6 à M12 partent dans les fenêtres qui le précèdent juste (R12). |
| D-QA-4 | Accepté : le front de la chaîne, qui reprend les trois idées de `e128e48c` dans P0-B-22, tient lieu de proposition front de P0-B-02 pour B-02A. `hi-p0b-02-planning-front` est abandonnée sans fusion et sans suppression. |
| D-QA-5 | Accepté : intégration par un commit de fusion sur une branche neuve `hi-integration`, sans rebasage, pour garder les SHA cités par les documents. |
| D-QA-6 | Accepté, avec A1 : S1 à S5 et R obligatoires en QA-L, puis S1 et S2 rejoués après l'étape 0. |
| D-QA-7 | Accepté : D12 se teste d'abord. Le correctif entre dans B1-QA seulement si l'exposition est démontrée ; sinon il va en B2-AUTH et le test reste comme garde. |
| D-QA-8 | Accepté : I-9 corrigé dans QA-L-a, selon 3.2, `test:unit` entier avant le commit (R13). |
| D-QA-9 | Accepté pour les deux. OPT-RETOUR-A2 : garde SQL dans le retour arrière d'a2, refus tant que B-02A ou la garde de chevauchement sont posées. OPT-RR : prérequis opérationnel et relevé R-13, sans garde. |
| D-QA-10 | Accepté : D13 après l'étape 1 de E3. L'écran refuse déjà ; seul un client d'API brut est concerné. |
| D-QA-11 | Accepté, premier geste de QA-L-a : `appliquee`, version `20261204215756`, preuve « revue du Lead du 05.12.2026, contrôles après application conformes ». |
| D-QA-12 | Accepté : les phrases de la fenêtre de maintenance vont aux cinq glossaires, pour vérifier l'anglais et l'espagnol en local sans `ai-proxy` (R5). |
| D-QA-13 | Accepté sous une condition : l'émulation CDP (PV-11) et l'observation après la mise en ligne (PV-31) valent couverture pour B1. Mais M13 ne part pas avant qu'au moins un iPad de la brigade ait été vu à jour par Jérémy (DJ-QA-9). |
| D-QA-14 | `feat/roles-hotel-droits-gerer` se place à l'intégration, selon ce que `origin/main` contient déjà (des branches de rôles hôtel ont été fusionnées depuis le 02.12.2026). Si elle n'y est pas, elle part après la chaîne, sur son propre lot. |
| D-QA-15 | Accepté : PV-22 facultatif pour la sortie de QA-L. PV-16 (coût de la lecture des absences sur un gros volume) reste obligatoire : une requête lente pendant le service est un risque de production. |

## 4. Décisions réservées à Jérémy

Celles de la section 9 du plan restent valables, avec deux mises à jour :
- **DJ-13-1 fait** le 05.12.2026. À suivre : le retrait de l'accès du support, par une réponse de Jérémy au ticket.
- **Calendrier.** Le plan demande 13 à 17 jours de session et 5 à 7 fenêtres hors service. À cela s'ajoutent une à deux semaines de calendrier avant a2. Rien de tout cela ne part en production avant la fin de QA-L et l'accord écrit de Jérémy pour chaque pas.

## 5. Suite

1. **QA-L-a**, sur `hi-b1qa` :
   - D-QA-11 (manifeste) ;
   - QA-B10 (lanceur de batterie versionné dans `devenv/scripts/`) ;
   - QA-PAR-1 (empreintes attendues des relevés, calculées sur la base locale) ;
   - D12 (test en quatre scénarios, puis correctif seulement si l'exposition est démontrée) ;
   - I-9 (correctif et tests).
   Ensuite : batterie complète en deux passages, livraison, point d'arrêt.
2. Puis QA-L-b, QA-L-c et QA-L-d, chacun après la revue du précédent.

Fin de la revue de B1-QA-PLAN.
