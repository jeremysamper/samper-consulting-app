import { useEffect, useMemo, useState } from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { supabase } from '../../services/supabase.js';
import { dbService } from '../../services/dbService.js';
import { zurichAjouterJours, zurichToday } from '../../utils/zurichTime.js';
import { formatDateCourte, formatJourSemaine } from '../../utils/dateHelpers.js';
import { SERVICE_META, SERVICES_AFFICHES } from './statutsReservation.js';
import {
  construirePrevision, JOURS_MIN_PAR_CLASSE, JOURS_PREVUS, SEMAINES, SEMAINES_EFFET, SEMAINES_MIN,
} from './previsionCouverts.js';
import { chargerMeteo, npaDepuisAdresse } from './meteo.js';
import { useReglagesMaison } from '../../hooks/useReglagesMaison.js';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import { isPageActiveForEtab } from '../moduleConfig.js';
import { pensionParService, phrasePension } from './previsionCouverts.js';

// ═══════════════════════════════════════════════════════════════════════════
// Prévision des couverts des 7 prochains jours, sous le planning des
// réservations : elle les accompagne, elle ne les remplace pas.
//
// Visible par qui voit Réservations, sans garde de plus : elle ne lit que
// les réservations de l'établissement (déjà ouvertes à ces personnes) et la
// météo publique de MétéoSuisse. Le calcul est dans previsionCouverts.js ;
// chaque nombre se déplie en sa composition (moyenne, semaines comptées,
// effet de la météo, réservations prises).
//
// Traduction du DOM : chaque nombre vit dans son propre nœud
// data-no-translate, chaque libellé est une phrase fixe.
//
// Hôtes en pension (lot 06 du panel) : quand la direction allume la source
// (Réglages, reglages_modules module previsions) et que la maison a
// l'Hébergement, les séjours en demi-pension ou en pension complète comptent
// dans le plancher. Lecture fermée aux dates, à la pension, au statut et aux
// nombres de personnes : jamais un nom, une chambre ni un prix.
// ═══════════════════════════════════════════════════════════════════════════

const JOURS_PLURIEL = ['dimanches', 'lundis', 'mardis', 'mercredis', 'jeudis', 'vendredis', 'samedis'];
const PAGE = 1000;

const nb = (v) => <span data-no-translate="">{v}</span>;
const virgule = (x) => String(x).replace('.', ',');
const pourcent = (taux) => `${taux > 0 ? '+' : '-'}${Math.round(Math.abs(taux) * 100)} %`;
const degres = (t) => `${Math.round(t)} °C`;

// ── Lectures ────────────────────────────────────────────────────────────
// Toutes les pages : un établissement chargé dépasse les 1 000 lignes d'une
// réponse sur 12 semaines.
async function lireReservations(etabId, debut, fin) {
  const toutes = [];
  for (let de = 0; ; de += PAGE) {
    const { data, error } = await supabase
      .from('reservations')
      .select('id, date_service, service, nb_couverts, statut')
      .eq('etablissement_id', etabId)
      .gte('date_service', debut)
      .lte('date_service', fin)
      .neq('statut', 'annule')
      .order('date_service', { ascending: true })
      .order('id', { ascending: true })
      .range(de, de + PAGE - 1);
    if (error) throw error;
    toutes.push(...(data || []));
    if (!data || data.length < PAGE) return toutes;
  }
}

