// ─────────────────────────────────────────────────────────────────────────────
// Règles du tutoriel, sans React ni page : l'ordre des étapes, ce qui s'ouvre
// et se referme entre deux, la découpe du voile et la place de l'explication.
//
// Une étape : { cible, titre, texte, fermer?, dedans? }. `dedans` porte les
// étapes de l'écran que la cible ouvre ; `fermer` dit quel bouton en sort. La
// suite se lit à plat : chaque étape y garde l'indice de celle qui l'ouvre.
// ─────────────────────────────────────────────────────────────────────────────

export function aplatir(etapes, parent = null, suite = []) {
  (etapes || []).forEach(({ dedans, ...etape }) => {
    const ici = suite.length;
    suite.push({ ...etape, parent, ouvre: Boolean(dedans?.length) });
    if (dedans?.length) aplatir(dedans, ici, suite);
  });
  return suite;
}

// Les étapes à avoir ouvertes pour être à celle-ci, de la première à la
// dernière.
export function ancetres(suite, index) {
  const chemin = [];
  for (let p = suite[index]?.parent; p != null; p = suite[p].parent) chemin.unshift(p);
  return chemin;
}

// Une étape et tout ce qu'elle ouvre.
export function branche(suite, index) {
  return suite.map((_, i) => i).filter((i) => i === index || ancetres(suite, i).includes(index));
}

// Ce que le tutoriel montre depuis l'écran affiché. `estLa(etape)` dit si la
// cible est à l'écran. Rend { liste, depuis } : les étapes gardées, et celles
// déjà ouvertes quand la personne part d'un écran intérieur (une recette
// ouverte) : le tutoriel y reste et ne le referme pas.
// Le contenu d'un écran encore fermé ne se vérifie pas : il est gardé d'office,
// une cible absente se saute à son tour.
export function etapesPresentes(suite, estLa) {
  const depuisNiveau = (parent) => {
    const entrees = suite.map((_, i) => i).filter((i) => suite[i].parent === parent && estLa(suite[i]));
    return entrees.flatMap((i) => branche(suite, i));
  };
  const accueil = depuisNiveau(null);
  if (accueil.length) return { liste: accueil, depuis: [] };
  // L'écran le plus profond d'abord : c'est lui qui est ouvert.
  const interieurs = suite.map((_, i) => i).filter((i) => suite[i].ouvre)
    .sort((a, b) => ancetres(suite, b).length - ancetres(suite, a).length);
  for (const p of interieurs) {
    const liste = depuisNiveau(p);
    if (liste.length) return { liste, depuis: [...ancetres(suite, p), p] };
  }
  return { liste: [], depuis: [] };
}

// Combien d'écrans ouverts sont encore utiles pour aller à `chemin`.
export function communs(ouverts, chemin) {
  let n = 0;
  while (n < ouverts.length && n < chemin.length && ouverts[n] === chemin[n]) n += 1;
  return n;
}

const entre = (v, min, max) => Math.max(min, Math.min(v, Math.max(min, max)));

// La place de l'explication à côté de la zone éclairée : dessous, dessus, à
// droite, à gauche ; sans place, au bord opposé de l'écran. Tout en px de la
// fenêtre, { x, y, l, h }.
export function placerPanneau({ trou, vue, panneau, ecart = 14, bord = 12 }) {
  const gauche = vue.x + bord;
  const haut = vue.y + bord;
  const droite = vue.x + vue.l - bord - panneau.l;
  const bas = vue.y + vue.h - bord - panneau.h;
  if (!trou) return { x: entre(vue.x + (vue.l - panneau.l) / 2, gauche, droite), y: entre(vue.y + (vue.h - panneau.h) / 2, haut, bas), cote: 'milieu' };
  const x = entre(trou.x + trou.l / 2 - panneau.l / 2, gauche, droite);
  const y = entre(trou.y + trou.h / 2 - panneau.h / 2, haut, bas);
  const dessous = trou.y + trou.h + ecart;
  if (dessous <= bas) return { x, y: Math.max(dessous, haut), cote: 'dessous' };
  const dessus = trou.y - ecart - panneau.h;
  if (dessus >= haut) return { x, y: Math.min(dessus, bas), cote: 'dessus' };
  const aDroite = trou.x + trou.l + ecart;
  if (aDroite <= droite) return { x: Math.max(aDroite, gauche), y, cote: 'droite' };
  const aGauche = trou.x - ecart - panneau.l;
  if (aGauche >= gauche) return { x: Math.min(aGauche, droite), y, cote: 'gauche' };
  const enHaut = trou.y + trou.h / 2 < vue.y + vue.h / 2;
  return { x, y: enHaut ? Math.max(bas, haut) : haut, cote: 'bord' };
}

// La zone éclairée : la cible et un peu d'air, coupée à ce qu'on en voit.
export function decouper(cible, vue, air = 6) {
  const x = Math.max(cible.x - air, vue.x);
  const y = Math.max(cible.y - air, vue.y);
  const l = Math.min(cible.x + cible.l + air, vue.x + vue.l) - x;
  const h = Math.min(cible.y + cible.h + air, vue.y + vue.h) - y;
  if (l < 4 || h < 4) return null;
  return { x: Math.round(x), y: Math.round(y), l: Math.round(l), h: Math.round(h) };
}

// Le voile percé (clip-path) : tout l'écran, moins un rectangle aux coins
// arrondis. Une surface coupée ne reçoit pas le toucher : la cible reste
// touchable dessous.
export function contour(trou, rayon = 8) {
  if (!trou) return 'none';
  const r = Math.min(rayon, trou.l / 2, trou.h / 2);
  const coin = (cx, cy, depart) => [0, 1, 2, 3, 4].map((k) => {
    const a = depart + (k * Math.PI) / 8;
    return `${(cx + r * Math.cos(a)).toFixed(1)}px ${(cy + r * Math.sin(a)).toFixed(1)}px`;
  });
  const d = trou.x + trou.l - r;
  const b = trou.y + trou.h - r;
  const g = trou.x + r;
  const h = trou.y + r;
  const points = [...coin(g, h, Math.PI), ...coin(d, h, -Math.PI / 2), ...coin(d, b, 0), ...coin(g, b, Math.PI / 2)];
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${points.join(', ')}, ${points[0]}, 0 0)`;
}

// Un guillemet reste avec son mot : jamais seul en bout de ligne.
export const lierGuillemets = (texte) => (texte || '').replace(/« /g, '«\u00a0').replace(/ »/g, '\u00a0»');

// Sélecteurs d'une cible ou d'une sortie, du préféré au repli.
export const selecteurs = (cible) => (Array.isArray(cible) ? cible : cible ? [cible] : []);

export const memeCadre = (a, b) => a === b || Boolean(a && b && a.x === b.x && a.y === b.y && a.l === b.l && a.h === b.h);
