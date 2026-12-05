# P0-B-03 : revue du Product Architect, P0-B-04-PRE (isolation du banc), GO conditionnel pour P0-B-04 (03.12.2026)

Réponse de ChatGPT (Product Architect) au rapport de livraison de P0-B-03, relevée le 03.12.2026 dans la conversation « Concevoir un module RH ». Texte reporté fidèlement et condensé ; les tableaux, aplatis à la lecture, sont remis en forme ; les tirets longs et points médians sont remplacés par « : » ou une virgule. Les maquettes et graphiques de la réponse sont résumés en une phrase.

Contrôles du Lead Software Engineer joints au rapport : `lint` code 0 ; `test:unit` 1545 sur 1545 ; `build` code 0 ; `db:synchroniser:plan` 17 fichiers, parité non vérifiée ; `synchroniser verifier` OK ; `test:e2e` 11 sur 11 ; `db:comparer-schema` code 0 (Expand 137, Contract 10, 0 non attribué, 0 effet sans trace) ; `test:rls` cinq passages : quatre verts (160 réussis, 5 todo), un rouge sur un verrou mortel (40P01) dans « absences : ancien bundle qui modifie dates ou statut et renvoie la valeur neutre : le motif réel ne bouge pas » (`absences.test.mjs:251`), causé par le rejeu de migrations d'un autre fichier de test lancé en parallèle ; défaut d'isolation du banc, signalé et non masqué. Commit des tests : `e9000f1e`.

Décision : architecture de P0-B-03 validée, livraison acceptée en local sous réserves. GO conditionnel pour P0-B-04 après correction de l'isolation du banc (P0-B-04-PRE).

---

## Partie 1 : revue

La séparation physique des motifs confidentiels dans une table distincte est validée comme meilleure fondation que la restriction des privilèges de colonnes ; la permission spécifique, la neutralisation des motifs dans les vues opérationnelles et le refus d'afficher des soldes potentiellement faux le sont aussi.

Quatre points à traiter :
1. le verrou mortel intermittent du banc, à corriger avant de poursuivre ;
2. la permission de consulter un motif ne doit pas nécessairement donner le droit de le modifier, de réattribuer l'absence ou de la supprimer ;
3. les anciens bundles restent un risque important pour le calcul des heures et la préparation des salaires ;
4. l'inventaire des fonctions anonymes est incohérent : B1-E2 l'avait déjà porté à 12 en local ; à résoudre avant d'envisager un relevé distant.

Aucune intervention en production n'est nécessaire pour avancer.

### 1. Validation de la livraison

Chiffres : unitaires 1545 sur 1545 ; sécurité et infrastructure 160 sur 165 (5 todo maintenus) lors des passages verts ; e2e 11 sur 11 ; stabilité RLS 4 passages sur 5 ; 32 fichiers front ; 0 opération en production.

| Élément | Arbitrage |
| --- | --- |
| Architecture B, table confidentielle séparée | Validée |
| Permission `absences_motifs` | Validée avec réserve sur les droits d'écriture |
| Séparation Expand et Contract | Validée |
| Valeur neutre `absence` | Validée |
| Soldes réservés plutôt que chiffres faux | Validés |
| Protection Realtime des motifs | Validée dans le périmètre testé |
| Adaptation du front et de la démo | Acceptée |
| Traductions dans les cinq langues | Validées |
| Conservation des motifs historiques | Acceptée |
| Retour arrière SQL | Validé avec réserve de confidentialité |
| Stabilité du banc | À corriger |
| Mise en production | NO-GO |
| Lancement P0-B-04 | GO conditionnel |

