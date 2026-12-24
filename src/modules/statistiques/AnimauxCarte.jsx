import { useMemo, useState } from 'react';
import { Btn, ChoixFiltre, Compte, GroupeListe, Precisions, Rangee } from '../../components/ui/index.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { navigateToPage } from '../../services/navigationService.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { serieRapports } from '../caisse/rapports/calculRapports.js';
import { etatMarges } from '../comptabilite/serieMarges.js';
import { trancheEntiere } from './agregation.js';
import {
  ANIMAUX, RAISONS, cartesAComparer, classerPlats, groupesAPart, partDeMarge, platsDeCarte, ventesParPlat,
} from './animauxCarte.js';
import DessinAnimal from './AnimauxDessins.jsx';
import { PERIODES_CARTE, bornesCarte } from './carteInteractive.js';
import { nombreDe } from './echelles.js';
import { useLectureStatistiques } from './useLectureStatistiques.js';
import './animauxCarte.css';

// ─────────────────────────────────────────────────────────────────────────────
// Statistiques, « Animaux » : les plats de la carte rangés en quatre familles,
// selon ce qu'ils vendent et ce qu'ils rapportent (animauxCarte.js). En haut ce
// qui se vend bien, à gauche ce qui rapporte bien. Chaque case dit quoi faire,
// et ce qui manque à un plat pour devenir une étoile.
//
// Rien n'est lu ni calculé autrement qu'ailleurs : les ventes sont celles des
// Rapports de la caisse, les coûts et les prix ceux des Marges. L'écran s'ouvre
// donc à qui voit les deux.
// ─────────────────────────────────────────────────────────────────────────────

const AUCUNE_SONDE = [];
const PLATS_VISIBLES = 5;
const NOMS_VISIBLES = 8;

