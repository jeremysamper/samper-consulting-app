import React from 'react';
import { Building2, CalendarRange, Coins, FileSpreadsheet, Landmark, Percent, Receipt, TrendingUp, Users } from 'lucide-react';
import { echeancier } from '../factures-achats/analysesAchats.js';
import { estFacture } from '../inventaire/facturesLogic.js';
import AccueilModule from '../../components/parcours/AccueilModule.jsx';
import CouleursCompta from './CouleursCompta.jsx';
import LigneManques from './LigneManques.jsx';
import EtatAbsent from './EtatAbsent.jsx';
import { Chf, pluriel } from './comptaUi.jsx';
import { ventesComparables } from './syntheseCompta.js';
import { libellePeriode } from './periodesCompta.js';
import { moyenneMensuelle } from './chargesFixes.js';

// ─────────────────────────────────────────────────────────────────────────────
// Accueil de la Comptabilité (D22), en bandeaux de toute la largeur : la
// période, la rangée de couleur (chiffre d'affaires, coûts, résultat), ce qui
// manque pour des chiffres justes, puis une tuile par tâche. Une tuile hors
// droit n'est pas rendue (Personnel : consultant et patron ; TVA, Banque et
// Trésorerie : « Régler les factures »). Nombres et dates dans leurs propres
// nœuds.
// ─────────────────────────────────────────────────────────────────────────────

