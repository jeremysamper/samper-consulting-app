import { useEffect, useSyncExternalStore } from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { getPendingPunchCount, subscribePendingPunches } from '../services/offline/punchSync.js';
import { getPendingSaisieCount, subscribePendingSaisies } from '../services/offline/inventaireSync.js';
import { getPendingReleveCount, subscribePendingReleves } from '../services/offline/haccpReleveSync.js';
import { getPendingGesteCount, subscribePendingGestes } from '../services/offline/etagesSync.js';
import { libelleBandeau } from '../modules/etages/statutsHorsLigne.js';
import { getPendingEncaissementCount, subscribePendingEncaissements } from '../services/offline/caisseSync.js';
import { applyPwaUpdate, isPwaUpdateReady, subscribePwaUpdate, verifierMiseAJour } from '../pwa/registerPwa.js';
import { getCompatibilite, subscribeCompatibilite, suivreCompatibilite } from '../pwa/compatibilite.js';
import { dbService } from '../services/dbService.js';
import UpdatePrompt from './UpdatePrompt.jsx';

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
 *   3. mise à jour dispo   -> bouton « Mettre à jour » (skipWaiting maîtrisé)
 *                             + grande fenêtre UpdatePrompt (le bandeau seul
 *                             passait inaperçu) ; pas affichée hors-ligne ni
 *                             tant qu'une saisie attend d'être synchronisée
 *
 * Aucun bouton « Ignorer » : c'est un état, pas une notification.
 *
 * Registre de compatibilité (P0-B-E3, E3-03) : quand le serveur attend une
 * capacité que ce build n'a pas, au niveau 2 (requise) ou 3 (critique), le
 * bandeau le dit, la nouvelle version est cherchée tout de suite, et la
 * fenêtre en parle. Jamais de mise à jour forcée : elle reste au geste, et
 * elle attend toujours la fin de l'envoi des files hors ligne.
 */
export default function OfflineBanner() {
  const online = useOnlineStatus();
  const pending = useSyncExternalStore(subscribePendingPunches, getPendingPunchCount, () => 0);
  const saisies = useSyncExternalStore(subscribePendingSaisies, getPendingSaisieCount, () => 0);
  const relevesHaccp = useSyncExternalStore(subscribePendingReleves, getPendingReleveCount, () => 0);
  const gestesEtages = useSyncExternalStore(subscribePendingGestes, getPendingGesteCount, () => 0);
  const ventes = useSyncExternalStore(subscribePendingEncaissements, getPendingEncaissementCount, () => 0);
  const updateReady = useSyncExternalStore(subscribePwaUpdate, isPwaUpdateReady, () => false);
  const compat = useSyncExternalStore(subscribeCompatibilite, getCompatibilite, getCompatibilite);
  const niveau = compat.niveau >= 2 ? compat.niveau : 0;

  // Un seul suivi pour les deux bandeaux montés (barre mobile et bureau).
  useEffect(() => suivreCompatibilite(() => dbService.getDb()), []);
  useEffect(() => {
    if (niveau >= 2 && !updateReady) verifierMiseAJour();
  }, [niveau, updateReady]);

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
    const suite = niveau >= 2 ? ' Une mise à jour est nécessaire : elle vous sera proposée une fois l\'envoi terminé.' : '';
    return <Band kind="info" text={`${enAttente}...${suite}`} />;
  }
  if (updateReady) {
    const titres = { 0: 'Nouvelle version de l\'app disponible', 2: 'Mise à jour nécessaire de l\'app', 3: 'Mise à jour urgente de l\'app' };
    return (
      <>
        <Band
          kind={niveau >= 2 ? 'warning' : 'info'}
          text={titres[niveau]}
          action={{ label: 'Mettre à jour', onClick: applyPwaUpdate }}
        />
        <UpdatePrompt niveau={niveau} message={compat.messages[0] || ''} />
      </>
    );
  }
  if (niveau >= 2) {
    return (
      <Band
        kind="warning"
        text={niveau === 3
          ? 'Cette version de l\'app n\'est plus compatible : certaines actions sont refusées. La nouvelle version se télécharge.'
          : 'Cette version de l\'app doit être mise à jour : certaines actions sont suspendues. La nouvelle version se télécharge.'}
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