// Séjours qui peuvent prendre un déjeuner ou un dîner sur la fenêtre, puis
// leurs liens vers une réservation. Colonnes fermées (voir l'en-tête).
async function lireSejoursPension(etabId, aujourdhui, fin) {
  const sejours = [];
  for (let de = 0; ; de += PAGE) {
    const { data, error } = await supabase
      .from('sejours')
      .select('id, arrivee, depart, statut, pension, nb_adultes, nb_enfants')
      .eq('etablissement_id', etabId)
      .in('statut', ['prevu', 'en_maison'])
      .in('pension', ['demi', 'complete', 'all_inclusive'])
      .lte('arrivee', fin)
      .gt('depart', aujourdhui)
      .order('arrivee', { ascending: true })
      .order('id', { ascending: true })
      .range(de, de + PAGE - 1);
    if (error) throw error;
    sejours.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  const liens = [];
  for (let i = 0; i < sejours.length; i += 100) {
    const ids = sejours.slice(i, i + 100).map((s) => s.id);
    for (let de = 0; ; de += PAGE) {
      const { data, error } = await supabase
        .from('sejour_liens')
        .select('sejour_id, type, cible_id')
        .eq('etablissement_id', etabId)
        .eq('type', 'reservation')
        .in('sejour_id', ids)
        .order('sejour_id', { ascending: true })
        .order('cible_id', { ascending: true })
        .range(de, de + PAGE - 1);
      if (error) throw error;
      liens.push(...(data || []));
      if (!data || data.length < PAGE) break;
    }
  }
  return { sejours, liens };
}

async function lirePremiereDate(etabId) {
  const { data, error } = await supabase
    .from('reservations')
    .select('date_service')
    .eq('etablissement_id', etabId)
    .order('date_service', { ascending: true })
    .limit(1);
  if (error) throw error;
  return data?.[0]?.date_service || null;
}

function usePrevisionCouverts(etablissement, refreshKey) {
  const etabId = etablissement?.id || null;
  const npa = npaDepuisAdresse(etablissement?.adresse);
  const aujourdhui = zurichToday();
  const [donnees, setDonnees] = useState({ etat: 'chargement' });
  const [meteo, setMeteo] = useState({ etat: 'chargement', valeur: null });
  const [relecture, setRelecture] = useState(0);
  // Fermetures de la maison : un service fermé n'a pas de prévision.
  const maison = useReglagesMaison(etabId);
  // Source « hôtes en pension » : allumée seulement si le réglage est lu et
  // vrai, et si la maison a l'Hébergement. En lecture ou illisible : éteinte.
  const reglagePrevision = useReglagesModule(etabId, 'previsions');
  const pensionAllumee = Boolean(etabId)
    && reglagePrevision.status === 'ready'
    && reglagePrevision.reglages?.sources?.pension === true
    && isPageActiveForEtab(etablissement, 'hebergement');
  const [lecturePension, setLecturePension] = useState({ etat: 'eteinte', donnees: null });
  const [relecturePension, setRelecturePension] = useState(0);

  useEffect(() => {
    if (!etabId) return undefined;
    let annule = false;
    const debut = zurichAjouterJours(aujourdhui, -Math.max(SEMAINES, SEMAINES_EFFET) * 7);
    const fin = zurichAjouterJours(aujourdhui, JOURS_PREVUS - 1);
    Promise.all([lireReservations(etabId, debut, fin), lirePremiereDate(etabId)])
      .then(([resas, premiereDate]) => { if (!annule) setDonnees({ etat: 'pret', resas, premiereDate }); })
      .catch((e) => {
        console.error('[PrevisionCouverts] lecture des réservations', e);
        // Une prévision déjà affichée reste : seule la première lecture
        // montre l'erreur.
        if (!annule) setDonnees((cur) => (cur.etat === 'pret' ? cur : { etat: 'erreur' }));
      });
    return () => { annule = true; };
  }, [etabId, aujourdhui, refreshKey, relecture]);

  useEffect(() => {
    if (!npa) { setMeteo({ etat: 'sans_localisation', valeur: null }); return undefined; }
    let annule = false;
    setMeteo({ etat: 'chargement', valeur: null });
    chargerMeteo(npa, { aujourdhui })
      .then((valeur) => { if (!annule) setMeteo({ etat: 'ok', valeur }); })
      .catch((e) => {
        console.warn('[PrevisionCouverts] météo indisponible', e?.message || e);
        if (!annule) setMeteo({ etat: 'indisponible', valeur: null });
      });
    return () => { annule = true; };
  }, [npa, aujourdhui]);

  useEffect(() => {
    if (!pensionAllumee) { setLecturePension({ etat: 'eteinte', donnees: null }); return undefined; }
    let annule = false;
    const fin = zurichAjouterJours(aujourdhui, JOURS_PREVUS - 1);
    // Des séjours déjà lus restent affichés pendant une relecture et si elle
    // échoue ; seule une première lecture en échec le dit.
    setLecturePension((cur) => (cur.etat === 'pret' ? cur : { etat: 'chargement', donnees: null }));
    lireSejoursPension(etabId, aujourdhui, fin)
      .then((d) => { if (!annule) setLecturePension({ etat: 'pret', donnees: d }); })
      .catch((e) => {
        console.error('[PrevisionCouverts] lecture des séjours', e);
        if (!annule) setLecturePension((cur) => (cur.etat === 'pret' ? cur : { etat: 'erreur', donnees: null }));
      });
    return () => { annule = true; };
  }, [pensionAllumee, etabId, aujourdhui, refreshKey, relecture, relecturePension]);

  // Un séjour saisi ou relié ailleurs relit la pension ; abonnement posé
  // seulement quand la source est allumée.
  useEffect(() => {
    const realtime = dbService.getBridge()?.realtime;
    if (!pensionAllumee || !etabId || !realtime?.subscribeReload) return undefined;
    const unsub = realtime.subscribeReload(['sejours', 'sejour_liens'], () => setRelecturePension((k) => k + 1));
    return () => { unsub && unsub(); };
  }, [pensionAllumee, etabId]);

  // Une réservation saisie sur un autre poste relève le plancher sans
  // recharger ; subscribeReload rejoue aussi la lecture au réveil.
  useEffect(() => {
    const realtime = dbService.getBridge()?.realtime;
    if (!etabId || !realtime?.subscribeReload) return undefined;
    const unsub = realtime.subscribeReload('reservations', () => setRelecture((k) => k + 1));
    return () => { unsub && unsub(); };
  }, [etabId]);

  // Table de pension par service, seulement si les séjours sont lus.
  const pension = useMemo(() => (donnees.etat === 'pret' && lecturePension.etat === 'pret' && lecturePension.donnees
    ? pensionParService({ ...lecturePension.donnees, resas: donnees.resas, aujourdhui })
    : null), [donnees, lecturePension, aujourdhui]);

  const prevision = useMemo(() => (donnees.etat === 'pret'
    ? construirePrevision({
      aujourdhui, premiereDate: donnees.premiereDate, resas: donnees.resas,
      meteo: meteo.valeur, etatMeteo: meteo.etat, fermetures: maison.fermetures, pension,
    })
    : null), [donnees, meteo, aujourdhui, maison.fermetures, pension]);

  return {
    donnees, prevision, etatPension: lecturePension.etat,
    relire: () => setRelecture((k) => k + 1),
  };
}

// ── Pièces d'affichage ──────────────────────────────────────────────────
const texteDoux = { fontSize: 'var(--t1)', color: 'var(--text3)', lineHeight: 1.45 };
const texteCourant = { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5 };

function Ligne({ libelle, valeur, fort = false, valeurTraduite = false }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12,
      fontSize: 'var(--t1)', lineHeight: 1.5,
      color: fort ? 'var(--text)' : 'var(--text2)', fontWeight: fort ? 'var(--g3)' : 'var(--g1)',
    }}>
      <span style={{ minWidth: 0 }}>{libelle}</span>
      {valeurTraduite
        ? <span style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>{valeur}</span>
        : <span data-no-translate="" style={{ fontFamily: 'var(--font-num)', flexShrink: 0, whiteSpace: 'nowrap' }}>{valeur}</span>}
    </div>
  );
}

