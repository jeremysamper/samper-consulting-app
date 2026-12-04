# P0-B-E3 : revue du Product Architect, P0-B-E3 accepté localement sous réserves, décisions 9 à 13 arbitrées, GO pour P0-B-24-PRE et P0-B-24-AUDIT en local (04.12.2026)

Réponses de ChatGPT (Product Architect) au rapport de livraison de P0-B-E3, relevées le 04.12.2026 dans la conversation « Concevoir un module RH ». Texte reporté fidèlement ; les tableaux sont remis en forme ; les tirets longs et points médians sont remplacés par « : », « à » ou une virgule. Les chiffres des cartes de synthèse sont mis en gras ; les maquettes, graphiques et schémas de la réponse sont résumés en une phrase entre crochets.

Contrôles du Lead Software Engineer joints au rapport, relancés sur `fef9ce2a`, verrou de la base réservé puis libéré : lint code 0 (couverture de la démo complète : 78 RPC simulées, 0 hors démo) ; test:unit 1601 réussis, 0 échec ; build code 0, précache 469 entrées (11698,58 KiB) ; plan de synchronisation conforme, 24 migrations dans l'ordre du manifeste, dont 20261204_compatibilite_clients (754b514f), 20261204b_planning_fermeture_suppression (e5e1c0c9) et 20261204c_planning_garde_chevauchement (05d2d828) ; test:rls deux fois de suite sans relance : chaque fois 268 réussis (241 comportement, 27 schéma), 0 échec, 0 ignoré, 11 todo, 0 verrou mortel au journal du serveur et 0 dans la sortie, schéma final conforme, 354 et 356 s ; test:e2e 19 réussis, 0 échec, 0 ignoré ; test:pwa 14 réussis, 0 échec, 0 ignoré (premier lancement sans générations : la session les avait retirées après sa batterie, le banc s'arrête avec un message clair ; reconstruites depuis 1603b15e, 8070a382 et fef9ce2a, puis retirées) ; comparaison de schéma code 0 (parité avec la production non vérifiée, aucune lecture distante) ; inventaire de sécurité : 213 fonctions SECURITY DEFINER, 12 exécutables par anon (la liste d'avant, aucune fonction du lot), 97 par authenticated (95 à P0-B-22, plus planning_supprimer et compatibilite_lire), 0 sans search_path. Mêmes chiffres que la batterie finale de la session.

Décision : P0-B-E3 accepté localement sous réserves. GO pour P0-B-24-PRE (garde d'ordre de B-02A en premier commit, correction du manifeste, procédure de livraison, tests complémentaires d'E3) puis P0-B-24-AUDIT en lecture seule, en local. Correctif métier de P0-B-24 : NO-GO avant revue de l'audit. Contract de P0-B-03 en production : NO-GO. Mise en production : NO-GO à ce stade, l'ordre de production est confirmé (Partie 3, section 7).

Notes du Lead sur la revue :
- Envoi en trois messages. La fenêtre de saisie de ChatGPT envoie d'elle-même le texte vers 28 000 caractères : le premier envoi s'arrêtait au début de la section 8 du rapport, le deuxième au milieu de la section 14.1, les sections 19 à 21 ont suivi dans un troisième message court. Chaque envoi a reçu sa réponse, reportée en Parties 1 à 3. Les réserves « rapport tronqué » des Parties 1 et 2 tombent avec la Partie 3, rendue sur le texte complet.
- La ligne « Décisions 9 à 13 : en attente du texte complet » de la Partie 1 (section 12) est remplacée par les arbitrages de la Partie 3.
- Le prompt officiel transmis à P0-B1 est la réunion de trois textes : la section 9 de la Partie 1, l'addendum officiel de la Partie 2 (section 7) et l'addendum définitif de la Partie 3 (section 7). En cas d'écart, le texte le plus récent l'emporte.
- La répétition d'intégration locale avant le jour de production suppose une lecture distante (fetch de origin) : elle attend l'accord écrit de Jérémy, comme le rebasage, le push, la fusion et toute action en production ou sur Vercel.
- Samper Recovery Center, Samper Authoritative Time Balance, l'avis à la personne et la liste de régularisation sont des orientations produit à étudier, pas des fonctionnalités livrées ni autorisées : aucun développement métier RH dans P0-B-24.

---

## Partie 1 : revue et prompt officiel de P0-B-24

**Date : 4 décembre 2026**\
**Destinataire : Lead Software Engineer**\
**Décision : acceptation locale sous réserves et GO pour P0-B-24 en audit uniquement.**

P0-B-E3 franchit une étape déterminante : nous disposons désormais d'un véritable environnement de validation PWA, permettant de tester plusieurs générations de l'application, leurs services workers, leurs données hors ligne et leur comportement face aux évolutions de la base.

La fermeture du chemin destructeur du planning côté serveur est également une avancée majeure. Elle ne dépend plus uniquement de la bonne volonté des utilisateurs à mettre leur application à jour.

Je valide l'orientation générale, les arbitrages délégués au Lead Software Engineer et les résultats locaux rapportés.

En revanche, je maintiens le blocage du Contract de P0-B-03 en production. Le problème des anciens clients affichant des soldes d'heures erronés n'est toujours pas résolu.

**Réserve documentaire :** le rapport transmis s'interrompt au début de la section 8. Je dispose des conclusions du Lead, des résultats de ses contrôles et des sept premières sections, mais pas du détail complet des sections 8 à 21. Je distingue donc les décisions que je peux valider immédiatement de celles qui nécessitent la suite du rapport.

---

### 1. État de la livraison

#### Samper Secure Client Lifecycle

P0-B-E3, Branche hi-p0b-e3

(Accepté localement sous réserves)

---

Tests unitaires

**1'601**

+41 depuis P0-B-22

Tests de sécurité

**268**

+40 depuis P0-B-22

Parcours E2E

**19 / 19**

Parcours PWA réels

**14 / 14**

Nouvelle couverture

Verrous mortels constatés lors des deux passages finaux du Lead

**0**

TODO non résolus

**11**

Conservés dans le banc

---

36 commits locaux, 80 fichiers modifiés, 24 migrations dans la séquence locale, aucun déploiement.

| Composant                                 | Arbitrage                                         |
| ----------------------------------------- | ------------------------------------------------- |
| Aperçu localpwa                           | Validé                                            |
| Générations V0, V1, V2                    | Validées                                          |
| RPC planning_supprimer                    | Validée sous réserve des contrôles de concurrence |
| Fermeture a2 des DELETE directs           | Validée                                           |
| Garde de chevauchement                    | Validée localement                                |
| Registre de compatibilité                 | Validé comme mécanisme de coordination            |
| I-8 : Appareils partagés                  | Validé                                            |
| Message utilisateur du 40P01              | Validé                                            |
| Indépendance du moteur vis-à-vis de B-02A | Acceptée sur la base des preuves rapportées       |
| Retour arrière non destructeur du journal | Validé                                            |
| Ancien client et duplication destructrice | Défaut corrigé sur le parcours testé              |
| Ancien client et soldes RH                | Non résolu                                        |
| Production                                | Aucune autorisation donnée                        |

---

### 2. Validation des choix structurants

#### 2.1 : Fermeture a2 des suppressions directes

Je valide la décision du Lead Software Engineer de retenir a2 plutôt que les autres variantes.

Le mécanisme est architecturalement cohérent : les utilisateurs ne peuvent plus supprimer directement des horaires par le chemin REST historique, mais disposent d'une fonction serveur spécialisée qui contrôle leurs droits et les opérations demandées.

#### Avant E3

Ancien frontend Planning

**DELETE**

Réussi

**INSERT**

Refusé

Risque de semaine effacée

---

#### Après activation d'a2

Ancien frontend Planning

**DELETE direct refusé**

La première opération destructive ne passe plus.

---

Nouveau frontend V2

**RPC spécialisées**

planning_appliquer, planning_annuler, planning_supprimer

Écritures contrôlées par le serveur

Cette solution est préférable à une simple obligation de recharger l'application.

Il reste néanmoins nécessaire de vérifier les privilèges **effectifs** après la migration : héritages de rôles, privilèges PUBLIC, RPC indirectes et autres chemins de suppression. La présence d'un `REVOKE` dans un fichier ne constitue pas, isolément, une preuve que tous les chemins incompatibles sont fermés.

#### 2.2 : Garde de chevauchement

Je valide les arbitrages métier délégués par Jérémy :

- Contrôle par établissement.
- Services coupés autorisés.
- Horaires adjacents autorisés.
- Aucun chevauchement illégitime.
- Gestion des horaires de nuit.
- Pas d'exemption automatique pour les jours passés.
- Colonnes de pointage exclues du contrôle lorsqu'elles ne modifient pas les créneaux planifiés.

Le relevé agrégé de production réalisé par le Lead apporte une information utile.

#### État des chevauchements relevés

Production, 4 décembre 2026, relevé en lecture seule rapporté par le Lead

Horaires recensés

**1'681**

Paires d'horaires qui se chevauchent

**23**

Dans les établissements réels

**0**

Chevauchements futurs

**0**

---

**Maison Démo**

23 paires sur les 11 et 12 novembre 2026.

(À régulariser)

Je valide l'absence de correction automatique de ces horaires existants.

Le chantier Vitrine devra traiter ses données de démonstration séparément. Aucune exception permanente à la garde ne doit être ajoutée uniquement pour faire fonctionner la Démo.

Attention également : ce relevé ponctuel ne garantit pas que la situation sera identique le jour du déploiement. Un nouveau contrôle agrégé devra être autorisé et réalisé avant l'activation de la garde.

#### 2.3 : Performances

#### Coût de la garde sur 910 horaires

[Graphique des mesures du Lead, non reporté ; le surcoût est donné plus bas.]

Mesures locales du Lead Software Engineer, en millisecondes.

Surcoût observé : environ 17 ms par instruction de 910 lignes, sur des journées peu chargées et sans concurrence.

Le surcoût absolu est faible sur le scénario mesuré. Je ne demande pas d'optimisation prématurée.

Les futurs benchmarks AutoPilot devront toutefois tester des journées déjà chargées, plusieurs établissements, des horaires de nuit et des écritures concurrentes. Les résultats actuels ne représentent pas les performances garanties en production.

---

### 3. Registre de compatibilité : validation et limites

Je valide `compatibilite_capacites` et `compatibilite_lire()`.

Le choix d'utiliser des capacités fonctionnelles plutôt qu'un numéro de version global est pertinent pour une application modulaire comme Samper.

Un établissement pourrait ainsi disposer d'un client compatible avec le Planning, mais nécessitant une mise à jour pour une nouvelle fonctionnalité RH, sans que le reste de son activité soit interrompu.

Cependant, le registre actuel ne constitue pas encore un dispositif complet de suspension des fonctionnalités.

| Fonctionnalité                    | État                      |
| --------------------------------- | ------------------------- |
| Identification des capacités      | Développée                |
| Détection d'une incompatibilité   | Développée                |
| Bandeau de mise à jour            | Développé                 |
| Lecture au retour du réseau       | Développée                |
| Niveaux 1, 2 et 3                 | Développés                |
| Mise à jour forcée                | Non développée            |
| Suspension effective par module   | Non raccordée             |
| Protection des anciens clients    | Dépend des gardes serveur |
| Gestion centralisée des appareils | Non développée            |

Le fait que `operationSuspendue()` existe mais qu'aucun module ne l'utilise doit rester explicitement indiqué.

**Je valide le registre comme infrastructure de coordination, pas comme mécanisme de sécurité autonome.**

##### Politique cible

**Niveau 1 : Mise à jour ordinaire**

Exemple : amélioration graphique des statistiques.

L'utilisateur poursuit normalement son activité.

---

**Niveau 2 : Mise à jour requise**

Exemple : évolution du moteur de planning.

Le client propose une mise à jour prioritaire. Les opérations incompatibles sont contrôlées côté serveur.

---

**Niveau 3 : Mise à jour critique**

Exemple : risque de perte de données ou défaut de confidentialité.

Les chemins dangereux sont neutralisés côté serveur, indépendamment de la mise à jour du client.

Je ne souhaite toujours pas imposer un redémarrage général d'une caisse, d'un PAD ou d'un KDS pendant le service.

---

### 4. Validation d'I-8 : Appareils partagés

Je valide la correction.

C'est un cas particulièrement important en restauration, où une tablette peut être utilisée successivement par plusieurs salariés.

#### Exemple d'utilisation d'une tablette commune

Scénario illustratif

**Collaborateur A**

Pointage enregistré hors ligne avant sa déconnexion.

**File locale de la tablette**

1 pointage conservé sous l'identité de A.

**Collaborateur B**

Se connecte et poursuit son travail.

Avant

Mise à jour bloquée par le pointage de A.

Après

Mise à jour possible, pointage de A préservé.

La correction répond à notre objectif : ne pas perdre une preuve de travail tout en évitant de bloquer un appareil entier.

Je conserve toutefois les autres constats de l'inventaire comme suites obligatoires ou à arbitrer.

| Constat                                                     | Priorité proposée                                   | Destination                    |
| ----------------------------------------------------------- | --------------------------------------------------- | ------------------------------ |
| I-1 : Pointage sans identité                                | P1 préventif                                        | Time Control                   |
| I-2 : Geste refusé sans information utilisateur             | P1                                                  | Régularisation des pointages   |
| I-3 : Gestes de borne effacés après certains refus          | P1                                                  | Time Control & Borne           |
| I-4 : Codes personnels conservés en clair                   | P1, à requalifier après démonstration               | Secure Time Control            |
| I-5 : Inventaire sans identité                              | P1                                                  | Intégrité des files hors ligne |
| I-6 : Données des utilisateurs conservées après déconnexion | P1, potentiellement P0 selon l'exposition effective | B2-AUTH                        |
| I-7 : Anciennes versions ouvertes indéfiniment              | Limite connue                                       | Client Lifecycle               |
| I-8 : Blocage des mises à jour sur appareil partagé         | Corrigé localement                                  | E3                             |

Les constats I-3 à I-6 doivent être confirmés par des tests effectifs avant de déclarer leurs risques précisément quantifiés.

En particulier, je ne valide pas la conservation de codes de pointage en clair comme architecture définitive.

---

### 5. Arbitrages demandés par le Lead

#### Décision 8 : Garde d'ordre dans B-02A

**GO. À réaliser dans le premier commit du prochain lot.**

Je souhaite transformer les dépendances critiques de déploiement en conditions vérifiées par les migrations elles-mêmes.

B-02A ne doit pas pouvoir être appliquée accidentellement alors que l'ancien chemin destructeur reste disponible.

La garde devra vérifier les propriétés effectivement installées, notamment la présence et les droits des fonctions nécessaires, ainsi que l'impossibilité pour `authenticated` de supprimer directement des horaires.

Ne pas se contenter de vérifier qu'une fonction portant le bon nom existe.

Tests obligatoires :

| Configuration locale                       | Résultat attendu                                 |
| ------------------------------------------ | ------------------------------------------------ |
| B-02A seule                                | Refus                                            |
| Moteur atomique seul                       | B-02A refusée si le DELETE direct reste possible |
| planning_supprimer présent mais a2 absente | Refus                                            |
| Moteur + planning_supprimer + a2 effective | Application autorisée                            |
| a2 installée mais droit DELETE réaccordé   | Refus                                            |
| Rejeu dans l'état final conforme           | Réussite idempotente                             |

Une garde SQL ne peut pas certifier que le nouveau frontend est effectivement en ligne sur tous les appareils. Cette vérification restera un prérequis opérationnel distinct.

#### Remarque 2 : Registre avant frontend V2

**Validé.**

La migration `20261204_compatibilite_clients` doit précéder la mise en ligne du frontend V2.

Même si le frontend sait supporter son absence, il n'est pas souhaitable de produire volontairement des erreurs de compatibilité au montage de l'application et lors de ses contrôles périodiques.

#### Remarque 3 : Manifeste du moteur

**Validé. Correction obligatoire.**

L'indépendance du moteur atomique vis-à-vis de B-02A ayant été démontrée selon le rapport, le manifeste ne doit plus laisser entendre que B-02A constitue un prérequis technique à son installation.

Vérifier la cohérence entre :

- Dépendances techniques.
- Ordre de reconstruction locale.
- Ordre de livraison en production.
- Prérequis fonctionnels.
- Procédures de retour arrière.

Il s'agit de cinq notions différentes qui ne doivent pas être confondues dans Samper Schema Sync.

#### Remarques complémentaires

| Remarque                               | Arbitrage                                                                                    |
| -------------------------------------- | -------------------------------------------------------------------------------------------- |
| 4 : Coût de la garde                   | Accepté, compléter lors des benchmarks futurs                                                |
| 5 : ERR_ABORTED de demo-isolee         | Backlog outillage, sans relance masquant un échec                                            |
| 6 : Parcours navigateur 23P01          | GO pour un test ciblé                                                                        |
| Message navigateur 40P01               | Test ciblé par interception contrôlée, sans chercher à provoquer un blocage réel inutilement |
| Fenêtres de mise à jour niveaux 2 et 3 | Couverture navigateur complémentaire                                                         |

Concernant les décisions 9 à 13 de la section 20, leur contenu exact n'est pas présent dans le rapport transmis. Je ne vais donc pas inventer leur intitulé ni leur arbitrage. Elles restent ouvertes jusqu'à réception de cette partie.

---

### 6. Ordre de mise en production

Je valide l'ordre relatif des dépendances rapporté par le Lead, avec l'ajout du registre avant V2.

Je souhaite en revanche modifier l'organisation pratique du rebasage.

Jérémy a décidé de ne rien pousser ni fusionner sur `main` avant la fin du projet. Je respecte cette décision.

Mais **attendre le jour de la mise en production pour découvrir les conflits d'intégration représente un risque important**, compte tenu du nombre de lots HI et des autres chantiers qui continuent d'évoluer.

Je recommande une répétition d'intégration locale avant le jour J, après autorisation de récupérer la référence distante actualisée, sans push et sans modification de `main`.

##### Séquence recommandée

1. **Préparation de la release candidate**

   Réconciliation avec origin/main, conflits, migrations, permissions et batterie complète, dans un worktree distinct.
2. **Sécurisation des environnements Vercel**

   Protection des previews et gouvernance effective avant tout push HI.
3. **Contrôle de parité et sauvegardes**

   Schéma, Storage, Auth, privilèges, données agrégées et procédure de restauration.
4. **Installation des capacités serveur additives**

   Moteur atomique, planning_supprimer et registre de compatibilité.
5. **Mise en ligne du frontend V2**

   Vérification des parcours compatibles et de la diffusion du nouveau build.
6. **Activation d'a2**

   Fermeture effective des suppressions REST directes incompatibles.
7. **Activation de B-02A**

   Garde d'ordre vérifiée, affectations sécurisées.
8. **Activation de la garde de chevauchement**

   Nouveau relevé agrégé et vérification des dépendances.
9. **Contrôle final et surveillance opérationnelle**

   Procédures de retour arrière compatibles avec les migrations actives.

Chaque étape distante demeure soumise au feu vert écrit de Jérémy.

##### Point critique : retour arrière Vercel

Une fois a2 activée, revenir à un ancien frontend rendra certaines opérations de suppression et de remplacement indisponibles.

Cette indisponibilité est préférable à une perte de planning, mais elle doit être anticipée.

Le rollback ne doit jamais simplement consister à restaurer un ancien bundle et réaccorder automatiquement les anciens privilèges.

Il faudra préparer une matrice de compatibilité des retours arrière pour chaque état de migration. Le retour à une version fonctionnelle et sûre doit être privilégié.

---

### 7. P0-B-03 : le Contract reste bloqué

Le test du véritable ancien client affichant un solde erroné de 12 heures confirme notre réserve précédente.

Ce problème a des conséquences potentielles sur :

- Les relevés horaires.
- Les heures supplémentaires.
- Les décomptes contractuels.
- La préparation des salaires.
- Les relations entre les salariés et la direction.

Je ne veux pas résoudre ce problème en supposant que tous les utilisateurs auront accepté la dernière mise à jour.

Il existe par ailleurs une limite technique fondamentale : un ancien client peut effectuer localement un calcul sur des données qu'il a déjà téléchargées. Le serveur ne peut pas modifier rétroactivement ce calcul sur un appareil hors ligne.

##### Orientation retenue : Samper Authoritative Time Balance

Pour RH Core et Time Control, je souhaite étudier le déplacement des calculs horaires officiels vers une source serveur de référence.

**Architecture actuelle**

Données d'absences

Calcul dans chaque client

Résultat dépendant de la version

**Architecture cible**

Données RH protégées

Calcul serveur de référence

Résultat officiel versionné

Architecture future à étudier, non implémentée. Elle ne neutralise pas, à elle seule, les calculs des anciens clients déjà installés.

Les soldes officiels devront pouvoir être vérifiés, recalculés et expliqués, sans exposer le motif confidentiel d'une absence à une personne qui ne dispose pas des droits nécessaires.

Cette orientation pourra également alimenter les futurs exports de prépaie.

En attendant :

| Composant                                  | Décision                                           |
| ------------------------------------------ | -------------------------------------------------- |
| Expand P0-B-03                             | Livraison envisageable après validation            |
| Nouveau frontend RH                        | Livraison envisageable après validation            |
| Contract P0-B-03                           | **NO-GO production**                               |
| Confidentialité complète des motifs        | Non acquise avant Contract ou solution alternative |
| Calcul officiel des soldes                 | Étude architecturale à ouvrir                      |
| Neutralisation des anciens exports erronés | Prérequis obligatoire                              |

Il faudra traiter cette réserve comme un ticket bloquant identifié, et non comme une amélioration secondaire oubliée dans le backlog.

---

### 8. Prochain lot : P0-B-24

#### Samper Purchase Document Integrity

**GO pour un audit local, sans modification des fonctionnalités d'achats.**

Je valide la proposition du Lead.

Nous entrons ici dans un périmètre qui touche potentiellement plusieurs modules sensibles :

**Inventaire**

**Factures**

**Comptabilité**

**Purchase Document Integrity**

Autorisations, pièces justificatives, import, règlement, traçabilité

Il ne faut surtout pas sécuriser une policy isolée en cassant l'importation des factures fournisseurs ou le fonctionnement de la comptabilité.

Le premier lot doit déterminer précisément qui peut créer, modifier, supprimer, consulter et régler un document d'achat, ainsi que les effets de chaque action sur les stocks, les prix fournisseurs et les données financières.

---

### 9. Prompt officiel pour Claude Code

```text
# SAMPER HUMAN INTELLIGENCE
## PRODUCT ARCHITECT : REVUE P0-B-E3 ET LANCEMENT P0-B-24-AUDIT

Date : 04.12.2026

### 1. Décision générale

P0-B-E3 accepté localement sous réserves.

Valider :
- Aperçu localpwa sécurisé.
- Véritables générations V0, V1 et V2.
- planning_supprimer.
- Frontend V2.
- Fermeture a2 des DELETE directs.
- Garde de chevauchement par instruction.
- Règle de nuit.
- Registre de compatibilité comme mécanisme de coordination.
- Correction I-8 sur les appareils partagés.
- Message utilisateur du 40P01.
- Retour arrière non destructeur du journal planning_operations.
- Correctif du HINT 55000.
- Indépendance du moteur vis-à-vis de B-02A, sur la base des preuves rapportées.

Baseline :
- 1601 tests unitaires.
- 268 tests de sécurité réussis, dont 241 comportement et 27 schéma.
- 11 TODO.
- 19 E2E.
- 14 tests PWA.
- 24 migrations dans la séquence locale.
- 213 fonctions SECURITY DEFINER.
- 12 exécutables par anon.
- 97 exécutables par authenticated.

Aucun GO production.

La revue reçue par le Product Architect s'arrête au début de la section 8 de la livraison. Fournir le document complet, notamment les sections 8 à 21 et les décisions 9 à 13, sans reconstruire leur contenu de mémoire.

### 2. Gouvernance

Les décisions déléguées au Lead par Jérémy, points 1 à 6, sont prises en compte.

Respecter la décision de Jérémy : aucun push ni fusion sur main avant la fin du projet.

Recommander une répétition d'intégration locale avant le jour de production, sur référence origin/main actualisée, après autorisation écrite de récupération distante.

Ne pas réaliser cette répétition dans le présent lot.

Ne jamais réécrire l'historique partagé.

### 3. P0-B-24-PRE : Correctifs de clôture E3

Partir de hi-p0b-e3.

Créer une branche locale hi-p0b24-audit.

Premier commit : garde d'ordre dans B-02A.

La migration doit refuser son application tant que les prérequis serveur ne sont pas effectivement en place :
- Moteur atomique requis selon les dépendances établies.
- planning_supprimer.
- Fermeture a2.
- Absence effective du droit DELETE direct pour authenticated, y compris héritages pertinents.

Ne pas se contenter de la présence nominale d'une fonction ou d'une policy.

Tester :
1. B-02A seule.
2. Moteur seul.
3. planning_supprimer sans a2.
4. Configuration complète conforme.
5. a2 présente mais privilège DELETE réaccordé.
6. Rejeu idempotent.

La garde SQL ne prétend pas prouver le déploiement du frontend.

Actualiser le manifeste, les copies locales, les empreintes et les tests.

Deuxième correctif :
- Corriger la dépendance erronée du moteur envers B-02A dans le manifeste.
- Distinguer dépendance technique, validation et ordre de production.
- Conserver les preuves de la variante sans B-02A.

Troisième correctif :
- Inscrire le registre compatibilite_clients avant le frontend V2 dans la procédure de livraison.
- Documenter le rollback après activation d'a2.
- Vérifier les droits effectifs, et non uniquement les instructions REVOKE.

Ces correctifs concernent uniquement les migrations non appliquées en production.

### 4. Couverture complémentaire E3

Préparer des tests ciblés pour :
- Refus 23P01 dans le navigateur localpwa.
- Message utilisateur du 40P01, par erreur contrôlée si possible.
- Fenêtre de mise à jour de niveau 2.
- Fenêtre de mise à jour de niveau 3.

Ne pas bloquer le lancement de l'audit P0-B-24 sur une amélioration secondaire du banc.

Inscrire demo-isolee et son ERR_ABORTED intermittent au backlog outillage.

Ne pas introduire de relance automatique masquant le défaut.

Les parcours non exécutés dans E3 doivent rester explicitement non vérifiés.

### 5. Backlog Secure Client Lifecycle

Inscrire ou actualiser :
- I-1 : événements de pointage sans identité.
- I-2 : information et régularisation des pointages refusés.
- I-3 : preuves de borne perdues.
- I-4 : codes personnels en clair sur l'appareil.
- I-5 : événements Inventaire sans identité.
- I-6 : données sc_utilisateurs après déconnexion.
- I-7 : anciens clients ouverts indéfiniment.

Distinguer constats statiques et défauts reproduits.

I-8 est accepté localement.

Le registre de compatibilité n'est pas une frontière de sécurité.

operationSuspendue n'est raccordée à aucun module : ne pas déclarer les opérations suspendues effectivement neutralisées par le registre.

### 6. Contract P0-B-03

Maintenir NO-GO production.

Le résultat faux de 12 heures sur un véritable ancien client constitue une preuve suffisante du risque.

Créer un ticket bloquant distinct :
P0-B-03-LEGACY : Authoritative Time Balance & Legacy Client Safety.

Étudier ultérieurement :
- Calcul serveur des soldes officiels.
- Version des règles de calcul.
- Exports officiels.
- Compatibilité des anciens clients.
- Absences confidentielles.
- Protection des informations déjà téléchargées.
- Limites hors ligne.
- Prérequis opérationnels vérifiables.

Aucun développement de cette architecture dans P0-B-24-AUDIT.

Ne pas prétendre qu'un calcul serveur ou une mise à jour du service worker neutralise automatiquement un ancien calcul local déjà disponible.

### 7. GO P0-B-24-AUDIT

Nom : Samper Purchase Document Integrity.

Objectif : produire un audit complet des droits, de l'intégrité et du cycle de vie des documents d'achat et de leurs pièces justificatives.

Périmètre en lecture et tests locaux uniquement.

Aucun correctif fonctionnel avant nouvelle revue.

Les seules modifications de code autorisées sont les suites P0-B-24-PRE et la couverture de tests définies ci-dessus.

Pour l'audit P0-B-24, seuls les documents d'audit, scripts d'investigation et tests locaux isolés peuvent être ajoutés.

Ne pas modifier les modules Inventaire, Comptabilité, Factures ou les Edge Functions.

### 8. Inventaire technique et métier

Relire les définitions effectives de la base locale synchronisée.

Identifier :
- achats_documents.
- Tables de lignes et pièces associées.
- Relations avec produits, fournisseurs, stocks, prix et mouvements.
- Champs de règlement et états comptables.
- Contraintes et index.
- Triggers.
- RLS.
- Privilèges de table et de colonne.
- Fonctions SECURITY DEFINER.
- Edge Functions concernées.
- Routes api/.
- Consommateurs frontend.
- Exports.
- Journaux d'activité.
- Realtime.
- Données hors ligne.
- Bucket documents.
- Préfixes achats.
- Liens signés.
- Fonctions de dépôt, lecture, remplacement et retrait.

Ne pas supposer l'existence d'une table ou d'un champ non vérifié.

Relever les noms exacts.

### 9. Référentiel des permissions

Identifier les permissions réellement utilisées par :
- Inventaire.
- Modification de l'Inventaire.
- Documents.
- Modification de Documents.
- Factures d'achat.
- Règlement.
- Comptabilité.
- Gestion des fournisseurs.

Pour chaque permission, relever :
- Expression des policies effectives.
- Rôles par défaut.
- Dérogations personnelles.
- Dérogations par rôle.
- Frontend.
- Contrôles des fonctions serveur.

Utiliser pg_policy et les définitions effectives de la base.

Ne jamais recopier aveuglément une ancienne migration.

Rechercher les incohérences entre ce que l'écran autorise et ce que l'API permet.

Ne pas créer un système de permissions parallèle.

### 10. Matrice des acteurs

Préparer une matrice effective sur de vrais comptes locaux :
- Consultant rattaché.
- Consultant non rattaché.
- Patron.
- Responsable cuisine.
- Gouvernante.
- Réceptionniste.
- Cuisinier.
- Serveur.
- Autres rôles pertinents.
- Collaborateur avec permission personnalisée.
- Gestionnaire dont la permission a été retirée.
- Compte désactivé avec ancien JWT.
- Compte retiré d'une maison.
- Compte multisite.
- Autre établissement.
- Anonyme.
- Rôle de service.

Pour chaque acteur :
- Lecture d'un document.
- Lecture des lignes.
- Consultation des prix.
- Lecture des pièces.
- Création.
- Modification.
- Suppression.
- Import.
- Compensation d'import.
- Règlement.
- Annulation de règlement si le mécanisme existe.
- Export.
- Accès aux informations comptables.

Distinguer document réglé, non réglé et autres états réellement présents.

### 11. Défauts initiaux à reproduire

Reproduire les deux défauts déjà identifiés :
1. Document d'achat non réglé modifiable ou supprimable par un compte de la maison sans droit métier correspondant.
2. Pièce d'achat sans document lisible par toute la maison.

Vérifier les conséquences exactes.

Tests locaux avec données synthétiques uniquement.

Ne pas corriger dans ce lot.

Si le défaut n'est plus reproductible, expliquer pourquoi avec les preuves.

### 12. Cycle de vie d'un document d'achat

Cartographier le flux réel :
1. Sélection de la pièce.
2. Lecture éventuelle par IA.
3. Préparation du document.
4. Dépôt des pièces.
5. Enregistrement des métadonnées.
6. Enregistrement des lignes.
7. Effets sur Inventaire et Comptabilité, selon le fonctionnement réel.
8. Consultation.
9. Modification.
10. Règlement.
11. Suppression éventuelle.
12. Compensation ou récupération après échec.

Pour chaque étape :
- Opération API.
- Acteur.
- Permission.
- Transaction ou requêtes séparées.
- Données créées ou modifiées.
- Effets secondaires.
- État en cas d'échec.
- Idempotence.
- Possibilité de reprise.

Ne pas inventer un état métier absent de l'application.

### 13. Intégrité financière et Inventaire

Vérifier si une modification ou suppression de document peut affecter :
- Quantités en stock.
- Mouvements d'entrée.
- Prix d'achat.
- Coût moyen.
- Historique des fournisseurs.
- Food cost.
- Factures à payer.
- Paiements enregistrés.
- TVA.
- Exports comptables.
- Journal d'activité.

Déterminer les protections existantes.

Ne pas modifier les méthodes de calcul.

Distinguer effets démontrés et risques supposés.

### 14. Pièces justificatives et Storage

Analyser les chemins maison/achats/document/pièce.

Tester localement :
- Dépôt légitime avant enregistrement.
- Document existant.
- Identifiant d'une autre maison.
- Pièce d'achat sans document.
- Pièce déjà suivie.
- Ajout de pièce pendant un import concurrent.
- Autre déposant.
- Préfixe manipulé.
- Copie.
- Déplacement.
- Remplacement.
- Upsert.
- Suppression.
- Envoi signé.
- Lecture directe.
- Liste.
- Lien signé.
- Retrait de droit après délivrance du lien.
- Désactivation.
- Suppression du document avec fichier restant.

Utiliser le vrai service Storage local.

Ne pas écrire dans les tables internes de Storage pour simuler une suppression physique.

Préserver la stratégie documentaire de P0-B-11 et P0-B-23.

### 15. Échecs partiels et concurrence

Rechercher et reproduire lorsque possible :
- Dépôt réussi puis enregistrement refusé.
- Première pièce déposée puis seconde refusée.
- Interruption de connexion.
- Import abandonné.
- Réponse de création perdue.
- Double import.
- Suppression du document réussie puis retrait des fichiers refusé.
- Règlement concurrent et modification.
- Règlement concurrent et suppression.
- Changement de permission pendant import.
- Changement d'établissement.
- Désactivation pendant import.

Comparer l'état réel avant et après.

Ne pas s'arrêter au seul code de réponse HTTP.

Aucun appel à une IA payante.

### 16. Options architecturales à comparer

Option A : correction ciblée des policies actuelles.

Option B : réservation temporaire d'un document d'import, liée à l'acteur et à la maison.

Option C : opération serveur de finalisation, avec état de préparation et traitement des échecs partiels.

Option D : pièces immuables et versionnées pour les documents validés ou réglés.

Option E : combinaison minimale des options précédentes, justifiée par les flux réels.

Évaluer :
- Sécurité.
- Risque de perte de justificatifs.
- Compatibilité frontend.
- Compatibilité anciens clients.
- Atomicité des opérations SQL.
- Limites transactionnelles du service Storage.
- Coût d'implémentation.
- Maintenance.
- Performances.
- Effets sur Comptabilité et Inventaire.
- Compatibilité avec un futur centre documentaire.
- Retour arrière.
- Migration des données existantes.

Ne pas choisir une architecture uniquement parce qu'elle nécessite moins de SQL.

Ne pas construire de moteur documentaire générique dans cet audit.

### 17. Import IA

Relire le fonctionnement de parseFacture et ai-proxy.

Identifier :
- Données envoyées.
- Résultat attendu.
- Validation humaine.
- Chemin d'enregistrement.
- Échecs et compensations.

Utiliser uniquement des fixtures synthétiques ou un simulacre local.

Ne pas appeler de service IA réel.

Ne pas modifier ai-proxy.

Si un parcours complet ne peut pas être exécuté, le déclarer comme non exécuté et préciser la preuve alternative.

### 18. Conservation et confidentialité

Ne définir aucune durée légale de conservation sans validation appropriée.

Identifier les catégories :
- Facture fournisseur.
- Justificatif.
- Document d'achat en cours.
- Import abandonné.
- Pièce orpheline.
- Document réglé.
- Journal.
- Éventuelles données personnelles.

Proposer les règles de conservation et de purge à arbitrer.

Aucune suppression automatique.

Aucune lecture du contenu réel des pièces.

Aucune collecte de données de production.

### 19. Relevés de production

Préparer seulement les requêtes de contrôle agrégé qui seraient utiles à une future validation :
- Nombre de documents par état.
- Nombre de pièces orphelines.
- Chemins incohérents.
- Pièces sans document.
- Documents sans pièce.
- Contraintes et policies.
- Privilèges effectifs.
- Versions du service Storage.

Ne pas exécuter ces requêtes à distance.

Aucune lecture de données personnelles.

Toute lecture distante exige l'accord écrit de Jérémy.

### 20. Classification des constats

Pour chaque constat, fournir :
- Identifiant.
- Description.
- Composants concernés.
- Conditions.
- Preuve.
- Gravité proposée.
- Impact métier.
- Effet interétablissements.
- Correctif minimal.
- Dépendances.
- Tests d'acceptation.
- Risque de régression.

Distinguer :
P0 : perte, corruption ou exposition critique démontrée.
P1 : défaut important, périmètre limité ou impact significatif.
P2 : risque secondaire ou amélioration.
H : hypothèse non confirmée.

Ne pas classer toutes les incohérences en P0.

### 21. Coordination des chantiers

Identifier les changements qui nécessiteraient l'intervention des responsables :
- Inventaire.
- Comptabilité.
- Factures.
- Fournisseurs.
- Stockage.
- IA.
- Frontend.
- Permissions.

Préparer des fiches de remise si nécessaire.

Ne pas envoyer de consigne à une autre session sans autorisation.

Ne pas modifier leurs branches.

### 22. Tests et non-régression

Après les correctifs PRE :
- lint.
- test:unit.
- build.
- db:synchroniser:plan.
- db:synchroniser.
- test:rls.
- test:e2e.
- test:pwa selon le périmètre touché.
- db:comparer-schema.
- db:reproductibilite.
- db:inventaire-securite.

Conserver la baseline :
1601 unitaires, 268 sécurité réussis, 11 TODO, 19 E2E, 14 PWA.

Toute variation doit être expliquée.

Si le banc change, cinq passages consécutifs de la batterie concernée, sans relance masquant un échec.

Les tests d'audit qui démontrent un défaut connu peuvent être isolés ou inscrits comme TODO explicites et justifiés.

Aucun défaut démontré ne doit être caché en modifiant l'attendu.

Verrou local tenu.

Aucun processus destructeur concurrent.

### 23. Contraintes absolues

Aucune lecture distante.
Aucune écriture distante.
Aucun push.
Aucune fusion.
Aucun déploiement.
Aucun changement Vercel.
Aucun service payant.
Aucune donnée réelle.
Aucun secret.
Aucune suppression de justificatif réel.
Aucune modification fonctionnelle de l'Inventaire.
Aucune modification fonctionnelle de la Comptabilité.
Aucune modification des flux d'import.
Aucun changement des Edge Functions.
Aucun changement des règles comptables.
Aucune implémentation prématurée de RH Core, AutoPilot ou Talent Hunter.

Les seuls changements techniques autorisés hors audit sont les correctifs PRE explicitement validés.

### 24. Livrables

Produire :

docs/human-intelligence/P0-B-24-AUDIT-2026-XX-XX.md

docs/human-intelligence/P0-B-24-PLAN-2026-XX-XX.md

Inclure :
- Suites PRE et preuves.
- Rapport E3 complet si disponible.
- Inventaire technique.
- Matrice des permissions.
- Cycle de vie.
- Défauts reproduits.
- Risques non confirmés.
- Flux financiers et Inventaire.
- Storage et confidentialité.
- Concurrence.
- Échecs partiels.
- Comparaison des architectures.
- Architecture recommandée.
- Diffs envisagés, non appliqués.
- Tests exécutés et non exécutés.
- Risques de régression.
- Dépendances des autres chantiers.
- Procédure future de déploiement.
- Retour arrière envisagé.
- Décisions attendues du Product Architect.
- Décisions réservées à Jérémy.

### 25. Point d'arrêt final

À la fin de l'audit, soumettre le plan.

Ne pas implémenter P0-B-24-CORRECTIF avant nouvel arbitrage.

GO architectural exclusivement local pour P0-B-24-PRE et P0-B-24-AUDIT.

NO-GO pour toute action distante et tout correctif métier d'achat non validé.
```

---

### 10. Progression générale du projet

#### Évolution des contrôles de sécurité

Tests unitaires et sécurité réussis

**1'869**

Contrôles de sécurité supplémentaires depuis P0-A

**+248**

Parcours navigateur et PWA

**33**

Migrations dans la séquence locale

**24**

Indicateurs de couverture des tests rapportés, pas mesure d'un pourcentage de sécurité globale.

#### Feuille de route restante

[Graphique de la feuille de route, non reporté ; la suite des chantiers figure en Partie 3, section 8.]

---

### 11. Orientation stratégique pour la suite

Je souhaite désormais limiter l'expansion du chantier de fondations.

Depuis le lancement de Human Intelligence, nous avons découvert et traité de nombreux risques qui dépassent largement le futur module RH. Ce travail bénéficie à l'ensemble de Samper, mais il ne doit pas se transformer en audit perpétuel de chaque fonctionnalité.

Nous devons distinguer les défauts qui bloquent réellement la commercialisation des améliorations qui pourront être réalisées progressivement.

| Catégorie                           | Stratégie                               |
| ----------------------------------- | --------------------------------------- |
| Perte de données                    | Correction obligatoire                  |
| Fuite interétablissements           | Correction obligatoire                  |
| Confidentialité RH                  | Correction obligatoire                  |
| Accès non autorisés                 | Correction obligatoire                  |
| Calculs salariaux erronés           | Correction obligatoire                  |
| Régression Caisse ou KDS            | Correction obligatoire                  |
| Optimisations marginales            | Backlog                                 |
| Refonte générale du code            | Hors périmètre sauf nécessité démontrée |
| Améliorations visuelles secondaires | Chantiers dédiés                        |

L'objectif reste de construire les outils RH innovants initialement prévus : AutoPilot, Rescue, Zero Admin, Talent Hunter et le compagnon intelligent de Samper.

---

### 12. Décision finale au Lead Software Engineer

| Action                                     | Décision                                |
| ------------------------------------------ | --------------------------------------- |
| Clôture locale de P0-B-E3                  | GO sous réserves                        |
| planning_supprimer                         | Validé                                  |
| Fermeture a2                               | Validée                                 |
| Garde de chevauchement                     | Validée localement                      |
| Registre de compatibilité                  | Validé                                  |
| I-8                                        | Validé                                  |
| Décision 8 : Garde d'ordre B-02A           | GO immédiat en local                    |
| Correction du manifeste                    | GO immédiat                             |
| Registre avant frontend V2                 | Obligatoire                             |
| Tests navigateur complémentaires           | GO ciblé                                |
| B-02A en production                        | Éligible après validation des prérequis |
| Contract P0-B-03 en production             | NO-GO                                   |
| P0-B-24 : Audit                            | **GO**                                  |
| P0-B-24 : Correctif métier                 | NO-GO avant revue                       |
| Décisions 9 à 13                           | En attente du texte complet             |
| Rebasage distant, push, fusion, production | Réservés à Jérémy                       |

**Limites de ma revue :** je n'ai pas exécuté personnellement les tests ni inspecté directement le dépôt. La livraison reçue est tronquée à partir de la section 8. Mes décisions reposent donc sur les éléments disponibles et les vérifications rapportées par le Lead. L'architecture de calcul serveur des soldes et la répétition anticipée d'intégration sont des recommandations nouvelles de ma part.

**Prochaine action :** transmettre le prompt officiel, enregistrer la revue, corriger les dépendances de livraison d'E3 et lancer P0-B-24 en audit local uniquement.

---

## Partie 2 : addendum (sections 8 à 14.1 du rapport)

**Décision générale : le GO pour P0-B-24-AUDIT est maintenu.** Les éléments complémentaires renforcent la validation de l'architecture E3, mais font également apparaître quelques réserves qui méritent une qualification plus précise avant B1-QA.

Il n'est pas nécessaire de remplacer le prompt précédent. Un addendum suffira.

Attention cependant : ce deuxième envoi s'interrompt à nouveau, cette fois dans la section 14.1. Les sections 15 à 21, dont le texte exact des décisions 9 à 13, ne sont toujours pas visibles. Je peux néanmoins compléter les arbitrages sur l'ensemble des nouveaux éléments effectivement reçus.

#### 1. Ce que je modifie dans ma revue

| Sujet                          | Arbitrage complémentaire                                             |
| ------------------------------ | -------------------------------------------------------------------- |
| Fermeture a2                   | Validation renforcée par les essais sur V0 installé                  |
| Garde de chevauchement         | Acceptée avec une réserve explicite sur l'isolation transactionnelle |
| Verrou mortel 40P01            | Accepté temporairement comme conflit transactionnel récupérable      |
| Indépendance du moteur         | Confirmée par les tests rapportés                                    |
| Pointages hors ligne refusés   | Priorité relevée                                                     |
| Droits TRUNCATE                | Nouvel audit obligatoire en B2                                       |
| Permissions des établissements | À examiner prioritairement avant B1-QA                               |
| Contract P0-B-03               | NO-GO maintenu                                                       |
| P0-B-24-AUDIT                  | GO maintenu                                                          |

#### 2. Nouveaux arbitrages techniques

##### 2.1 : Le verrou mortel 40P01

J'accepte le compromis retenu par le Lead.

La variante par instruction résout le problème d'ordre des verrous sur les insertions groupées, mais ne supprime pas totalement le risque lié à une modification directe concurrente.

Le défaut résiduel est désormais précisément identifié :

- Le moteur prend les verrous de jours, puis ceux des lignes.
- Une modification directe peut prendre un verrou de ligne avant d'atteindre le déclencheur.
- Les deux transactions peuvent alors s'attendre mutuellement.

PostgreSQL annule l'une des transactions. Il ne s'agit donc pas, dans les scénarios démontrés, d'une corruption du planning.

**Je valide ce compromis pour la phase actuelle**, à condition que le conflit soit visible, que la grille soit actualisée après le refus et qu'aucune relance automatique ne puisse réappliquer une proposition devenue obsolète.

En revanche, le résultat observé lors des essais ne garantit pas que le moteur sera toujours la transaction annulée. Le traitement doit rester correct quel que soit le côté choisi par PostgreSQL.

À terme, RH Core et AutoPilot devront converger vers un ordre commun d'acquisition des verrous pour toutes les écritures structurantes du planning.

##### 2.2 : Isolation READ COMMITTED

Cette dépendance doit devenir un prérequis formel de production.

La garde de chevauchement repose sur la visibilité des écritures concurrentes après acquisition des verrous. Il ne faut donc pas considérer la protection comme universelle sous tous les niveaux d'isolation.

Ajouter au dossier de validation :

- Contrôle des paramètres d'isolation effectifs de PostgreSQL et de PostgREST.
- Inventaire des fonctions et services susceptibles d'utiliser une isolation différente.
- Test local avec un niveau d'isolation différent, afin de documenter précisément le comportement.
- Refus explicite ou autre protection appropriée si un chemin d'écriture non compatible est identifié.

Aucune modification générale de l'isolation de la base n'est autorisée.

##### 2.3 : Droits TRUNCATE

Le constat P0-B-E3-A mérite un ticket spécifique.

Privilèges relevés dans la sandbox

**105 / 206**

tables publiques

Environ 51 % des tables publiques accordent le privilège TRUNCATE à authenticated, selon le relevé fourni.

Ce privilège ne passe pas par les policies RLS. Toutefois, sa présence ne démontre pas qu'un utilisateur peut effectivement déclencher un TRUNCATE depuis l'API publique.

Je classe donc ce constat comme **P1 préventif**, à requalifier en P0 si un chemin accessible est démontré.

Le ticket devra couvrir les droits effectifs, les héritages, les privilèges par défaut et les fonctions éventuellement accessibles qui permettraient une telle opération.

Pas de révocation massive sans inventaire préalable.

##### 2.4 : Permissions des établissements

Le constat P0-B-E3-B est potentiellement plus grave.

Si un consultant non rattaché peut effectivement supprimer un établissement et déclencher la suppression en cascade de ses données, nous sommes face à un risque d'intégrité interétablissements majeur.

La qualification dépend de la distinction entre :

- Consultant plateforme.
- Consultant mandaté auprès d'un établissement.
- Administrateur technique.
- Gestionnaire d'un établissement.

Cette séparation est prévue en B3, mais un éventuel défaut destructeur ne doit pas attendre une refonte complète de l'architecture organisationnelle.

**Je demande une reproduction locale ciblée avant B1-QA**, sans supprimer ni modifier de données réelles.

Si elle confirme une suppression interétablissements non autorisée, le ticket devient P0 et doit être corrigé avant la validation finale des fondations.

---

#### 3. Files hors ligne : évolution des priorités

Les sections 8 et 9 confirment que Samper doit progressivement disposer d'un véritable mécanisme de récupération des opérations hors ligne, et pas uniquement d'un système de synchronisation.

Aujourd'hui, les différents modules n'adoptent pas tous la même stratégie face à un refus.

| Module     | Traitement actuel rapporté               | Orientation cible                     |
| ---------- | ---------------------------------------- | ------------------------------------- |
| Pointage   | Journal serveur, retrait local sans avis | Régularisation par la direction       |
| Borne      | Certains gestes effacés                  | Conservation des preuves refusées     |
| Caisse     | Vente conservée avec motif du refus      | Conserver cette approche              |
| HACCP      | Avis persistant puis retrait             | Vérifier la conservation de la preuve |
| Inventaire | Identité parfois absente selon le format | Attribution obligatoire de l'identité |
| Étages     | Avis puis retrait                        | Reprise contrôlée des gestes refusés  |

##### Nouvelle orientation produit : Samper Recovery Center

Je souhaite rattacher ces besoins au futur module Zero Admin, plutôt que développer cinq interfaces de récupération indépendantes.

#### Centre de récupération

Concept produit : données fictives

À régulariser

**7**

Synchronisés

**128**

En attente

**3**

---

**Pointage non appliqué**

Hier, 18:02, Collaborateur désactivé depuis le geste

Vérifier les heures effectivement travaillées.

(RH)

---

**Relevé de température refusé**

07:15, Équipement indisponible

Contrôler et rattacher le relevé.

(HACCP)

---

**Saisie de stock non synchronisée**

09:42, Conflit de données

Comparer avant régularisation.

(Inventaire)

---

**Vente hors ligne refusée**

12:36, Validation nécessaire

Examiner la transaction conservée.

(Caisse)

Principes fondamentaux : préserver le geste original, son heure, son identité lorsqu'elle est connue, le motif du refus et la décision de régularisation.

Un événement refusé ne doit jamais être transformé automatiquement en heure travaillée, mouvement de stock ou vente validée.

Chaque responsable ne voit que les opérations de son périmètre.

**Décision : spécification au backlog uniquement.** Aucun développement du Recovery Center pendant P0-B-24.

---

#### 4. Contract RH : précision de la stratégie

La section 13 confirme le résultat suivant :

#### Impact du Contract sur le calcul de l'ancien client

Scénario synthétique : contrat de 42 h par semaine, deux jours de vacances acceptés.

Heures dues correctes

**168 h**

Heures dues affichées par l'ancien calcul

**180 h**

---

Écart démontré

**+12 heures dues à tort**

Je précise la nature de la preuve : le test utilise le véritable code de calcul de l'ancien client, extrait de son commit, avec les données correspondant aux différents états de la base. Ce n'est pas un parcours complet de cet ancien écran RH dans un navigateur.

Cela suffit néanmoins à démontrer l'incompatibilité du calcul.

##### Arbitrage des solutions proposées

| Solution                                           | Décision                                          |
| -------------------------------------------------- | ------------------------------------------------- |
| Observer les anciens clients via les journaux API  | Utile, mais insuffisant seul                      |
| Attendre qu'aucun ancien client ne semble connecté | Insuffisant : un appareil hors ligne peut revenir |
| Registre au niveau critique                        | Complément, pas une protection autonome           |
| Rendre l'ancienne colonne illisible                | À réétudier dans un ticket dédié                  |
| Calcul officiel côté serveur                       | Architecture cible recommandée                    |
| Accepter temporairement des soldes inexacts        | Refusé                                            |

Je souhaite comparer sérieusement l'option de rendre l'ancienne colonne illisible avec une migration vers des points d'entrée RH versionnés.

Un ancien client qui affiche une indisponibilité explicite est préférable à un ancien client qui affiche un résultat salarial faux comme s'il était exact.

Il faut toutefois mesurer la régression sur la saisie et la consultation des absences avant de choisir.

Le ticket `P0-B-03-LEGACY` devra donc étudier à la fois la confidentialité, la continuité des opérations légitimes et l'exactitude des soldes officiels.

---

#### 5. Complément sur les tests et l'infrastructure

La transparence de la section 14.1 est satisfaisante. Les batteries incomplètes ou défaillantes ne sont pas intégrées artificiellement aux résultats finaux.

Je retiens trois enseignements pour le reste du projet.

| Constat                                                     | Règle à conserver                                                   |
| ----------------------------------------------------------- | ------------------------------------------------------------------- |
| Test de la garde absent de la phase schéma                  | Vérifier que chaque test attendu est réellement exécuté             |
| Crochets de tests modifiant la base pendant une autre phase | Isoler les opérations destructrices et le DDL                       |
| Abonnement Realtime annoncé avant réception effective       | Utiliser un événement témoin pour confirmer que le canal fonctionne |

Je recommande également de versionner progressivement le lanceur de batterie utilisé pour E3, actuellement hors dépôt, afin que la future validation de release puisse être reproduite par une autre personne.

Pas de refonte du banc dans P0-B-24, sauf nécessité démontrée.

---

#### 6. Décisions 9 à 13

Leur texte exact reste malheureusement absent de ce deuxième envoi.

Je ne vais pas attribuer arbitrairement des décisions à ces numéros. Les arbitrages techniques ci-dessus peuvent être enregistrés immédiatement, mais les décisions numérotées 9 à 13 restent en attente de leur formulation originale.

Il suffit de transmettre directement la section 20 lors du prochain message. Il n'est pas nécessaire de renvoyer une troisième fois l'intégralité du rapport.

---

### 7. Addendum officiel au prompt P0-B-24

Le prompt précédent reste valable. Ajouter uniquement ce complément à la fin.

```text
# ADDENDUM : REVUE COMPLÉMENTAIRE P0-B-E3

Date : 04.12.2026
Product Architect : Samper Human Intelligence

Le prompt P0-B-24-AUDIT précédemment transmis reste applicable. Le présent addendum précise les arbitrages issus des sections complémentaires de la livraison E3.

## A. Validation du compromis de concurrence

La garde de chevauchement par instruction reste acceptée localement.

Le risque résiduel 40P01 entre une modification directe et une opération du moteur est accepté temporairement comme conflit transactionnel récupérable.

Conditions :
- Aucune perte de données.
- Aucune compensation destructive.
- Aucune relance automatique sur une proposition devenue obsolète.
- Message utilisateur explicite.
- Actualisation du planning après refus.
- Comportement correct quelle que soit la transaction annulée par PostgreSQL.

L'ordre commun des verrous pour les futures écritures structurantes est à inscrire dans les exigences d'AutoPilot et de RH Core.

Ne pas refondre le moteur dans P0-B-24.

## B. Isolation transactionnelle

Ajouter READ COMMITTED aux prérequis techniques de validation de la garde de chevauchement.

Préparer :
- Contrôle des paramètres effectifs de PostgreSQL et PostgREST.
- Inventaire des services et fonctions susceptibles d'utiliser une isolation différente.
- Essai local ciblé sous un autre niveau d'isolation.
- Qualification du comportement obtenu.

Ne pas modifier les paramètres globaux de la base.

Si un chemin incompatible est démontré, soumettre un correctif ciblé avant son implémentation.

## C. P0-B-E3-A : Privilèges TRUNCATE

Inscrire un audit de sécurité B2 relatif aux privilèges TRUNCATE accordés à authenticated.

Référence locale rapportée : 105 tables sur 206.

Gravité provisoire : P1 préventif.

Requalifier en P0 si un chemin effectivement accessible permet une opération destructive non autorisée.

L'audit devra distinguer :
- Privilège SQL.
- Accessibilité depuis PostgREST.
- Fonctions RPC indirectes.
- Héritages de rôles.
- Privilèges par défaut.
- Usages légitimes.
- Droits du rôle de service.

Aucune révocation massive dans P0-B-24.

## D. P0-B-E3-B : Autorisations des établissements

Classer prioritairement l'analyse de etabs_read et etabs_write avant B1-QA.

Préparer un test local avec deux établissements synthétiques et un consultant rattaché à un seul établissement.

Vérifier séparément :
- Lecture de l'autre établissement.
- Modification.
- Suppression.
- Effets des cascades.
- Accès effectif via REST et fonctions privilégiées.
- Écart entre les droits visibles à l'écran et les droits en base.

Ne réaliser aucun essai en production.

Si une suppression interétablissements non autorisée est démontrée, classer P0 et soumettre un correctif ciblé indépendant de la refonte B3.

Ne pas modifier les policies dans le présent audit.

## E. Samper Recovery Center

Créer une fiche produit au backlog Zero Admin.

Objectif futur : centraliser les opérations hors ligne refusées qui nécessitent une intervention humaine.

Périmètre envisagé :
- Pointages.
- Bornes.
- Caisse.
- HACCP.
- Inventaire.
- Étages.

Conserver :
- Identifiant de l'événement.
- Identité réelle lorsqu'elle est connue.
- Établissement.
- Heure du geste.
- Heure de réception.
- Motif du refus.
- État de régularisation.
- Acteur de la régularisation.
- Trace de la décision.

Aucune régularisation automatique des données financières, du temps de travail ou du stock.

Aucune identité inventée.

Aucune purge de file.

Les droits du futur centre devront être segmentés par module et établissement.

Fiche produit uniquement. Aucun développement.

## F. P0-B-03-LEGACY

Le Contract reste NO-GO production.

Précision documentaire : le résultat erroné de 12 heures provient de l'exécution du véritable ancien code de calcul avec les données que l'ancien client recevrait, et non d'un parcours navigateur RH complet.

Ajouter à l'étude architecturale future :
- Ancienne colonne inaccessible.
- Points d'entrée RH versionnés.
- Calcul serveur officiel des soldes.
- Exports officiels sécurisés.
- Continuité des demandes et corrections d'absence.
- Compatibilité des anciens clients.
- Appareils durablement hors ligne.

Un journal API ne prouve pas l'absence définitive d'anciens clients.

Aucun calcul salarial erroné ne doit être accepté comme compromis.

Aucun développement de cette solution dans P0-B-24.

## G. Banc de validation

Inscrire au backlog outillage :
- Versionnement du lanceur de batterie E3.
- Vérification que les phases exécutent effectivement tous les tests attendus.
- Conservation des événements témoins Realtime.
- Isolation stricte des crochets DDL.
- Arrêt des batteries uniquement entre deux commandes.

Aucune relance automatique destinée à masquer un défaut intermittent.

## H. Décisions restantes

Le deuxième message reçu par le Product Architect s'arrête dans la section 14.1.

Transmettre uniquement le texte exact des décisions 9 à 13 de la section 20, ainsi que les éventuelles informations déterminantes des sections 15 à 21 non encore reçues.

Ne pas considérer ces décisions comme validées par défaut.

## I. Périmètre immédiat

GO maintenu pour :
- P0-B-24-PRE selon le prompt initial.
- P0-B-24-AUDIT en local.
- Compléments documentaires du présent addendum.

Les investigations supplémentaires relatives à READ COMMITTED, TRUNCATE et aux permissions des établissements sont inscrites dans les lots indiqués. Elles ne doivent pas transformer P0-B-24 en audit général supplémentaire.

NO-GO pour :
- Correctifs métier des achats avant revue.
- Contract P0-B-03 en production.
- Action distante non autorisée.
- Push, fusion ou déploiement.
- Développement anticipé du Recovery Center.

Fin de l'addendum.
```

---

#### 8. Conclusion opérationnelle

Je ne souhaite pas retarder P0-B-24 pour traiter immédiatement toutes les nouvelles observations.

Les fondations doivent désormais avancer vers leur clôture avec des tickets précisément délimités, en distinguant les véritables blocages des améliorations futures.

**Prochaine action :** transmettre cet addendum au Lead, poursuivre P0-B-24-PRE et l'audit des achats, puis me transmettre uniquement les décisions 9 à 13 manquantes.

Cette revue complémentaire repose sur le rapport et les résultats communiqués. Je n'ai pas inspecté directement le SQL ni exécuté les tests. Le Recovery Center, la qualification provisoire des nouveaux risques et l'étude des points d'entrée RH versionnés sont des orientations architecturales que j'ajoute, et non des fonctionnalités déjà livrées.

---

## Partie 3 : décisions 9 à 13, addendum définitif et décision finale

**Date : 04.12.2026**

Les dernières sections permettent de clôturer ma revue de P0-B-E3. Je confirme son acceptation locale sous réserves, ainsi que l'ordre de déploiement proposé, avec les prérequis déjà définis.

Le GO pour P0-B-24-AUDIT reste inchangé. Je ne souhaite pas rouvrir E3 dans son intégralité.

#### 1. Synthèse des arbitrages

| Décision                               | Arbitrage                                                     | Destination                        |
| -------------------------------------- | ------------------------------------------------------------- | ---------------------------------- |
| D9 : Registre de compatibilité         | Activation progressive par module                             | Client Lifecycle                   |
| D10 : Contract des absences            | Privilégier la voie 2, après étude et validation              | P0-B-03-LEGACY                     |
| D11 : Pointages non appliqués et borne | Information utilisateur et régularisation obligatoires        | Time Control / Recovery Center     |
| D12 : sc_utilisateurs                  | Supprimer la persistance inutile et nettoyer à la déconnexion | B2-AUTH prioritaire                |
| D13 : Rejeu après annulation           | Refus explicite côté serveur                                  | Prochain correctif ciblé du moteur |

---

### 2. D9 : Registre de compatibilité

**Décision : préparer les capacités et leurs règles d'utilisation, mais ne pas activer immédiatement de suspension générale.**

Le registre doit rester un outil de pilotage des évolutions de Samper, et non devenir une source permanente d'interruptions.

Je recommande les premières entrées suivantes :

| Capacité                        | Niveau cible si incompatibilité | Opérations concernées                         |
| ------------------------------- | ------------------------------- | --------------------------------------------- |
| `compatibilite.registre`        | 1                               | Information uniquement                        |
| `planning.operations.atomiques` | 3                               | Duplication, remplacement, saisie groupée     |
| `planning.suppression.serveur`  | 3                               | Suppression d'horaires                        |
| `absences.motifs.confidentiels` | 3                               | Lecture confidentielle, calculs et exports RH |

Ces niveaux ne doivent être activés qu'au moment où les protections serveur correspondantes sont effectivement installées et les conséquences opérationnelles validées.

##### Fonctionnement attendu dans Samper

Maquette fonctionnelle : exemple de mise à jour critique du Planning

**Planning**

Semaine du 7 au 13 décembre

**Mise à jour nécessaire**

Une nouvelle version du planning est disponible. Actualisez l'application pour modifier ou dupliquer vos horaires en toute sécurité.

Mettre à jour

Consulter le planning

Lun. 7

08:00 à 14:00

18:00 à 22:00

Mar. 8

08:00 à 14:00

18:00 à 22:00

Mer. 9

08:00 à 14:00

18:00 à 22:00

Le planning reste consultable. Les autres modules ne sont pas interrompus.

Le branchement de `operationSuspendue()` doit être réalisé progressivement, lors des prochaines évolutions des modules concernés.

Règles impératives :

- Suspendre une opération précise plutôt qu'un module entier.
- Ne jamais considérer le registre comme une autorisation de sécurité.
- Ne pas bloquer la Caisse, le KDS ou le PAD sans nécessité démontrée.
- Préserver les files hors ligne.
- Ne pas activer une capacité critique sans tests associés.

**Destination :** backlog Client Lifecycle. Aucun développement supplémentaire dans P0-B-24-AUDIT.

---

### 3. D10 : Contract des absences

**Décision : retenir la voie 2 comme orientation architecturale prioritaire, sans autoriser son implémentation immédiate.**

Je ne retiens pas la voie 1 comme protection principale.

Même si les journaux de production indiquent qu'aucun ancien client ne consulte les absences depuis plusieurs jours, cela ne prouve pas qu'une ancienne tablette ne se reconnectera pas ultérieurement.

| Critère                                      | Voie 1 : contrôle opérationnel | Voie 2 : ancienne colonne inaccessible      |
| -------------------------------------------- | ------------------------------ | ------------------------------------------- |
| Protection d'un ancien client reconnecté     | Incertaine                     | Meilleure pour les nouvelles lectures       |
| Dépendance à l'utilisateur                   | Forte                          | Faible                                      |
| Confidentialité des nouvelles lectures       | Dépend du Contract             | Contrôlée côté serveur                      |
| Risque d'affichage d'un nouveau solde erroné | Subsiste                       | Réduit si l'erreur est correctement traitée |
| Compatibilité des anciennes versions         | Meilleure                      | Dégradée                                    |
| Données déjà téléchargées                    | Non protégées rétroactivement  | Non protégées rétroactivement               |

Je préfère un ancien client qui ne peut plus obtenir un résultat à un ancien client qui affiche un résultat erroné susceptible d'être utilisé pour la paie.

Toutefois, il faudra vérifier que l'erreur de lecture n'est pas silencieusement transformée en une liste vide par l'ancien frontend, ce qui pourrait également produire un solde faux.

#### Architecture cible à étudier

#### Samper Authoritative Time Balance

**Horaires et pointages**

**Absences confidentielles**

**Moteur de calcul serveur**

Contrats, périodes, règles versionnées, droits

Mon planning

Statistiques

Prépaie

Une source officielle de calcul, indépendante des versions installées sur les appareils.

Le futur ticket P0-B-03-LEGACY devra comparer les différentes possibilités de fermeture de l'ancien accès, tester les véritables anciens clients et préserver les parcours légitimes du nouveau frontend.

**Contract reste NO-GO en production.** Cette réserve doit être levée avant la mise en exploitation commerciale des fonctionnalités RH confidentielles et de prépaie.

---

### 4. D11 : Pointages non appliqués et borne

**Décision : oui à l'information du collaborateur, à la liste de régularisation pour la direction et à la conservation des gestes de borne refusés.**

Pour un logiciel RH professionnel, un pointage représente potentiellement une preuve de travail. Sa non-application technique ne doit pas entraîner sa disparition silencieuse.

##### Interface collaborateur envisagée

Maquette fonctionnelle : données fictives

#### Mes pointages

**Arrivée**

4 décembre, 07:58

Enregistrée

---

**Départ**

4 décembre, 14:32

Enregistré

---

**Arrivée**

4 décembre, 17:55

Votre pointage a été conservé, mais n'a pas pu être appliqué à votre horaire.

(À vérifier)

##### Interface direction envisagée

#### Pointages à régulariser

Samper Recovery Center, concept

**3**

---

**Collaborateur A**

07:58, Arrivée

Horaire supprimé

Examiner

---

**Collaborateur B**

14:32, Départ

Rattachement modifié

Examiner

---

**Borne cuisine**

18:04, Geste hors ligne

Identité non confirmée

Examiner

---

La régularisation conserve le geste original et ajoute une décision administrative distincte.

##### Règles métier définitives

| Situation                         | Comportement cible                                      |
| --------------------------------- | ------------------------------------------------------- |
| Pointage valide                   | Appliqué normalement                                    |
| Pointage hors ligne en attente    | Conservé jusqu'au traitement                            |
| Horaire disparu                   | Geste conservé, régularisation                          |
| Compte désactivé                  | Geste conservé, aucune application automatique          |
| Collaborateur retiré d'une maison | Régularisation par un responsable habilité              |
| Borne révoquée                    | Ne pas effacer silencieusement les preuves restantes    |
| Geste de plus de 24 h             | Ne pas appliquer automatiquement, conserver pour examen |
| Identité inconnue                 | Ne jamais inventer de collaborateur                     |
| Régularisation administrative     | Acteur, date, justification et trace                    |

Aucun code PIN ne doit être enregistré dans le journal de régularisation.

La conservation du geste ne doit pas être confondue avec la validation d'heures travaillées.

**Destination : Time Control et Recovery Center.** Exigence obligatoire avant la validation du futur module de gestion des temps, mais pas de développement dans P0-B-24.

---

### 5. D12 : sc_utilisateurs

**Décision : combiner les deux solutions proposées.**

Ne plus persister les données utilisateurs dans `sc_utilisateurs` lorsque le pont Supabase est actif, et supprimer cette clé résiduelle lors de la déconnexion.

Je ne souhaite pas conserver inutilement les noms, prénoms, adresses électroniques et rôles des collaborateurs sur une tablette commune.

| Situation                        | Comportement recommandé                        |
| -------------------------------- | ---------------------------------------------- |
| Application connectée à Supabase | Ne plus alimenter inutilement sc_utilisateurs  |
| Application en mode Démo         | Données fictives uniquement                    |
| Déconnexion                      | Retrait de la clé résiduelle                   |
| Changement de compte             | Nettoyage et nouvelle lecture autorisée        |
| Changement d'établissement       | Recalcul des données accessibles               |
| Ancienne clé déjà présente       | Nettoyage ciblé lors d'un démarrage compatible |
| Files hors ligne                 | Préservées intégralement                       |

Avant implémentation, identifier tous les lecteurs de cette clé.

Il ne faut pas supprimer une dépendance dont la borne ou un autre module aurait réellement besoin hors ligne. Si un tel usage existe, remplacer la persistance générale par les seules données nécessaires au fonctionnement concerné.

##### Critères d'acceptation

- Aucune donnée de collaborateurs de A accessible à B par cette persistance après changement de compte.
- Aucun impact sur les files IndexedDB.
- Aucune régression sur le PAD, la Caisse, le KDS ou la borne.
- Aucun nettoyage global du stockage navigateur.
- Vérification après déconnexion, rechargement et changement de maison.

**Priorité : B2-AUTH.** À traiter avant les fonctionnalités RH contenant des informations personnelles sensibles.

Si les tests démontrent une exposition interétablissements effective sur un appareil partagé, requalifier le ticket et le traiter avant B1-QA.

---

### 6. D13 : Rejeu après annulation

**Décision : refus explicite côté serveur.**

Ce correctif est suffisamment ciblé pour être traité rapidement.

Une opération annulée doit rester annulée. Le client ne doit pas recevoir une ancienne réponse de réussite susceptible d'être interprétée comme une nouvelle application.

[Schéma : opération demandée, appliquée (rejeu sans effet), puis annulée ; nouvelle application refusée.]

Une nouvelle duplication nécessite un nouvel aperçu et un nouvel identifiant d'opération.

Contrat attendu :

| Appel                                               | Résultat                                          |
| --------------------------------------------------- | ------------------------------------------------- |
| Appliquer une opération nouvelle                    | Application normale                               |
| Rejouer une opération appliquée                     | Résultat enregistré, sans écriture supplémentaire |
| Annuler une opération appliquée                     | Annulation                                        |
| Rejouer une annulation réussie                      | Résultat annulé, sans nouvelle écriture           |
| Appliquer de nouveau une opération annulée          | Refus serveur explicite                           |
| Réutiliser son identifiant avec d'autres paramètres | Refus                                             |
| Consulter une opération étrangère                   | Aucun renseignement sur son existence             |

Je propose un code métier dédié `PLANNING_OPERATION_DEJA_ANNULEE`, avec SQLSTATE `55000`, plutôt que de confondre cette situation avec une simple réutilisation d'identifiant.

Message utilisateur :

> Cette opération a déjà été annulée. Préparez une nouvelle copie du planning pour recommencer.

Le code définitif devra être cohérent avec le traitement des erreurs du frontend existant.

**Destination : premier correctif ciblé du moteur après les travaux PRE déjà autorisés.** Pas de refonte du moteur.

---

### 7. Addendum définitif au prompt P0-B-24

Le prompt initial et le premier addendum restent valables. Ajouter uniquement le texte suivant.

```text
# ADDENDUM FINAL : P0-B-E3, DÉCISIONS 9 À 13

Date : 04.12.2026
Product Architect : Samper Human Intelligence

Les sections 19 à 21 ont été reçues. La revue P0-B-E3 est complète sur les décisions demandées.

Acceptation locale sous réserves confirmée.
GO P0-B-24-PRE et P0-B-24-AUDIT maintenu.
Aucun GO production.

## D9 : Registre de compatibilité

Valider l'activation progressive par capacité et par opération.

Premières capacités proposées :
- compatibilite.registre : niveau 1.
- planning.operations.atomiques : niveau 3 en cas d'incompatibilité.
- planning.suppression.serveur : niveau 3 en cas d'incompatibilité.
- absences.motifs.confidentiels : niveau 3 en cas d'incompatibilité.

Ces niveaux constituent une politique cible, pas des lignes à activer immédiatement.

Leur activation dépend de la disponibilité des protections serveur, des tests et de l'ordre de livraison.

operationSuspendue sera raccordée progressivement aux modules concernés.

Préserver les autres fonctionnalités lorsqu'elles restent compatibles.

Aucun blocage général de la Caisse, du PAD ou du KDS.

Le registre ne constitue jamais une autorisation de sécurité.

Destination : backlog Client Lifecycle.
Aucun développement supplémentaire dans P0-B-24-AUDIT.

## D10 : Contract P0-B-03

Retenir la voie 2 comme orientation architecturale prioritaire.

Étudier la fermeture effective des anciens accès à absences.motif, avec des points d'entrée RH compatibles et un calcul officiel serveur.

La voie 1 reste un complément opérationnel mais ne constitue pas une preuve suffisante de disparition des anciens clients.

Un appareil hors ligne peut se reconnecter après une longue période.

Vérifier impérativement qu'un ancien client recevant une erreur ne transforme pas silencieusement cette erreur en données vides ou en solde faux.

Comparer les conséquences sur :
- Lecture des absences.
- Demandes d'absence.
- Corrections.
- Soldes.
- Exports.
- Realtime.
- Données déjà téléchargées.
- Anciens bundles installés.

Créer la spécification Samper Authoritative Time Balance dans P0-B-03-LEGACY.

Aucune implémentation dans P0-B-24.

Contract : NO-GO production maintenu.

## D11 : Pointages et borne

Valider les principes suivants :
- Information de la personne lorsqu'un geste n'est pas appliqué.
- Liste de régularisation accessible à la direction habilitée.
- Conservation des gestes originaux.
- Conservation de la date du geste.
- Conservation du motif de refus.
- Aucune application automatique d'un geste refusé.
- Aucune identité inventée.
- Aucun code PIN conservé dans les journaux.
- Traçabilité de la régularisation.

Les gestes de borne refusés, anciens ou présents lors d'une révocation doivent faire l'objet d'une stratégie de conservation et de récupération.

Distinguer conservation de la preuve et validation des heures.

Rattacher ces travaux à Time Control, Secure Time Control et Samper Recovery Center.

Obligatoire avant validation finale de la gestion des temps.

Spécification au backlog uniquement.

## D12 : sc_utilisateurs

Retenir une combinaison des deux solutions :
1. Arrêter la persistance inutile de sc_utilisateurs lorsque le pont Supabase est actif.
2. Nettoyer cette clé résiduelle à la déconnexion et lors des transitions de compte appropriées.

Prévoir la prise en charge des anciennes clés existantes.

Avant toute modification, inventorier tous les consommateurs, notamment les usages hors ligne.

Ne jamais supprimer une dépendance opérationnelle sans solution de remplacement.

Aucune purge générale du stockage navigateur.

Aucune suppression des files IndexedDB.

Destination : B2-AUTH prioritaire.

Requalifier en P0 si une exposition interétablissements critique est effectivement démontrée.

## D13 : Rejeu après annulation

Valider le refus explicite côté serveur dans planning_appliquer lorsqu'une opération a déjà été annulée.

Code métier proposé :
PLANNING_OPERATION_DEJA_ANNULEE.

SQLSTATE proposé : 55000.

Conserver :
- Idempotence des opérations appliquées.
- Idempotence des annulations.
- Protection de l'identité de l'acteur.
- Isolation interétablissements.
- Refus des identifiants réutilisés avec d'autres paramètres.
- Journal et historiques intacts.

Le refus ne doit produire aucune nouvelle écriture.

Ajouter des tests de non-régression côté serveur et de traitement du message côté frontend.

Prévoir ce correctif au prochain lot ciblé du moteur, après les correctifs PRE déjà définis.

Ne pas étendre P0-B-24-AUDIT à une refonte du Planning.

## Complément obligatoire à P0-B-24-AUDIT

Le futur resserrement des droits de l'Inventaire doit intégrer les enseignements d'E3.

Inventorier :
- Toutes les écritures directes sur les tables d'achats et d'inventaire.
- Leurs consommateurs.
- Les anciens bundles.
- Les files hors ligne.
- Les écritures composées de plusieurs requêtes.
- Les compensations.
- Les effets des refus de permission.

Pour chaque fermeture de droit envisagée, déterminer :
- Le chemin de remplacement.
- Le frontend compatible.
- L'ordre de livraison.
- La protection serveur des anciens clients.
- Le comportement des gestes en attente.
- Les risques de pertes silencieuses.
- Les tests sur de véritables anciens clients.

Ne pas considérer le registre comme une protection suffisante.

Aucun correctif métier dans ce lot d'audit.

## Ordre de production E3 confirmé

Sous réserve de validation finale et d'autorisation écrite de Jérémy :

0. Intégration de la chaîne HI sur la référence main actualisée, protections Vercel, parité, sauvegarde et batterie complète.
1. Moteur atomique.
2. planning_supprimer et registre compatibilite_clients.
3. Frontend V2.
4. Fermeture a2.
5. B-02A, avec garde d'ordre.
6. Garde de chevauchement.
7. Contrôles après activation.

Vérifier les privilèges effectifs et l'isolation transactionnelle.

Le retour arrière ne doit pas réintroduire silencieusement le chemin destructeur.

Respecter la décision de Jérémy concernant main.

Toute action distante reste soumise à son accord écrit.

Fin de la revue P0-B-E3.
```

---

### 8. Décision finale et suite du projet

Les décisions 9 à 13 sont désormais arbitrées architecturalement.

Je souhaite conserver une séparation claire entre les blocages de production et les améliorations futures pour éviter de prolonger indéfiniment B1.

| Prochain chantier | Action                                         |
| ----------------- | ---------------------------------------------- |
| P0-B-24-PRE       | Exécuter les correctifs de clôture autorisés   |
| P0-B-24-AUDIT     | Lancer l'audit des achats                      |
| P0-B-24-CORRECTIF | Attendre la revue de l'audit                   |
| P0-B-13           | Traiter les protections réseau restantes       |
| P0-B-E3-B         | Vérifier les autorisations interétablissements |
| B1-QA             | Validation finale des fondations critiques     |
| B2                | Permissions, sessions et confidentialité       |
| B3                | Architecture organisationnelle RH              |
| P1                | Développement de Samper RH Core                |

**La revue P0-B-E3 est clôturée sur le plan architectural, sous les réserves enregistrées.**

Les choix relatifs aux capacités du registre, à la voie 2 du Contract, au Recovery Center et au code métier de rejeu sont mes recommandations architecturales. Ils ne constituent ni une validation métier définitive de Jérémy ni une autorisation de déploiement. Je n'ai pas personnellement inspecté le dépôt ou exécuté les tests.

**Prochaine action : transmettre cet addendum au Lead et poursuivre P0-B-24-AUDIT sans ouvrir de nouveau chantier de développement en parallèle.**
