---
paths:
  - "src/**/*.jsx"
  - "src/**/*.js"
  - "src/**/*.css"
---

# Direction d'apparence : des bandeaux

Direction de l'app depuis le 22.12.2026, choisie par Jérémy écran par écran. Elle remplace la direction Galet (cartes blanches flottantes, pilules, cercles) ; ce fichier garde son nom parce que le code et la mémoire y renvoient. Les valeurs sont dans `src/styles/app.css` (bloc `:root`, les deux blocs sombres identiques entre eux, et la section « Bandeaux » en fin de feuille). Le tableau de bord en est le modèle : sa composition est validée, elle ne se retouche pas sans une demande.

## En une page
- La page est grise (`--bg`). Le contenu se pose sur des bandeaux de toute la largeur de l'écran, jointifs : `--zone`, puis `--ton-doux` pour le bandeau suivant. Les deux tons sont voisins. À l'intérieur d'un bandeau, les lignes n'alternent jamais : l'effet marinière fatigue les yeux (retour de Jérémy du 24.12.2026). Ni cadre, ni trait, ni ombre, ni bloc qui flotte. Le fond dit où un groupe s'arrête, l'espace et l'alignement font le reste.
- Un contour veut dire une seule chose : ici, on écrit.
- Un choix est un mot souligné de 3 px (`--accent-encre`), jamais une pilule pleine.
- Un seul bouton plein par écran (`Btn primary`), à droite. Le reste est un texte en gras, avec son picto quand il en a un, dans une cible de 44 px au doigt. Exception : un bouton plein par bon au passe.
- Un état est un point de couleur et son mot (`Etat`). Ce qui va bien ne porte aucun mot de plus.
- Le damier veut dire « allergènes », et rien d'autre.
- Les textes sont des phrases simples et complètes, au vous. Aucune phrase n'explique l'écran. Un titre est le nom de la chose, jamais une phrase parlée (`textes.md`, `lint:titres`).

## Refusé par Jérémy, à ne pas remettre
L'effet marinière (une ligne sur deux teintée), les grosses lignes qui traversent tout l'écran, bulles et pilules, quatre boutons par ligne, traits partout, éléments flottants, damier hors des allergènes, bandes de titre grises sur les plats, bulle blanche dans la barre du haut, cadres d'onglets, écran « fade », grands aplats pétrole, et ce qui « fait IA » : petit titre parlé (« C'est combien ? », « Ce qu'il faut dire »), petit texte au-dessus d'un titre géant, picto orange par allergène, case grise par quantité, trait coloré à gauche d'un paragraphe, virgule au bout d'une sous-recette, photos de hauteurs différentes, grand bloc vide de couleur, pilule à point. Jamais de photo de marque. La brigade doit avoir envie de lire et voir vite les sous-recettes.

## Fonds : la règle des tons
Le ton change d'un bandeau à l'autre, jamais d'une case à l'autre ni d'une ligne à l'autre.
- Index de liens ou de petites fiches (`.grille`, `.accueil-grille`) : un seul bandeau uni, le fond sur le conteneur, au téléphone aussi, avec le filet entre deux fiches.
- Grille de temps, calendrier, mosaïque des plats, liste de saisie à deux de front : un seul fond (`.quadrille`), le filet entre deux rangées.
- Deux panneaux de front (`.paire`) : le même ton dans la rangée, l'autre à la rangée suivante.
- Liste ou tableau (`.bandes`, `.tableau`, `.grid-table-scroll`) : un seul fond et, entre deux lignes, le filet `--filet`, à peine visible, rentré jusqu'au texte (choix de Jérémy du 24.12.2026). C'est le seul trait de l'app.
- Dès 1000 px de large, une liste ne traverse jamais l'écran : le titre du groupe se lit à gauche (`GroupeListe`), les lignes à droite sur deux colonnes, le nom au-dessus du détail, sur une seule feuille blanche. Une suite qui se lit dans l'ordre porte `suite` et reste sur une colonne ; un titre qui porte des onglets porte `titre-haut` et reste au-dessus ; une ligne écrite à la main porte `ligne-libre` pour se ranger à deux de front. Un vrai tableau garde ses colonnes. Dans une grille, le jour même se devine : une nuance à peine posée sur la colonne, un trait de 2 px sous la date (retour de Jérémy du 24.12.2026).
- Les gestes et les valeurs d'une fiche n'ont pas de fond à eux : à gauche, sous leur texte ou devant lui.
- Les tuiles d'un accueil de module sont un bandeau de la pile comme un autre, jointif. Deux voisins du même ton se règlent par `--ton` sur l'un des deux, jamais par un espace.
- Deux cases voisines du même ton : `box-shadow: 1px 1px <même couleur>`, sinon un trait fin paraît entre elles. Deux lignes : `0 1px`.
- Une rangée impaire à deux colonnes : la dernière case prend la largeur, `grid-column: 1 / -1` et `padding-right: calc(50% + retrait)`.
- Liste à cocher dans une fenêtre, bon du passe, colonne d'étapes posée sur le gris : unies.
- Allergènes : damier de `--zone` et `--damier` (`.al-case`, `.choix-al`, `ChoixAllergenes`).

