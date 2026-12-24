import { useCallback, useEffect, useMemo, useState } from 'react';
import { BandeCouleurs, CarteCouleur } from '../components/ui/Couleurs.jsx';
import { Btn, ChoixFiltre, GroupeListe, Precisions, Rangee } from '../components/ui/index.jsx';
import SegmentedTabs from '../components/ui/SegmentedTabs.jsx';
import { zurichToday } from '../utils/zurichTime.js';
import { PERIODES_CARTE, bornesCarte, pourCent, tranchesCarte } from '../modules/statistiques/carteInteractive.js';
import { PHRASE_PASSAGES, resumePassages } from './liensQr.js';
import { lirePassagesQr, lireQrMaison } from './liensQrService.js';

// ─────────────────────────────────────────────────────────────────────────────
// Statistiques, vue « QR codes » (lot 1b, Q-19) : les passages par les QR
// permanents de la maison, par jour, semaine ou mois, et la part de chaque
// QR. Compteurs anonymes de qr_passages, écrits par qr_resoudre seulement ;
// les essais (?essai), les robots d'aperçu et les aperçus ne comptent pas.
// Mêmes droits que le module : qui ouvre les Statistiques voit cette vue.
// Le volume en jaune, la part de chaque QR en bleu ; au-delà de quatre QR, la
// liste complète suit en bandes.
// ─────────────────────────────────────────────────────────────────────────────

const QR_DANS_L_ARC = 4;
const COULEURS = ['var(--serie-1)', 'var(--serie-2)', 'var(--serie-4)', 'var(--serie-3)'];

//   avant : le choix de l'analyse, posé au début de la barre au téléphone
export default function VuePassagesQr({ etablissement, avant = null }) {
  const etabId = etablissement?.id || null;
  const [periode, setPeriode] = useState('30');
  const [etat, setEtat] = useState({ statut: 'lecture' });
  const aujourdhui = zurichToday();
  const bornes = useMemo(() => bornesCarte(periode, aujourdhui), [periode, aujourdhui]);

  const lire = useCallback(async () => {
    if (!etabId) return;
    setEtat({ statut: 'lecture' });
    const [qr, passages] = await Promise.all([lireQrMaison(etabId), lirePassagesQr(etabId, bornes.debut, bornes.fin)]);
    if (qr.erreur || passages.erreur) { setEtat({ statut: 'erreur' }); return; }
    setEtat({ statut: 'pret', resume: resumePassages(passages.lignes, qr.liens, bornes, tranchesCarte(bornes)) });
  }, [etabId, bornes]);
  useEffect(() => { lire(); }, [lire]);
  const barre = (
    <div className="pile-tete stat-barre">
      {avant}
      {avant
        ? <ChoixFiltre libelle="Période" valeur={periode} options={PERIODES_CARTE} onChange={setPeriode} />
        : <SegmentedTabs tabs={PERIODES_CARTE} active={periode} onChange={setPeriode} />}
    </div>
  );

  if (etat.statut !== 'pret') {
    return (
      <div data-stat-qr={etat.statut}>
        {barre}
        {etat.statut === 'lecture' ? <p className="phrase">Lecture en cours</p> : (
          <div className="bandeau-alerte" role="alert">
            <span>Nous n’avons pas pu lire les passages par les QR codes. Vérifiez votre connexion puis réessayez.</span>
            <Btn onClick={lire}>Réessayer</Btn>
          </div>
        )}
      </div>
    );
  }

  const { resume } = etat;
  const valeurs = resume.tranches.map((t) => t.passages);
  const max = Math.max(0, ...valeurs);
  const enArc = resume.liens.length <= QR_DANS_L_ARC;
  const premier = resume.liens[0];
  const reste = premier ? resume.total - premier.passages : 0;
  return (
    <div data-stat-qr={resume.total ? 'pret' : 'vide'}>
      {barre}
      {resume.total === 0 ? (
        <section className="bandeau"><p className="phrase">Aucun de vos QR codes n’a été utilisé sur cette période.</p></section>
      ) : (
        <BandeCouleurs>
          <CarteCouleur
            ton="soleil" titre="Passages par les QR codes" valeur={resume.total} unite={resume.total > 1 ? 'passages' : 'passage'}
            barres={{ valeurs, libelles: resume.tranches.map((t) => t.libelle), fort: max > 0 ? valeurs.indexOf(max) : -1 }}
          />
          {premier && (
            <CarteCouleur
              ton="ciel" titre="Par QR code" valeur={pourCent(premier.part)} unite={<><span>par le QR</span> <span data-no-translate="">{premier.nom}</span></>}
              arc={{
                total: resume.total,
                parts: enArc
                  ? resume.liens.map((l, i) => ({ id: l.id, valeur: l.passages, mot: <span data-no-translate="">{l.nom}</span>, couleur: COULEURS[i] }))
                  : [
                    { id: premier.id, valeur: premier.passages, mot: <span data-no-translate="">{premier.nom}</span>, couleur: COULEURS[0] },
                    { id: 'reste', valeur: reste, mot: 'par les autres', couleur: 'var(--arc-libre)' },
                  ],
              }}
            />
          )}
        </BandeCouleurs>
      )}
      {resume.total > 0 && !enArc && (
        <GroupeListe titre="Tous les QR codes">
          {resume.liens.map((l) => (
            <Rangee
              key={l.id} brut titre={l.nom}
              droite={<><span className="stat-valeur" data-no-translate="">{l.passages}</span><span className="rangee-detail" data-no-translate="">{pourCent(l.part)}</span></>}
            />
          ))}
        </GroupeListe>
      )}
      <Precisions>
        <p>{PHRASE_PASSAGES}</p>
        <p>Les essais depuis les réglages et les aperçus de lien des messageries ne comptent pas.</p>
      </Precisions>
    </div>
  );
}
