import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import NavBadge from './NavBadge.jsx';
import { getCategorieIcon, getModuleIcon } from '../../modules/moduleIcons.js';

// ─────────────────────────────────────────────────────────────────────────────
// Menu des modules rangé en catégories (refonte de la navigation, 01.12.2026) :
// un seul composant pour les trois menus de la coque, qui ne diffèrent que par
// la place.
//
//   liste : menu déplié de l'ordinateur (234 px). Le tableau de bord en tête,
//           puis un titre par catégorie qui la déplie ou la replie. Pas de
//           picto devant les libellés.
//   rail  : rail de l'ordinateur (76 px). Un cercle par catégorie sur
//           --piste, son nom en petit dessous ; le toucher déplie, juste
//           dessous, les cercles de ses modules, qui sortent du cercle de la
//           catégorie l'un après l'autre. Le cercle de la catégorie dépliée
//           porte un anneau, et un filet court marque la fin de ses modules
//           (02.12.2026, à la demande de Jérémy : ni menu flottant, ni
//           capsule, mais le nom et la fin de la catégorie lisibles).
//   barre : barre de la tablette (88 px). Comme le rail, avec le nom court
//           sous chaque cercle.
//
// Une seule catégorie dépliée à la fois (useCategorieOuverte) : arriver sur un
// module déplie la sienne. Dans le menu à libellés, une personne qui n'a que
// deux catégories les voit toutes deux dépliées, sous un simple titre.
// La catégorie repliée qui contient le module ouvert prend l'aplat de l'entrée
// choisie (data-actif-replie), que la pilule qui glisse de la coque rejoint.
// ─────────────────────────────────────────────────────────────────────────────