## Échelle
- Tailles : `--t1` 14 px, `--t2` 16, `--t3` 18, `--t4` 21, `--t5` 24, `--t6` 29. Le nom d'une ligne : 17 px. Rien sous 12 px. Le papier, les PDF et le réglage « Petite » gardent l'échelle d'avant (12, 14, 17, 20), les pages vues par les clients aussi. Un champ écrit en 16 px au téléphone (Safari agrandit la page en dessous).
- Graisses : `--g1` 400, `--g2` 500, `--g3` 600, jamais 700 (un `<b>` nu vaut 700 : lui donner `--g2` ou `--g3`). Chiffre mis en avant : `--font-num`, `--g-chiffre`.
- Chiffres d'un accueil (`BandeauChiffres` de `modules/espaces/pieces.jsx`, `.esp-reperes`) : un seul bandeau `ton-nuit`, en cuisine comme en salle (demande de Jérémy du 24.12.2026). Colonnes régulières sur la largeur, tous les chiffres de la même taille et sur la même ligne, total compris, le picto au-dessus, 8 px entre un chiffre et son mot. Au téléphone, trois de front, ou deux et deux. Sur cet écran, aucun autre bandeau de couleur.
- Rayons : `--r`, `--r-lg` et `--r-full` 8 px, `--r-sm` 6, `--r-xl` 12 (fenêtre). `--r-rond` pour ce qui est rond par nature : une personne, un compteur, un interrupteur, une chaise du plan, un graphique.
- `--sh` est vide. `--sh-lg` pour ce qui flotte vraiment : fenêtre, menu, message.
- Hauteurs : `--controle` 40 px, 44 px au doigt, `--ligne` 48 px, `--ligne-aeree` 52 px, rangée 64 px.
- Largeur de page : une colonne de 1780 px (`LARGEUR_CONTENU`), la marge `--marge` lue par la coque seule. `--debord` est ce qu'un bandeau déborde pour toucher le bord : toujours égal à la marge, 0 dans une fenêtre. Une page bord à bord (`PAGES_BORD_A_BORD`) pose ses bandeaux elle-même et remet son texte dans la marge par `--bord-page`.
- Un bouton texte au bord d'une rangée s'aligne sur la marge : retrait de -8 px, déjà dans `app.css`.
- Les préférences de l'appareil (taille, densité, couleur des actions, animations, contraste) ne changent que des jetons : un écran qui lit les jetons les suit sans une ligne de plus.

## Jetons
- Fonds : `--bg` page, `--zone` premier ton, `--ton-doux` second ton (le bandeau suivant, lui seul), `--filet` entre deux lignes, `--zone-demi` entre les deux, `--damier` allergènes seulement, `--piste` survol d'un picto ou d'une touche, `--selection` survol et ligne choisie, jamais un ton d'alternance. `--bloc-midi`, `--bloc-soir`, `--bloc-longue`, `--bloc-simple` : le bloc d'un horaire au planning et, pour les deux premiers, le cadre d'une réservation, selon son service.
- Encres : `--text`, `--text2`, `--text3`, `--lien`, `--icone`. `--accent-encre` pour un trait de choix ou un repère : en sombre l'aplat `--accent` est moyen, l'encre est claire.
- `--qr-fond` et `--qr-encre` pour un QR et pour tout trait posé sur du papier : foncé sur clair, en sombre aussi.
- `--cx-*` : la page de connexion et la borne de pointage, elles seules. `--barre-*` : la barre des espaces, elle seule. `--nav*` : la coque seule (`lint:on-color`).
- Un jeton de couleur neuf a ses valeurs dans `:root`, dans les deux blocs sombres, et son miroir dans `THEME_VAR_OVERRIDES` (`src/design/brandTokens.js`).

