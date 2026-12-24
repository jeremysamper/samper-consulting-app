import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import NavBadge from './NavBadge.jsx';
import { getCategorieIcon, getModuleIcon } from '../../modules/moduleIcons.js';

// ─────────────────────────────────────────────────────────────────────────────
// Menu des modules rangé en catégories (refonte de la navigation, 01.12.2026) :
// un seul composant pour les menus de la coque, qui ne diffèrent que par la
// place.
//
//   ordinateur : menu de l'ordinateur, une seule structure pour le rail
//           (76 px) et le menu déplié (234 px), réglée par `deplie`
//           (02.12.2026, à la demande de Jérémy : continuité entre les deux).
//           Chaque ligne porte son cercle à la même place dans les deux
//           états : le cercle d'une catégorie sur --piste, son nom en petit
//           dessous dans le rail ; le cercle blanc d'un module. Le libellé à
//           droite du cercle apparaît quand la place est là, une fois le
//           menu presque déplié, sans fragment de mot (.sc-menu, app.css).
//           Le cercle de la catégorie dépliée porte un anneau, un filet court
//           marque la fin de ses modules ; dans le menu déplié, un chevron
//           dit l'état de la catégorie.
//   barre : barre de la tablette (88 px). Un cercle par catégorie, le nom
//           court sous chaque cercle.
//
// Une seule catégorie dépliée à la fois (useCategorieOuverte) : arriver sur un
// module déplie la sienne. Une personne qui n'a que deux catégories les voit
// toutes deux dépliées, sous un simple titre, à l'ordinateur.
// La catégorie repliée qui contient le module ouvert prend l'aplat de l'entrée
// choisie (data-actif-replie), que la pilule qui glisse de la coque rejoint.
// Le dépli d'une catégorie fait entrer ses modules ensemble, à la durée et à
// la courbe du chevron (--mvt-menu, .sc-nav-deplie).
// ─────────────────────────────────────────────────────────────────────────────

