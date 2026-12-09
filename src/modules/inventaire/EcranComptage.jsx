import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import ComptageRapide from './ComptageRapide.jsx';
import { dateCH } from './inventaireLignes.js';
import PastillePoints, { porteurPoints } from '../points/PastillePoints.jsx';
import { usePastillesPoints } from '../points/IndicateursPoints.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Écran « Je compte » : l'en-tête du comptage (Retour, périmètre et date,
// « Ajouter des produits », « Terminer le comptage », « Rouvrir ») puis
// ComptageRapide tel quel, qui porte déjà la progression, les zones, les
// filtres et l'ajout rapide. La saisie reste dans Inventaire.jsx (brouillon,
// blur, file hors-ligne) : tout arrive en props.
// « Changer la date » (lot A, A1) est un lien de la ligne d'état, à côté de la
// date : l'en-tête garde ses deux boutons.
// ─────────────────────────────────────────────────────────────────────────────

export default function EcranComptage({
  inv, perimetreActif, estValide, validateurNom, canManage, canEditLignes,
  onRetour, onAjouter, onTerminer, onRouvrir, onChangerDate, comptage,
}) {
  const pastilles = usePastillesPoints();
  const pointsValidation = estValide ? null : pastilles.pastille('inventaire_valide', { perimetre: perimetreActif });
  // Nombres et noms dans leurs propres nœuds : la phrase autour reste une
  // entrée du glossaire au lieu de partir à l'IA à chaque date.
  const etat = estValide
    ? <>Inventaire du <span>{dateCH(inv.date)}</span>, validé{validateurNom ? <> par <span data-no-translate>{validateurNom}</span></> : null}</>
    : (
      <>
        Inventaire du <span>{dateCH(inv.date)}</span>, en cours
        {onChangerDate && <> <button type="button" style={st.lienDate} onClick={onChangerDate}>Changer la date</button></>}
      </>
    );
  return (
    <EcranTache
      titre={<span data-no-translate>{perimetreActif}</span>}
      etat={etat}
      onRetour={onRetour}
      actions={(
        <>
          {canEditLignes && <Btn onClick={onAjouter}>Ajouter des produits</Btn>}
          {canEditLignes && <Btn variant="primary" onClick={onTerminer}>Terminer le comptage<PastillePoints n={pointsValidation} coin="ligne" /></Btn>}
          {canManage && estValide && <Btn onClick={onRouvrir}>Rouvrir</Btn>}
        </>
      )}
    >
      <ComptageRapide {...comptage} />
    </EcranTache>
  );
}

const st = {
  // Lien de la ligne d'état : la cible fait 45 px de haut au doigt sans
  // agrandir la ligne (retrait compensé par une marge négative).
  lienDate: { background: 'none', border: 'none', padding: '14px 4px', margin: '-14px 0', minHeight: 0, color: 'var(--lien)', fontFamily: 'var(--font)', fontSize: 'inherit', fontWeight: 'var(--g2)', lineHeight: 'inherit', textDecoration: 'underline', textUnderlineOffset: 2, cursor: 'pointer' },
};
