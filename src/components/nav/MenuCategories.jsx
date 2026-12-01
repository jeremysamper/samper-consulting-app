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
//   rail  : rail de l'ordinateur (76 px). Une capsule par catégorie, son
//           picto et son nom en tête ; le toucher déplie, juste dessous et
//           dans la capsule, les cercles de ses modules, qui sortent du picto
//           de la catégorie l'un après l'autre (02.12.2026, à la demande de
//           Jérémy : plus de menu flottant, la fin de la catégorie et son nom
//           se reconnaissent).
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
    // Rail et barre : en tête de la capsule, le picto de la catégorie et son
    // nom dessous ; le nom complet reste en info-bulle quand il est coupé.
    const Icone = getCategorieIcon(categorie.id);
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
          <span className="sc-nav-categorie-cercle" style={repliActif ? s.railCercleActif : s.railCercle} aria-hidden="true">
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
        <span className="sc-raccourci-cercle" style={repliActif ? stylesBarre.categorieCercleActif : stylesBarre.categorieCercle} aria-hidden="true">
          <Icone size={20} strokeWidth={1.75} />
        </span>
        <span className="sc-raccourci-libelle" style={stylesBarre.categorieLibelle}>{categorie.label}</span>
      </button>
    );
  };

  // Chaque catégorie est une capsule (fond --piste, filet --nav-border) qui
  // porte son nom en tête et ses modules quand elle est dépliée : son bord du
  // bas dit où la catégorie s'arrête (02.12.2026). Repliée, la capsule ne
  // garde que son titre ; elle grandit sur place au dépli, rien ne saute.
  const barre = variante === 'barre';
  const styleCapsule = variante === 'liste' ? s.bloc : barre ? stylesBarre.capsule : s.capsule;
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
            className="sc-nav-capsule"
            aria-labelledby={variante === 'liste' ? `sc-cat-${categorie.id}` : undefined}
            aria-label={variante === 'liste' ? undefined : categorie.label}
            style={styleCapsule}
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
// choisie. La capsule d'une catégorie est sur --piste, cerclée de
// --nav-border : les cercles blancs des modules s'y détachent, le picto de la
// catégorie y est posé sans cercle.
const s = {
  liste: { display: 'flex', flexDirection: 'column' },
  // Menu à libellés : un bloc arrondi par catégorie, titre compris.
  bloc: { display: 'flex', flexDirection: 'column', marginTop: 6, padding: 3, boxSizing: 'border-box', borderRadius: 'var(--r-lg)', background: 'var(--piste)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--nav-border)' },
  // Rail : une capsule de 72 px, arrondie aux deux bouts. Sa largeur est celle
  // du plus long nom, « Administratif » (mesuré le 02.12.2026 : 70 px en
  // graisse normale à 12 px, 74 px en --g3), qui tient ainsi sans être coupé.
  capsule: { display: 'flex', flexDirection: 'column', alignItems: 'stretch', width: 72, flexShrink: 0, boxSizing: 'border-box', margin: '2px auto 8px', paddingTop: 4, borderRadius: 'var(--r-full)', background: 'var(--piste)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--nav-border)' },
  navItem: { display: 'flex', alignItems: 'center', gap: 9, padding: '9px 14px', borderRadius: 'var(--r-full)', border: 'none', background: 'none', color: 'var(--nav-text)', cursor: 'pointer', fontSize: 13, fontWeight: 'var(--g2)', position: 'relative', transition: 'background .15s,color .15s,box-shadow .15s,scale var(--mvt-1) var(--courbe-ressort)', fontFamily: 'var(--font)', width: '100%', textAlign: 'left', marginBottom: 1 },
  navItemRetrait: { paddingLeft: 22 },
  navActive: { background: 'var(--nav-active)', color: 'var(--nav-text-active)' },
  navLabel: { flex: 1, minWidth: 0, textAlign: 'left', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  titre: { display: 'flex', alignItems: 'center', gap: 9, padding: '9px 11px', borderRadius: 'var(--r-full)', border: 'none', background: 'none', color: 'var(--nav-text)', cursor: 'pointer', fontSize: 13, fontWeight: 'var(--g3)', position: 'relative', transition: 'background .15s,color .15s,scale var(--mvt-1) var(--courbe-ressort)', fontFamily: 'var(--font)', width: '100%', textAlign: 'left' },
  titreFixe: { padding: '8px 11px 4px', fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: 'var(--text3)' },
  chevron: { flexShrink: 0, color: 'var(--text3)' },
  chevronActif: { flexShrink: 0, color: 'inherit' },
  railItem: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, flexShrink: 0, margin: '0 auto 6px', padding: 0, borderRadius: '50%', border: 'none', background: 'var(--surface)', color: 'var(--nav-text)', cursor: 'pointer', position: 'relative', transition: 'background .15s,color .15s,scale var(--mvt-1) var(--courbe-ressort)' },
  // Tête de capsule du rail : le picto de la catégorie, son nom dessous. Le
  // cercle ne prend un fond qu'au survol (app.css) ou quand la catégorie
  // repliée contient le module ouvert (railCercleActif).
  railCategorie: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, width: '100%', boxSizing: 'border-box', margin: 0, padding: '0 1px 6px', border: 'none', background: 'none', color: 'var(--nav-text)', cursor: 'pointer', position: 'relative', fontFamily: 'var(--font)' },
  railCercle: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, flexShrink: 0, borderRadius: '50%', background: 'transparent', color: 'var(--nav-text)', transition: 'background .15s,color .15s' },
  railNom: { maxWidth: '100%', fontSize: 'var(--t1)', fontWeight: 'var(--g1)', letterSpacing: '-0.2px', lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  railBadge: { position: 'absolute', top: -4, right: -6, padding: '1px 5px' },
  libelleCache: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 },
};
s.railCercleActif = { ...s.railCercle, background: 'var(--nav-active)', color: 'var(--nav-text-active)' };

