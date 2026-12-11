import { useState } from 'react';
import { Btn } from '../ui/index.jsx';
import { usePostePartage } from '../../hooks/usePostePartage.js';
import { changerDePersonne } from '../../services/postePartage.js';

// « Changer de personne » : barre du haut des deux coques, seulement sur une
// tablette partagée (jeton de poste présent). Un toucher ferme la session sur
// ce poste et ramène la liste des prénoms, avec ou sans réseau ; il reste le
// prénom et le code. compact : libellé court, pour la barre du téléphone.
export default function ChangerDePersonne({ compact = false, style }) {
  const { poste } = usePostePartage();
  const [enCours, setEnCours] = useState(false);
  if (!poste) return null;

  const changer = (e) => {
    e.stopPropagation();
    if (enCours) return;
    setEnCours(true);
    changerDePersonne();
  };

  return (
    <Btn
      variant="ghost"
      onClick={changer}
      disabled={enCours}
      ariaLabel={compact ? 'Changer de personne' : undefined}
      style={{ minHeight: 'var(--controle)', padding: '0 14px', fontSize: 'var(--t2)', flexShrink: 0, ...style }}
    >
      {compact ? 'Changer' : 'Changer de personne'}
    </Btn>
  );
}
