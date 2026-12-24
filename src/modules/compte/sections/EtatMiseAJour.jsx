import React from 'react';
import { Btn } from '../../../components/ui/index.jsx';
import { chercherVersion, installerVersion, lireVersion, suivreVersion, textesOuverts } from '../../../pwa/registerPwa.js';

// ─────────────────────────────────────────────────────────────────────────────
// Où en est la version de l'app sur cet appareil, et le geste qui va avec :
// chercher, ou installer tout de suite ce qui attend la nuit. La page des
// réglages le montre à trois endroits (sa vue d'ensemble, la rubrique, un
// résultat de recherche) sans l'écrire deux fois.
// ─────────────────────────────────────────────────────────────────────────────

const FRAICHE_MS = 60 * 1000;

/** L'état de la version ; ouvrir l'écran cherche déjà. */
export function useVersion() {
  const version = React.useSyncExternalStore(suivreVersion, lireVersion, lireVersion);
  React.useEffect(() => {
    const { phase, verifieeLe } = lireVersion();
    const fraiche = verifieeLe && Date.now() - Date.parse(verifieeLe) < FRAICHE_MS;
    if (phase === 'repos' && !fraiche) chercherVersion();
  }, []);
  return version;
}

export function phraseVersion(version) {
  if (version.phase === 'installation') return 'Installation en cours…';
  if (version.phase === 'telechargement') return 'Téléchargement de la nouvelle version…';
  if (version.phase === 'recherche') return "Recherche d'une mise à jour…";
  if (version.prete) return 'Une nouvelle version est prête';
  if (version.echec) return "La recherche n'a pas abouti";
  return 'Votre app est à jour';
}

/**
 * Le bouton de l'état : « Rechercher une mise à jour » ou « Installer
 * maintenant ». Un texte pas encore enregistré, ici ou dans un autre onglet, se
 * dit avant d'installer : le rechargement l'effacerait.
 */
export function GesteVersion({ version, court = false }) {
  const [perte, setPerte] = React.useState(false);
  const occupee = version.phase !== 'repos';

  const installer = async () => {
    if (!perte && await textesOuverts()) { setPerte(true); return; }
    installerVersion();
  };

  if (!version.prete) {
    return (
      <Btn onClick={chercherVersion} disabled={occupee}>
        {court ? 'Rechercher' : 'Rechercher une mise à jour'}
      </Btn>
    );
  }
  return (
    <span className="regl-maj-geste">
      {perte && <span className="phrase" data-ton="warning" role="alert">Un texte n&apos;est pas enregistré sur cet appareil. L&apos;installation l&apos;efface.</span>}
      <Btn variant={court ? 'ghost' : 'primary'} onClick={installer} disabled={occupee}>
        {perte ? 'Installer quand même' : 'Installer maintenant'}
      </Btn>
    </span>
  );
}

/** Une ligne : la phrase et son bouton. */
export function EtatMiseAJour() {
  const version = useVersion();
  return (
    <div className="regl-maj">
      <span aria-live="polite">{phraseVersion(version)}</span>
      <GesteVersion version={version} court />
    </div>
  );
}
