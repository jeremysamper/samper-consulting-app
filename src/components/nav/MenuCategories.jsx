import React from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import NavBadge from './NavBadge.jsx';
import { getCategorieIcon, getModuleIcon } from '../../modules/moduleIcons.js';

// ─────────────────────────────────────────────────────────────────────────────
// Menu des modules rangé en catégories (refonte de la navigation, 01.12.2026) :
// un seul composant pour les trois menus de la coque, qui ne diffèrent que par
// la place.
//
//   liste : menu déplié de l'ordinateur (234 px). Le tableau de bord en tête,
//           puis un titre par catégorie qui la déplie ou la replie, une seule
//           dépliée à la fois (useCategorieOuverte). Pas de picto devant les
//           libellés.
//   rail  : rail de l'ordinateur (76 px). Les cercles des catégories en haut
//           (leur picto, leur nom en info-bulle), toujours en vue ; sous un
//           filet, les cercles des modules de la catégorie dépliée, dont le
//           cercle porte un anneau. Toucher le cercle d'une catégorie ouvre
//           son menu flottant, avec les libellés.
//   barre : barre de la tablette (88 px). Comme le rail, avec le nom court
//           sous chaque cercle ; menu flottant aux lignes plus hautes.
//
// Une personne qui n'a que deux catégories les voit toutes deux dépliées, sans
// titre à toucher : son menu tient déjà en entier.
// La catégorie repliée qui contient le module ouvert prend l'aplat de l'entrée
// choisie (data-actif-replie), que la pilule qui glisse de la coque rejoint.
// ─────────────────────────────────────────────────────────────────────────────

