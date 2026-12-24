---
paths:
  - "src/i18n/glossary*.js"
---

# Glossaire de traduction : les mots à plusieurs sens

Le moteur traduit par la chaîne affichée, sans contexte. Un même mot reçoit donc la même traduction dans tous les écrans. « Carte » (la carte du restaurant) est traduit « Menu » : un mode de paiement nommé « Carte » aurait été affiché « Menu », sans erreur ni avertissement.

Avant d'ajouter une clé à un glossaire :
- Chercher son cœur (le mot sans sa ponctuation d'entourage) dans les glossaires. S'il y est déjà avec un autre sens, changer le libellé affiché pour un terme sans ambiguïté, plutôt que d'écraser la traduction en place. Exemples déjà rencontrés : « Carte bancaire », « Banque d'accueil », « Connexion de l'appel… », « Décrocher ».
- Chercher le même mot dans `src/`, hors de `src/i18n/`. S'il s'affiche déjà ailleurs avec un autre sens, la clé neuve changerait sa traduction sans que rien le signale : changer le libellé neuf.

## Clés à place
Une phrase qui porte un nombre, un nom ou une date se traduit par un modèle (`src/i18n/compose.js`), sans appel payant et hors ligne :
- `#` un nombre, une heure ou une date en chiffres : « Dans # jours ». Un nombre suivi d'un seul mot connu (« 19 couverts ») s'en passe.
- `{x}` un nom qui commence par une majuscule ou un chiffre, `{y}` n'importe quel texte. Ils gardent leur texte et ne partent jamais au traducteur. `{y}` reste pour un modèle qui dit déjà plusieurs mots.
- `{m}` un mot de l'app ou une date, traduit à son tour. `{n}` pareil, mais un mot inconnu garde son texte (module renommé, raison d'un refus).
- Les cinq langues portent les mêmes places, et les nombres gardent leur ordre : « # °C à # h # » se dit « bei # °C um #.# Uhr », jamais l'heure d'abord. Le contrôle compare les unités (°C, CHF, %, kg), pas deux nombres nus.
- Les guillemets et l'espace devant « ? » et « : » suivent la langue tout seuls.

Un nom de personne, un fournisseur, un IBAN ont leur nœud `data-no-translate` : dans une liste, sur chaque `<option>`, pas sur le `<select>`, pour que « Choisir… » se traduise. Une copie du DOM (animation, export) le porte aussi : elle est déjà traduite.

Majuscules : un texte affiché tout en minuscules (« factures » après un nombre) retrouve la clé écrite avec sa majuscule (« Factures »). Seule la première lettre de la traduction passe alors en minuscule ; un sigle et un nom allemand gardent la leur (`enMinuscule`, `src/i18n/glossary.js`). Une clé écrite en minuscules ne sert que si le sens change.

Ce que le contrôle voit et ne voit pas : `npm.cmd run lint:glossary` refuse deux clés de même cœur traduites différemment. Il ne voit ni un homonyme repris tel quel, ni un libellé d'un seul mot écrit dans un module sans passer par le glossaire. Ce dernier reçoit en silence la traduction existante.