export default function MenuCategories({ variante = 'ordinateur', menu, currentPage, onNavigate, getLabel, badges, ouverte, basculer, deplie: menuDeplie = false }) {
  // Une catégorie dépliée après le premier rendu entre en mouvement ; celles
  // du démarrage sont posées sans mouvement.
  const monteRef = React.useRef(false);
  React.useEffect(() => { monteRef.current = true; }, []);

  const ordinateur = variante === 'ordinateur';
  const toutOuvert = ordinateur && menu.categories.length <= 2;
  // Une entrée qui porte plusieurs pages (`pages`, Chambres et séjours) reste
  // allumée sur chacune.
  const estActif = (item) => currentPage === item.id || Boolean(item.pages?.includes(currentPage)) || (currentPage === 'accueil' && item.id === 'dashboard');
  const libelle = (item) => getLabel(item.id, variante === 'barre' ? (item.mobileLabel || item.label) : item.label);

  // ── Une entrée de module ────────────────────────────────────────────────
  // `tete` : entrée hors catégorie, en tête du menu (le tableau de bord).
  const rendreModule = (item, tete = false) => {
    const actif = estActif(item);
    const nom = libelle(item);
    const Icone = getModuleIcon(item.id);
    if (ordinateur) {
      // Le libellé reste dans la ligne dans les deux états : il nomme le
      // bouton pour le lecteur d'écran. Dans le rail il est transparent, et
      // l'info-bulle le montre à la souris. La pastille se pose au coin du
      // cercle, à la même place dans les deux états. Une entrée de tête porte
      // son nom sous le cercle dans le rail, comme une catégorie : son cercle
      // ne colle plus à celui de la première catégorie.
      return (
        <button
          key={item.id}
          type="button"
          className={tete ? 'sc-nav-item sc-menu-ligne sc-menu-ligne--tete' : 'sc-nav-item sc-menu-ligne'}
          aria-current={actif ? 'page' : undefined}
          title={menuDeplie ? undefined : nom}
          onClick={() => onNavigate(item.id)}
        >
          <span className="sc-menu-cercle" aria-hidden="true">
            <Icone size={20} strokeWidth={1.75} />
          </span>
          <span className="sc-menu-texte">{nom}</span>
          {tete && <span className="sc-menu-nom-rail" aria-hidden="true">{nom}</span>}
          <NavBadge itemId={item.id} badges={badges} style={s.badge} />
        </button>
      );
    }
    return (
      <button
        key={item.id}
        type="button"
        className="sc-raccourci"
        data-module-id={item.id}
        style={actif ? stylesBarre.raccourciActif : stylesBarre.raccourci}
        aria-current={actif ? 'page' : undefined}
        onClick={() => onNavigate(item.id)}
      >
        <span className="sc-raccourci-cercle" style={actif ? stylesBarre.raccourciCercleActif : stylesBarre.raccourciCercle} aria-hidden="true">
          <Icone size={20} strokeWidth={1.75} />
        </span>
        <span className="sc-raccourci-libelle">{nom}</span>
        <NavBadge itemId={item.id} badges={badges} style={stylesBarre.raccourciBadge} />
      </button>
    );
  };

  // ── Le titre ou le cercle d'une catégorie ───────────────────────────────
  const rendreTete = (categorie, deplie, contientActif) => {
    const repliActif = !deplie && contientActif;
    const idListe = `sc-cat-liste-${variante}-${categorie.id}`;
    const Icone = getCategorieIcon(categorie.id, categorie.icone);
    if (ordinateur) {
      const contenu = (
        <>
          <span className="sc-menu-cercle sc-menu-cercle--categorie" aria-hidden="true">
            <Icone size={20} strokeWidth={1.75} />
          </span>
          <span className="sc-menu-texte">{categorie.label}</span>
          {/* Nom sous le cercle, dans le rail seulement : le libellé de la
              ligne nomme déjà la catégorie pour le lecteur d'écran. */}
          <span className="sc-menu-nom-rail" aria-hidden="true">{categorie.label}</span>
        </>
      );
      if (toutOuvert) {
        return <div id={`sc-cat-${categorie.id}`} className="sc-menu-ligne sc-menu-ligne--titre">{contenu}</div>;
      }
      // Deux chevrons superposés qui s'échangent en fondu, à la durée du
      // dépli de la liste : la rotation n'est pas un mouvement de l'app
      // (position, échelle et opacité seules).
      return (
        <button
          id={`sc-cat-${categorie.id}`}
          type="button"
          className="sc-nav-categorie sc-menu-ligne sc-menu-ligne--categorie"
          aria-expanded={deplie}
          aria-controls={idListe}
          data-actif-replie={repliActif ? '' : undefined}
          title={menuDeplie ? undefined : categorie.label}
          onClick={() => basculer(categorie.id)}
        >
          {contenu}
          <span className="sc-menu-chevron" aria-hidden="true">
            <ChevronRight size={16} strokeWidth={1.75} className="sc-menu-chevron-ferme" />
            <ChevronDown size={16} strokeWidth={1.75} className="sc-menu-chevron-ouvert" />
          </span>
        </button>
      );
    }
    // Barre de la tablette : le cercle de la catégorie (anneau quand elle
    // est dépliée) et son nom dessous.
    return (
      <button
        type="button"
        className="sc-raccourci sc-raccourci-categorie"
        aria-expanded={deplie}
        aria-controls={idListe}
        data-actif-replie={repliActif ? '' : undefined}
        style={repliActif ? stylesBarre.raccourciActif : stylesBarre.raccourci}
        onClick={() => basculer(categorie.id)}
      >
        <span className="sc-raccourci-cercle" style={repliActif ? stylesBarre.categorieCercleActif : { ...stylesBarre.categorieCercle, ...(deplie ? s.anneau : null) }} aria-hidden="true">
          <Icone size={20} strokeWidth={1.75} />
        </span>
        <span className="sc-raccourci-libelle" style={stylesBarre.categorieLibelle}>{categorie.label}</span>
      </button>
    );
  };

  // Les modules d'une catégorie dépliée sont posés sur l'aplat de sélection
  // (.sc-menu-modules, .sc-barre-modules) ; l'espace qui suit sépare la
  // catégorie suivante.
  const barre = variante === 'barre';
  return (
    <>
      {menu.tete.map((item) => rendreModule(item, true))}
      {menu.categories.map((categorie) => {
        const deplie = toutOuvert || ouverte === categorie.id;
        const contientActif = categorie.items.some(estActif);
        return (
          <div
            key={categorie.id}
            role="group"
            aria-labelledby={ordinateur ? `sc-cat-${categorie.id}` : undefined}
            aria-label={ordinateur ? undefined : categorie.label}
            data-deplie={ordinateur && deplie ? '' : undefined}
            className={ordinateur ? 'sc-menu-groupe' : undefined}
            style={barre ? stylesBarre.groupe : s.groupe}
          >
            {rendreTete(categorie, deplie, contientActif)}
            {deplie && (
              <Deplie
                id={`sc-cat-liste-${variante}-${categorie.id}`}
                className={barre ? 'sc-barre-modules' : 'sc-menu-modules'}
                animer={monteRef.current}
                style={barre ? stylesBarre.groupe : s.groupe}
              >
                {categorie.items.map((item) => rendreModule(item))}
              </Deplie>
            )}
            {deplie && <span className={ordinateur ? 'sc-menu-filet' : undefined} style={ordinateur ? undefined : stylesBarre.filetFin} aria-hidden="true" />}
          </div>
        );
      })}
    </>
  );
}

