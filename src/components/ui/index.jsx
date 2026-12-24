import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import SegmentedTabs from './SegmentedTabs.jsx';
import PiluleDeroulante from './PiluleDeroulante.jsx';

export { SegmentedTabs, PiluleDeroulante };
export { Anneau, Arc, Barres } from './Graphiques.jsx';
export { default as ChoixFiltre } from './ChoixFiltre.jsx';
export { default as Coche } from './Coche.jsx';
export { default as NavPeriode } from './NavPeriode.jsx';

// Primitives de la direction en bandeaux (.claude/rules/direction-galet.md).
// Elles disent elles-mêmes leur fond, leur retrait et leur graisse, par les
// jetons de src/styles/app.css : un écran qui passe par elles naît dans la
// direction, sans attendre qu'une règle globale le rattrape.

// Panneau (Card) : un groupe de l'écran. C'est un bandeau : son fond va d'un
// bord à l'autre de la page, sans contour, sans ombre et sans angle arrondi, et
// son contenu reste aligné sur la marge. Le fond est peint par app.css
// (« Bandeaux »), qui choisit aussi son ton. Dans un export PDF, les mêmes
// jetons rendent la carte d'avant, au pixel. data-cadre la soustrait à la règle
// « Plus de carrés » d'app.css.
//   as : la balise (`section` pour un groupe qui porte son titre)
export function Card({ children, style = {}, onClick, as: Balise = 'div', className = '', ...props }) {
  return (
    <Balise
      onClick={onClick}
      data-cadre=""
      /* Les états hover/active vivent dans app.css (.ui-card--clickable) :
         impossible de les écrire en style inline. */
      className={`${onClick ? 'ui-card ui-card--clickable' : 'ui-card'}${className ? ` ${className}` : ''}`}
      style={{
        background: 'var(--pan-fond)',
        borderWidth: 'var(--pan-trait)',
        borderStyle: 'solid',
        borderColor: 'var(--pan-bord)',
        borderRadius: 'var(--pan-rayon)',
        boxShadow: 'var(--pan-ombre)',
        padding: 'var(--pan-retrait)',
        cursor: onClick ? 'pointer' : 'default',
        ...style
      }}
      {...props}
    >
      {children}
    </Balise>
  );
}

export const Panneau = Card;

// Le choix en cours d'une rangée écrite à la main (un motif, une formule, une
// langue) : un mot à l'encre pleine et un trait court dessous, jamais un aplat.
// À étaler sur le bouton choisi ; app.css (« --choisi ») écrit le reste.
export const choisiStyle = { '--choisi': 1 };

// Ligne de liste : le style partagé des éléments d'une liste (une fiche, un
// produit, une personne). Ni filet ni cadre : l'espace et l'alignement
// séparent (un export PDF garde son filet, --trait-liste). Hauteur : 48 px
// (--ligne-aeree) là où les gestes de l'écran tiennent aux trois postes,
// 44 px (--ligne) sinon, avec `serree`. `derniere` retire le filet de la
// dernière ligne d'un export.
export function ligneStyle({ serree = false, derniere = false } = {}) {
  return {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    minHeight: serree ? 'var(--ligne)' : 'var(--ligne-aeree)',
    minWidth: 0,
    borderBottomWidth: derniere ? 0 : 1,
    borderBottomStyle: 'solid',
    borderBottomColor: 'var(--trait-liste)',
    color: 'var(--text)',
    fontSize: 'var(--t2)',
  };
}

