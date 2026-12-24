import React from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';

// Passer d'une période à l'autre (un jour, une semaine, un mois) : les deux
// flèches côte à côte, puis le nom de la période, puis le retour à
// aujourd'hui. Les flèches restent en tête de ligne : elles ne bougent pas
// quand le nom change de longueur, on peut toucher dix fois au même endroit.
//   titre : le nom de la période ; titreId pour aria-labelledby
//   precedent, suivant : les noms lus par le lecteur d'écran
//   onAujourdhui : absent quand la période affichée est déjà la bonne
//   date, onDate, libelleDate : aller à une date précise, par le calendrier de
//     l'appareil (un picto, pas un champ de plus dans la barre)
//   children : ce qui suit sur la même ligne (un champ de date, un total)
export default function NavPeriode({
  titre, titreId, precedent = 'Période précédente', suivant = 'Période suivante',
  onPrecedent, onSuivant, peutPrecedent = true, peutSuivant = true,
  date, onDate = null, libelleDate = 'Choisir un jour',
  onAujourdhui = null, aujourdhui = "Aujourd'hui", children = null, className = '', style, ...props
}) {
  return (
    <div className={`periode${className ? ` ${className}` : ''}`} style={style} {...props}>
      <div className="periode-nav">
        <button type="button" className="periode-fleche no-print" aria-label={precedent} title={precedent} disabled={!peutPrecedent} onClick={onPrecedent}>
          <ChevronLeft size={22} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button type="button" className="periode-fleche no-print" aria-label={suivant} title={suivant} disabled={!peutSuivant} onClick={onSuivant}>
          <ChevronRight size={22} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <div className="periode-titre" id={titreId}>{titre}</div>
        {onDate && (
          <label className="periode-date no-print" title={libelleDate}>
            <CalendarDays size={20} strokeWidth={1.75} aria-hidden="true" />
            <input
              type="date"
              data-saisie-libre=""
              aria-label={libelleDate}
              value={date || ''}
              onChange={(e) => { if (e.target.value) onDate(e.target.value); }}
              onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* le navigateur ouvre le sien */ } }}
            />
          </label>
        )}
      </div>
      {onAujourdhui && <button type="button" className="periode-retour no-print" onClick={onAujourdhui}>{aujourdhui}</button>}
      {children}
    </div>
  );
}