## Sombre
La même facilité de lecture qu'en clair (demande de Jérémy du 24.12.2026) : un écran neuf ou repris se regarde et se mesure dans les deux thèmes avant de partir.
- Une limite de fond qui se voit en clair se voit autant en sombre : la page et un bandeau, un bandeau et le suivant, un bandeau de couleur et ce qui l'entoure. Les trois couleurs restent sourdes, et distinctes entre elles.
- Un texte actif garde un indice APCA de 60 au moins, un picto de 45. Jamais de blanc pur ni d'aplat blanc.
- `--accent`, `--*-fill` et `--*-bd` sont des aplats et des contours : en sombre, ils s'éteignent dès qu'ils tracent un anneau, une barre ou un point. Un trait ou un repère lit `--accent-encre`, un point d'état `--*-strong`.
- Dans le jaune, les barres lisent `--carte-soleil-trait` et leurs textes `--carte-soleil-texte` (`Barres`, `encre` et `texte`).
- Une valeur sombre change au même endroit partout : les deux blocs d'`app.css`, puis `pagesPubliques.css` (`jetons.test.mjs` le vérifie), le verre d'`apparence.css` et `FONDS` d'`accent.js`.

## Bandeaux de couleur
Gardés « de temps en temps » à la demande de Jérémy : une rangée par écran au plus, jamais dans une fenêtre, jamais sans une donnée réelle.
- Jaune (`soleil`) : un volume, en barres. Bleu (`ciel`) : une répartition, en demi-arc, ou le récapitulatif chiffré d'un devis ou d'un plat. Pétrole (`nuit`) : ce qui attend un geste, en liste de deux colonnes. Blanc entre les deux : une liste courte.
- `BandeCouleurs`, `CarteCouleur` et `BandeauGestes` (`src/components/ui/Couleurs.jsx`). Au téléphone, les chiffres seuls, deux de front ; `.couleurs--pile` garde les graphiques.
- Un montant au pied d'un arc s'écrit sans « CHF ». Dans le pétrole, `Btn primary` prend tout seul l'encre inversée en clair, et garde la couleur des actions en sombre : aucun aplat blanc en sombre.
- Un graphique est muet : son nombre est écrit à côté, dans son nœud `data-no-translate`.

