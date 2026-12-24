import { zurichToday } from '../../utils/zurichTime.js';
import BoiteEnvoi from './BoiteEnvoi.jsx';
import { Anniversaires, useEtatEnvoi } from './MailingSpa.jsx';
import { mapClient, useSpaParametres, useSpaTable } from './spaData.js';
import { Encart } from './spaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Section « Spa : e-mails » de la page des réglages : la boîte d'envoi et les
// bons d'anniversaire automatiques (objet, message, expéditeur, adresse de
// réponse, signature), tels qu'ils étaient en tête de l'onglet E-mails du Spa.
// Mêmes composants, mêmes lectures et mêmes écritures ; l'onglet garde les
// actualités et l'historique.
// ─────────────────────────────────────────────────────────────────────────────

export default function SectionSpaEmails({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const clients = useSpaTable('spa_clients', etabId, { map: mapClient, limit: 10000 });
  const { parametres, status, enregistrer } = useSpaParametres(etabId);
  const { etat, erreurService, chargerEtat, configure, adresseEnvoi } = useEtatEnvoi(etabId);
  if (!etabId) return null;
  const actifs = clients.rows.filter((c) => !c.archive);
  return (
    <div className="spa-liaisons">
      <BoiteEnvoi
        etablissementId={etabId}
        etat={etat}
        erreurService={erreurService}
        onRecharger={chargerEtat}
        consultant={user?.role === 'consultant'}
      />
      {(status === 'absent' || clients.status === 'absent') && <Encart ton="alerte">Vous n’avez pas encore accès à cette fonction.</Encart>}
      {status === 'loading' && <p className="spa-note">Chargement…</p>}
      {status !== 'loading' && status !== 'absent' && clients.status !== 'absent' && (
        <Anniversaires
          etablissement={etablissement}
          parametres={parametres}
          enregistrer={enregistrer}
          clients={actifs}
          aujourdhui={zurichToday()}
          envoiPossible={configure === true}
          adresseEnvoi={adresseEnvoi}
        />
      )}
    </div>
  );
}
