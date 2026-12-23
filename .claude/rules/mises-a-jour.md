---
paths:
  - "src/pwa/**"
  - "src/components/OfflineBanner.jsx"
  - "src/modules/compte/sections/*MiseAJour.jsx"
  - "vite.config.js"
---

# Mises à jour de l'app

Décision de Jérémy (23.12.2026) : plus aucune fenêtre ni bandeau à chaque version. Tout passe à 4 h du matin, et les Réglages permettent de chercher une version et de l'installer tout de suite.

## Ce qui se passe
- Une version qui sort se télécharge en arrière-plan (contrôle toutes les heures), puis attend. `registerType` reste `'prompt'`, `globPatterns` ne rétrécit pas.
- La nuit, de 4 h à 6 h (heure suisse) : un écran que personne ne touche depuis cinq minutes cherche, installe et se recharge sur la même page.
- Un appareil éteint à 4 h rattrape ce passage quand on le rouvre après trente minutes d'absence, avant le premier toucher. Si quelqu'un travaille déjà, il attend la réouverture suivante ou la nuit suivante.
- Un écran allumé et immobile en pleine journée n'est pas un écran libre : une recette se lit les mains occupées.
- Un envoi hors ligne en attente, une saisie ouverte ou l'absence de réseau retiennent l'installation. Tous les onglets de l'app sont interrogés : ils se rechargent ensemble.
- Une seule tentative par passage : le passage est noté réglé avant l'installation. Une version qui refuse de s'installer ne met pas un appareil en boucle.
- Correction urgente : Réglages, Mise à jour de l'app, « Demander à tous les appareils » (consultant). La date va dans `app_settings.mise_a_jour_demandee`, chaque appareil la lit dans les dix minutes et installe dès que l'écran se repose ; un appareil qui sert voit un bandeau.

## Où
- `src/pwa/calendrierMaj.js` : la règle, en fonctions pures (essais `calendrierMaj.test.mjs`). Un horaire ou un délai se change ici, nulle part ailleurs.
- `src/pwa/saisieEnCours.js` : ce qu'un rechargement ferait perdre.
- `src/pwa/registerPwa.js` : chercher, installer, retélécharger. « Retélécharger » remplace les fichiers un par un et n'efface jamais la réserve : le service worker ne la remplit qu'à l'installation d'une version, l'app ne s'ouvrirait plus sans réseau.
- `src/pwa/majAuto.js` : la minuterie, le retour d'absence, la demande du consultant, les autres onglets.

## En écrivant un écran
- Un champ qui s'enregistre seul en le quittant, qui filtre une liste ou qui ne sert qu'à calculer porte `data-saisie-libre`, sur lui ou sur son conteneur. Sans cet attribut, il retient la mise à jour de la nuit tant que son texte est à l'écran.
- Un champ qui se perd au rechargement ne porte rien : c'est le cas par défaut, et le bon.
- Un travail gardé en mémoire que son champ ne montre plus (relevé commencé puis quitté, message d'un panneau refermé) ou fait au doigt sans rien écrire (carte modifiée, widgets déplacés) porte `data-brouillon` sur un élément affiché, tant qu'il n'est pas enregistré. Une fenêtre où l'on a écrit, coché ou choisi un fichier retient seule jusqu'à sa fermeture : elle ne porte rien.
- Un nouvel envoi hors ligne s'ajoute à `envoisEnAttente()` de `majAuto.js`.
- Un écran ne charge jamais `majAuto.js` ni `saisieEnCours.js` : il passe par `registerPwa.js`. Ces deux fichiers sont logés avec le démarrage de l'app ; une autre page (la démo) qui les chargerait lancerait l'app une seconde fois, et cela ne se voit qu'une fois l'app construite. La construction s'arrête d'elle-même dans ce cas (`samper-entrees-separees`, `vite.config.js`).
- L'app se recharge la nuit, sans personne devant l'écran. Ce que le navigateur n'accorde qu'après un geste (le son, l'écran qui ne s'éteint pas) se redemande au premier toucher : `auGeste` de `Kds.jsx`. Au doigt, le geste compte quand il se lève (`touchend`), jamais au `pointerdown`. Un écran qui reste ouvert retrouve seul où il en était.

## Prouver un changement
Deux vraies constructions qui ne diffèrent que d'une lettre, un vrai service worker et une horloge que l'essai avance : `__harness__/maj/` (hors git, `vite.maj.mjs` et `essai-maj.mjs`). Les essais du calendrier ne prouvent pas le passage d'une version à l'autre.