// Barre de la tablette : un cercle de 44 px et son libellé court dessous
// (états et libellé sur deux lignes : .sc-raccourci dans app.css). Exportés :
// l'entrée Réglages du pied de la barre (AppLayout) prend les mêmes.
export const stylesBarre = {
  groupe: { display: 'flex', flexDirection: 'column', gap: 8 },
  // Capsule d'une catégorie (voir s.capsule), à la largeur de la barre.
  capsule: { display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0, boxSizing: 'border-box', padding: '6px 0 8px', borderRadius: 'var(--r-xl)', background: 'var(--piste)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--nav-border)' },
  raccourci: {
    position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, flexShrink: 0,
    width: '100%', minHeight: 44, padding: 0, border: 'none', background: 'none', color: 'var(--nav-text)',
    fontFamily: 'var(--font)', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', lineHeight: 1.2, cursor: 'pointer',
  },
  raccourciCercle: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, flexShrink: 0, borderRadius: '50%', background: 'var(--surface)' },
  raccourciBadge: { position: 'absolute', top: -4, left: '50%', marginLeft: 8, padding: '1px 5px' },
  categorieLibelle: { fontWeight: 'var(--g3)' },
};
// Entrée choisie : le cercle prend l'aplat sombre, le libellé l'encre du texte.
stylesBarre.raccourciActif = { ...stylesBarre.raccourci, color: 'var(--text)' };
stylesBarre.raccourciCercleActif = { ...stylesBarre.raccourciCercle, background: 'var(--nav-active)', color: 'var(--nav-text-active)' };
// Picto de la catégorie en tête de capsule : sans cercle, sauf repliée avec le
// module ouvert dedans.
stylesBarre.categorieCercle = { ...stylesBarre.raccourciCercle, background: 'transparent' };
stylesBarre.categorieCercleActif = { ...stylesBarre.raccourciCercle, background: 'var(--nav-active)', color: 'var(--nav-text-active)' };