// Le nombre prévu d'un service, les réservations prises et le temps.
function CelluleService({ cellule, svc }) {
  const meta = SERVICE_META[svc];
  const prevue = cellule.etat === 'prevision';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span data-no-translate="" style={{
          fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)', fontSize: 'var(--t5)',
          color: prevue ? 'var(--text)' : 'var(--text3)', lineHeight: 1.1,
        }}>
          {prevue ? cellule.valeur : '-'}
        </span>
        <span style={texteDoux}>{prevue ? 'prévus' : cellule.etat === 'ferme' ? 'Fermé' : 'pas de prévision'}</span>
      </div>
      <div style={{ ...texteDoux, display: 'flex', gap: 5, flexWrap: 'wrap' }}>
        <span>Réservés</span>
        <span data-no-translate="" style={{ fontFamily: 'var(--font-num)', color: meta.couleur }}>{cellule.reserves}</span>
      </div>
      {cellule.pension > 0 && (
        <div style={{ ...texteDoux, display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          <span>En pension</span>
          <span data-no-translate="" style={{ fontFamily: 'var(--font-num)', color: meta.couleur }}>{cellule.pension}</span>
        </div>
      )}
      {cellule.temps && <div style={{ ...texteDoux, color: 'var(--text2)' }}>{cellule.temps.libelle}</div>}
    </div>
  );
}