## Pièces communes
Dans `src/components/ui/`, sauf mention. Aucun module ne redessine la sienne.
- `Btn` : `primary`, `ghost` (défaut), `danger`, `success`, `tab` et `tabActive` pour un choix. Un texte composé tient dans un seul `<span>`.
- `Rangee({ titre, detail, droite, geste, avant, onClick, brut })` : une ligne. Une ligne qui a sa fiche s'ouvre en la touchant, sans « Modifier » répété. Un `<select>` au bout d'une ligne se lit comme un texte.
- `GroupeListe` (titre, outils, `.bandes`), `Compte` (titre et nombre), `Precisions` (d'où vient un chiffre, replié), `Etat`, `Encadre`, `CarteRepere`, `BoutonFleche`, `NavPeriode`, `Anneau`, `Arc`, `Barres`.
- `ChampRecherche` : une recherche se voit, sans loupe à déplier quand elle a sa place. `ChoixFiltre` (`court`, `brut`) : un filtre par dimension. `SegmentedTabs` : des mots soulignés ; un troisième niveau d'onglets devient une liste (`deroulant`).
- `GestesTete` (`GestesTete.jsx`) : les gestes rares d'un écran, avec « Régler ce module ». Au téléphone ils vont dans le « … » de la barre du haut : un seul « … » par écran. Un geste seul ne se cache pas, il s'écrit.
- `BoutonActions` : les gestes rares dans un menu. Deux gestes rares sur une ligne : un seul « … » (`className="picto"`, `MoreHorizontal`). Un seul « Exporter » par écran, qui propose les formats.
- `MenuAncre` (`MenuAncre.jsx`) : un menu posé sous son bouton, des lignes (picto et nom) ou des tuiles (un petit dessin et son nom) ; une fenêtre au téléphone. `PanneauAncre` : le même panneau pour ce qui se lit. Une phrase qui explique un geste se range là, derrière un « i » (`Info`), jamais sur l'écran.
- Ailleurs dans `src/` : `ListeTriable` (poignée et flèches) et `Pas` (moins, nombre, plus) dans `modules/caisse/` ; `Interrupteur` et `LigneInterrupteur` (`onChange` reçoit l'événement) dans `modules/roles/` ; `ChoixAllergenes` dans `components/fiches/` ; `PhotoUploader` (photo nue, `picto` pour le signe seul) dans `modules/consultant-tools/` ; `AccueilModule`, `EcranTache` et `EnTeteSection` dans `components/parcours/`.
- Corbeille ou croix répétée sur chaque ligne : `.picto.picto--danger`, grise, rouge au survol, nommée par `aria-label`.
- `activable(fn)` (`modules/planning/ShiftCell.jsx`) : une ligne qui s'ouvre au toucher s'ouvre aussi au clavier.
- Un composant partagé importe lui-même sa feuille de style : sans elle, il n'est juste que sur les écrans déjà passés par le module qui la charge.
- Un bouton éteint garde son nom : l'explication s'écrit à côté, pas à la place du nom.

## Classes d'`app.css`
- Pile d'un écran : `.pile`, `.pile-tete` (le nom et l'action, posés sur la page), `.bandeau`, `.doux`, `.paire`, `.paire--large`, `.groupe`.
- Listes : `.bandes`, `.rangee`, `.rangee-gestes`, `.tableau` (`.num`, `.total`), `.grid-table-scroll` et `--fiches` (sous 900 px, chaque ligne devient une fiche ; ses cellules se nomment par `data-col`).
- Choix : `.mots`, `.cases` (cases à cocher en colonnes), `.touches` (cases à toucher vite : montants, couverts, articles ; `--n` de front).
- Données d'une fiche : `.donnees`, le nom à gauche, la valeur alignée.
- Textes : `.phrase` (vide, chargement, explication), `.lien-geste`, `.bandeau-alerte` (une lecture a échoué, l'écran tient encore), `.bandeau-geste` (ce que l'on fait des lignes cochées ; la case « tout » est dans l'entête du tableau), `.barre-bas` (choix et geste au pied de l'écran).
- Fenêtre en bandes : `.fenetre-bandes`.

## Écran d'un module
- Squelette : `.x-page` (conteneur de requêtes) puis `.pile` puis `.pile-tete` et ses bandeaux. La feuille du module règle l'ordre par largeur de conteneur, jamais par largeur de fenêtre. Jamais de fond sur la racine d'un écran en bandeaux : les fonds sont peints derrière (`::before`, `z-index: -1`), un fond de racine les cache.
- Une seule barre de commandes : les onglets, le filtre, la recherche et l'action sur la même ligne, collés au contenu. Aucun contrôle seul sur sa ligne.
- Une tâche s'ouvre par `EcranTache` : « Retour », le nom, l'action. Son bouton principal s'écrit `<Btn variant="primary"><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ajouter…</span></Btn>` : au téléphone, il ne garde que son signe, 44 px, à côté du nom.
- Au téléphone, la tête d'un écran tient sur une rangée (`.tete-courte`) : ce que l'on choisit à gauche, le bouton plein à droite, son signe seul quand le mot ne tient pas.
- Une tête qui reste en haut écrit `top: calc(-1 * var(--haut-page, 0px))` : la coque pose `--haut-page`.
- Deux colonnes à la tablette et à l'ordinateur quand une liste ouvre un détail (Fiches salle, Réglages, Messages). La colonne blanche est collante : `top: calc(-1 * var(--marge, 24px))`, `max-height: calc(100dvh - var(--app-header-h, 60px))`. C'est `<main>` qui défile.
- Au téléphone, dans une ligne : un état long passe sous le texte, un seul geste reste au bout. Une partie droite qui ne rétrécit pas écrase le texte lettre par lettre sans rien faire déborder : le balayage le mesure (`serre`).
- Un tableau d'import, une carte de prix : au téléphone, les colonnes de prix passent sous le nom.
- Un nombre et son mot passent par `enNombre` (`hebergement/hotelUi.jsx`) ; zéro se dit par une phrase entière (« Aucune arrivée »), jamais « 0 arrivée ».
- La couleur d'un établissement se pose par `data-couleur-maison`, jamais en fond d'un texte.
- Un vide dit ce qui manque et le geste qui le comble. Une lecture en échec n'est pas un vide.
- Rien de choisi d'office quand la personne vient chercher quelque chose (Fiches salle : aucune fiche ouverte au départ).
- Un champ d'éditeur ne montre son contour qu'au toucher quand la page est faite pour être lue (fiche recette, devis, carte digitale). Un champ figé se lit comme un texte.

## Fenêtres
- `Fenetre({ id, titre, sousTitre, onClose, largeur, children, pied, titreMasque, zIndex, brut })`, styles `st` et `fen` (`fenetreStyles.js`). Titre et pied collés, le corps défile. Au téléphone, une feuille d'un bord à l'autre.
- Pied : « Gérer » ou « Supprimer » à gauche, « Annuler » et l'action à droite. Une confirmation se fait sur place, dans le pied ou sur sa ligne (« Annuler », « Supprimer »), pas dans une deuxième fenêtre. Quand un formulaire s'ouvre dans la fenêtre, le pied suit le geste ouvert et propose « Revenir ».
- Un ancêtre à `container-type` ou `isolation` retient un élément fixe : une fenêtre écrite à la main dans un écran de module se rend dans `<Portail>` (`src/components/ui/Portail.jsx`), jamais par `createPortal` seul. Un module quitté reste monté : `Portail` cache sa fenêtre avec lui et la rend au retour, avec ce qui y était écrit.
- Un écouteur du clavier posé sur le document ou la page se tait quand son écran n'est plus affiché (`usePageActive()`, `components/parcours/pageActive.js`). « Une fenêtre est-elle ouverte ? » se demande par `fenetreOuverte()` (`components/ui/fenetreOuverte.js`), qui ne compte que celles qu'on voit.
- Une fenêtre ne montre que des champs que l'écriture enregistre.
- La fermeture n'est jamais bloquée pendant une écriture.

## Réglages
Une page, deux colonnes : les rubriques à gauche, la section à droite, une recherche. Une section est une suite de lignes (`Ligne`, `LigneInterrupteur`), avec `Case`, `DuAu`, `ChoixPilules`, `PareilPour`, `EnTeteSection`. Une liste à ordonner ouvre chaque ligne dans sa fenêtre. Une semaine type est un tableau d'une ligne par jour et un « Pareil pour… ». Une couleur se choisit dans un nuancier.

## Écrans à part
- Barre des quatre espaces (d'office dans tous les établissements depuis le 24.12.2026, `espaces.actif` n'est plus lu), accueils d'espace : `src/utils/espaces.js` (`ACCUEIL_ESPACE`, `REPARTITION`), `src/layouts/CoqueEspaces.jsx`. Un module partagé reste une seule page. Repliée, la barre n'a pas de texte : chaque entrée a son dessin (`moduleIcons.js`, `iconesEspaces.js`), jamais deux fois le même dans un espace, et la pastille se range à côté.
- Rôles et accès (demandes de Jérémy du 25.12.2026) : une case par personne, rangée par pôle, avec l'interrupteur de son compte. La case ouvre la fiche, seule à l'écran : un interrupteur met le module dans le menu, puis une case par geste, dit en clair (`permet` et `label` de `moduleConfig.js`, calcul dans `modules/roles/droits.js`). Jamais « Modifier » ou « Gérer » seul, jamais une case grisée. Un refus dit le geste et renvoie au responsable. Un rôle n'ouvre que les modules de son pôle et de tous les pôles (`utils/poles.js`) ; un module de plus se donne à la personne.
- Établissement (demande de Jérémy du 26.12.2026) : les mêmes cases et la même fiche que Rôles et accès, un interrupteur par établissement, puis un par module, rangés par pôle (`modules/parametres/rangementEtablissements.js`). Un établissement désactivé ne s'ouvre plus pour son équipe (`utils/etablissementsOuverts.js`) ; la base ferme ses cartes en ligne, ses QR codes et la connexion d'un nouvel appareil, pas la réservation en ligne ni la borne. Pas de bouton « Supprimer » : la base refuse la suppression.
- Cartes & Recettes : mosaïque de plats, un ton par rangée, sous-recettes écrites sous le plat. Fiche recette : la photo, puis « Avec » et « Sans », une sous-recette par bande.
- Fiches salle : la liste à gauche, le volet à droite (damier des allergènes, puis la fiche). L'ouverture est dans `ouvertureFiche.js`.
- Caisse : pas de marge, un choix à toucher vite est une touche. KDS : un bon par colonne, uni, son bouton plein. Borne et connexion : jetons `--cx-*`, bouton principal en pilule selon les maquettes de Jérémy.
- Planning : une ligne par personne, un bloc teinté par horaire, l'heure en grand puis son service en toutes lettres. Le midi tient toujours la ligne du haut et le soir celle du bas (`lignesDuJour`), alignées sur la semaine : une ligne libre garde sa place, le « + » s'y pose. La colonne du jour porte une nuance à peine visible (retour de Jérémy du 24.12.2026). Dans tout le module, un fond teinté veut dire prévu ; ce qui a été pointé n'a jamais de fond : son mot (« Pointé », « En poste », « Clos d'office », « À vérifier ») puis ses heures (`PrevuPointe.jsx`). Un total dit toujours lequel des deux il compte, « Prévu » ou « Pointé ». La barre porte la semaine et trois gestes : « Sélection rapide » (une case à cocher sur chaque horaire, nom, jour et catégorie), « Gérer » pour ce qui est rare, « Ajouter » (`ActionsEcran.jsx`). Un geste neuf entre dans un des deux menus, jamais à côté (demande de Jérémy du 24.12.2026).
- Réservations : la semaine est un tableau à trois colonnes, les jours sur `--zone`, le midi sur `--svc-midi-bg`, le soir sur `--svc-soir-bg` (`--colonne`, posé par `teintesService`), demandé par Jérémy le 24.12.2026. C'est la seule exception à « le ton change d'un bandeau à l'autre » : ici le ton suit la colonne et un filet sépare deux jours. Les noms des colonnes sont posés sur la page, un point à la couleur du service devant chacun (`TeteColonnes`, le même au-dessus de la prévision des couverts), et restent en vue au défilement. Le jour est au milieu de sa case, en hauteur et en largeur ; quand la liste dépasse l'écran, au milieu de ce qu'on en voit (`.sem-vue`). Au téléphone, chaque service est une bande de sa teinte. Les couverts de chaque service en grand ; un cadre par réservation, au fond et au filet de son service (`teintesService` : `--bloc-midi` et `--svc-midi-bd`, `--bloc-soir` et `--svc-soir-bd`), l'heure et le nombre en haut, le nom dessous, en `--t3` et `--t4` (lisibles sur une tablette posée en salle). Le filet y est voulu (retour de Jérémy du 24.12.2026) : pointillé pour une demande à confirmer, vert pour un Passeport gourmand, sans fond pour une table partie ou absente. La vue d'un jour suit la même règle. Les demandes venues du site, en tête, sont un seul bandeau `ton-soleil`, titre et fiches ensemble, comme les demandes en cours des groupes (demandé par Jérémy, 24.12.2026) : le jaune dit ce qui attend une réponse. « Prévision des couverts », qui reprend les mêmes jours et les mêmes colonnes teintées, s'ouvre après un vide par un bandeau `ton-nuit` à son titre, gris en sombre (choix de Jérémy : bleu comme les bannières des autres modules ; le `ton-ciel` se confondait avec les cadres du soir) ; dessous ne se lit que ce qui manque au calcul (historique court, météo absente), la moyenne et l'effet de la météo se lisent en dépliant un jour (phrases retirées à la demande de Jérémy, 24.12.2026).
- Groupes : les groupes à venir et leur titre tiennent dans un seul bandeau `ton-nuit` ; « Demandes en cours », au-dessus, est en `ton-soleil` pour ne pas se confondre avec lui (demandes de Jérémy du 24.12.2026). La rangée de repères, blanche, les sépare.
- Plan de salle : les tables gardent leurs formes, le trait est `--plan-trait`.
- Spa, KDS et réservation d'un soin dans l'app suivent la direction. La FAQ, en pause, garde la sienne.

