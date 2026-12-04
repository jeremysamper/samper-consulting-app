import React from 'react';
import { BedDouble, CircleHelp, Star, TriangleAlert, Users } from 'lucide-react';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { CarteRepere } from '../../components/ui/index.jsx';
import { pdfUtils } from '../../services/pdf.js';
import { labelAllergene as libelleAllergene } from '../../utils/allergenes.js';
import { zurichAjouterJours } from '../../utils/zurichTime.js';
import { Puce } from '../dashboard/tableauUi.jsx';
import { CarteHotel, Liste, Vide, h } from '../hebergement/hotelUi.jsx';
import { PENSIONS, REPAS, libelleDe } from '../hebergement/hotelData.js';
import { REGIMES, libellePersonnes, recapCuisine } from './recapCuisine.js';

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
  manque: { display: 'inline-flex', gap: 6, alignItems: 'center', color: 'var(--warning-text)', fontSize: 'var(--t1)' },
  picto: { flex: '0 0 auto' },
  mention: { fontSize: 'var(--t1)', color: 'var(--text3)', lineHeight: 1.5 },
};

// Une allergie : triangle et texte, jamais la couleur seule.
const Critique = ({ children }) => (
  <span style={st.critique}><TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" style={st.picto} />{children}</span>
);

function LigneChambre({ l }) {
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
          <Critique key={p.nom}>
            <span><span data-no-translate>{p.nom}</span> : <span>{[...p.ids.map((id) => libelleAllergene(id)), ...p.autres].join(', ')}</span></span>
          </Critique>
        ))}
        {l.etatAllergies === 'non_renseigne' && (
          <span style={st.manque}><CircleHelp size={16} strokeWidth={1.75} aria-hidden="true" style={st.picto} /><span>Allergies non renseignées. Demandez à la réception.</span></span>
        )}
        {l.etatAllergies === 'aucune' && <span style={h.detail}>Aucune allergie déclarée</span>}
        {l.regimes.length > 0 && <span style={{ ...h.detail, color: 'var(--text)' }}>{l.regimes.map((id) => REGIMES_LABELS[id]).join(', ')}</span>}
        {l.preferences && <span style={h.detail} data-no-translate>{l.preferences}</span>}
        {l.demandes && <span style={h.detail} data-no-translate>{l.demandes}</span>}
        {l.occasions && <span style={{ ...h.detail, display: 'inline-flex', gap: 6, alignItems: 'center' }}><Star size={14} strokeWidth={1.75} aria-hidden="true" /><span data-no-translate>{l.occasions}</span></span>}
      </div>
    </div>
  );
}


