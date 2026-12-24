import React from 'react';
import { Btn, NavPeriode, SegmentedTabs } from '../../components/ui/index.jsx';
import { TYPES_PERIODE } from './periodesCompta.js';

// ─────────────────────────────────────────────────────────────────────────────
// Barre de période de l'accueil, sur une ligne : Mois, Trimestre, Année,
// Inventaire ; précédent et suivant (jamais au-delà de la période en cours) ;
// les actions de l'accueil au bout. Au téléphone, les quatre types se replient
// en un mot déroulant (SegmentedTabs).
//
//   actions     = [{ id, label, detail, onClick }]
//   comparaison = la période à laquelle les écarts de l'écran se rapportent
// ─────────────────────────────────────────────────────────────────────────────

const majuscule = (texte) => `${texte.charAt(0).toUpperCase()}${texte.slice(1)}`;

// « Comparé à novembre 2026 », « Comparé aux jours du 1er au 23 novembre 2026 ».
const JOURS = 'les jours ';
function Comparaison({ periode }) {
  return periode.startsWith(JOURS)
    ? <><span>Comparé aux jours</span> <span>{periode.slice(JOURS.length)}</span></>
    : <><span>Comparé à</span> <span>{periode}</span></>;
}

export default function BarrePeriode({ type, onType, libelle, comparaison = null, peutPrecedent, peutSuivant, onPrecedent, onSuivant, actions = [] }) {
  return (
    <div className="pile-tete compta-barre no-print" data-barre-periode="">
      <SegmentedTabs className="compta-barre-types" tabs={TYPES_PERIODE} active={type} onChange={onType} titre="Période" />
      <NavPeriode
        titre={(
          <>
            <span data-periode="">{majuscule(libelle)}</span>
            {comparaison && <small style={{ display: 'block' }}><Comparaison periode={comparaison} /></small>}
          </>
        )}
        peutPrecedent={peutPrecedent} onPrecedent={onPrecedent}
        peutSuivant={peutSuivant} onSuivant={onSuivant}
      />
      {actions.length > 0 && (
        <div className="compta-barre-actions">
          {actions.map(a => <Btn key={a.id} onClick={a.onClick} title={a.detail}>{a.label}</Btn>)}
        </div>
      )}
    </div>
  );
}
