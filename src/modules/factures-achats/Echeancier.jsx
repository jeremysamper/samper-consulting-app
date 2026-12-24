import React from 'react';
import { echeancier } from './analysesAchats.js';
import { estFacture, trierParEcheance } from '../inventaire/facturesLogic.js';
import { dateCH } from '../inventaire/inventaireLignes.js';
import { Btn, GroupeListe, Precisions, Rangee } from '../../components/ui/index.jsx';
import { avecEcheancesPrevues, useDelaisPaiement } from './delaisPaiement.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Échéances » (Factures & achats, et le bas de la Trésorerie) : réservé au
// droit « Régler les factures » (factures_achat), comme tout statut de paiement
// dans l'app. Factures non réglées de tous les périmètres, en TTC (le montant à
// payer, comme « Régler les factures »), rangées par échéance : ce qui est en
// retard dans le bandeau pétrole, puis semaine après semaine, chaque tranche
// avec son total. Une facture sans TTC est comptée à part. Le règlement
// lui-même reste dans « Régler les factures ».
// ─────────────────────────────────────────────────────────────────────────────

const chf = (n) => (Number(n) || 0).toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const Chf = ({ v }) => (v == null ? <span>TTC à saisir</span> : <span style={{ whiteSpace: 'nowrap' }}><span>CHF</span> <span>{chf(v)}</span></span>);
const pluriel = (n, un, plusieurs) => (n > 1 ? plusieurs : un);

function Facture({ f }) {
  return (
    <Rangee
      titre={f.fournisseurNom || 'Fournisseur non lu'} brut={!!f.fournisseurNom}
      detail={(
        <>
          {f.dateEcheance ? <><span>{f.echeancePrevue ? 'échéance prévue le' : 'échéance le'}</span> <span>{dateCH(f.dateEcheance)}</span></> : <span>sans échéance</span>}
          {f.numero ? <>, <span data-no-translate>{`n° ${f.numero}`}</span></> : null}
          {(f.perimetre || '').trim() ? <>, <span data-no-translate>{f.perimetre.trim()}</span></> : null}
        </>
      )}
      droite={f.totalTTC != null ? <Chf v={f.totalTTC} /> : <span style={{ color: 'var(--warning-text)' }}>TTC à saisir</span>}
    />
  );
}

// Le total d'une tranche, et ce qui n'y est pas compté.
const Total = ({ t }) => (
  <span style={{ fontSize: 'var(--t2)', fontVariantNumeric: 'tabular-nums' }}>
    <b style={{ fontWeight: 'var(--g3)' }}><Chf v={t.montant} /></b>
    {t.sansTTC && t.montant != null ? <>, <span>{t.sansTTC}</span> <span>sans TTC</span></> : null}
  </span>
);

export default function Echeancier({ docs: docsLus, aujourdhui, onRegler }) {
  // Une facture sans échéance reçoit l'échéance prévue par le délai de son
  // fournisseur, sinon par celui de la maison (Réglages > Factures & achats).
  const etabId = (docsLus || []).find(d => d.etablissementId)?.etablissementId || null;
  const delais = useDelaisPaiement(etabId);
  const docs = React.useMemo(() => avecEcheancesPrevues(docsLus, delais), [docsLus, delais]);
  const { tranches, aRegler } = React.useMemo(() => echeancier(docs, aujourdhui), [docs, aujourdhui]);
  // Aucune facture enregistrée : rien n'est « réglé », la phrase le dit.
  const aucune = React.useMemo(() => !(docs || []).some(estFacture), [docs]);
  const pleines = tranches.filter(t => t.factures.length);
  const retard = pleines.find(t => t.id === 'retard');

  return (
    <section className="groupe pile" data-echeancier="">
      <div className="pile-tete" style={{ paddingBottom: 12 }}>
        <h2 className="groupe-titre">
          {aRegler
            ? <><span>{aRegler}</span> <span>{pluriel(aRegler, 'facture à régler', 'factures à régler')}</span></>
            : aucune ? 'Aucune facture enregistrée pour l\'instant.' : 'Toutes les factures sont réglées.'}
        </h2>
        <Btn variant={aRegler ? 'primary' : 'ghost'} onClick={onRegler}>Régler les factures</Btn>
      </div>

      {retard && (
        <section className="bandeau ton-nuit">
          <div className="groupe-tete" style={{ paddingBottom: 6 }}><h3 className="groupe-titre">En retard</h3><Total t={retard} /></div>
          <div className={retard.factures.length > 1 ? 'deux-colonnes' : undefined}>
            {trierParEcheance(retard.factures).map(f => <Facture key={f.id} f={f} />)}
          </div>
        </section>
      )}
      {pleines.filter(t => t.id !== 'retard').map(t => (
        <GroupeListe key={t.id} titre={t.label} outils={<Total t={t} />}>
          {trierParEcheance(t.factures).map(f => <Facture key={f.id} f={f} />)}
        </GroupeListe>
      ))}

      {aRegler > 0 && (
        <Precisions titre="Classement des factures">
          <p>Factures non réglées, TVA comprise, par semaine d&apos;échéance. Une facture sans montant TVA comprise n&apos;est pas comptée.</p>
        </Precisions>
      )}
    </section>
  );
}