// Lot 5 : `cartes` = cartes choisies par la maison (null = les quatre) ;
// `fiduciaire` = { pret, onExporter } pour la tuile « Export fiduciaire »
// (classeur de la période affichée en une touche) ; `onManque` ouvre la
// saisie d'un manque.
export default function AccueilCompta({
  barre, periode, precedente, aujourdhui, data, direction, peutEcrire, onOuvrir, onManque, cartes = null, fiduciaire = null,
}) {
  const voit = (id) => !cartes || !cartes.length || cartes.includes(id);
  const s = data.synthese;
  const p = data.precedente;
  const { etats } = data;
  // Chiffre d'affaires et résultat ne se comparent qu'à une période précédente
  // dont les ventes sont connues (ventesComparables).
  const comparable = etats.couverture === 'ready' && ventesComparables(p?.ventes);

  // Deux inventaires ne se suivent jamais au même intervalle : cinq jours contre
  // un mois donneraient « -71 % ». La vue d'ensemble pose les deux côte à côte.
  const ecarts = periode?.type === 'inventaire' ? null : precedente;

  // Rien à chiffrer : personne sur la période, ou aucun salaire ni coût moyen.
  const etatPersonnel = etats.personnel;
  const personnelVide = s.personnel == null && s.personnelDetail
    ? (s.personnelDetail.lignes.length ? <>salaires à saisir</> : <>aucun contrat ni horaire sur la période</>)
    : null;

  // ── Tuiles ──
  const absenteVentes = data.ventesJour.status === 'absente';
  const absenteCharges = data.charges.status === 'absente';
  const jourDuJour = data.parJourTout.find(j => j.jour === aujourdhui && j.source);
  const moyenne = moyenneMensuelle(data.charges.lignes, aujourdhui);
  const nCharges = data.charges.lignes.length;
  const tuiles = [
    fiduciaire && periode && {
      id: 'fiduciaire', libelle: 'Export fiduciaire', Icone: FileSpreadsheet, onClick: fiduciaire.pret ? fiduciaire.onExporter : undefined,
      etat: fiduciaire.pret ? <><span>Excel,</span> <span>{libellePeriode(periode)}</span></> : <>Chargement…</>,
    },
    {
      id: 'jour', libelle: 'Chiffre du jour', Icone: Coins, onClick: () => onOuvrir('jour'),
      etat: absenteVentes ? <>Pas encore activé</>
        : data.ventesJour.status !== 'ready' ? null
          : jourDuJour ? <><span>Aujourd'hui :</span> <Chf v={jourDuJour.ttc} /></> : <>Pas encore saisi aujourd’hui</>,
    },
    {
      id: 'ventes', libelle: 'Ventes', Icone: TrendingUp, onClick: () => onOuvrir('ventes'),
      etat: etats.ventes !== 'ready' ? null
        : s.ventes?.ttc != null ? <><Chf v={s.ventes.ttc} /> <span>TVA comprise</span></> : <>Aucune vente connue</>,
    },
    {
      id: 'achats', libelle: 'Achats', Icone: Receipt, onClick: () => onOuvrir('achats'),
      etat: etats.achats !== 'ready' ? null
        : <><span>{s.matiere.factures}</span> <span>{pluriel(s.matiere.factures, 'facture,', 'factures,')}</span> <Chf v={s.matiere.achatsHt} /> <span>hors TVA</span></>,
    },
    {
      id: 'charges', libelle: 'Charges fixes', Icone: Building2, onClick: () => onOuvrir('charges'),
      etat: absenteCharges ? <>Pas encore activé</>
        : data.charges.status !== 'ready' ? null
          : nCharges ? <><span>{nCharges}</span> <span>{pluriel(nCharges, 'charge,', 'charges,')}</span> <Chf v={moyenne.ttc} /> <span>par mois</span> <span>TVA comprise</span></> : <>Aucune charge saisie</>,
    },
    direction && {
      id: 'personnel', libelle: 'Personnel', Icone: Users, onClick: () => onOuvrir('personnel'),
      etat: etatPersonnel === 'absente' ? <>Pas encore activé</>
        : etatPersonnel !== 'ready' ? null
          : personnelVide || <><Chf v={s.personnel} /> <span>estimés</span></>,
    },
    peutEcrire && {
      id: 'tva', libelle: 'TVA', Icone: Percent, onClick: () => onOuvrir('tva'),
      etat: etats.tva !== 'ready' ? null : (() => {
        // Le trimestre en cours ; le précédent, tant qu'il reste à déclarer
        // (échéance pas encore passée), est nommé à la suite.
        const d = data.tva.decomptes[1];
        const aDeclarer = data.tva.defaut === 0 ? data.tva.decomptes[0] : null;
        const suite = aDeclarer ? <>, <span>{aDeclarer.periode.libelle}</span> <span>à déclarer</span></> : null;
        if (d.etat.due == null) return <><span>{d.periode.libelle}</span>{suite}</>;
        // Trop peu de jours de ventes : ni montant ni « crédit » (tvaCompta).
        if (!d.etat.ventesCompletes) return <><span>Chiffre d’affaires incomplet</span>, <span>{d.periode.libelle}</span>{suite}</>;
        return d.etat.due < 0
          ? <><span>Crédit de</span> <Chf v={-d.etat.due} /> <span>estimé pour le</span> <span>{d.periode.libelle}</span>{suite}</>
          : <><Chf v={d.etat.due} /> <span>estimés pour le</span> <span>{d.periode.libelle}</span>{suite}</>;
      })(),
    },
    peutEcrire && {
      id: 'banque', libelle: 'Banque', Icone: Landmark, onClick: () => onOuvrir('banque'),
      etat: data.releves.status === 'absente' || data.lignesReleve.status === 'absente' ? <>Pas encore activé</>
        : data.releves.status !== 'ready' || data.lignesReleve.status !== 'ready' ? null
          : !data.banque.dernier ? <>Aucun relevé importé</>
            : data.banque.aRapprocher
              ? <><span>{data.banque.aRapprocher}</span> <span>{pluriel(data.banque.aRapprocher, 'paiement à rapprocher', 'paiements à rapprocher')}</span></>
              : <>Tous les paiements sont rapprochés</>,
    },
    peutEcrire && {
      id: 'tresorerie', libelle: 'Trésorerie', Icone: CalendarRange, onClick: () => onOuvrir('tresorerie'),
      etat: etats.achats !== 'ready' ? null : (() => {
        const { tranches, aRegler } = echeancier(data.docs, aujourdhui);
        const retard = tranches.find(t => t.id === 'retard')?.factures.length || 0;
        if (!aRegler) return (data.docs || []).some(estFacture) ? <>Toutes les factures sont réglées.</> : <>Aucune facture n’a été enregistrée pour l’instant.</>;
        return <><span>{aRegler}</span> <span>{pluriel(aRegler, 'facture à régler,', 'factures à régler,')}</span> <span>{retard}</span> <span>en retard</span></>;
      })(),
    },
  ].filter(Boolean);

  return (
    <div className="pile">
      {data.migrationAbsente && <EtatAbsent bandeau />}

      {barre}

      {periode ? (
        <>
          <CouleursCompta
            s={s} p={p} precedente={ecarts} periode={periode} aujourdhui={aujourdhui} parJour={data.parJour} etats={etats}
            direction={direction} comparable={comparable} voit={voit} onOuvrir={onOuvrir}
          />
          <LigneManques manques={data.manquesVisibles} onOuvrir={onOuvrir} onManque={onManque} />
        </>
      ) : (
        <p className="phrase">Validez un inventaire pour utiliser cette période.</p>
      )}

      <AccueilModule tuiles={tuiles} />
    </div>
  );
}
