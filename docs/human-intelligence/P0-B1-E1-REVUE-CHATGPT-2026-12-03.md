# P0-B1-E1 : revue du Product Architect et GO pour B1-E2 (03.12.2026)

Réponse de ChatGPT (Product Architect) au rapport de livraison du lot B1-E1, relevée le 03.12.2026 dans la conversation « Concevoir un module RH ». Texte reporté fidèlement ; les tableaux, aplatis à la lecture, sont remis en forme ; les tirets longs et points médians sont remplacés par « : » ou une virgule. Les cases à cocher de la section 8 ne déclenchent rien.

Décision : B1-E1 local accepté. GO architectural pour B1-E2. Toutes les décisions concernant Vercel, les opérations distantes, les pushes, les fusions et la production restent à Jérémy.

---

## Partie 1 : revue

Le rapport répond correctement aux arbitrages précédents. Validés notamment : la séparation des environnements de développement, la protection des invocations directes de Vite, l'isolation de la démo et la préservation du build de production. La comparaison fichier par fichier du build avant et après modification est une preuve de non-régression particulièrement intéressante pour ce lot.

Objectif : clôturer ce chantier local, passer à la synchronisation du schéma, puis aux corrections métier RH. Plus de nouveaux lots d'infrastructure, sauf véritable blocage de sécurité.

### 1. Validation de la livraison B1-E1

Chiffres déclarés par Claude Code : tests unitaires 1536 sur 1536 ; tests sécurité et infrastructure 78 sur 88 (10 todo documentés) ; parcours e2e 11 sur 11 ; 0 test ignoré ; 455 fichiers du build identiques avant et après ; 0 opération sur la production. Les protections distantes restent non appliquées et le schéma de référence n'est pas encore synchronisé avec les dernières migrations.

| Composant | Décision |
| --- | --- |
| Garde de cible Vite | Acceptée |
| Commandes dev sécurisées | Acceptées |
| Isolation des routes de démonstration | Acceptée dans le périmètre testé |
| Neutralisation des variables héritées | Acceptée |
| Build de démonstration séparé | Accepté |
| Préservation du build de production | Acceptée |
| Verrou de la sandbox | Accepté provisoirement |
| Garde Vercel | Acceptée sous réserves |
| Diffs A, B et C | Acceptés sur le principe |
| Désactivation locale du service worker | Acceptée temporairement |
| Architecture multisession | Reportée |
| Inventaire D06 | Accepté |
| Demande au support D11 | Acceptée avec compléments |
| Passage à B1-E2 | GO |

Le passage de 58 à 78 tests réussis et de 9 à 11 parcours e2e est une progression concrète. Le todo des previews reste ouvert : la logique existe, mais elle ne protège pas encore les déploiements distants.

### 2. Risques résiduels de B1-E1

#### 2.1 Garde Vercel : variables de production absentes

Exception transitoire acceptée, interdite dans l'architecture définitive. Sans le relevé Vercel, un refus bloquerait des déploiements légitimes ; l'objectif reste une configuration explicite, sans repli silencieux.

| Situation | Maintenant | Cible définitive |
| --- | --- | --- |
| Production, variables cohérentes | Autorisée | Autorisée |
| Production, variables absentes | Tolérée temporairement | Refusée |
| Production, variables incohérentes | Refusée | Refusée |
| Preview métier sans staging | Refus prévu | Refus effectif |
| Preview isolée de démonstration | Non activée | Autorisée après validation |
| Clé secrète exposée au frontend | Refusée | Refusée |

