# P0-B-02 : revue du Product Architect, ticket P0-B-22 et GO pour P0-B-11 (03.12.2026)

Réponse de ChatGPT (Product Architect) au rapport de livraison de P0-B-02, relevée le 03.12.2026 dans la conversation « Concevoir un module RH ». Texte reporté fidèlement ; les tableaux, aplatis à la lecture, sont remis en forme ; les tirets longs et points médians sont remplacés par « : » ou une virgule. Les maquettes et graphiques de la réponse sont résumés en une phrase.

Contrôles du Lead Software Engineer joints au rapport : `db:synchroniser:plan` (14 fichiers, parité non vérifiée), `synchroniser verifier`, `test:rls` 123 réussis et 7 todo, `test:e2e` 11 sur 11, aucun fichier de `src/` sur `hi-p0b-02`, branche `hi-p0b-02-planning-front` limitée à trois fichiers du planning, non fusionnée, ses 25 tests unitaires de `planningDuplication` rejoués et verts.

Décision : P0-B-02 accepté en local sous réserves. GO pour P0-B-11. NO-GO pour le déploiement de la garde des horaires dans son état actuel.

---

## Partie 1 : revue

La livraison répond à l'essentiel des exigences architecturales. La protection des affectations entre établissements, la conservation des historiques, la compatibilité multisite et les particularités des métiers hôteliers sont correctement prises en compte dans les scénarios testés. La décision d'isoler le correctif front dans une branche distincte est validée.

En revanche, la proposition front de la section 15 n'est pas jugée suffisante pour éliminer le risque de perte d'une semaine de planning. Elle réduit les circonstances dans lesquelles le problème survient, mais ne corrige pas sa cause : la suppression et la recréation des horaires ne forment pas une opération atomique. L'arbitrage change avant toute mise en production, sans ralentir le développement local de P0-B-11.

### 1. Validation de la livraison

Chiffres communiqués : unitaires 1536 sur 1536 ; sécurité et infrastructure 123 sur 130 (7 todo maintenus) ; e2e 11 sur 11 ; 5 colonnes d'affectation protégées ; unitaires de la branche front 1543 sur 1543 ; 0 opération en production. La branche front reste séparée ; les parcours navigateur de duplication et d'annulation n'ont pas été exécutés.

| Élément | Arbitrage |
| --- | --- |
| B-02A, protection des horaires | Acceptée en local |
| B-02B, affectations hôtelières | Acceptée avec une réserve sur les changements de maison |
| Déclencheurs AFTER | Acceptés sous conditions |
| Conservation des historiques | Validée |
| Gestion multisite | Validée dans les cas testés |
| Protection des modifications de dates | Acceptée, tests complémentaires à prévoir |
| Concurrence | Politique métier acceptée |
| Intégration au manifeste | Validée |
| Retour arrière SQL | Validé |
| Proposition front e128e48c | À compléter |
| Déploiement B-02A | Bloqué |
| Déploiement B-02B | En attente de revue et d'autorisation |
| Lancement P0-B-11 | GO |

La conversion des deux todo en vrais tests réussis est justifiée. La régression de duplication est un nouveau défaut bloquant pour la mise en production ; elle reste explicitement visible au backlog.

### 2. Revue technique des gardes serveur

**2.1 B-02A, horaires.** Principes validés : la distinction entre une nouvelle affectation et une correction historique évite de rendre le planning inutilisable au départ d'un salarié ; les horaires futurs d'une personne sortie sont un besoin opérationnel à traiter, pas une donnée à effacer.

Réserve sur les dates et les services de nuit. La règle « futur selon l'heure de début » ferme le contournement initial ; scénarios à garder pour la validation finale :

| Scénario | Comportement attendu |
| --- | --- |
| Horaire entièrement passé | Correction historique autorisée |
| Horaire déplacé vers demain | Nouvelle validation de l'éligibilité |
| Service de 18 h à 2 h | Passage de minuit géré correctement |
| Service en cours | Pas de transformation abusive en nouvelle affectation |
| Horaire commencé dans le passé et prolongé dans le futur | Règle métier à vérifier |
| Changement d'heure été/hiver | Comportement déterministe |
| Modification de date avec pointage enregistré | Cohérence historique préservée |

