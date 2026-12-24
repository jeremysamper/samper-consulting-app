import React from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';
import { etatDuLot } from './selectionGrille.js';
import { libelleModele } from './planningModeles.js';

// Les deux modes de la grille ont le même bandeau, au même endroit : ce qu'il
// faut toucher, le choix en cours, puis « Terminer » à droite. Il reste en vue
// quand la grille défile (.bandeau-geste d'app.css, .pl-mode de planning.css).

// Sélection rapide. Au téléphone, le bandeau passe en bas de l'écran, sous le
// pouce (.barre-bas), et ses gestes s'écrivent sans leur signe.
export function BandeauSelection({ nombre, onDupliquer, onSupprimer, onTerminer, onTout, telephone = false, toutPris }) {
  const signe = { size: 18, strokeWidth: 1.75, 'aria-hidden': true };
  const compte = (
    <span role="status" className="pl-mode-dit">
      {nombre
        ? <><b data-no-translate="">{nombre}</b> <span>{nombre > 1 ? 'horaires sélectionnés' : 'horaire sélectionné'}</span></>
        : <span>{telephone ? 'Touchez des horaires.' : 'Touchez des horaires, un nom ou un jour.'}</span>}
    </span>
  );
  const tout = <Btn onClick={onTout}>{toutPris ? 'Tout désélectionner' : 'Tout sélectionner'}</Btn>;
  const gestes = (
    <>
      <Btn disabled={!nombre} onClick={onDupliquer}>{!telephone && <Copy {...signe} />}<span>Dupliquer vers…</span></Btn>
      <Btn variant="danger" disabled={!nombre} onClick={onSupprimer}>{!telephone && <Trash2 {...signe} />}<span>Supprimer</span></Btn>
    </>
  );
  const terminer = <Btn onClick={onTerminer}>Terminer</Btn>;
  if (telephone) {
    return (
      <div className="barre-bas pl-mode-bas no-print" data-bandeau-selection="">
        <div>{compte}{tout}</div>
        <div>{terminer}<span>{gestes}</span></div>
      </div>
    );
  }
  return (
    <div className="bandeau-geste pl-mode no-print" data-bandeau-selection="">
      {compte}
      {tout}
      <span className="pl-mode-gestes">{gestes}{terminer}</span>
    </div>
  );
}

// Remplir avec un modèle : celui que reçoit chaque case touchée se change ici.
export function BandeauRemplissage({ modele, modeles, onChange, onTerminer }) {
  return (
    <div className="bandeau-geste pl-mode no-print" data-bandeau-remplissage="">
      <span role="status" className="pl-mode-dit">Touchez les cases à remplir.</span>
      <div className="pl-mode-choix">
        <div className="mots">
          {modeles.map((m) => (
            <button key={m.id || m.nom} type="button" onClick={() => onChange(m)} aria-pressed={modele === m || modele.nom === m.nom}>{m.nom}</button>
          ))}
        </div>
        <span>{libelleModele(modele)}</span>
      </div>
      <span className="pl-mode-gestes"><Btn onClick={onTerminer}>Terminer</Btn></span>
    </div>
  );
}

// En sélection, un nom, un jour ou une catégorie porte une case à cocher :
// cochée quand tout son lot est pris, à moitié quand une partie l'est, éteinte
// quand il n'y a rien à prendre.
export function CaseLot({ choisis, ids, labelledby, onBasculer }) {
  const etat = etatDuLot(choisis, ids);
  return (
    <input
      type="checkbox" checked={etat === 'tout'} disabled={!ids.length} aria-labelledby={labelledby}
      ref={(el) => { if (el) el.indeterminate = etat === 'partie'; }}
      onChange={() => onBasculer(ids)} onClick={(e) => e.stopPropagation()}
    />
  );
}

// Toute la cellule se touche, sauf un lien qu'elle porte (le téléphone).
export const toucherLot = (ids, onBasculer) => (ids.length ? {
  'data-lot': '',
  onClick: (e) => { if (!e.target.closest('a')) onBasculer(ids); },
} : null);