function Composition({ jour, cellule, svc, pensionLue }) {
  const meta = SERVICE_META[svc];
  const libelleMoyenne = `Moyenne des ${JOURS_PLURIEL[jour.jourSemaine]} ${svc === 'midi' ? 'midi' : 'soir'}`;
  return (
    <div style={{ minWidth: 0, maxWidth: 360 }}>
      <div style={{ fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: meta.couleur, marginBottom: 4 }}>{meta.label}</div>
      {cellule.etat === 'prevision' ? (
        <>
          <Ligne libelle={libelleMoyenne} valeur={Math.round(cellule.moyenne)} />
          <Ligne libelle="Semaines comptées" valeur={cellule.semaines} />
          {cellule.effet && (
            <Ligne
              libelle={cellule.effet.classe === 'precipitations' ? 'Jour de pluie ou de neige prévu' : 'Jour sec prévu'}
              valeur={pourcent(cellule.effet.taux)}
            />
          )}
          <Ligne libelle="Déjà réservés" valeur={cellule.reserves} />
          {pensionLue && <Ligne libelle="Hôtes en pension, sans table réservée" valeur={cellule.pension} />}
          <Ligne libelle="Prévision" valeur={cellule.valeur} fort />
          {cellule.plancher && (
            <div style={{ ...texteDoux, marginTop: 2 }}>
              {cellule.pension > 0
                ? 'Réservations et hôtes en pension dépassent la moyenne. Leur total sert de prévision.'
                : 'Les réservations dépassent la moyenne. Leur total sert de prévision.'}
            </div>
          )}
        </>
      ) : cellule.etat === 'ferme' ? (
        <div style={{ ...texteDoux, marginBottom: 2 }}>Fermé ce jour-là (Horaires et fermetures).</div>
      ) : (
        <>
          <div style={{ ...texteDoux, marginBottom: 2 }}>{`Pas de prévision : moins de ${SEMAINES_MIN} semaines comparables.`}</div>
          <Ligne libelle="Semaines comptées" valeur={cellule.semaines} />
          <Ligne libelle="Déjà réservés" valeur={cellule.reserves} />
          {pensionLue && <Ligne libelle="Hôtes en pension, sans table réservée" valeur={cellule.pension} />}
        </>
      )}
      {cellule.temps && (
        <>
          <Ligne libelle="Temps prévu" valeur={cellule.temps.libelle} valeurTraduite />
          <Ligne libelle="Pluie ou neige sur le service" valeur={`${virgule(cellule.temps.pluieMm)} mm`} />
        </>
      )}
    </div>
  );
}

function TempsDuJour({ jour }) {
  const m = jour.meteoJour;
  if (!m || m.tmin === null || m.tmax === null) return null;
  // Minimum et maximum dans un seul nœud sans mot : rien à traduire.
  return (
    <div title="Minimum et maximum du jour" data-no-translate="" style={{ ...texteDoux, marginTop: 2 }}>
      {`${degres(m.tmin)} / ${degres(m.tmax)}`}
    </div>
  );
}

// ── Constats du calcul, en tête du panneau ──────────────────────────────
const RAISONS = {
  jours_insuffisants: `effet de la météo non mesurable : il faut au moins ${JOURS_MIN_PAR_CLASSE} jours de pluie ou de neige et ${JOURS_MIN_PAR_CLASSE} jours secs comparables.`,
  ecart_non_significatif: 'effet de la météo non mesurable : trop peu d\'écart entre jours de pluie et jours secs.',
  sans_mesures: 'effet de la météo non mesurable : aucune station MétéoSuisse à moins de 25 km.',
};