Le todo initial (lecture du motif d'un collègue) peut rester un test réussi. Le verrou mortel ne remet pas en cause la confidentialité démontrée lors des autres passages, mais empêche de déclarer la batterie parfaitement stable.

### 2. Architecture Samper Absence Privacy

**2.1 Séparation physique : validée.** `public.absences` porte les données opérationnelles (collaborateur, maison, période, statut, motif neutre) et reste publiée ; `public.absences_motifs` porte le motif réel, sous sa propre RLS, sans publication. Les futurs moteurs n'ont besoin que de la disponibilité et de la période :

| Futur module | Informations nécessaires |
| --- | --- |
| AutoPilot | Disponibilité et période |
| Rescue | Services et postes à couvrir |
| Zero Admin | Demandes en attente et conséquences opérationnelles |
| Kitchen DNA | Capacité disponible de la brigade |
| Companion | Informations autorisées selon la mission |
| Time Control | Données administratives nécessaires au calcul des heures |

Le motif réel ne doit pas être envoyé systématiquement aux moteurs de recommandation. `absence` regroupe aujourd'hui maladie, accident et raison personnelle : pas de dossier médical ni de typologie RH détaillée ; ne pas introduire de catégories sensibles sans besoin métier identifié.

**2.2 Lecture et modification : principale réserve fonctionnelle.** La permission « Voir les motifs des absences » intervient aussi dans l'autorisation de modifier le motif, la personne et la maison. Ce sont des opérations différentes : un responsable administratif peut devoir lire les motifs pour un relevé d'heures sans être autorisé à modifier les absences.

Politique cible (pas de création immédiate de cinq permissions) :

| Permission | Finalité |
| --- | --- |
| Voir les absences | Organiser le travail |
| Gérer les absences | Traiter les dates, demandes et validations |
| Voir les motifs | Consulter les informations confidentielles |
| Corriger les motifs | Rectification administrative |
| Supprimer une absence | Retirer un enregistrement selon les règles prévues |

Demande : vérifier si la permission de lecture élargit les droits d'écriture d'une personne qui n'a pas le droit de gérer les absences. `absence_motif_corriger` étant SECURITY DEFINER, démontrer qu'un compte qui n'a que le droit de lecture confidentielle ne peut pas modifier les motifs d'autres salariés.

Matrice complémentaire obligatoire :

| Droit planning | Droit motifs | Lecture confidentielle | Correction du motif d'un collègue |
| --- | --- | --- | --- |
| Non | Non | Non | Non |
| Oui | Non | Non | Non |
| Non | Oui | Oui | Non par défaut |
| Oui | Oui | Oui | Selon habilitation administrative |

L'accès à ses propres informations reste régi par les règles du salarié. Décision : garder `absences_motifs`, ajouter cette vérification à la validation finale de P0-B-03 ; si la RPC confond lecture et modification, préparer un correctif ciblé.

**2.3 Suppression des absences.** Un gestionnaire du planning sans le droit peut supprimer une absence (existant, pas retiré dans P0-B-03) ; la suppression emporte maintenant la ligne confidentielle par cascade. À formaliser plus tard, dans le futur journal des corrections RH, sans chantier séparé :

| Situation | Politique future |
| --- | --- |
| Demande non validée créée par erreur | Annulation ou suppression selon permissions |
| Absence validée | Rectification documentée |
| Absence historique intégrée aux soldes | Conservation et correction contrôlée |
| Justificatif confidentiel | Politique de conservation indépendante |

**2.4 Cohérence des identités.** Tests à garder au backlog de validation : modification de l'identifiant d'une absence, de la personne, de la maison ; association à une personne extérieure ; création et suppression concurrentes ; rejeu de l'Expand après de nouvelles écritures ; correspondance permanente entre les deux tables. Une ligne confidentielle ne doit jamais garder une maison ou une personne différente de son absence. La protection repose sur la cohérence des données, pas sur le front.

### 3. Verrou mortel intermittent

Diagnostic du Lead validé ; correction exigée avant l'ouverture effective de P0-B-04. Ce n'est pas une erreur de confidentialité : le banc laisse interférer du DDL et des écritures métier concurrentes, alors que les batteries locales sont la condition de validation de chaque lot.

**3.1 Solution retenue : séparation explicite des phases**, plutôt qu'un verrou consultatif posé seulement dans les fichiers qui rejouent des migrations (inutile si les autres tests n'y participent pas). Pipeline en cinq phases : initialisation (base synthétique, manifeste vérifié), tests comportementaux (REST, RPC, Storage, Realtime, permissions, sans DDL concurrent), tests de migrations (application, idempotence, retour arrière, en séquence), contrôle d'intégrité (schéma, fixtures, protections), parcours navigateur sur une base d'état connu. Les tests de concurrence métier volontaire restent concurrents.

