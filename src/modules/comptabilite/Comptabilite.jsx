import React from 'react';
import './compta.css';
import { getPermissionsForRole } from '../../data/demoData.js';
import { isPageActiveForEtab } from '../moduleConfig.js';
import { dbService } from '../../services/dbService.js';
import { navigateToPage, ouvrirVerificationAchats } from '../../services/navigationService.js';
import { notify } from '../../components/toast/index.js';
import { lignesFiduciaire } from '../inventaire/exportFiduciaire.js';
import { telechargerFichier } from '../inventaire/exportXlsxInventaire.js';
import { feuillesCompta, nomFichierCompta, xlsxCompta } from './exportCompta.js';
import { useReglageModifie } from '../../services/reglagesSignal.js';
import { readJson, writeJson } from '../../utils/storage.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { Btn } from '../../components/ui/index.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { ECRAN_ACCUEIL, useEcranModule } from '../../components/parcours/useEcranModule.js';
import BandeauNonActualise from '../previsions/BandeauNonActualise.jsx';
import AccueilCompta from './AccueilCompta.jsx';
import BarrePeriode from './BarrePeriode.jsx';
import EcranEnsemble from './EcranEnsemble.jsx';
import EcranChiffreJour from './EcranChiffreJour.jsx';
import EcranVentes from './EcranVentes.jsx';
import EcranAchats from './EcranAchats.jsx';
import EcranCharges from './EcranCharges.jsx';
import EcranPersonnel from './EcranPersonnel.jsx';
import EcranMarges from './EcranMarges.jsx';
import EcranTva from './EcranTva.jsx';
import EcranBanque from './EcranBanque.jsx';
import EcranTresorerie from './EcranTresorerie.jsx';
import FenetreExportCompta from './FenetreExportCompta.jsx';
import { writeLegacyStorage } from '../../legacy/legacyApi.js';
import { REGLAGES_DEFAUT, useLecture, useTableCompta } from './comptaService.js';
import { etatDe, useCompta } from './useCompta.js';
import { estDirection, peutReglerFactures } from './gardesCompta.js';
import { idsFacturesAVerifier, ventesComparables } from './syntheseCompta.js';
import { Chf, pluriel, st as ui } from './comptaUi.jsx';
import { useReglagesMaison } from '../../hooks/useReglagesMaison.js';
import {
  TYPES_PERIODE, libelleComparaison, libellePeriode, periodeAnnee, periodeComparable, periodeCourante, periodeMois, periodePrecedente, periodeSuivante,
  periodeTrimestre, periodesInventaire,
} from './periodesCompta.js';

// ─────────────────────────────────────────────────────────────────────────────
// COMPTABILITÉ : tout ce qui touche à l'argent, de près ou de loin, pour la
// direction. La pré-comptabilité du terrain, jamais la tenue des comptes : le
// module prépare les chiffres et les pièces pour la fiduciaire.
//
// Droits (D4, D5) : lire les chiffres = rôle consultant ou patron, ou droit
// « Régler les factures » (factures_achat) ; saisir (chiffre du jour, charges
// fixes, réglages) = ce même droit. Qui voit le module sans pouvoir lire les
// chiffres (écart personnel) voit un seul écran d'explication et aucune
// lecture n'est lancée : la RLS rendrait des listes vides, qui mentiraient.
//
// Écrans (socle des parcours) : accueil (période, rangée de couleur, ce qui
// manque, tuiles), Vue d'ensemble, Chiffre du jour, Ventes, Achats, Charges
// fixes, Personnel (consultant et patron), Marges, puis TVA, Banque et
// Trésorerie (droit « Régler les factures »), et la fenêtre « Exporter pour
// la fiduciaire » (même droit). Calculs dans des fonctions pures
// (periodesCompta, ventesCompta, chargesFixes, personnelCompta, tvaCompta,
// syntheseCompta, rapprochement, tresorerie, exportCompta et
// src/utils/chiffrage.js), lectures dans useCompta (Marges lit ses fiches à
// son ouverture seulement ; relevés bancaires lus pour ce même droit).
// ─────────────────────────────────────────────────────────────────────────────

const CLE_PERIODE = 'sc_comptabilite_periode';
const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const ECRANS_REPRIS = ['ensemble', 'ventes', 'achats', 'charges', 'marges'];

