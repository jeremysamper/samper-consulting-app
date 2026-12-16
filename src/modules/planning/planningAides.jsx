import React from 'react';
import { pls } from './Planning.styles.js';
import { typeHoraire } from './planningModeles.js';

// Aides partagées par les écrans du planning (lot E : sorties de Planning.jsx).

// Famille de poste, pour le résumé de couverture de la vue mobile par jour.
// La couleur visuelle d'un shift reste portée par le rôle de l'employé
// (demoData.roles[role].couleur) - c'est la seule donnée couleur fiable en base.
export const roleFamily = (role) => {
  if (role === 'serveur') return 'salle';
  if (role === 'cuisinier' || role === 'resp_cuisine') return 'cuisine';
  return 'autre';
};

// Détection de chevauchement horaire entre deux créneaux ('HH:MM').
// Un service midi et un service soir ne se chevauchent pas → le service coupé
// (double shift) reste possible ; seuls les créneaux qui se recouvrent réellement
// sont traités comme un conflit. Bornes adjacentes (fin = début) = pas de conflit.
export const timeToMin = (t) => {
  const [h, m] = (t || '').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
// Pied de grille (lot L5) : coût du jour arrondi au franc et part des
// ventes, écrits comme la carte du coût (chfEntier et pctTexte de comptaUi).
export const chfEntier = (v) => Math.round(Number(v) || 0).toLocaleString('fr-CH', { maximumFractionDigits: 0 });
export const pctJour = (p) => `${(Math.round(p * 1000) / 10).toLocaleString('fr-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;

// Un service « à pourvoir » (lot L5) : type, heures, et pourquoi il l'est.
// Bouton quand qui gère le planning peut l'ouvrir pour le donner à
// quelqu'un d'autre ; simple tuile sinon. Grille et vue du jour au téléphone.
// idJour (grille) : le bouton se nomme par son contenu puis par le jour de sa
// colonne (aria-labelledby sur lui-même et sur l'en-tête du jour).
export function ServiceAPourvoir({ shift, raison, qui, onOuvrir = null, style = null, idJour = null }) {
  const contenu = (
    <>
      <span style={pls.aPourvoirType}>{typeHoraire(shift.typeShift).label}</span>
      <span style={pls.aPourvoirHeures} data-no-translate>{shift.debut}-{shift.fin}</span>
      <span style={pls.aPourvoirRaison}>
        <span>{raison === 'absence' ? 'Absence de' : 'Proposé par'}</span> <span data-no-translate>{qui}</span>
      </span>
    </>
  );
  return onOuvrir ? (
    <button type="button" id={idJour ? `${idJour}-apv-${shift.id}` : undefined} aria-labelledby={idJour ? `${idJour}-apv-${shift.id} ${idJour}` : undefined} style={{ ...pls.aPourvoirItem, cursor: 'pointer', ...style }} onClick={() => onOuvrir(shift)} data-service-a-pourvoir={raison}>
      {contenu}
    </button>
  ) : (
    <div style={{ ...pls.aPourvoirItem, ...style }} data-service-a-pourvoir={raison}>{contenu}</div>
  );
}

export const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/;

export const shiftsOverlap = (aDebut, aFin, bDebut, bFin) => {
  const aS = timeToMin(aDebut), aE = timeToMin(aFin);
  const bS = timeToMin(bDebut), bE = timeToMin(bFin);
  return aS < bE && bS < aE;
};
