import React from 'react';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { getPermissionsForRole } from '../../data/demoData.js';
import { navigateToPage } from '../../services/navigationService.js';
import { ongletsHotel } from '../moduleConfig.js';

// ─────────────────────────────────────────────────────────────────────────────
// Onglets de l'entrée « Chambres et séjours » (refonte Hôtel, D1, 04.12.2026) :
// en tête de l'accueil d'Hébergement, de Repas hôtel, d'Activités et de
// Passations, une pilule par page que la personne peut ouvrir dans cet
// établissement (ongletsHotel, mêmes gardes que LegacyModuleHost). Une pilule
// change de page : chaque page garde son module, ses droits et son adresse.
// Moins de deux pages permises : rien n'est rendu.
// La rangée passe avant les repères, qui remontent en tête dès 760 px
// (.hotel-onglets, hotel.css).
// ─────────────────────────────────────────────────────────────────────────────
export default function OngletsHotel({ page, user, etablissement }) {
  const role = user?.role;
  const onglets = React.useMemo(
    () => ongletsHotel(etablissement, user, getPermissionsForRole(role)),
    [etablissement, user, role],
  );
  if (onglets.length === 0) return null;
  return (
    <nav className="hotel-onglets" aria-label="Chambres et séjours">
      <SegmentedTabs
        tabs={onglets}
        active={page}
        onChange={(id) => { if (id !== page) navigateToPage(id); }}
        titre="Chambres et séjours"
      />
    </nav>
  );
}
