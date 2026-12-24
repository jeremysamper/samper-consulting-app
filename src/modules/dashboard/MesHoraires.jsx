import React from 'react';
import { metaMotif } from '../../utils/absences.js';
import { jourRelatif, nomDuJour } from './tableauLogique.js';
import { LienModule, Section, Vide } from './tableauBriques.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// « Mes horaires » : les sept prochains jours de la personne connectée, un
// rectangle par jour (22.12.2026, demandé par Jérémy : voir ses horaires d'un
// coup d'œil). Un jour travaillé est une case blanche avec ses heures, un
// service coupé en montre deux ; un jour sans horaire reste sur le fond de la
// page. Il dit « Rien de prévu », jamais « Repos » : le planning de ce jour
// n'est peut-être pas encore posé.
// Au téléphone, les sept jours restent de front, le début au-dessus de la fin
// (tableau.css, .tdb-horaires).
// ─────────────────────────────────────────────────────────────────────────────

export default function MesHoraires({ jours, aujourdhui, echec, onOuvrir }) {
  const rien = jours.every((j) => !j.shifts.length && !j.absence);
  return (
    <Section
      id="tdb-mes-horaires"
      panneau={false}
      titre="Mes horaires"
      sousTitre="Sept prochains jours"
      action={<LienModule onClick={onOuvrir}>Voir mon planning</LienModule>}
    >
      {echec ? <Vide>Nous n’avons pas pu récupérer le planning pour l’instant.</Vide>
        : rien ? <Vide>Vous n’avez aucun service prévu dans les sept prochains jours.</Vide> : (
          <ol className="tdb-horaires">
            {jours.map((j) => <Jour key={j.date} j={j} aujourdhui={aujourdhui} />)}
          </ol>
        )}
    </Section>
  );
}

function Jour({ j, aujourdhui }) {
  const actuel = j.date === aujourdhui;
  const nom = nomDuJour(j.date);
  const relatif = jourRelatif(j.date, aujourdhui);
  const long = actuel ? "Aujourd'hui" : relatif === 'demain' ? 'Demain' : nom;
  const court = actuel ? 'Auj.' : relatif === 'demain' ? 'Dem.' : `${nom.slice(0, 3)}.`;
  const motif = j.absence ? metaMotif(j.absence.motif) : null;
  return (
    <li className="tdb-horaire" data-travaille={j.shifts.length ? '' : undefined} data-actuel={actuel ? '' : undefined}>
      <span className="tdb-horaire-tete">
        <span className="tdb-horaire-long">{long}</span>
        <span className="tdb-horaire-court" aria-hidden="true">{court}</span>
        <span className="tdb-horaire-date" data-no-translate>{Number(j.date.slice(8, 10))}</span>
      </span>
      {j.shifts.map((sh) => (sh.note === 'Pointage hors planning'
        ? <span key={sh.id} className="tdb-horaire-rien">Hors planning</span>
        : (
          <span key={sh.id} className="tdb-horaire-heures" data-no-translate>
            <span>{sh.debut}</span><span className="tdb-horaire-a"> à </span><span>{sh.fin}</span>
          </span>
        )))}
      {motif && <span className="tdb-horaire-motif">{motif.label}</span>}
      {!j.shifts.length && !motif && <span className="tdb-horaire-rien tdb-horaire-vide">Vous n’avez rien de prévu.</span>}
    </li>
  );
}
