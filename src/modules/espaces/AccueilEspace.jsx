import React from 'react';
import { useShell } from '../../layouts/ShellContext.js';
import { ACCUEIL_ESPACE } from '../../utils/espaces.js';
import CarteDemarrage, { useMiseEnRoute } from '../demarrage/CarteDemarrage.jsx';
import { peutOuvrirDemarrage } from '../moduleConfig.js';
import OutilsEspace from './OutilsEspace.jsx';
import './espaces.css';

// Accueil d'un des quatre espaces (page `espace_<id>`) : ce qui attend la
// personne ici, puis les modules de l'espace.
export default function AccueilEspace({ espace, user, etablissement, setPage }) {
  const shell = useShell();
  const miseEnRoute = useMiseEnRoute({ etabId: etablissement?.id, enabled: peutOuvrirDemarrage(user) });
  const menu = shell?.espaces?.menu;
  const ici = menu?.espaces.find((e) => e.id === espace);
  if (!ici) return null;
  return (
    <div className="esp-page">
      <div className="esp-grille">
        <h2 className="esp-titre">{ACCUEIL_ESPACE[espace]}</h2>
        <CarteDemarrage etat={miseEnRoute} onContinuer={() => setPage('demarrage')} />
        <OutilsEspace espace={ici} />
      </div>
    </div>
  );
}
