import { useCallback, useEffect, useMemo, useState } from 'react';
import { BandeCouleurs, CarteCouleur } from '../../components/ui/Couleurs.jsx';
import { Btn, ChoixFiltre, Compte, GroupeListe, Precisions, Rangee } from '../../components/ui/index.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { zurichToday } from '../../utils/zurichTime.js';
import { NOMS_LANGUES } from '../../carte/langues.js';
import { PERIODES_CARTE, PHRASE_INDICATIVE, bornesCarte, pourCent, resumeCarte } from './carteInteractive.js';
import { lireConsultations, lireNomsCarte } from './carteInteractiveLecture.js';

// ─────────────────────────────────────────────────────────────────────────────
// Statistiques, vue « Carte interactive » (lot 4) : ce que les clients
// regardent sur la carte en ligne. Les ouvertures de la carte (part venue du
// QR d'une table), les fiches de plats ouvertes, les plats les plus regardés
// et, quand la maison en a plusieurs, chaque carte et chaque langue. Mêmes
// droits que le module : qui ouvre les Statistiques voit cette vue.
// Une rangée de couleur (le volume en jaune, sa répartition en bleu), puis les
// plats en bandes.
// ─────────────────────────────────────────────────────────────────────────────

const PLATS_MAX = 10;

const CARTES_EN_RANGEE = 4;

//   avant : le choix de l'analyse, posé au début de la barre au téléphone
export default function CarteInteractive({ etablissement, avant = null }) {
  const etabId = etablissement?.id || null;
  const [periode, setPeriode] = useState('30');
  const [etat, setEtat] = useState({ statut: 'lecture' });
  const aujourdhui = zurichToday();
  const bornes = useMemo(() => bornesCarte(periode, aujourdhui), [periode, aujourdhui]);

  const lire = useCallback(async () => {
    if (!etabId) return;
    setEtat({ statut: 'lecture' });
    const r = await lireConsultations(etabId, bornes.debut, bornes.fin);
    if (r.erreur) { setEtat({ statut: 'erreur' }); return; }
    const resume = resumeCarte(r.lignes, bornes);
    const noms = await lireNomsCarte(etabId, resume.cartes.map((c) => c.carteGraphiqueId), resume.plats.slice(0, PLATS_MAX).map((p) => p.platId));
    setEtat({ statut: 'pret', resume, noms });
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
      <div data-stat-carte={etat.statut}>
        {barre}
        {etat.statut === 'lecture' ? <p className="phrase">Lecture en cours</p> : (
          <div className="bandeau-alerte" role="alert">
            <span>Nous n’avons pas pu récupérer les consultations. Vérifiez votre connexion et réessayez.</span>
            <Btn onClick={lire}>Réessayer</Btn>
          </div>
        )}
      </div>
    );
  }

  const { resume, noms } = etat;
  if (!resume.ouvertures && !resume.fiches) {
    return (
      <div data-stat-carte="vide">
        {barre}
        <section className="bandeau"><p className="phrase">Personne n’a consulté votre carte en ligne pendant cette période.</p></section>
      </div>
    );
  }

  const valeurs = resume.tranches.map((t) => t.ouvertures);
  const max = Math.max(...valeurs);
  const plats = resume.plats.slice(0, PLATS_MAX);
  const depuisTable = Math.round((resume.partTable || 0) * resume.ouvertures);
  const cartes = resume.cartes.map((c) => {
    const n = noms.cartes.get(c.carteGraphiqueId);
    return { id: c.carteGraphiqueId, nom: n ? n.nom : 'Votre carte a été supprimée.', connue: !!n, langue: n ? NOMS_LANGUES[n.langue || 'fr'] : '', ouvertures: c.ouvertures };
  });
  const enRangee = cartes.length > 1 && cartes.length <= CARTES_EN_RANGEE;
  const nomCarte = (c) => (c.connue ? <span data-no-translate="">{c.nom}</span> : <span>{c.nom}</span>);

  return (
    <div data-stat-carte="pret">
      {barre}
      <BandeCouleurs>
        <CarteCouleur
          ton="soleil" titre="Ouvertures de la carte" valeur={resume.ouvertures} unite={resume.ouvertures > 1 ? 'ouvertures' : 'ouverture'}
          barres={{ valeurs, libelles: resume.tranches.map((t) => t.libelle), fort: max > 0 ? valeurs.indexOf(max) : -1 }}
        />
        {enRangee ? (
          <CarteCouleur
            titre="Par carte"
            lignes={cartes.map((c) => ({ id: c.id, titre: nomCarte(c), detail: c.langue ? <span data-no-translate="">{c.langue}</span> : null, droite: <span data-no-translate="">{c.ouvertures}</span> }))}
          />
        ) : null}
        <CarteCouleur
          ton="ciel" titre="Depuis le QR d'une table" valeur={pourCent(resume.partTable) || '0 %'} unite="des ouvertures"
          arc={{
            total: resume.ouvertures || 1,
            parts: [
              { id: 'table', valeur: depuisTable, mot: 'à table', couleur: 'var(--serie-1)' },
              { id: 'ailleurs', valeur: resume.ouvertures - depuisTable, mot: "d'un autre lien", couleur: 'var(--arc-libre)' },
            ],
          }}
        />
      </BandeCouleurs>

      <GroupeListe
        titre={<Compte titre="Plats les plus regardés" n={plats.length} />}
        outils={<span className="stat-note"><span data-no-translate="">{resume.fiches}</span> <span>{resume.fiches > 1 ? 'fiches ouvertes' : 'fiche ouverte'}</span></span>}
      >
        {plats.length === 0 ? <p>Vous n’avez aucune fiche de plat ouverte sur la période.</p> : plats.map((p) => {
          const nom = noms.plats.get(p.platId);
          return <Rangee key={p.platId} brut={!!nom} titre={nom || 'Plat retiré de la carte'} droite={<span className="stat-valeur" data-no-translate="">{p.compte}</span>} />;
        })}
      </GroupeListe>

      {cartes.length > CARTES_EN_RANGEE && (
        <GroupeListe titre="Par carte">
          {cartes.map((c) => (
            <Rangee key={c.id} titre={nomCarte(c)} detail={c.langue ? <span data-no-translate="">{c.langue}</span> : null} droite={<span className="stat-valeur" data-no-translate="">{c.ouvertures}</span>} />
          ))}
        </GroupeListe>
      )}

      <Precisions><p>{PHRASE_INDICATIVE}</p></Precisions>
    </div>
  );
}
