import React from 'react';
import { ChevronRight } from 'lucide-react';
import { BoutonFleche, Etat } from '../../components/ui/index.jsx';
import { STATUTS_SEJOUR, PENSIONS, dateCourte, libelleDe, personnes, tonDe } from './hotelData.js';
import './hotel.css';

// ─────────────────────────────────────────────────────────────────────────────
// Briques partagées par les sept modules de l'hôtel : ligne de séjour, champ
// de formulaire, liste à bandes, bandeau à titre, accueil. Couleurs par jetons
// de thème seulement. Les noms d'hôtes, numéros de chambre et dates sont des
// données : ils vont dans leurs propres nœuds (data-no-translate pour les
// noms) et la phrase autour reste une entrée du glossaire.
// ─────────────────────────────────────────────────────────────────────────────

// Un état : un point de couleur et son mot. Les modules de l'hôtel l'appellent
// Puce depuis leurs débuts.
export { Etat as Puce } from '../../components/ui/index.jsx';

// « 3 arrivées », « 1 arrivée », « Aucune arrivée » : le nombre dans son nœud, le
// mot dans le sien. À zéro, une phrase entière : elle est juste dans chaque langue.
export const enNombre = (n, un, plusieurs, aucun) => (n
  ? <><span data-no-translate>{n}</span> <span>{n > 1 ? plusieurs : un}</span></>
  : <span>{aucun}</span>);

export function LigneSejour({ sejour, chambre, onClick, aujourdhui }) {
  const s = sejour;
  const nuits = Math.max(1, Math.round((Date.parse(`${s.depart}T12:00:00`) - Date.parse(`${s.arrivee}T12:00:00`)) / 86400000));
  return (
    <button type="button" className="hotel-ligne hotel-sejour" onClick={onClick} data-sejour={s.id}>
      <span className="hotel-sejour-chambre">
        {chambre ? <span data-no-translate>{chambre.numero}</span> : <span className="hotel-sejour-sans">Sans chambre</span>}
      </span>
      <span className="hotel-sejour-nom">
        <span style={h.nomHote} data-no-translate>{s.nomHote}</span>
        <span style={h.detail}>
          <span>du</span> <span data-no-translate>{dateCourte(s.arrivee)}</span> <span>au</span> <span data-no-translate>{dateCourte(s.depart)}</span><span>,</span>
          <span aria-hidden="true"> </span>
          <span style={{ whiteSpace: 'nowrap' }}>
            <span data-no-translate>{nuits}</span>
            <span aria-hidden="true"> </span>
            <span>{nuits > 1 ? 'nuits' : 'nuit'}</span>
          </span>
        </span>
      </span>
      <span className="hotel-sejour-detail" style={h.detail}>
        <span><span data-no-translate>{personnes(s)}</span> <span>{personnes(s) > 1 ? 'personnes' : 'personne'}</span></span>
        <span>{libelleDe(PENSIONS, s.pension)}</span>
      </span>
      <Etat ton={tonDe(STATUTS_SEJOUR, s.statut)}>
        {s.statut === 'prevu' && s.arrivee === aujourdhui ? 'Arrive aujourd\'hui' : libelleDe(STATUTS_SEJOUR, s.statut)}
      </Etat>
      <ChevronRight size={18} strokeWidth={1.8} aria-hidden="true" className="hotel-chevron" />
    </button>
  );
}

export function Champ({ label, children, large = false, 'data-tuto': tuto }) {
  return (
    <label data-tuto={tuto} style={{ ...h.champ, ...(large ? { gridColumn: '1 / -1' } : null) }}>
      <span style={h.champLabel}>{label}</span>
      {children}
    </label>
  );
}

// Les dates d'un séjour : « du 19.12.2026 au 23.12.2026 ».
export function DuAu({ du, au }) {
  return <><span>du</span> <span data-no-translate>{dateCourte(du)}</span> <span>au</span> <span data-no-translate>{dateCourte(au)}</span></>;
}

