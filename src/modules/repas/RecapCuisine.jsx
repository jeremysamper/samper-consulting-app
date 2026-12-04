import React from 'react';
import { BedDouble, CircleHelp, Star, TriangleAlert, Users } from 'lucide-react';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { Btn, CarteRepere } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { PictoVigilance, VigilancesCourtes } from '../../components/vigilance/Vigilance.jsx';
import { estAlimentaire, lecturePar } from '../../components/vigilance/vigilances.js';
import { pdfUtils } from '../../services/pdf.js';
import { dbService } from '../../services/dbService.js';
import { listAllergenesFiches } from '../../services/caisseService.js';
import { labelAllergene as libelleAllergene } from '../../utils/allergenes.js';
import { readText, writeText } from '../../utils/storage.js';
import { zurichAjouterJours } from '../../utils/zurichTime.js';
import { Puce } from '../dashboard/tableauUi.jsx';
import { CarteHotel, Liste, Vide, h } from '../hebergement/hotelUi.jsx';
import { PENSIONS, REPAS, confirmerLectures, libelleDe, poleVigilance, useCuisineRecap, useVigilanceLectures } from '../hebergement/hotelData.js';
import { REGIMES, croiserAvecLaCarte, entreesDepuisRpc, libellePersonnes, recapCuisine } from './recapCuisine.js';

// ─────────────────────────────────────────────────────────────────────────────
// Récapitulatif cuisine (lot 2a de la refonte Hôtel, section 27 du dossier) :
// pour aujourd'hui ou demain et pour un repas, les couverts, les chambres, les
// allergènes avec leurs chambres, les régimes, les préférences et les
// occasions, puis une ligne par chambre dans l'ordre des tables. Lecture seule.
//
// Données : celles que Repas lit déjà (séjours, chambres, fiches hôtes), plus
// les tables reliées (sejour_liens, reservations) et, pour qui gère
// l'hébergement, les occupants (âges, fiches propres). Aucune écriture.
// La feuille A4 est construite depuis les données (pdf.js), jamais capturée.
//
// Lot 4 (v2) : lecture par la fonction cuisine_recap (donnée minimale, âges
// et fiches des personnes sans ouvrir les occupants), repli sur les tables
// quand elle n'est pas en base. Les points de vigilance de la cuisine et de la
// salle, la réponse du check-in, la lecture confirmée par le service (seule
// écriture, vigilance_lectures) et le croisement avec une carte de la maison.
// ─────────────────────────────────────────────────────────────────────────────

const SERVICE_PAR_HEURE = (minutes) => (minutes < 10 * 60 ? 'petit_dejeuner' : minutes < 15 * 60 ? 'dejeuner' : 'diner');
const minutesZurich = () => {
  const [hh, mm] = new Date().toLocaleTimeString('fr-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
  return hh * 60 + mm;
};
const heureCourante = () => new Date().toLocaleTimeString('fr-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' }).replace(':', ' h ');
const dateLongue = (jour) => new Date(`${jour}T12:00:00`).toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const chambreDe = (x) => x.numero || x.nom;
const listeChambres = (lignes) => lignes.map((l) => `${chambreDe(l)}${l.n > 1 ? ` (${l.n})` : ''}`).join(', ');
const REGIMES_LABELS = Object.fromEntries(REGIMES.map((r) => [r.id, r.label]));
const pluriel = (n, un, plusieurs) => `${n} ${n === 1 ? un : plusieurs}`;
const heureDe = (iso) => new Date(iso).toLocaleTimeString('fr-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' }).replace(':', ' h ');
// « Anna Keller : Arachides, Gluten. Aucune trace »
const texteAllergies = (p) => `${p.nom} : ${[...p.ids.map((id) => libelleAllergene(id)), ...p.autres].join(', ')}${p.consignes?.length ? `. ${p.consignes.join('. ')}` : ''}`;
const MANQUES = {
  non_renseigne: 'Allergies non renseignées. Demandez à la réception.',
  a_preciser: 'Allergies déclarées, pas encore écrites. Demandez à la réception.',
  refus: 'Le client n\'a pas souhaité répondre sur ses allergies.',
};
const cleCarte = (etabId) => `sc_recap_carte_${etabId || ''}`;
// « 5 adultes et 2 enfants », « 5 adultes » quand il n'y a pas d'enfant.
const adultesEnfants = (r) => (r.enfants ? `${pluriel(r.adultes, 'adulte', 'adultes')} et ${pluriel(r.enfants, 'enfant', 'enfants')}` : pluriel(r.adultes, 'adulte', 'adultes'));

