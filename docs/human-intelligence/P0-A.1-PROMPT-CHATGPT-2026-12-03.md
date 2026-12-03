<!-- Prompt du Product Architect (ChatGPT, conversation « Concevoir un module RH »), réponse au rapport P0-A-LIVRAISON-2026-12-03.md, relevé le 03.12.2026. À exécuter seulement après confirmation de Jérémy dans le chat. -->

# SAMPER HUMAN INTELLIGENCE
## Validation de livraison P0-A et lancement P0-A.1

Le Product Architect a intégralement analysé le rapport P0-A-LIVRAISON-2026-12-03.md.

Le travail réalisé est validé sur le principe. L'environnement Supabase local, le worktree indépendant, la préservation des migrations, les données synthétiques, les personas, les gardes et les résultats des tests constituent une fondation satisfaisante.

La clôture définitive de P0-A reste conditionnée à un complément limité nommé P0-A.1 : Sandbox Hardening.

## TICKET P0-A.1-01 : Storage Security

- Reconstituer les politiques Storage depuis les migrations existantes, dans leur état effectif.
- Préserver les noms et la visibilité des buckets.
- Tester lecture, création, modification, suppression et téléchargement.
- Tester les accès inter-établissements, anonymes, comptes désactivés et rôles non autorisés.
- Tester les URL signées, leur expiration et les manipulations de chemins.
- Documenter les éventuelles divergences entre les politiques reconstituées et la production.
- Ne pas corriger silencieusement les anomalies métier : créer des tickets P0-B.

## TICKET P0-A.1-02 : Mock Services

- Créer un serveur Node.js minimal pour les notifications et SMS simulés.
- Utiliser le port 54399 déjà réservé, avec une exposition réseau strictement limitée.
- Journaliser les événements dans un format JSON exploitable.
- Ne jamais retransmettre les requêtes ni contacter un fournisseur réel.
- Ne stocker aucun secret ou donnée personnelle réelle.
- Prévoir démarrage, arrêt et nettoyage du journal.
- Tester au moins une notification et un SMS simulés.
- Ne pas construire d'interface graphique, de simulateur POS ou de moteur IA à ce stade.

## TICKET P0-A.1-03 : Development Governance

Créer ou compléter les règles communes du dépôt pour toutes les sessions Claude Code.

Couvrir :

- Interdiction des essais sur la production.
- Autorisation des audits en lecture seule.
- Branches et worktrees.
- Préservation des travaux parallèles.
- Gestion des migrations.
- Coordination des modifications de fichiers partagés.
- Sécurité des secrets.
- Tests obligatoires.
- Validation préalable des déploiements.
- Gestion des incidents.
- Règles de fusion et de revue.

Documenter séparément l'incident SQL de la session Carte QR du 02.12.2026, sans reproduire l'essai.

Expliquer comment les règles seront chargées par les nouvelles sessions et communiquées aux sessions existantes.

Ne pas modifier le travail d'une autre session.

## TICKET P0-A.1-04 : Environment Safety

L'isolation actuelle est insuffisante hors des parcours localdb testés.

Préparer une protection globale concernant :

- npm run dev, qui utilise encore la production.
- Les replis d'URL vers la production.
- Les previews Vercel.
- Les navigations et redirections OAuth depuis l'environnement local.
- Les appels externes dynamiques via pg_net.
- Les communications sortantes des conteneurs Docker.

Privilégier des protections fail-closed et des listes de destinations autorisées.

Tester les tentatives de communication avec des destinations factices, jamais avec la production réelle.

Ne pas modifier les réglages Vercel, le code métier partagé ou le comportement des autres chantiers sans présenter préalablement le diff et les conséquences.

Ne pas pousser la branche tant que le risque de preview connectée à la production n'est pas maîtrisé.

Une preview distante ne peut pas être vérifiée avant sa création : corriger l'ordre des opérations décrit dans la section 13 du rapport P0-A.

Aucun staging payant n'est autorisé à ce stade.

## TICKET P0-A.1-05 : Test Reliability

- Séparer les données dynamiques destinées aux démonstrations des fixtures déterministes destinées aux tests.
- Utiliser une date de référence explicite pour les tests automatisés.
- Garantir que le parcours de pointage obligatoire est réellement exécuté, quel que soit le jour.
- Ne pas compter les tests sautés comme des réussites.
- Afficher distinctement les tests réussis, échoués, ignorés et TODO.
- Préserver les deux anomalies RLS documentées pour P0-B.
- Vérifier la reproductibilité sur deux remises à zéro utilisant les mêmes paramètres explicites.

## Rôle temporaire Supabase

Le rôle cli_login_postgres a été relevé en production avec un mot de passe expiré.

Ne pas le supprimer ni modifier ses droits.

Documenter son cycle de vie et la méthode recommandée pour les futurs exports. Ajouter sa vérification au backlog P0-B.

## Préparation de P0-B

Préparer, sans implémenter, un backlog de sécurité portant sur :

1. Conservation des historiques lors d'une suppression de compte.
2. Intégrité des affectations inter-établissements.
3. Confidentialité des motifs d'absence.
4. Audit des fonctions SECURITY DEFINER accessibles anonymement.
5. Audit des fonctions SECURITY DEFINER accessibles aux comptes authentifiés.
6. Permissions SOP.
7. Permissions RH et documents sensibles.
8. Architecture organisations, memberships et collaborateurs.
9. Séparation des accès consultant et support.
10. Audit final de sécurité.

Ne pas révoquer massivement les permissions. Examiner chaque fonction selon son usage métier.

## Tests obligatoires de livraison

- npm run lint
- npm run test:unit
- npm run test:rls
- npm run test:e2e
- npm run build
- Tests Storage
- Tests du serveur de simulation
- Tests négatifs des protections réseau
- Comparaison du schéma
- Reproductibilité
- Vérification du diff

Conserver la baseline actuelle de 1 536 tests unitaires au minimum, sauf changement justifié et validé.

## Contraintes absolues

- Aucun essai SQL en production.
- Aucune modification de production.
- Aucun déploiement.
- Aucun push non autorisé.
- Aucun service payant.
- Aucune donnée personnelle réelle.
- Aucun secret versionné.
- Aucun développement métier RH.
- Aucun élargissement non autorisé du périmètre.
- Aucun passage à P0-B sans nouvelle validation.
- Préserver intégralement les autres chantiers.

## Rapport attendu

Créer :

docs/human-intelligence/P0-A.1-LIVRAISON-2026-XX-XX.md

Inclure :

- Résultats des cinq tickets.
- Fichiers modifiés.
- Tests exacts et résultats.
- Tests non exécutés.
- Protections effectivement démontrées.
- Risques résiduels.
- Décisions restant à valider.
- État de la sécurité des previews.
- Backlog P0-B proposé.
- Diff Git.
- Recommandation GO / NO-GO pour clôturer P0-A.

Exécuter uniquement les modifications locales autorisées. Si une protection nécessite une modification du périmètre, des configurations partagées ou de services distants, présenter l'arbitrage avant exécution.

Nous voulons terminer P0-A rapidement et proprement, sans transformer ce complément en chantier d'infrastructure illimité.