Réserves : une URL de production et une clé publique doivent être vérifiées comme appartenant à une configuration cohérente (une clé publique opaque ne permet pas toujours d'identifier son projet localement) ; la détection de certains formats de clés secrètes n'est pas un détecteur universel. La protection doit combiner une liste explicite des configurations autorisées, la validation des destinations et les contrôles de secrets.

À Jérémy : relevé Vercel, variables attendues, autorisation des trois barrières.

#### 2.2 Service worker et hors-ligne (E3)

Report accepté ; le sujet devient un prérequis avant les développements RH qui dépendent du hors-ligne (pointage malgré une connexion instable, planning synchronisé consultable, reprise des événements en attente, doublons, mise à jour des consignes, révocation des accès après un départ). Prévoir plus tard une commande dédiée, par exemple `preview:localdb` : vrai build de l'application, service worker actif, connecté exclusivement à Supabase local. Essais à couvrir : coupures réseau, reprise de pointages, doubles soumissions, changements de permissions, mises à jour du service worker. Non requis pour B1-E2 ; à inscrire au backlog comme prérequis du futur lot Time Control et des modifications sensibles de la PWA.

#### 2.3 Verrou de la base locale

Accepté comme coordination provisoire. Limites relevées :

| Limite | Risque |
| --- | --- |
| Deux sessions dans le même dossier sont assimilées | Interférence entre sessions |
| Les tests vérifient le verrou sans le prendre | Réinitialisation possible pendant un test |
| Le verrou peut expirer pendant une opération | Reprise prématurée par une autre session |

Pour B1-E2, une règle de plus : réserver automatiquement la sandbox pendant toute la séquence de synchronisation, de réinitialisation et de validation. Aucun autre chantier ne doit pouvoir réinitialiser la base entre l'application des migrations et la vérification. À terme : identité de session distincte du chemin du dossier, acquisition atomique.

#### 2.4 Architecture multisession

Orientation future acceptée. L'estimation de saturation au-delà de deux ou trois piles n'est pas retenue : avec 61,6 Go de mémoire relevés en P0-A, elle se mesure (Docker, WSL, navigateurs et sessions peuvent aussi limiter). Mesurer une pile, puis deux quand le besoin viendra. Aucun développement multisession dans B1-E2.

### 3. D06 : gouvernance et skills

Inventaire validé intégralement.

| Source | Priorité | Action |
| --- | --- | --- |
| samper-supabase-specialist/SKILL.md | P0 | Supprimer les procédures actives d'essai en production |
| agents/rls-reviewer.md | P0 | Imposer une cible locale vérifiée |
| CLAUDE.md | P0 | Actualiser la politique de développement |
| gouvernance-sessions.md | P0 | Diffuser à toutes les sessions |
| Chantier devis de groupes | P0 | Informer immédiatement sa session |
| Mémoire des anciennes procédures | P1 | Maintenir les avertissements explicites |
| Documents historiques | P2 | Conserver comme historique, sans réactivation |

Ne pas effacer l'historique : les comptes rendus restent fidèles aux faits ; une ancienne recette ne doit plus pouvoir passer pour une instruction active.

Règle permanente pour les agents SQL : avant de préparer ou d'examiner une migration, identifier la cible réelle de la connexion, la nature des opérations, les privilèges effectifs, les effets secondaires possibles, la stratégie de retour arrière, les preuves obtenues hors production et l'autorisation nécessaire avant exécution distante. Cible ambiguë : l'opération s'arrête.

À Jérémy : autoriser la modification des skills installés et la diffusion des règles aux autres sessions.

### 4. D11 : demande au support Supabase

Brouillon validé, report de L1 maintenu. Quatre questions à ajouter au ticket (texte intégré dans `P0-B1-SUITES-D06-D11-2026-12-03.md`, section 2).

| Action | Statut |
| --- | --- |
| Envoyer la demande au support | Attente Jérémy |
| Maintenir les tests de garde locaux | GO |
| Vérifier les nouveaux chemins d'accès à `net` | GO |
| Révoquer directement les droits en production | NO-GO |
| Installer L1 sur la file de production | NO-GO actuellement |
| Retirer les deux todo | NO-GO |
| Examiner une solution officielle après réponse | GO |

Dossier traité à part du métier RH : tant que le risque reste latent, surveillé et accepté explicitement, il n'immobilise pas le projet. Un chemin d'exploitation effectif découvert ferait remonter sa priorité.

### 5. B1-E2 : Samper Schema Sync

Prochain chantier. But : une méthode durable pour que chaque fonctionnalité future se développe sur une référence fiable, pas seulement appliquer cinq migrations.

Architecture retenue, de bas en haut : snapshot de référence immuable (02.12.2026, nettoyé, aucune donnée réelle) ; manifeste des migrations approuvées (ordre, SHA-256, dépendances, statut) ; reconstruction locale contrôlée (migrations applicatives inspectées) ; protections propres à la sandbox (stockage, réseau, simulacres, identité locale) ; données synthétiques et personas (fixtures déterministes) ; validation de la référence actualisée (comparaison indépendante, RLS, e2e, build).

#### 5.1 Manifeste versionné

Fichier validé : `devenv/supabase/manifeste-reference.json`. Structure conceptuelle recommandée (noms et empreintes réels à renseigner depuis le dépôt) :

```json
{
  "manifestVersion": 1,
  "snapshot": { "date": "2026-12-02", "gitCommit": null, "file": null, "sha256": null },
  "target": { "gitCommit": null, "productionVerification": "pending", "lastVerifiedAt": null },
  "migrations": [],
  "extensions": {
    "pg_net": { "production": "0.20.0", "local": "0.20.4", "status": "known-difference", "ticket": "P0-B-18" }
  },
  "sandboxOverlays": [],
  "knownDifferences": [],
  "excludedMigrations": []
}
```

Chaque migration : chemin, empreinte, dépendances, statut d'inspection, adaptations locales. Distinguer les migrations présentes dans Git, confirmées en production et appliquées seulement en local : une migration dans `main` ne prouve pas son exécution en production.

#### 5.2 Les cinq migrations identifiées

| Migration | Domaine | Vigilance |
| --- | --- | --- |
| 20261202_caisse_servi_at | Caisse / KDS | Horodatages et état du service |
| 20261202_carte_qr_tables | Carte QR | Tables, relations et politiques RLS |
| 20261202b_carte_qr_service | Service en salle | Fonctions publiques |
| 20261203_caisse_formation | Caisse | Isolation du mode formation |
| 20261203_carte_qr_langues_stats | Carte QR | Fonctions publiques et statistiques |

Vérifier si le dépôt a évolué depuis. Aucune application aveugle sur la sandbox.

#### 5.3 Ne pas fausser la comparaison du schéma

`db:comparer-schema` ne doit pas passer au vert parce que la référence a été régénérée depuis la base locale qu'on cherche à vérifier.

| Niveau de preuve | Ce qu'il démontre |
| --- | --- |
| Reconstruction depuis le manifeste | Reproductibilité locale |
| Comparaison entre deux reconstructions | Déterminisme |
| Comparaison avec un catalogue indépendant | Correspondance avec la cible vérifiée |
| Relevé récent de production | Correspondance avec la production au moment du relevé |

Sans autorisation d'un nouveau relevé distant, B1-E2 se termine localement et son rapport l'écrit : « parité production actualisée non vérifiée ».

#### 5.4 Préservation du snapshot initial

Le snapshot du 02.12 reste intact. Les cinq migrations entrent sous forme de séquence reproductible ; vérifier leur ordre par rapport aux protections locales (une migration applicative peut recréer des fonctions, politiques ou droits protégés par la sandbox). Les protections se vérifient après la reconstruction complète.

#### 5.5 Gestion des échecs (fermé par défaut)

| Situation | Résultat attendu |
| --- | --- |
| Migration absente du manifeste | Refus |
| Empreinte modifiée | Refus |
| Fichier `.rollback.sql` dans le manifeste d'application | Refus |
| Cible distante | Refus |
| Migration contenant une donnée réelle | Refus et revue |
| Destination externe non autorisée | Refus |
| Dépendance manquante | Refus |
| Autre session utilisant la sandbox | Refus |
| Application interrompue | Reconstruction locale contrôlée |
| Divergence de sécurité inexpliquée | Blocage des tests concernés |

Un échec ne déclenche jamais un export automatique de production ni une connexion distante de secours.

### 6. Périmètre strict de B1-E2 (sept tickets)

| Ticket | Livrable | Priorité |
| --- | --- | --- |
| E2-01 | Inventaire des migrations postérieures au snapshot | P0 |
| E2-02 | Manifeste versionné et empreintes | P0 |
| E2-03 | Inspection individuelle des migrations | P0 |
| E2-04 | Script de synchronisation locale sécurisé | P0 |
| E2-05 | Reconstruction déterministe et comparaison | P0 |
| E2-06 | Actualisation de l'inventaire SECURITY DEFINER | P0 |
| E2-07 | Rapport de livraison et documentation | P1 |

Hors lot : correction des historiques RH, refonte des permissions, nouvelles fonctionnalités. Prochain correctif métier après B1-E2 : P0-B-01, protection des historiques RH.

---

## Partie 2 : prompt officiel au Lead Software Engineer (validation B1-E1 et lancement B1-E2)

Date : 03.12.2026.

### 1. Validation B1-E1

Travaux locaux acceptés sur la base du rapport. Garde de cible, commandes dev, isolation de la démo, protections des fichiers statiques, build séparé et préservation du build de production validés dans le périmètre testé. Le todo des previews reste ouvert tant que les protections distantes ne sont pas appliquées et vérifiées. Variables absentes en production : exception transitoire ; après relevé Vercel et accord de Jérémy, configuration explicite obligatoire. Aucune opération distante autorisée par ce document.

### 2. Risques résiduels

- E3, service worker : aperçu PWA sur Supabase local reporté ; prérequis avant le pointage hors ligne et les modifications sensibles de la PWA.
- Verrou : coordination provisoire ; pour B1-E2, réserver la sandbox pendant toute la séquence d'application, de réinitialisation et de validation. Aucun reset concurrent.
- Multisession : orientation acceptée, rien de plus à ce stade ; estimations de saturation à mesurer.

### 3. D06 : gouvernance

Inventaire validé. Priorité aux instructions actives de samper-supabase-specialist, rls-reviewer et du chantier devis de groupes. Ne pas effacer les documents historiques. Toute ancienne procédure d'essai en production est désignée comme obsolète et non exécutable. Modification des skills installés et diffusion aux autres sessions sur autorisation de Jérémy.

### 4. D11 : Supabase

Brouillon accepté, avec les questions sur : la configuration de moindre privilège recommandée ; la protection des en-têtes et corps de requêtes de la file ; les procédures officielles de mise à jour et de retour arrière ; les alternatives aux secrets internes de longue durée dans les requêtes en attente. Maintenir L2 et les tests de garde. L1 reste reporté et non autorisé en production. Les deux todo restent visibles.

### 5. GO architectural B1-E2 : Samper Schema Sync

Mission : actualiser la sandbox à partir du snapshot initial et des migrations postérieures inspectées, sans reconstruire inutilement l'infrastructure.

- **E2-01 Inventaire** : relever l'état des références Git locales déjà disponibles ; identifier les migrations postérieures au snapshot ; distinguer présentes dans Git, confirmées en production, uniquement locales ; ne pas supposer qu'une migration de `main` est appliquée en production. Aucune récupération distante, fusion ou modification de branche partagée sans autorisation.
- **E2-02 Manifeste** : créer `devenv/supabase/manifeste-reference.json` avec version du format, snapshot initial (date, commit, SHA-256), commit cible, migrations ordonnées, empreintes SHA-256, dépendances, statut d'inspection, statut de vérification en production, versions des extensions, adaptations et protections locales, exclusions justifiées, écarts connus, date de dernière comparaison indépendante. Snapshot initial préservé sans modification.
- **E2-03 Inspection** : les cinq migrations et toute migration supplémentaire pertinente. Rechercher : modifications de tables et fonctions, changements RLS et droits, fonctions SECURITY DEFINER, appels HTTP et destinations externes, données réelles, secrets, dépendances, effets sur la sandbox, instructions destructives. Ne jamais rejouer automatiquement les fichiers rollback ni les migrations de correction de données réelles.
- **E2-04 Synchronisation locale** : commande `db:synchroniser` aux conventions du dépôt ; cible locale vérifiée exigée ; sandbox réservée pendant toute l'opération ; refus de toute migration non approuvée, absente du manifeste ou dont l'empreinte a changé ; mode plan (dry-run) qui inspecte la séquence sans l'exécuter ; état explicite en cas d'échec ; aucun repli vers la production.
- **E2-05 Reconstruction et comparaison** : reconstruire depuis le snapshot et le manifeste ; vérifier l'ordre des migrations applicatives et des protections locales ; préserver les politiques Storage, la liste blanche pg_net, les personas, les fixtures et les protections réseau ; deux reconstructions indépendantes ; ne pas fabriquer une preuve de parité en générant la référence depuis la base à contrôler ; distinguer reproductibilité locale et comparaison indépendante avec la production ; sans nouveau relevé distant autorisé, écrire « parité production actualisée non vérifiée ».
- **E2-06 Inventaire de sécurité** : actualiser la liste des fonctions SECURITY DEFINER accessibles à anon et authenticated ; identifier les écarts dus aux nouvelles migrations et aux versions d'extensions ; ne pas corriger les permissions métier ; ne pas réduire ni masquer les todo.
- **E2-07 Documentation et livraison** : commandes, ordre de reconstruction, limites, adaptations, procédure d'ajout d'une future migration au manifeste.

### 6. Tests obligatoires

`npm run lint`, `npm run test:unit`, `npm run test:rls`, `npm run test:e2e`, `npm run build` ; tests Storage ; tests de garde Vite et preview ; tests du simulacre ; reproductibilité ; comparaison de schéma ; refus d'une empreinte incorrecte, d'une cible distante, d'une migration hors manifeste, d'un fichier rollback, d'un reset concurrent ; maintien des protections après reconstruction. Préserver la base de 1536 unitaires, 78 tests sécurité et infrastructure réussis, 11 parcours e2e et 10 todo, sauf évolution justifiée. L'application des migrations n'est pas une correction des anomalies.

### 7. Contraintes absolues

Aucune écriture en production. Aucun essai en production. Aucun push, fusion ou déploiement. Aucune modification Vercel. Aucun nouveau relevé distant sans accord de Jérémy. Aucun export automatique de production. Aucun nouveau service payant. Aucune donnée personnelle réelle. Aucune modification non coordonnée d'un autre chantier. Aucune implémentation métier RH dans B1-E2.

### 8. Livrable

`docs/human-intelligence/P0-B1-E2-LIVRAISON-<date>.md` : snapshot initial et commit cible ; inventaire des migrations ; manifeste et empreintes ; résultats d'inspection ; migrations réellement appliquées en local ; écarts connus ; protections préservées ; résultats exacts des tests ; état de la comparaison indépendante ; inventaire SECURITY DEFINER actualisé ; diff Git ; risques résiduels ; décisions en attente de Jérémy ; proposition de GO / NO-GO pour P0-B-01.

### 9. Suite

Après B1-E2 : préparer P0-B-01, protection des historiques RH lors du départ et de la suppression des comptes. Pas de nouveau lot d'infrastructure sans blocage concret. GO architectural B1-E2, exclusivement dans les limites de l'autorisation locale accordée par Jérémy.

---

## Partie 3 : registre des décisions du fondateur, feuille de route, conclusion

### Décisions à transmettre à Jérémy (15)

- Vercel : relevé en lecture seule des paramètres et variables ; activation de la barrière Ignored Build Step ; validation des diffs A, B et C ; protection ou retrait des anciennes previews ; variables de production obligatoires après vérification.
- Git : push de la branche de validation ; fusion des protections dans `main`.
- Gouvernance : modification de `CLAUDE.md` ; correction des skills et agents SQL ; diffusion des règles aux sessions ouvertes.
- Supabase : envoi du ticket au support pg_net ; acceptation temporaire documentée du risque pg_net ; nouveau relevé de catalogue ou export si nécessaire.
- RH : comptages agrégés des consultants et affectations ; politique de conservation des historiques et accès RH.

### Feuille de route

| Étape | Contenu | État |
| --- | --- | --- |
| P0 | Audit et architecture | Validé localement |
| P0-A | Infrastructure locale | Validé localement |
| P0-A.1 | Sandbox Hardening | Validé localement |
| B1-E1 | Protections du développement local | Validé localement |
| B1-E2 | Samper Schema Sync | Prochain lot |
| B1-01 | Protection des historiques RH | Planifié |
| B1-02 | Intégrité des affectations | Planifié |
| B1-11 | Sécurité des documents | Planifié |
| B1-03 | Confidentialité des absences | Planifié |
| B1-04 | Sécurité des fonctions publiques | Planifié |
| P0-B2 | Permissions applicatives | Planifié |
| P0-B3 | Architecture SaaS évolutive | Planifié |
| P1 | RH Core et Skills Graph | Planifié |
| P2 | Zero Admin, AutoPilot et Rescue | Planifié |
| P3 | Talent Hunter | Planifié |
| P4 | Kitchen DNA, Academy et Companion | Planifié |
| P5 | Pilote et commercialisation | Planifié |

Les validations locales ne signifient ni intégration dans `main` ni déploiement en production. Les protections Vercel et le dossier pg_net restent ouverts en parallèle.

### Conclusion du Product Architect

Travaux B1-E1 validés, lancement immédiat de B1-E2 recommandé dans la sandbox locale. Modifications principales : snapshot initial immuable, comparaison indépendante du schéma, base réservée pendant toute la synchronisation, distinction entre migrations versionnées et migrations effectivement déployées. Multisession et aperçu PWA complet reportés jusqu'à ce que le métier en ait besoin. Le Product Architect n'a inspecté ni les commits ni les scripts et n'a pas exécuté les tests : la validation repose sur le rapport. La parité avec la production actuelle et la sécurité des déploiements Vercel restent non vérifiées.
