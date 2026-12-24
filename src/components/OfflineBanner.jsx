import { useSyncExternalStore } from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { getPendingPunchCount, subscribePendingPunches } from '../services/offline/punchSync.js';
import { getPendingSaisieCount, subscribePendingSaisies } from '../services/offline/inventaireSync.js';
import { getPendingReleveCount, subscribePendingReleves } from '../services/offline/haccpReleveSync.js';
import { getPendingGesteCount, subscribePendingGestes } from '../services/offline/etagesSync.js';
import { libelleBandeau } from '../modules/etages/statutsHorsLigne.js';
import { getPendingEncaissementCount, subscribePendingEncaissements } from '../services/offline/caisseSync.js';
import { getPendingDemandeCount, subscribePendingDemandes } from '../services/offline/demandesGroupesSync.js';
import { installerVersion, lireVersion, suivreVersion } from '../pwa/registerPwa.js';
import BandeCoque from './BandeCoque.jsx';
import { Btn } from './ui/index.jsx';

/**
 * OfflineBanner
 *
 * Bandeau d'état global (BandeCoque) : visible mais non bloquant, intégré
 * sous le header mobile et au-dessus du header desktop. Trois états, par
 * priorité :
 *
 *   1. hors-ligne          -> tokens warning + nombre de punches en attente
 *   2. punches en attente  -> tokens info (réseau revenu, sync en cours) ;
 *                             disparaît seul une fois la file vidée
 *   3. correction demandée -> le consultant demande cette version à tous les
 *      par le consultant       appareils (Réglages > Mise à jour) : l'écran la
 *                             prend seul dès qu'il se repose, le bouton la
 *                             prend tout de suite
 *
 * Une version ordinaire ne s'annonce plus (23.12.2026) : elle s'installe à 4 h
 * du matin, src/pwa/majAuto.js.
 *
 * Aucun bouton « Ignorer » : c'est un état, pas une notification.
 */
export default function OfflineBanner() {
  const online = useOnlineStatus();
  const pending = useSyncExternalStore(subscribePendingPunches, getPendingPunchCount, () => 0);
  const saisies = useSyncExternalStore(subscribePendingSaisies, getPendingSaisieCount, () => 0);
  const relevesHaccp = useSyncExternalStore(subscribePendingReleves, getPendingReleveCount, () => 0);
  const gestesEtages = useSyncExternalStore(subscribePendingGestes, getPendingGesteCount, () => 0);
  const ventes = useSyncExternalStore(subscribePendingEncaissements, getPendingEncaissementCount, () => 0);
  const demandes = useSyncExternalStore(subscribePendingDemandes, getPendingDemandeCount, () => 0);
  const version = useSyncExternalStore(suivreVersion, lireVersion, lireVersion);

  const punchLabel = `${pending} pointage${pending > 1 ? 's' : ''} en attente de synchronisation`;
  const saisieLabel = `${saisies} quantité${saisies > 1 ? 's' : ''} d’inventaire en attente de synchronisation`;
  const releveLabel = `${relevesHaccp} relevé${relevesHaccp > 1 ? 's' : ''} HACCP en attente de synchronisation`;
  const venteLabel = `${ventes} vente${ventes > 1 ? 's' : ''} en espèces en attente d’envoi`;
  const demandeLabel = `${demandes} demande${demandes > 1 ? 's' : ''} de groupe en attente d’envoi`;
  // Les files coexistent : on annonce ce qui attend réellement plutôt
  // qu'un compteur agrégé, qui ne dirait pas à qui s'adresser en cas de blocage.
  const enAttente = [
    pending > 0 ? punchLabel : null,
    saisies > 0 ? saisieLabel : null,
    relevesHaccp > 0 ? releveLabel : null,
    gestesEtages > 0 ? libelleBandeau(gestesEtages) : null,
    ventes > 0 ? venteLabel : null,
    demandes > 0 ? demandeLabel : null,
  ].filter(Boolean).join(', ');

  if (!online) {
    return (
      <BandeCoque ton="warning">
        {enAttente
          ? `Hors ligne : ${enAttente}`
          : 'Hors ligne. Pointage, inventaire, relevés HACCP et fiches déjà chargées restent disponibles.'}
      </BandeCoque>
    );
  }
  if (enAttente) {
    return <BandeCoque ton="info">{`${enAttente}…`}</BandeCoque>;
  }
  if (version.urgence && version.prete) {
    return (
      <BandeCoque gestes={<Btn onClick={installerVersion}>Installer maintenant</Btn>}>
        Une correction importante est prête. Elle sera installée dès que vous n’utiliserez plus cet écran.
      </BandeCoque>
    );
  }
  return null;
}
