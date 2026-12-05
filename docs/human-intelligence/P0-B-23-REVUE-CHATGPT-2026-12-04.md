# P0-B-23 : revue du Product Architect, P0-B-23 accepté sous réserves, correctif du rejeu de P0-B-11 puis GO pour P0-B-22 (04.12.2026)

Réponse de ChatGPT (Product Architect) au rapport de livraison de P0-B-23, relevée le 04.12.2026 dans la conversation « Concevoir un module RH ». Texte reporté fidèlement et condensé ; les tableaux, aplatis à la lecture, sont remis en forme ; les tirets longs et points médians sont remplacés par « : » ou une virgule. Les maquettes et graphiques de la réponse sont résumés en une phrase entre crochets.

Contrôles du Lead Software Engineer joints au rapport, relancés sur `e4639ea7`, verrou de la base réservé puis libéré : `lint` code 0 ; `test:unit` 1545 sur 1545 ; `build` code 0 ; `db:synchroniser:plan` 19 fichiers conformes, parité non vérifiée ; `test:rls` trois passages consécutifs, chacun 205 réussis (193 comportement, 12 schéma), 0 échec, 11 todo, 0 verrou mortel, aucune relance (93,3 à 93,8 s) ; `test:e2e` 11 ; `db:comparer-schema` code 0, stockage 6 et 6 attribués ; `db:inventaire-securite` 208 fonctions SECURITY DEFINER, 12 exécutables par anon, 93 par authenticated. Vérifications ciblées : rôles par défaut de `document_fichier_lisible` identiques à ceux de P0-B-11 ; index `documents_storage_path_idx` présent ; aucune écriture serveur de `documents` avec un jeton d'utilisateur ; retour arrière relu ; correction de P0-B-11 proposée contre son rejeu après P0-B-23.

Décision : P0-B-23 accepté localement sous réserves. Correctif du rejeu de P0-B-11 en premier (P0-B-22-PRE), puis GO pour P0-B-22, Samper Atomic Planning Engine, en local. Mise en production : NO-GO à ce stade.

