import { useEffect, useMemo, useRef, useState } from 'react';
import { Fenetre, Options, st } from '../../components/ui/Fenetres.jsx';
import { encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { useReservationTags } from '../../hooks/useReservationTags.js';
import { useReservations } from '../../hooks/useReservations.js';
import { zurichToday } from '../../utils/zurichTime.js';
import {
  FORMULES, HEURE_SERVICE, MARIES, TAG_DEGUSTATION, calculDegustation, degustationsAVenir,
  mailPrecisionMenu, phrasePaiement, problemesDegustation, reservationDegustation,
} from './degustation.js';
import { lienGmail } from './facturation/documents.js';
import { dateComplete } from './pdfGroupe.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Réserver la dégustation » d'un mariage, depuis la fiche du groupe ou le
// devis. Pose une réservation de table à la date choisie, avec le menu à
// goûter et ce qui se paie dans sa note (règles dans degustation.js).
//
// La base décide qui peut réserver (reservations_insert, droit Modifier de
// Réservations) : l'appelant n'ouvre la fenêtre qu'à ceux-là. Une dégustation
// déjà posée pour ce client est rappelée, sans empêcher d'en poser une autre.
// La fenêtre se ferme toujours, même pendant l'enregistrement.
//
// Menu à préciser (groupe dont le client n'a pas tout choisi) : la fenêtre le
// dit, et « Réserver la table » ouvre d'abord le brouillon Gmail qui demande
// au client ses choix (dans le geste, avant toute attente, sinon le
// navigateur bloque l'onglet). `onCocherChoix` : cocher ses choix tout de
// suite, dans la fiche.
// ─────────────────────────────────────────────────────────────────────────────

const minuscule = (s) => s.replace(/^./, (c) => c.toLowerCase());
const SERVICES = [{ v: 'midi', label: 'Midi' }, { v: 'soir', label: 'Soir' }];

export default function DegustationFenetre({ etablissement, source, voirPrix = true, onClose, onCocherChoix = null }) {
  const aujourdhui = zurichToday();
  const reservations = useReservations(etablissement?.id);
  const tags = useReservationTags();
  const [formule, setFormule] = useState('offerte');
  const [couverts, setCouverts] = useState(4);
  const [prix, setPrix] = useState(() => (voirPrix && source?.prixParPersonne != null ? String(source.prixParPersonne) : ''));
  const [date, setDate] = useState('');
  const [service, setService] = useState('soir');
  const [heure, setHeure] = useState(HEURE_SERVICE.soir);
  const [remarque, setRemarque] = useState('');
  const toutes = useMemo(() => (source?.sections || []).flatMap((s) => s.plats.map((p) => p.id)), [source]);
  const [retenus, setRetenus] = useState(() => new Set(toutes));
  const aPreciser = source?.aPreciser || [];
  const [envoyerDemande, setEnvoyerDemande] = useState(() => Boolean(source?.email));
  const [deja, setDeja] = useState([]);
  const [enCours, setEnCours] = useState(false);
  // Remis à vrai à chaque montage : un effet rejoué (double montage du mode
  // strict, rechargement à chaud) ne doit pas laisser la fenêtre ouverte.
  const ouvert = useRef(true);
  useEffect(() => { ouvert.current = true; return () => { ouvert.current = false; }; }, []);

  // Dégustations déjà posées pour ce nom : un rappel, pas un refus.
  useEffect(() => {
    const nom = String(source?.nom || '').trim();
    if (nom.length < 2) return undefined;
    let actif = true;
    reservations.search(nom, { limit: 40 }).then(({ data }) => {
      if (actif && data) setDeja(degustationsAVenir(data, aujourdhui));
    });
    return () => { actif = false; };
  }, [reservations, source, aujourdhui]);

  const calcul = calculDegustation({ formule, couverts, prix });
  const payante = formule !== 'offerte';

  function choisirService(s) {
    setService(s);
    setHeure(HEURE_SERVICE[s]);
  }

  function basculer(id) {
    setRetenus((r) => {
      const n = new Set(r);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }

  async function reserver() {
    if (enCours) return;
    const problemes = problemesDegustation({ source, date, formule, couverts, aujourdhui });
    if (problemes.length) { notify(problemes[0], 'warning'); return; }
    // Demande de précision : ouverte dans le geste, avant la première attente.
    let demandePreparee = false;
    if (aPreciser.length && envoyerDemande && source?.email) {
      const mail = mailPrecisionMenu({ source, date, service, etablissementNom: etablissement?.nom });
      const w = window.open(lienGmail(mail), '_blank');
      if (w) { w.opener = null; demandePreparee = true; } else {
        notify("Le navigateur a bloqué l'ouverture de Gmail : autorisez les fenêtres pour cette page. La réservation note la demande à faire.", 'warning');
      }
    }
    setEnCours(true);
    try {
      const ligne = reservationDegustation({
        source, date, service, heure, formule, couverts, prix, retenus, remarque, demandePreparee, aujourdhui,
      });
      const { data: resa, error } = await reservations.create(ligne);
      if (error || !resa) { notify(error || "La dégustation n'a pas été réservée. Réessayez.", 'error'); return; }
      const { error: eTag } = await tags.bulkCreate(resa.id, [TAG_DEGUSTATION]);
      const quand = `${minuscule(dateComplete(date))} ${service === 'midi' ? 'à midi' : 'au soir'}`;
      notify(`Dégustation réservée le ${quand}, ${ligne.nb_couverts} couverts. Elle est dans Réservations.`, 'success');
      if (eTag) notify("La réservation est enregistrée, sans l'étiquette « dégustation ».", 'warning');
      if (ouvert.current) onClose();
    } finally {
      if (ouvert.current) setEnCours(false);
    }
  }

  const sousTitre = [source?.titreMenu, source?.nom].filter(Boolean).join(', ');
  const rangee = { display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' };
  const cellule = (base) => ({ display: 'flex', flexDirection: 'column', gap: 4, flex: `1 1 ${base}px`, minWidth: 0 });

  return (
    <Fenetre
      id="groupe-degustation" titre="Réserver la dégustation" sousTitre={sousTitre || undefined}
      onClose={onClose} largeur={560}
      pied={(
        <>
          <button type="button" style={st.secondaire} onClick={onClose}>Annuler</button>
          <button type="button" style={st.primaire} onClick={reserver} disabled={enCours} data-degustation-reserver="">
            {enCours ? 'Réservation…' : 'Réserver la table'}
          </button>
        </>
      )}
    >
      {deja.length > 0 && (
        <div style={{ ...st.remarque, color: 'var(--warning-text)' }} data-degustation-deja="">
          Déjà réservée pour ce client :{' '}
          {deja.map((r) => `${minuscule(dateComplete(r.date_service))} ${r.service === 'midi' ? 'à midi' : 'au soir'}, ${r.nb_couverts} couverts`).join(' ; ')}.
          {' '}Une nouvelle réservation s&apos;ajoute à celle-ci.
        </div>
      )}

      <div style={st.section}>
        <div style={st.sectionTitre}>Qui paie</div>
        <Options nom="Formule de la dégustation" valeur={formule} onChange={setFormule} options={FORMULES} />
      </div>

      {payante && (
        <div style={rangee}>
          <label style={cellule(150)}>
            <span style={st.label}>Couverts, mariés compris</span>
            <input
              style={st.champ} type="number" inputMode="numeric" min={formule === 'maries_offerts' ? MARIES + 1 : 1} step={1}
              value={couverts} onChange={(e) => setCouverts(e.target.value)}
            />
          </label>
          <label style={cellule(150)}>
            <span style={st.label}>Prix par personne, CHF</span>
            <input
              style={st.champ} type="number" inputMode="decimal" min={0} step="0.5" placeholder="À fixer"
              value={prix} onChange={(e) => setPrix(e.target.value)}
            />
          </label>
        </div>
      )}
      <div style={st.apercu} data-degustation-paiement="">
        {formule === 'payante' ? '' : `${calcul.couverts} couverts. `}{phrasePaiement({ formule, couverts, prix })}
      </div>

      <div style={rangee}>
        <label style={cellule(170)}>
          <span style={st.label}>Date de la dégustation</span>
          <input style={st.champ} type="date" min={aujourdhui} value={date} onChange={(e) => setDate(e.target.value)} data-degustation-date="" />
        </label>
        {/* Service et heure vont ensemble : au téléphone, ils passent à la
            ligne côte à côte, jamais l'heure seule. */}
        <div style={{ ...rangee, flexWrap: 'nowrap', flex: '1 1 230px', minWidth: 0 }}>
          <label style={cellule(100)}>
            <span style={st.label}>Service</span>
            <select style={st.champ} value={service} onChange={(e) => choisirService(e.target.value)}>
              {SERVICES.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
            </select>
          </label>
          <label style={cellule(100)}>
            <span style={st.label}>Heure</span>
            <input style={st.champ} type="time" step={900} value={heure} onChange={(e) => setHeure(e.target.value)} />
          </label>
        </div>
      </div>

      <div style={st.section}>
        <div style={st.sectionTitre}>Le menu à goûter</div>
        {aPreciser.length > 0 && (
          <div style={{ ...encadreStyle('alerte'), display: 'flex', flexDirection: 'column', gap: 6 }} data-degustation-a-preciser="">
            <div style={encadreTitreStyle('alerte')}>Menu à préciser</div>
            <div style={st.remarque}>
              Le client n&apos;a pas encore choisi : {aPreciser.map((r) => minuscule(r.label)).join(', ')}.
              {' '}La cuisine ne sait pas encore quoi préparer pour ces plats.
            </div>
            {source?.email ? (
              <label style={{ ...st.option, padding: '4px 2px', minHeight: 40, alignItems: 'center' }}>
                <input type="checkbox" checked={envoyerDemande} onChange={(e) => setEnvoyerDemande(e.target.checked)} style={st.radio} />
                <span style={{ ...st.optionTitre, fontWeight: 'var(--g1)' }}>
                  Préparer le mail qui lui demande ses choix, à <span data-no-translate>{source.email}</span>
                </span>
              </label>
            ) : (
              <div style={st.remarque}>
                Pas d&apos;e-mail dans son contact : demandez-lui ses choix par téléphone. La réservation note la demande à faire.
              </div>
            )}
            {onCocherChoix && (
              <span><button type="button" style={st.secondaire} onClick={onCocherChoix}>Cocher ses choix maintenant</button></span>
            )}
          </div>
        )}
        {(source?.sections || []).length === 0 ? (
          <div style={st.remarque}>
            {aPreciser.length ? 'Aucun plat choisi pour le moment.' : "Ce menu n'a pas encore de plats. Précisez ce qui se goûte dans la remarque."}
          </div>
        ) : (
          <>
            <div style={st.remarque}>
              {aPreciser.length ? 'Déjà connu, servi à tous ou choisi. ' : ''}Décochez ce qui ne se goûte pas : la cuisine lit la liste dans la réservation.
            </div>
            {source.sections.map((s) => (
              <div key={s.label} style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={{ ...st.label, marginTop: 6 }}>{s.label}</div>
                {s.plats.map((p) => (
                  <label key={p.id} style={{ ...st.option, padding: '6px 2px', minHeight: 40, alignItems: 'center' }}>
                    <input type="checkbox" checked={retenus.has(p.id)} onChange={() => basculer(p.id)} style={st.radio} />
                    <span style={{ ...st.optionTitre, fontWeight: 'var(--g1)', color: retenus.has(p.id) ? 'var(--text)' : 'var(--text3)' }}>{p.libelle}</span>
                  </label>
                ))}
              </div>
            ))}
          </>
        )}
      </div>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={st.label}>Remarque pour la salle et la cuisine</span>
        <textarea
          style={{ ...st.champ, minHeight: 64, resize: 'vertical', lineHeight: 1.45 }}
          value={remarque} onChange={(e) => setRemarque(e.target.value)}
          placeholder="Allergies, vins à faire goûter, table au calme…"
        />
      </label>
    </Fenetre>
  );
}