**3.2 Critères d'acceptation :**

| Contrôle | Exigence |
| --- | --- |
| Inventaire des tests qui exécutent du DDL | Obligatoire |
| Aucun rejeu DDL pendant les tests comportementaux | Obligatoire |
| Tests de migrations | Séquentiels |
| Relance automatique après 40P01 | Interdite |
| Suppression ou affaiblissement de tests | Interdits |
| Passages complets consécutifs | 5 minimum |
| Verrous morts observés | 0 sur ces passages |
| Tests ignorés | 0 |
| Todo existants | 5 maintenus |
| État final de la base | Conforme au manifeste |

Cinq passages sont un seuil pratique, pas une preuve. Nom : **P0-B-04-PRE, Test Isolation**, sans lot d'infrastructure séparé.

**3.3 Production.** Application hors service et `lock_timeout` restent nécessaires, mais `lock_timeout` ne garantit pas l'absence de verrou mortel. Avant l'Expand et le Contract : examiner les transactions actives, les dépendances entre tables, la volumétrie et la durée estimée. Aucun essai en production.

### 4. Décisions D1 à D5

| Décision | Arbitrage architectural | Jérémy |
| --- | --- | --- |
| D1, permissions et pertes | Validé avec distinction lecture et écriture | Confirmer les habilitations RH |
| D2, E3 avant le Contract | Obligatoire | Autoriser le futur déploiement |
| D3, vues opérationnelles neutres | Validé | Aucune décision technique immédiate |
| D4, relevé distant | Recommandé, non autorisé | Accord écrit obligatoire |
| D5, identifiants Realtime | Rattaché à P0-B-20 et B2 | Arbitrer les risques résiduels avant déploiement |

**D1.** Correction sur les soldes validée. Les responsables gardent planification, décisions et remplacements ; ils perdent surtout l'accès automatique aux raisons des absences des collègues. Recommandation : garder les valeurs par défaut (consultant et patron, sous réserve du rattachement à la maison ; le cas du consultant sera revu dans P0-B-17 et B3), puis déléguer le droit individuellement aux responsables qui ont une mission administrative RH. Une maquette de la réponse simule onze rôles, dont deux cochés. Soldes : réservés plutôt que faux, validé ; un solde administratif calculé côté serveur sans révéler le motif relèvera de Time Control, après examen des déductions indirectes.

**D2.** Validé sans réserve : un ancien bundle peut lire `absence` comme une catégorie réelle et produire un solde faux, avec un effet sur les salaires. Les anciens chemins de calcul ne doivent pas rester utilisables en silence. Ordre : Expand, nouveau front, E3 (clients et caches vérifiés), contrôle des anciens clients (calculs obsolètes neutralisés), Contract, vérification. Une notification « nouvelle version disponible » ne suffit pas ; E3 devra tester un ancien bundle réellement construit.

**D3.** Validé : même un patron habilité n'a pas besoin des motifs dans toutes les vues (tablettes partagées, écrans de cuisine, briefings, exports affichés). Une maquette montre un planning en « Absent » et la vue RH qui seule montre le motif. Demande : que `lirePeriode`, utilisé par la Comptabilité et les rapports de caisse, ne lise pas les motifs s'il ne s'en sert pas (minimisation et performance).

**D4.** Relevé recommandé avant l'Expand : policies, privilèges de table et de colonne, publication, fonctions dépendantes, contraintes, volumes agrégés, motifs hors liste, et absence de migration plus récente sur `absences` depuis le snapshot. Aucun relevé autorisé : décision exclusive de Jérémy.

**D5.** Rattaché à P0-B-20, avec extension aux autres tables publiées dans B2. Exposé : l'identifiant de la ligne supprimée ; non exposés : motif, personne, dates. Vérifier les corrélations possibles avec des données déjà reçues. Pas de suppression générale de Realtime dans ce lot.