Notes du Lead sur la revue, lecture statique de `document_fichier_lisible` (aucun test lancé) :
- Vérification B (appel direct par RPC) : la fonction prend `owner_id` et `created_at` en paramètres. Un appelant avec le droit Modifier qui fournit son propre identifiant et l'heure courante obtient `true` pour un chemin sans ligne de ses maisons, et `false` pour un chemin suivi par une ligne qu'il ne voit pas. Aucun accès au contenu n'en découle (les policies passent les vraies colonnes), mais la fonction sert d'oracle d'existence pour un chemin exact déjà connu. Les chemins du front portent un horodatage en millisecondes : risque faible, à confirmer par le test demandé.
- Vérification A (chevauchement des exceptions) : la lecture du code confirme le scénario. Après la suppression de la ligne par une autre personne, l'exception de dépôt rouvre la lecture au déposant pendant le reste de son heure, sur un contenu qu'il a lui-même déposé, sauf remplacement entre-temps.
- Vérification C (réutilisation d'un chemin) : l'exception du journal porte sur le chemin, pas sur l'objet. Un nouveau fichier déposé au même chemin dans l'heure serait lisible par l'auteur de la suppression. Le front ne réutilise pas un chemin ; le cas reste à tester.
- Le prompt autorise des modifications ciblées du module Planning dans la branche locale : c'est le premier lot de Human Intelligence qui touche `src/`. Rien ne part en production sans Jérémy.

---

## Partie 1 : revue

L'architecture E est validée, avec une réserve sur les exceptions temporaires de lecture et une correction obligatoire du rejeu de P0-B-11. Le contrôle du droit d'ouvrir Documents part en B2-AUTH : inutile d'interrompre le moteur de planning, mais obligatoire avant les documents RH sensibles. Prochaine étape : un moteur de modification du planning fiable, transactionnel et réutilisable par AutoPilot, Rescue et Zero Admin.

### 1. Validation de P0-B-23

[Carte de synthèse : livraison locale acceptée sous réserves ; 1545 unitaires ; 205 tests de sécurité réussis, 11 todo ; 3 défauts P0 et 1 défaut P1 corrigés localement ; 11 e2e ; 8 passages finaux, 0 verrou mortel. Production inchangée, parité non vérifiée.]

| Élément | Arbitrage |
| --- | --- |
| Reproduction des défauts avant correction | Validée |
| Fermeture des fichiers orphelins | Validée sur les cas testés |
| Protection contre les rattachements abusifs | Validée sous réserves complémentaires |
| Dépôt lié à son auteur | Validé |
| Journal des retraits | Validé |
| Fenêtre d'une heure | Acceptée temporairement |
| Concurrence des rattachements | Validée |
| Préservation des flux Documents | Validée |
| Import des achats | Partiellement vérifié |
| Liens signés existants | Limites maintenues |
| Comparateur de schéma | Validé, référence préservée |
| Rejeu de P0-B-11 | Correction obligatoire |
| Mise en production | NO-GO à ce stade |

Corriger ces défauts sans toucher au front, en gardant les anciens parcours, sert la stabilité de l'application. Pas de reconstruction du système documentaire maintenant.

### 2. Architecture documentaire

**2.1 Architecture E validée.** [Schéma Samper Document Security en cinq étapes : contrôle du rattachement, confidentialité effective sur toutes les lignes d'un fichier, dépôt temporaire terminé ou compensé par son auteur, journal des retraits, maintenance contrôlée des orphelins anciens.] Adaptée au système actuel. Les futurs documents RH sensibles (CV, contrats, justificatifs administratifs, rémunération) auront leur propre cycle de confidentialité, leur politique de conservation et des chemins immuables.

**2.2 Fenêtre d'une heure.** Validée comme compromis de compatibilité temporaire, parce que le service Storage ne sépare pas retrait et lecture dans les parcours testés. Autorisation limitée, jamais un droit général de récupération.

| Situation | Comportement attendu |
| --- | --- |
| Dépôt en cours depuis moins d'une heure | Auteur uniquement, avec droits valides |
| Suppression en cours depuis moins d'une heure | Auteur autorisé de la suppression uniquement |
| Autre gestionnaire de la même maison | Refus |
| Retrait du droit Modifier | Refus |
| Désactivation du compte | Refus |
| Retrait de l'établissement | Refus |
| Fenêtre expirée | Refus |
| Fichier ancien sans rattachement | Maintenance contrôlée uniquement |

Trois vérifications au backlog documentaire, avant la validation finale de l'ensemble documentaire, non bloquantes pour P0-B-22 sauf fuite critique :
- A. Chevauchement des exceptions : un fichier déposé, rattaché à un document réservé, puis supprimé par une autre personne, ne doit pas redevenir lisible au déposant du seul fait que son dépôt a moins d'une heure ; le journal doit empêcher qu'une ancienne exception de dépôt rouvre l'accès.
- B. Fonction accessible par RPC : vérifier ce que rend `document_fichier_lisible` quand l'utilisateur fournit lui-même `owner_id` et `created_at`, pour un chemin inconnu, réservé ou d'une autre maison ; une fonction de vérification ne doit pas révéler l'existence d'un document confidentiel. Risque non démontré, contrôle complémentaire.
- C. Réutilisation d'un chemin : une autorisation liée à un fichier supprimé ne doit pas s'appliquer à un nouveau fichier déposé plus tard au même chemin ; tester la relation entre chemin, identité du fichier, journal et date de création.

### 3. Les sept décisions de Jérémy

| Décision | Recommandation architecturale |
| --- | --- |
| D1 : lecture sans accès au module Documents | Corriger dans B2-AUTH, obligatoire avant les documents RH sensibles |
| D2 : récupération des fichiers anciens | Maintenance contrôlée uniquement pour l'instant |
| D3 : fenêtre temporaire | Conserver une heure |
| D4 : futurs documents RH | Chemins immuables et versions distinctes |
| D5 : relevés de production | Obligatoires, après accord écrit de Jérémy |
| D6 : purge du journal | Distinguer autorisation temporaire et historique administratif |
| D7 : pièces d'achat orphelines | Traiter dans P0-B-24 |

**D1.** Classement en B2-AUTH validé, sans lot intermédiaire avant P0-B-22. Le futur référentiel distinguera :

| Permission | Signification |
| --- | --- |
| Voir Documents | Accéder au module et à ses documents autorisés |
| Modifier Documents | Créer et gérer les documents autorisés |
| Visibilité documentaire | Accéder à un document ou dossier particulier |
| Documents RH | Accéder à une catégorie de données sensibles |
| Maintenance documentaire | Traiter les anomalies techniques |

Masquer un module dans le menu ne protège pas ses données : la base contrôle les accès effectifs. Avant d'exiger le droit Documents pour toute lecture du bucket, recenser les consommateurs venus d'autres modules, pièces d'achat en tête.

**D2.** Pas d'interface complète de maintenance maintenant. [Maquette Zero Admin, données fictives : rubrique « Intégrité documentaire » avec 248 documents suivis, 3 fichiers orphelins, 1 lien incohérent, et des anomalies typées (import interrompu, suppression incomplète, métadonnée sans fichier) traitées sans accès automatique au contenu.] Pour l'instant : maintenance par le rôle de service, dans une opération administrative autorisée et contrôlée.

**D4.** Orientation obligatoire de RH Core et Talent Hunter. [Schéma : un chemin réutilisé laisse l'ancien lien lire le contenu remplacé ; des chemins versionnés exigent une autorisation par version.] Les anciens liens ne sont pas révoqués, mais ne donnent plus accès au nouveau contenu. Aucune migration massive des fichiers existants.

**D6.** Séparer l'autorisation temporaire (une heure) de la trace administrative de la suppression, conservée selon une politique à valider par Jérémy. L'expiration d'un droit n'efface pas la preuve d'une opération. Aucune purge automatique non autorisée.

### 4. Correction obligatoire du rejeu de P0-B-11

Proposition du Lead validée : un ancien correctif ne doit pas affaiblir en silence un correctif plus récent. Comparer avant d'écrire :

| Solution | Principe |
| --- | --- |
| A, refus de rejeu | P0-B-11 détecte P0-B-23 et refuse de réinstaller ses anciennes policies |
| B, rejeu compatible | P0-B-11 conserve les protections de P0-B-23 lorsqu'elles existent |

Préférence pour A si elle est compatible avec l'idempotence du projet (plus simple, aucune règle de confidentialité dupliquée) ; B si l'outillage exige un rejeu réussi, après vérification des définitions effectives.

| Séquence | Résultat exigé |
| --- | --- |
| P0-B-11 seule | Permissions P0-B-11 correctes |
| P0-B-11 puis P0-B-23 | Confidentialité P0-B-23 correcte |
| Rejeu de P0-B-11 | Aucune protection affaiblie |
| Rejeu de P0-B-23 | Aucun changement indésirable |
| Retour arrière de P0-B-11 alors que P0-B-23 existe | Refus explicite ou procédure sûre démontrée |
| Reconstruction complète | Schéma et policies attendus |

P0-B-11 n'étant pas appliquée en production, sa modification est acceptable avec mise à jour des empreintes et du manifeste. Premier lot technique de P0-B-22, avant le moteur.

### 5. GO P0-B-22, Samper Atomic Planning Engine

Le moteur devient la fondation transactionnelle des futures opérations sur le planning : aujourd'hui éviter la perte d'horaires, demain permettre à AutoPilot de proposer un planning complet, à Rescue de remplacer un absent, à un responsable de publier sans écraser les changements faits entre-temps.

**5.1 Problème actuel.** [Schéma : planning existant, suppression des horaires cibles, insertion refusée (personne désactivée, permission retirée, conflit), restauration potentiellement refusée, perte du planning précédent.] Le défaut n'est pas seulement un salarié désactivé dans la semaine source : suppression, création et compensation sont des opérations indépendantes. Le filtre de `hi-p0b-02-planning-front` améliore l'expérience mais ne règle pas cette faiblesse.

**5.2 Architecture cible.** [Schéma Samper Atomic Planning Engine : origine (planning manuel, plus tard AutoPilot et Rescue), proposition, validation serveur (maison, droits, activité, pointages, état actuel, conflits), transaction atomique ; succès tracé, ou refus avec planning intact.] AutoPilot et Rescue ne sont pas développés dans P0-B-22.

### 6. Fonctionnalités attendues du moteur

| Fonctionnalité | P0-B-22 | Utilité future |
| --- | --- | --- |
| Duplication de semaine | À implémenter | AutoPilot |
| Remplacement transactionnel | À implémenter | Publication de planning |
| Annulation sécurisée | À implémenter | Toutes opérations complexes |
| Détection de modification concurrente | À implémenter | Travail multiutilisateur |
| Requêtes idempotentes | À implémenter | Mobile, réseau instable |
| Préservation des pointages | Obligatoire | Time Control |
| Contrôle des établissements | Obligatoire | SaaS multisite |
| Journal minimal d'opération | Obligatoire | Audit RH |
| Historique complet des versions | Architecture compatible | P1 RH Core |
| Simulation intelligente | Hors lot | AutoPilot |
| Optimisation des coûts | Hors lot | Profit Intelligence |
| Remplacement automatique | Hors lot | Rescue |

Un moteur transactionnel ciblé, réutilisable sans seconde architecture concurrente ; pas encore de gestion complète des versions. [Maquette interactive, données fictives : duplication du 7 au 13 décembre vers le 14 au 20, modes Compléter et Remplacer, 60 horaires à créer, 36 à remplacer, 4 horaires pointés préservés, 2 hors équipe écartés ; simulation d'incidents pendant la publication (salarié désactivé, modification concurrente, insertion en échec) qui laissent le planning intact.] Une opération refusée ne doit jamais devenir une catastrophe pour le restaurant.

### 7. Principes techniques non négociables

**7.1 Atomicité réelle.** Suppressions et créations dans une même transaction serveur ; un échec annule tout. Les compensations front « supprimer, créer, tenter de restaurer » ne sont plus acceptables pour ce parcours.

**7.2 Concurrence.** Un chef modifie le planning pendant qu'un patron prépare une duplication : le moteur n'écrase pas ses changements en silence. Étudier un contrôle optimiste par versions ou empreintes, avec des verrous transactionnels ciblés si nécessaire. Un verrou consultatif pris par la seule nouvelle fonction ne protège pas des anciennes écritures directes sur `shifts` : à démontrer par des tests.

**7.3 Idempotence.** Un patron valide depuis son téléphone, perd le Wi-Fi et appuie de nouveau : jamais deux semaines superposées. Identifiant d'opération lié au contenu et au périmètre ; le rejeu d'une opération réussie rend le résultat précédent sans écrire ; le même identifiant avec un autre contenu est refusé.

**7.4 Annulation sécurisée.** Pas de restauration aveugle : un horaire modifié, un pointage ou une équipe changée depuis la duplication est un conflit ; par défaut l'annulation conflictuelle est refusée entièrement, avec une explication claire. Aucun pointage effacé, aucun salarié réactivé, aucune modification ultérieure supprimée.

**7.5 Anciens bundles, difficulté principale.** Un nouveau front atomique ne protège pas un ancien front qui supprime puis insère.

| Client | Protection |
| --- | --- |
| Nouveau frontend | Transaction atomique |
| Ancien frontend | À démontrer |
| Client API direct | Permissions et gardes serveur |
| PWA hors ligne | E3 et contrôle des opérations rejouées |
| AutoPilot futur | Moteur transactionnel réutilisable |

Pas de mise en production de B-02A tant que le comportement des anciens clients n'est pas maîtrisé ; attendre quelques jours ne suffit pas.

---

## Partie 2 : prompt officiel transmis au Lead Software Engineer

**1. Validation de P0-B-23** dans son périmètre local, sous réserves : architecture E (politique fermée, dépôt temporaire lié à son auteur, journal des retraits), fermeture des orphelins, protection contre les rattachements abusifs, fenêtre d'une heure temporairement, parcours documentaires testés préservés, aucune modification front, 1545 unitaires, 205 sécurité réussis, 11 todo, 11 e2e, huit passages finaux sans échec ni verrou mortel. Ne pas déclarer entièrement vérifiés l'import Achats par l'écran, les Edge Functions, la visionneuse PDF ni les appareils réels. Aucune autorisation de production.

**2. Suites documentaires au backlog** : lecture sans droit d'ouvrir Documents (B2-AUTH, obligatoire avant les documents RH sensibles) ; récupération administrative des orphelins (maintenance contrôlée pour l'instant) ; chemins immuables et versions pour les futurs documents RH ; politique de conservation du journal, distincte de l'expiration de l'autorisation ; pièces d'achat orphelines (P0-B-24) ; performance de `document_fichier_lisible` sur des dossiers volumineux ; outillage local (`frame-src` du Storage, fixtures d'import) sans relâcher la protection réseau ; prérequis et relevés de production en attente de Jérémy. Trois vérifications complémentaires : dépôt récent rattaché à un document réservé puis supprimé par une autre personne ; appels RPC directs de `document_fichier_lisible` avec `owner_id`, `created_at` et chemin fournis par le client ; réutilisation d'un chemin après suppression. À traiter lors de la validation documentaire, sauf défaut critique démontré imposant un point d'arrêt.

**3. P0-B-22-PRE, rejeu de P0-B-11**, premier correctif obligatoire : P0-B-11 ne doit jamais affaiblir les policies de P0-B-23. Comparer A (refus explicite du rejeu si P0-B-23 est installée) et B (rejeu qui garde exactement les protections de P0-B-23) ; préférer la plus simple compatible avec l'idempotence. Vérifier aussi le retour arrière de P0-B-11 en présence de P0-B-23. Tests : P0-B-11 seule ; P0-B-11 puis P0-B-23 ; rejeu de P0-B-11 après P0-B-23 ; rejeu de P0-B-23 ; retour arrière dans le mauvais ordre ; reconstruction complète ; policies et parcours Storage effectifs. Manifeste et empreintes à jour. Aucune modification d'une migration déjà appliquée en production. Commit séparé avant le moteur.

**4. GO P0-B-22.** Partir de `hi-p0b-23`, branche locale `hi-p0b-22`. Ne pas fusionner `hi-p0b-02-planning-front` : relire son diff et n'en reprendre que les éléments utiles, après validation de leur comportement. Objectif : aucune perte partielle du planning lors d'une duplication, d'un remplacement ou d'une annulation ; architecture compatible avec AutoPilot, Rescue, Zero Admin et des versions de planning, sans les développer.

**5. Reproduction obligatoire avant correctif**, sur de vrais comptes locaux : semaine source avec un horaire d'une personne partie ou désactivée, semaine cible avec des horaires légitimes, duplication en mode Remplacer, suppression initiale réussie, insertion refusée par B-02A, compensation échouée, perte effective des horaires cibles. Aussi : échec d'insertion indépendant de l'état du salarié, annulation après désactivation d'une personne, modification concurrente d'un horaire cible. Données synthétiques isolées ; comparer le contenu réel de la base avant et après. Tests rouges commités avant correction.

**6. Inventaire obligatoire** : `shifts`, `Planning.jsx`, `DupliquerModal.jsx`, `planningDuplication.js` et son test, `planningModeles.js`, `planningGlisser.js`, `appliquerDuplication`, `createShifts`, suppressions groupées, restauration et annulation, « Reprendre la semaine », « Copier sur la suivante », autres copies (journée, personne, plusieurs personnes), modèles, échanges d'horaires, pointage en ligne et hors ligne, déclencheurs Points, briefing, export des heures, prévisions, statistiques, Realtime, PWA, journaux existants, démo `fakeSupabase`. Relever toutes les écritures directes et indirectes sur `shifts` ; identifier celles qui restent légitimes hors du moteur ; distinguer lecture statique, test de contrat et exécution effective.

**7. Architecture minimale.** Comparer A (fonction SQL transactionnelle spécialisée dans la duplication et l'annulation), B (service serveur transactionnel avec opération SQL interne), C (moteur générique à périmètre strictement contrôlé). Préférer une RPC spécialisée ou quelques RPC. Pas d'endpoint générique acceptant des opérations arbitraires sur `shifts`, pas de SQL fourni par le client, aucun service externe ni moteur d'optimisation.

**8. Transaction atomique** : identifier l'acteur authentifié, vérifier ses droits sur le planning et la maison, recalculer ou valider la proposition, contrôler horaires, salariés, absences, modifications concurrentes, horaires pointés et historiques, appliquer tout dans une même transaction, inscrire le résultat minimal. Un échec annule tout ; aucune compensation destructrice côté front, aucune écriture partielle.

**9. Autorisation serveur.** Ne jamais faire confiance à la liste de salariés, à la maison, à la liste des suppressions, à une permission calculée dans React, à un état de planning ancien, ni à une date ou une heure client non vérifiée. Relire les policies effectives dans la base synchronisée ; rôles par défaut actuels, gouvernante comprise ; permissions personnelles et par rôle ; consultant non élargi ; aucune exécution anonyme. En SECURITY DEFINER : `search_path` sûr, références qualifiées, droits d'exécution minimaux, périmètre vérifié, tests des appels directs non autorisés.

**10. Règles métier à préserver** : compléter et remplacer une semaine, copier une journée, une personne, sur plusieurs semaines ; absences respectées ; horaires pointés conservés ; jours passés non modifiés là où ils sont exclus aujourd'hui ; salariés sortis gardés dans les historiques ; salariés qui ne peuvent plus recevoir d'horaire non recopiés ; horaires des salariés écartés jamais supprimés implicitement. Une liste d'équipe absente, vide ou périmée ne permet aucune opération destructive. Étudier la proposition front `e128e48c`, garder son intérêt d'expérience sans tenir son filtre pour une protection ; afficher les horaires écartés. Aucune nouvelle règle CCNT ni calcul de durée.

**11. Concurrence.** Tester au minimum : deux duplications sur la même semaine ; deux modifications des mêmes horaires ; modification manuelle concurrente ; désactivation, retrait de maison, retrait de permission pendant la publication ; pointage simultané d'un horaire concerné ; synchronisation hors ligne pendant la publication ; deux maisons ; deux semaines indépendantes. Définir le point de décision transactionnel ; comparer contrôle optimiste, empreinte des lignes et verrouillage ciblé ; ne pas protéger seulement les nouvelles RPC en ignorant les écritures directes ; pas de verrou global de tous les plannings ; détecter les conflits sans écraser.

**12. Idempotence.** Identifiant d'opération stable, associé à l'acteur, la maison, le type, une empreinte de la proposition et le résultat effectif. Tester double clic, deux appels simultanés du même identifiant, réponse perdue après validation, rejeu d'une opération réussie, même identifiant avec un autre contenu, autre acteur, autre maison. Un compte désactivé ou privé de ses droits n'obtient aucun résultat sensible par le rejeu. Aucun horaire en double.

**13. Annulation transactionnelle**, à partir de la trace d'une opération réellement validée, jamais d'une restauration fournie par le client. Vérifier les changements survenus depuis : horaire modifié, pointage ajouté, suppression concurrente, salarié changé, désactivation, retrait de maison ou de permission, nouvelle absence, identifiant réutilisé. En cas de conflit, refus complet et motif. Ne pas effacer de pointage, ne pas réactiver de salarié, ne pas contourner B-02A, ne pas restaurer l'horaire d'une personne désactivée par une exception générale. Une restauration historique légitime qui demanderait une autre règle est un point d'arrêt. Pas de restauration partielle intelligente.

**14. Journal minimal** : réutiliser une structure existante si elle suffit, sinon une structure minimale dédiée (identifiant d'opération, maison, acteur, type, date serveur, état validé, périmètre, informations d'annulation, identifiants et empreintes utiles). Aucune donnée sans nécessité ; RLS ; rien d'une maison visible d'une autre. Un échec annulé avec la transaction ne laisse pas de journal : ne pas prétendre le contraire. Pas de `planning_versions` complet.

**15. Identifiants et pointages.** Conserver les identifiants des horaires non concernés ; ne pas recréer les lignes qui peuvent rester. Vérifier pointage de début et de fin, note, fin automatique, statut, relations, échanges, points, briefing, exports. Une opération refusée laisse tout intact. Les déclencheurs suivent le résultat de la transaction ; examiner à part les effets externes ou asynchrones qu'une transaction n'annule pas.

**16. Frontend.** Modifications ciblées du module Planning et des services nécessaires, dans la branche locale. Design, composants, menu et interactions inchangés ; pas de refonte. Le parcours suppression puis insertion est remplacé par l'appel atomique. Garder ou améliorer : aperçu, nombre d'horaires concernés, horaires écartés, horaires pointés préservés, retour utilisateur, actualisation en cas de conflit, annulation. Aucun repli silencieux vers l'ancien mécanisme : si la RPC manque, indisponibilité explicite du seul parcours concerné, le reste du planning fonctionne. Démo et cinq glossaires à jour.

**17. Anciens bundles**, comportement à démontrer : construire ou récupérer localement le bundle antérieur à P0-B-22, isolation réseau complète, duplication en mode Remplacer sur une base qui porte B-02A. Évaluer l'ancien bundle ouvert avant et après la migration, le rejeu hors ligne, l'ancien service worker, le retour arrière du front et de la migration. Si la protection complète exige E3, documenter la dépendance. Ne pas fermer arbitrairement tous les DELETE directs de `shifts` : recenser les opérations qui en dépendent. B-02A reste bloquée pour la production tant que le risque de perte de planning des anciens clients existe.

**18. Tests de charge locaux** sur des équipes synthétiques de 8, 20, 40, 80 et 150 personnes : temps de préparation, de validation serveur, de transaction, lignes concernées, durée des verrous observables, comportement sous concurrence ; au moins trois répétitions par taille, froid et courant si pertinent. Pas de seuil fixé avant les mesures ; aucun banc en production.

**19. Tests navigateur** sur la base locale, avec patron, responsable cuisine, gouvernante, consultant multisite et un utilisateur sans droit de modifier : « Reprendre la semaine », « Copier sur la suivante », Compléter, Remplacer, autres copies, Annuler, conflit concurrent, requête refusée, double validation, personne désactivée, horaires pointés. Composants réels et base effective ; une fonction pure ne remplace pas le parcours. Aucun compte réel, aucune preview Vercel.

**20. Matrice de sécurité** des nouveaux points d'entrée : anonyme, compte désactivé avec ancien JWT, compte actif sans maison, gestionnaire de la maison, gestionnaire d'une autre maison, consultant multisite, gouvernante, droits personnels accordés et retirés, rôle de service si pertinent. Entrées manipulées : horaire d'une autre maison, salarié externe, suppression d'un horaire pointé, date incohérente, charge trop volumineuse, identifiant d'opération réutilisé, annulation étrangère, proposition périmée. Bornes raisonnables de taille ; aucune protection existante affaiblie.

**21. Samper Schema Sync.** Snapshot immuable ; toute migration nouvelle au manifeste en `non-appliquee`, effets déclarés ; définitions installées comparées après reconstruction ; migrations P0-B-01, B-02, B-11, B-03, B-20 et B-23 préservées ; comparateur jamais modifié pour masquer un écart ; correctif du rejeu de P0-B-11 dans son propre commit avec sa preuve. Parité non vérifiée.

**22. Batterie obligatoire.** Référence : 1545 unitaires, 205 sécurité réussis, 11 todo, 11 e2e. Exécuter lint, test:unit, test:rls en trois phases, test:e2e, build, db:synchroniser:plan, db:synchroniser, db:comparer-schema, db:reproductibilite, db:inventaire-securite, tests de concurrence, d'idempotence, d'annulation, de migration et retour arrière, de charge, parcours navigateur. Verrou réservé sur toute la séquence, aucun processus destructeur en arrière-plan, aucune relance qui masque un échec ; cinq passages complets si le banc évolue ; todo existants conservés.

**23. Contraintes.** Aucune lecture distante, aucune écriture ni aucun essai en production, aucun push, aucune fusion distante, aucun déploiement, aucun réglage Vercel, aucune donnée réelle, aucun secret, aucun service payant, aucune suppression de données historiques, aucune modification non coordonnée de Caisse, KDS, Hôtel ou Inventaire, aucune implémentation d'AutoPilot, Rescue, Zero Admin, RH Core ou B3, pas d'E3 complet. Toute action distante attend l'accord écrit de Jérémy.

**24. Points d'arrêt**, avec une décision présentée avant d'étendre le périmètre : refonte générale de `shifts` ; Edge Function hors périmètre à modifier ; garde qui menace les pointages historiques ; règle métier nouvelle pour les salariés partis ; anciens bundles impossibles à protéger sans E3 ; nouvelle architecture organisationnelle imposée ; concurrence impossible à contrôler sans changer un parcours externe. Poursuivre les travaux locaux indépendants quand c'est possible.

**25. Livrable** : `docs/human-intelligence/P0-B-22-LIVRAISON-<date>.md`, avec suites de la revue P0-B-23, correctif du rejeu de P0-B-11, reproduction du défaut destructeur, inventaire des écritures du planning, architecture et alternatives, règles métier, contrat des points d'entrée, autorisations, transaction, concurrence, idempotence, annulation, journal, protection des pointages, compatibilité du front et des anciens clients, résultats navigateur, mesures à 8, 20, 40, 80 et 150 salariés, migrations et diff exact, manifeste, tests exécutés et non exécutés, retour arrière, limites, prérequis de production, décisions de Jérémy, proposition GO ou NO-GO pour P0-B-E3.

GO architectural pour P0-B-22, exclusivement dans la sandbox locale.

---

## Partie 3 : feuille de route et décision finale

### Feuille de route

[Graphique des tests de sécurité réussis par lot : P0-A 20, A.1 53, E1 78, E2 90, B-01 106, B-02 123, B-11 141, B-03 160, B-04 179, B-20 192, B-23 205 ; +185 contrôles depuis P0-A, 1750 unitaires et sécurité réussis, 11 e2e, 11 todo ; indicateurs de couverture, pas un pourcentage de sécurité.]

| Lot | Objet | État |
| --- | --- | --- |
| P0-A et A.1 | Sandbox et environnement local | Livré localement |
| B1-E1 et E2 | Gardes et synchronisation du schéma | Livré localement |
| P0-B-01 | People Lifecycle | Livré localement |
| P0-B-02 | Intégrité des affectations | Livré sous réserves |
| P0-B-11 | Document Access Integrity | Rejeu à renforcer |
| P0-B-03 | Absence Privacy | Livré, dépend d'E3 |
| P0-B-04 | Audit des fonctions publiques | Audité, suites au backlog |
| P0-B-20 | Secure Account Offboarding | Livré sous réserves |
| P0-B-23 | Document Confidentiality | Accepté sous réserves |
| P0-B-22 | Atomic Planning Engine | GO |
| P0-B-E3 | PWA et anciens clients | Prochain |
| P0-B-24 | Purchase Document Integrity | À faire |
| P0-B-13 | Network Security | Dépendance fournisseur |
| B1-QA | Validation finale B1 | À faire |
| B2 et B3 | Permissions et architecture RH | À faire |
| P1 | Human Intelligence, RH Core | À faire |

Garder cet ordre sans lot intermédiaire pour chaque amélioration mineure : les défauts critiques se traitent, les améliorations et évolutions structurelles restent dans leur phase.

### Décision finale

| Action | Décision |
| --- | --- |
| Architecture E | Validée |
| Fenêtre d'une heure | Validée temporairement |
| Récupération administrative complète | Reportée |
| Lecture API sans accès Documents | B2-AUTH obligatoire |
| Chemins versionnés RH | Validés comme cible |
| Correction du rejeu P0-B-11 | GO en premier |
| P0-B-22 Atomic Planning | GO immédiat en local |
| Fusion de l'ancienne proposition front | Non |
| P0-B-E3 | Prochain lot envisagé |
| Relevés distants | Attente Jérémy |
| Mise en production | Non autorisée |

Limites de la revue, selon le Product Architect : elle se fonde sur les résultats, les descriptions des migrations et les contrôles transmis par le Lead ; il n'a ni exécuté les tests ni inspecté le dépôt. Les trois vérifications documentaires sont des risques à examiner, pas des vulnérabilités démontrées. Les choix métier restent soumis à Jérémy.

Instruction au Lead : enregistrer cette revue, corriger le rejeu de P0-B-11, puis enchaîner sur P0-B-22. Le moteur atomique est l'une des premières fondations réutilisables de Human Intelligence : assez robuste pour les futures automatisations, sans développer AutoPilot prématurément.