Europe/Zurich convient au premier marché ; il devra devenir paramétrable par établissement à l'international. Pas demandé maintenant.

**2.2 B-02B, hôtel.** L'absence de restriction arbitraire par métier est validée (une réceptionniste peut aider à remettre une chambre en état dans un petit hôtel ; important pour Skills Graph et Samper Rescue). Question non couverte : que se passe-t-il si l'établissement d'une ligne change alors que la personne affectée reste la même ? Les quatre déclencheurs ne surveillent que leur colonne d'affectation. À vérifier : la maison de chaque objet est-elle immuable ; un changement de maison est-il possible par API, RPC ou rôle de service ; d'autres contraintes couvrent-elles déjà ce cas ; sinon ajouter `etablissement_id` aux colonnes surveillées. Hypothèse de contournement à vérifier, pas une faille confirmée.

**2.3 AFTER plutôt que BEFORE.** Validé pour ce lot (refus RLS préservés, état d'un profil non révélé à qui n'a pas accès à la maison), mais pas érigé en règle générale.

| Aspect | Évaluation |
| --- | --- |
| Préservation des refus RLS | Favorable |
| Lecture de la ligne finale | Favorable |
| Annulation transactionnelle de l'écriture refusée | Favorable |
| Interactions avec les autres déclencheurs | À vérifier |
| Effets secondaires externes | À examiner |
| Coût sur les insertions groupées | À mesurer plus tard |
| Contournement par `session_replication_role` | Exception à documenter |

Les migrations doivent vérifier que les déclencheurs qui s'exécutent avant la garde ne produisent pas d'effets externes irréversibles. L'exception `vitrine.avancer()` (`replica`) reste limitée à son usage légitime ; son comportement réel avec les gardes n'est pas encore démontré.

**2.4 Concurrence.** Politique acceptée : ne pas bloquer la création d'un horaire pendant un retrait de rattachement en cours. La garantie est donc « éligibilité selon l'état observé à l'écriture », pas « aucun horaire futur ne concerne une personne sortie ». Acceptable si ces horaires restent conservés et détectables ; Zero Admin les identifiera et Rescue proposera leur couverture, plus tard.

### 3. Proposition front : le problème majeur reste à corriger

**3.1 Analyse de e128e48c.**

| Modification | Arbitrage |
| --- | --- |
| Filtrer les personnes sorties de l'équipe | Validé |
| Ne pas recopier leurs horaires | Validé |
| Préserver leurs horaires dans la semaine cible | Validé |
| Afficher le nombre d'horaires écartés | Validé |
| Rechercher une semaine source exploitable | Validé |
| Liste vide traitée comme absence de filtre | Refusé |
| Suppression suivie d'une insertion séparée | Insuffisant |

Même avec une liste correcte à l'ouverture de la fenêtre, avant l'enregistrement : un collaborateur peut être désactivé par un autre gestionnaire, changer de maison, le réseau peut couper, un autre responsable peut modifier la semaine cible, une contrainte SQL peut refuser un horaire, une restauration peut échouer. Le front ne peut pas garantir que ces conditions restent identiques.