function Constats({ prevision, etatPension, relire }) {
  const { statut, semainesMax, etatMeteo, meteo, effets } = prevision;
  const lignes = [];
  if (statut === 'historique_court') {
    lignes.push(<div key="h" style={texteCourant}>{`Pas encore de prévision : il faut au moins ${SEMAINES_MIN} semaines de réservations.`}</div>);
    lignes.push(<div key="hn" style={{ maxWidth: 360 }}><Ligne libelle="Semaines de réservations à ce jour" valeur={semainesMax} /></div>);
  } else if (semainesMax < SEMAINES) {
    lignes.push(
      <div key="h" style={texteCourant}>
        <span>Historique court : la moyenne porte sur</span>{' '}{nb(semainesMax)}{' '}<span>{`semaines au lieu de ${SEMAINES}.`}</span>
      </div>,
    );
  } else {
    lignes.push(<div key="h" style={texteCourant}>{`Moyenne des mêmes services sur les ${SEMAINES} dernières semaines. La prévision ne descend jamais sous les réservations déjà prises.`}</div>);
  }

  if (etatMeteo === 'sans_localisation') {
    lignes.push(<div key="m" style={texteCourant}>Pas de météo : l'adresse de l'établissement ne contient pas de NPA.</div>);
  } else if (etatMeteo === 'indisponible') {
    lignes.push(<div key="m" style={texteCourant}>Météo indisponible. La prévision suit seulement les réservations.</div>);
  } else if (etatMeteo === 'chargement') {
    lignes.push(<div key="m" style={texteDoux}>Chargement de la météo…</div>);
  } else if (meteo && statut === 'prevision') {
    const parRaison = new Map();
    for (const svc of SERVICES_AFFICHES) {
      const e = effets[svc];
      const cle = e.mesurable ? 'mesure' : e.raison;
      if (!parRaison.has(cle)) parRaison.set(cle, []);
      parRaison.get(cle).push(svc);
    }
    for (const [cle, services] of parRaison) {
      const qui = services.length === SERVICES_AFFICHES.length
        ? null
        : services.map((s) => SERVICE_META[s].label).join(', ');
      const phrase = cle === 'mesure'
        ? 'effet de la météo mesuré sur vos réservations passées, appliqué à la prévision.'
        : `${RAISONS[cle] || RAISONS.ecart_non_significatif} La météo s'affiche sans corriger la prévision.`;
      lignes.push(
        <div key={`e-${cle}`} style={texteCourant}>
          <span>{qui ? `${qui} :` : 'Pour les deux services :'}</span>{' '}
          <span>{phrase}</span>
        </div>,
      );
    }
  }
  const pension = phrasePension(etatPension);
  if (pension && !pension.reessayer) {
    lignes.push(<div key="p" style={texteCourant}>{pension.texte}</div>);
  } else if (pension) {
    lignes.push(
      <div key="p" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={texteCourant}>{pension.texte}</span>
        <Btn small onClick={relire}>Réessayer</Btn>
      </div>,
    );
  }
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{lignes}</div>;
}

