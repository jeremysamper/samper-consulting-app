import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, ChartLine, Download, FileSpreadsheet, SlidersHorizontal } from 'lucide-react';
import './statistiques.css';
import { canManageModule, getPermissionsForRole } from '../../data/demoData.js';
import { getBrowserWindow } from '../../legacy/legacyApi.js';
import { useUserSettings } from '../../hooks/useUserSettings.js';
import { UI_STORAGE_KEYS, readJson, removeStorageKeys } from '../../utils/storage.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { notify } from '../../components/toast/index.js';
import { Btn, ChoixFiltre, Panneau, Precisions } from '../../components/ui/index.jsx';
import { BoutonActions, Fenetre, st as stFenetre } from '../../components/ui/Fenetres.jsx';
import GestesTete from '../../components/ui/GestesTete.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { useCompta } from '../comptabilite/useCompta.js';
import { estDirection } from '../comptabilite/gardesCompta.js';
import { FAMILLES, MESURES, familleDe, mesuresVisibles } from './catalogueMesures.js';
import { LECTURES, famillesVisibles } from './lecturesFamilles.js';
import { useLectureStatistiques } from './useLectureStatistiques.js';
import { PAS, bornesTranche, pasPossibles, trancheEntiere, tranchesDe } from './agregation.js';
import {
  CLE_VUE, CLE_VUES, COMPARAISONS, MAX_GRAPHIQUES, PERIODES, ajouterGraphique, bornesDe, bornesDeComparaison, filtresEffectifs, majGraphique, nettoyerVue, vueAvecBornes,
  retirerGraphique, vueDepuisLien, vuesNommeesLues,
} from './vueStatistiques.js';
import { composer, tableauDe } from './composition.js';
import Graphique, { Dates, Marqueur, NomSerie, Valeur } from './Graphique.jsx';
import TableauValeurs from './TableauValeurs.jsx';
import ValeursEcran, { Classement, Repartition } from './ValeursEcran.jsx';
import PanneauMesures from './PanneauMesures.jsx';
import { telechargerTableaux } from './exportStatistiques.js';
import VuesNommees from './VuesNommees.jsx';
import ChiffresDenses, { Ecart, TableauDense } from './ChiffresDenses.jsx';
import TuilesMesures from './TuilesMesures.jsx';
import { objectifsDe } from './objectifs.js';
import { useReglagesMaison } from '../../hooks/useReglagesMaison.js';
import { perimetreDe } from '../factures-achats/analysesAchats.js';
import { SERVICES_LABELS } from '../previsions/rapport/computeReservationStats.js';
import { dateComparable } from '../previsions/rapport/periodesRapport.js';
import { ORDRE_ANALYSES, RACCOURCIS, demandeRaccourci } from './raccourcisStatistiques.js';
import { QUESTIONS, demandeQuestion } from './questionsStatistiques.js';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import { carteInteractiveActive } from './carteInteractiveLecture.js';
import { maisonALiensQr } from '../../qr/liensQrService.js';

// Les animaux de la carte (menu engineering) : ce que chaque plat vend et ce
// qu'il rapporte, chargés à leur ouverture.
const AnimauxCarte = lazy(() => import('./AnimauxCarte.jsx'));
const ANALYSE_ANIMAUX = 'animaux';
// Le rapport complet de la caisse, chargé à sa première ouverture.
const RapportCaisse = lazy(() => import('./RapportCaisse.jsx'));
// Lot 4 de la carte par QR : la vue « Carte interactive », hors du catalogue
// des mesures (compteurs anonymes de la carte en ligne), chargée à son ouverture.
const CarteInteractive = lazy(() => import('./CarteInteractive.jsx'));
const ANALYSE_CARTE = 'carte_interactive';
// QR permanents (lot 1b) : la vue « QR codes », passages par les QR de la
// maison, chargée à son ouverture.
const VuePassagesQr = lazy(() => import('../../qr/VuePassagesQr.jsx'));
const ANALYSE_QR = 'qr_codes';

// ═════════════════════════════════════════════════════════════════════
// Statistiques : tous les chiffres que la personne voit ailleurs dans l'app,
// sur un graphique qui se recompose selon les cases cochées et les filtres.
//
// Le module ne calcule rien : le catalogue (catalogueMesures.js) lit des
// points rendus par les fonctions des modules d'origine, sur des lectures
// d'origine (lecturesFamilles.js). Les chiffres sont donc ceux des écrans
// d'origine, et une famille n'apparaît que pour qui voit son écran (D11).
//
// Il s'ouvre sur le graphique (D13) : la dernière vue de la personne
// (user_settings, clé statistiques_vue), sinon la première mesure visible sur
// 30 jours. Période, pas et comparaison sont communs aux graphiques ; chacun a
// ses cases (D7).
//
// Composition (23.12.2026) : une rangée de mots, une par analyse, puis des
// bandeaux de toute la largeur. Le graphique d'abord, son titre et sa valeur à
// gauche, la période, la comparaison et les mesures en mots à droite ; dessous,
// les mesures voisines en cases, celle qu'on trace en jaune, puis les valeurs
// exactes. « Ma vue » est la vue libre de la personne : une analyse ouverte ne
// la remplace jamais.
//
// Une lecture en échec s'affiche « non lu » avec « Réessayer », jamais comme
// un zéro (D9). Pas d'IA ici (D19).
// ═════════════════════════════════════════════════════════════════════

const SANS_INVENTAIRES = { data: [], status: 'ready' };
const EVENEMENT_LIEN = 'sc:statistiques-ouvrir';

// La zone du graphique et des valeurs exactes est capturée par l'export PDF :
// ses styles en ligne sont ceux du papier. Ce que l'écran change (bords,
// tailles, bandes) est dans statistiques.css, sous .statistiques.
const st = {
  date: { width: 'auto', minWidth: 0, minHeight: 44, padding: '6px 10px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', background: 'var(--surface)', color: 'var(--text)', fontSize: 'var(--t2)', fontFamily: 'var(--font)' },
  resume: { fontSize: 'var(--t1)', color: 'var(--text2)', fontFamily: 'var(--font-num)', fontVariantNumeric: 'tabular-nums' },
  carte: { padding: '20px 22px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 },
  // En-tête d'une carte : le titre (et la valeur de la période quand une seule
  // série est tracée) à gauche, les réglages à droite ; ils passent dessous
  // quand la place manque.
  tete: { display: 'flex', flexWrap: 'wrap', gap: '12px 20px', alignItems: 'flex-start', minWidth: 0 },
  teteTitre: { flex: '1 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 },
  titre: { fontSize: 'var(--t4)', fontWeight: 'var(--g3)', color: 'var(--text)', minWidth: 0 },
  vedette: { display: 'flex', alignItems: 'baseline', gap: '4px 10px', flexWrap: 'wrap', minWidth: 0 },
  grandChiffre: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)', fontSize: 'var(--t6)', lineHeight: 1.1, color: 'var(--text)' },
  note: { fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.45 },
  etat: { fontSize: 'var(--t2)', color: 'var(--text2)', minHeight: 44, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
};

const estNombre = (v) => typeof v === 'number' && Number.isFinite(v);

// Tuiles sous le graphique principal : quatre au plus.
const MAX_TUILES = 4;
// Une mesure d'aujourd'hui (état) ou à choix (une zone, un produit) n'a pas de
// tuile : sa série n'est pas une valeur par tranche lisible sans son choix.
const aTuile = (m) => m.nature !== 'etat' && !m.choix;

// Hauteur de la fenêtre, pour donner au graphique principal une grande part
// de l'écran ; elle suit un redimensionnement.
function useHauteurFenetre() {
  const [hauteur, setHauteur] = useState(() => getBrowserWindow()?.innerHeight || 800);
  useEffect(() => {
    const w = getBrowserWindow();
    if (!w) return undefined;
    const maj = () => setHauteur(w.innerHeight || 800);
    w.addEventListener('resize', maj);
    return () => w.removeEventListener('resize', maj);
  }, []);
  return hauteur;
}

function useLargeur(ref) {
  const [largeur, setLargeur] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const obs = new ResizeObserver((entrees) => setLargeur(Math.round(entrees[0].contentRect.width)));
    obs.observe(el);
    setLargeur(Math.round(el.getBoundingClientRect().width));
    return () => obs.disconnect();
  }, [ref]);
  return largeur;
}

