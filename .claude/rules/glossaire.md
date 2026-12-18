---
paths:
  - "src/i18n/glossary*.js"
---

# Glossaire de traduction : les mots à plusieurs sens

Le moteur traduit par la chaîne affichée, sans contexte. Un même mot reçoit donc la même traduction dans tous les écrans. « Carte » (la carte du restaurant) est traduit « Menu » : un mode de paiement nommé « Carte » aurait été affiché « Menu », sans erreur ni avertissement.

Avant d'ajouter une clé à un glossaire :
- Chercher son cœur (le mot sans sa ponctuation d'entourage) dans les glossaires. S'il y est déjà avec un autre sens, changer le libellé affiché pour un terme sans ambiguïté, plutôt que d'écraser la traduction en place. Exemples déjà rencontrés : « Carte bancaire », « Banque d'accueil », « Connexion de l'appel… », « Décrocher ».
- Chercher le même mot dans `src/`, hors de `src/i18n/`. S'il s'affiche déjà ailleurs avec un autre sens, la clé neuve changerait sa traduction sans que rien le signale : changer le libellé neuf.

Ce que le contrôle voit et ne voit pas : `npm.cmd run lint:glossary` refuse deux clés de même cœur traduites différemment. Il ne voit ni un homonyme repris tel quel, ni un libellé d'un seul mot écrit dans un module sans passer par le glossaire. Ce dernier reçoit en silence la traduction existante.
