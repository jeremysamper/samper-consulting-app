import React from 'react';
import { useShell } from '../../layouts/ShellContext.js';
import { ACCUEIL_ESPACE } from '../../utils/espaces.js';
import CarteDemarrage, { useMiseEnRoute } from '../demarrage/CarteDemarrage.jsx';
import { getPermissionsForRole } from '../../data/demoData.js';
import { isPageActiveForEtab, peutOuvrirDemarrage, peutOuvrirPage } from '../moduleConfig.js';
import OutilsEspace from './OutilsEspace.jsx';
import './espaces.css';

// Chaque accueil arrive avec ses lectures, au moment où son espace s'ouvre.
const CONTENUS = {
  cuisine: React.lazy(() => import('./Cuisine.jsx')),
  salle: React.lazy(() => import('./Salle.jsx')),
  chambres: React.lazy(() => import('./Chambres.jsx')),
  administratif: React.lazy(() => import('./Administratif.jsx')),
};

// Accueil d'un des quatre espaces (page `espace_<id>`) : ce qui attend la
// personne ici, puis les modules de l'espace.
export default function AccueilEspace({ espace, user, etablissement, setPage }) {
  const shell = useShell();
  const miseEnRoute = useMiseEnRoute({ etabId: etablissement?.id, enabled: peutOuvrirDemarrage(user) });
  const menu = shell?.espaces?.menu;
  const ici = menu?.espaces.find((e) => e.id === espace);
  if (!ici) return null;
  const Contenu = CONTENUS[espace];
  // Ce que l'établissement utilise, puis ce que la personne peut ouvrir : une
  // carte n'est lue et montrée que dans ces deux limites.
  const permissions = getPermissionsForRole(user?.role);
  const active = (page) => isPageActiveForEtab(etablissement, page);
  const peut = (page) => active(page) && peutOuvrirPage(page, user, permissions);
  return (
    <div className="esp-page">
      <div className="esp-grille">
        <h2 className="esp-titre">{ACCUEIL_ESPACE[espace]}</h2>
        <CarteDemarrage etat={miseEnRoute} onContinuer={() => setPage('demarrage')} />
        <React.Suspense fallback={<p className="esp-muet" role="status">Chargement…</p>}>
          <Contenu key={etablissement.id} user={user} etablissement={etablissement} peut={peut} active={active} />
        </React.Suspense>
        <OutilsEspace espace={ici} />
      </div>
    </div>
  );
}
