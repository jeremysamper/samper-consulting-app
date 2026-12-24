---
paths:
  - "src/**/*.js"
  - "src/**/*.jsx"
---

# iPad anciens

Une syntaxe que Safari ne connaît pas casse le fichier entier, pas seulement la ligne. Chargé d'office, ce fichier laisse un écran blanc.

- Le motif qui regarde en arrière, `(?<!…)` et `(?<=…)`, n'existe qu'à partir d'iPadOS 16.4. Il ne s'écrit que dans un module chargé à la demande, avec un repli quand le chargement échoue. Modèle : `src/modules/groupes/demande/lecture.js`, qui charge à part la lecture des notes de téléphone.
- Aucun fichier du démarrage (`src/main.jsx`, la coque, les glossaires, les hooks et les services communs) ni la feuille d'accueil d'un module n'importe un tel fichier de façon statique.
- À contrôler : `grep -rln "(?<[!=]" src`, puis qui importe chaque fichier trouvé.