const st = {
  barre: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', minWidth: 0 },
  // Les compteurs restent au téléphone : sur cet écran, aucune tuile ne les redit.
  reperes: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 104px), 1fr))', gap: 12, minWidth: 0 },
  grille: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 16, minWidth: 0 },
  ligneCle: { display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', padding: '6px 0', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)' },
  cle: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)' },
  critique: { display: 'inline-flex', gap: 6, alignItems: 'center', color: 'var(--danger-text)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)' },
  info: { display: 'inline-flex', gap: 6, alignItems: 'center', color: 'var(--info-text)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)' },
  masque: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', borderWidth: 0 },
  plats: { fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.45, flex: '1 1 100%' },
  lecture: { display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', minWidth: 0 },
  manque: { display: 'inline-flex', gap: 6, alignItems: 'center', color: 'var(--warning-text)', fontSize: 'var(--t1)' },
  picto: { flex: '0 0 auto' },
  mention: { fontSize: 'var(--t1)', color: 'var(--text3)', lineHeight: 1.5 },
};

// Une allergie : triangle et texte, jamais la couleur seule.
const Critique = ({ children }) => (
  <span style={st.critique}><TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" style={st.picto} />{children}</span>
);

function LigneChambre({ l }) {
  const lecture = l.lecture.attendues.length
    ? (l.lecture.lues.length === l.lecture.attendues.length ? 'lu' : 'non_lu')
    : null;
  return (
    <div style={{ ...h.ligne, cursor: 'default', alignItems: 'flex-start' }} data-recap-sejour={l.sejourId}>
      <div style={{ ...h.ligneGauche, flex: '1 1 220px' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', minWidth: 0 }}>
          {l.numero && <span style={h.chambre} data-no-translate>{l.numero}</span>}
          <span style={{ ...h.nomHote, whiteSpace: 'normal' }} data-no-translate>{l.nom}</span>
          {l.vip && <Puce ton="info">VIP</Puce>}
          {l.arrivee && <Puce ton="neutre">Arrive aujourd'hui</Puce>}
        </div>
        <div style={h.detail}>
          <span>{libellePersonnes(l)}</span>, <span>{libelleDe(PENSIONS, l.pension)}</span>
          {l.tables.map((t) => <React.Fragment key={t.id}>, <span>table à</span> <span data-no-translate>{t.heure || '?'}</span></React.Fragment>)}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: '2 1 280px' }}>
        {l.personnes.map((p) => (
          <span key={p.nom} style={p.critique ? st.critique : st.info} data-recap-personne="" data-niveau={p.critique ? 'critique' : 'information'}>
            <PictoVigilance niveau={p.critique ? 'critique' : 'information'} taille={16} />
            <span style={st.masque}>{p.critique ? 'Allergie critique :' : 'Intolérance :'}</span>
            <span>
              <span data-no-translate>{p.nom}</span> : <span>{[...p.ids.map((id) => libelleAllergene(id)), ...p.autres].join(', ')}</span>
              {p.consignes.length > 0 && <>. <span data-no-translate>{p.consignes.join('. ')}</span></>}
            </span>
          </span>
        ))}
        {MANQUES[l.etatAllergies] && (
          <span style={st.manque}><CircleHelp size={16} strokeWidth={1.75} aria-hidden="true" style={st.picto} /><span>{MANQUES[l.etatAllergies]}</span></span>
        )}
        {l.etatAllergies === 'aucune' && <span style={h.detail}>Aucune allergie déclarée</span>}
        {lecture === 'lu' && <span style={{ ...h.detail, color: 'var(--success-text)' }} data-recap-lecture="lu">Lu par la cuisine</span>}
        {lecture === 'non_lu' && <span style={{ ...h.detail, color: 'var(--warning-text)', fontWeight: 'var(--g2)' }} data-recap-lecture="non_lu">Pas encore lu par la cuisine</span>}
        <VigilancesCourtes vigilances={l.vigilances} max={4} />
        {l.regimes.length > 0 && <span style={{ ...h.detail, color: 'var(--text)' }}>{l.regimes.map((id) => REGIMES_LABELS[id]).join(', ')}</span>}
        {l.preferences && <span style={h.detail} data-no-translate>{l.preferences}</span>}
        {l.demandes && <span style={h.detail} data-no-translate>{l.demandes}</span>}
        {l.occasions && <span style={{ ...h.detail, display: 'inline-flex', gap: 6, alignItems: 'center' }}><Star size={14} strokeWidth={1.75} aria-hidden="true" /><span data-no-translate>{l.occasions}</span></span>}
      </div>
    </div>
  );
}


// « 2 plats de la carte le contiennent : Satay, Pad thaï ».
const platsDe = (croisement, id) => {
  const noms = croisement.parAllergene.get(id) || [];
  if (!noms.length) return 'Aucun plat de la carte ne le contient';
  return `${pluriel(noms.length, 'plat de la carte le contient', 'plats de la carte le contiennent')} : ${noms.join(', ')}`;
};
function PlatsDeLaCarte({ noms }) {
  if (!noms.length) return <span style={st.plats}>Aucun plat de la carte ne le contient.</span>;
  const vus = noms.slice(0, 5);
  return (
    <span style={st.plats} data-recap-plats="">
      <span data-no-translate>{noms.length}</span> <span>{noms.length > 1 ? 'plats de la carte le contiennent :' : 'plat de la carte le contient :'}</span>{' '}
      <span data-no-translate>{vus.join(', ')}{noms.length > vus.length ? `, +${noms.length - vus.length}` : ''}</span>
    </span>
  );
}

// `actionImprimer` : l'écran pose sa fonction d'impression dans cette référence,
// l'en-tête de l'écran (Repas.jsx) en fait son action principale.
//   vigilances : useVigilances() de Repas, pour le repli sans cuisine_recap
export default function RecapCuisine({ sejours, chambres, hotes, occupants, liens, reservations, vigilances = null, user = null, aujourdhui, etablissement, actionImprimer }) {
  const etabId = etablissement?.id || null;
  const [jour, setJour] = React.useState('aujourdhui');
  const [repas, setRepas] = React.useState(() => SERVICE_PAR_HEURE(minutesZurich()));
  const [impression, setImpression] = React.useState(false);
  const jourChoisi = jour === 'demain' ? zurichAjouterJours(aujourdhui, 1) : aujourdhui;

  // cuisine_recap d'abord ; sans elle (pas en base, rôle refusé, lecture en
  // échec), les tables que Repas lit déjà.
  const rpc = useCuisineRecap(etabId, jourChoisi);
  const viaRpc = rpc.status === 'ready' && !!rpc.donnees;
  const repli = rpc.status === 'absent' || rpc.status === 'refus' || rpc.status === 'error';
  const lecturesRepli = useVigilanceLectures(etabId, { actif: repli });
  const entrees = React.useMemo(() => (viaRpc ? entreesDepuisRpc(rpc.donnees) : {
    sejours: sejours.rows, chambres: chambres.rows, hotes: hotes.rows, occupants: occupants.rows,
    liens: liens.rows, reservations: reservations.rows, vigilances: vigilances?.rows || [], lectures: lecturesRepli.rows,
  }), [viaRpc, rpc.donnees, sejours.rows, chambres.rows, hotes.rows, occupants.rows, liens.rows, reservations.rows, vigilances?.rows, lecturesRepli.rows]);
  const recap = React.useMemo(() => recapCuisine({ ...entrees, jour: jourChoisi, repas }), [entrees, jourChoisi, repas]);

  // Heure de la dernière lecture : celle de la base, sinon celle des données.
  const [majA, setMajA] = React.useState(heureCourante);
  React.useEffect(() => { setMajA(entrees.luAt ? heureDe(entrees.luAt) : heureCourante()); }, [entrees]);

  // Lecture confirmée (27.4) : la cuisine et la salle confirment, pour leur
  // service, les allergies critiques de ce récapitulatif qu'il n'a pas lues.
  const pole = poleVigilance(user?.role);
  const peutConfirmer = (pole === 'cuisine' || pole === 'restaurant') && !!user?.id && !!etabId;
  const aConfirmer = React.useMemo(() => {
    if (!peutConfirmer) return [];
    const dansLeRecap = new Set(recap.lignes.flatMap((l) => l.personnes.flatMap((p) => p.vigilanceIds)));
    return entrees.vigilances.filter((v) => dansLeRecap.has(v.id) && v.niveau === 'critique' && estAlimentaire(v)
      && (v.services || []).includes(pole) && !lecturePar(v, entrees.lectures, pole)).map((v) => v.id);
  }, [peutConfirmer, recap, entrees, pole]);
  const [confirmation, setConfirmation] = React.useState(false);
  const confirmer = async () => {
    if (confirmation || !aConfirmer.length) return;
    setConfirmation(true);
    const res = await confirmerLectures(etabId, aConfirmer, pole, user.id);
    setConfirmation(false);
    if (res.error) { notify(res.error, 'error'); return; }
    notify(res.n > 1 ? 'Lecture des allergies confirmée.' : 'Lecture de l\'allergie confirmée.', 'success');
    if (viaRpc) rpc.reload(); else lecturesRepli.reload();
  };

  // Croisement avec une carte de la maison (choix gardé sur le poste) : lu
  // seulement quand le récapitulatif a des allergènes.
  const [carteId, setCarteIdBrut] = React.useState(() => readText(cleCarte(etabId), ''));
  const setCarteId = (id) => { setCarteIdBrut(id); writeText(cleCarte(etabId), id); };
  const [carteData, setCarteData] = React.useState(null);
  const avecAllergenes = recap.allergenes.length > 0;
  React.useEffect(() => {
    if (!etabId || !avecAllergenes || carteData) return undefined;
    let vivant = true;
    (async () => {
      const db = dbService.getDb();
      if (!db?.listCartes || !db?.listPlats) return;
      const [cartes, plats, fiches] = await Promise.all([db.listCartes(etabId), db.listPlats(etabId), listAllergenesFiches(etabId)]);
      if (!vivant) return;
      setCarteData({
        // Cartes cachées écartées (fail-closed), comme dans Cartes & Recettes.
        cartes: (cartes || []).filter((c) => !c.archive && !c.masquee && c.genre !== 'boissons'),
        plats: plats || [],
        fiches: fiches?.data || null,
      });
    })();
    return () => { vivant = false; };
  }, [etabId, avecAllergenes, carteData]);
  const carteChoisie = carteData?.cartes.find((c) => c.id === carteId) || null;
  const croisement = React.useMemo(() => (carteChoisie && carteData?.fiches
    ? croiserAvecLaCarte({ plats: carteData.plats, allergenesFiches: carteData.fiches, carteId: carteChoisie.id, ids: recap.allergenes.map((a) => a.id) })
    : null), [carteChoisie, carteData, recap.allergenes]);

  const libelleRepas = libelleDe(REPAS, repas);
  const personnesAllergiques = recap.lignes.reduce((n, l) => n + l.personnes.length, 0);

  const imprimer = async () => {
    if (impression || chargement) return;
    setImpression(true);
    try {
      await pdfUtils.exportRecapCuisinePdf({
        titre: 'Récapitulatif cuisine',
        sousTitre: `${libelleRepas}, ${dateLongue(jourChoisi)}`,
        meta: `${pluriel(recap.couverts, 'couvert', 'couverts')}, ${pluriel(recap.chambres, 'chambre', 'chambres')}, ${adultesEnfants(recap)}, imprimé à ${heureCourante()}`,
        allergenes: recap.allergenes.map((a) => ({
          label: a.critique ? a.label : `${a.label} (intolérance)`,
          detail: `${pluriel(a.personnes, 'personne', 'personnes')} : ${listeChambres(a.lignes)}${croisement ? `. ${platsDe(croisement, a.id)}` : ''}`,
        })),
        autres: recap.autres.map((a) => ({ chambre: chambreDe(a), texte: a.texte })),
        regimes: [
          ...recap.regimes.map((r) => ({ label: r.label, detail: r.lignes.map(chambreDe).join(', ') })),
          ...recap.occasions.map((o) => ({ label: `Occasion, ${chambreDe(o)}`, detail: o.texte })),
          ...(recap.vip.length ? [{ label: 'VIP', detail: recap.vip.map(chambreDe).join(', ') }] : []),
        ],
        nonRenseignes: recap.nonRenseignes.map(chambreDe).join(', '),
        refus: recap.refus.map(chambreDe).join(', '),
        aPreciser: recap.aPreciser.map(chambreDe).join(', '),
        mention: 'Cette feuille reprend les fiches des hôtes et les points de vigilance. Elle ne remplace pas le contrôle des allergènes au passe.',
        lignes: recap.lignes.map((l) => ({
          chambre: l.numero || '',
          nom: l.nom,
          personnes: [libellePersonnes(l), ...l.tables.map((t) => `table à ${t.heure || '?'}`)].join(', '),
          allergies: l.personnes.map(texteAllergies).join(' ; '),
          manque: l.etatAllergies === 'non_renseigne' ? 'Allergies non renseignées' : l.etatAllergies === 'a_preciser' ? 'Allergies déclarées, à préciser' : l.etatAllergies === 'refus' ? 'Refus de répondre sur les allergies' : '',
          consignes: [l.regimes.map((id) => REGIMES_LABELS[id]).join(', '), ...l.vigilances.map((v) => [v.libelle, v.consignes].filter(Boolean).join('. ')), l.preferences, l.demandes, l.occasions, l.vip ? 'VIP' : ''].filter(Boolean).join(' ; '),
          pension: libelleDe(PENSIONS, l.pension),
        })),
      }, { etablissement, filename: `recapitulatif-cuisine-${jourChoisi}-${repas}.pdf` });
    } catch {
      // pdf.js a déjà prévenu par un message.
    } finally {
      setImpression(false);
    }
  };

  const chargement = !viaRpc && (rpc.status === 'loading' || (repli && (sejours.status === 'loading' || hotes.status === 'loading')));
  if (actionImprimer) actionImprimer.current = { imprimer, impression, pret: !chargement };
  const erreur = !viaRpc && repli && (sejours.status === 'error' || hotes.status === 'error');
  const manquants = recap.nonRenseignes.length + recap.refus.length + recap.aPreciser.length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }} data-recap-cuisine="">
      <div style={st.barre}>
        <SegmentedTabs tabs={[{ id: 'aujourdhui', label: 'Aujourd\'hui' }, { id: 'demain', label: 'Demain' }]} active={jour} onChange={setJour} />
        <SegmentedTabs tabs={REPAS.map((r) => ({ id: r.id, label: r.label }))} active={repas} onChange={setRepas} />
      </div>

      {chargement && <Vide>Chargement…</Vide>}
      {erreur && <Vide>Les séjours n'ont pas pu être lus. Nouvel essai en cours…</Vide>}

      {!chargement && !erreur && (
        <>
          <div style={st.reperes} data-recap-reperes="">{[
            { id: 'couverts', Icone: Users, valeur: recap.couverts, libelle: recap.couverts === 1 ? 'couvert' : 'couverts', detail: `${libelleRepas}, ${adultesEnfants(recap)}` },
            { id: 'chambres', Icone: BedDouble, valeur: recap.chambres, libelle: recap.chambres === 1 ? 'chambre concernée' : 'chambres concernées', detail: recap.tablesLiees ? pluriel(recap.tablesLiees, 'réservation de table liée', 'réservations de table liées') : `${pluriel(recap.arrivees, 'arrivée', 'arrivées')} du jour à table` },
            { id: 'allergies', Icone: TriangleAlert, valeur: personnesAllergiques, libelle: personnesAllergiques === 1 ? 'personne allergique' : 'personnes allergiques', detail: recap.lecture.attendues ? `${recap.lecture.lues} sur ${recap.lecture.attendues} ${recap.lecture.attendues > 1 ? 'lues' : 'lue'} par la cuisine` : manquants ? pluriel(manquants, 'chambre à préciser', 'chambres à préciser') : 'Toutes les chambres renseignées' },
          ].map((r) => <CarteRepere key={r.id} data-repere={r.id} Icone={r.Icone} valeur={r.valeur} libelle={r.libelle} detail={r.detail} />)}</div>

          {peutConfirmer && aConfirmer.length > 0 && (
            <div style={st.lecture} data-recap-confirmer="">
              <span style={{ ...st.manque, fontSize: 'var(--t2)' }}>
                <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" style={st.picto} />
                <span><span data-no-translate>{aConfirmer.length}</span> <span>{aConfirmer.length > 1 ? 'allergies critiques à lire et confirmer.' : 'allergie critique à lire et confirmer.'}</span></span>
              </span>
              <Btn onClick={confirmer} disabled={confirmation}>{confirmation ? 'Enregistrement…' : 'Confirmer la lecture'}</Btn>
            </div>
          )}
          {!recap.lignes.length && <Vide>Personne pour ce repas.</Vide>}

          {recap.lignes.length > 0 && (
            <div style={st.grille}>
              <CarteHotel titre={`Allergènes, ${libelleRepas.toLowerCase()}`} sousTitre={<><span>Lu à</span> <span data-no-translate>{majA}</span></>}>
                {!recap.allergenes.length && !recap.autres.length && <div style={h.detail}>Aucune allergie déclarée pour ce repas.</div>}
                {recap.allergenes.map((a) => (
                  <div key={a.id} style={st.ligneCle} data-recap-allergene={a.id} data-niveau={a.critique ? 'critique' : 'information'}>
                    <span style={a.critique ? st.critique : st.info}>
                      <PictoVigilance niveau={a.critique ? 'critique' : 'information'} taille={16} />
                      <span>{a.label}</span>{!a.critique && <span style={{ fontWeight: 'var(--g1)' }}>(intolérance)</span>}
                    </span>
                    <span style={h.detail}><span data-no-translate>{a.personnes}</span> <span>{a.personnes === 1 ? 'personne' : 'personnes'}</span> : <span data-no-translate>{listeChambres(a.lignes)}</span></span>
                    {croisement && <PlatsDeLaCarte noms={croisement.parAllergene.get(a.id) || []} />}
                  </div>
                ))}
                {recap.autres.map((a, i) => (
                  <div key={`autre-${i}`} style={st.ligneCle}>
                    <Critique><span>Autre, à lire</span></Critique>
                    <span style={h.detail}><span data-no-translate>{chambreDe(a)}</span> : <span data-no-translate>{a.texte}</span></span>
                  </div>
                ))}
                {[
                  ['non_renseigne', recap.nonRenseignes, 'Non renseignées, à demander à la réception :'],
                  ['a_preciser', recap.aPreciser, 'Déclarées, pas encore écrites, à préciser avec la réception :'],
                  ['refus', recap.refus, 'Refus de répondre sur les allergies :'],
                ].filter(([, liste]) => liste.length).map(([id, liste, texte]) => (
                  <div key={id} style={st.ligneCle} data-recap-manque={id}>
                    <span style={st.manque}><CircleHelp size={16} strokeWidth={1.75} aria-hidden="true" style={st.picto} /><span>{texte}</span></span>
                    <span style={h.detail} data-no-translate>{liste.map(chambreDe).join(', ')}</span>
                  </div>
                ))}
                {avecAllergenes && carteData?.cartes.length > 0 && carteData.fiches && (
                  <label style={{ ...st.ligneCle, borderBottomWidth: 0, alignItems: 'center' }}>
                    <span style={h.detail}>Croiser avec la carte</span>
                    <select style={{ ...h.saisie, width: 'auto', minHeight: 40, padding: '6px 10px' }} value={carteChoisie ? carteId : ''} onChange={(ev) => setCarteId(ev.target.value)} data-no-translate>
                      <option value="">{'Aucune'}</option>
                      {carteData.cartes.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
                    </select>
                    {croisement?.sansFiche > 0 && <span style={st.plats}><span data-no-translate>{croisement.sansFiche}</span> <span>{croisement.sansFiche > 1 ? 'plats de la carte sans fiche technique : allergènes inconnus.' : 'plat de la carte sans fiche technique : allergènes inconnus.'}</span></span>}
                  </label>
                )}
              </CarteHotel>

              <CarteHotel titre="Régimes et préférences">
                {!recap.regimes.length && !recap.occasions.length && !recap.vip.length && <div style={h.detail}>Aucun régime ni occasion noté pour ce repas.</div>}
                {recap.regimes.map((r) => (
                  <div key={r.id} style={st.ligneCle}>
                    <span style={st.cle}>{r.label}</span>
                    <span style={h.detail}><span data-no-translate>{r.lignes.length}</span> : <span data-no-translate>{r.lignes.map(chambreDe).join(', ')}</span></span>
                  </div>
                ))}
                {recap.occasions.map((o) => (
                  <div key={o.sejourId} style={st.ligneCle}>
                    <span style={{ ...st.cle, display: 'inline-flex', gap: 6, alignItems: 'center' }}><Star size={14} strokeWidth={1.75} aria-hidden="true" /><span data-no-translate>{chambreDe(o)}</span></span>
                    <span style={h.detail} data-no-translate>{o.texte}</span>
                  </div>
                ))}
                {recap.vip.length > 0 && (
                  <div style={{ ...st.ligneCle, borderBottomWidth: 0 }}>
                    <span style={st.cle}>VIP</span>
                    <span style={h.detail} data-no-translate>{recap.vip.map(chambreDe).join(', ')}</span>
                  </div>
                )}
              </CarteHotel>
            </div>
          )}

          {recap.lignes.length > 0 && (
            <>
              <div style={h.sousTitre}>Par chambre</div>
              <Liste>
                {recap.lignes.map((l) => <LigneChambre key={l.sejourId} l={l} />)}
              </Liste>
            </>
          )}

          <p style={st.mention}>Ce récapitulatif reprend les fiches des hôtes et les points de vigilance. Il ne remplace pas le contrôle des allergènes au passe. « Lu par la cuisine » confirme une lecture, pas un contrôle. Une erreur se signale à la réception.</p>
        </>
      )}
    </div>
  );
}
