import { useState } from 'react';
import { notify } from '../toast/index.js';
import { Btn } from '../ui/index.jsx';
import { usePostePartage } from '../../hooks/usePostePartage.js';
import { changerDePersonne } from '../../services/postePartage.js';

// « Changer de personne » : barre du haut des deux coques, seulement sur une
// tablette partagée (jeton de poste présent). Un toucher ferme la session sur
// ce poste et ramène la liste des prénoms ; il reste le prénom et le code.
// Sans réseau, rien ne change : la session suivante est émise par le serveur.
// compact : libellé court, pour la barre du téléphone.
export default function ChangerDePersonne({ compact = false, style }) {
  const { poste } = usePostePartage();
  const [enCours, setEnCours] = useState(false);
  if (!poste) return null;

  const changer = async (e) => {
    e.stopPropagation();
    if (enCours) return;
    setEnCours(true);
    const r = await changerDePersonne();
    if (!r.ok) {
      setEnCours(false);
      notify('Pas de réseau. Changer de personne demande une connexion.', 'warning');
    }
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
