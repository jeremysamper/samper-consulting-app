<!-- Prompt du Product Architect (ChatGPT, conversation « Concevoir un module RH »), réponse au rapport P0-A.1-LIVRAISON-2026-12-03.md, relevé le 03.12.2026. Tirets longs remplacés par « : ». À exécuter seulement après confirmation de Jérémy dans le chat. -->

/Samper Web Builder

# SAMPER HUMAN INTELLIGENCE
## Validation P0-A.1 et ouverture contrôlée de P0-B

Le Product Architect a intégralement analysé le rapport de livraison P0-A.1 du 03.12.2026.

## 1. Validation

Les travaux locaux P0-A et P0-A.1 sont acceptés.

Sont validés sur la base du rapport :

- Environnement Supabase local.
- Schéma de référence.
- Reproductibilité.
- Personas et données synthétiques.
- Politiques Storage reconstituées.
- Simulacre HTTP et journal local.
- Liste blanche pg_net.
- Tests déterministes.
- 1536 tests unitaires réussis.
- 53 tests de sécurité et infrastructure réussis, 2 TODO connus.
- 9 parcours E2E réussis, aucun ignoré.
- Gouvernance commune rédigée.

Ne pas ouvrir un nouveau chantier d'infrastructure P0-A.2.

Les réserves restantes sont transférées au backlog de sécurité et aux conditions de fusion.

## 2. Arbitrages du Product Architect

### Décision 01 : Vercel

Principe des diffs A et B accepté sous réserve de revue exacte.

La protection doit concerner toute l'application, pas uniquement les branches Human Intelligence.

Toute preview métier doit être interdite lorsqu'elle utilise la production ou lorsqu'aucun environnement staging isolé n'est configuré.

Une démo réellement isolée peut rester autorisée.

Prévoir une double barrière : politique de déploiement et garde de build.

Présenter les diffs exacts avant modification des réglages distants ou push.

### Décision 02 : Variables Vercel

Audit en lecture seule autorisé.

Vérifier les portées Production, Preview et Development, sans afficher les secrets.

Ne modifier aucune configuration distante.

### Décision 03 : Développement local

npm run dev et npm run dev:vite doivent devenir sûrs par défaut.

Privilégier Supabase local ou un environnement simulé explicitement choisi.

Ne pas introduire de commande dev:prod permettant le développement normal sur les données clients.

Configuration absente ou incohérente = arrêt explicite.

Les diagnostics de production restent une procédure distincte et autorisée.

### Décision 04 : Replis de production

Suppression acceptée dans un correctif ciblé.

Proposer une configuration centralisée des destinations Supabase, Storage, OAuth, Edge Functions et API.

Préserver les comportements de production nécessaires.

Vérifier les anciens bundles PWA, l'ancienne app et les autres chantiers.

Présenter le diff avant de modifier le code partagé.

### Décision 05 : cli_login_postgres

Ne pas supprimer ni modifier ce rôle en production.

Privilégier une méthode d'export future ne créant pas ou ne réactivant pas ce rôle.

Ne conserver aucun secret dans les scripts, logs ou historiques de commandes.

### Décision 06 : Barrières de sécurité

Mettre à jour les instructions obsolètes de samper-supabase-specialist.

Préparer des protections techniques contre les tests visant la production : gardes de scripts, contrôles, hooks et séparation des accès.

Ne pas considérer une instruction écrite ou un hook comme une protection suffisante à lui seul.

### Décision 07 : Gouvernance

Diffuser immédiatement les nouvelles règles aux sessions déjà ouvertes.

Ne pas attendre la fusion dans main.

Préserver le travail des autres sessions.

## 3. Organisation P0-B

Découper le backlog en trois ensembles.

### P0-B1 : Sécurité critique et intégrité

- Sécurisation des environnements et previews.
- Préservation des historiques RH lors du départ ou de la suppression d'un compte.
- Intégrité des affectations inter-établissements.
- Confidentialité des motifs d'absence.
- Séparation des permissions Storage.
- Audit des accès à net.http_post et net.http_get.
- Audit des fonctions SECURITY DEFINER accessibles anonymement.