## Pages vues par les clients
- `/table`, `/reserver` et son guide (`src/reservation/`), `/commande`, `/chambre`, `/carte` : pages autonomes, sans `app.css` ni traducteur. Elles lisent `src/publique/` : `pagesPubliques.css` (jetons recopiés d'`app.css`, tenus par `jetons.test.mjs`, et classes `.pub-*`), `pieces.jsx` (en-tête, étapes, champ, réglage d'une quantité, pied), `reservation.jsx` (jours, heures, coordonnées, récapitulatif), `jours.js`, `contact.js`, `page.js`.
- Mêmes bandeaux que l'app. Le client vient une fois : un choix y est toujours une touche, jamais un mot souligné, sauf une étape, une langue ou une carte. Les questions s'adressent à lui (« Quel jour ? »).
- Une page change de couleurs en redéfinissant ses jetons, jamais ses règles : le spa dans `soin.css` (sur `.soin`), la carte dans `carte.css`. La couleur du site d'un client passe par `accentDuSite`, qui la garde lisible.
- Une lecture en échec se dit et propose « Réessayer » ; elle ne passe jamais pour « complet ».
- Boutons posés sur les sites (`public/widget-table.js`, `widget-spa.js`, `widget-carte.js`) : rayon de 8 px, fenêtre de 12 px, ni ombre sous le bouton, ni flou. Ils tournent chez les clients : leurs attributs, leurs messages et leurs origines admises ne changent pas.
- `/menu/<espace>` (`src/carteDigitale/pageCarte.js`) garde sa carte de papier, choisie par Jérémy le 16.12.2026.
- `public/confidentialite/` : l'apparence suit, le texte juridique ne change que sur sa demande.