// `actionImprimer` : l'écran pose sa fonction d'impression dans cette référence,
// l'en-tête de l'écran (Repas.jsx) en fait son action principale.
export default function RecapCuisine({ sejours, chambres, hotes, occupants, liens, reservations, aujourdhui, etablissement, actionImprimer }) {
  const [jour, setJour] = React.useState('aujourdhui');
  const [repas, setRepas] = React.useState(() => SERVICE_PAR_HEURE(minutesZurich()));
  const [impression, setImpression] = React.useState(false);
  const jourChoisi = jour === 'demain' ? zurichAjouterJours(aujourdhui, 1) : aujourdhui;

  const recap = React.useMemo(() => recapCuisine({
    sejours: sejours.rows, chambres: chambres.rows, hotes: hotes.rows, occupants: occupants.rows,
    liens: liens.rows, reservations: reservations.rows, jour: jourChoisi, repas,
  }), [sejours.rows, chambres.rows, hotes.rows, occupants.rows, liens.rows, reservations.rows, jourChoisi, repas]);

  // Heure de la dernière lecture : elle change avec les données, pas avec l'horloge.
  const [majA, setMajA] = React.useState(heureCourante);
  React.useEffect(() => { setMajA(heureCourante()); }, [sejours.rows, hotes.rows, liens.rows, reservations.rows]);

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
        allergenes: recap.allergenes.map((a) => ({ label: a.label, detail: `${pluriel(a.personnes, 'personne', 'personnes')} : ${listeChambres(a.lignes)}` })),
        autres: recap.autres.map((a) => ({ chambre: chambreDe(a), texte: a.texte })),
        regimes: [
          ...recap.regimes.map((r) => ({ label: r.label, detail: r.lignes.map(chambreDe).join(', ') })),
          ...recap.occasions.map((o) => ({ label: `Occasion, ${chambreDe(o)}`, detail: o.texte })),
          ...(recap.vip.length ? [{ label: 'VIP', detail: recap.vip.map(chambreDe).join(', ') }] : []),
        ],
        nonRenseignes: recap.nonRenseignes.map(chambreDe).join(', '),
        mention: 'Cette feuille reprend les fiches des hôtes. Elle ne remplace pas le contrôle des allergènes au passe.',
        lignes: recap.lignes.map((l) => ({
          chambre: l.numero || '',
          nom: l.nom,
          personnes: [libellePersonnes(l), ...l.tables.map((t) => `table à ${t.heure || '?'}`)].join(', '),
          allergies: l.personnes.map((p) => `${p.nom} : ${[...p.ids.map((id) => libelleAllergene(id)), ...p.autres].join(', ')}`).join(' ; '),
          manque: l.etatAllergies === 'non_renseigne' ? 'Allergies non renseignées' : '',
          consignes: [l.regimes.map((id) => REGIMES_LABELS[id]).join(', '), l.preferences, l.demandes, l.occasions, l.vip ? 'VIP' : ''].filter(Boolean).join(' ; '),
          pension: libelleDe(PENSIONS, l.pension),
        })),
      }, { etablissement, filename: `recapitulatif-cuisine-${jourChoisi}-${repas}.pdf` });
    } catch {
      // pdf.js a déjà prévenu par un message.
    } finally {
      setImpression(false);
    }
  };

  const chargement = sejours.status === 'loading' || hotes.status === 'loading';
  if (actionImprimer) actionImprimer.current = { imprimer, impression, pret: !chargement };
  const erreur = sejours.status === 'error' || hotes.status === 'error';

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
            { id: 'allergies', Icone: TriangleAlert, valeur: personnesAllergiques, libelle: personnesAllergiques === 1 ? 'personne allergique' : 'personnes allergiques', detail: recap.nonRenseignes.length ? pluriel(recap.nonRenseignes.length, 'chambre non renseignée', 'chambres non renseignées') : 'Toutes les chambres renseignées' },
          ].map((r) => <CarteRepere key={r.id} data-repere={r.id} Icone={r.Icone} valeur={r.valeur} libelle={r.libelle} detail={r.detail} />)}</div>

          {!recap.lignes.length && <Vide>Personne pour ce repas.</Vide>}

          {recap.lignes.length > 0 && (
            <div style={st.grille}>
              <CarteHotel titre={`Allergènes, ${libelleRepas.toLowerCase()}`} sousTitre={<><span>Lu à</span> <span data-no-translate>{majA}</span></>}>
                {!recap.allergenes.length && !recap.autres.length && <div style={h.detail}>Aucune allergie déclarée pour ce repas.</div>}
                {recap.allergenes.map((a) => (
                  <div key={a.id} style={st.ligneCle} data-recap-allergene={a.id}>
                    <Critique><span>{a.label}</span></Critique>
                    <span style={h.detail}><span data-no-translate>{a.personnes}</span> <span>{a.personnes === 1 ? 'personne' : 'personnes'}</span> : <span data-no-translate>{listeChambres(a.lignes)}</span></span>
                  </div>
                ))}
                {recap.autres.map((a, i) => (
                  <div key={`autre-${i}`} style={st.ligneCle}>
                    <Critique><span>Autre, à lire</span></Critique>
                    <span style={h.detail}><span data-no-translate>{chambreDe(a)}</span> : <span data-no-translate>{a.texte}</span></span>
                  </div>
                ))}
                {recap.nonRenseignes.length > 0 && (
                  <div style={{ ...st.ligneCle, borderBottomWidth: 0 }}>
                    <span style={st.manque}><CircleHelp size={16} strokeWidth={1.75} aria-hidden="true" style={st.picto} /><span>Non renseignées, à demander à la réception :</span></span>
                    <span style={h.detail} data-no-translate>{recap.nonRenseignes.map(chambreDe).join(', ')}</span>
                  </div>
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

          <p style={st.mention}>Ce récapitulatif reprend les fiches des hôtes. Il ne remplace pas le contrôle des allergènes au passe. Une erreur sur une fiche se signale à la réception.</p>
        </>
      )}
    </div>
  );
}
