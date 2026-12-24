import { Btn } from '../../../components/ui/index.jsx';
import { st as fst } from '../../../components/ui/Fenetres.jsx';

// Semaine type des réglages : les sept jours (1 = lundi, comme en base) et le
// report d'un même réglage sur d'autres jours.
export const JOURS_SEMAINE_TYPE = [
  [1, 'Lundi'], [2, 'Mardi'], [3, 'Mercredi'], [4, 'Jeudi'], [5, 'Vendredi'], [6, 'Samedi'], [7, 'Dimanche'],
];

export function PareilPour({ jour, valeurs, onChange }) {
  const autres = JOURS_SEMAINE_TYPE.filter(([j]) => j !== jour);
  const tous = valeurs.length === autres.length;
  const basculer = (j) => onChange(valeurs.includes(j) ? valeurs.filter((x) => x !== j) : [...valeurs, j]);
  return (
    <div role="group" aria-label="Copier sur ces jours" style={fst.section}>
      <div className="regl-pareil">
        <span style={fst.label}>Copier sur ces jours</span>
        <Btn onClick={() => onChange(tous ? [] : autres.map(([j]) => j))}>{tous ? 'Tout décocher' : 'Tout cocher'}</Btn>
      </div>
      <div className="cases regl-cases">
        {autres.map(([j, nom]) => (
          <label key={j}>
            <input type="checkbox" checked={valeurs.includes(j)} onChange={() => basculer(j)} />
            <span>{nom}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
