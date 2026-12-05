# P0-B-22 : revue du Product Architect, P0-B-22 accepté sous réserves, correctif du HINT 55000 puis GO pour P0-B-E3 (04.12.2026)

Réponse de ChatGPT (Product Architect) au rapport de livraison de P0-B-22, relevée le 04.12.2026 dans la conversation « Concevoir un module RH ». Texte reporté fidèlement et condensé ; les tableaux, aplatis à la lecture, sont remis en forme ; les tirets longs et points médians sont remplacés par « : » ou une virgule. Les maquettes et graphiques de la réponse sont résumés en une phrase entre crochets.

Contrôles du Lead Software Engineer joints au rapport, relancés sur `8070a382`, verrou de la base réservé puis libéré : `lint` code 0 ; `test:unit` 1560 sur 1560 ; `build` code 0 ; `db:synchroniser:plan` 20 migrations conformes, parité non vérifiée ; `test:rls` trois passages consécutifs, chacun 228 réussis (213 comportement, 15 schéma), 0 échec, 11 todo, 0 verrou mortel, aucune relance ; `test:e2e` 19 sur 19 ; `db:comparer-schema` code 0 ; `db:inventaire-securite` 210 fonctions SECURITY DEFINER, 12 exécutables par anon, 95 par authenticated. Vérifications ciblées : colonnes de `shifts` toutes restaurées par l'annulation sauf `updated_at` ; seule clé étrangère vers `shifts` : `echanges_horaires`, ON DELETE CASCADE, sauvegardée et restaurée par le moteur ; les cinq points de la revue du Lead couverts par des tests nommés. Réserve du Lead : le HINT du refus 55000 ne disait pas que la procédure est exceptionnelle.

Décision : P0-B-22 accepté localement sous réserves. Correctif du HINT 55000 en premier commit (P0-B-E3-PRE), puis GO pour P0-B-E3, Samper Secure Client Lifecycle et PWA, en local. Mise en production : NO-GO à ce stade.

Notes du Lead sur la revue :
- D1 (gouvernante) : le changement demandé existe déjà hors de Human Intelligence et il est en production. Le commit `6787f3aa` du 27.11.2026 (branche `feat/roles-hotel-droits-gerer`) ajoute `gouvernante` aux rôles par défaut de `planning` dans `manageableModules` (`moduleConfig.js`), avec la migration `20261127_roles_hotel_droits` qui donne les mêmes rôles en base. Correction du 04.12.2026 : une première version de cette note le disait non fusionné, d'après le seul `main` local ; `origin/main` le contient par la fusion `94f1ed5c` du 03.12.2026, et la migration est appliquée en production depuis le 03.12.2026 à 13:24:20Z (constat de P0-B1, refs Git locales relues par le Lead). Il manque seulement à la chaîne hi, tirée de `4b7dfd87`. Ses rôles correspondent aux quatre rôles effectifs des policies de `shifts`. D1 n'appelle donc aucune action dans Human Intelligence : le front de production propose déjà Modifier à la gouvernante.
- Réserve d'idempotence (section 4) : lecture statique, l'empreinte md5 couvre déjà la maison, le type, les paramètres, les créations et les suppressions. L'acteur n'entre pas dans l'empreinte : il est porté par la ligne du journal. P0-B1 le confirme par un test et décide s'il faut l'ajouter.
- E3 et le service worker : le CLAUDE.md du dépôt interdit de changer `registerType` ou de réduire les `globPatterns` du précache (Deployment safety, règle 3). Tout mécanisme E3 qui les toucherait est un point d'arrêt pour Jérémy, en plus de ceux de la section 25 du prompt.
- E3 touche aux files hors ligne de la Caisse, du KDS, de l'Inventaire et du pointage : lecture et tests seulement, aucune modification de leurs flux sans arbitrage, comme le prompt le demande.

---

## Partie 1 : revue

L'architecture A est validée : deux RPC spécialisées, quatre types d'opérations fermés, une transaction atomique et un journal minimal qui permet une annulation sûre. C'est une première brique opérationnelle sur laquelle AutoPilot et Rescue pourront s'appuyer, après extension et validation de leurs propres règles métier. Corrections apportées au rapport : ordre de déploiement, écritures concurrentes, conservation du journal, protection des anciens clients. E3 ne sera pas une simple mise à jour du service worker, mais une politique de compatibilité entre versions, appareils, opérations hors ligne et capacités autorisées par le serveur.

### 1. Validation de P0-B-22

[Carte de synthèse : livraison locale acceptée sous réserves ; 1560 unitaires (+15) ; 228 tests de sécurité réussis (+23) ; 19 parcours navigateur sur 19 (+8) ; 8 passages finaux de sécurité, 0 verrou mortel ; capacité testée de 8000 lignes par transaction (4000 créations et 4000 effacements) ; 11 todo, aucun retiré. Aucun déploiement, parité non actualisée.]