// La vue sur une autre période ; le pas suit s'il n'est plus possible.
function vueAvecPeriode(vue, id, bornes, aujourdhui) {
  return vueAvecBornes(vue, id === 'libre' ? { id, debut: bornes.debut, fin: bornes.fin } : { id }, aujourdhui);
}

// Raccourci nommé par une demande d'ouverture, ou rien.
const raccourciDe = (demande) => (demande?.raccourci ? { id: demande.raccourci, vue: demande.vue } : null);

// Les filtres de la vue, en mots et chevrons.
//   simple      : la période et la comparaison seules ; le pas, le périmètre
//                 des achats et le service des réservations viennent avec
//                 « Afficher tous les filtres »
//   sansPeriode : des valeurs d'aujourd'hui (marges, coûts), que ni la période
//                 ni la comparaison ne changent
function Filtres({ vue, bornes, aujourdhui, perimetres, services, onVue, simple = false, sansPeriode = false }) {
  const possibles = pasPossibles(bornes.debut, bornes.fin);
  const changerDate = (champ, valeur) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return;
    const b = bornesDe({ id: 'libre', debut: bornes.debut, fin: bornes.fin, [champ]: valeur }, aujourdhui);
    onVue(vueAvecBornes(vue, { id: 'libre', ...b }, aujourdhui));
  };
  const filtrer = (cle) => (valeur) => onVue({ ...vue, filtres: { ...(vue.filtres || {}), [cle]: valeur } });
  const pose = (liste, valeur) => (liste.includes(valeur) ? valeur : '');
  return (
    <>
      {sansPeriode ? null : (
        <>
          <ChoixFiltre libelle="Période" valeur={vue.periode.id} options={PERIODES} onChange={(id) => onVue(vueAvecPeriode(vue, id, bornes, aujourdhui))} />
          {vue.periode.id === 'libre' ? (
            <>
              <input type="date" data-saisie-libre="" aria-label="Début" style={st.date} value={bornes.debut} onChange={(e) => changerDate('debut', e.target.value)} />
              <input type="date" data-saisie-libre="" aria-label="Fin" style={st.date} value={bornes.fin} onChange={(e) => changerDate('fin', e.target.value)} />
            </>
          ) : null}
          <ChoixFiltre libelle="Comparer" court defaut="" valeur={vue.comparaison} options={COMPARAISONS} onChange={(comparaison) => onVue({ ...vue, comparaison })} />
        </>
      )}
      {!simple && perimetres && perimetres.length > 1 ? (
        <ChoixFiltre libelle="Périmètre" court defaut="" valeur={pose(perimetres, vue.filtres?.perimetre)} onChange={filtrer('perimetre')}
          options={[{ id: '', label: 'Tous les périmètres' }, ...perimetres.map((p) => ({ id: p, label: p, brut: true }))]} />
      ) : null}
      {!simple && services && services.length ? (
        <ChoixFiltre libelle="Service" court defaut="" valeur={pose(services, vue.filtres?.service)} onChange={filtrer('service')}
          options={[{ id: '', label: 'Tous les services' }, ...services.map((s) => ({ id: s, label: SERVICES_LABELS[s] }))]} />
      ) : null}
      {!simple && !sansPeriode && possibles.length > 1 ? (
        <SegmentedTabs size="sm" tabs={PAS.filter((p) => possibles.includes(p.id))} active={vue.pas} onChange={(pas) => onVue({ ...vue, pas })} />
      ) : null}
    </>
  );
}