// Une case à cocher et sa phrase, à la mesure du doigt.
export function Case({ checked, onChange, children, large = false }) {
  return (
    <div className="cases cases--une" style={large ? { gridColumn: '1 / -1' } : undefined}>
      <label>
        <input type="checkbox" checked={checked} onChange={onChange} />
        <span>{children}</span>
      </label>
    </div>
  );
}

// Vide, chargement, erreur de lecture : une phrase posée sur la page.
export function Vide({ children }) {
  return <div className="hotel-vide" style={h.vide}>{children}</div>;
}

// Une liste (.bandes, app.css). Sans ligne, rien
// n'est rendu.
export function Liste({ children, ...props }) {
  if (!React.Children.toArray(children).length) return null;
  return <div className="bandes" {...props}>{children}</div>;
}

// Un bandeau à titre, de toute la largeur : un résumé ou une liste courte.
// ton="nuit" : ce qui attend un geste, dans le bandeau pétrole ; ton="doux" :
// le second ton. `colonnes` range les lignes deux par deux dès que la place le
// permet.
export function Bloc({ titre, compte = null, sousTitre = null, ton = null, colonnes = false, onOuvrir, libelleOuvrir, outils = null, className = '', children, ...props }) {
  const teinte = ton === 'doux' ? ' doux' : ton ? ` ton-${ton}` : '';
  return (
    <section className={`bandeau hotel-bloc${teinte}${className ? ` ${className}` : ''}`} {...props}>
      <div className="hotel-bloc-tete">
        <div style={{ minWidth: 0 }}>
          <h2 className="groupe-titre">
            <span>{titre}</span>
            {compte != null && <span className="hotel-compte" data-no-translate>{compte}</span>}
          </h2>
          {sousTitre && <div style={h.detail}>{sousTitre}</div>}
        </div>
        {outils}
        <BoutonFleche onClick={onOuvrir} libelle={libelleOuvrir} />
      </div>
      {colonnes ? <div className="deux-colonnes">{children}</div> : children}
    </section>
  );
}

// Un bloc blanc à titre (couverts d'un repas, registre du mois).
export function CarteHotel({ titre, sousTitre, children }) {
  return <Bloc titre={titre} sousTitre={sousTitre}>{children}</Bloc>;
}

// Accueil d'un module de l'hôtel : le conteneur de requêtes, puis ses bandeaux
// jointifs (.pile, app.css) : les onglets, la rangée de couleur, les tuiles.
export function PageHotel({ children }) {
  return (
    <div className="hotel-page">
      <div className="pile">{children}</div>
    </div>
  );
}

export const h = {
  // Ligne de liste : dans .bandes, le ton de la bande sépare. Ailleurs, l'air.
  ligne: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px 16px', flexWrap: 'wrap', width: '100%',
    minHeight: 56, padding: '10px 0', textAlign: 'left', cursor: 'pointer', boxSizing: 'border-box',
    background: 'transparent', color: 'var(--text)', borderRadius: 0, fontFamily: 'var(--font)', borderWidth: 0,
  },
  ligneGauche: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: '1 1 200px' },
  ligneDroite: { display: 'flex', alignItems: 'center', gap: '4px 16px', flexWrap: 'wrap', minWidth: 0 },
  nomHote: { fontSize: 'calc(var(--t2) + 1px)', fontWeight: 'var(--g3)', color: 'var(--text)', overflowWrap: 'anywhere', lineHeight: 1.35 },
  chambre: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)', fontVariantNumeric: 'tabular-nums' },
  detail: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.4 },
  champ: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  champLabel: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text2)' },
  saisie: {
    width: '100%', padding: '10px 12px', boxSizing: 'border-box', fontSize: 'var(--t2)', fontFamily: 'var(--font)',
    background: 'var(--surface)', color: 'var(--text)', borderRadius: 'var(--r)',
    borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)',
  },
  grille: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 12 },
  vide: { padding: '10px 0', fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45 },
  sousTitre: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)', margin: '12px 0 0', lineHeight: 1.3 },
  erreur: { fontSize: 'var(--t2)', color: 'var(--danger-text)', lineHeight: 1.45 },
};
