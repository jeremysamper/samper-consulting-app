import React from 'react';
import { Info } from 'lucide-react';
import { NavPeriode } from '../../components/ui/index.jsx';
import { PanneauAncre } from '../../components/ui/MenuAncre.jsx';
import { DessinCaseVide, DessinCopier, DessinDeplacer } from './DessinsPlanning.jsx';

// « Semaine du 21 décembre », à partir du premier jour affiché.
export const LibelleSemaine = ({ debut }) => (
  <>Semaine du {new Date(debut + 'T12:00:00').toLocaleDateString('fr-CH', { day: 'numeric', month: 'long' })}</>
);

// La semaine affichée, à la place du titre de l'écran (EcranTache, `periode`) :
// les flèches, la date, le retour à aujourd'hui quand on en est parti, puis
// l'aide de la grille pour qui l'écrit.
export default function SemaineGrille({ aide, idTitre, lundiCourant, selectedDate, semaineDemandee, setSelectedDate }) {
  const decaler = (delta) => setSelectedDate((s) => {
    const d = new Date(s + 'T12:00:00');
    d.setDate(d.getDate() + delta * 7);
    return d.toISOString().slice(0, 10);
  });
  return (
    <NavPeriode
      titre={<LibelleSemaine debut={selectedDate} />}
      titreId={idTitre}
      precedent="Semaine précédente"
      suivant="Semaine suivante"
      onPrecedent={() => decaler(-1)}
      onSuivant={() => decaler(1)}
      date={semaineDemandee}
      onDate={setSelectedDate}
      libelleDate="Semaine affichée"
      onAujourdhui={semaineDemandee === lundiCourant ? null : () => setSelectedDate(lundiCourant)}
    >
      {aide && <AideGrille />}
    </NavPeriode>
  );
}

// Les gestes de la grille, derrière un « i » : un dessin et sa phrase. Au doigt,
// un horaire s'attrape par un appui long et ne se copie pas en glissant.
function AideGrille() {
  const [ouvert, setOuvert] = React.useState(false);
  const ancre = React.useRef(null);
  const souris = matchMedia('(pointer: fine)').matches;
  return (
    <>
      <button
        ref={ancre} type="button" className="picto" aria-label="Gestes du planning" title="Gestes du planning"
        aria-haspopup="dialog" aria-expanded={ouvert} onClick={() => setOuvert((v) => !v)}
      >
        <Info size={20} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {ouvert && (
        <PanneauAncre
          ancre={ancre} largeur={430} className="pl-aide" role="dialog" aria-label="Gestes du planning"
          onClose={(rendreFocus) => { setOuvert(false); if (rendreFocus) ancre.current?.focus(); }}
        >
          <p><DessinCaseVide /><span>Touchez une case vide pour ajouter un horaire.</span></p>
          {souris ? (
            <>
              <p><DessinDeplacer /><span>Glissez un horaire pour le déplacer.</span></p>
              <p><DessinCopier /><span>Glissez-le avec Alt ou Ctrl pour le copier.</span></p>
            </>
          ) : (
            <p><DessinDeplacer /><span>Gardez le doigt sur un horaire, puis glissez-le pour le déplacer.</span></p>
          )}
        </PanneauAncre>
      )}
    </>
  );
}