// ── Composant ───────────────────────────────────────────────────────────
export default function PrevisionCouverts({ etablissement, refreshKey }) {
  const isMobile = useIsMobile();
  const { donnees, prevision, etatPension, relire } = usePrevisionCouverts(etablissement, refreshKey);
  const [ouvert, setOuvert] = useState(() => zurichToday());

  if (!etablissement?.id) return null;

  return (
      <section aria-label="Prévision des couverts" style={{ fontFamily: 'var(--font)', marginTop: 32, minWidth: 0 }}>
        <div style={{ padding: '0 0 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 'var(--t4)', fontWeight: 'var(--g2)', color: 'var(--text)' }}>Prévision des couverts</h2>
            <span style={texteDoux}>Les 7 prochains jours, service par service</span>
          </div>
          {donnees.etat === 'chargement' && <div style={texteDoux}>Calcul de la prévision…</div>}
          {donnees.etat === 'erreur' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ ...texteCourant, color: 'var(--danger-text)' }}>La prévision n'a pas pu être calculée.</span>
              <Btn small onClick={relire}>Réessayer</Btn>
            </div>
          )}
          {prevision && <Constats prevision={prevision} etatPension={etatPension} relire={relire} />}
        </div>

        {/* Sans prévision (historique court), les jours restent : leurs
            réservations et leur météo servent quand même. */}
        {prevision && (
          <div>
            {!isMobile && (
              <div className="q-tete">
                <div>Jour</div>
                {SERVICES_AFFICHES.map((svc) => (
                  <div key={svc}>
                    <span aria-hidden="true" className="q-point" style={{ color: SERVICE_META[svc].couleur }} />
                    {SERVICE_META[svc].label}
                  </div>
                ))}
              </div>
            )}
            <div className={isMobile ? 'bandeaux' : 'quadrille'}>
            {prevision.jours.map((jour, i) => {
              const deplie = ouvert === jour.jour;
              const basculer = () => setOuvert((cur) => (cur === jour.jour ? null : jour.jour));
              // Le nom du jour, puis sa date : à l'ordinateur, l'un sous
              // l'autre (« Aujourd'hui » et la date ne tiennent pas sur une
              // ligne de la colonne du jour).
              const entete = (
                <>
                  <span style={{ display: isMobile ? 'inline' : 'flex', flexDirection: 'column', gap: 3 }}>
                    <span className="q-jour">{i === 0 ? "Aujourd'hui" : formatJourSemaine(jour.jour)}</span>
                    <span data-no-translate="" style={{ fontSize: 'var(--t2)', color: 'var(--text2)', marginLeft: isMobile ? 6 : 0 }}>
                      {formatDateCourte(jour.jour)}
                    </span>
                  </span>
                  <TempsDuJour jour={jour} />
                </>
              );
              return (
                <div key={jour.jour} className={isMobile ? 'bandeau' : undefined} data-aujourdhui={i === 0 ? '' : undefined} style={isMobile ? { '--pan-haut': '12px' } : undefined}>
                  <button
                    type="button"
                    onClick={basculer}
                    aria-expanded={deplie}
                    title={deplie ? 'Masquer le calcul' : 'Voir le calcul'}
                    className={isMobile ? undefined : 'q-rang'}
                    style={{
                      width: '100%', textAlign: 'left', padding: 0, borderRadius: 0,
                      ...(isMobile ? { display: 'grid', alignItems: 'start', gridTemplateColumns: '1fr 1fr', gap: '8px 12px' } : null),
                      borderWidth: 0, borderStyle: 'none', background: 'transparent',
                      cursor: 'pointer', fontFamily: 'var(--font)', color: 'var(--text)',
                    }}
                  >
                    <div className={isMobile ? undefined : 'q-case'} style={isMobile ? { gridColumn: '1 / -1', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 } : undefined}>
                      {entete}
                    </div>
                    {SERVICES_AFFICHES.map((svc) => (
                      <div key={svc} className={isMobile ? undefined : 'q-case'} style={{ minWidth: 0 }}>
                        {isMobile && (
                          <div style={{ fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: SERVICE_META[svc].couleur, marginBottom: 2 }}>
                            {SERVICE_META[svc].label}
                          </div>
                        )}
                        <CelluleService cellule={jour.services[svc]} svc={svc} />
                      </div>
                    ))}
                  </button>
                  {deplie && (
                    <div className={isMobile ? undefined : 'q-rang'} style={isMobile ? { display: 'grid', gap: 14, paddingTop: 12 } : undefined}>
                      {!isMobile && <div className="q-case" style={{ ...texteDoux, paddingTop: 0 }}>Calcul</div>}
                      {SERVICES_AFFICHES.map((svc) => (
                        <div key={svc} className={isMobile ? undefined : 'q-case'} style={isMobile ? undefined : { paddingTop: 0 }}>
                          <Composition jour={jour} cellule={jour.services[svc]} svc={svc} pensionLue={etatPension === 'pret'} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          </div>
        )}

        {prevision?.meteo && (
          <div style={{
            ...texteDoux, display: 'flex', flexWrap: 'wrap', columnGap: 16, rowGap: 2,
            paddingTop: 12,
          }}>
            <span>Source de la météo : MétéoSuisse, données ouvertes</span>
            <span><span>Point de prévision :</span>{' '}<span data-no-translate="">{prevision.meteo.point.nom}</span></span>
            {prevision.meteo.station && (
              <span><span>Station de mesure :</span>{' '}<span data-no-translate="">{prevision.meteo.station.nom}</span></span>
            )}
          </div>
        )}
      </section>
  );
}
