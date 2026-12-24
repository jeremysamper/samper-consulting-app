import React from 'react';
import { parFournisseur } from '../factures-achats/analysesAchats.js';
import { GroupeListe, Rangee } from '../../components/ui/index.jsx';
import { BandeauGestes } from '../../components/ui/Couleurs.jsx';
import { Chf, dateCH, pluriel } from './comptaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Achats de la période : synthèse lue dans les pièces de Factures & achats,
// rien n'est réécrit ici (D10). Même règle que les Analyses des dépenses : HT,
// sinon TTC, sinon lignes ; les bons de livraison ne sont pas additionnés.
// Corriger une pièce se fait dans Factures & achats : le bouton en tête, ou la
// ligne « Vérifier » de ce qui manque (onManque, onAchats).
// ─────────────────────────────────────────────────────────────────────────────

export default function EcranAchats({ s, etat, onManque, onAchats = null }) {
  const m = s.matiere;
  const fournisseurs = React.useMemo(() => parFournisseur(m.liste || []), [m.liste]);

  if (etat === 'loading') return <p className="phrase">Chargement…</p>;
  if (etat === 'error') return <p className="phrase" data-ton="danger">Nous n’avons pas pu récupérer les factures pour l’instant. Nouvel essai en cours.</p>;

  const verifier = [
    m.sansHt > 0 && {
      id: 'sansHt', titre: <><span>{m.sansHt}</span> <span>{pluriel(m.sansHt, 'facture sans montant hors TVA', 'factures sans montant hors TVA')}</span></>,
      detail: pluriel(m.sansHt, 'comptée TVA comprise', 'comptées TVA comprise'), geste: onAchats ? 'Vérifier' : null, onClick: onAchats ? () => onManque({ id: 'sansHt', ecran: 'achats' }) : null,
    },
    m.sansTaux > 0 && {
      id: 'sansTaux', titre: <><span>{m.sansTaux}</span> <span>{pluriel(m.sansTaux, 'facture sans taux de TVA', 'factures sans taux de TVA')}</span></>,
      geste: onAchats ? 'Vérifier' : null, onClick: onAchats ? () => onManque({ id: 'sansTaux', ecran: 'achats' }) : null,
    },
    m.sansMontant > 0 && {
      id: 'sansMontant', titre: <><span>{m.sansMontant}</span> <span>{pluriel(m.sansMontant, 'facture sans aucun montant', 'factures sans aucun montant')}</span></>,
      detail: pluriel(m.sansMontant, 'non additionnée', 'non additionnées'), geste: onAchats ? 'Vérifier' : null, onClick: onAchats,
    },
    ...s.doublons.map(d => ({
      id: `${d.charge.id}-${d.facture.id}`, titre: 'Possible doublon avec une charge fixe', attrs: { 'data-doublons': '' },
      detail: <><span data-no-translate>{d.facture.fournisseurNom}</span>, <span>facture du</span> <span>{dateCH(d.facture.dateDocument)}</span></>,
    })),
  ];

  return (
    <div className="pile">
      {!m.factures && <p className="phrase">Vous n’avez aucune facture d’achat datée de cette période.</p>}
      <BandeauGestes titre="À vérifier" data-a-verifier="" lignes={verifier} />
      {s.doublons.length > 0 && <p className="phrase">Une facture et une charge fixe identiques comptent deux fois. Gardez l’une des deux.</p>}
      {fournisseurs.length > 0 && (
        <GroupeListe titre="Par fournisseur" data-par-fournisseur="">
          {fournisseurs.map(f => (
            <Rangee key={f.cle} brut titre={f.label} detail={<><span>{f.total}</span> <span>{pluriel(f.total, 'facture', 'factures')}</span></>} droite={<Chf v={f.montant} />} />
          ))}
        </GroupeListe>
      )}
      {m.bons > 0 && (
        <p className="phrase">
          <span>Non additionnés :</span> <span>{m.bons}</span> <span>{pluriel(m.bons, 'bon de livraison ou de commande', 'bons de livraison ou de commande')}</span>
        </p>
      )}
    </div>
  );
}