### P0-B2 : Permissions et sécurité applicative

- Audit des fonctions SECURITY DEFINER accessibles aux comptes authentifiés.
- Permissions SOP.
- Permissions RH et documents sensibles.
- Traitement des chemins Storage invalides.
- Droits effectifs et héritages de permissions.
- Audit des différences de sécurité entre local et production.
- Protection réseau complémentaire des conteneurs.

### P0-B3 : Architecture SaaS évolutive

- Organisations.
- Rattachements aux établissements.
- Rôles par établissement.
- Collaborateurs sans compte.
- Séparation de l'identité de connexion et de l'identité RH.
- Accès consultant et support.
- Stratégie de migration progressive.
- Audit final de sécurité.

Conserver les identifiants du backlog existant et proposer une correspondance avec ces trois ensembles.

## 4. Nouveau point prioritaire : pg_net

Le relevé de production indique que net.http_post et net.http_get sont exécutables par anon et authenticated.

Ne pas supposer automatiquement qu'une faille exploitable existe.

Vérifier en local :

- Exposition effective des fonctions.
- Droits des schémas.
- Appels directs et indirects.
- Fonctions SECURITY DEFINER dépendantes.
- Restrictions de destinations.
- Usages légitimes de la caisse, réservation, QR et notifications.
- Possibilités de limitation.

Utiliser uniquement des destinations factices et des données synthétiques.

Aucune expérimentation en production.

Ne révoquer aucun droit globalement sans analyser les dépendances.

## 5. Méthode de correction

Pour chaque anomalie :

1. Reproduire localement.
2. Écrire un test révélant le défaut.
3. Identifier les dépendances.
4. Proposer la correction minimale.
5. Vérifier que le test passe après correction.
6. Tester les comportements légitimes.
7. Vérifier les non-régressions.
8. Produire le diff et le rapport.

Transformer les TODO en tests réussis lorsqu'ils sont réellement corrigés.

Aucune correction ne doit masquer ou supprimer artificiellement un test.

## 6. Coordination avec main

Le dépôt principal continue d'évoluer.

Avant toute intégration :

- Relever l'état Git.
- Identifier les commits intervenus depuis la création du worktree.
- Vérifier les fichiers partagés.
- Vérifier les nouvelles migrations.
- Préserver les travaux non suivis.
- Vérifier les conflits avec le chantier Carte QR.
- Vérifier la compatibilité du schéma local avec les migrations récentes.

Ne pas fusionner automatiquement.

Ne pas stasher, supprimer ou écraser le travail d'une autre session.

## 7. Mission immédiate

Préparer le dossier de lancement P0-B1.

Fournir :

- Le contenu exact des diffs A et B proposés pour Vercel.
- Le relevé des configurations Vercel, si accessible en lecture seule.
- La proposition de sécurisation des commandes dev.
- Le backlog P0-B reclassé.
- Les dépendances entre correctifs.
- Les fichiers et tables concernés.
- Les risques de régression.
- Les tests prévus.
- L'ordre d'implémentation recommandé.

Les reproductions et tests sur la sandbox isolée peuvent commencer.

Les modifications métier et migrations correctives doivent suivre le plan validé.

Créer :

docs/human-intelligence/P0-B1-PLAN-2026-12-03.md

## 8. Contraintes absolues

- Aucune écriture en production.
- Aucun essai en production, même annulé.
- Aucun déploiement.
- Aucun push sans autorisation.
- Aucun nouveau service payant.
- Aucun secret exposé.
- Aucune donnée réelle importée.
- Aucune révocation massive de permissions.
- Aucune suppression d'historique RH.
- Aucune modification non coordonnée d'un chantier parallèle.

Maintenir lint, tests unitaires, RLS, Storage, E2E et build.

Nous voulons maintenant avancer rapidement vers les fonctionnalités Human Intelligence, sans sacrifier la sécurité des fondations.
