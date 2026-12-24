import { useState } from 'react';
import { Btn } from '../../../components/ui/index.jsx';
import { Fenetre } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { zurichAjouterJours } from '../../../utils/zurichTime.js';
import { brouillonDe, dateDuSejour, demandeReportee, joursDuGroupe } from './changement.js';
import { Resume } from './DemandeChamps.jsx';
import { FenetreEnsuite } from './DemandeSuite.jsx';
import { cleNeuve } from './jours.js';
import { DateLue, Mots } from './piecesDemande.jsx';
import './demande.css';

// ─────────────────────────────────────────────────────────────────────────────
// Le client annule, ou reporte sans savoir à quand. Rien ne se perd : un groupe
// annulé se rétablit, un groupe reporté attend sa date dans les demandes en
// cours et revient avec ses plats, son devis et ses factures.
//   geste : 'annuler' | 'reporter'
//   note, periode : ce que le client a dit du report (« en septembre »)
// ─────────────────────────────────────────────────────────────────────────────

const RAPPELS = [{ id: 7, label: 'Dans 1 semaine' }, { id: 14, label: 'Dans 2 semaines' }, { id: 30, label: 'Dans 1 mois' }];

export default function AnnulerGroupe({ groupe, geste = 'annuler', note = '', periode = null, ctx, onDevis, onFini, onClose }) {
  const { aujourdhui, enLigne, groupes, auteur, maison, etablissementNom, annulerGroupe, enregistrerDemande, documentsDe, onFacture } = ctx;
  const [reporter, setReporter] = useState(geste === 'reporter');
  const [sejour] = useState(() => joursDuGroupe(groupe, groupes));
  const [seul, setSeul] = useState(false);
  const [delai, setDelai] = useState(14);
  const [enCours, setEnCours] = useState(false);
  const [fin, setFin] = useState(null);
  const [cle] = useState(cleNeuve);
  const jours = seul ? [groupe] : sejour;
  const d = { ...brouillonDe(jours[0]), dates: [dateDuSejour(jours)] };

  const valider = async () => {
    setEnCours(true);
    // La demande d'abord : si le réseau tombe au milieu, le client reste noté.
    if (reporter) {
      const demande = demandeReportee(jours, { id: cle, maintenant: new Date().toISOString(), auteur, note, periode });
      const bilan = await enregistrerDemande({ ...demande, statut: 'a_rappeler', echeanceDate: zurichAjouterJours(aujourdhui, delai), echeanceHeure: '' });
      if (bilan === 'refusee') { setEnCours(false); notify("Le report n’a pas été enregistré. Votre rôle ne le permet pas.", 'error'); return; }
    }
    for (const g of jours) {
      const { error } = await annulerGroupe(g.id, true);
      if (error) { setEnCours(false); notify(error, 'error'); return; }
    }
    setEnCours(false);
    const { devis, factures } = reporter ? { devis: [], factures: [] } : documentsDe(jours.map((g) => g.id));
    if (!d.email && !d.telephone && !devis.length && !factures.length) {
      notify(reporter ? 'Groupe reporté.' : 'Le groupe a été annulé.', 'success');
      onFini();
      return;
    }
    setFin({ suite: reporter ? 'reportee' : 'annulee', d, groupe: jours[0], aRevoir: { devis, factures } });
  };

  if (fin) {
    return (
      <FenetreEnsuite fin={fin} contexte={{ suite: fin.suite, maison, etablissementNom }} onRevoirDevis={onDevis} onFacture={onFacture} onClose={onFini} />
    );
  }
  return (
    <Fenetre
      // titre-libre : formulation validée par Jérémy, 24.12.2026.
      id="groupe-annuler" titre={reporter ? 'Voulez-vous reporter ce groupe ?' : 'Voulez-vous annuler ce groupe ?'} sousTitre={<span data-no-translate="">{groupe.nom}</span>} largeur={440} onClose={onClose}
      pied={reporter ? <Btn variant="primary" disabled={enCours || !enLigne} onClick={valider}>Reporter le groupe</Btn> : (
        <>
          <Btn disabled={enCours} onClick={() => setReporter(true)}>Reporter sans date</Btn>
          <Btn variant="danger" disabled={enCours || !enLigne} onClick={valider}>Annuler le groupe</Btn>
        </>
      )}
    >
      <p className="dmg-resume"><Resume d={d} /></p>
      {sejour.length > 1 && (
        <Mots
          libelle="Jours concernés" valeur={seul ? 'seul' : 'tous'} vidable={false} onChange={(v) => setSeul(v === 'seul')}
          choix={[{ id: 'tous', label: 'Tout le séjour' }, { id: 'seul', label: <DateLue date={groupe.dateEvenement} annee={false} /> }]}
        />
      )}
      {reporter ? (
        <>
          <p className="phrase">Le groupe attend sa nouvelle date dans les demandes en cours. Plats, devis et factures sont gardés.</p>
          <div className="dmg-case">
            <span className="dmg-nom">Rappeler le client</span>
            <Mots libelle="Rappeler le client" choix={RAPPELS} valeur={delai} vidable={false} onChange={setDelai} />
          </div>
        </>
      ) : <p className="phrase">Le groupe reste dans la liste, barré. Il peut être rétabli.</p>}
    </Fenetre>
  );
}