// choisi (vrai ou faux) : le bouton est un choix parmi d'autres, un mot que
// son trait souligne quand il est retenu. Il remplace variant.
export function Btn({
  children,
  variant = 'ghost',
  choisi,
  small = false,
  onClick,
  disabled = false,
  style = {},
  type = 'button',
  title,
  ariaLabel,
  className = '',
  ...props
}) {
  /* Contour toujours écrit en borderWidth, borderStyle et borderColor, jamais
     par le raccourci border : un appelant peut changer la seule couleur sans
     que React avertisse (npm run lint:borders). */
  const variants = {
    /* Action principale : l'aplat sombre (pétrole en clair, aqua en sombre),
       sans dégradé ni ombre, en graisse --g3. */
    primary: { background: 'var(--accent)', color: 'var(--on-accent)', borderColor: 'var(--accent)', fontWeight: 'var(--g3)' },
    /* Tout le reste s'écrit à même la page, sans fond ni contour : un seul
       bouton plein par écran (22.12.2026, à la demande de Jérémy). La bordure
       transparente garde la hauteur. */
    ghost: { background: 'transparent', color: 'var(--lien)', borderColor: 'transparent', fontWeight: 'var(--g3)' },
    danger: { background: 'transparent', color: 'var(--danger-text)', borderColor: 'transparent', fontWeight: 'var(--g3)' },
    success: { background: 'transparent', color: 'var(--success-text)', borderColor: 'transparent', fontWeight: 'var(--g3)' },
    /* Onglet : un mot, souligné quand il est choisi. */
    tab: { background: 'transparent', color: 'var(--text2)', borderColor: 'transparent' },
    tabActive: { background: 'transparent', color: 'var(--text)', borderColor: 'transparent', fontWeight: 'var(--g3)' }
  };

  const forme = choisi == null ? variant : (choisi ? 'tabActive' : 'tab');

  return (
    <button
      type={type}
      title={title}
      aria-label={ariaLabel}
      aria-pressed={choisi == null ? undefined : Boolean(choisi)}
      disabled={disabled}
      onClick={disabled ? undefined : onClick}
      /* La hauteur est posée en inline juste dessous, donc aucune feuille de
         style ne peut la relever sur mobile sans !important. Cette classe donne
         un point d'accroche à la règle tactile de app.css (pointer: coarse),
         qui remonte les 32/38px à 44px sur tablette et téléphone. Les états
         que le style inline ne sait pas dire (survol, focus, éteint) vivent
         aussi dans app.css, accrochés à ces classes. */
      className={`ui-btn ui-btn--${variants[forme] ? forme : 'ghost'}${className ? ` ${className}` : ''}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        minHeight: small ? 32 : 38,
        padding: small ? '5px 10px' : '8px 14px',
        borderWidth: 1,
        borderStyle: 'solid',
        borderRadius: 'var(--r-full)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        fontFamily: 'var(--font)',
        fontSize: small ? 'var(--t1)' : 'var(--t2)',
        fontWeight: 'var(--g2)',
        opacity: disabled ? 0.6 : 1,
        whiteSpace: 'nowrap',
        ...(variants[forme] || variants.ghost),
        ...style
      }}
      {...props}
    >
      {children}
    </button>
  );
}

// Champ : contour --champ-bord, fond --surface, rayon --r. La
// hauteur n'est pas posée ici : elle vient de la règle des contrôles d'app.css
// (--controle, et 44 px au doigt), qu'un min-height en ligne empêcherait de
// relever sur tablette et téléphone.
export function Input({ value, onChange, placeholder, type = 'text', style = {}, ...props }) {
  return (
    <input
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      type={type}
      className="ui-input"
      style={{
        width: '100%',
        padding: '8px 12px',
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: 'var(--champ-bord)',
        borderRadius: 'var(--r)',
        background: 'var(--surface)',
        color: 'var(--text)',
        fontFamily: 'var(--font)',
        fontSize: 13,
        ...style
      }}
      {...props}
    />
  );
}

// TabBar délègue désormais au SegmentedTabs (bande compacte 1 ligne scrollable)
// pour que tous les usages existants profitent du rendu mobile compact.
export function TabBar({ tabs, active, onChange, style = {}, deroulant, titre }) {
  return <SegmentedTabs tabs={tabs} active={active} onChange={onChange} style={style} deroulant={deroulant} titre={titre} />;
}

// Encadré de statut : un aplat très clair dans la couleur du ton, sans filet ni
// contour, et le titre éventuel dans son encre ; le texte reste en --text.
//   ton : 'info' | 'succes' | 'alerte' | 'erreur'
const TONS_ENCADRE = { info: 'info', succes: 'success', alerte: 'warning', erreur: 'danger' };

export function encadreStyle(ton = 'info') {
  const t = TONS_ENCADRE[ton] || 'info';
  return { background: `var(--${t}-bg-soft)`, padding: '12px 14px', borderRadius: 'var(--r)', color: 'var(--text)' };
}

export function encadreTitreStyle(ton = 'info') {
  const t = TONS_ENCADRE[ton] || 'info';
  return { color: `var(--${t}-text)`, fontWeight: 'var(--g3)' };
}

export function Encadre({ ton = 'info', titre, children, style = {}, role, className }) {
  return (
    <div role={role} className={className} style={{ ...encadreStyle(ton), ...style }}>
      {titre ? <div style={{ ...encadreTitreStyle(ton), marginBottom: children ? 4 : 0 }}>{titre}</div> : null}
      {children}
    </div>
  );
}

export function SectionHeader({ title, sub, action, style = {} }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14, ...style }}>
      <div>
        {/* Sans titre : le nom du module est déjà le titre de la barre du haut,
            seule la phrase d'explication reste. */}
        {title ? <div style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)', fontFamily: 'var(--font)' }}>{title}</div> : null}
        {sub ? <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: title ? 2 : 0 }}>{sub}</div> : null}
      </div>
      {action}
    </div>
  );
}

// Picto d'un chiffre ou d'une tuile : au trait, à même la page. Le tableau de
// bord et les exports lui gardent son fond (--picto-fond, app.css).
export function pictoCercleStyle(taille = 36) {
  return {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
    width: taille, height: taille, borderRadius: 'var(--r-full)', background: 'var(--picto-fond)', color: 'var(--icone)',
  };
}

// Carte de chiffre : une carte blanche, le picto dans son cercle, le libellé
// en petit et en --text3, puis le chiffre en grand, en graisse normale.
//   Icone : composant de picto au trait (lucide), facultatif
//   glow  : la carte se distingue par son filet, sans halo
export function KpiCard({ label, value, sub, delta, color, chart, Icone, glow = false, style = {} }) {
  /* Le panneau écrit son contour en borderColor : seule la couleur change. */
  const glowStyle = glow ? { borderColor: 'var(--accent-bd)' } : {};
  return (
    <Card style={{ display: 'flex', flexDirection: 'column', gap: 10, ...glowStyle, ...style }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        {Icone ? <span style={pictoCercleStyle()}><Icone size={18} strokeWidth={1.75} aria-hidden="true" /></span> : null}
        <div style={{ fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text3)', minWidth: 0 }}>
          {label}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
        <div style={{ fontSize: 'var(--t6)', fontWeight: 'var(--g-chiffre)', color: color || 'var(--text)', fontFamily: 'var(--font-num)', lineHeight: 1 }}>
          {value}
        </div>
        {delta !== undefined ? (
          <div style={{ fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: Number(delta) >= 0 ? 'var(--success-text)' : 'var(--danger-text)', marginBottom: 2 }}>
            {Number(delta) >= 0 ? '+' : ''}{delta}
          </div>
        ) : null}
      </div>
      {sub ? <div style={{ fontSize: 'var(--t1)', color: 'var(--text3)' }}>{sub}</div> : null}
      {chart}
    </Card>
  );
}

// Repère : un chiffre et sa phrase (« 110 couverts aujourd'hui »), le picto
// au-dessus, un détail en petit dessous. Sans case : une rangée de repères est
// un seul bandeau (app.css, « Bandeaux »). Avec onClick, c'est un bouton qui mène au module. Sans
// chiffre à dire (rien à compter, lecture en échec), `texte` prend sa place :
// jamais un gros zéro. Pas d'aria-label : il remplacerait, pour un lecteur
// d'écran, le texte visible par la seule destination.
//   Icone  : picto au trait (lucide), facultatif
//   valeur : le nombre, déjà formaté ; il est posé dans son nœud
//            (data-no-translate)
//   libelle, detail, texte : des nœuds
// Le retrait vient de la classe ui-repere (app.css), pas du style en ligne :
// un écran peut ainsi le régler par largeur de conteneur. L'écart entre le
// chiffre et sa phrase se règle de même, par --rep-pas.
export function CarteRepere({ Icone, valeur, libelle, detail, texte, onClick, className = '', style = {}, ...props }) {
  const contenu = (
    <>
      {Icone && <span className="ui-repere-icone" style={pictoCercleStyle(36)} aria-hidden="true"><Icone size={18} strokeWidth={1.8} /></span>}
      {texte != null ? (
        <span style={repere.texte}>{texte}</span>
      ) : (
        <>
          <span className="ui-repere-valeur" style={repere.valeur} data-no-translate>{valeur}</span>
          <span style={repere.libelle}>{libelle}</span>
          {detail && <span style={repere.detail}>{detail}</span>}
        </>
      )}
    </>
  );
  const classe = className ? `ui-repere ${className}` : 'ui-repere';
  if (!onClick) return <div className={classe} style={{ ...repere.carte, ...style }} {...props}>{contenu}</div>;
  return (
    <button type="button" className={classe} onClick={onClick} style={{ ...repere.carte, ...repere.bouton, ...style }} {...props}>
      {contenu}
    </button>
  );
}

const repere = {
  carte: {
    display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 'var(--rep-pas, 4px)', minWidth: 0, boxSizing: 'border-box',
    borderRadius: 'var(--r)', background: 'var(--rep-fond)', boxShadow: 'var(--rep-ombre)',
  },
  bouton: { cursor: 'pointer', textAlign: 'left', fontFamily: 'var(--font)', color: 'var(--text)', width: '100%' },
  valeur: { fontFamily: 'var(--font-num)', fontSize: 'var(--t6)', lineHeight: 1, color: 'var(--text)', fontVariantNumeric: 'tabular-nums', marginTop: 6 },
  libelle: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', lineHeight: 1.3, color: 'var(--text)', overflowWrap: 'anywhere' },
  detail: { fontSize: 'var(--t1)', lineHeight: 1.4, color: 'var(--text3)', overflowWrap: 'anywhere' },
  texte: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', lineHeight: 1.35, color: 'var(--text2)', overflowWrap: 'anywhere', marginTop: 4 },
};

// Le nom d'une liste et son compte, à côté, dans l'encre du second rang.
export const Compte = ({ titre, n }) => <><span>{titre}</span> <span data-no-translate="" style={{ color: 'var(--text2)', fontWeight: 'var(--g1)' }}>{n}</span></>;

// Une liste et son titre : le titre et ses outils (filtres, recherche, action)
// à même la page, puis une bande de toute la largeur par ligne, un ton sur
// deux. Les enfants sont les lignes.
export function GroupeListe({ titre, outils = null, children, className = '', ...props }) {
  return (
    <section className={`groupe${className ? ` ${className}` : ''}`} {...props}>
      {(titre || outils) && (
        <div className="groupe-tete">
          {titre && <h2 className="groupe-titre">{titre}</h2>}
          {outils}
        </div>
      )}
      <div className="bandes">{children}</div>
    </section>
  );
}

// Une ligne d'une liste à bandes : ce qu'elle nomme, son détail dessous, ce qui
// se compte à droite, puis son geste. Avec onClick, la ligne entière s'ouvre.
//   brut  : le nom est une donnée (une personne, un fournisseur), jamais traduit
//   avant : ce qui se lit avant le nom (une heure, un picto)
export function Rangee({ titre, detail = null, droite = null, geste = null, avant = null, onClick = null, brut = false, className = '', ...props }) {
  const contenu = (
    <>
      {avant}
      <span className="rangee-corps">
        <span className="rangee-titre" data-no-translate={brut ? '' : undefined}>{titre}</span>
        {detail && <span className="rangee-detail">{detail}</span>}
      </span>
      {droite != null && <span className="rangee-droite">{droite}</span>}
    </>
  );
  const classe = `rangee${className ? ` ${className}` : ''}`;
  if (onClick && !geste) return <button type="button" className={classe} onClick={onClick} {...props}>{contenu}</button>;
  return (
    <div className={classe} {...props}>
      {onClick ? <button type="button" className="rangee-bouton" onClick={onClick}>{contenu}</button> : contenu}
      {geste}
    </div>
  );
}

// D'où vient un chiffre, comment il se calcule : une ligne à toucher au pied de
// l'écran, fermée à l'arrivée. Une alerte n'y va jamais, elle se lit d'emblée.
export function Precisions({ titre = "Source des chiffres", children, ...props }) {
  return (
    <details className="precisions no-print" {...props}>
      <summary>{titre}</summary>
      <div>{children}</div>
    </details>
  );
}

// Carte de mise en avant : un résumé ou des chiffres, jamais un état (un état
// garde ses jetons de statut). Trois tons : nuit (sombre), soleil (jaune
// pastel), ciel (bleu pastel). Par écran : au plus une carte nuit et deux
// cartes pastel. Rayon --r-lg (celui des panneaux), pas d'ombre, pas de
// filet. Un quatrième ton, neutre, habille la carte qui ne dit qu'une
// absence d'activité (personne au planning, aucune réservation) : fond et
// filet d'une carte, encres du texte courant ; la couleur reste à ce qui
// porte une information. Elle ne porte pas
// data-cadre (la règle des blocs lui donnerait le rayon des cartes) et son
// fond n'est pas de ceux que « Plus de carrés » aplatit.
//   carteAvantStyles(ton) rend les styles de ses pièces : carte, titre,
//   libelle (petit texte doux), chiffre (grand, graisse normale), tuile
//   (tuile intérieure : fond --carte-nuit-tuile sur la carte nuit).
//   Le fond de la carte est un dégradé léger (--degrade-nuit, -soleil, -ciel,
//   19.11.2026), avec la teinte plate en repli ; la teinte plate reste le nom
//   de la couleur de la carte (piste des anneaux, encre inversée du bouton).
const TONS_AVANT = {
  nuit: { fond: 'var(--degrade-nuit, var(--carte-nuit))', texte: 'var(--carte-nuit-texte)', doux: 'var(--carte-nuit-doux)', tuile: 'var(--carte-nuit-tuile)' },
  soleil: { fond: 'var(--degrade-soleil, var(--carte-soleil))', texte: 'var(--carte-soleil-texte)', doux: 'var(--carte-soleil-texte)', tuile: 'transparent' },
  ciel: { fond: 'var(--degrade-ciel, var(--carte-ciel))', texte: 'var(--carte-ciel-texte)', doux: 'var(--carte-ciel-texte)', tuile: 'transparent' },
  neutre: { fond: 'var(--zone)', texte: 'var(--text)', doux: 'var(--text2)', tuile: 'var(--piste)', filet: 'inset 0 0 0 1px var(--rule-soft)' },
};

export function carteAvantStyles(ton = 'nuit') {
  const t = TONS_AVANT[ton] || TONS_AVANT.nuit;
  return {
    carte: { display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, padding: '18px 20px', borderRadius: 'var(--r-lg)', background: t.fond, color: t.texte, ...(t.filet ? { boxShadow: t.filet } : null) },
    titre: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: t.texte, fontFamily: 'var(--font)' },
    libelle: { fontSize: 'var(--t1)', fontWeight: 'var(--g1)', color: t.doux },
    chiffre: { fontFamily: 'var(--font-num)', fontSize: 'var(--t6)', fontWeight: 'var(--g-chiffre)', lineHeight: 1, color: t.texte },
    tuile: { minWidth: 0, padding: '12px 14px', borderRadius: 'var(--r)', background: t.tuile, color: t.texte },
  };
}

// Un état se dit par un point de couleur et un mot (.etat, app.css).
export function Etat({ ton = 'neutre', children, ...props }) {
  return <span className="etat" data-ton={ton} {...props}><span>{children}</span></span>;
}

// Les bandeaux de couleur d'un module (BandeCouleurs, CarteCouleur,
// BandeauGestes) sont dans
// Couleurs.jsx, avec leurs lignes et leur légende.
export function CarteAvant({ ton = 'nuit', titre, action, children, style = {}, ...props }) {
  const st = carteAvantStyles(ton);
  return (
    <div data-carte-avant={TONS_AVANT[ton] ? ton : 'nuit'} style={{ ...st.carte, ...style }} {...props}>
      {titre || action ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minWidth: 0 }}>
          {titre ? <div style={st.titre}>{titre}</div> : <span />}
          {action}
        </div>
      ) : null}
      {children}
    </div>
  );
}

// Flèche au bout de la ligne d'un titre : elle mène au module, pour le rôle
// qui peut l'ouvrir (sans onClick, rien n'est rendu). Le picto seul, à l'encre
// du panneau, dans une cible de 44 px (app.css, .ui-fleche).
//   libelle : dit la destination (aria-label et infobulle)
export function BoutonFleche({ onClick, libelle, Icone = ArrowUpRight }) {
  if (!onClick) return null;
  return (
    <button
      type="button"
      className="ui-fleche"
      onClick={onClick}
      aria-label={libelle}
      title={libelle}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, flexShrink: 0,
        padding: 0, border: 'none', borderRadius: 'var(--r)', cursor: 'pointer', background: 'transparent', color: 'inherit',
      }}
    >
      <Icone size={20} strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
}
