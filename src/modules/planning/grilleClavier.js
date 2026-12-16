// Déplacement au clavier dans la grille du planning (lot B de l'audit du
// planning). Fonction pure, sans DOM : chaque commande de la grille est une
// place { l, c, s } (ligne, colonne, rang dans sa case), dans l'ordre du
// document. Rend l'index de la commande à atteindre, ou -1 quand on reste sur
// place (bord de la grille, touche sans effet).
//
// Flèches gauche et droite : la case voisine de la même ligne qui porte une
// commande, au même rang si elle en a assez, sinon à sa dernière.
// Flèches haut et bas : la commande suivante ou précédente de la même case,
// puis la ligne voisine qui a une commande dans la même colonne.
// Début et Fin : la ligne ; avec Ctrl, toute la grille.

const ordre = (a, b) => a.l - b.l || a.c - b.c || a.s - b.s;

export function cibleVoisine(places, depuis, touche, ctrl = false) {
  const ici = places[depuis];
  if (!ici) return -1;
  const liste = places.map((p, i) => ({ ...p, i }));
  const premiere = (l) => (l.length ? [...l].sort(ordre)[0].i : -1);
  const derniere = (l) => (l.length ? [...l].sort(ordre)[l.length - 1].i : -1);
  const laCase = (l, c) => liste.filter((p) => p.l === l && p.c === c).sort(ordre);

  if (touche === 'ArrowRight' || touche === 'ArrowLeft') {
    const sens = touche === 'ArrowRight' ? 1 : -1;
    const colonnes = liste.filter((p) => p.l === ici.l && (p.c - ici.c) * sens > 0).map((p) => p.c);
    if (!colonnes.length) return -1;
    const cible = laCase(ici.l, sens > 0 ? Math.min(...colonnes) : Math.max(...colonnes));
    return cible[Math.min(ici.s, cible.length - 1)].i;
  }
  if (touche === 'ArrowDown' || touche === 'ArrowUp') {
    const sens = touche === 'ArrowDown' ? 1 : -1;
    const voisine = liste.find((p) => p.l === ici.l && p.c === ici.c && p.s === ici.s + sens);
    if (voisine) return voisine.i;
    const lignes = liste.filter((p) => p.c === ici.c && (p.l - ici.l) * sens > 0).map((p) => p.l);
    if (!lignes.length) return -1;
    const cible = laCase(sens > 0 ? Math.min(...lignes) : Math.max(...lignes), ici.c);
    return (sens > 0 ? cible[0] : cible[cible.length - 1]).i;
  }
  if (touche === 'Home') return premiere(ctrl ? liste : liste.filter((p) => p.l === ici.l));
  if (touche === 'End') return derniere(ctrl ? liste : liste.filter((p) => p.l === ici.l));
  return -1;
}

// L'arrêt de tabulation, un seul pour toute la grille : le dernier élément
// touché (focus ou flèches) s'il est encore là, sinon celui qui a le focus,
// sinon la première commande d'une case de jour, sinon la première commande.
// Sans mémoire : un arrêt posé au rendu ne vaut pas un toucher. Tant que
// personne n'a touché la grille, une commande arrivée après coup plus haut
// dans la grille (un service à pourvoir lu après les horaires) prend l'arrêt.
// Rend l'élément choisi, ou null sans commande.
export function arretDeTabulation(items, { touche = null, focus = null, enCase = () => false } = {}) {
  if (!items.length) return null;
  if (touche && items.includes(touche)) return touche;
  if (focus && items.includes(focus)) return focus;
  return items.find(enCase) || items[0];
}
