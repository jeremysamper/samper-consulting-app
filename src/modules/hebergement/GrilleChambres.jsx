import React from 'react';
import { BellOff, MessageSquare, Wrench } from 'lucide-react';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { STATUTS_MENAGE, libelleDe } from './hotelData.js';
import { FILTRES, filtrer, parEtage } from './cockpit.js';
import { Vide, h } from './hotelUi.jsx';
import { PictosCase } from '../../components/vigilance/Vigilance.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Grille des chambres du cockpit (lot 2 de la refonte Hôtel, planche 2) : une
// case par chambre, rangées par étage, une rangée de filtres et la loupe.
// Chaque case dit les quatre dimensions sans les mêler : l'occupation et le
// nom, le ménage (point de couleur et mot), puis trois signes discrets (ne pas
// déranger, intervention technique, demande ouverte). Le toucher ouvre la
// fiche de la chambre. Les couleurs pleines par état arrivent avec Étages
// (lot 3) ; ici, un point et un mot.
// ─────────────────────────────────────────────────────────────────────────────

const OCCUPATION = {
  libre: 'Libre',
  occupee: 'Occupée',
  recouche: 'Recouche',
  depart: 'Départ',
  arrivee: 'Arrivée',
  depart_arrivee: 'Départ et arrivée',
  hors_service: 'Hors service',
};

const POINT = {
  warning: 'var(--warning-strong)',
  info: 'var(--info-strong)',
  success: 'var(--success-strong)',
  danger: 'var(--danger-strong)',
};

function Case({ d, vigilances, onOuvrir }) {
  const c = d.chambre;
  const hs = d.occupation === 'hors_service';
  const nom = d.arrivee?.nomHote || d.sejourNuit?.nomHote || d.depart?.nomHote || '';
  const ton = STATUTS_MENAGE.find((s) => s.id === d.menage)?.ton;
  return (
    <button
      type="button" className="hotel-case" data-cadre="" data-chambre={c.id} data-occupation={d.occupation}
      data-hors-service={hs ? '' : undefined} onClick={() => onOuvrir(c.id)}
    >
      <span className="hotel-case-tete">
        <span className="hotel-case-numero" data-no-translate>{c.numero}</span>
        <span className="hotel-case-signes">
          {vigilances?.length > 0 && <PictosCase vigilances={vigilances} />}
          {d.npd && <><BellOff size={14} strokeWidth={1.8} aria-hidden="true" /><span className="hotel-masque">Ne pas déranger</span></>}
          {d.technique === 'signale' && <><Wrench size={14} strokeWidth={1.8} aria-hidden="true" /><span className="hotel-masque">Intervention technique ouverte</span></>}
          {d.demandesOuvertes.length > 0 && <><MessageSquare size={14} strokeWidth={1.8} aria-hidden="true" /><span className="hotel-masque">Demande ouverte</span></>}
        </span>
      </span>
      <span className="hotel-case-ligne">{OCCUPATION[d.occupation]}</span>
      {nom && !hs && <span className="hotel-case-nom" data-no-translate>{nom}</span>}
      {hs && c.horsServiceMotif && <span className="hotel-case-nom">{c.horsServiceMotif}</span>}
      {!hs && d.menage && (
        <span className="hotel-case-ligne">
          <span className="hotel-point" style={{ background: POINT[ton] || 'var(--border2)' }} aria-hidden="true" />
          <span>{libelleDe(STATUTS_MENAGE, d.menage)}</span>
        </span>
      )}
    </button>
  );
}

//   dims : dimensionsDesChambres() ; filtre, recherche : état d'Hebergement.jsx
//   vigilances : Map(chambreId, vigilances) de vigilancesParChambre() (lot 4)
export default function GrilleChambres({ dims, vigilances = null, filtre, onFiltre, recherche, onRecherche, onOuvrirChambre, etatLecture }) {
  const match = makeSearchMatcher(recherche);
  const visibles = filtrer(dims, filtre).filter((d) => match(
    d.chambre.numero, d.chambre.categorie, d.chambre.etage,
    d.sejourNuit?.nomHote, d.arrivee?.nomHote, d.depart?.nomHote,
  ));
  const groupes = parEtage(visibles);
  return (
    <div className="hotel-chambres" data-hotel-grille="">
      <div className="hotel-chambres-barre">
        <div style={{ flex: '1 1 auto', minWidth: 0 }}>
          <SegmentedTabs tabs={FILTRES} active={filtre} onChange={onFiltre} size="sm" titre="Filtrer les chambres" />
        </div>
        <SearchToggle value={recherche} onChange={onRecherche} placeholder="Chambre, client" />
      </div>
      {etatLecture && <Vide>{etatLecture}</Vide>}
      {!etatLecture && dims.length === 0 && <Vide>Aucune chambre n'est encore saisie. La liste des chambres se tient dans les réglages.</Vide>}
      {!etatLecture && dims.length > 0 && visibles.length === 0 && <Vide>Aucune chambre ne correspond.</Vide>}
      {groupes.map((g) => (
        <section key={g.etage || 'sans'} style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
          <h2 style={{ ...h.sousTitre, margin: 0 }}>
            {!g.etage ? <span>Sans étage</span>
              : /^\d+$/.test(g.etage) ? <><span>Étage</span><span aria-hidden="true"> </span><span data-no-translate>{g.etage}</span></>
                : <span data-no-translate>{g.etage}</span>}
            <span aria-hidden="true"> </span>
            <span style={{ color: 'var(--text3)', fontWeight: 'var(--g1)' }} data-no-translate>{g.dims.length}</span>
          </h2>
          <div className="hotel-chambres-grille">
            {g.dims.map((d) => <Case key={d.chambre.id} d={d} vigilances={vigilances?.get(d.chambre.id)} onOuvrir={onOuvrirChambre} />)}
          </div>
        </section>
      ))}
    </div>
  );
}
