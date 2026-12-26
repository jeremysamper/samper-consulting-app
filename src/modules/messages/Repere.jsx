import { ChefHat, Moon, Store, Users, UtensilsCrossed } from 'lucide-react';
import { initialesDe } from './conversations.js';
import './messages.css';

// Le rond en tête d'une ligne et d'un fil : les initiales d'une personne, le
// picto d'un fil d'équipe ou d'un établissement. Muet : le nom est à côté.
const PICTOS = { cuisine: ChefHat, restaurant: UtensilsCrossed, tous: Users, soir: Moon, etablissement: Store };

export default function Repere({ profile, picto }) {
  const Picto = PICTOS[picto];
  return (
    <span className="msg-rond" aria-hidden="true" data-no-translate>
      {Picto ? <Picto size={20} strokeWidth={1.75} /> : initialesDe(profile)}
    </span>
  );
}