export default function MenuCategories({ variante = 'liste', menu, currentPage, onNavigate, getLabel, badges, ouverte, basculer }) {
  const [flottant, setFlottant] = React.useState(null); // { id, rect, declencheur }
  // Une catégorie dépliée après le premier rendu entre en mouvement ; celles
  // du démarrage sont posées sans mouvement.
  const monteRef = React.useRef(false);
  React.useEffect(() => { monteRef.current = true; }, []);
  React.useEffect(() => { setFlottant(null); }, [currentPage, variante]);

  const toutOuvert = menu.categories.length <= 2;
  const estActif = (item) => currentPage === item.id || (currentPage === 'accueil' && item.id === 'dashboard');
  const libelle = (item) => getLabel(item.id, variante === 'barre' ? (item.mobileLabel || item.label) : item.label);
  const ouvrirFlottant = (categorie, e) => {
    const declencheur = e.currentTarget;
    const rect = declencheur.getBoundingClientRect();
    setFlottant((avant) => (avant?.id === categorie.id ? null : { id: categorie.id, rect, declencheur }));
  };

  // ── Une entrée de module ────────────────────────────────────────────────
  const rendreModule = (item, enRetrait = false) => {
    const actif = estActif(item);
    const nom = libelle(item);
    if (variante === 'liste') {
      return (
        <button
          key={item.id}
          type="button"
          className="sc-nav-item"
          style={{ ...s.navItem, ...(enRetrait ? s.navItemRetrait : null), ...(actif ? s.navActive : null) }}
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
          style={{ ...s.railItem, ...(actif ? s.navActive : null) }}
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
          aria-controls={`sc-cat-liste-${categorie.id}`}
          data-actif-replie={repliActif ? '' : undefined}
          style={{ ...s.titre, ...(repliActif ? s.navActive : null) }}
          onClick={() => basculer(categorie.id)}
        >
          <span className="sc-nav-libelle" style={s.navLabel}>{categorie.label}</span>
          <Chevron size={16} strokeWidth={1.75} aria-hidden="true" style={repliActif ? s.chevronActif : s.chevron} />
        </button>
      );
    }
    const Icone = getCategorieIcon(categorie.id);
    const ouvert = flottant?.id === categorie.id;
    if (variante === 'rail') {
      return (
        <button
          key={categorie.id}
          type="button"
          className="sc-nav-categorie"
          aria-haspopup="menu"
          aria-expanded={ouvert}
          data-actif-replie={repliActif ? '' : undefined}
          title={categorie.label}
          aria-label={categorie.label}
          style={{ ...s.railCategorie, ...(deplie ? s.anneau : null), ...(repliActif ? s.navActive : null) }}
          onClick={(e) => ouvrirFlottant(categorie, e)}
        >
          <Icone size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
      );
    }
    return (
      <button
        key={categorie.id}
        type="button"
        className="sc-raccourci sc-raccourci-categorie"
        aria-haspopup="menu"
        aria-expanded={ouvert}
        data-actif-replie={repliActif ? '' : undefined}
        style={repliActif ? stylesBarre.raccourciActif : stylesBarre.raccourci}
        onClick={(e) => ouvrirFlottant(categorie, e)}
      >
        <span
          className="sc-raccourci-cercle"
          style={repliActif ? stylesBarre.categorieCercleActif : { ...stylesBarre.categorieCercle, ...(deplie ? s.anneau : null) }}
          aria-hidden="true"
        >
          <Icone size={20} strokeWidth={1.75} />
        </span>
        <span className="sc-raccourci-libelle" style={stylesBarre.categorieLibelle}>{categorie.label}</span>
      </button>
    );
  };

  const categorieFlottante = flottant ? menu.categories.find((c) => c.id === flottant.id) : null;
  const flottantRendu = categorieFlottante && (
    <MenuFlottant
      categorie={categorieFlottante}
      rect={flottant.rect}
      declencheur={flottant.declencheur}
      grand={variante === 'barre'}
      estActif={estActif}
      getLabel={getLabel}
      badges={badges}
      onChoisir={(id) => { setFlottant(null); onNavigate(id); }}
      onFermer={(rendreFocus) => {
        const declencheur = flottant.declencheur;
        setFlottant(null);
        if (rendreFocus) declencheur?.focus();
      }}
    />
  );

  // Rail et barre : les cercles des catégories d'abord, toujours en vue sans
  // défiler, puis, sous un filet, les modules de la catégorie dépliée (des
  // deux quand la personne n'en a que deux). Le cercle de la catégorie
  // dépliée porte un anneau.
  if (variante !== 'liste') {
    const depliees = menu.categories.filter((c) => toutOuvert || ouverte === c.id);
    const barre = variante === 'barre';
    return (
      <>
        {menu.tete.map((item) => rendreModule(item))}
        <div role="group" aria-label="Catégories" style={barre ? stylesBarre.groupe : s.groupe}>
          {menu.categories.map((categorie) => rendreTete(categorie, depliees.includes(categorie), categorie.items.some(estActif)))}
        </div>
        {depliees.map((categorie) => (
          <div key={categorie.id} role="group" aria-label={categorie.label} style={barre ? stylesBarre.groupe : s.groupe}>
            <span style={barre ? stylesBarre.filet : s.railFilet} aria-hidden="true" />
            <Deplie key={categorie.id} animer={monteRef.current} style={barre ? stylesBarre.groupe : s.liste}>
              {categorie.items.map((item) => rendreModule(item, true))}
            </Deplie>
          </div>
        ))}
        {flottantRendu}
      </>
    );
  }

  return (
    <>
      {menu.tete.map((item) => rendreModule(item))}
      {menu.categories.map((categorie) => {
        const deplie = toutOuvert || ouverte === categorie.id;
        const contientActif = categorie.items.some(estActif);
        return (
          <div key={categorie.id} role="group" aria-labelledby={`sc-cat-${categorie.id}`} style={s.groupe}>
            {rendreTete(categorie, deplie, contientActif)}
            {deplie && (
              <Deplie id={`sc-cat-liste-${categorie.id}`} animer={monteRef.current} style={s.liste}>
                {categorie.items.map((item) => rendreModule(item, true))}
              </Deplie>
            )}
          </div>
        );
      })}
    </>
  );
}

// Liste dépliée d'une catégorie. Le mouvement se décide au montage : une
// liste déjà là ne rejoue pas son entrée quand le menu se redessine.
function Deplie({ id, animer, style, children }) {
  const [anime] = React.useState(animer);
  return <div id={id} className={anime ? 'mvt-naissance' : undefined} style={style}>{children}</div>;
}

