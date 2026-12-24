import React from 'react';
import { SegmentedTabs } from '../../components/ui/index.jsx';
import { canManageModule } from '../../data/demoData.js';
import { usePointsEtat } from './pointsEtat.js';
import MesPoints from './MesPoints.jsx';
import GestionPoints from './GestionPoints.jsx';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';
import './points.css';

// ─────────────────────────────────────────────────────────────────────────────
// Module Points & boutique (lot P1, 14.11.2026).
//   Employé participant : son écran (MesPoints).
//   Qui gère « points » : Accueil, Boutique, Équipe (GestionPoints), et « Mes
//   points » en premier s'il participe lui-même.
// L'entrée du menu suit la même règle (entreeMenuVisible, useVisibleNav) ;
// LegacyModuleHost ferme la page à qui ne la verrait pas dans le menu.
// ─────────────────────────────────────────────────────────────────────────────

// « Accueil » montre d'abord les cadeaux à remettre, dans leur bandeau
// pétrole : ils n'ont plus d'onglet à eux, vide le plus souvent.
const ONGLETS_GESTION = [
  { id: 'accueil', label: 'Accueil' },
  { id: 'boutique', label: 'Boutique' },
  { id: 'equipe', label: 'Équipe' },
];
// Les réglages des points (allumer, barème, plafonds, participants) vivent
// dans Réglages > Points depuis le plan 15 (lot 2) : « Régler » y mène.

export default function Points({ user, etablissement, permissions = null }) {
  const etabId = etablissement?.id;
  const etat = usePointsEtat(etabId, user?.id, { gereFront: canManageModule(user?.role, 'points'), role: user?.role });
  const participe = etat.actif && etat.participant;
  const onglets = React.useMemo(() => [
    ...(participe ? [{ id: 'moi', label: 'Mes points' }] : []),
    ...(etat.gere ? ONGLETS_GESTION : []),
  ], [participe, etat.gere]);
  const [onglet, setOnglet] = React.useState(null);
  const courant = onglets.some((o) => o.id === onglet) ? onglet : onglets[0]?.id;

  const mesPoints = (
    <MesPoints user={user} etablissement={etablissement} permissions={permissions} bareme={etat.bareme} plafonds={{ jour: etat.plafondJour, mois: etat.plafondMois }} />
  );
  let contenu;
  if (!etat.pret) contenu = <p className="phrase">Chargement…</p>;
  else if (!onglets.length) contenu = <p className="phrase">Points indisponibles pour votre compte dans cet établissement.</p>;
  else if (!etat.gere) contenu = mesPoints;
  else {
    contenu = (
      <>
        <div className="pile-tete">
          <SegmentedTabs tabs={onglets} active={courant} onChange={setOnglet} />
          <BoutonRegler section="points" user={user} etablissement={etablissement} style={{ marginLeft: 'auto' }} />
        </div>
        {!etat.actif && (
          <p className="phrase" data-ton="warning" role="status">Les points sont désactivés. Vous pouvez les activer dans Réglages.</p>
        )}
        {courant === 'moi' ? mesPoints : <GestionPoints key={`${etabId}-${courant}`} onglet={courant} user={user} etablissement={etablissement} etat={etat} onOnglet={setOnglet} />}
      </>
    );
  }
  return <div className="points-page" data-points-ecran={etat.gere ? 'gestion' : 'participant'}><div className="pile">{contenu}</div></div>;
}