### 5. Réserve supplémentaire : retour arrière de confidentialité

Le retour arrière du Contract remet les motifs réels dans `absences.motif` et rouvre le défaut corrigé. Deux types : retour arrière technique (ancien comportement exact, testé et documenté) et retour arrière sécurisé (fonctionnement rétabli sans réexposer les motifs, non démontré). Avant la production : une stratégie de réparation qui garde la table confidentielle et les accès restreints. Une panne de l'écran Absences ne doit pas rendre tous les motifs visibles à toute l'équipe ; le retour arrière complet reste une procédure exceptionnelle à autoriser explicitement.

### 6. GO conditionnel pour P0-B-04, Public API Security

Audit des fonctions SECURITY DEFINER accessibles à `anon` : carte QR, commandes clients, réservations, demandes en chambre, bornes de pointage.

**6.1 Incohérence du nombre de fonctions.**

| Inventaire | Fonctions anonymes |
| --- | --- |
| Snapshot initial local | 10 |
| Sandbox après synchronisation B1-E2 | 12 |
| Relevé de production du 03.12.2026 | 12 |
| Inventaire après P0-B-01 | 12 |

P0-B-02, P0-B-11 et P0-B-03 n'en ont ajouté aucune ; les 10 de la proposition de lancement semblent venir de l'ancien snapshot. Recalculer l'inventaire local avant toute demande de relevé distant ; s'il affiche vraiment 10, expliquer l'écart avant les correctifs.

**6.2 Périmètre attendu** (12 fonctions, 5 domaines, sous réserve du catalogue local) : borne (`borne_etat`, `pointer_borne`) ; carte QR (`carte_publique`, `carte_appeler`, `carte_compter`) ; commande client (`commande_qr_carte`, `commande_qr_envoyer`) ; hôtel (`demande_chambre_ouvrir`, `demande_chambre_envoyer`, `demande_chambre_suivi`) ; réservation de table (`table_en_ligne_plan`, `table_en_ligne_questions`). Ces fonctions sont publiques à dessein : il s'agit de garantir qu'elles ne permettent que les opérations prévues, pas de les fermer.

### 7. Méthode d'audit

Une fiche par fonction, qui répond à : finalité, authentification (jeton ou identifiant), isolation (détermination de la maison), paramètres contrôlés, données retournées strictement nécessaires, écritures, répétition, limites de volume et de taille, concurrence, nécessité du SECURITY DEFINER, dépendances, effets externes (notifications, impressions, commandes), traçabilité sans exposer les jetons. Distinguer fonctions publiques légitimes, permissions excessives, vulnérabilités reproduites et améliorations de défense en profondeur.

**7.1 Priorités provisoires (conséquences possibles, pas vulnérabilités confirmées) :**

| Domaine | Risque principal | Priorité |
| --- | --- | --- |
| Commande QR | Création non autorisée ou incohérente de commandes | P0 |
| Borne de pointage | Modification indue des historiques de travail | P0 |
| Appels de table | Abus des appels et surcharge opérationnelle | P0 ou P1 |
| Demandes en chambre | Confidentialité et affectation des demandes | P0 |
| Réservations | Exposition de données non publiques | P0 |
| Carte publique | Exposition de contenus internes ou non publiés | P1 |
| Statistiques QR | Pollution des métriques et consommation de ressources | P1 |

**7.2 Tests obligatoires**, données synthétiques et vrais appels à l'API locale : jetons valides et invalides, accès entre maisons, ressources désactivées, paramètres hors limites, appels répétés, concurrence, cohérence des données rendues, absence d'effet de bord non autorisé. Commandes : prix et disponibilité tirés du serveur, jamais acceptés du client. Borne : garder le pointage hors ligne, l'idempotence et la protection contre les tentatives répétées. Pages publiques : garder l'expérience client normale. Aucune révocation massive, aucun test de charge sur la production.

---

## Partie 2 : prompt officiel transmis au Lead Software Engineer