// ── Menu flottant d'une catégorie (rail et barre) ─────────────────────────
// Posé à droite du cercle touché, en portail ; Échap, un toucher ailleurs ou
// un choix le referment. Flèches haut et bas, Début et Fin au clavier.
function MenuFlottant({ categorie, rect, declencheur, grand, estActif, getLabel, badges, onChoisir, onFermer }) {
  const ref = React.useRef(null);
  const [pos, setPos] = React.useState({ top: rect.top, left: rect.right + 8 });
  const onFermerRef = React.useRef(onFermer);
  React.useEffect(() => { onFermerRef.current = onFermer; });

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const marge = 8;
    const top = Math.max(marge, Math.min(rect.top, window.innerHeight - el.offsetHeight - marge));
    setPos({ top, left: rect.right + 8 });
    (el.querySelector('[aria-current="page"]') || el.querySelector('[role="menuitem"]'))?.focus({ preventScroll: true });
  }, [rect]);

  React.useEffect(() => {
    const dehors = (e) => {
      if (ref.current?.contains(e.target) || declencheur?.contains(e.target)) return;
      onFermerRef.current(false);
    };
    const touche = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      onFermerRef.current(true);
    };
    const redimension = () => onFermerRef.current(false);
    document.addEventListener('pointerdown', dehors, true);
    document.addEventListener('keydown', touche);
    window.addEventListener('resize', redimension);
    return () => {
      document.removeEventListener('pointerdown', dehors, true);
      document.removeEventListener('keydown', touche);
      window.removeEventListener('resize', redimension);
    };
  }, [declencheur]);

  const clavier = (e) => {
    const entrees = [...(ref.current?.querySelectorAll('[role="menuitem"]') || [])];
    const i = entrees.indexOf(document.activeElement);
    let cible = null;
    if (e.key === 'ArrowDown') cible = entrees[(i + 1) % entrees.length];
    else if (e.key === 'ArrowUp') cible = entrees[(i - 1 + entrees.length) % entrees.length];
    else if (e.key === 'Home') cible = entrees[0];
    else if (e.key === 'End') cible = entrees[entrees.length - 1];
    else if (e.key === 'Tab') { onFermerRef.current(false); return; }
    if (cible) { e.preventDefault(); cible.focus(); }
  };

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={categorie.label}
      className="sc-nav-flottant"
      style={{ ...s.flottant, top: pos.top, left: pos.left }}
      onKeyDown={clavier}
    >
      <div style={s.flottantTitre} aria-hidden="true">{categorie.label}</div>
      {categorie.items.map((item) => {
        const actif = estActif(item);
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            className="sc-nav-flottant-item"
            aria-current={actif ? 'page' : undefined}
            style={{ ...s.flottantItem, ...(grand ? s.flottantItemGrand : null), ...(actif ? s.navActive : null) }}
            onClick={() => onChoisir(item.id)}
          >
            <span style={s.navLabel}>{getLabel(item.id, item.label)}</span>
            <NavBadge itemId={item.id} badges={badges} />
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

// Les entrées reprennent les styles du menu d'avant (AppLayout) : pilules,
// cercles de 44 px à la couleur des cartes, aplat --nav-active pour l'entrée
// choisie. Le cercle d'une catégorie est sur --piste : il se distingue des
// cercles des modules.
const s = {
  groupe: { display: 'flex', flexDirection: 'column' },
  liste: { display: 'flex', flexDirection: 'column' },
  navItem: { display: 'flex', alignItems: 'center', gap: 9, padding: '9px 14px', borderRadius: 'var(--r-full)', border: 'none', background: 'none', color: 'var(--nav-text)', cursor: 'pointer', fontSize: 13, fontWeight: 'var(--g2)', position: 'relative', transition: 'background .15s,color .15s,box-shadow .15s,scale var(--mvt-1) var(--courbe-ressort)', fontFamily: 'var(--font)', width: '100%', textAlign: 'left', marginBottom: 1 },
  navItemRetrait: { paddingLeft: 26 },
  navActive: { background: 'var(--nav-active)', color: 'var(--nav-text-active)' },
  navLabel: { flex: 1, minWidth: 0, textAlign: 'left', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  titre: { display: 'flex', alignItems: 'center', gap: 9, padding: '9px 14px', marginTop: 4, borderRadius: 'var(--r-full)', border: 'none', background: 'none', color: 'var(--nav-text)', cursor: 'pointer', fontSize: 13, fontWeight: 'var(--g3)', position: 'relative', transition: 'background .15s,color .15s,scale var(--mvt-1) var(--courbe-ressort)', fontFamily: 'var(--font)', width: '100%', textAlign: 'left' },
  titreFixe: { padding: '12px 14px 4px', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text3)' },
  chevron: { flexShrink: 0, color: 'var(--text3)' },
  chevronActif: { flexShrink: 0, color: 'inherit' },
  railItem: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, flexShrink: 0, margin: '0 auto 6px', padding: 0, borderRadius: '50%', border: 'none', background: 'var(--surface)', color: 'var(--nav-text)', cursor: 'pointer', position: 'relative', transition: 'background .15s,color .15s,scale var(--mvt-1) var(--courbe-ressort)' },
  // Cercle d'une catégorie : sur --piste, un contour transparent qui devient
  // l'anneau de la catégorie dépliée (s.anneau).
  railCategorie: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, boxSizing: 'border-box', flexShrink: 0, margin: '0 auto 6px', padding: 0, borderRadius: '50%', borderWidth: 2, borderStyle: 'solid', borderColor: 'transparent', background: 'var(--piste)', color: 'var(--nav-text)', cursor: 'pointer', position: 'relative', transition: 'background .15s,color .15s,border-color .15s,scale var(--mvt-1) var(--courbe-ressort)' },
  anneau: { borderColor: 'var(--nav-active)' },
  railFilet: { alignSelf: 'center', width: 32, height: 1, margin: '2px 0 10px', background: 'var(--nav-border)' },
  railBadge: { position: 'absolute', top: -4, right: -6, padding: '1px 5px' },
  libelleCache: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 },
  flottant: { position: 'fixed', zIndex: 300, minWidth: 220, maxWidth: 300, maxHeight: 'calc(100vh - 16px)', overflowY: 'auto', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 2, padding: 6, background: 'var(--surface)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)', borderRadius: 'var(--r)', boxShadow: 'var(--sh-lg)', fontFamily: 'var(--font)' },
  flottantTitre: { padding: '6px 10px 4px', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text3)' },
  flottantItem: { display: 'flex', alignItems: 'center', gap: 9, minHeight: 'var(--ligne)', padding: '0 12px', borderRadius: 'var(--r)', border: 'none', background: 'none', color: 'var(--nav-text)', cursor: 'pointer', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', fontFamily: 'var(--font)', width: '100%', textAlign: 'left', boxSizing: 'border-box', transition: 'background .15s,color .15s,scale var(--mvt-1) var(--courbe-ressort)' },
  flottantItemGrand: { minHeight: 'var(--ligne-aeree)' },
};

// Barre de la tablette : un cercle de 44 px et son libellé court dessous
// (états et libellé sur deux lignes : .sc-raccourci dans app.css). Exportés :
// l'entrée Réglages du pied de la barre (AppLayout) prend les mêmes.
export const stylesBarre = {
  groupe: { display: 'flex', flexDirection: 'column', gap: 8 },
  filet: { alignSelf: 'center', width: 32, height: 1, margin: '2px 0', background: 'var(--nav-border)' },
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
stylesBarre.categorieCercle = { ...stylesBarre.raccourciCercle, boxSizing: 'border-box', background: 'var(--piste)', borderWidth: 2, borderStyle: 'solid', borderColor: 'transparent' };
stylesBarre.categorieCercleActif = { ...stylesBarre.categorieCercle, background: 'var(--nav-active)', color: 'var(--nav-text-active)' };