export default function Comptabilite({ user, etablissement, setPage }) {
  const direction = estDirection(user?.role);
  const peutRegler = peutReglerFactures(user?.role);
  if (!direction && !peutRegler) {
    return (
      <section className="compta" data-compta-sans-droit="">
        <p className="phrase">
          Accès réservé à la direction et aux personnes ayant le droit « Régler les factures ».
        </p>
      </section>
    );
  }
  return (
    <ModuleCompta
      key={etablissement?.id || 'aucun'}
      user={user}
      etablissement={etablissement}
      setPage={setPage}
      direction={direction}
      peutEcrire={peutRegler}
    />
  );
}

function ModuleCompta({ user, etablissement, setPage, direction, peutEcrire }) {
  const etabId = etablissement?.id || null;
  // Règles du pointage de la maison : retenues par ce hook, suivies par les
  // heures du personnel (personnelCompta, heuresPointees) ; l'écran se
  // redessine quand elles arrivent.
  useReglagesMaison(etabId);
  const aujourdhui = zurichToday();
  const legacySB = dbService.getBridge();
  const perms = getPermissionsForRole(user.role);
  const peutOuvrirAchats = perms.inventaire !== false && isPageActiveForEtab(etablissement, 'achats');

  // ── Période : type mémorisé par personne, période en cours par défaut ──
  const [type, setType] = React.useState(() => {
    const t = readJson(CLE_PERIODE, null)?.type;
    return TYPES_PERIODE.some(x => x.id === t) ? t : 'mois';
  });
  const [ancre, setAncre] = React.useState(null); // début de la période choisie ; null = en cours
  // Lot 5 : exercice et cartes de l'accueil choisis par la maison, lus avant
  // la période (l'année est l'exercice).
  const reglagesLus = useTableCompta('compta_reglages', etabId, { actif: !!etabId, ordre: ['etablissement_id'] });
  const affichage = React.useMemo(() => ({ ...REGLAGES_DEFAUT, ...(reglagesLus.lignes[0] || {}) }), [reglagesLus.lignes]);
  const debutMois = affichage.exerciceDebutMois;
  const [fenetre, setFenetre] = React.useState(null); // { type: 'export', choix, tva }
  const fermerFenetre = React.useCallback(() => setFenetre(null), []);
  const [jourSaisie, setJourSaisie] = React.useState(null);

  const lireInventaires = React.useCallback(() => legacySB.db.listInventaires(etabId, { strict: true }), [etabId]);
  const inventaires = useLecture(`compta-inventaires|${etabId}`, lireInventaires, { actif: !!etabId && !!legacySB, tables: ['inventaires'] });
  const periodesInv = React.useMemo(() => periodesInventaire(inventaires.data || [], aujourdhui), [inventaires.data, aujourdhui]);

  const periode = React.useMemo(() => {
    if (type === 'inventaire') return (ancre && periodesInv.find(p => p.debut === ancre)) || periodesInv[periodesInv.length - 1] || null;
    if (!ancre) return periodeCourante(type, aujourdhui, { debutMois });
    if (type === 'trimestre') return periodeTrimestre(ancre);
    if (type === 'annee') return periodeAnnee(ancre, debutMois);
    return periodeMois(ancre);
  }, [type, ancre, periodesInv, aujourdhui, debutMois]);
  // Sans inventaire validé, les tuiles se lisent sur le mois en cours.
  const periodeCalcul = React.useMemo(() => periode || periodeMois(aujourdhui), [periode, aujourdhui]);
  const precedente = React.useMemo(() => (periode ? periodePrecedente(periode, { periodesInv }) : null), [periode, periodesInv]);
  // Les écarts comparent à durée égale (un mois entamé aux mêmes jours du
  // mois précédent) ; « précédent » de la barre ouvre la période entière.
  const comparaison = React.useMemo(() => periodeComparable(periode, precedente, aujourdhui), [periode, precedente, aujourdhui]);
  const suivante = periode ? periodeSuivante(periode, aujourdhui, { periodesInv }) : null;

  const choisirType = (t) => {
    setType(t);
    setAncre(null);
    writeJson(CLE_PERIODE, { type: t });
  };

  const data = useCompta({ etablissement, periode: periodeCalcul, precedente: comparaison, aujourdhui, inventaires, direction, banque: peutEcrire });
  // Réglages enregistrés dans la page des réglages (section 'comptabilite') :
  // les chiffres gardés montés se recalculent sans recharger l'app.
  useReglageModifie('comptabilite', () => { data.reloadTout(); reglagesLus.reload(); });

  // Un écran soumis à un droit n'est repris que si le droit est là.
  const repris = [...ECRANS_REPRIS, ...(direction ? ['personnel'] : []), ...(peutEcrire ? ['tva', 'banque', 'tresorerie'] : [])];
  const { ecran, setEcran, retourAccueil } = useEcranModule('comptabilite', {
    repris,
    surRetour: () => setJourSaisie(null),
  });
  // La vue d'ensemble et les Marges s'ouvrent dans Statistiques (analyses
  // « Comptabilité » et « Marges ») : elles n'ont plus d'entrée ici. Une
  // période d'inventaire garde sa vue d'ensemble dans ce module : la variation
  // de stock n'est pas comptée par les Statistiques.
  const ouvrir = (e) => {
    if (e === 'marges' || (e === 'ensemble' && periode?.type !== 'inventaire')) return;
    if (e) setEcran(e);
  };
  const ouvrirAchats = () => (typeof setPage === 'function' ? setPage('achats') : navigateToPage('achats'));
  // « Régler les factures » de l'échéancier : Factures & achats s'ouvre sur cet écran.
  const ouvrirReglement = () => { writeLegacyStorage('sc_achats_ecran', 'reglement'); ouvrirAchats(); };
  const decompteTva = data.tva.decomptes[data.tva.defaut];
  const ouvrirExport = (choix = 'periode', tva = decompteTva.periode) => setFenetre({ type: 'export', choix, tva });

  const s = data.synthese;
  const { etats } = data;
  // Un manque ne s'affiche que si les lectures dont il dépend ont abouti.
  const manquesVisibles = s.manques.filter((m) => {
    if (m.id === 'jours') return etats.couverture === 'ready' && etats.ventes === 'ready' && data.ventesJour.status !== 'absente';
    if (['sansHt', 'sansTaux', 'doublons'].includes(m.id)) return etats.achats === 'ready';
    if (m.id === 'aucuneCharge') return data.charges.status === 'ready';
    if (m.id === 'inventaire') return etats.matiere === 'ready';
    return true;
  });

  // Lot 5 : chaque manque ouvre l'endroit où il se corrige. Un jour sans
  // chiffre : sa saisie, sur le premier jour manquant ; une facture sans
  // montant hors TVA ou sans taux : Factures & achats, sur la vérification de
  // ces factures ; aucune charge fixe : la fenêtre d'une charge neuve.
  const [chargeNeuve, setChargeNeuve] = React.useState(false);
  const ouvrirManque = (m) => {
    if (m.id === 'jours' && peutEcrire && data.ventesJour.status === 'ready' && s.ventes?.manquants?.length) {
      setJourSaisie(s.ventes.manquants[0]);
      setEcran('jour');
      return;
    }
    if ((m.id === 'sansHt' || m.id === 'sansTaux') && peutOuvrirAchats && periodeCalcul) {
      const ids = idsFacturesAVerifier(data.docs, periodeCalcul, m.id);
      if (ids.length) { ouvrirVerificationAchats(ids); return; }
    }
    if (m.id === 'aucuneCharge' && peutEcrire) { setChargeNeuve(true); setEcran('charges'); return; }
    ouvrir(m.ecran);
  };

  // Lot 5 : « Export fiduciaire » de l'accueil, en une touche : le classeur
  // Excel de la période affichée, celui que donnerait la fenêtre d'export.
  const pretExport = Boolean(periode) && etatDe(
    etats.ventes, etats.achats,
    data.charges.status === 'absente' ? 'ready' : etats.charges,
    direction ? (etats.personnel === 'absente' ? 'ready' : etats.personnel) : 'ready',
  ) === 'ready';
  const exporterFiduciaire = () => {
    if (!pretExport) return;
    const lignesAchats = lignesFiduciaire(data.docs, { debut: periode.debut, fin: periode.fin });
    const feuilles = feuillesCompta({ periode, synthese: data.synthese, parJour: data.parJour, lignesAchats, etatTva: data.tvaPeriode, direction });
    telechargerFichier(xlsxCompta(feuilles), nomFichierCompta(periode.debut, periode.fin, 'xlsx'), MIME_XLSX);
    notify('Classeur Excel téléchargé.', 'success');
  };

  const libelle = periode ? libellePeriode(periode) : '';
  const libellePrec = comparaison ? libellePeriode(comparaison) : '';
  const actions = peutEcrire
    ? [
      { id: 'exporter', label: 'Exporter', detail: 'Ventes, factures d’achat, charges fixes et état TVA pour la fiduciaire.', onClick: () => ouvrirExport() },
      // Les réglages s'ouvrent par la page des réglages seule (section 'comptabilite').
    ]
    : [];

  const barre = (
    <BarrePeriode
      type={type}
      onType={choisirType}
      libelle={libelle}
      comparaison={comparaison && data.precedente && type !== 'inventaire' ? libelleComparaison(comparaison) : null}
      peutPrecedent={!!precedente}
      peutSuivant={!!suivante}
      onPrecedent={() => precedente && setAncre(precedente.debut)}
      onSuivant={() => suivante && setAncre(suivante.debut)}
      actions={actions}
    />
  );

  const etatPeriode = libelle ? <><span>{libelle}</span>{libellePrec ? <>, <span>comparé à</span> <span>{libellePrec}</span></> : null}</> : null;

  return (
    <div className="compta" style={ui.page} data-compta="">
      {data.enEchec && <BandeauNonActualise onRetry={data.reloadTout} />}

      {ecran === ECRAN_ACCUEIL && (
        <AccueilCompta
          barre={barre}
          periode={periode}
          precedente={comparaison}
          aujourdhui={aujourdhui}
          data={{ ...data, manquesVisibles }}
          direction={direction}
          peutEcrire={peutEcrire}
          onOuvrir={ouvrir}
          onManque={ouvrirManque}
          cartes={affichage.cartesAccueil}
          fiduciaire={peutEcrire ? { pret: pretExport, onExporter: exporterFiduciaire } : null}
        />
      )}

      {ecran === 'ensemble' && (
        <EcranTache titre="Vue d'ensemble" etat={etatPeriode} onRetour={retourAccueil}>
          <EcranEnsemble
            s={s}
            p={data.precedente}
            periode={periodeCalcul}
            precedente={comparaison}
            hebergement={data.hebergement}
            comparable={etats.couverture === 'ready' && ventesComparables(data.precedente?.ventes)}
            direction={direction}
            etatPersonnel={etats.personnel}
            reglages={data.reglages}
          />
        </EcranTache>
      )}

      {ecran === 'jour' && (
        <EcranTache titre="Chiffre du jour" etat="Montants TVA comprise, comme sur le ticket de caisse du soir." onRetour={retourAccueil}>
          <EcranChiffreJour
            etabId={etabId}
            aujourdhui={aujourdhui}
            jourInitial={jourSaisie}
            peutEcrire={peutEcrire}
            hebergement={data.hebergement}
            absente={data.ventesJour.status === 'absente'}
            parJourTout={data.parJourTout}
            joursOuverts={data.joursOuverts}
            horairesPrets={etats.couverture === 'ready'}
            notesCouvrent={data.notesCouvrent}
            onEnregistre={data.ventesJour.reload}
          />
        </EcranTache>
      )}

      {ecran === 'ventes' && (
        <EcranTache
          titre="Ventes"
          etat={!libelle ? null : s.ventes?.ttc != null
            ? <><span>{libelle}</span> : <Chf v={s.ventes.ttc} /> <span>TVA comprise</span></>
            : <span>{libelle}</span>}
          onRetour={retourAccueil}
        >
          <EcranVentes
            s={s}
            parJour={data.parJour}
            peutEcrire={peutEcrire && data.ventesJour.status === 'ready'}
            couverturePrete={etats.couverture === 'ready' && data.ventesJour.status !== 'absente'}
            hebergement={data.hebergement}
            onSaisir={(j) => { setJourSaisie(j); setEcran('jour'); }}
          />
        </EcranTache>
      )}

      {ecran === 'achats' && (
        <EcranTache
          titre="Achats"
          etat={libelle && etats.achats === 'ready'
            ? <><span>{libelle}</span> : <span>{s.matiere.factures}</span> <span>{pluriel(s.matiere.factures, 'facture,', 'factures,')}</span> <Chf v={s.matiere.achatsHt} /> <span>hors TVA</span></>
            : null}
          onRetour={retourAccueil}
          actions={peutOuvrirAchats ? <Btn variant="primary" onClick={ouvrirAchats}>Ouvrir Factures & achats</Btn> : null}
        >
          <EcranAchats s={s} etat={etats.achats} onManque={ouvrirManque} onAchats={peutOuvrirAchats ? ouvrirAchats : null} />
        </EcranTache>
      )}

      {ecran === 'charges' && (
        <EcranCharges
          etabId={etabId}
          charges={data.charges}
          aujourdhui={aujourdhui}
          peutEcrire={peutEcrire}
          doublons={s.doublons}
          onRetour={() => { setChargeNeuve(false); retourAccueil(); }}
          onChange={data.charges.reload}
          ouvrirNouvelle={chargeNeuve}
        />
      )}

      {ecran === 'personnel' && direction && (
        <EcranPersonnel
          etabId={etabId}
          libelle={libellePeriode(periodeCalcul)}
          periode={periodeCalcul}
          aujourdhui={aujourdhui}
          personnel={s.personnelDetail}
          etat={etats.personnel}
          salaires={data.salaires.lignes}
          onRetour={retourAccueil}
          onChange={data.salaires.reload}
        />
      )}

      {ecran === 'marges' && (
        <EcranMarges etabId={etabId} user={user} onRetour={retourAccueil} />
      )}

      {ecran === 'tva' && peutEcrire && (
        <EcranTache
          titre="TVA"
          etat={data.reglages.methodeTva === 'tdfn' ? 'Taux de la dette fiscale nette, décompte par semestre' : 'Méthode effective, décompte par trimestre'}
          onRetour={retourAccueil}
        >
          <EcranTva
            key={data.reglages.methodeTva}
            decomptes={data.tva.decomptes}
            defaut={data.tva.defaut}
            etat={etats.tva}
            chargesAbsentes={data.charges.status === 'absente'}
            charges={data.charges.status === 'ready' ? data.charges.lignes : null}
            docs={data.docs}
            onExporter={(p) => ouvrirExport('tva', p)}
          />
        </EcranTache>
      )}

      {ecran === 'banque' && peutEcrire && (
        <EcranBanque
          etabId={etabId}
          userId={user.id}
          releves={data.releves}
          lignes={data.lignesReleve}
          docs={data.docs}
          onRetour={retourAccueil}
          onChange={() => Promise.all([data.releves.reload(), data.lignesReleve.reload(), data.achats.reload()])}
        />
      )}

      {ecran === 'tresorerie' && peutEcrire && (
        <EcranTache titre="Trésorerie" etat="8 prochaines semaines" onRetour={retourAccueil}>
          {etats.achats === 'loading' ? <p className="phrase">Chargement…</p> : (
            <EcranTresorerie
              docs={data.docs}
              charges={data.charges.status === 'ready' ? data.charges.lignes : null}
              chargesAbsentes={data.charges.status === 'absente'}
              decomptesTva={etats.tva === 'ready' ? data.tva.decomptes : []}
              salaireMensuel={data.salaireMensuel}
              moisSalaires={data.moisPasse}
              direction={direction}
              parJour={data.parJourTout}
              aujourdhui={aujourdhui}
              solde={data.releves.status === 'ready' ? data.banque.solde : null}
              onRegler={ouvrirReglement}
            />
          )}
        </EcranTache>
      )}

      {fenetre?.type === 'export' && peutEcrire && (
        <FenetreExportCompta
          etablissement={etablissement}
          direction={direction}
          periode={periodeCalcul}
          data={data}
          tvaPeriode={fenetre.tva}
          choixInitial={fenetre.choix}
          aujourdhui={aujourdhui}
          inventaires={inventaires}
          onClose={fermerFenetre}
        />
      )}
    </div>
  );
}
