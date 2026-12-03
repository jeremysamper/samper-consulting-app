import React from 'react';
import BonsCadeaux from '../caisse/bonsCadeaux/BonsCadeaux.jsx';
import { bonEnAttente, oublierBonEnAttente } from '../caisse/bonsCadeaux/bonEnAttente.js';
import { fusionnerReglages } from '../caisse/reglages.js';
import { getReglages } from '../../services/caisseService.js';
import { isModuleActiveForEtab } from '../moduleConfig.js';

// ─────────────────────────────────────────────────────────────────────────────
// Module Bons cadeaux (06.12.2026) : l'écran des bons de la caisse, ouvert
// depuis le menu. Dans une maison qui encaisse sur sa propre caisse (Caisse
// Jouanet non active), il passe en mode hors caisse : la vente se note après
// l'encaissement sur la caisse de la maison, et un bon se débite à la main
// avec le numéro du ticket (migration 20261206_bons_cadeaux_hors_caisse).
// Dans une maison qui a la Caisse Jouanet, c'est le même écran que dans la
// Caisse : vendre y demande le droit caisse, et un bon se dépense à
// l'encaissement d'un ticket.
// Les réglages de la caisse ne servent qu'aux coordonnées imprimées sur le
// bon ; illisibles, l'établissement les donne.
// ─────────────────────────────────────────────────────────────────────────────

export default function BonsCadeauxModule({ user, etablissement, permissions }) {
  const etabId = etablissement?.id;
  const horsCaisse = !isModuleActiveForEtab(etablissement, 'caisse');
  const [config, setConfig] = React.useState({});
  React.useEffect(() => {
    let vivant = true;
    setConfig({});
    if (!etabId) return undefined;
    getReglages(etabId).then(({ data }) => { if (vivant && data) setConfig(data); });
    return () => { vivant = false; };
  }, [etabId]);
  const reglages = React.useMemo(() => fusionnerReglages(config), [config]);

  // Bon ouvert depuis son QR (bonEnAttente, App.jsx) : sa fiche s'ouvre.
  const [bonAOuvrir, setBonAOuvrir] = React.useState(null);
  React.useEffect(() => {
    const code = bonEnAttente();
    if (!code || !etabId) return;
    oublierBonEnAttente();
    setBonAOuvrir(code);
  }, [etabId]);

  return (
    <BonsCadeaux
      etablissement={etablissement}
      reglages={reglages}
      role={user?.role}
      horsCaisse={horsCaisse}
      peutVendre={horsCaisse || permissions?.caisse === true}
      codeAOuvrir={bonAOuvrir}
      onCodeOuvert={() => setBonAOuvrir(null)}
    />
  );
}
