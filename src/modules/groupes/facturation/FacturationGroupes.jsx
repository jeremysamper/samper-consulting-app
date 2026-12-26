import { useEffect, useMemo, useState } from 'react';
import { Btn, ChoixFiltre, GroupeListe, Rangee, SegmentedTabs } from '../../../components/ui/index.jsx';
import { BandeCouleurs, CarteCouleur } from '../../../components/ui/Couleurs.jsx';
import SearchToggle from '../../../components/ui/SearchToggle.jsx';
import { ouvrirFicheEtablissement } from '../../../services/navigationService.js';
import { makeSearchMatcher } from '../../../utils/searchText.js';
import {
  ETATS_FACTURE, STATUTS_DEVIS, chf, csvFacturation, dateFr, encaisseParMois, etatDevis, etatFacture, labelMode, reperesFacturation,
} from './calculs.js';
import { objetDocument } from './documents.js';
import { Pastille, TON_DEVIS, TON_FACTURE } from './ui.jsx';
import './facturation.css';

// ─────────────────────────────────────────────────────────────────────────────
// Onglet « Devis et factures » de Groupes : l'encaissé mois par mois, les devis
// en cours, ce qui reste à encaisser ; puis trois listes, devis, factures et
// paiements, chacune avec son filtre d'état et la loupe. Une ligne ouvre sa
// fenêtre. Suivi à part de la Comptabilité
// (décision du 23.11.2026) : l'export CSV sert la fiduciaire.
// ─────────────────────────────────────────────────────────────────────────────

const FILTRES_DEVIS = [
  { id: 'en_cours', label: 'En cours', garde: (e) => e === 'brouillon' || e === 'envoye' },
  { id: 'accepte', label: 'Acceptés', garde: (e) => e === 'accepte' },
  { id: 'clos', label: 'Refusés ou expirés', garde: (e) => e === 'refuse' || e === 'expire' },
  { id: 'tous', label: 'Tous', garde: () => true },
];
const FILTRES_FACTURES = [
  { id: 'a_encaisser', label: 'À encaisser', garde: (e) => ['a_payer', 'partiel', 'en_retard'].includes(e) },
  { id: 'en_retard', label: 'En retard', garde: (e) => e === 'en_retard' },
  { id: 'prevue', label: 'Prévues', garde: (e) => e === 'prevue' },
  { id: 'payee', label: 'Payées', garde: (e) => e === 'payee' },
  { id: 'toutes', label: 'Toutes', garde: () => true },
];

const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const rond = (n) => Math.round(n).toLocaleString('fr-CH');