| Élément | Arbitrage |
| --- | --- |
| Architecture SQL spécialisée | Validée |
| Quatre types d'opérations | Validés |
| Atomicité des modifications | Validée sur les scénarios testés |
| Idempotence | Validée sous réserve complémentaire |
| Annulation transactionnelle | Validée |
| Préservation des pointages | Validée sur les cas testés |
| Isolation entre établissements | Validée |
| Correction de l'oracle d'existence | Validée |
| Saisie groupée atomique | Validée |
| Performances locales | Validées |
| Protection des anciens bundles | Non acquise |
| Concurrence avec les écritures directes | Partiellement maîtrisée |
| Retour arrière du journal | À sécuriser |
| Mise en production | NO-GO à ce stade |

**1.1 Architecture retenue.** [Schéma Samper Planning Engine : duplication de semaines, copie de journées, duplication par sélection et saisie groupée passent par `planning_appliquer` (autorisation, validation, concurrence, idempotence), qui écrit `shifts` en une transaction et inscrit `planning_operations` ; `planning_annuler` contrôle les changements survenus et restaure en une transaction. Extensions futures AutoPilot, Rescue, Planning Versions, aucune implémentée.] Pas de généralisation du moteur pour l'instant : les deux RPC répondent au besoin sans ouvrir une écriture arbitraire sur les horaires.

### 2. Performances