// Une case : l'animal, sa famille, ce qu'il faut faire, puis ses plats.
function CaseAnimal({ animal, plats, part }) {
  const [tout, setTout] = useState(false);
  const montres = tout ? plats : plats.slice(0, PLATS_VISIBLES);
  return (
    <section className={`animal${animal.ton ? ` ton-${animal.ton}` : ''}`} data-animal={animal.id} aria-labelledby={`animal-${animal.id}`}>
      <div className="animal-tete">
        <DessinAnimal id={animal.id} />
        <div style={{ minWidth: 0 }}>
          <h2 className="animal-nom" id={`animal-${animal.id}`}>{animal.nom}</h2>
          <p className="animal-compte">
            <span data-no-translate>{plats.length}</span> <span>{plats.length > 1 ? 'plats' : 'plat'}</span>
            {part != null && plats.length > 0 ? <>, <span data-no-translate>{nombreDe(part, 'pct', { court: true })} %</span> <span>de la marge</span></> : null}
          </p>
          <p className="animal-conseil">{animal.conseil}</p>
        </div>
      </div>
      {plats.length ? (
        <table className="animal-plats">
          <thead><tr><th>Plat</th><th>Vendus</th><th>Marge en CHF</th></tr></thead>
          <tbody>
            {montres.map((p) => (
              <tr key={p.id}>
                <td>
                  <span data-no-translate>{p.nom}</span>
                  {p.incomplet > 0 && <small>coût incomplet</small>}
                </td>
                <td>
                  <span data-no-translate>{nombreDe(p.qte, 'nombre')}</span>
                  {p.ventesManquantes != null && <small><span>il en faut</span> <span data-no-translate>{nombreDe(p.qte + p.ventesManquantes, 'nombre')}</span></small>}
                </td>
                <td>
                  <span data-no-translate>{nombreDe(p.marge, 'chf')}</span>
                  {p.margeManquante != null && <small><span>il faut</span> <span data-no-translate>{nombreDe(Math.ceil((p.marge + p.margeManquante) * 20 - 1e-6) / 20, 'chf')}</span></small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="animal-vide">Vous n’avez aucun plat sur cette période.</p>}
      {plats.length > PLATS_VISIBLES && (
        <Btn className="animal-suite" onClick={() => setTout((v) => !v)}>
          {tout ? 'Voir moins' : <span><span>Voir les</span> <span data-no-translate>{plats.length}</span> <span>plats</span></span>}
        </Btn>
      )}
    </section>
  );
}

//   avant : le choix de l'analyse, posé au début de la barre au téléphone
export default function AnimauxCarte({ etablissement, role, avant = null }) {
  const etabId = etablissement?.id || null;
  const aujourdhui = zurichToday();
  const [periode, setPeriode] = useState('30');
  const [carteId, setCarteId] = useState('');
  const { debut, fin } = useMemo(() => bornesCarte(periode, aujourdhui), [periode, aujourdhui]);
  const demandes = useMemo(() => ['caisse', 'marges'].map((famille) => ({ famille, debut, fin })), [debut, fin]);
  const { lectureDe, reessayer } = useLectureStatistiques({ etabId, aujourdhui, visibles: AUCUNE_SONDE, demandes });
  const ventes = lectureDe('caisse', debut, fin);
  const marges = lectureDe('marges', debut, fin);

  const cartes = useMemo(() => (marges?.status === 'ready' ? etatMarges({ ...marges.data, consultant: role === 'consultant' }).cartes : []), [marges, role]);
  const proposees = useMemo(() => cartesAComparer(cartes), [cartes]);
  const vendus = useMemo(() => {
    if (ventes?.status !== 'ready') return null;
    return ventesParPlat(serieRapports(ventes.data, { type: 'libre', debut, fin }, [trancheEntiere(debut, fin)])[0].plats.lignes);
  }, [ventes, debut, fin]);
  // Une carte retirée entre deux lectures : retour à toutes les cartes.
  const choisie = proposees.some((x) => x.carte.id === carteId) ? carteId : '';
  const resultat = useMemo(() => (vendus && marges?.status === 'ready' ? classerPlats(platsDeCarte(cartes, choisie), vendus) : null), [vendus, marges, cartes, choisie]);

  const enEchec = [ventes?.status === 'error' && 'caisse', marges?.status === 'error' && 'marges'].filter(Boolean);
  const aPart = resultat ? groupesAPart(resultat.aPart) : [];

  return (
    <div data-stat-animaux={resultat ? 'pret' : 'attente'} style={{ minWidth: 0 }}>
      <div className="pile-tete stat-barre">
        {avant}
        {avant
          ? <ChoixFiltre libelle="Période" valeur={periode} options={PERIODES_CARTE} onChange={setPeriode} />
          : <SegmentedTabs tabs={PERIODES_CARTE} active={periode} onChange={setPeriode} />}
        {proposees.length > 1 && (
          <ChoixFiltre
            libelle="Carte" court defaut="" valeur={choisie} onChange={setCarteId} style={avant ? undefined : { marginLeft: 'auto' }}
            options={[{ id: '', label: 'Toutes les cartes' }, ...proposees.map((x) => ({ id: x.carte.id, label: x.carte.nom, brut: true }))]}
          />
        )}
      </div>

      {enEchec.length > 0 && (
        <div className="bandeau-alerte" role="alert">
          <span>Nous n’avons pas pu récupérer les ventes ou coûts. Vérifiez votre connexion et réessayez.</span>
          <Btn onClick={() => enEchec.forEach(reessayer)}>Réessayer</Btn>
        </div>
      )}
      {!resultat && !enEchec.length && <p className="phrase">Lecture en cours</p>}

      {resultat && (
        <>
          <div className="animaux">
            {ANIMAUX.map((a) => <CaseAnimal key={a.id} animal={a} plats={resultat.familles[a.id]} part={partDeMarge(resultat, a.id)} />)}
          </div>

          {aPart.length > 0 && (
            <GroupeListe
              titre={<Compte titre="Pas encore classés" n={resultat.aPart.length} />}
              outils={<Btn onClick={() => navigateToPage('cartes')}>Ouvrir Cartes & Recettes</Btn>}
            >
              {aPart.map(({ raison, plats }) => (
                <Rangee
                  key={raison}
                  titre={RAISONS[raison]}
                  detail={(
                    <>
                      <span data-no-translate>{plats.slice(0, NOMS_VISIBLES).map((p) => p.nom).join(', ')}</span>
                      {plats.length > NOMS_VISIBLES && <> <span>et</span> <span data-no-translate>{plats.length - NOMS_VISIBLES}</span> <span>de plus</span></>}
                    </>
                  )}
                  droite={<><span data-no-translate>{plats.length}</span> <span>{plats.length > 1 ? 'plats' : 'plat'}</span></>}
                />
              ))}
            </GroupeListe>
          )}

          <Precisions>
            <p>Chaque plat est comparé aux plats de sa catégorie, sur la période choisie.</p>
            <p>Bien vendu : au moins 70 % de la moyenne des ventes de sa catégorie.</p>
            <p>Bonne marge : au moins la marge moyenne par portion de sa catégorie, selon les ventes.</p>
            <p>Marge : prix de vente TVA comprise, moins le coût des ingrédients. Ventes lues en caisse.</p>
            {resultat.incomplets > 0 && <p>Il manque le prix d’un ingrédient. Votre marge réelle est donc inférieure à la marge affichée.</p>}
            <p>Méthode de Kasavana et Smith, 1982.</p>
          </Precisions>
        </>
      )}
    </div>
  );
}