**1. Validation P0-B-03.** Accepter l'architecture et la livraison locale sous réserves. Validés : architecture B (`absences_motifs`), séparation physique, permission ciblée `absences_motifs`, valeur neutre `absence`, Expand et Contract, conservation des motifs existants, soldes réservés, vues opérationnelles neutres, tests Realtime locaux, front, démo et cinq glossaires, manifeste, retour arrière local, 1545 unitaires, 160 sécurité (passages verts), 5 todo, 11 e2e. Ne pas déclarer la batterie parfaitement stable (un passage sur cinq en 40P01). Corriger l'identifiant manquant du commit des tests dans la livraison : `e9000f1e`. Aucune mise en production.

**2. Arbitrages provisoires confirmés.**
- D1 : permission validée, consultant et patron par défaut, délégation personnalisée possible. Une permission de consultation ne doit pas conférer automatiquement la modification des motifs d'autres personnes : vérifier l'interaction entre droit planning, droit motifs et `absence_motif_corriger`, tester un compte qui n'a que le droit motifs sans droit de gérer les absences ; si une modification non autorisée est possible, documenter le défaut et préparer un correctif ciblé. Garder les soldes réservés ; ne jamais calculer un chiffre administratif sur un motif neutre quand le motif réel est nécessaire.
- D2 : E3 obligatoire avant le Contract en production ; tester un ancien bundle réellement construit ; ni attente de quelques jours ni notification facultative ne sont une garantie.
- D3 : vues opérationnelles neutres pour tous, patron compris ; motifs dans les vues RH habilitées. Inscrire au backlog la minimisation de `lirePeriode` pour la Comptabilité et les rapports de caisse.
- D4 : relevé distant recommandé avant l'Expand, soumis à l'accord écrit de Jérémy ; aucun relevé dans ce lot.
- D5 : rattacher les identifiants DELETE Realtime à P0-B-20 et à la revue transversale B2 des tables publiées.

**3. Réserves complémentaires P0-B-03**, à la validation finale : distinction consultation et modification ; cohérence entre absence et ligne confidentielle ; modifications d'identifiant, de personne et de maison ; suppressions historiques ; concurrence et rejeu de l'Expand ; anciens bundles réels ; retour arrière qui ne réexpose pas inutilement les motifs (le retour arrière du Contract reste une procédure exceptionnelle). Pas de refonte RH supplémentaire dans P0-B-04.

