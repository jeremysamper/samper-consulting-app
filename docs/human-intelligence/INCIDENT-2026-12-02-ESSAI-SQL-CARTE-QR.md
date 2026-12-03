# Incident du 02.12.2026 : essai SQL lancé sur la production (carte par QR, lot 2)

Rédigé le 03.12.2026 dans le lot P0-A.1 (ticket 03). L'essai n'est pas reproduit ici, ni en production ni ailleurs : ce document décrit ce qui s'est passé, ce qui a été vérifié, et ce qui empêche une récidive.

## Sources
- Observation 0470 du journal task-observer (`skill-observations/observation-log/0470-fin-essai-a-blanc-en-prod.md`, hors dépôt), écrite le soir même par les sessions concernées.
- Décision du 02.12.2026 dans l'index de mémoire du projet : « Aucun essai en prod ».
- Plan de vérification de la migration du lot 2, réécrit après l'incident : `supabase/verifications/20261202_carte_qr_tables.verification.sql` (commit a62ff9ea, 02.12.2026 à 22:56).

Les heures viennent de l'observation 0470. Elles n'ont pas été recoupées avec les journaux de Supabase.

## Ce qui s'est passé
| Heure (approx.) | Fait |
| --- | --- |
| vers 22:00 | Un brief verrouillé du lot 2 fixe en gate 1 un essai à blanc de la migration sur la production, comme le prescrivait alors la méthode (checklist du skill Supabase, mémoire du projet). |
| 22:25 | Jérémy confirme la décision : plus aucun essai SQL en production, même en transaction annulée. L'index de mémoire est mis à jour. |
| vers 22:33 | La session du lot 2, reprise après une compaction, suit le plan de son résumé et lance l'essai sans relire l'index de mémoire. |
| juste après | L'essai échoue à la compilation de son bloc final (variable non déclarée). Les instructions placées avant lui (tables du lot 1, colonne `jeton_qr`, mises à jour) ont tourné dans la transaction, puis tout a été annulé. |
| juste après | Contrôle en lecture seule par la même session : rien de resté, aucune session en transaction, aucun verrou. |
| 22:47 | La session qui avait écrit le brief voit la décision à sa reprise, corrige le gate 1 et prévient la session du lot par message. Trop tard. |
| 22:56 | Le plan de vérification est réécrit : lecture seule en production, partie écrite réservée à la base locale. |

## Effet
- Aucune donnée écrite n'est restée, d'après le contrôle du soir même. L'essai a pris des verrous sur des tables de production pendant sa courte durée.
- Ce contrôle ne peut plus être refait aujourd'hui : les migrations des lots 2 à 4 ont depuis été appliquées pour de vrai, les tables existent légitimement.

## Causes
1. La méthode retirée était écrite à trois endroits : la checklist du skill Supabase, un brief verrouillé, et (même soir, troisième cas) l'en-tête d'une migration neuve. Le brief est le seul qu'une session en cours ne relit pas.
2. Une session reprise après compaction suit son résumé. Elle ne relit pas d'elle-même une décision tombée entre-temps.
3. La décision existait par écrit, mais rien ne la faisait respecter : aucune barrière technique, et pas encore de base locale où faire l'essai à la place.
4. La session lanceuse n'a poussé la décision qu'à sa propre reprise, pas au moment où elle est tombée.

## Ce qui est en place depuis
- Base locale isolée (`devenv/`, lot P0-A) : essais, migrations et tests de droits s'y font. Personas synthétiques, tests RLS et parcours Playwright.
- Règles communes des sessions : `.claude/rules/gouvernance-sessions.md` (lot P0-A.1), chargées par toute session ouverte sur un dossier qui contient le fichier.
- Le plan de vérification de la carte par QR refuse de jouer sa partie écrite s'il reconnaît la base de production.
- La garde de `devenv/` arrête toute commande qui viserait une adresse, une clé ou un projet de production (`devenv/scripts/garde-local.mjs`).

## Ce qui reste ouvert
- La checklist du skill samper-supabase-specialist prescrit encore « essai à blanc sur la prod ». Sa correction passe par la revue task-observer (observation 0470), pas par une session de chantier.
- Aucune barrière ne refuse encore un fichier neuf qui écrirait « à blanc », « dry run » ou « begin ... rollback » associé à la production. Proposition de l'observation 0470 : un contrôle au lint ou un hook samper-mods. À décider par Jérémy.
- Les sessions déjà ouvertes au moment d'une décision ne la reçoivent que par message (règle « Fusion et relecture »).