**3.2 Risque résiduel** (simulation hypothétique : semaine cible de 60 horaires, mode Remplacer, suppression, insertion refusée parce qu'un collaborateur a été désactivé entre-temps, restauration refusée aussi, perte de tout ou partie du planning cible). Une duplication ne doit jamais pouvoir vider accidentellement une semaine de travail.

**3.3 Architecture retenue : P0-B-22 « Atomic Planning Duplication & Undo »**, classé B1, prérequis au déploiement de B-02A. Une seule opération serveur indivisible : vérifier les permissions, relire les collaborateurs éligibles, vérifier l'état de la semaine cible, contrôler les horaires protégés, supprimer et recréer dans la même transaction, enregistrer le résultat ; COMMIT ou ROLLBACK sans modification partielle. Une RPC PostgreSQL transactionnelle est à étudier en priorité, sans préjuger de l'implémentation. La prévisualisation front reste utile ; les décisions définitives se prennent côté serveur.

| Fonction | Exigence |
| --- | --- |
| Reprendre une semaine | Ignorer les non éligibles, avec résumé |
| Copier sur la suivante | Préserver les règles du planning |
| Remplacer | Tout réussir ou ne rien modifier |
| Annuler | Vérifier les changements intervenus depuis l'opération |
| Échec réseau | Éviter toute duplication involontaire |
| Double clic | Une seule opération effective |
| Modification concurrente | Détecter le conflit |
| Horaires pointés | Jamais supprimés par duplication |
| Permissions | Vérifiées côté serveur à l'exécution |

Annuler une duplication faite hier ne doit pas écraser les modifications légitimes faites aujourd'hui par un autre responsable : identification des opérations et contrôle de version, ou équivalent. Ce moteur servira ensuite AutoPilot, Rescue et la génération automatique des plannings.

**3.4 Filtre front.** `if (!liste.length) return null;` est refusé pour une opération potentiellement destructive :

| État de la liste | Comportement attendu |
| --- | --- |
| En cours de chargement | Duplication désactivée |
| Échec de récupération | Duplication désactivée |
| Périmée | Actualisation nécessaire |
| Valide mais vide | Aucun collaborateur éligible |
| Valide avec des collaborateurs | Prévisualisation autorisée |

À vérifier aussi : `getDemoData()?.utilisateurs` est-il une source actualisée des profils, et pas une liste partielle ou un instantané non réactif ; `u.actif !== false` (une valeur absente compte comme active) correspond-il exactement à la règle SQL. La branche front est acceptée comme base de travail, pas comme correctif définitif.

### 4. Les six décisions de la section 16

| N° | Sujet | Décision architecturale | Jérémy |
| --- | --- | --- | --- |
| 01 | Proposition front | À compléter par P0-B-22 | Autoriser intégration et déploiement |
| 02 | Application des migrations | B-02A bloquée ; B-02B dissociable | Choisir et autoriser les créneaux |
| 03 | Horaire passé oublié | Refus conservé provisoirement, sans réactiver le compte | Valider le processus administratif |
| 04 | Messages hôteliers | Correctif ciblé accepté | Autoriser intégration |
| 05 | Traductions | Obligatoires dans les cinq langues | Validation habituelle |
| 06 | Absences d'un compte désactivé | Règles métier à préciser, ticket ciblé | Valider les habilitations RH |

- **D01** : oui sur le principe du filtrage, non sur le correctif actuel comme seule protection. Garder `hi-p0b-02-planning-front` et e128e48c, ne pas fusionner. P0-B-22 reprend ces améliorations et traite atomicité, erreurs réseau, concurrence et annulation.
- **D02** : aucune date. B-02A : P0-B-22 terminé, anciens clients maîtrisés, tests navigateur réussis. B-02B : vérification des changements de maison, parité, non-régression. Attendre quelques jours n'est pas une garantie que tous les appareils ont le nouveau bundle ; prévoir une stratégie de compatibilité ou de mise à jour obligatoire des anciens clients pour les opérations sensibles, et neutraliser ou rendre sûrs côté serveur les anciens chemins destructifs avant d'activer la garde. Si cela demande E3, l'avancer pour B-02A sans bloquer le reste. Toute mise en production reste soumise à l'accord écrit de Jérémy.
- **D03** : pas de réactivation temporaire du compte (elle rétablirait sessions, permissions et code de pointage, contre P0-B-20). Refus maintenu ; évolution future : régularisation administrative des historiques RH, sans réactiver aucun accès, avec habilitation spécifique, historique des corrections et rattachements datés de B3 (maquette fonctionnelle : ancien salarié de Maison Alpha, compte désactivé, date du travail, durée à régulariser, motif).
- **D04** : validé ; des messages qui disent quoi faire. Proposés : « Ce collaborateur n'est plus actif. Choisissez une autre personne. » ; « Cette personne n'est pas rattachée à cet établissement. » ; « L'équipe a changé depuis votre dernière actualisation. » ; « Cette affectation n'a pas été enregistrée. Vérifiez les données actualisées. » Textes à adapter aux conventions existantes ; peut rejoindre un petit lot transversal de messages métier avec celui de P0-B-01 ; pas dans P0-B-11.
- **D05** : obligatoire : les nouveaux messages entrent dans les cinq glossaires avant mise en ligne ; une erreur prévisible ne dépend pas d'une traduction IA à l'exécution.
- **D06** : ne pas reproduire la garde des horaires sur `absences`. Politique cible : ancien salarié qui crée une absence, refus ; gestionnaire qui enregistre une absence historique justifiée, autorisé selon habilitation ; absence future d'un salarié sorti, à examiner et régulariser ; correction d'une absence historique, selon permissions ; suppression automatique au départ, interdite ; motif confidentiel, accès RH spécifique. Rattacher le sujet à P0-B-03, P0-B-20 et à la régularisation historique de B3.

### 5. GO pour P0-B-11, sécurité documentaire

P0-B-11 est indépendant de la duplication du planning. Le défaut reproduit (un serveur remplace un document auquel il a accès, un cuisinier le supprime) impose de dissocier la visibilité d'un document du droit de le modifier ou de le supprimer.

- **Cible fonctionnelle** : pas de règle rigide fondée sur les intitulés de poste ; un restaurateur doit pouvoir déléguer la gestion documentaire (maquette conceptuelle d'un écran de permissions documentaires par personne, non appliquée). Pour ce lot : réutiliser les permissions personnalisées et les fonctions d'autorisation existantes, sans construire de nouveau système.
- **Catégories** : documents généraux (droits du module Documents) ; pièces d'achat (Inventaire, Achats, Comptabilité) ; documents réservés à la direction (droits du module et visibilité du dossier) ; photos de recettes (politiques des recettes) ; HACCP (permissions opérationnelles) ; messages vocaux (expéditeur et participants) ; médias du site (permissions du site). Les documents RH confidentiels auront leurs protections plus tard. Ne pas modifier inutilement les autres buckets.
- **Pièces d'achat** : le préfixe `achats/` ne donne aucun droit à lui seul. Vérifier côté serveur : établissement, permission métier, rattachement à une pièce ou une opération d'achat légitime, chemin conforme au rattachement, état du document (restrictions comptables). Examiner l'ordre actuel : si la pièce est téléversée avant son enregistrement métier, une règle exigeant l'enregistrement casserait le parcours ; identifier ce fonctionnement avant de proposer les policies, et présenter une solution ciblée plutôt qu'une exception trop permissive.

### 6. Matrice de tests P0-B-11

| Scénario | Résultat attendu |
| --- | --- |
| Employé consultant un document autorisé | Autorisé |
| Employé sans droit remplaçant ce document | Refusé |
| Employé sans droit supprimant ce document | Refusé |
| Gestionnaire Documents habilité | Autorisé selon visibilité |
| Droit personnalisé accordé à un chef | Respecté |
| Droit personnalisé retiré à un gestionnaire | Respecté |
| Document d'une autre maison | Refusé |
| Document réservé à la direction | Visibilité respectée |
| Compte désactivé | Accès opérationnels refusés |
| Anonyme | Aucun accès privé |
| Remplacement par upsert | Même contrôle d'écriture |
| Déplacement entre dossiers | Contrôle de la source et de la destination |
| Déplacement entre établissements | Refusé hors procédure autorisée |
| Modification des métadonnées SQL | Contrôle métier |
| Suppression de la ligne documents | Contrôle métier |
| Suppression de l'objet Storage | Contrôle métier |
| Pièce d'achat légitime | Parcours préservé |
| Pièce d'achat sans rattachement valide | Refus selon le parcours retenu |
| Manipulation du préfixe `achats/` | Aucun privilège supplémentaire |
| Lien signé | Comportement et limites documentés |
| Échec pendant un remplacement | Ancien document préservé autant que possible |

Distinguer les autorisations de `public.documents` et de `storage.objects` : une policy stricte sur l'une ne compense pas une policy permissive sur l'autre. Atomicité documentaire : vérifier les séquences de remplacement et de suppression existantes ; une perte de données potentielle est documentée comme condition de déploiement.

---

## Partie 2 : prompt officiel pour le Lead Software Engineer

**1. Validation P0-B-02.** Travaux locaux de B-02A et B-02B acceptés dans le périmètre testé : protection serveur des nouvelles affectations, refus des affectations inter-établissements et des nouvelles affectations de comptes désactivés, corrections historiques préservées, horaires futurs obsolètes conservés, multisite, rôles hôteliers, déclencheurs AFTER pour ce lot, fonctions internes non exposées en RPC, migrations au manifeste, retour arrière local ; 1536 unitaires, 123 tests de sécurité et infrastructure, 7 todo maintenus, 11 e2e. Validation locale uniquement, aucune mise en production autorisée.

**2. Réserves B-02A et B-02B.** Documenter les scénarios : services de nuit et passage de minuit ; horaires en cours et prolongation vers le futur ; changements d'heure ; modification de dates d'horaires déjà pointés ; changement de maison d'une ligne hôtelière à personne identique ; interactions avec les autres déclencheurs AFTER ; effets secondaires externes ; exception `vitrine.avancer` (`replica`). Vérifier si l'établissement des lignes hôtelières est immuable ; sinon, que les protections couvrent `etablissement_id`. Concurrence acceptée : ne pas présenter la garde comme garantissant l'absence absolue d'horaires obsolètes.

**3. Arbitrages section 16.** D01 : e128e48c base de travail, insuffisante comme correctif définitif, branche séparée conservée. D02 : aucune application de B-02A avant duplication atomique, anciens clients vérifiés, tests navigateur et autorisation de Jérémy ; B-02B validable à part. D03 : refus maintenu, pas de réactivation temporaire, future régularisation administrative avec rattachements historiques et habilitation. D04 : messages hôteliers dans un lot front ciblé. D05 : cinq glossaires, pas de traduction IA à l'exécution pour des erreurs prévisibles. D06 : pas de règle des horaires sur les absences ; création par le salarié distincte de la gestion administrative ; arbitrages reportés à P0-B-03, P0-B-20 et B3.

**4. Nouveau ticket P0-B-22 « Atomic Planning Duplication & Undo »**, B1, bloquant pour la mise en production de B-02A. Opération transactionnelle côté serveur (par exemple une RPC adaptée à l'architecture réelle) : permissions vérifiées côté serveur, collaborateurs éligibles relus, semaine cible validée, horaires pointés préservés, modifications concurrentes contrôlées, suppression et insertion atomiques, idempotence, annulation contrôlée sans écraser les modifications ultérieures, échecs réseau gérés, tests navigateur de duplication et d'annulation. Une liste de collaborateurs vide, absente, périmée ou en erreur ne désactive jamais silencieusement le filtrage. Vérifier la provenance et la fraîcheur de `getDemoData().utilisateurs` et la correspondance exacte de la règle `actif` avec le serveur. Stratégie explicite pour les anciens bundles. Ne pas implémenter P0-B-22 dans P0-B-11. Ajouter au backlog B3 la régularisation historique des anciens collaborateurs, sans réactivation de leur accès.

**5. GO architectural P0-B-11 « Document Access Integrity ».** Partir de `hi-p0b-02`. Ne pas fusionner `hi-p0b-02-planning-front`. Mission : corriger les permissions excessives de modification et de suppression des documents existants, sans casser les pièces d'achat ni les autres usages légitimes.

**6. Inventaire obligatoire.** Policies `documents_storage_insert`, `documents_storage_update`, `documents_storage_delete` et de lecture du bucket `documents` ; policies INSERT, UPDATE, DELETE de `public.documents` ; visibilité des dossiers et documents ; fonctions d'autorisation existantes ; droits personnalisés par utilisateur ; `canManageModule` et `user_peut_gerer` ; écran Documents et chemins de `legacySupabase.js` ; `uploadAchatsPieces` et `removeAchatsPieces` ; remplacement, upsert, déplacement, suppression ; usages légitimes du rôle de service ; fonctions SECURITY DEFINER qui touchent ces objets ; liens signés et leur durée ; autres buckets, seulement pour vérifier qu'ils ne sont pas affectés. Identifier les modules et rôles autorisés aujourd'hui. Distinguer contrôle de l'établissement, visibilité et droit d'écriture.

**7. Règles métier.** Lire ne donne pas le droit de modifier ou de supprimer. Réutiliser les permissions métier existantes, pas de système de rôles parallèle. Respecter les droits personnalisés. Une personne habilitée explicitement peut agir ; une personne sans droit est refusée côté serveur, même si elle connaît le chemin ou appelle l'API. Ne pas élargir les droits des consultants ; risques transversaux suivis dans P0-B-17. Aucun nouveau module de documents RH.

**8. Pièces d'achat.** Aucune exception générale fondée sur `achats/`. Examiner les droits réels d'Inventaire, Achats et Comptabilité. Vérifier établissement, permission métier, rattachement, chemin, état de l'opération, ordre de création du fichier et de l'enregistrement. Préserver les parcours légitimes. Si une règle de rattachement stricte casse le parcours, présenter le cas et une correction ciblée avant toute modification non coordonnée du front. Ne pas inventer de permissions comptables absentes de l'application.

**9. Migration.** Ciblée, compatible avec l'application actuelle. Corriger ensemble les policies de `public.documents` et de `storage.objects`. Vérifier UPDATE, DELETE, INSERT si pertinent, upsert, déplacements, remplacements ; USING et WITH CHECK, les autres policies applicables et les droits effectifs cumulés. Ne pas ajouter une policy restrictive en laissant une policy permissive autoriser la même opération. Références SQL qualifiées ; `search_path` maîtrisé pour toute fonction auxiliaire. Ne modifier ni les buckets publics ni les autres catégories sans justification. Aucune suppression de données. Retour arrière exact.

**10. Tests obligatoires.** Reproduire le défaut avant correction. Tester : lecture autorisée ; remplacement et suppression non autorisés ; gestionnaire habilité ; permission personnalisée accordée, puis retirée ; autre établissement ; dossier direction ; compte désactivé avec session existante ; anonyme ; upsert ; déplacement (source et destination) ; modification et suppression de la ligne `documents` ; suppression du fichier Storage ; pièce d'achat légitime ; manipulation du chemin `achats/` ; rôle de service et fonctions privilégiées ; liens signés existants ; échec de remplacement et préservation des données. Vérifier l'état réel de la table et du fichier après chaque refus. Tester séparément les autorisations métier et celles du stockage. Examiner les opérations en plusieurs requêtes qui peuvent laisser un fichier orphelin, une référence invalide ou perdre un document ; un problème structurel se documente avec un test et une condition de déploiement, sans élargir le lot.

**11. Samper Schema Sync.** Migration au manifeste avec `production.statut = non-appliquee`. Snapshot initial immuable. Définitions effectives des policies vérifiées après reconstruction. Distinguer corrections locales et relevé indépendant de la production. Ne pas modifier le fichier de référence du stockage pour faire passer une comparaison. Déclarer les écarts locaux attendus et leurs preuves.

**12. Batterie de non-régression.** `npm run lint`, `test:unit`, `test:rls`, `test:e2e`, `build`, `db:synchroniser:plan`, `db:comparer-schema`, `db:reproductibilite`, tests Storage, tests de retour arrière. Référence `hi-p0b-02` : 1536 unitaires, 123 réussis et 7 todo en sécurité, 11 e2e. Le todo documentaire ne devient un vrai test réussi qu'après correction effective ; les autres todo restent visibles. Toute nouvelle anomalie se documente à part, dont les conditions de déploiement de P0-B-22.

**13. Contraintes.** Aucune lecture distante sans autorisation applicable. Aucune écriture ni expérimentation en production. Aucun push, aucune fusion, aucun déploiement, aucune modification Vercel. Aucun service payant, aucune donnée réelle, aucun secret exposé, aucun effacement d'historique. Aucun changement non coordonné du module Comptabilité. Aucun développement de P0-B-22 dans ce lot. Aucune refonte globale des permissions. Aucune suppression artificielle de tests.

**14. Livrable.** `docs/human-intelligence/P0-B-11-LIVRAISON-<date>.md` : inventaire des usages du bucket `documents` ; matrice effective des permissions avant et après ; droits personnalisés ; parcours des pièces d'achat ; policies et migration exactes ; résultats avant et après ; tests de remplacement et de suppression ; tests non exécutés ; risques résiduels ; compatibilité front ; état du manifeste ; diff Git ; retour arrière ; prérequis de mise en production ; décisions en attente de Jérémy ; GO ou NO-GO proposé pour P0-B-03.

GO architectural pour P0-B-11, exclusivement dans la sandbox locale et dans les limites de l'autorisation accordée par Jérémy.

---

## Partie 3 : backlog et décision finale

| Ticket | Sujet | Priorité | État |
| --- | --- | --- | --- |
| P0-B-01 | Conservation des historiques | P0 | Accepté localement |
| P0-B-02 | Intégrité des affectations | P0 | Accepté sous réserves |
| P0-B-11 | Permissions documentaires | P0 | GO |
| P0-B-03 | Confidentialité des absences | P0 | Suivant |
| P0-B-04 | Fonctions publiques | P0 | Planifié |
| P0-B-13 | Permissions pg_net | P0 | Solution fournisseur attendue |
| P0-B-17 | Accès transversaux consultant | P0 ou P1 selon exposition | À auditer |
| P0-B-20 | Sécurité des comptes désactivés | P0 | Planifié |
| P0-B-21 | Identité des exécutions SOP | P1 | B3 |
| P0-B-22 | Duplication atomique et annulation | P0 | Nouveau |
| P0-B-E3 | Tests PWA et anciens bundles | P0 pour les déploiements concernés | Planifié |

La numérotation des autres tickets reste inchangée. Graphique de l'évolution des tests de sécurité et d'infrastructure réussis : 20 (P0-A), 53 (A.1), 58 (plan B1), 78 (E1), 90 (E2), 106 (B-01), 123 (B-02), soit 103 de plus depuis P0-A, et des todo passés de 11 à 7 ; les risques P0-B-20 et P0-B-22 ne sont pas forcément dans ces sept todo, et ce graphique n'est pas une mesure de sécurité globale.

Fondations produit liées aux défauts trouvés : duplication non atomique, AutoPilot Planning Engine ; collaborateur sorti avec des services futurs, Samper Rescue ; affectations obsolètes, Zero Admin ; régularisation d'heures historiques, Time Control ; personnel polyvalent, Skills Graph ; permissions documentaires personnalisées, RH Core ; conservation des données professionnelles, Samper People ; documents confidentiels, Talent Hunter. AutoPilot ne devra jamais publier un planning par une suite de suppressions et d'insertions indépendantes : prévisualisation, validation, publication atomique, versions, annulation contrôlée.

| Action | Arbitrage |
| --- | --- |
| Accepter P0-B-02 en local | GO sous réserves |
| Conserver les déclencheurs AFTER | GO |
| Conserver la branche front séparée | GO |
| Déployer le front actuel comme solution définitive | NO-GO |
| Créer P0-B-22 | GO |
| Développer P0-B-11 | GO |
| Réactiver temporairement un ancien salarié pour saisir un historique | NO-GO |
| Appliquer B-02A en production | Bloqué |
| Préparer une livraison indépendante B-02B | GO |
| Push, fusion, Vercel et production | Attente Jérémy |

Analyse fondée sur le rapport et le diff front transmis, sans inspection directe des migrations SQL complètes, du dépôt ni des tests. Les scénarios de concurrence, de changement de maison et de services de nuit restent des risques à vérifier.

Consigne au Lead Software Engineer : poursuivre P0-B-11 en local ; inscrire P0-B-22 au backlog B1 sans interrompre les travaux documentaires.