[Graphique du temps médian d'une duplication avec remplacement, mesuré côté client réseau local compris : nouveau moteur 14,7 ms à 8 personnes, 71,7 à 20, 90,6 à 40, 74,1 à 80, 170,5 à 150 ; annulation 15,6, 22,1, 35,3, 61,6, 105,8 ms.]

| Équipe | Créations et effacements | Ancien moteur | Nouveau moteur |
| --- | --- | --- | --- |
| 8 | 80 | 16,5 ms | 14,7 ms |
| 20 | 200 | 72,2 ms | 71,7 ms |
| 40 | 400 | 85,6 ms | 90,6 ms |
| 80 | 800 | Échec URI | 74,1 ms |
| 150 | 1500 | Échec URI | 170,5 ms |

Le gain n'est pas la vitesse pour les petites brigades, mais la fiabilité, l'atomicité et le traitement des volumes qui faisaient échouer l'ancien mécanisme (grandes brasseries, hôtels à plusieurs départements, groupes, saisonniers, événementiel). Trois répétitions par configuration dans la sandbox : pas encore un engagement de performance sur Supabase en production avec plusieurs maisons actives.

### 3. Arbitrage des sept décisions de Jérémy

| Décision | Arbitrage architectural |
| --- | --- |
| D1, gouvernante | Aligner le front sur les droits effectifs de la base |
| D2, conservation du journal | Préserver le journal, politique de conservation à définir |
| D3, annulation par un autre gestionnaire | Auteur uniquement pour l'instant |
| D4, ordre de déploiement | Validé en principe, dépendances à vérifier |
| D5, suppression groupée volumineuse | Backlog Planning Performance |
| D6, procédure exceptionnelle 55000 | Corriger immédiatement le HINT |
| D7, chevauchement concurrent | Accepté temporairement en local, fermeture serveur obligatoire |

**D1, droits de la gouvernante.** Aligner le front sur la base : la gouvernante organise chaque jour le personnel des étages, recouches et départs, renforts, absences et remplacements, variations d'occupation, saisonniers. Lui retirer un droit déjà présent en base serait contre-productif. Cela ne veut pas dire qu'elle doit gérer le planning de tous les départements.

| Fonction | Accès par défaut recommandé (cible future) |
| --- | --- |
| Patron | Tous les départements autorisés |
| Responsable cuisine | Cuisine |
| Gouvernante | Hébergement et étages |
| Responsable salle | Salle et service |
| Responsable spa | Spa |
| Collaborateur | Son planning et les informations d'équipe autorisées |
| Consultant | Établissements qui lui sont confiés |

Cette granularité par département appartient à B3 et RH Core, pas maintenant. Décision immédiate recommandée : préparer l'alignement de `moduleConfig.js` sur les quatre rôles effectifs de la base, avec ses tests. L'activation du bouton Modifier pour la gouvernante reste un changement fonctionnel à faire valider par Jérémy.

**D2, conservation du journal.** Principe de `planning_operations` validé, mais sa suppression ne devient pas une procédure ordinaire de retour arrière : il contient des horaires remplacés, des identifiants, des échanges, des notes et ce qu'il faut pour annuler.

| Donnée | Politique cible |
| --- | --- |
| Identifiant d'idempotence | Gardé assez longtemps pour empêcher les rejeux tardifs |
| Données de restauration | Fenêtre d'annulation configurable à terme |
| Trace administrative | Selon la politique RH |
| Opérations annulées | Historique préservé |
| Données devenues inutiles | Purge contrôlée et documentée |

Aucune durée arrêtée. Le retour arrière normal désactive le moteur sans détruire son journal ; un démantèlement définitif sera une procédure distincte.

**D3, annulation par un autre gestionnaire.** Réservée à l'auteur dans cette version : laisser tous les gestionnaires annuler les opérations des autres serait difficile à comprendre en plein service. À terme, une fonction administrative distincte, avec permission dédiée, justification et les mêmes contrôles transactionnels. [Maquette fictive d'un historique des modifications : trois opérations avec auteur, heure, nombre d'horaires et état Validé ou Annulé.] Ce centre d'historique relève de Planning Versions et Zero Admin, pas d'E3.

**D4, ordre de mise en production.** Principe validé, mais incohérence dans le rapport : la section 19 déclare que `20261204_planning_operations_atomiques` dépend de `20261203_horaires_affectation_garde`, et la section 24 propose de livrer P0-B-22 sans cette garde. L'indépendance doit être démontrée localement, moteur présent et B-02A absente, avec des tests propres à cette configuration. Si elle tient, la dépendance est reclassée au manifeste (validation ou déploiement) ; sinon les deux lots restent ensemble jusqu'à E3. Ordre envisagé, qui n'est pas une autorisation : sécurisation Vercel et environnements (prérequis de tout push), migration du moteur si son indépendance est démontrée, nouveau front Planning, E3 (neutralisation des parcours incompatibles), contrôle serveur des écritures concurrentes, activation de B-02A.

**D5, limite de suppression groupée.** Au backlog Planning Performance & Bulk Operations : une opération serveur bornée, identifiants dans le corps de la requête et non dans l'adresse, droits légitimes et protections historiques conservés. Rien dans E3, sauf si c'est indispensable pour fermer un ancien chemin destructeur.

**D6, indice du refus 55000.** Validé, premier commit du prochain lot. Le HINT de P0-B-11 et de son retour arrière doit dire : « Procédure exceptionnelle : retirer P0-B-23 rouvre temporairement le défaut de confidentialité des fichiers orphelins. Ne jamais effectuer cette opération en production sans autorisation écrite de Jérémy, créneau hors service et mesures de protection empêchant l'exploitation de cette fenêtre. » Préférer un correctif en avant à un retour arrière qui rouvre une fuite. Manifeste, empreintes, copies locales et tests de non-régression à jour.

**D7, chevauchement par une insertion directe concurrente.** Accepté pour la livraison locale. Mais une mise à jour du service worker ne ferme pas ce risque à elle seule : les écritures directes légitimes sur `shifts` existent encore, et un client API peut utiliser les autorisations serveur disponibles.

| Problème | Solution |
| --- | --- |
| Ancien bundle qui supprime puis recrée | E3 et fermeture serveur des anciens chemins incompatibles |
| Insertion concurrente qui crée un chevauchement | Mécanisme transactionnel commun aux écritures concernées |

Pistes : verrou commun par personne et période, garde serveur sur les écritures concernées, RPC spécialisées supplémentaires, contrainte de non-chevauchement. Pas de contrainte globale sans audit des cas métier (services coupés, horaires de nuit, multisite, superpositions légitimes).

### 4. Réserves techniques supplémentaires

| Réserve | Vérification demandée |
| --- | --- |
| Empreinte d'idempotence | Couvre aussi les paramètres métier, pas seulement la proposition |
| Rejeu après annulation | Définir et tester explicitement le refus côté serveur |
| Autorisations concurrentes | Retrait d'un droit de rôle, y compris sans ligne de permission personnelle |
| Absence concurrente | Absence acceptée après la préparation de la proposition |
| Pointage hors ligne | Gestes encore présents uniquement dans l'IndexedDB d'un appareil |
| Échanges d'horaires | Une annulation ne restaure pas un échange devenu obsolète |
| Points | Soldes et mouvements induits par une application puis une annulation |
| Journal | Retour arrière non destructeur |
| Dépendance B-02A | Moteur testé indépendamment de la garde d'affectation |
| Démonstration navigateur | Saisie groupée, copie d'une journée, Dupliquer vers |

Réserves architecturales complémentaires, pas des défauts démontrés (sauf les limites reproduites dans le rapport). Pas de réouverture immédiate de P0-B-22 : à traiter selon leur criticité avant la validation finale B1.

### 5. GO pour P0-B-E3, Samper Secure Client Lifecycle

Chantier stratégique pour toute l'application. Plusieurs générations d'appareils coexistent dans une maison : téléphone du serveur, PAD, tablette de caisse, écran KDS, borne de pointage, tablette HACCP, appareil de la gouvernante, ordinateur du patron. Certains restent allumés une semaine, d'autres perdent souvent la connexion, certains utilisateurs ignorent les notifications de mise à jour. L'acceptation manuelle d'une nouvelle version du service worker ne suffit pas pour faire évoluer des fonctions critiques.

**5.1 Samper Client Guard.** [Schéma : PAD, Caisse, KDS et Gestion interrogent un registre de compatibilité (version du client, capacités serveur, opérations compatibles, politique de mise à jour) ; quatre états : compatible (fonctionnement normal), mise à jour nécessaire (transition sécurisée), hors ligne (files locales préservées), incompatible (opérations dangereuses refusées par le serveur).] Le registre coordonne les versions, il ne prouve pas une autorisation : une version déclarée par un client peut être falsifiée. Les vraies protections restent dans les droits et les règles métier du serveur.

**5.2 Trois niveaux de mise à jour.**

| Niveau | Cas | Comportement |
| --- | --- | --- |
| 1, ordinaire | Amélioration visuelle, correction mineure, optimisation | L'utilisateur continue et met à jour quand il veut |
| 2, requise | Évolution de compatibilité d'un module | Opérations incompatibles suspendues, le reste disponible s'il est sûr |
| 3, critique | Défaut de sécurité, risque de perte, incompatibilité majeure | Opérations dangereuses refusées côté serveur, transition prioritaire |

Éviter deux extrêmes : une application qui ne se met jamais à jour correctement, et une caisse qui redémarre brutalement pendant un encaissement. La mise à jour suit le travail réellement en cours.

### 6. Préserver les opérations hors ligne

[Schéma de transition d'un appareil : perte de connexion, l'appareil ne poursuit que les opérations hors ligne déjà autorisées ; gestes conservés dans leurs files locales avec identité et contexte ; au retour, relecture de la session, des droits et de la compatibilité ; chaque opération validée, refusée ou mise en attente de régularisation ; mise à jour sans effacement global d'IndexedDB ; reprise sans doublon ni perte silencieuse.] Distinguer opération en attente, validée et refusée. Un pointage refusé à la synchronisation ne veut pas dire que le salarié n'a pas travaillé : il a pu perdre son rattachement entre son geste et le retour de la connexion. La preuve du geste est préservée pour régularisation, sans être appliquée automatiquement aux heures.

---

## Partie 2 : prompt officiel transmis au Lead Software Engineer

**1. Validation de P0-B-22** dans son périmètre local, sous réserves : option A (deux RPC spécialisées, quatre types fermés), transaction atomique, annulation transactionnelle, idempotence sur les scénarios testés, journal minimal, contrôles d'autorisation et de visibilité, correction de l'oracle d'existence entre établissements, saisie groupée atomique, 1560 unitaires, 228 sécurité réussis, 11 todo conservés, 19 e2e, huit passages finaux, mesures locales jusqu'à 150 personnes, aucune action distante. Ne pas déclarer entièrement sécurisés les anciens bundles, le service worker réel ni les écritures directes concurrentes. Aucun GO production.

**2. Arbitrages produit.** D1 : alignement du front sur les quatre rôles effectifs du serveur, diff et tests préparés, activation soumise à Jérémy ; permissions par département en B3 et RH Core. D2 : conservation à définir avec la politique RH ; le retour arrière opérationnel ne détruit pas automatiquement le journal. D3 : annulation réservée à l'auteur ; restauration administrative (permission dédiée, justification, journal) au backlog Planning Versions. D4 : livraison du moteur avant B-02A acceptée seulement après démonstration de son indépendance effective. D5 : backlog Planning Performance & Bulk Operations. D6 : corriger le HINT 55000 immédiatement. D7 : accepté pour la livraison locale, fermeture serveur démontrée exigée ; E3 seul côté client ne suffit pas.

**3. P0-B-E3-PRE, premier commit obligatoire.** Modifier les HINT des refus `DOCUMENTS_REJEU_REFUSE` et `DOCUMENTS_RETOUR_REFUSE`. Dire explicitement : le retour arrière de P0-B-23 rouvre temporairement le défaut P0 de confidentialité des fichiers orphelins ; procédure exceptionnelle ; en production, décision écrite de Jérémy, créneau hors service, mesures de protection adaptées pendant la fenêtre ; préférer un correctif en avant. Sources, copies locales, manifeste et empreintes à jour ; tester le refus et l'intégrité des policies ; aucune modification d'une migration déjà appliquée en production.

**4. Suites de P0-B-22 au backlog** : empreinte d'idempotence couvrant acteur, établissement, type, paramètres et proposition normalisée ; rejeu après annulation contrôlé explicitement côté serveur ; retrait concurrent de droits personnels et de rôle, y compris l'insertion d'une permission auparavant absente ; absence acceptée pendant la publication ; pointages encore stockés seulement sur un appareil ; effets de l'annulation sur les échanges et les Points ; retour arrière non destructeur du journal ; parcours navigateur de la saisie groupée, de la copie d'une journée et de Dupliquer vers ; confirmation CCNT ; message de récupération du marqueur local (observation 0514) ; limite URI de la suppression groupée. Les défauts critiques démontrés restent prioritaires ; ne pas rouvrir inutilement P0-B-22.

**5. GO P0-B-E3.** Partir de `hi-p0b-22`, créer `hi-p0b-e3` en local. Objectifs : construire et tester la vraie PWA contre la base locale ; maîtriser les mises à jour et les anciens clients ; préserver les opérations hors ligne ; neutraliser les parcours destructeurs incompatibles ; préparer les conditions de déploiement de B-02A et du Contract de P0-B-03 ; étudier la fermeture serveur des écritures concurrentes résiduelles. Aucune refonte visuelle, aucune fonction RH commerciale, rien d'AutoPilot, Rescue ou Zero Admin.

**6. Découpage** : E3-01 inventaire PWA, service worker, versions, caches et files ; E3-02 construction et aperçu PWA local sécurisé ; E3-03 politique de compatibilité et protocole de mise à jour ; E3-04 préservation, reprise et régularisation des opérations hors ligne ; E3-05 anciens clients, chemins destructeurs et contrôles serveur ; E3-06 concurrence des écritures de planning et indépendance de B-02A ; E3-07 validation multi-appareils simulée, régression et livrable. Produire d'abord un plan technique précis. Exécuter les travaux locaux indépendants ; pour un changement structurant d'un module sensible, présenter les options et le diff attendu avant d'implémenter.

**7. Inventaire obligatoire** des définitions effectives : `vite.config.js`, configuration PWA, service worker généré, `registerType`, précache, runtime caching, `offlineCaches.js`, `useAuth.js`, `App.jsx`, `legacySupabase.js`, événements de mise à jour, déconnexion et changement d'établissement, toutes les bases IndexedDB, localStorage et sessionStorage, Cache Storage et Realtime, pages publiques, application historique `components/`, Caisse, KDS, PAD, borne de pointage, Inventaire, HACCP, Étages, Planning, échanges d'horaires. Pour chaque stockage : nature des données, acteur et établissement, durée, sensibilité, dépendance au compte, comportement à la déconnexion, à la désactivation, au changement de version et hors ligne, risque de rejeu, méthode de récupération. Distinguer lecture statique, test de contrat et exécution effective.

**8. Aperçu PWA sur base locale.** Un mode de build et d'aperçu dédié à la vraie application locale, distinct de demo et de production, nom proposé `localpwa` (`build:localpwa`, `preview:localpwa`, à adapter aux conventions). Dossier de sortie distinct ignoré par Git, jamais `dist-vite` ni `dist-demo` ; vrai service worker actif ; origine locale dédiée ; Supabase, Auth, Storage et Realtime locaux ; simulacre local des services externes ; aucun secret de production, aucun accès réseau distant. Avant de servir : marqueur, manifeste du build, scan des ressources générées, variables héritées, URL et destinations dynamiques, scripts publics et historiques ; build de production préservé ; les gardes antérieures refusent toujours les cibles interdites. `localpwa` ne doit pas ouvrir une voie pour servir un build de production sur un environnement de développement. Protections réseau du navigateur, de Node et de la base conservées, requêtes du service worker comprises.

**9. Plusieurs générations de clients**, construites localement : V0 avant le moteur atomique, V1 avec le moteur, V2 avec le mécanisme E3 ; commits exacts au rapport. Tester les vrais builds et service workers, pas les sources Vite, sur une origine isolée qui passe de V0 à V1 puis V2 avec les mêmes stockages : installation, mise à jour disponible, ancien onglet ouvert, plusieurs onglets, nouvelle navigation, fermeture et réouverture, service worker en attente, activation, cache obsolète, redémarrage du navigateur, retour arrière de version. Aucun bundle téléchargé depuis la production.

**10. Registre de compatibilité.** Comparer les solutions minimales pour représenter version du build, version de protocole, capacités serveur, compatibilité par opération ou module, politique de mise à jour, version minimale éventuelle. Préférer des capacités fonctionnelles à une comparaison naïve de versions ; jamais le SHA Git seul. Trois niveaux : ordinaire, requise pour certaines opérations, critique. Pas d'inventaire intrusif des appareils, pas de données de navigation, d'empreinte matérielle ni d'information personnelle inutile, pas de plateforme de gestion d'appareils. Une valeur envoyée par un client ne prouve pas son intégrité.

**11. Politique d'actualisation sécurisée.** Étudier l'existant avant de choisir. Pas de `skipWaiting` ni de `clients.claim` systématiques sans vérifier les états métier. Une mise à jour s'applique si le client est inactif, en navigation normale, sans formulaire critique, sans paiement en cours, sans mutation au résultat inconnu, files hors ligne dans un format compatible. Une opération incompatible est refusée côté serveur même sans rechargement. Récupération si la nouvelle version ne charge pas, si la connexion tombe pendant la mise à jour, si un cache est incomplet, si plusieurs onglets ont des générations différentes, si une réponse de mutation est perdue. Aucune boucle de rechargement ; aucun redémarrage forcé pendant un paiement ou une opération critique sans reprise démontrée.

**12. Matrice de compatibilité par module** : Planning (duplication atomique, annulation, ancien chemin destructeur) ; RH (motifs d'absence, soldes des heures, accès confidentiels) ; Pointage (arrivée et départ, hors planning, borne, rejeu hors ligne) ; Caisse et PAD (commande en cours, encaissement, réponse perdue, synchronisation) ; KDS (ticket reçu, statut, commande prête) ; HACCP (mesures et preuves en attente) ; Inventaire (saisies locales en attente) ; Étages (changements d'état, affectations). Pour chacun : peut continuer, doit être limité, doit être suspendu, demande une validation humaine, ne doit jamais perdre son état local. Aucun changement des flux Caisse, KDS, Hôtel ou Inventaire sans coordination et arbitrage.

**13. Files hors ligne.** Aucune suppression globale d'IndexedDB. Inventorier les schémas et versions des files ; pour chaque événement, identifiant idempotent, type, acteur, établissement, date du geste, version de format, état de synchronisation, résultat serveur. Réutiliser l'existant, pas de système universel si les files actuelles suffisent. Événements validés non rejoués ; refusés jamais présentés comme réussis ; au résultat inconnu rapprochés de l'état serveur avant réexécution ; d'un compte désactivé ou retiré d'une maison jamais appliqués automatiquement. Pointages : preuve du geste préservée pour régularisation. Autres modules : règles définies avec leurs responsables. Ne pas inventer d'identité pour un événement de borne dont l'auteur est inconnu.

**14. Sécurité des caches et sessions.** Tester compte désactivé, réactivé, retrait d'établissement, retrait de permission, déconnexion, changement de compte sur un appareil partagé, ancien JWT, client hors ligne. Vérifier : aucune donnée d'un ancien compte montrée au suivant, aucun cache entre établissements non autorisé, pas de persistance inutile des motifs d'absence ni des documents RH sensibles, aucune synchronisation sous l'identité d'un autre, pas de confusion entre purge du cache de lecture et suppression de preuves. Une application hors ligne ne garantit ni révocation immédiate ni effacement à distance : le documenter. E3 ne résout pas entièrement P0-B-20-A Secure Session Lifecycle.

**15. Anciens clients, Planning.** Reproduire le défaut avec un vrai build V0 et son service worker installé : V0 ouvert, base avec le moteur et B-02A, mode Remplacer, personne désactivée après l'aperçu, insertion refusée, semaine cible perdue par l'ancien mécanisme. Puis démontrer la protection effective. Un écran « veuillez mettre à jour » dans V2 ne protège pas V0 ; un en-tête de version, une variable JavaScript ou une capacité déclarée ne sont pas une autorisation. Étudier comment empêcher le chemin destructeur côté serveur en gardant les suppressions individuelles et groupées légitimes. Si des chemins d'écriture doivent passer en RPC : inventaire, dépendances, permissions, compatibilité, règles métier, effets sur les anciens bundles, tests, ordre de livraison, retour arrière, point d'arrêt avant une fermeture générale des DELETE directs sur `shifts`. Critère : aucun client incompatible ne perd une semaine de planning par un parcours non atomique que l'on prétend neutraliser.

**16. Concurrence des écritures directes.** Reproduire le cas résiduel de P0-B-22 (insertion directe validée entre le contrôle de chevauchement et le commit de `planning_appliquer`). Comparer A verrou transactionnel commun, B gardes serveur ciblées, C passage des écritures concernées en RPC, D contrainte de non-chevauchement adaptée au métier. Cas : service coupé, horaire de nuit, chevauchement sur deux dates, multisite, pointage, correction historique, modèle, échange, saisie groupée, import. Pas de règle globale de non-chevauchement sans preuve qu'elle colle au métier ; pas de fermeture prétendue par le seul service worker. ADR et choix motivé avant tout changement structurel de `shifts` ou de ses permissions. Si la correction dépasse E3, ticket bloquant distinct ; pas de GO pour B-02A sur une protection non démontrée.

**17. Indépendance du moteur et de B-02A.** Variante locale contrôlée : snapshot et migrations nécessaires, P0-B-22 installé, B-02A absente, sans falsifier le manifeste de référence (variante de test identifiée et réversible). Vérifier affectation externe refusée par le moteur, compte désactivé refusé, autorisations, atomicité, annulation, idempotence, concurrence, parcours navigateur, références SQL effectives. Qualifier B-02A : dépendance technique obligatoire, métier, ou de validation seulement. Corriger le manifeste seulement après preuve ; pas de GO pour un déploiement séparé du moteur sans cette démonstration.

**18. P0-B-03, compatibilité des anciens clients RH.** Tester un ancien build contre la base avant Expand, Expand seul, le nouveau front, Contract appliqué. Vérifier le calcul des soldes : un ancien client ne doit pas afficher un montant d'heures faux comme exact après Contract ; passer tous les motifs à « absence » ne suffit pas. Neutraliser les anciens calculs et exports incompatibles, y compris un bundle installé ou ouvert ; vérifier REST et Realtime. Si aucun contrôle serveur ne distingue un ancien calcul local sur des données déjà téléchargées, documenter le risque et proposer un prérequis opérationnel vérifiable. Contract reste interdit en production tant que la question n'est pas résolue.

**19. Interface.** Design Samper préservé, ni barre latérale, ni logo, ni charte touchés. États clairs : mise à jour disponible, requise, opérations locales en attente, synchronisation, version incompatible, action temporairement indisponible, régularisation nécessaire. Pas de badges ni de fenêtres en série, pas d'interruption à chaque déploiement mineur, cinq glossaires préservés, interface de mise à jour existante réutilisée, pas de centre d'administration des appareils.

**20. Tests PWA et navigateur** sur de vrais builds locaux, plusieurs contextes Playwright et plusieurs onglets : V0 vers V1, V1 vers V2, deux onglets de versions différentes, mise à jour sans réseau, retour du réseau, cache incomplet, réponse de mutation perdue, rejeu idempotent, ancien client incompatible, déconnexion avec événements en attente, compte désactivé, retrait d'établissement, changement de compte, pointage hors ligne avant désactivation, pointage synchronisé après désactivation, données d'un autre établissement, Planning Remplacer, annulation, Contract des absences, retour arrière du front. Chromium et configurations locales disponibles, WebKit s'il est là. Une émulation d'iPad n'est pas un appareil physique ; aucun appareil réel ni réseau distant.

**21. Non-régression des modules critiques.** Recenser les tests Caisse, KDS, PAD, Borne, HACCP, Inventaire et Étages ; exécuter ceux compatibles avec la sandbox. Pour un flux qui dépend d'une intégration externe indisponible : lecture de code, test de contrat, simulacre local si pertinent, limite documentée. Aucune Edge Function ni service externe activé en production pour compléter un test.

**22. Performance et stabilité** : taille des builds, ressources précachées, démarrage, activation du service worker, mise à jour, reprise après reconnexion, traitement des files, coût des contrôles de compatibilité, navigation du Planning. Pas d'appel de compatibilité à chaque clic ou mutation si l'existant coordonne mieux ; la sécurité passe avant quelques millisecondes ; aucun banc en production.

**23. Samper Schema Sync.** Snapshot immuable ; manifeste et empreintes exacts ; toute migration nouvelle en `non-appliquee` ; variantes de test séparées du manifeste de référence ; comparateur jamais affaibli ; aucune migration déjà appliquée en production modifiée ; policies et fonctions installées vérifiées ; protections Storage et `pg_net` préservées. Parité de production non vérifiée.

**24. Batterie obligatoire.** Référence : 1560 unitaires, 228 sécurité réussis, 11 todo, 19 e2e. Exécuter lint, test:unit, test:rls en trois phases, test:e2e, build de production, build demo, build et aperçu localpwa, db:synchroniser:plan, db:synchroniser, db:comparer-schema, db:reproductibilite, db:inventaire-securite, tests de mise à jour PWA, de reprise hors ligne, d'anciens clients, de concurrence, de non-régression des gardes réseau. Verrou tenu de bout en bout, aucune boucle de test en arrière-plan, aucune relance qui masque un échec, cinq passages consécutifs si le banc évolue, aucun todo retiré sans preuve.

**25. Points d'arrêt**, arbitrage obligatoire si : supprimer ou purger des files locales ; changer la stratégie de paiement ou d'encaissement ; fermer des accès directs à `shifts` utilisés par d'autres modules ; introduire une contrainte globale de non-chevauchement ; modifier les Edge Functions sensibles ; changer le fonctionnement d'Auth ; introduire une gestion d'appareils persistante ; modifier la durée des sessions ; une mise à jour forcée menace une opération en cours ; le mécanisme exige des changements Vercel ou Supabase distants ; une nouvelle architecture est nécessaire pour les données hors ligne. Poursuivre les travaux locaux indépendants quand c'est possible.

**26. Contraintes absolues** : aucune lecture ni écriture distante, aucun essai en production, aucun push, aucune fusion distante, aucun déploiement, aucun changement Vercel, aucun service payant, aucune donnée réelle, aucun secret, aucune perte d'historique, aucune purge générale des files hors ligne, aucun contournement des gardes, aucune implémentation anticipée d'AutoPilot, Rescue, Zero Admin ou RH Core. Toutes les décisions distantes appartiennent à Jérémy.

**27. Livrables** : `docs/human-intelligence/P0-B-E3-PLAN-<date>.md`, puis `docs/human-intelligence/P0-B-E3-LIVRAISON-<date>.md`, avec suites de la revue P0-B-22, correctif du HINT 55000, inventaire des versions et stockages, architecture PWA locale, gardes réseau, builds V0, V1 et V2, protocole de compatibilité, politique de mise à jour, files hors ligne, matrice par module, tests de révocation et de confidentialité, anciens clients et planning destructeur, ADR sur les écritures concurrentes, démonstration de l'indépendance de B-02A, Contract des absences, tests exécutés et non exécutés, performances, diff Git, manifeste, retour arrière, risques résiduels, décisions de Jérémy, GO ou NO-GO distincts pour B-02A et pour le Contract de P0-B-03, proposition GO ou NO-GO pour P0-B-24. Jamais de GO global si la protection d'un ancien client n'est pas démontrée.

GO architectural pour P0-B-E3, exclusivement en local.

---

## Partie 3 : feuille de route et décision finale

### Feuille de route

[Graphique des tests de sécurité réussis par lot : P0-A 20, A.1 53, E1 78, E2 90, B-01 106, B-02 123, B-11 141, B-03 160, B-04 179, B-20 192, B-23 205, B-22 228 ; +208 contrôles depuis P0-A, 1788 unitaires et sécurité réussis, 19 e2e, 20 migrations dans la séquence locale ; indicateurs de couverture, pas un pourcentage de sécurité.]

| Lot | Objet | État |
| --- | --- | --- |
| P0-A et A.1 | Sandbox et environnement local | Livré localement |
| B1-E1 et E2 | Gardes et synchronisation du schéma | Livré localement |
| P0-B-01 | People Lifecycle | Livré localement |
| P0-B-02 | Intégrité des affectations | Production bloquée par E3 et les réserves serveur |
| P0-B-11 | Document Access Integrity | Livré localement |
| P0-B-03 | Absence Privacy | Contract bloqué par E3 |
| P0-B-04 | Audit des fonctions publiques | Audité, suites au backlog |
| P0-B-20 | Secure Account Offboarding | Livré sous réserves |
| P0-B-23 | Document Confidentiality | Livré sous réserves |
| P0-B-22 | Atomic Planning Engine | Accepté localement |
| P0-B-E3 | Secure Client Lifecycle et PWA | GO |
| P0-B-24 | Purchase Document Integrity | Prochain lot envisagé |
| P0-B-13 | Network Security | Dépendance fournisseur |
| B1-QA | Validation finale des fondations critiques | À faire |
| B2 | Permissions et sécurité avancée | À faire |
| B3 | Architecture organisationnelle RH | À faire |
| P1 | RH Core | À faire |
| P2 | AutoPilot, Rescue, Zero Admin | À faire |
| P3 | Talent Hunter | À faire |
| P4 | Kitchen DNA, Academy, Companion | À faire |
| P5 | Pilote opérationnel | À faire |

### Décision finale

| Action | Décision |
| --- | --- |
| Clôture locale de P0-B-22 | GO sous réserves |
| Architecture du moteur | Validée |
| Gouvernante | Alignement recommandé, activation à valider |
| Annulation par un autre gestionnaire | Reportée |
| Conservation du journal | Obligatoire dans le retour arrière normal |
| Correction du HINT 55000 | GO immédiat |
| Aperçu PWA local sécurisé | GO |
| Mécanisme de compatibilité des clients | GO |
| Étude des écritures directes concurrentes | GO |
| Fermeture générale des écritures directes | Arbitrage préalable |
| Développement de P0-B-E3 | GO en local |
| B-02A en production | NO-GO |
| Contract de P0-B-03 en production | NO-GO |
| Déploiement indépendant de P0-B-22 | En attente de preuve |
| Actions distantes | Réservées à Jérémy |

Limites de la revue, selon le Product Architect : elle repose sur le rapport et les contrôles transmis par le Lead ; il n'a ni exécuté les tests ni inspecté les fichiers SQL. Les choix sur les droits de la gouvernante, la compatibilité des versions, la conservation du journal et les futures permissions par département sont des recommandations, pas des décisions approuvées par Jérémy.

Instruction au Lead : enregistrer cette revue, corriger le HINT 55000, puis engager P0-B-E3 par l'inventaire et la construction d'un véritable environnement PWA local. Concentrer l'effort sur la fermeture des derniers risques critiques et la validation B1, sans faire de chaque amélioration secondaire un nouveau chantier, pour arriver à RH Core, AutoPilot, Rescue et Talent Hunter sur des fondations exploitables commercialement.
