import React from 'react';
import { Rangee } from '../../components/ui/index.jsx';
import { chf, dateCH } from './comptaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Descriptions partagées de la Banque : un paiement du relevé en une ligne de
// liste (Paiement) ou en une phrase (DescLigne : « -1 567,45 le 25.10.2026,
// FELLAY VINS SA »), et une facture d'achat (« Fellay Vins n° 2026-311, réglée
// le 25.10.2026 »). Noms, numéros et textes de la banque en data-no-translate ;
// nombres et dates dans leurs propres nœuds.
// ─────────────────────────────────────────────────────────────────────────────

export const montantSigne = (m) => `${Number(m) < 0 ? '-' : '+'}${chf(Math.abs(Number(m) || 0))}`;

export function DescLigne({ ligne }) {
  const nom = ligne.contrepartie || ligne.libelle || '';
  return (
    <>
      <span style={{ fontFamily: 'var(--font-num)', whiteSpace: 'nowrap', color: Number(ligne.montant) > 0 ? 'var(--success-text)' : 'var(--text)' }}>
        {montantSigne(ligne.montant)}
      </span>
      {' '}<span>le</span> <span>{dateCH(ligne.dateOperation)}</span>
      {nom ? <>, <span data-no-translate>{nom}</span></> : null}
    </>
  );
}

// À qui, le texte de la banque quand il aide à trancher (texte), puis `detail`
// (la facture) ; à droite le montant et sa date.
export function Paiement({ ligne, texte = false, detail = null, ...props }) {
  const nom = ligne.contrepartie || ligne.libelle || '';
  const libelle = texte && ligne.contrepartie ? ligne.libelle : '';
  return (
    <Rangee
      titre={nom || 'Paiement sans nom'} brut={!!nom}
      detail={libelle || detail ? (
        <>
          {libelle && <span style={{ display: 'block' }} data-no-translate>{libelle}</span>}
          {detail}
        </>
      ) : null}
      droite={(
        <>
          <span style={{ fontFamily: 'var(--font-num)', whiteSpace: 'nowrap', color: Number(ligne.montant) > 0 ? 'var(--success-text)' : undefined }}>{montantSigne(ligne.montant)}</span>
          <span className="rangee-detail">{dateCH(ligne.dateOperation)}</span>
        </>
      )}
      {...props}
    />
  );
}

export function DescFacture({ facture: f, statut = true }) {
  return (
    <>
      <span data-no-translate>{f.fournisseurNom || 'Fournisseur non lu'}</span>
      {f.numero ? <> <span>n°</span> <span data-no-translate>{f.numero}</span></> : null}
      {statut && (f.regleLe
        ? <>, <span>réglée le</span> <span>{dateCH(f.regleLe)}</span></>
        : f.dateEcheance
          ? <>, <span>à régler, échéance le</span> <span>{dateCH(f.dateEcheance)}</span></>
          : <>, <span>à régler</span></>)}
    </>
  );
}