// Modules d'une catégorie dépliée. Le mouvement se décide au montage : une
// liste déjà là ne rejoue pas son entrée quand le menu se redessine. Les
// entrées arrivent ensemble (.sc-nav-deplie, app.css). La classe de la liste
// porte le fond de la catégorie (.sc-menu-modules, .sc-barre-modules).
function Deplie({ id, className, animer, style, children }) {
  const [anime] = React.useState(animer);
  return <div id={id} className={anime ? `${className} sc-nav-deplie` : className} style={style}>{children}</div>;
}

// Menu de l'ordinateur : la mise en page des lignes et leurs états sont dans
// app.css (.sc-menu-*), parce qu'ils suivent l'état déplié et le survol.
const s = {
  groupe: { display: 'flex', flexDirection: 'column' },
  anneau: { borderColor: 'var(--nav-active)' },
  // Pastille du module (Messages, Groupes) : au coin haut droit du cercle.
  badge: { position: 'absolute', top: -4, left: 28, padding: '1px 5px', zIndex: 3 },
};

// Barre de la tablette : un cercle de 44 px et son libellé court dessous
// (états et libellé sur deux lignes : .sc-raccourci dans app.css). Exportés :
// l'entrée Réglages du pied de la barre (AppLayout) prend les mêmes.
export const stylesBarre = {
  groupe: { display: 'flex', flexDirection: 'column', gap: 8 },
  // Fin d'une catégorie dépliée : l'espace sous son fond (.sc-barre-modules).
  filetFin: { alignSelf: 'center', width: 32, height: 1, margin: '0 0 6px' },
  raccourci: {
    position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, flexShrink: 0,
    width: '100%', minHeight: 44, padding: 0, border: 'none', background: 'none', color: 'var(--nav-text)',
    fontFamily: 'var(--font)', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', lineHeight: 1.2, cursor: 'pointer',
  },
  raccourciCercle: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, flexShrink: 0, borderRadius: 'var(--r-full)', background: 'var(--surface)' },
  raccourciBadge: { position: 'absolute', top: -4, left: '50%', marginLeft: 8, padding: '1px 5px' },
  categorieLibelle: { fontWeight: 'var(--g2)', color: 'var(--text3)' },
};
// Entrée choisie : le cercle prend l'aplat sombre, le libellé l'encre du texte.
stylesBarre.raccourciActif = { ...stylesBarre.raccourci, color: 'var(--text)' };
stylesBarre.raccourciCercleActif = { ...stylesBarre.raccourciCercle, background: 'var(--nav-active)', color: 'var(--nav-text-active)' };
// Cercle d'une catégorie : sur --piste, contour transparent qui devient
// l'anneau de la catégorie dépliée.
stylesBarre.categorieCercle = { ...stylesBarre.raccourciCercle, boxSizing: 'border-box', background: 'var(--piste)', borderWidth: 2, borderStyle: 'solid', borderColor: 'transparent' };
stylesBarre.categorieCercleActif = { ...stylesBarre.categorieCercle, background: 'var(--nav-active)', color: 'var(--nav-text-active)' };