export function telechargerCsv(facturation, aujourdhui, nomEtab) {
  const csv = csvFacturation({ factures: facturation.factures, paiements: facturation.paiements }, aujourdhui);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `factures-groupes-${String(nomEtab || '').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}-${aujourdhui}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// memoire : ref tenue par Groupes. Un devis s'ouvre en écran plein à la place
// de l'onglet, qui est démonté ; il revient sur la même vue, les mêmes filtres
// et la même recherche.
export default function FacturationGroupes({ ctx, fenetres, memoire }) {
  const { facturation, aujourdhui, reglages } = ctx;
  const m = memoire?.current || {};
  const [vue, setVue] = useState(m.vue || 'factures');
  const [filtreDevis, setFiltreDevis] = useState(m.filtreDevis || 'en_cours');
  const [filtreFactures, setFiltreFactures] = useState(m.filtreFactures || 'a_encaisser');
  const [recherche, setRecherche] = useState(m.recherche || '');
  useEffect(() => {
    if (memoire) memoire.current = { vue, filtreDevis, filtreFactures, recherche };
  }, [memoire, vue, filtreDevis, filtreFactures, recherche]);
  const correspond = useMemo(() => makeSearchMatcher(recherche), [recherche]);

  const reperes = useMemo(
    () => reperesFacturation({ devis: facturation.devis, factures: facturation.factures, paiements: facturation.paiements }, aujourdhui),
    [facturation.devis, facturation.factures, facturation.paiements, aujourdhui],
  );
  const parMois = useMemo(() => encaisseParMois(facturation.paiements, aujourdhui), [facturation.paiements, aujourdhui]);
  const enCours = useMemo(() => facturation.devis
    .filter((d) => FILTRES_DEVIS[0].garde(etatDevis(d, aujourdhui)))
    .sort((a, b) => String(b.dateDevis).localeCompare(String(a.dateDevis))), [facturation.devis, aujourdhui]);
  const facturesParId = useMemo(() => new Map(facturation.factures.map((f) => [f.id, f])), [facturation.factures]);

  const devisVus = useMemo(() => {
    const g = FILTRES_DEVIS.find((x) => x.id === filtreDevis)?.garde || (() => true);
    return facturation.devis
      .filter((d) => g(etatDevis(d, aujourdhui)))
      .filter((d) => correspond([d.numero, d.clientNom, d.clientContact, objetDocument(d)].join(' ')))
      .sort((a, b) => String(b.dateDevis).localeCompare(String(a.dateDevis)) || String(b.numero).localeCompare(String(a.numero)));
  }, [facturation.devis, filtreDevis, correspond, aujourdhui]);

  const facturesVues = useMemo(() => {
    const g = FILTRES_FACTURES.find((x) => x.id === filtreFactures)?.garde || (() => true);
    return facturation.factures
      .map((f) => ({ f, e: etatFacture(f, facturation.paiements, aujourdhui) }))
      .filter(({ e }) => g(e.etat))
      .filter(({ f }) => correspond([f.numero, f.clientNom, f.libelle, f.titre].join(' ')))
      .sort((a, b) => String(a.f.echeance || a.f.dateFacture || '9999').localeCompare(String(b.f.echeance || b.f.dateFacture || '9999')));
  }, [facturation.factures, facturation.paiements, filtreFactures, correspond, aujourdhui]);

  const paiementsVus = useMemo(() => facturation.paiements
    .filter((p) => {
      const f = facturesParId.get(p.factureId);
      return correspond([f?.numero, f?.clientNom, p.reference, labelMode(p.mode)].join(' '));
    })
    .sort((a, b) => String(b.datePaiement).localeCompare(String(a.datePaiement))), [facturation.paiements, facturesParId, correspond]);
  if (facturation.status === 'absent') {
    return <p className="phrase" data-ton="warning">Vous ne pouvez pas consulter vos devis et factures pour le moment.</p>;
  }
  if (facturation.status === 'error') {
    return (
      <div className="bandeau-alerte">
        <span>Nous n’avons pas pu récupérer les devis et factures. Vérifiez votre connexion.</span>
        <Btn onClick={facturation.reload}>Réessayer</Btn>
      </div>
    );
  }
  if (facturation.status === 'loading') return <p className="phrase">Lecture en cours</p>;

  const identiteIncomplete = !reglages.raisonSociale || !reglages.npa || !reglages.localite || !reglages.iban;
  const encaisseEnTout = parMois.reduce((s, m2) => s + m2.montant, 0);
  const voirDevis = () => { setVue('devis'); setFiltreDevis('en_cours'); };
  const voirFactures = (filtre) => { setVue('factures'); setFiltreFactures(filtre); };

  return (
    <div className="fac-page">
      <div className="pile">
        {identiteIncomplete && (
          <div className="bandeau-alerte">
            <span style={{ flex: '1 1 260px' }}>
              Complétez l’identité de facturation : raison sociale, adresse, IBAN et TVA.
            </span>
            {['consultant', 'patron'].includes(ctx.user?.role) && <Btn onClick={() => ouvrirFicheEtablissement(ctx.etablissement?.id)}>Ouvrir la fiche de l’établissement</Btn>}
          </div>
        )}

        <BandeCouleurs>
          <CarteCouleur
            ton="soleil" titre="Encaissé" sous="Six derniers mois" valeur={chf(reperes.encaisseMois)} unite="CHF ce mois"
            vide={encaisseEnTout > 0 ? null : 'Aucun paiement n’a été reçu ces six derniers mois.'}
            barres={{
              valeurs: parMois.map((x) => Math.max(0, x.montant)), libelles: parMois.map((x) => MOIS_COURTS[Number(x.mois.slice(5)) - 1]),
              textes: parMois.map((x) => (x.montant ? rond(x.montant) : '')), fort: parMois.length - 1,
            }}
            onOuvrir={() => setVue('paiements')} libelleOuvrir="Voir les paiements"
          />
          <CarteCouleur
            titre="Devis en cours" vide={enCours.length ? null : 'Vous n’avez aucun devis en cours.'}
            valeur={reperes.devisEnCours} unite={<>pour <span data-no-translate>{chf(reperes.montantDevisEnCours)}</span> CHF</>}
            lignes={enCours.slice(0, 3).map((d) => ({
              id: d.id, titre: <span data-no-translate>{d.clientNom}</span>, detail: objetDocument(d),
              droite: <span data-no-translate>{chf(d.total)}</span>, onClick: () => fenetres.ouvrirDevis(d),
            }))}
            onOuvrir={voirDevis} libelleOuvrir="Voir les devis en cours"
          />
          <CarteCouleur
            ton="ciel" titre="À encaisser" vide={reperes.aEncaisser > 0 ? null : 'Vous n’avez rien à encaisser.'}
            valeur={chf(reperes.aEncaisser)} unite="CHF"
            arc={{ total: reperes.aEncaisser, parts: [
              { id: 'retard', valeur: reperes.enRetard, texte: chf(reperes.enRetard), mot: 'en retard', couleur: 'var(--danger-strong)' },
              { id: 'delai', valeur: reperes.aEncaisser - reperes.enRetard, texte: chf(reperes.aEncaisser - reperes.enRetard), mot: 'dans les délais', couleur: 'var(--serie-1)' },
            ] }}
            onOuvrir={() => voirFactures('a_encaisser')} libelleOuvrir="Voir les factures à encaisser"
          />
        </BandeCouleurs>

        <GroupeListe
          className="titre-haut" style={{ paddingTop: 18 }}
          outils={(
            <>
              <SegmentedTabs
                titre="Liste" tabs={[{ id: 'devis', label: 'Devis' }, { id: 'factures', label: 'Factures' }, { id: 'paiements', label: 'Paiements' }]}
                active={vue} onChange={setVue}
              />
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 16, marginLeft: 'auto' }}>
                {vue !== 'paiements' && (
                  <ChoixFiltre
                    libelle="État" valeur={vue === 'devis' ? filtreDevis : filtreFactures} onChange={vue === 'devis' ? setFiltreDevis : setFiltreFactures}
                    options={(vue === 'devis' ? FILTRES_DEVIS : FILTRES_FACTURES).map(({ id, label }) => ({ id, label }))}
                  />
                )}
                <SearchToggle value={recherche} onChange={setRecherche} placeholder="Client, numéro…" />
              </span>
            </>
          )}
        >
          {vue === 'devis' && !devisVus.length && <p>Vous n’avez aucun devis dans cette vue.</p>}
          {vue === 'devis' && devisVus.map((d) => {
            const e = etatDevis(d, aujourdhui);
            return (
              <Rangee
                key={d.id} brut titre={d.clientNom} onClick={() => fenetres.ouvrirDevis(d)}
                detail={<><span data-no-translate>{d.numero}</span>, {objetDocument(d)}</>}
                droite={<Montant valeur={d.total}><Pastille ton={TON_DEVIS[e]}>{STATUTS_DEVIS[e]?.label}</Pastille></Montant>}
              />
            );
          })}

          {vue === 'factures' && !facturesVues.length && <p>Vous n’avez aucune facture dans cette vue.</p>}
          {vue === 'factures' && facturesVues.map(({ f, e }) => (
            <Rangee
              key={f.id} brut titre={f.clientNom} onClick={() => fenetres.ouvrirFacture(f)}
              detail={(
                <>
                  {f.numero ? <span data-no-translate>{f.numero}</span> : <span>Facture</span>}
                  {f.libelle && f.libelle !== 'Facture' ? <>, <span>{f.libelle}</span></> : null}
                  {f.echeance ? <>, <span>échéance</span> <span data-no-translate>{dateFr(f.echeance)}</span></> : null}
                </>
              )}
              droite={(
                <Montant valeur={f.montant}>
                  <Pastille ton={TON_FACTURE[e.etat]}>
                    <span>{ETATS_FACTURE[e.etat].label}</span>
                    {(e.etat === 'partiel' || (e.etat === 'en_retard' && e.paye > 0)) && <>, <span>reste</span> <span data-no-translate>{chf(e.reste)}</span></>}
                  </Pastille>
                </Montant>
              )}
            />
          ))}

          {vue === 'paiements' && !paiementsVus.length && <p>Aucun paiement n’a été saisi.</p>}
          {vue === 'paiements' && paiementsVus.map((p) => {
            const f = facturesParId.get(p.factureId);
            return (
              <Rangee
                key={p.id} brut titre={f?.clientNom || 'Facture'} onClick={() => f && fenetres.ouvrirFacture(f)}
                detail={(
                  <>
                    <span data-no-translate>{dateFr(p.datePaiement)}</span>, <span>{labelMode(p.mode)}</span>
                    {f?.numero ? <>, <span data-no-translate>{f.numero}</span></> : null}
                    {p.reference ? <>, <span data-no-translate>{p.reference}</span></> : null}
                  </>
                )}
                droite={<Montant valeur={p.montant} />}
              />
            );
          })}
        </GroupeListe>
      </div>
    </div>
  );
}

// Un montant et, dessous, l'état de son document.
export const Montant = ({ valeur, children = null }) => (
  <>
    <span style={{ fontWeight: 'var(--g3)' }} data-no-translate>{chf(valeur)}</span>
    {children && <span className="rangee-detail">{children}</span>}
  </>
);
