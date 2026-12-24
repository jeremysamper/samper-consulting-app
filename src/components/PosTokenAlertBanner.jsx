import { AlertTriangle } from 'lucide-react';
import BandeCoque from './BandeCoque.jsx';
import { Btn } from './ui/index.jsx';

/**
 * PosTokenAlertBanner
 *
 * Bandeau d'alerte global affiché quand ≥1 connexion POS est dégradée.
 * Persistant - pas de bouton "Ignorer" (c'est un état métier, pas une notif).
 *
 * variant='banner'  → bande pleine largeur, au-dessus du header (desktop)
 * variant='pill' :   picto rouge parmi les outils de la barre du haut (mobile)
 *
 * @param {object}   props
 * @param {Array}    props.unhealthy     Liste des connexions dégradées (depuis usePosConnectionHealth)
 * @param {function} props.onReconnect   Callback → navigate vers Paramètres (Option A)
 * @param {string}   [props.variant]     'banner' (défaut) | 'pill'
 */
export default function PosTokenAlertBanner({ unhealthy = [], onReconnect, variant = 'banner' }) {
  if (!unhealthy.length) return null;

  const n = unhealthy.length;

  // Le nom et le nombre sont dans leur propre nœud : la phrase reste la même
  // d'une maison à l'autre, elle ne part qu'une fois au traducteur.
  if (variant === 'pill') {
    const message = 'Lightspeed est déconnecté : la synchronisation des ventes est en pause. Reconnecter';
    return (
      <button type="button" className="app-bar-btn" onClick={onReconnect} title={message} aria-label={message} style={s.picto}>
        <AlertTriangle size={20} strokeWidth={2} aria-hidden="true" />
      </button>
    );
  }

  return (
    <BandeCoque ton="danger" role="alert" gestes={<Btn onClick={onReconnect}>Reconnecter</Btn>}>
      Lightspeed est déconnecté pour{' '}
      {n === 1 ? <span data-no-translate="">{unhealthy[0].nom}</span> : <><span data-no-translate="">{n}</span> établissements</>}
      <span>. La synchronisation des ventes est en pause.</span>
    </BandeCoque>
  );
}

const s = {
  picto: {
    width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
    padding: 0, background: 'none', border: 'none', color: 'var(--danger-text)', cursor: 'pointer',
  },
};