**4. P0-B-04-PRE, Test Isolation** (prérequis du démarrage de l'audit) : inventorier tous les fichiers de test qui exécutent du DDL (applications, rejeux, retours arrière de migrations) ; séparer les tests comportementaux REST, RPC, Storage et Realtime des tests qui modifient le schéma ; rejeux DDL dans une phase séquentielle distincte ; pas seulement un verrou consultatif entre fichiers DDL ; garder les tests de concurrence métier volontaire, tous les contrôles et les rapporteurs ; aucune relance automatique qui masquerait un 40P01 ; au moins cinq passages complets consécutifs après correction, avec 0 échec, 0 ignoré, 0 verrou mortel, 5 todo, schéma final conforme au manifeste, données synthétiques et protections intactes ; temps d'exécution avant et après documentés. En cas d'échec, corriger le banc avant P0-B-04.

**5. GO conditionnel P0-B-04, Public API Security.** Partir de `hi-p0b-03`. Ne pas fusionner `hi-p0b-02-planning-front`. Ne pas implémenter P0-B-20, P0-B-22, P0-B-23 ni P0-B-24. Mission : auditer toutes les fonctions SECURITY DEFINER effectivement exécutables par `anon` et accessibles directement ou indirectement aux interfaces publiques.

**6. Incohérence d'inventaire.** Recalculer les droits effectifs depuis le catalogue de la sandbox actuelle : privilèges directs, droits hérités, PUBLIC, signatures et surcharges, schémas exposés, propriétaires, SECURITY DEFINER, fonctions de déclencheurs, appels indirects. Comparer au manifeste et au relevé historique de production déjà disponible. Pas de nouveau relevé distant pour une incohérence vérifiable en local. Si le nombre diffère de 12, expliquer pourquoi.

**7. Périmètre attendu** : les 12 fonctions de la section 6.2 de la revue, à adapter à l'inventaire effectif sans exclure une fonction découverte.

**8. Fiche par fonction** : signature exacte, finalité métier, appelants front, propriétaire, privilèges, `search_path`, tables lues et écrites, fonctions dépendantes, validations, détermination de la maison, jetons et cycle de vie, données rendues, limites de taille et de volume, idempotence, concurrence, effets de bord, notifications, traçabilité, défauts démontrés, risques hypothétiques, correctifs proposés ; chaque constat distingué d'une hypothèse.

**9. Tests de sécurité**, comptes, jetons et données synthétiques sur la sandbox locale : parcours légitime, jeton absent ou invalide, ressource inconnue ou désactivée, jeton d'une autre maison, isolation entre maisons, paramètres hors limites, entrées incohérentes, répétition, idempotence, concurrence si pertinente, données rendues strictement nécessaires, aucune modification après refus, effets limités aux usages prévus. Vérifier en base et dans le simulacre quand un effet externe est prévu. Aucun appel externe réel, aucun essai en production.

**10. Contrôles métier prioritaires.**
- Commande QR : articles, prix, maison et disponibilité déterminés par le serveur ; parcours clients gardés ; opérations répétées et écritures partielles vérifiées.
- Borne : rattachement de la borne, contrôle des codes individuels, état actif et appartenance du collaborateur ; idempotence et pointage hors ligne gardés.
- Carte et appels de table : publication des contenus, rattachement aux tables, limites d'appels et doublons ; statistiques légitimes gardées.
- Hôtel : confidentialité et rattachement des demandes, parcours des clients hébergés gardés, informations rendues limitées.
- Réservations : seules les données nécessaires exposées ; cohérence des périodes et des disponibilités.

**11. Correctifs.** Aucune révocation massive ; ne pas fermer une fonction publique légitime au seul motif qu'elle est SECURITY DEFINER ; références qualifiées et `search_path` maîtrisé ; privilèges réduits au nécessaire ; corrections ciblées plutôt que réécritures ; d'abord un test qui reproduit le défaut, puis le correctif local. Si le correctif demande une modification significative de la Carte QR, de la Caisse, du KDS ou des réservations : point d'arrêt et dépendances documentés, aucun autre chantier modifié sans coordination. Retour arrière et conséquences de sécurité documentés.

**12. Samper Schema Sync.** Snapshot immuable ; toute migration corrective au manifeste avec `production.statut = non-appliquee` ; définitions, droits et signatures vérifiés ; protections Storage, réseau et pg_net gardées ; parité de production jamais présentée comme vérifiée.

**13. Batterie obligatoire.** Référence : 1545 unitaires, 160 sécurité et infrastructure, 5 todo, 11 e2e. Exécuter `lint`, `test:unit`, `test:rls`, `test:e2e`, `build`, `db:synchroniser:plan`, `db:comparer-schema`, `db:reproductibilite`, `db:inventaire-securite`, les tests des fonctions anonymes, les tests des migrations et retours arrière éventuels. Aucun todo supprimé artificiellement ; nouveaux tests et nouveaux défauts documentés à part.

**14. Contraintes absolues.** Aucune lecture distante sans autorisation écrite applicable ; aucune écriture ni aucun essai SQL en production ; aucun push, aucune fusion, aucun déploiement, aucune modification Vercel ; aucun service payant ; aucun secret réel ; aucune donnée personnelle réelle ; aucun test externe ; aucune refonte globale des fonctions publiques ; aucune régression volontaire des parcours clients ; aucun changement non coordonné d'un autre chantier.

**15. Livrable** : `docs/human-intelligence/P0-B-04-LIVRAISON-<date>.md` avec le correctif Test Isolation, les cinq batteries consécutives, l'inventaire local actualisé et l'explication de l'écart 10 et 12, la fiche des fonctions anonymes, la matrice de tests par fonction, les vulnérabilités reproduites, les risques non confirmés, les correctifs éventuels, la compatibilité Carte QR, Caisse, KDS, Hôtel et Réservations, les tests exécutés et non exécutés, les effets de bord, l'état du manifeste, le diff Git, les retours arrière, les prérequis de déploiement, les décisions en attente de Jérémy et une proposition d'ordre des derniers tickets B1.

GO architectural conditionnel pour P0-B-04, exclusivement en local et après validation de Test Isolation.

---

## Partie 3 : feuille de route et décision finale

### Réorganisation des derniers travaux B1

Après P0-B-04, organiser la résolution des risques par dépendances plutôt qu'ouvrir indéfiniment de nouveaux tickets, pour obtenir un premier ensemble de corrections réellement déployable. Ordre recommandé, à confirmer après les constats de P0-B-04 :

1. P0-B-04-PRE : isolation du banc (prérequis immédiat)
2. P0-B-04 : audit des fonctions publiques (carte QR, borne, hôtel, réservations)
3. P0-B-20 : Secure Account Offboarding (révocation, permissions résiduelles)
4. P0-B-23 : Document Confidentiality (fichiers orphelins, cycle de vie)
5. P0-B-22 : Atomic Planning Operations (duplication, annulation, concurrence)
6. P0-B-E3 : PWA et anciens clients (versions, hors ligne)
7. P0-B-24 : intégrité des achats (Inventaire et Comptabilité)
8. P0-B-13 : sécurité pg_net (réponse du fournisseur, stratégie supportée)
9. B1-QA : validation finale (parité, sécurité, non-régression, déploiement)

En parallèle, les décisions distantes restent nécessaires : protection des previews Vercel, diffusion des règles de gouvernance, autorisation des relevés de parité, préparation des déploiements. Ne pas accumuler toutes les migrations jusqu'à la fin pour les appliquer d'un coup : des groupes de livraison cohérents, chacun avec ses dépendances, ses tests et son retour arrière.

### Avancement

Un graphique de la réponse retrace les tests de sécurité et d'infrastructure réussis lot après lot : P0-A 20, A.1 53, B1-plan 58, E1 78, E2 90, P0-B-01 106, P0-B-02 123, P0-B-11 141, P0-B-03 160 (passages verts) ; +140 depuis P0-A ; todo de la batterie B1 initiale de 11 à 5 ; 1545 unitaires ; stabilité du dernier contrôle 4 sur 5. Ces chiffres ne sont ni un pourcentage de sécurité globale ni un état de production. Fondations posées : Samper Sandbox, Schema Sync, People Lifecycle, Assignment Integrity, Document Access Integrity, Absence Privacy ; à venir : Public API Security, Atomic Planning, Secure Offboarding. Talent Hunter, AutoPilot et Rescue ne sont pas encore développés : ne pas confondre progression technique et avancement fonctionnel.

### Décision finale

| Action | Arbitrage |
| --- | --- |
| Garder l'architecture B | GO |
| Garder la permission `absences_motifs` | GO |
| Vérifier la séparation lecture et modification | Obligatoire |
| Garder les soldes réservés | GO |
| Garder les vues opérationnelles neutres | GO |
| Corriger l'isolation du banc | GO immédiat |
| Masquer le 40P01 par une relance automatique | NO-GO |
| Recalculer l'inventaire des fonctions anonymes | GO |
| Développer P0-B-04 | GO après Test Isolation |
| Nouveau relevé de production | Attente Jérémy |
| Contract en production sans E3 | NO-GO |
| Push, fusion et déploiement | Attente Jérémy |

La revue repose sur le rapport transmis ; ChatGPT n'a inspecté ni les migrations, ni les définitions complètes des RPC, ni réexécuté les tests. Les risques sur les permissions de modification, la cohérence des identités et les anciens clients demandent encore des vérifications ciblées.

Consigne au Lead Software Engineer : corriger immédiatement l'isolation du banc, puis enchaîner sur P0-B-04 si les cinq passages consécutifs sont verts. Aucune validation intermédiaire supplémentaire n'est nécessaire dans ce périmètre local.
