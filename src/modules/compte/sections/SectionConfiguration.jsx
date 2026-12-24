import React from 'react';
import { Btn } from '../../../components/ui/index.jsx';
import { useMenuConfig } from '../../../hooks/useMenuConfig.js';
import { navigateToPage } from '../../../services/navigationService.js';
import { demanderParcours } from '../../demarrage/configurationService.js';
import { navItems } from '../../moduleConfig.js';
import { Ligne, ui } from './reglagesUi.jsx';

// Section « Mise en route » : reprendre ou refaire la première configuration.
// Elle ne dit pas quelle page s'ouvre au démarrage : c'est la section Démarrage.
export default function SectionConfiguration({ user, etablissement }) {
  const { maisonBrut } = useMenuConfig({ etabId: etablissement?.id, userId: user?.id });
  const configuration = maisonBrut?.configuration || null;
  const attente = (configuration?.activationEnAttente || []).map((cle) => navItems.find((i) => i.permKey === cle)).filter(Boolean);
  const ouvrir = (parcours) => { if (parcours) demanderParcours(); navigateToPage('demarrage'); };
  return (
    <div style={ui.liste}>
      <Ligne titre="Configuration de l’établissement" aide="Nom, priorités, modules et espaces, à confirmer à la fin.">
        <Btn onClick={() => ouvrir(true)}>{configuration?.le ? 'Revoir la configuration' : 'Commencer ou reprendre'}</Btn>
      </Ligne>
      {attente.length > 0 && (
        <Ligne titre="Modules en attente" aide={user?.role === 'consultant' ? 'Demandés par la direction. Ouvrez la configuration pour les activer.' : 'Demandez à votre consultant d’activer ces modules.'}>
          <span style={ui.aide}>{attente.map((i, n) => <React.Fragment key={i.id}>{n ? ', ' : ''}<span>{i.label}</span></React.Fragment>)}</span>
        </Ligne>
      )}
      <Ligne titre="Premiers contenus" aide="Fiches, catalogue, planning et données d’exemple.">
        <Btn onClick={() => ouvrir(false)}>Ouvrir la liste</Btn>
      </Ligne>
    </div>
  );
}