## Messages et coque
- `notify` : au téléphone en haut, à la tablette et à l'ordinateur en bas à gauche à côté du menu (`--place-menu`), au milieu en bas à la caisse, en bas à droite au KDS. Un message ne couvre jamais le bouton principal.
- `BandeCoque` : ce que l'app dit au-dessus de tout (hors ligne, mise à jour, maintenance). `.cloche` : les alertes, une par ligne.
- « Voir l'app en tant que » vit dans la barre du haut.

## Ordre des feuilles de style
- Dans l'application assemblée, `app.css` passe après les feuilles chargées au lancement (coque, connexion) et avant celles des modules. À poids égal, la dernière gagne : une feuille du lancement qui contredit `app.css` le fait avec un poids plus fort.
- Les feuilles des modules visités restent chargées ensemble : chaque module a son préfixe et son nom de conteneur, jamais celui d'un autre.
- Un banc à part qui importe `app.css` en premier ne montre pas l'écran réel : contrôler aussi la construction.

## Exports et impressions
`.pdf-render-root` garde l'apparence d'avant : un PDF ne change pas. Une règle neuve d'`app.css` qui vise un style en ligne ou un élément nu porte `:not(.pdf-render-root *)`. Un document vectoriel (fiche recette, étiquettes, devis, rapports) se construit depuis les données et ne lit pas cette feuille.

## Interdits
Couleur en dur, `gradient(` hors des jetons, `blur` neuf, `text-shadow`, `uppercase`, `color-mix` neuf, émoji, taille sous 12 px, graisse 700, ombre écrite à la main, raccourci `border` quand un état change sa couleur (`lint:borders`), bouton texte nu sans graisse ni cible.

## Contrôles
- `npm.cmd run lint` et `npm.cmd run build`, puis l'écran ouvert en clair et en sombre, au téléphone, à la tablette et à l'ordinateur.
- `styles.x` ou une clé lue après avoir été retirée ne casse rien à la compilation : chercher les lecteurs d'une clé, d'une classe ou d'un export avant de les ôter.
- Une mesure propre (aucun débord, aucun gras) ne dit pas qu'un écran est bien composé : le regarder.