export default function MenuCategories({ variante = 'liste', menu, currentPage, onNavigate, getLabel, badges, ouverte, basculer }) {
  // Une catégorie dépliée après le premier rendu entre en mouvement ; celles
  // du démarrage sont posées sans mouvement.
  const monteRef = React.useRef(false);
  React.useEffect(() => { monteRef.current = true; }, []);

  const toutOuvert = variante === 'liste' && menu.categories.length <= 2;
  const estActif = (item) => currentPage === item.id || (currentPage === 'accueil' && item.id === 'dashboard');
  const libelle = (item) => getLabel(item.id, variante === 'barre' ? (item.mobileLabel || item.label) : item.label);

  // ── Une entrée de module ────────────────────────────────────────────────
  // rang : place dans la catégorie dépliée, lue par la cascade d'apparition
  // (--rang, .sc-nav-deplie dans app.css).
  const rendreModule = (item, rang = null) => {
    const actif = estActif(item);
    const nom = libelle(item);
    const cascade = rang == null ? null : { '--rang': rang };
    if (variante === 'liste') {
      return (
        <button
          key={item.id}
          type="button"
          className="sc-nav-item"
          style={{ ...s.navItem, ...(rang == null ? null : s.navItemRetrait), ...(actif ? s.navActive : null), ...cascade }}
          aria-current={actif ? 'page' : undefined}
          onClick={() => onNavigate(item.id)}
        >
          <span className="sc-nav-libelle" style={s.navLabel}>{nom}</span>
          <NavBadge itemId={item.id} badges={badges} />
        </button>
      );
    }
    const Icone = getModuleIcon(item.id);
    if (variante === 'rail') {
      return (
        <button
          key={item.id}
          type="button"
          className="sc-nav-item"
          style={{ ...s.railItem, ...(actif ? s.navActive : null), ...cascade }}
          aria-current={actif ? 'page' : undefined}
          title={nom}
          aria-label={nom}
          onClick={() => onNavigate(item.id)}
        >
          <Icone size={20} strokeWidth={1.75} aria-hidden="true" />
          <span style={s.libelleCache}>{nom}</span>
          <NavBadge itemId={item.id} badges={badges} style={s.railBadge} />
        </button>
      );
    }
    return (
      <button
        key={item.id}
        type="button"
        className="sc-raccourci"
        data-module-id={item.id}
        style={{ ...(actif ? stylesBarre.raccourciActif : stylesBarre.raccourci), ...cascade }}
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
    if (variante === 'liste') {
      if (toutOuvert) {
        return <div id={`sc-cat-${categorie.id}`} style={s.titreFixe}>{categorie.label}</div>;
      }
      const Chevron = deplie ? ChevronDown : ChevronRight;
      return (
        <button
          id={`sc-cat-${categorie.id}`}
          type="button"
          className="sc-nav-categorie"
          aria-expanded={deplie}
          aria-controls={idListe}
          data-actif-replie={repliActif ? '' : undefined}
          style={{ ...s.titre, ...(repliActif ? s.navActive : null) }}
          onClick={() => basculer(categorie.id)}
        >
          <span className="sc-nav-libelle" style={s.navLabel}>{categorie.label}</span>
          <Chevron size={16} strokeWidth={1.75} aria-hidden="true" style={repliActif ? s.chevronActif : s.chevron} />
        </button>
      );
    }
    // Rail et barre : le cercle de la catégorie (anneau quand elle est
    // dépliée) et son nom dessous ; le nom complet reste en info-bulle.
    const Icone = getCategorieIcon(categorie.id, categorie.icone);
    if (variante === 'rail') {
      return (
        <button
          type="button"
          className="sc-nav-categorie sc-nav-categorie-rail"
          aria-expanded={deplie}
          aria-controls={idListe}
          data-actif-replie={repliActif ? '' : undefined}
          title={categorie.label}
          style={s.railCategorie}
          onClick={() => basculer(categorie.id)}
        >
          <span className="sc-nav-categorie-cercle" style={repliActif ? s.railCercleActif : { ...s.railCercle, ...(deplie ? s.anneau : null) }} aria-hidden="true">
            <Icone size={20} strokeWidth={1.75} />
          </span>
          <span style={s.railNom}>{categorie.label}</span>
        </button>
      );
    }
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

  // Sans fond ni cadre : la fin d'une catégorie dépliée est un filet fin
  // (--nav-border) posé après son dernier module.
  const barre = variante === 'barre';
  const filetFin = variante === 'liste' ? s.filetListe : barre ? stylesBarre.filetFin : s.filetRail;
  return (
    <>
      {menu.tete.map((item) => rendreModule(item))}
      {menu.categories.map((categorie) => {
        const deplie = toutOuvert || ouverte === categorie.id;
        const contientActif = categorie.items.some(estActif);
        return (
          <div
            key={categorie.id}
            role="group"
            aria-labelledby={variante === 'liste' ? `sc-cat-${categorie.id}` : undefined}
            aria-label={variante === 'liste' ? undefined : categorie.label}
            style={barre ? stylesBarre.groupe : s.groupe}
          >
            {rendreTete(categorie, deplie, contientActif)}
            {deplie && (
              <Deplie
                id={`sc-cat-liste-${variante}-${categorie.id}`}
                animer={monteRef.current}
                liste={variante === 'liste'}
                style={barre ? stylesBarre.groupe : s.liste}
              >
                {categorie.items.map((item, rang) => rendreModule(item, rang))}
              </Deplie>
            )}
            {deplie && <span style={filetFin} aria-hidden="true" />}
          </div>
        );
      })}
    </>
  );
}

// Modules d'une catégorie dépliée. Le mouvement se décide au montage : une
// liste déjà là ne rejoue pas son entrée quand le menu se redessine. Les
// entrées sortent l'une après l'autre (.sc-nav-deplie, app.css) ; dans le
// menu à libellés, elles glissent sans changer d'échelle.
function Deplie({ id, animer, liste, style, children }) {
  const [anime] = React.useState(animer);
  const classe = anime ? (liste ? 'sc-nav-deplie sc-nav-deplie-liste' : 'sc-nav-deplie') : undefined;
  return <div id={id} className={classe} style={style}>{children}</div>;
}

// Les entrées reprennent les styles du menu d'avant (AppLayout) : pilules,
// cercles de 44 px à la couleur des cartes, aplat --nav-active pour l'entrée
// choisie. Le cercle d'une catégorie est sur --piste : il se distingue des
// cercles blancs des modules ; son nom est un petit libellé discret.
const s = {
  groupe: { display: 'flex', flexDirection: 'column' },
  liste: { display: 'flex', flexDirection: 'column' },
  // Fin d'une catégorie dépliée : un filet fin, court dans le rail.
  filetRail: { alignSelf: 'center', width: 28, height: 1, margin: '2px 0 12px', background: 'var(--nav-border)' },
  filetListe: { height: 1, margin: '5px 14px 7px', background: 'var(--nav-border)' },
  anneau: { borderColor: 'var(--nav-active)' },
  navItem: { display: 'flex', alignItems: 'center', gap: 9, padding: '9px 14px', borderRadius: 'var(--r-full)', border: 'none', background: 'none', color: 'var(--nav-text)', cursor: 'pointer', fontSize: 13, fontWeight: 'var(--g2)', position: 'relative', transition: 'background .15s,color .15s,box-shadow .15s,scale var(--mvt-1) var(--courbe-ressort)', fontFamily: 'var(--font)', width: '100%', textAlign: 'left', marginBottom: 1 },
  navItemRetrait: { paddingLeft: 22 },
  navActive: { background: 'var(--nav-active)', color: 'var(--nav-text-active)' },
  navLabel: { flex: 1, minWidth: 0, textAlign: 'left', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  titre: { display: 'flex', alignItems: 'center', gap: 9, padding: '9px 14px', marginTop: 2, borderRadius: 'var(--r-full)', border: 'none', background: 'none', color: 'var(--nav-text)', cursor: 'pointer', fontSize: 13, fontWeight: 'var(--g3)', position: 'relative', transition: 'background .15s,color .15s,scale var(--mvt-1) var(--courbe-ressort)', fontFamily: 'var(--font)', width: '100%', textAlign: 'left' },
  titreFixe: { padding: '12px 14px 4px', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text3)' },
  chevron: { flexShrink: 0, color: 'var(--text3)' },
  chevronActif: { flexShrink: 0, color: 'inherit' },
  railItem: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, flexShrink: 0, margin: '0 auto 6px', padding: 0, borderRadius: '50%', border: 'none', background: 'var(--surface)', color: 'var(--nav-text)', cursor: 'pointer', position: 'relative', transition: 'background .15s,color .15s,scale var(--mvt-1) var(--courbe-ressort)' },
  // Catégorie du rail : son cercle sur --piste (contour transparent qui
  // devient l'anneau de la catégorie dépliée), son nom en petit dessous, en
  // graisse normale et resserré pour qu'« Administratif » tienne dans les
  // 76 px du rail (mesuré le 02.12.2026 : 67 px).
  railCategorie: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, width: '100%', boxSizing: 'border-box', margin: '2px 0 8px', padding: '0 2px', border: 'none', background: 'none', color: 'var(--nav-text)', cursor: 'pointer', position: 'relative', fontFamily: 'var(--font)' },
  railCercle: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, boxSizing: 'border-box', flexShrink: 0, borderRadius: '50%', borderWidth: 2, borderStyle: 'solid', borderColor: 'transparent', background: 'var(--piste)', color: 'var(--nav-text)', transition: 'background .15s,color .15s,border-color .15s' },
  railNom: { maxWidth: '100%', fontSize: 'var(--t1)', fontWeight: 'var(--g1)', letterSpacing: '-0.2px', lineHeight: 1.2, color: 'var(--text3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  railBadge: { position: 'absolute', top: -4, right: -6, padding: '1px 5px' },
  libelleCache: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 },
};
s.railCercleActif = { ...s.railCercle, background: 'var(--nav-active)', color: 'var(--nav-text-active)' };

// Barre de la tablette : un cercle de 44 px et son libellé court dessous
// (états et libellé sur deux lignes : .sc-raccourci dans app.css). Exportés :
// l'entrée Réglages du pied de la barre (AppLayout) prend les mêmes.
export const stylesBarre = {
  groupe: { display: 'flex', flexDirection: 'column', gap: 8 },
  // Fin d'une catégorie dépliée : un filet court sous son dernier module.
  filetFin: { alignSelf: 'center', width: 32, height: 1, margin: '0 0 6px', background: 'var(--nav-border)' },
  raccourci: {
    position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, flexShrink: 0,
    width: '100%', minHeight: 44, padding: 0, border: 'none', background: 'none', color: 'var(--nav-text)',
    fontFamily: 'var(--font)', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', lineHeight: 1.2, cursor: 'pointer',
  },
  raccourciCercle: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, flexShrink: 0, borderRadius: '50%', background: 'var(--surface)' },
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