// Une carte de graphique. La première (rang 0) est le graphique principal :
// pleine largeur, plus haute, et son en-tête porte `options`, les filtres
// communs à tous les graphiques, et `fin`, le menu de l'écran.
//   dates : la période en toutes lettres, sous le titre, à l'écran seulement
//   tableauDedans : les valeurs exactes sous le tracé, dans la carte ; sinon
//   l'appelant les pose dans leur propre carte, sous les tuiles.
function CarteGraphique({
  rang, nb, graphique, composition, tableau, tranches, mesures, familles, hauteur, libelleComparaison, options = null, dates = null, resume = null, compact = false, tableauDedans = true,
  objectifs = null, onChange, onRetirer, onReessayer, onAjouterGraphique, peutAjouter, simple = false, retirable = true, fin = null,
}) {
  const [casesOuvertes, setCasesOuvertes] = useState(false);
  const seule = graphique.mesures.length === 1 ? mesures.find((m) => m.id === graphique.mesures[0]) : null;
  const classement = !!composition.etat && composition.series.length === 1;
  const disponibles = composition.ventilationsDisponibles;
  const ventilations = (seule?.ventilations || []).filter((v) => !disponibles || disponibles.includes(v.id) || v.id === graphique.ventilation);
  const panneau = (
    <PanneauMesures
      familles={familles}
      mesures={mesures}
      cochees={graphique.mesures}
      onChange={(ids) => onChange({ mesures: ids, ...(ids.length !== 1 ? { ventilation: '' } : null) })}
      onReessayer={onReessayer}
      onAjouterGraphique={onAjouterGraphique}
      peutAjouter={peutAjouter}
    />
  );
  const LIBELLE_TYPE = { courbe: 'Courbe', barres: 'Barres', empile: 'Barres empilées' };
  // Valeurs d'aujourd'hui : leurs catégories (plats, fiches) tiennent lieu de
  // tranches, la période et le pas ne s'appliquent pas.
  const etat = !!composition.etat;
  const axe = etat ? composition.tranches : tranches;
  const coupees = !etat && tranches.some((t) => !t.complet);
  // Une seule série dans le temps : sa valeur de période en grand, sous le
  // titre (la même que la légende, celle de la fonction d'origine).
  const vedette = rang === 0 && !etat && !composition.ventilation && composition.series.length === 1 ? composition.series[0] : null;
  // À l'écran, chaque série a son nom et sa valeur dans l'en-tête : celle de la
  // période, ou celle du point touché. Une répartition se lit en lignes (nom,
  // barre, chiffre), une valeur d'aujourd'hui en classement ou en tableau.
  const [point, setPoint] = useState(null);
  const repartition = !etat && composition.type === 'barres' && !!composition.ventilation;
  const enCourbe = !etat && !repartition && axe.length > 1;
  const chiffres = etat || repartition ? [] : composition.series;
  const tranche = enCourbe && point != null ? axe[point] || null : null;
  const phrases = composition.series.length ? (
    <>
      {composition.phrases.map((p) => (
        <p key={p.id}><strong style={{ fontWeight: 'var(--g3)' }}>{p.libelle}</strong> : <span>{p.phrase}</span></p>
      ))}
      {composition.journees.length > 1 ? <p><span>Ces mesures ne comptent pas la même journée :</span> {composition.journees.map((j, i) => <span key={j}>{i ? ', ' : ''}<span>{j}</span></span>)}.</p> : null}
      {composition.type === 'empile' ? <p>Barres empilées de bas en haut, dans l’ordre de la légende.</p> : null}
      {composition.nonTracees > 0 ? <p><span>Catégories non tracées :</span> <span data-no-translate>{composition.nonTracees}</span>. <span>Six séries au plus par graphique.</span></p> : null}
      {composition.ventilation && libelleComparaison ? <p>La comparaison est dans le tableau, sur toute la période.</p> : null}
      {coupees ? <p>La première ou la dernière barre peut compter moins de jours.</p> : null}
      {etat ? <p>Valeurs d’aujourd’hui, aux prix et aux coûts actuels.</p> : null}
    </>
  ) : null;
  return (
    <div data-stat-carte={rang} style={{ minWidth: 0, ...(rang === 0 ? { gridColumn: '1 / -1' } : null) }}>
    <Panneau className="stat-carte" style={compact ? { ...st.carte, padding: 16 } : st.carte}>
      <div style={st.tete}>
        <div style={st.teteTitre}>
          <div className={seule ? undefined : 'stat-papier'} style={st.titre} data-stat-titre="">
            {seule ? <span>{seule.libelle}</span> : (nb > 1 ? <><span>Graphique</span> <span data-no-translate>{rang + 1}</span></> : <span>Graphique</span>)}
          </div>
          {vedette && estNombre(vedette.total) ? (
            <div className="stat-papier" style={st.vedette} data-stat-vedette="">
              <span style={st.grandChiffre}><Valeur v={vedette.total} unite={vedette.unite} /></span>
              {libelleComparaison && estNombre(vedette.totalComparaison) ? (
                <span style={st.note}><span>{libelleComparaison}</span> : <span data-no-translate><Ecart e={vedette.ecartTotal} unite={vedette.unite} /></span></span>
              ) : null}
            </div>
          ) : null}
          {chiffres.length ? (
            <div className="no-print stat-mesures" aria-live="polite" data-stat-mesures="">
              {chiffres.map((s) => {
                const avant = tranche ? s.comparaison?.[point] ?? null : s.totalComparaison;
                return (
                  <div key={s.id} className="stat-mesure">
                    {chiffres.length > 1 ? <span className="stat-mesure-nom"><Marqueur rang={s.rang} /><NomSerie s={s} /></span> : null}
                    <span className="stat-mesure-chiffre"><Valeur v={tranche ? s.valeurs[point] ?? null : s.total} unite={s.unite} /></span>
                    {libelleComparaison && estNombre(avant) && (tranche || s.unite === 'pct' || s.ecartTotal?.pct != null) ? (
                      <span className="stat-note">
                        {tranche ? <><span>avant :</span> <Valeur v={avant} unite={s.unite} /></> : <span data-no-translate><Ecart e={s.ecartTotal} unite={s.unite} /></span>}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
          {resume}
          {tranche ? <p className="no-print stat-note"><Dates b={tranche} /></p> : dates}
        </div>
        <div className="no-print stat-options">
          {options}
          {ventilations.length && (!simple || graphique.ventilation) ? (
            <ChoixFiltre libelle="Ventiler" court defaut="" valeur={graphique.ventilation} onChange={(ventilation) => onChange({ ventilation, type: '' })}
              options={[{ id: '', label: 'Sans ventilation' }, ...ventilations.map((v) => ({ id: v.id, label: v.libelle }))]} />
          ) : null}
          {(composition.choix || []).filter((c) => c.options.length).map((c) => (
            <ChoixFiltre key={c.mesure} libelle={c.libelle} valeur={c.valeur || ''} onChange={(valeur) => onChange({ choix: { ...(graphique.choix || {}), [c.cle]: valeur } })}
              options={c.options.map((o) => ({ id: o.cle, label: o.libelle, brut: !o.traduire }))} />
          ))}
          {composition.types.length > 1 && !simple ? (
            <SegmentedTabs size="sm" tabs={composition.types.map((t) => ({ id: t, label: LIBELLE_TYPE[t] }))} active={composition.type} onChange={(type) => onChange({ type })} />
          ) : null}
          <Btn onClick={() => setCasesOuvertes(true)}>
            <span>Mesures</span> <span data-no-translate>({graphique.mesures.length})</span>
          </Btn>
          {nb > 1 && retirable ? <Btn onClick={onRetirer}>Retirer</Btn> : null}
          {fin}
        </div>
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {composition.vide ? <div style={st.etat}>Cochez une mesure pour tracer le graphique.</div> : null}
          {composition.nonLues.map((id) => (
            <div key={id} style={st.etat} data-stat-non-lu={id}>
              <span>{familleDe(id)?.libelle}</span> <span>: non lu.</span>
              <Btn onClick={() => onReessayer(id)}>Réessayer</Btn>
            </div>
          ))}
          {composition.enAttente.length ? <div style={st.etat} data-stat-attente="">Lecture en cours</div> : null}
          {composition.series.length ? (
            <>
              <Graphique composition={composition} tranches={axe} hauteur={hauteur} libelleComparaison={etat ? '' : libelleComparaison} objectifs={objectifs} className={enCourbe ? undefined : 'stat-papier'} onPoint={setPoint} />
              {classement ? <Classement tableau={tableau} /> : null}
              {repartition ? <Repartition series={composition.series} /> : null}
              <Precisions>{phrases}</Precisions>
              <div className="stat-papier" style={st.note} data-stat-phrases="">
                {composition.phrases.map((p) => (
                  <div key={p.id}><strong style={{ fontWeight: 'var(--g3)' }}>{p.libelle}</strong> : <span>{p.phrase}</span></div>
                ))}
                {composition.journees.length > 1 ? <div data-stat-journees=""><span>Ces mesures ne comptent pas la même journée :</span> {composition.journees.map((j, i) => <span key={j}>{i ? ', ' : ''}<span>{j}</span></span>)}.</div> : null}
                {composition.type === 'empile' ? <div>Barres empilées de bas en haut, dans l’ordre de la légende.</div> : null}
                {composition.nonTracees > 0 ? <div data-stat-non-tracees=""><span>Catégories non tracées :</span> <span data-no-translate>{composition.nonTracees}</span>. <span>Six séries au plus par graphique.</span></div> : null}
                {composition.ventilation && libelleComparaison ? <div>La comparaison est dans le tableau, sur toute la période.</div> : null}
                {coupees ? <div>La première ou la dernière barre peut compter moins de jours.</div> : null}
                {etat ? <div data-stat-etat="">Valeurs d’aujourd’hui, aux prix et aux coûts actuels.</div> : null}
                {etat && libelleComparaison ? <div>La comparaison est sans objet pour une valeur d’aujourd’hui.</div> : null}
              </div>
              {tableauDedans ? <TableauValeurs tableau={tableau} libelleComparaison={etat ? '' : libelleComparaison} /> : null}
              {tableauDedans && !classement ? <ValeursEcran tableau={tableau} libelleComparaison={etat ? '' : libelleComparaison} etroit={compact} /> : null}
            </>
          ) : null}
        </div>
      </div>
      {casesOuvertes ? (
        <Fenetre id={`stat-cases-${rang}`} titre="Mesures du graphique" sousTitre="Cochez ce que le graphique trace." onClose={() => setCasesOuvertes(false)} largeur={460}>
          {panneau}
        </Fenetre>
      ) : null}
    </Panneau>
    </div>
  );
}

export default function Statistiques({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  // Objectifs de la maison (Réglages > La maison > Objectifs) ; le hook retient
  // aussi les règles du pointage, que suivent les heures de la famille Planning.
  const maison = useReglagesMaison(etabId);
  const role = user?.role;
  const aujourdhui = zurichToday();
  const direction = estDirection(role);
  // « Régler les factures » : règlements et délai de paiement des achats, comme
  // l'écran des factures de l'Inventaire.
  const regleFactures = canManageModule(role, 'factures_achat');
  const racine = useRef(null);
  const largeur = useLargeur(racine);
  const etroit = largeur > 0 && largeur < 720;
  const telephone = largeur > 0 && largeur < 560;
  const large = largeur >= 1000;
  // Le graphique principal prend une grande part de l'écran ; au téléphone il
  // garde sa hauteur d'avant, pour ne pas repousser ce qui suit.
  const hauteurFenetre = useHauteurFenetre();
  const hauteurPrincipale = etroit ? 200 : Math.min(420, Math.max(large ? 280 : 240, Math.round(hauteurFenetre * (large ? 0.36 : 0.3))));
  const hauteurAutres = large ? 280 : etroit ? 200 : 220;

  // ── Accès (D11) ──
  const idsFamilles = famillesVisibles({ role, permissions: getPermissionsForRole(role), etablissement });
  const signatureFamilles = idsFamilles.join(',');

  const [vue, setVue] = useState(null);
  const [plusDeChoix, setPlusDeChoix] = useState(false);
  // Raccourci d'un écran d'analyse parti (S3) : ses vues dans la deuxième
  // rangée, la vue choisie. Rien d'enregistré : il dure le temps de la visite.
  const [raccourci, setRaccourci] = useState(null);
  const [vuesOuvertes, setVuesOuvertes] = useState(false);
  const [pdfEnCours, setPdfEnCours] = useState(false);
  // Le mot « Carte interactive » : seulement pour une maison qui en a une.
  const [carteActive, setCarteActive] = useState(false);
  useEffect(() => {
    let vivant = true;
    carteInteractiveActive(etabId).then((oui) => { if (vivant) setCarteActive(oui); });
    return () => { vivant = false; };
  }, [etabId]);
  // Le mot « QR codes » : seulement pour une maison qui a un lien permanent.
  const [qrActif, setQrActif] = useState(false);
  useEffect(() => {
    let vivant = true;
    maisonALiensQr(etabId).then((oui) => { if (vivant) setQrActif(oui); });
    return () => { vivant = false; };
  }, [etabId]);
  const reglages = useUserSettings([CLE_VUE, CLE_VUES]);
  // Lot 5 : vue d'office de la maison (Réglages > Statistiques), pour qui n'a
  // pas encore de vue à lui.
  const reglagesStats = useReglagesModule(etabId, 'statistiques');
  const vuesNommees = useMemo(() => vuesNommeesLues(reglages.settings[CLE_VUES]), [reglages.settings]);

  const bornes = useMemo(() => bornesDe(vue?.periode || { id: '30j' }, aujourdhui), [vue?.periode, aujourdhui]);
  const bornesComp = useMemo(() => bornesDeComparaison(bornes, vue?.comparaison || '', aujourdhui), [bornes, vue?.comparaison, aujourdhui]);
  const pas = vue?.pas || 'jour';
  const tranches = useMemo(() => tranchesDe(bornes.debut, bornes.fin, pas), [bornes, pas]);
  const tranchesComp = useMemo(() => (bornesComp ? tranchesDe(bornesComp.debut, bornesComp.fin, pas) : null), [bornesComp, pas]);

  // Familles à lire : celles des mesures cochées, parmi les familles visibles.
  const signatureCochees = vue ? [...vue.graphiques.map((g) => g.mesures.join(',')), (vue.chiffres || []).join(','), ...(vue.tableaux || []).map((t) => t.mesures.join(','))].join(';') : '';
  const famillesDemandees = useMemo(() => {
    const ouvertes = signatureFamilles ? signatureFamilles.split(',') : [];
    const ids = new Set();
    signatureCochees.split(/[;,]/).filter(Boolean).forEach((id) => {
      const m = MESURES.find((x) => x.id === id);
      if (m && ouvertes.includes(m.famille)) ids.add(m.famille);
    });
    return [...ids];
  }, [signatureCochees, signatureFamilles]);
  const demandes = useMemo(() => famillesDemandees.filter((f) => !LECTURES[f].parHook).flatMap((famille) => [
    { famille, debut: bornes.debut, fin: bornes.fin },
    ...(bornesComp ? [{ famille, debut: bornesComp.debut, fin: bornesComp.fin }] : []),
  ]), [famillesDemandees, bornes, bornesComp]);

  const { sondes, lectureDe, reessayer } = useLectureStatistiques({ etabId, aujourdhui, visibles: idsFamilles, demandes });

  // Filtres de famille (S3) : le périmètre des achats, comme les Analyses des
  // dépenses ; proposé dès que les pièces lues en portent plus d'un.
  const filtresCle = JSON.stringify(vue?.filtres || {});
  const vueComparaison = vue?.comparaison || '';
  const luAchats = famillesDemandees.includes('achats') ? lectureDe('achats', bornes.debut, bornes.fin) : null;
  const docsAchats = luAchats?.data?.docs;
  const perimetres = useMemo(() => [...new Set((docsAchats || []).map(perimetreDe))].sort((a, b) => a.localeCompare(b, 'fr')), [docsAchats]);
  const achatsLus = luAchats?.status === 'ready';
  const filtres = useMemo(() => filtresEffectifs(JSON.parse(filtresCle), perimetres, achatsLus), [filtresCle, perimetres, achatsLus]);
  const niveauCaisse = sondes.caisse?.status === 'ready' ? sondes.caisse.niveau : null;
  const mesures = useMemo(
    () => mesuresVisibles({ familles: signatureFamilles ? signatureFamilles.split(',') : [], niveauCaisse, direction, droits: { factures_achat: regleFactures } }),
    [signatureFamilles, niveauCaisse, direction, regleFactures],
  );
  const sondesPretes = idsFamilles.filter((f) => LECTURES[f].sonder).every((f) => ['ready', 'error'].includes(sondes[f]?.status));

  // ── Comptabilité : sa lecture est son hook, lancé seulement si demandé ──
  const comptaDemandee = famillesDemandees.includes('comptabilite');
  const periodeCompta = useMemo(() => ({ type: 'libre', debut: bornes.debut, fin: bornes.fin }), [bornes]);
  const precedenteCompta = useMemo(() => (bornesComp ? { type: 'libre', debut: bornesComp.debut, fin: bornesComp.fin } : null), [bornesComp]);
  const compta = useCompta({
    etablissement, periode: periodeCompta, precedente: precedenteCompta, aujourdhui, inventaires: SANS_INVENTAIRES, direction, banque: false, actif: comptaDemandee,
  });

  // ── Vue : lien d'entrée, sinon dernière vue, sinon vue par défaut (D13) ──
  const prendreLien = useCallback(() => {
    const demande = readJson(UI_STORAGE_KEYS.statistiquesOuvrir, null);
    removeStorageKeys([UI_STORAGE_KEYS.statistiquesOuvrir]);
    return demande;
  }, []);
  useEffect(() => {
    if (vue || !etabId || reglages.loading || !sondesPretes || reglagesStats.status === 'loading') return;
    const demande = prendreLien();
    const depuisLien = vueDepuisLien(demande, mesures, aujourdhui);
    setRaccourci(depuisLien ? raccourciDe(demande) : null);
    const sienne = reglages.settings[CLE_VUE];
    const defautMaison = !depuisLien && !sienne && reglagesStats.reglages.vue_defaut
      ? vueDepuisLien(demandeQuestion(reglagesStats.reglages.vue_defaut), mesures, aujourdhui)
      : null;
    setVue(depuisLien || defautMaison || nettoyerVue(sienne, mesures, aujourdhui));
  }, [vue, etabId, reglages.loading, reglages.settings, sondesPretes, mesures, aujourdhui, prendreLien, reglagesStats.status, reglagesStats.reglages.vue_defaut]);
  // Module déjà monté (gardé en arrière-plan) : le lien prévient par un événement.
  useEffect(() => {
    const w = getBrowserWindow();
    if (!w) return undefined;
    const surLien = () => {
      const demande = prendreLien();
      const v = vueDepuisLien(demande, mesures, aujourdhui);
      if (v) { setVue(v); setRaccourci(raccourciDe(demande)); }
    };
    w.addEventListener(EVENEMENT_LIEN, surLien);
    return () => w.removeEventListener(EVENEMENT_LIEN, surLien);
  }, [mesures, aujourdhui, prendreLien]);

  // Dernière vue retenue par personne, une seconde après le dernier geste.
  const vueJson = vue ? JSON.stringify(vue) : '';
  const derniereEcrite = useRef(null);
  const ecrire = reglages.setSetting;
  // Une sonde en échec retire des mesures de la vue affichée : cette vue
  // réduite ne remplace pas la vue retenue de la personne.
  const sondeEnEchec = idsFamilles.some((f) => sondes[f]?.status === 'error');
  // « Ma vue » : la vue libre de la personne. Une analyse ouverte (raccourci)
  // dure le temps de la visite : elle n'est ni retenue ni mise à sa place.
  const maVue = useRef(null);
  const analyseOuverte = !!raccourci;
  useEffect(() => { if (vue && !analyseOuverte) maVue.current = vue; }, [vue, analyseOuverte]);
  useEffect(() => {
    if (!vueJson || sondeEnEchec || analyseOuverte) return undefined;
    if (derniereEcrite.current === null) { derniereEcrite.current = vueJson; if (JSON.stringify(reglages.settings[CLE_VUE] || null) === vueJson) return undefined; }
    else if (derniereEcrite.current === vueJson) return undefined;
    const minuterie = setTimeout(() => {
      derniereEcrite.current = vueJson;
      Promise.resolve(ecrire(CLE_VUE, JSON.parse(vueJson))).catch((e) => console.warn('[statistiques] vue non enregistrée', e));
    }, 1000);
    return () => clearTimeout(minuterie);
  }, [vueJson, ecrire, sondeEnEchec, analyseOuverte]);

  // ── Points par famille, par les fonctions d'origine ──
  const etatCompta = compta.etats.resultat;
  const syntheseDe = compta.syntheseDe;
  const sources = useMemo(() => {
    const out = { points: {}, totaux: {}, pointsComparaison: {}, totauxComparaison: {}, etats: {} };
    const entiere = [trancheEntiere(bornes.debut, bornes.fin)];
    const entiereAvant = bornesComp ? [trancheEntiere(bornesComp.debut, bornesComp.fin)] : null;
    const calculer = (id, donnees, donneesAvant) => {
      const f = familleDe(id);
      // Date comparable (carnet à venir) : celle de la comparaison de la vue,
      // comme le rapport des réservations.
      const reference = bornesComp && vueComparaison ? dateComparable(aujourdhui, bornes, vueComparaison) : aujourdhui;
      const ctx = { aujourdhui, role, filtres, reference };
      try {
        out.points[id] = f.calculer(donnees, tranches, ctx);
        out.totaux[id] = f.calculer(donnees, entiere, ctx)[0];
        if (tranchesComp && donneesAvant) {
          out.pointsComparaison[id] = f.calculer(donneesAvant, tranchesComp, ctx);
          out.totauxComparaison[id] = f.calculer(donneesAvant, entiereAvant, ctx)[0];
        }
        out.etats[id] = 'ready';
      } catch (e) {
        console.error('[statistiques] calcul', id, e);
        delete out.points[id];
        out.etats[id] = 'error';
      }
    };
    famillesDemandees.forEach((id) => {
      if (LECTURES[id].parHook) {
        out.etats[id] = etatCompta === 'ready' ? 'ready' : (etatCompta === 'error' ? 'error' : 'loading');
        if (out.etats[id] === 'ready') calculer(id, { syntheseDe }, { syntheseDe });
        return;
      }
      const lu = lectureDe(id, bornes.debut, bornes.fin);
      const luAvant = bornesComp ? lectureDe(id, bornesComp.debut, bornesComp.fin) : null;
      const statuts = [lu?.status || 'loading', ...(bornesComp ? [luAvant?.status || 'loading'] : [])];
      out.etats[id] = statuts.includes('error') ? 'error' : (statuts.includes('loading') ? 'loading' : 'ready');
      if (out.etats[id] === 'ready') calculer(id, lu.data, luAvant?.data || null);
    });
    return out;
  }, [famillesDemandees, lectureDe, etatCompta, syntheseDe, bornes, bornesComp, tranches, tranchesComp, aujourdhui, role, filtres, vueComparaison]);

  const compositions = useMemo(() => (vue ? vue.graphiques.map((g) => {
    const cochees = g.mesures.map((id) => mesures.find((m) => m.id === id)).filter(Boolean);
    const c = composer({ graphique: g, mesures: cochees, tranches, tranchesComparaison: tranchesComp, sources, etats: sources.etats, familles: FAMILLES });
    return { composition: c, tableau: tableauDe(c, c.etat ? c.tranches : tranches) };
  }) : []), [vue, mesures, tranches, tranchesComp, sources]);

  // Présentation dense : une composition d'une seule mesure par ligne, le
  // total de la période et son écart (aucun calcul de plus).
  const lignesChiffres = useMemo(() => (vue?.chiffres || []).map((id) => mesures.find((m) => m.id === id)).filter(Boolean).map((m) => {
    const etatFamille = sources.etats[m.famille];
    const etat = etatFamille === 'error' ? 'error' : ((etatFamille === 'loading' || !sources.points[m.famille]) ? 'loading' : null);
    if (etat) return { id: m.id, libelle: m.libelle, phrase: m.phrase, unite: m.unite, etat };
    const detail = m.detail ? m.detail(sources.totaux[m.famille]) : null;
    const aide = m.aide ? m.aide(sources.totaux[m.famille]) : null;
    const c = composer({ graphique: { mesures: [m.id], ventilation: '', type: '', choix: {} }, mesures: [m], tranches, tranchesComparaison: tranchesComp, sources, etats: sources.etats, familles: FAMILLES });
    const s = c.series?.[0];
    return { id: m.id, libelle: m.libelle, phrase: m.phrase, unite: m.unite, detail, aide, total: s?.total ?? null, totalComparaison: s?.totalComparaison ?? null, ecart: s?.ecartTotal ?? null };
  }), [vue, mesures, tranches, tranchesComp, sources]);

  // Tuiles sous le graphique principal : ses mesures tracées, puis leurs
  // voisines de la même famille. Aucune quand la vue porte déjà ses lignes de
  // chiffres (une analyse venue d'un module), ni pour des valeurs d'aujourd'hui.
  const objectifs = useMemo(() => objectifsDe(maison.objectifs, pas), [maison.objectifs, pas]);
  const tuiles = useMemo(() => {
    const g = vue?.graphiques[0];
    if (!g || (vue.chiffres || []).some((id) => !g.mesures.includes(id))) return [];
    const tracees = g.mesures.map((id) => mesures.find((m) => m.id === id)).filter(Boolean);
    if (!tracees.length || !tracees.every(aTuile)) return [];
    const famillesTracees = [...new Set(tracees.map((m) => m.famille))];
    const voisines = famillesTracees.length === 1
      ? mesures.filter((m) => m.famille === famillesTracees[0] && aTuile(m) && m.pas.includes(pas) && !g.mesures.includes(m.id))
      : [];
    return [...tracees, ...voisines].slice(0, MAX_TUILES).map((m) => {
      if (sources.etats[m.famille] !== 'ready' || !sources.points[m.famille]) return null;
      const c = composer({ graphique: { mesures: [m.id], ventilation: '', type: '', choix: {} }, mesures: [m], tranches, tranchesComparaison: tranchesComp, sources, etats: sources.etats, familles: FAMILLES });
      const s = c.series?.[0];
      if (!s) return null;
      const rang = tracees.indexOf(m);
      // Avec une ventilation, les séries tracées sont des catégories : la tuile
      // de la mesure ne porte pas de marqueur de série.
      // couverture : lignes mesurées sur éligibles de la période (mesures de
      // durée de Préparation et service), lue sur le total de la famille.
      const couverture = m.couverture ? m.couverture(sources.totaux[m.famille]) : null;
      return { id: m.id, libelle: m.libelle, unite: m.unite, total: s.total, totalComparaison: s.totalComparaison, ecart: s.ecartTotal, valeurs: s.valeurs, tracee: rang >= 0, rang: rang >= 0 && !g.ventilation ? rang : null, objectif: objectifs[m.id] || null, couverture };
    }).filter(Boolean);
  }, [vue, mesures, pas, tranches, tranchesComp, sources, objectifs]);

  // Tableau dense : les catégories et valeurs telles que les rend la fonction
  // d'origine (ventilation sur la période, ou valeurs d'aujourd'hui).
  const tableauxDenses = useMemo(() => (vue?.tableaux || []).map((t) => {
    const ms = (t?.mesures || []).map((id) => mesures.find((m) => m.id === id)).filter(Boolean);
    if (!ms.length) return null;
    const premiere = ms[0];
    const titre = t.titre || '';
    const etatF = sources.etats[premiere.famille];
    if (etatF === 'error') return { etat: 'error', titre };
    const point = sources.totaux[premiere.famille];
    if (etatF === 'loading' || !point) return { etat: 'loading', titre };
    const cleChoix = premiere.choix ? (premiere.choix.cle || premiere.id) : null;
    const options = cleChoix ? (premiere.choix.options(point) || []) : [];
    // Le graphique a déjà ce choix (la carte des Marges) : le tableau le suit et
    // ne le repose pas.
    const partage = cleChoix ? vue.graphiques.find((g) => g.mesures.some((id) => { const m = mesures.find((x) => x.id === id); return m?.choix && (m.choix.cle || m.id) === cleChoix; })) : null;
    const voulu = partage ? partage.choix?.[cleChoix] : t.choix?.[cleChoix];
    const choixValeur = cleChoix ? ((options.find((o) => o.cle === voulu) || options[0])?.cle ?? null) : null;
    const ventilationDe = (m) => (m.ventilations || []).find((v) => v.id === t.ventilation);
    const lignesDe = (m) => (t.ventilation ? (ventilationDe(m)?.parts(sources.totaux[m.famille]) || []) : (m.lignes(sources.totaux[m.famille], choixValeur) || []));
    const colonnes = ms.map((m) => ({
      id: m.id, libelle: m.libelle, unite: m.unite,
      // Food cost : le mot du niveau et la base du calcul (familles/etats.js).
      mot: m.mot, note: m.note,
      parCle: new Map(lignesDe(m).map((l) => [l.cle, l.valeur])),
      total: t.ventilation ? m.valeur(sources.totaux[m.famille]) : (m.total ? m.total(sources.totaux[m.famille], choixValeur) : null),
    }));
    let rangs = lignesDe(premiere).map((l) => ({ cle: l.cle, libelle: l.libelle, brut: !!(l.donnee || l.brut), ...(l.parties ? { parties: l.parties } : {}) }));
    // Période comparée (classement des ventes) : la valeur d'avant et l'écart
    // de la première mesure, en colonnes ; une catégorie vendue seulement
    // avant compte zéro sur la période.
    const avant = sources.totauxComparaison?.[premiere.famille];
    if (t.comparaison && t.ventilation && avant && colonnes.length) {
      const c0 = colonnes[0];
      const partsAvant = ventilationDe(premiere)?.parts(avant) || [];
      const parAvant = new Map(partsAvant.map((l) => [l.cle, l.valeur]));
      partsAvant.forEach((l) => {
        if (!c0.parCle.has(l.cle)) { c0.parCle.set(l.cle, 0); rangs.push({ cle: l.cle, libelle: l.libelle, brut: !!(l.donnee || l.brut) }); }
      });
      const ecart = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 ? (a - b) / b : null);
      const totalAvant = premiere.valeur(avant);
      const nouveaux = new Set(rangs.filter((r) => (c0.parCle.get(r.cle) || 0) > 0 && !(parAvant.get(r.cle) > 0)).map((r) => r.cle));
      colonnes.splice(1, 0,
        { id: 'avant', libelle: 'Préc.', unite: c0.unite, parCle: new Map(rangs.map((r) => [r.cle, parAvant.get(r.cle) ?? 0])), total: totalAvant },
        { id: 'variation', libelle: 'Variation', unite: 'pct', signe: true, nouveaux, parCle: new Map(rangs.map((r) => [r.cle, ecart(c0.parCle.get(r.cle), parAvant.get(r.cle))])), total: ecart(c0.total, totalAvant) });
    }
    // Classement : la première mesure décroissante, puis le nom, comme l'ancien classement de Ventes POS, parti en S3.
    if (t.tri === 'decroissant') {
      const v = (r) => (Number.isFinite(colonnes[0].parCle.get(r.cle)) ? colonnes[0].parCle.get(r.cle) : -Infinity);
      rangs = [...rangs].sort((a, b) => v(b) - v(a) || String(a.libelle).localeCompare(String(b.libelle), 'fr'));
    }
    if (t.part && colonnes.length) {
      const c0 = colonnes[0];
      const somme = [...c0.parCle.values()].reduce((n, v) => n + (Number.isFinite(v) ? v : 0), 0);
      colonnes.splice(1, 0, { id: 'part', libelle: 'Part', unite: 'pct', parCle: new Map([...c0.parCle.entries()].map(([k, v]) => [k, somme > 0 && Number.isFinite(v) ? v / somme : null])), total: somme > 0 ? 1 : null });
    }
    return {
      titre,
      rangs,
      colonnes,
      libelleCategories: t.ventilation ? (ventilationDe(premiere)?.libelle || '') : (premiere.libelleCategories || ''),
      libelleTotal: t.ventilation ? 'Total' : (premiere.libelleTotal || 'Total'),
      choix: cleChoix && !partage ? { cle: cleChoix, libelle: premiere.choix.libelle, options, valeur: choixValeur } : null,
    };
  }), [vue, mesures, sources]);

  // Services proposés : midi et soir, le brunch quand la maison en fait (vu
  // dans les points lus) ou qu'il est choisi.
  const avecBrunch = (sources.points?.reservations || []).some((p) => (p.services || []).some((x) => x.service === 'brunch')) || vue?.filtres?.service === 'brunch';
  const servicesResa = famillesDemandees.includes('reservations') ? (avecBrunch ? ['midi', 'soir', 'brunch'] : ['midi', 'soir']) : null;

  const comparaisonChoisie = COMPARAISONS.find((c) => c.id === (vue?.comparaison || ''));
  const libelleComparaison = bornesComp ? comparaisonChoisie?.label || '' : '';

  // Familles visibles et leur état, pour les cases.
  const famillesPanneau = FAMILLES.filter((f) => idsFamilles.includes(f.id)).map((f) => ({
    id: f.id,
    libelle: f.libelle,
    etat: sondes[f.id]?.status === 'error' ? 'error' : (sondes[f.id]?.status === 'loading' ? 'loading' : (sources.etats[f.id] || 'ready')),
  }));
  const relancer = useCallback((id) => {
    if (LECTURES[id]?.parHook) { compta.reloadTout(); return; }
    reessayer(id);
  }, [compta, reessayer]);

  const exporter = () => {
    // Les graphiques, puis les tableaux denses lus (le détail par jour du
    // rapport partait en CSV) : une feuille chacun.
    const denses = tableauxDenses.filter((t) => t && !t.etat && t.colonnes.length).map((t, i) => ({
      categories: true,
      nomFeuille: `Tableau ${i + 1}`,
      libelleCategories: t.titre || t.libelleCategories,
      libelleTotal: t.libelleTotal,
      colonnes: t.colonnes.map((c) => ({ id: c.id, libelle: c.libelle, unite: c.unite })),
      lignes: t.rangs.map((r) => ({ tranche: { pas: 'categorie', cle: r.cle, libelle: String(r.libelle) }, valeurs: t.colonnes.map((c) => c.parCle.get(r.cle) ?? null), avant: t.colonnes.map(() => null) })),
      periode: { valeurs: t.colonnes.map((c) => c.total ?? null), avant: t.colonnes.map(() => null) },
      arrondis: [],
      sansTotal: !t.colonnes.some((c) => typeof c.total === 'number' && Number.isFinite(c.total)),
    }));
    const tableaux = [...compositions.map((c) => c.tableau).filter((t) => t.colonnes.length), ...denses];
    if (!tableaux.length) { notify('Cochez au moins une mesure pour l’exporter.', 'info'); return; }
    try {
      telechargerTableaux(tableaux, {
        titre: `Statistiques, ${etablissement?.nom || ''}, ${bornesTranche(bornes)}`,
        nomFichier: `statistiques_${bornes.debut}_${bornes.fin}.xlsx`,
        libelleComparaison,
      });
    } catch (e) {
      console.error('[statistiques] export', e);
      notify('Nous n’avons pas pu créer le fichier. Réessayez dans un instant.', 'error');
    }
  };

  // Export PDF du graphique et de son tableau, par le service partagé
  // (pdfUtils.exportElementToPdf) : il clone la zone, retire boutons et
  // .no-print, remplace les listes par leur valeur et redéfinit les jetons en
  // hexadécimal (html2canvas ne lit pas oklch). Chargé au premier export.
  const exporterPdf = async () => {
    if (!compositions.some((c) => c.tableau.colonnes.length)) { notify('Cochez au moins une mesure pour l’exporter.', 'info'); return; }
    setPdfEnCours(true);
    try {
      const { pdfUtils } = await import('../../services/pdf.js');
      await pdfUtils.exportElementToPdf('stat-export', `statistiques_${bornes.debut}_${bornes.fin}.pdf`, {
        title: `Statistiques, ${bornesTranche(bornes)}`,
        etablissement,
        orientation: 'landscape',
      });
    } catch (e) {
      console.error('[statistiques] export PDF', e);
    } finally {
      setPdfEnCours(false);
    }
  };

  const colonnes = vue && vue.graphiques.length > 1 && largeur >= 900 ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)';
  const peutAjouter = !!vue && vue.graphiques.length < MAX_GRAPHIQUES;
  // Puces du raccourci : chaque vue reprend un bloc de l'écran d'origine ; le
  // filtre de périmètre choisi reste.
  // Une vue dont aucune mesure n'est visible pour la personne n'est pas
  // proposée (les paiements de la caisse pour le niveau cuisine).
  const vueVisible = useCallback((id, v) => !!vueDepuisLien(demandeRaccourci(id, v.id), mesures, aujourdhui), [mesures, aujourdhui]);
  const vuesRaccourci = raccourci && RACCOURCIS[raccourci.id] ? RACCOURCIS[raccourci.id].vues.filter((v) => vueVisible(raccourci.id, v)) : null;
  // Écran d'origine monté tel quel à la place du graphique (le rapport complet
  // de la caisse).
  const ecranMonte = (vuesRaccourci || []).find((v) => v.id === raccourci?.vue)?.ecran || null;
  const choisirVueRaccourci = (id) => {
    const v = vueDepuisLien(demandeRaccourci(raccourci.id, id), mesures, aujourdhui);
    if (!v) return;
    setVue({ ...v, filtres: vue?.filtres || {} });
    setRaccourci({ id: raccourci.id, vue: id });
  };
  const tableauDense = (t, i) => (
    <TableauDense key={`t${i}`} tableau={t} onReessayer={relancer} onChoix={(cle, valeur) => setVue({ ...vue, tableaux: vue.tableaux.map((x, k) => (k === i ? { ...x, choix: { ...(x.choix || {}), [cle]: valeur } } : x)) })} />
  );
  // Première rangée : « Ma vue », puis un mot par analyse venue d'un module,
  // pour qui voit sa famille et au moins une de ses mesures (D11). « Animaux »
  // demande les ventes de la caisse et les coûts des fiches.
  const analyses = useMemo(() => {
    const ouvertes = signatureFamilles ? signatureFamilles.split(',') : [];
    const liste = ORDRE_ANALYSES
      .filter((id) => RACCOURCIS[id] && ouvertes.includes(RACCOURCIS[id].famille) && RACCOURCIS[id].vues.some((v) => vueVisible(id, v)))
      .map((id) => ({ id, label: RACCOURCIS[id].libelle }));
    if (ouvertes.includes('caisse') && (ouvertes.includes('marges') || ouvertes.includes('chiffrage'))) {
      liste.splice(liste.findIndex((x) => x.id === 'caisse') + 1, 0, { id: ANALYSE_ANIMAUX, label: 'Animaux' });
    }
    if (carteActive) liste.push({ id: ANALYSE_CARTE, label: 'Carte interactive' });
    if (qrActif) liste.push({ id: ANALYSE_QR, label: 'QR codes' });
    return liste;
  }, [signatureFamilles, vueVisible, carteActive, qrActif]);
  const choisirAnalyse = (id) => {
    if ([ANALYSE_ANIMAUX, ANALYSE_CARTE, ANALYSE_QR].includes(id)) {
      setRaccourci({ id, vue: id });
      return;
    }
    if (id === 'libre') {
      setRaccourci(null);
      setVue(maVue.current || nettoyerVue(reglages.settings[CLE_VUE], mesures, aujourdhui));
      return;
    }
    // La première vue de l'analyse que la personne voit.
    const premiere = RACCOURCIS[id]?.vues.find((x) => vueVisible(id, x));
    const v = premiere ? vueDepuisLien(demandeRaccourci(id, premiere.id), mesures, aujourdhui) : null;
    if (!v) return;
    setVue(v);
    setRaccourci({ id, vue: premiere.id });
  };
  // Lot 5 : réponses toutes faites, une touche chacune, dans la deuxième
  // rangée de « Ma vue ». La vue ouverte dure le temps de la visite, comme une
  // analyse : les mesures choisies par la personne restent les siennes.
  const questions = useMemo(() => QUESTIONS.filter((q) => vueDepuisLien(q.demande, mesures, aujourdhui)), [mesures, aujourdhui]);
  const poserQuestion = (q) => {
    const v = vueDepuisLien(q.demande, mesures, aujourdhui);
    if (!v) return;
    setVue(v);
    setRaccourci({ id: `question:${q.id}`, vue: q.id });
  };
  const choisirTuile = (id) => setVue(majGraphique(vue, 0, { mesures: [id], ventilation: '', type: '', choix: {} }));
  const seul = !!vue && vue.graphiques.length === 1;
  const rangeeTuiles = <TuilesMesures tuiles={tuiles} colonnes={largeur >= 760 ? 4 : 2} libelleComparaison={libelleComparaison} onChoisir={choisirTuile} />;

  // Les filtres communs à tous les graphiques, puis un seul menu pour les
  // gestes rares (tous les filtres, un graphique de plus, vues, exports).
  const etatPrincipal = seul && !!compositions[0]?.composition.etat;
  const optionsPrincipales = vue ? (
    <Filtres vue={vue} bornes={bornes} aujourdhui={aujourdhui} perimetres={perimetres} services={servicesResa} onVue={setVue} simple={!plusDeChoix} sansPeriode={etatPrincipal} />
  ) : null;
  const gestesEcran = vue ? [
    { titre: plusDeChoix ? 'Masquer les autres filtres' : 'Afficher tous les filtres', detail: 'Choisissez l’intervalle, le service, la répartition des données et le type de graphique.', Icone: SlidersHorizontal, onClick: () => setPlusDeChoix((v) => !v) },
    peutAjouter ? { titre: 'Ajouter un graphique', Icone: ChartLine, onClick: () => setVue(ajouterGraphique(vue)) } : null,
    { titre: 'Vues enregistrées', Icone: Bookmark, onClick: () => setVuesOuvertes(true) },
  ] : [];
  const gestesExport = [
    { titre: 'Exporter en Excel', Icone: FileSpreadsheet, disabled: pdfEnCours, onClick: exporter },
    { titre: 'Exporter en PDF', Icone: Download, disabled: pdfEnCours, onClick: exporterPdf },
  ];
  const menuPrincipal = vue ? (
    <GestesTete id="stat-gestes" titre="Statistiques" gestes={[...gestesEcran, ...gestesExport]}>
      <BoutonActions
        id="stat-actions"
        label={pdfEnCours ? 'Export en cours' : 'Plus'}
        disabled={pdfEnCours}
        style={stFenetre.secondaire}
        titre="Statistiques"
        sections={[{ titre: 'À l\'écran', items: gestesEcran }, { titre: 'Exporter', items: gestesExport }]}
      />
    </GestesTete>
  ) : null;
  const periodeChoisie = PERIODES.find((p) => p.id === vue?.periode.id);
  const datesPrincipales = (
    <p className="no-print stat-note">
      {etatPrincipal ? <span>Aux prix et aux coûts d’aujourd’hui</span> : <Dates b={bornes} />}
      {bornesComp && !etatPrincipal ? <span style={{ display: 'block' }}><span>Comparaison :</span> <Dates b={bornesComp} /></span> : null}
    </p>
  );
  // Une mesure seule sous le graphique qui la trace ne se redit pas.
  const chiffresUtiles = lignesChiffres.filter((l) => !(seul && vue.graphiques[0].mesures.length === 1 && vue.graphiques[0].mesures[0] === l.id));

  // Deux rangées de mots : les analyses, puis les vues de l'analyse ouverte. Au
  // téléphone, deux mots à dérouler sur la même ligne.
  const question = String(raccourci?.id || '').startsWith('question:') ? raccourci.vue : null;
  const analyseOuverteId = !raccourci || question ? 'libre' : raccourci.id;
  const avecBarre = [ANALYSE_ANIMAUX, ANALYSE_CARTE, ANALYSE_QR].includes(analyseOuverteId);
  const deroulant = telephone ? true : 'auto';
  const rangeeAnalyses = analyses.length ? (
    <SegmentedTabs titre="Analyses" tabs={[{ id: 'libre', label: 'Ma vue' }, ...analyses]} active={analyseOuverteId} onChange={choisirAnalyse} deroulant={deroulant} />
  ) : null;
  let rangeeVues = null;
  if (vuesRaccourci && vuesRaccourci.length > 1) {
    rangeeVues = <SegmentedTabs titre="Vues" tabs={vuesRaccourci.map((v) => ({ id: v.id, label: !large && !telephone && v.court ? v.court : v.libelle }))} active={raccourci.vue} onChange={choisirVueRaccourci} deroulant={deroulant} />;
  } else if (analyseOuverteId === 'libre' && questions.length) {
    rangeeVues = (
      <SegmentedTabs
        titre="Vues" tabs={[{ id: 'libre', label: 'Mes mesures' }, ...questions.map((q) => ({ id: q.id, label: q.libelle }))]} active={question || 'libre'} deroulant={deroulant}
        onChange={(id) => { if (id === 'libre') choisirAnalyse('libre'); else poserQuestion(questions.find((q) => q.id === id)); }}
      />
    );
  }
  const attente = <p className="phrase">Lecture en cours</p>;
  const avant = telephone ? rangeeAnalyses : null;

  return (
    <section ref={racine} className="statistiques" data-statistiques={vue ? 'pret' : 'attente'} data-stat-familles={signatureFamilles}>
      {!vue ? <p className="phrase" data-stat-attente="">Lecture en cours</p> : (
        <div className="pile">
          {!(avecBarre && telephone) && (rangeeAnalyses || rangeeVues) ? (
            <div className="pile-tete stat-tete" data-stat-analyses="" data-suite={avecBarre ? '' : undefined}>
              {rangeeAnalyses}
              {rangeeVues}
            </div>
          ) : null}
          {ecranMonte === 'rapport_caisse' ? (
            <Suspense fallback={attente}>
              <RapportCaisse etablissement={etablissement} />
            </Suspense>
          ) : analyseOuverteId === ANALYSE_ANIMAUX ? (
            <Suspense fallback={attente}>
              <AnimauxCarte etablissement={etablissement} role={role} avant={avant} />
            </Suspense>
          ) : analyseOuverteId === ANALYSE_CARTE ? (
            <Suspense fallback={attente}>
              <CarteInteractive etablissement={etablissement} avant={avant} />
            </Suspense>
          ) : analyseOuverteId === ANALYSE_QR ? (
            <Suspense fallback={attente}>
              <VuePassagesQr etablissement={etablissement} avant={avant} />
            </Suspense>
          ) : (
          <>
          {/* Zone de l'export PDF : les cartes des graphiques et les valeurs
              exactes, dans leur forme de papier. Les tuiles et les calendriers
              (no-print) n'y entrent pas. */}
          <div id="stat-export" style={{ display: 'grid', gridTemplateColumns: colonnes, gap: 20, minWidth: 0 }}>
            {vue.graphiques.map((g, i) => (
              <Fragment key={i}>
                <CarteGraphique
                  rang={i}
                  nb={vue.graphiques.length}
                  graphique={g}
                  composition={compositions[i].composition}
                  tableau={compositions[i].tableau}
                  tranches={tranches}
                  mesures={mesures}
                  familles={famillesPanneau}
                  hauteur={i === 0 ? hauteurPrincipale : hauteurAutres}
                  options={i === 0 ? optionsPrincipales : null}
                  dates={i === 0 ? datesPrincipales : null}
                  simple={!plusDeChoix}
                  retirable={!raccourci || plusDeChoix}
                  fin={i === 0 ? menuPrincipal : null}
                  resume={i === 0 && etroit ? <span className="stat-papier" style={st.resume}><span>{periodeChoisie?.label}</span>, <span data-no-translate>{bornesTranche(bornes)}</span></span> : null}
                  compact={etroit}
                  tableauDedans={!(i === 0 && seul)}
                  libelleComparaison={libelleComparaison}
                  objectifs={objectifs}
                  onChange={(maj) => setVue(majGraphique(vue, i, maj))}
                  onRetirer={() => setVue(retirerGraphique(vue, i))}
                  onReessayer={relancer}
                  onAjouterGraphique={() => setVue(ajouterGraphique(vue))}
                  peutAjouter={peutAjouter}
                />
                {i === 0 && seul ? rangeeTuiles : null}
                {i === 0 && seul && compositions[0].tableau.colonnes.length ? (
                  <div data-stat-carte-valeurs="" style={{ minWidth: 0 }}>
                    <Panneau className="stat-papier" style={st.carte}>
                      <div style={st.titre}>Valeurs exactes</div>
                      <TableauValeurs tableau={compositions[0].tableau} libelleComparaison={compositions[0].composition.etat ? '' : libelleComparaison} />
                    </Panneau>
                    {etatPrincipal && compositions[0].composition.series.length === 1 ? null : <ValeursEcran tableau={compositions[0].tableau} libelleComparaison={etatPrincipal ? '' : libelleComparaison} etroit={telephone} />}
                  </div>
                ) : null}
              </Fragment>
            ))}
          </div>
          {seul ? null : rangeeTuiles}
          {/* Les lignes de chiffres et les tableaux d'une analyse, sous le
              graphique qu'ils détaillent. */}
          <ChiffresDenses lignes={chiffresUtiles} libelleComparaison={libelleComparaison} explications={!!vue.explications} onReessayer={relancer} />
          {tableauxDenses.map((t, i) => (t && !vue.tableaux[i]?.apres ? tableauDense(t, i) : null))}
          {tableauxDenses.map((t, i) => (t && vue.tableaux[i]?.apres ? tableauDense(t, i) : null))}
          </>
          )}
          {vuesOuvertes ? (
            <VuesNommees
              vues={vuesNommees}
              vue={vue}
              ecrire={(liste) => reglages.setSetting(CLE_VUES, liste)}
              ouvrir={(v) => { setRaccourci(null); setVue(nettoyerVue(v, mesures, aujourdhui)); }}
              onClose={() => setVuesOuvertes(false)}
            />
          ) : null}
        </div>
      )}
    </section>
  );
}
