import { useSyncExternalStore } from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { getPendingPunchCount, subscribePendingPunches } from '../services/offline/punchSync.js';
import { getPendingSaisieCount, subscribePendingSaisies } from '../services/offline/inventaireSync.js';
import { getPendingReleveCount, subscribePendingReleves } from '../services/offline/haccpReleveSync.js';
import { getPendingGesteCount, subscribePendingGestes } from '../services/offline/etagesSync.js';
import { libelleBandeau } from '../modules/etages/statutsHorsLigne.js';
import { getPendingEncaissementCount, subscribePendingEncaissements } from '../services/offline/caisseSync.js';
import { installerVersion, lireVersion, suivreVersion } from '../pwa/registerPwa.js';

/**
 * OfflineBanner
 *
 * Bandeau d'état global, décliné du pattern PosTokenAlertBanner (J6a) :
 * bande fine, visible mais non bloquante, intégrée sous le header mobile
 * et au-dessus du header desktop. Trois états, par priorité :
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
  const version = useSyncExternalStore(suivreVersion, lireVersion, lireVersion);

  const punchLabel = `${pending} pointage${pending > 1 ? 's' : ''} en attente de synchronisation`;
  const saisieLabel = `${saisies} quantité${saisies > 1 ? 's' : ''} d'inventaire en attente de synchronisation`;
  const releveLabel = `${relevesHaccp} relevé${relevesHaccp > 1 ? 's' : ''} HACCP en attente de synchronisation`;
  const venteLabel = `${ventes} vente${ventes > 1 ? 's' : ''} en espèces en attente d'envoi`;
  // Les files coexistent : on annonce ce qui attend réellement plutôt
  // qu'un compteur agrégé, qui ne dirait pas à qui s'adresser en cas de blocage.
  const enAttente = [
    pending > 0 ? punchLabel : null,
    saisies > 0 ? saisieLabel : null,
    relevesHaccp > 0 ? releveLabel : null,
    gestesEtages > 0 ? libelleBandeau(gestesEtages) : null,
    ventes > 0 ? venteLabel : null,
  ].filter(Boolean).join(', ');

  if (!online) {
    return (
      <Band
        kind="warning"
        text={enAttente
          ? `Hors ligne : ${enAttente}`
          : 'Hors ligne : pointages, comptages d\'inventaire, relevés HACCP et fiches déjà chargées restent disponibles'}
      />
    );
  }
  if (enAttente) {
    return <Band kind="info" text={`${enAttente}...`} />;
  }
  if (version.urgence && version.prete) {
    return (
      <Band
        kind="info"
        text="Correction importante prête. Elle s'installe dès que l'écran est inutilisé."
        action={{ label: 'Installer maintenant', onClick: installerVersion }}
      />
    );
  }
  return null;
}

function Band({ kind, text, action }) {
  return (
    <div
      role="status"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        padding: '7px 16px',
        background: `var(--${kind}-bg-soft, var(--${kind}-bg))`,
        borderBottom: `1.5px solid var(--${kind}-bd, var(--${kind}-text))`,
        flexShrink: 0,
      }}
    >
      <span
        style={{
          fontSize: 12,
          fontWeight: 500,
          color: `var(--${kind}-text)`,
          fontFamily: 'var(--font)',
          lineHeight: 1.4,
          textAlign: 'center',
        }}
      >
        {text}
      </span>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          style={{
            padding: '4px 12px',
            borderRadius: 6,
            border: `1.5px solid var(--${kind}-text)`,
            background: 'transparent',
            color: `var(--${kind}-text)`,
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
            fontFamily: 'var(--font)',
            flexShrink: 0,
            whiteSpace: 'nowrap',
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
