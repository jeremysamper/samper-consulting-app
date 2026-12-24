import { ALLERGENES } from '../../utils/allergenes.js';
import { ICONES_ALLERGENES } from './visuelFiche.js';
import './choixAllergenes.css';

// Cocher des allergènes : le damier des Fiches salle, en petit, dans un
// formulaire. Une case par allergène, son picto et son nom ; la case cochée est
// pleine.
//   choisis    : les identifiants cochés
//   onBasculer : (id) => void
export default function ChoixAllergenes({ choisis, onBasculer, disabled = false, libelle = 'Allergènes', style }) {
  const coches = choisis || [];
  return (
    <div className="choix-al" style={style}>
      <div role="group" aria-label={libelle}>
        {ALLERGENES.map(({ id, label }) => {
          const Icone = ICONES_ALLERGENES[id];
          return (
            <button key={id} type="button" aria-pressed={coches.includes(id)} disabled={disabled} onClick={() => onBasculer(id)}>
              <Icone size={20} strokeWidth={1.5} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
