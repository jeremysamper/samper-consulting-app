import React from 'react';
import { Minus, Plus } from 'lucide-react';
import './caisse.css';

// Un nombre entre ses deux touches, une de moins et une de plus. children : ce
// qui se lit au milieu, le nombre et son mot, ou un champ où l'écrire.
export default function Pas({ children, moins, plus, onMoins, onPlus, auMinimum = false, auMaximum = false }) {
  return (
    <span className="caisse-pas">
      <button type="button" className="picto" aria-label={moins} disabled={auMinimum} onClick={onMoins}><Minus size={20} strokeWidth={2} aria-hidden="true" /></button>
      {children}
      <button type="button" className="picto" aria-label={plus} disabled={auMaximum} onClick={onPlus}><Plus size={20} strokeWidth={2} aria-hidden="true" /></button>
    </span>
  );
}
