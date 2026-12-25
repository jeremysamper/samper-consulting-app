import { useState, useRef, useEffect } from 'react';
import { ChevronDown } from 'lucide-react';
import { notify } from '../../components/toast/index.js';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, fen, st } from '../../components/ui/Fenetres.jsx';
import { LigneInterrupteur } from '../roles/Interrupteur.jsx';
import { jouer } from '../../utils/mouvement.js';
import { useReservations } from '../../hooks/useReservations.js';
import { useReservationTags } from '../../hooks/useReservationTags.js';
import { useResaClients } from '../../hooks/useResaClients.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { parseLocalDate } from '../../utils/dateHelpers.js';
import { serviceParDefaut } from './statutsReservation.js';
import { useParametresEnLigne, envoyerConfirmation } from './reservationEnLigne.js';
import { ouvertureLe } from '../../../supabase/functions/spa-mailer/joursEnLigne.js';
import ReservationTagSelector from './ReservationTagSelector.jsx';
import { BandeJours, GrilleCouverts, dateResumee } from './SaisieMobile.jsx';
import SuggestionsClients, { useFichesClients, fichesCorrespondantes, detailsClient } from './SuggestionsClients.jsx';
import './reservations.css';

// Heures proposées : celles de la réservation en ligne (Prévisions, réglages
// de la réservation en ligne : « Heures d'arrivée proposées » par jour et
// service, « Heures proposées toutes les »). Un seul réglage pour le site et
// pour l'équipe. « Autre heure » reste libre à la minute.
const HEURE_OK = /^\d{2}:\d{2}$/;
const enMinutes = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
function plageDHeures(de, a, pas = 15) {
  const heures = [];
  for (let t = enMinutes(de); t <= enMinutes(a); t += pas) {
    heures.push(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
  }
  return heures;
}

// Sans réglage lisible (chargement, table absente) : plages habituelles.
const SUGGESTIONS = {
  midi:   plageDHeures('12:00', '13:30'),
  soir:   plageDHeures('19:00', '21:00'),
  brunch: plageDHeures('10:30', '12:00'),
};

// Plage du service ce jour-là, celle d'une ouverture exceptionnelle d'abord ; un
// service fermé ce jour (réservation téléphonique exceptionnelle) reprend la
// plage d'un autre jour.
function heuresProposees(parametres, date, service) {
  const horaires = parametres?.horaires;
  if (!horaires || !date) return SUGGESTIONS[service] || [];
  const jourIso = parseLocalDate(date).getDay() || 7;
  const valide = (pl) => pl && HEURE_OK.test(pl.de || '') && HEURE_OK.test(pl.a || '') && enMinutes(pl.de) <= enMinutes(pl.a);
  const plage = [ouvertureLe(parametres.ouvertures, date, service), horaires[String(jourIso)]?.[service], ...Object.values(horaires).map((j) => j?.[service])].find(valide);
  if (!plage) return SUGGESTIONS[service] || [];
  const pas = [15, 30, 60].includes(Number(parametres.pasMinutes)) ? Number(parametres.pasMinutes) : 15;
  return plageDHeures(plage.de, plage.a, pas);
}

// Heure la plus demandée de chaque service, et non la première de la liste :
// personne ne réserve à 19:00 par défaut, on vise 20:00.
const HEURE_DEFAUT = { midi: '12:30', soir: '20:00', brunch: '11:00' };

// Canal (reservations.origine) : 'equipe', ou 'passage' pour un client venu
// sans réserver. 'en_ligne' n'est posé que par la page publique, et une
// réservation venue du site garde son origine quoi qu'on modifie.
const SERVICES = [
  { id: 'midi', label: 'Midi' },
  { id: 'soir', label: 'Soir' },
  { id: 'brunch', label: 'Brunch' },
];

// `zurichToday` et non `new Date()` : l'heure du device peut être n'importe
// quoi, et .toISOString() bascule la date d'un jour dès qu'on est à l'est de
// Greenwich en soirée.
function defaultState(dateInitiale, serviceInitial) {
  const date    = dateInitiale || zurichToday();
  const service = serviceInitial || serviceParDefaut(date);
  return {
    date, service, heure: HEURE_DEFAUT[service], heureCustom: false,
    couverts: 2, nom: '', telephone: '', email: '', accordActus: false,
    groupe: false, passeport: false, tags: [], notes: '', canal: 'equipe',
  };
}

const EMAIL_OK = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function validateForm(form) {
  const errors = [];
  if (!form.nom.trim())                         errors.push('Indiquez le nom pour continuer.');
  if (!form.date)                               errors.push('Choisissez la date pour continuer.');
  if (!form.heure)                              errors.push("Choisissez l’heure d’arrivée pour continuer.");
  if (form.couverts < 1 || form.couverts > 50) errors.push('Indiquez le nombre de couverts, entre 1 et 50.');
  if (form.email.trim() && !EMAIL_OK.test(form.email.trim())) errors.push("Vérifiez l’adresse e-mail. Elle semble incorrecte.");
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

function formFromResa(resa) {
  const heure   = (resa.heure_arrivee || '').slice(0, 5);
  const service = resa.service || 'soir';
  return {
    date:        resa.date_service  || zurichToday(),
    service,
    heure,
    heureCustom: !(SUGGESTIONS[service] || []).includes(heure),
    // Champ libre choisi d'office (et non par l'utilisateur) : repasse en
    // bouton si l'heure figure dans les heures réglées une fois chargées.
    heureCustomAuto: true,
    couverts:    resa.nb_couverts   || 2,
    nom:         resa.nom           || '',
    telephone:   resa.telephone     || '',
    email:       resa.email         || '',
    accordActus: false,
    groupe:      resa.est_groupe    || false,
    passeport:   resa.passeport_gourmand || false,
    tags:        Array.isArray(resa.reservation_tags) ? resa.reservation_tags : [],
    notes:       resa.notes_libres  || '',
    canal:       resa.origine === 'passage' ? 'passage' : 'equipe',
  };
}

export default function ReservationForm({
  etablissementId, onClose, onSaved, initialResa = null,
  initialDate = null, initialService = null,
}) {
  const isMobile = useIsMobile();
  const [form, setForm] = useState(() => initialResa
    ? formFromResa(initialResa)
    : defaultState(initialDate, initialService));
  const [loading, setLoading] = useState(false);
  const reservations = useReservations(etablissementId);
  const tags = useReservationTags();
  const fichesClients = useResaClients(etablissementId);
  const { parametres, status: statutReglages } = useParametresEnLigne(etablissementId);
  const suggestions = heuresProposees(statutReglages === 'ready' ? parametres : null, form.date, form.service);
  const cleSuggestions = suggestions.join(',');
  const heureInitiale = (initialResa?.heure_arrivee || '').slice(0, 5);
  // Réservation venue du site : son canal ne se change pas, l'origine n'est
  // jamais renvoyée.
  const enLigne = initialResa?.origine === 'en_ligne';

  // Clients connus proposés pendant la frappe du nom ou du téléphone, à la
  // création seulement : une résa qu'on modifie a déjà son client.
  const fiches = useFichesClients(fichesClients, !initialResa);
  const [champActif, setChampActif] = useState(null); // 'nom' | 'telephone' | null
  const [clientChoisi, setClientChoisi] = useState(null);
  const nomRef = useRef(null);
  const telRef = useRef(null);
  // Téléphone : e-mail, notes, groupe et passeport repliés sous « Plus de
  // détails », sauf quand la résa modifiée en a déjà.
  const [detailsOuverts, setDetailsOuverts] = useState(() => Boolean(initialResa && (
    initialResa.email || initialResa.notes_libres || initialResa.est_groupe || initialResa.passeport_gourmand
  )));

  // Retour (geste, glissé du bord, Alt+←) : referme le formulaire au lieu de
  // quitter la page. En plein écran sur le téléphone, c'est le premier réflexe ;
  // ailleurs, Fenetre pose déjà cette couche.
  useBackLayer(isMobile, onClose, 'reservation-form');

  // Heures proposées changées (réglages chargés, autre jour, autre service) :
  // l'heure retenue doit rester visible. Nouvelle résa : heure habituelle du
  // service si elle est proposée, sinon celle du milieu. Résa existante :
  // son heure est gardée, en champ libre si elle n'est plus proposée.
  useEffect(() => {
    const liste = cleSuggestions ? cleSuggestions.split(',') : [];
    if (!liste.length) return;
    setForm((p) => {
      if (p.heureCustom) {
        return p.heureCustomAuto && liste.includes(p.heure) ? { ...p, heureCustom: false, heureCustomAuto: false } : p;
      }
      if (liste.includes(p.heure)) return p;
      if (initialResa && p.heure === heureInitiale) return { ...p, heureCustom: true, heureCustomAuto: true };
      const habituelle = HEURE_DEFAUT[p.service];
      return { ...p, heure: liste.includes(habituelle) ? habituelle : liste[Math.floor(liste.length / 2)] };
    });
  }, [cleSuggestions, initialResa, heureInitiale]);

  // Faux dès que le formulaire est fermé. Le bouton de pied (« Fermer » pendant
  // l'enregistrement) et × restent actifs : l'écriture lancée va à son terme et
  // son issue s'affiche en toast, mais elle ne pilote plus l'interface (refermer
  // ou remettre à zéro toucherait le formulaire rouvert entre-temps).
  const ouvertRef = useRef(true);
  useEffect(() => {
    ouvertRef.current = true;
    return () => { ouvertRef.current = false; };
  }, []);
  // Formulaire déjà fermé : le toast doit dire de quelle réservation il parle
  // et ce qui n'a pas été enregistré (« partiel » : la résa l'est, pas ses tags).
  const echec = (msg, { partiel = false } = {}) => {
    if (ouvertRef.current) { notify(msg, 'error'); return; }
    const nom  = form.nom.trim();
    const quoi = initialResa
      ? (partiel ? `Modification de la résa ${nom} incomplète` : `Nous n’avons pas pu enregistrer vos modifications pour la réservation ${nom}`)
      : `Résa ${nom} non enregistrée`;
    notify(`${quoi} : ${msg}`, 'error');
  };
  // Dernier état saisi, lu à la fin d'un enregistrement (voir keepOpen).
  const formRef = useRef(form);
  formRef.current = form;

  const set = (key, val) => setForm((p) => ({ ...p, [key]: val }));

  function changeService(s) {
    // serviceTouche : à partir d'ici, un changement de date ne réécrit plus le
    // service. L'utilisateur a tranché, on ne le contredit pas.
    setForm((p) => ({
      ...p, service: s, heure: HEURE_DEFAUT[s], heureCustom: false, serviceTouche: true,
    }));
  }

  // Changer de date peut changer le service pertinent : passer d'aujourd'hui
  // 16h à demain ne doit pas laisser « soir » choisi par l'horloge si
  // l'utilisateur n'y a pas touché lui-même.
  function changeDate(d) {
    setForm((p) => {
      if (p.serviceTouche) return { ...p, date: d };
      const s = serviceParDefaut(d);
      return { ...p, date: d, service: s, heure: HEURE_DEFAUT[s], heureCustom: false };
    });
  }

  function resetForNext() {
    setForm((p) => ({
      ...defaultState(p.date, p.service),
      heure: p.heure,
      heureCustom: p.heureCustom,
      serviceTouche: p.serviceTouche,
    }));
    setClientChoisi(null);
    setDetailsOuverts(false);
  }

  // Nom ou téléphone retouché après un choix de fiche : le rappel de la fiche
  // s'efface, les suggestions reviennent, et l'e-mail qu'elle avait mis part
  // avec elle. Replié sous « Plus de détails » sur le téléphone, il aurait
  // sinon suivi la résa d'un autre client (confirmation, rattachement).
  function saisirContact(key, val) {
    const emailFiche = clientChoisi?.email || null;
    setForm((p) => ({
      ...p,
      [key]: val,
      email: emailFiche && p.email === emailFiche ? '' : p.email,
    }));
    if (clientChoisi) setClientChoisi(null);
  }

  function choisirClient(c) {
    const nom = [c.prenom, c.nom].filter(Boolean).join(' ').trim();
    setForm((p) => ({
      ...p,
      nom: nom || p.nom,
      telephone: c.telephone || p.telephone,
      email: c.email || p.email,
    }));
    setClientChoisi(c);
    setChampActif(null);
    // La fiche a tout rempli : le clavier se range, il ne reste qu'à enregistrer.
    nomRef.current?.blur();
    telRef.current?.blur();
  }

  const clientsProposes = !initialResa && champActif && !clientChoisi
    ? fichesCorrespondantes(fiches, { nom: form.nom, telephone: form.telephone })
    : [];
  const quitterChamp = (champ) => setChampActif((c) => (c === champ ? null : c));

  const aujourdhui = zurichToday();

  // Accord du client pour les actualités et bons cadeaux, recueilli par
  // l'équipe (au téléphone, sur place). Il vit sur sa fiche client, que la
  // base a rattachée à la réservation grâce à l'e-mail ou au téléphone. Un
  // échec ici ne défait pas la réservation : on le dit, c'est tout.
  async function enregistrerAccord(resa) {
    if (!form.accordActus || !form.email.trim()) return;
    if (!resa?.client_id) {
      notify("Réservation enregistrée. Fiche introuvable. Notez l’accord dans l’onglet Clients.", 'warning');
      return;
    }
    const { error } = await fichesClients.setConsentement(resa.client_id, true, 'equipe');
    if (error) notify(`Nous n’avons pas pu enregistrer l’accord pour les actualités : ${error}`, 'warning');
  }

  async function submit(keepOpen) {
    const { ok, errors } = validateForm(form);
    if (!ok) {
      errors.forEach((e) => notify(e, 'error'));
      if (!form.nom.trim()) { jouer(nomRef.current, 'secousse'); nomRef.current?.focus(); }
      return;
    }
    const envoye = form;

    setLoading(true);
    try {
      const payload = {
        date_service:  form.date,
        service:       form.service,
        heure_arrivee: form.heure,
        nb_couverts:   form.couverts,
        nom:           form.nom.trim(),
        telephone:     form.telephone.trim() || null,
        email:         form.email.trim().toLowerCase() || null,
        est_groupe:    form.groupe,
        passeport_gourmand: form.passeport,
        notes_libres:  form.notes.trim() || null,
        ...(enLigne ? {} : { origine: form.canal }),
      };
      // Un client de passage est déjà là : il n'a besoin d'aucune
      // confirmation (ni e-mail ni SMS), à la création comme à la modification.
      const passage = !enLigne && form.canal === 'passage';

      if (initialResa) {
        // ── MODE ÉDITION ──
        const { data: maj, error: eUpd } = await reservations.update(initialResa.id, payload);
        if (eUpd) { echec(eUpd); return; }
        await enregistrerAccord(maj);
        // Remplacement des tags : supprime tous → recrée
        const { error: eDel } = await tags.deleteByReservationId(initialResa.id);
        if (eDel) { echec(eDel, { partiel: true }); return; }
        if (form.tags.length > 0) {
          const { error: eTags } = await tags.bulkCreate(initialResa.id, form.tags);
          if (eTags) { echec(eTags, { partiel: true }); return; }
        }
        // Date, heure, service ou couverts changés : le client reçoit le
        // nouveau récapitulatif. Une simple correction de nom ou de note, non.
        const avant = initialResa;
        const change = avant.date_service !== payload.date_service
          || String(avant.heure_arrivee || '').slice(0, 5) !== String(payload.heure_arrivee || '').slice(0, 5)
          || avant.service !== payload.service
          || Number(avant.nb_couverts) !== Number(payload.nb_couverts)
          || (!avant.email && payload.email);
        const mail = change && maj?.statut === 'confirme' && !passage
          ? await envoyerConfirmation(maj, avant.email ? 'modification' : 'creation')
          : { suffixe: '', ton: 'success' };
        notify(`Résa ${form.nom.trim()} (${form.couverts} couverts, ${form.heure.slice(0, 5)}) modifiée.${mail.suffixe}`, mail.ton);
        onSaved?.();
        if (ouvertRef.current) onClose();
      } else {
        // ── MODE CRÉATION ──
        // Passage du jour (ou rattrapé après coup) : le client est arrivé.
        // Noté pour une date à venir, il reste attendu comme une réservation.
        const statut = passage && form.date <= aujourdhui ? 'arrive' : 'confirme';
        const { data: resa, error: eResa } = await reservations.create({ ...payload, statut });
        if (eResa || !resa) {
          echec(eResa || 'Nous n’avons pas pu créer votre réservation. Réessayez dans un instant.');
          return;
        }
        await enregistrerAccord(resa);
        if (form.tags.length > 0) {
          const { error: eTags } = await tags.bulkCreate(resa.id, form.tags);
          if (eTags) {
            // Rollback : soft-delete via statut='annule'
            // → le trigger recalcule previsions_jour proprement
            console.error('[ReservationForm] erreur tags, tentative rollback', resa.id, eTags);
            const { error: eRollback } = await reservations.delete(resa.id);
            if (eRollback) {
              console.error('[ReservationForm] ROLLBACK ÉCHOUÉ', resa.id, eRollback);
              notify(
                "Les étiquettes n’ont pas été enregistrées. L’annulation a échoué. Supprimez la réservation vous-même.",
                'error'
              );
            } else {
              echec(eTags || "Les étiquettes n’ont pas été enregistrées. La réservation a été annulée.");
            }
            return;
          }
        }
        const h = resa.heure_arrivee?.slice(0, 5) ?? form.heure;
        const mail = passage ? { suffixe: '', ton: 'success' } : await envoyerConfirmation(resa, 'creation');
        notify(`Résa ${resa.nom} (${resa.nb_couverts} couverts, ${h}) enregistrée.${mail.suffixe}`, mail.ton);
        onSaved?.(resa);
        if (!ouvertRef.current) return;
        if (!keepOpen) { onClose(); return; }
        // Réseau lent : ce qui a été tapé pendant l'enregistrement appartient
        // déjà à la résa suivante. Seuls les champs restés tels qu'envoyés sont
        // remis à zéro : un tag allergène de la résa précédente ne doit pas
        // glisser sur la suivante, et rien de ce qui vient d'être tapé ne se
        // perd.
        const tape = formRef.current;
        resetForNext();
        if (tape !== envoye) {
          setForm((p) => {
            const suite = { ...p };
            Object.keys(envoye).forEach((k) => { if (tape[k] !== envoye[k]) suite[k] = tape[k]; });
            return suite;
          });
        }
      }
    } finally {
      setLoading(false);
    }
  }
  const anneeAutre = String(form.date || '').slice(0, 4) !== aujourdhui.slice(0, 4) ? ` ${String(form.date).slice(0, 4)}` : '';
  const optionnel = <span style={{ fontWeight: 'var(--g1)' }}>(facultatif)</span>;
  const champ = { ...st.champ, marginTop: 5 };

  // ── Quand et combien : tout se touche, rien ne s'écrit. ──
  const quand = (
    <div className="resa-form-col">
      {/* L'année ne s'écrit que si ce n'est pas celle d'aujourd'hui : « mars »
          pris au calendrier en octobre, c'est l'an prochain, et ça doit se
          lire. */}
      <BandeJours
        date={form.date}
        aujourdhui={aujourdhui}
        annee={anneeAutre}
        passeAutorise={Boolean(initialResa)}
        onChange={changeDate}
      />

      <div className="touches resa-cases resa-services" style={{ '--n': SERVICES.length }} role="group" aria-label="Service">
        {SERVICES.map((s) => (
          <button key={s.id} type="button" aria-pressed={form.service === s.id} onClick={() => changeService(s.id)}>{s.label}</button>
        ))}
      </div>

      <div>
        <div style={{ ...st.label, marginBottom: 5 }}>Heure d’arrivée</div>
        {!form.heureCustom ? (
          // « Autre heure » termine la dernière rangée.
          <div data-tuto="resa-heure" className="touches resa-cases" style={{ '--n': 4 }} role="group" aria-label="Heure d’arrivée">
            {suggestions.map((h) => (
              <button key={h} type="button" aria-pressed={form.heure === h} onClick={() => set('heure', h)}>{h}</button>
            ))}
            <button
              type="button" data-doux="" style={{ gridColumn: `span ${4 - (suggestions.length % 4)}` }}
              onClick={() => setForm((p) => ({ ...p, heureCustom: true, heureCustomAuto: false }))}
            >
              Autre heure
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input type="time" aria-label="Heure d’arrivée" value={form.heure} onChange={(e) => set('heure', e.target.value)} style={{ ...st.champ, width: 'auto' }} />
            <Btn onClick={() => setForm((p) => ({ ...p, heureCustom: false, heure: suggestions[0] }))}>Retour aux suggestions</Btn>
          </div>
        )}
      </div>

      <div data-tuto="resa-couverts">
        <div style={{ ...st.label, marginBottom: 5 }}>Nombre de couverts</div>
        <GrilleCouverts value={form.couverts} onChange={(v) => set('couverts', v)} />
      </div>
    </div>
  );

  // ── Qui. Pas de focus d'office au téléphone : le clavier cacherait le jour et
  //    l'heure, qui se choisissent d'abord. « Suivant » du clavier passe au
  //    numéro. ──
  const contact = (
    <>
      <div>
        <label data-tuto="resa-nom">
          <span style={st.label}>Nom</span>
          <input
            ref={nomRef}
            autoFocus={!isMobile && !initialResa}
            type="text"
            placeholder="Dupont, Famille Martin…"
            value={form.nom}
            autoComplete="off"
            autoCapitalize="words"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            onFocus={() => setChampActif('nom')}
            onBlur={() => quitterChamp('nom')}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); telRef.current?.focus(); } }}
            onChange={(e) => saisirContact('nom', e.target.value)}
            style={champ}
          />
        </label>
        {champActif === 'nom' && <SuggestionsClients fiches={clientsProposes} onChoisir={choisirClient} />}
      </div>

      <div>
        <label>
          <span style={st.label}>Téléphone {optionnel}</span>
          <input
            ref={telRef} type="tel" inputMode="tel" placeholder="+41 79 123 45 67" value={form.telephone}
            autoComplete="off" enterKeyHint="done"
            onFocus={() => setChampActif('telephone')}
            onBlur={() => quitterChamp('telephone')}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            onChange={(e) => saisirContact('telephone', e.target.value)} style={champ}
          />
        </label>
        {champActif === 'telephone' && <SuggestionsClients fiches={clientsProposes} onChoisir={choisirClient} />}
      </div>

      {/* Fiche reprise : ce qu'elle sait des allergies se lit avant de les
          cocher. */}
      {clientChoisi && (
        <div className="resa-fiche-reprise">
          <div><span>Fiche client</span> : {detailsClient(clientChoisi)}</div>
          {clientChoisi.allergies && (
            <div className="resa-allergie"><span>Allergies notées sur la fiche</span> : <span data-no-translate="">{clientChoisi.allergies}</span></div>
          )}
          {clientChoisi.preferences && <div><span>Préférences</span> : <span data-no-translate="">{clientChoisi.preferences}</span></div>}
        </div>
      )}
    </>
  );

  // E-mail : complète la fiche client (rattachée par e-mail ou téléphone) et
  // permet de lui écrire.
  const email = (
    <>
      <label>
        <span style={st.label}>E-mail {optionnel}</span>
        <input
          type="email" inputMode="email" placeholder="client@exemple.ch" value={form.email}
          onChange={(e) => set('email', e.target.value)} style={champ} autoComplete="off"
        />
      </label>
      {form.email.trim() !== '' && (
        <LigneInterrupteur checked={form.accordActus} onChange={() => set('accordActus', !form.accordActus)} label="Accepte les actualités par e-mail">
          Le client accepte de recevoir les actualités et les bons cadeaux par e-mail
        </LigneInterrupteur>
      )}
    </>
  );

  const notes = (
    <label>
      <span style={st.label}>Notes {optionnel}</span>
      <textarea
        placeholder="Table près de la fenêtre, allergie sévère…"
        value={form.notes}
        onChange={(e) => set('notes', e.target.value)}
        rows={2}
        style={{ ...champ, resize: 'vertical', minHeight: 64 }}
      />
    </label>
  );

  // Trois oui ou non. Une réservation venue du site garde son origine : elle
  // n'est jamais un passage.
  const precisions = (
    <div className="resa-form-oui">
      <LigneInterrupteur checked={form.groupe} onChange={() => set('groupe', !form.groupe)} label="Groupe">Groupe</LigneInterrupteur>
      <LigneInterrupteur checked={form.passeport} onChange={() => set('passeport', !form.passeport)} label="Passeport gourmand">Passeport gourmand</LigneInterrupteur>
      {!enLigne && (
        <LigneInterrupteur
          checked={form.canal === 'passage'} label="Client de passage"
          onChange={() => set('canal', form.canal === 'passage' ? 'equipe' : 'passage')}
          detail={form.canal === 'passage'
            ? (initialResa ? 'Sans confirmation envoyée' : 'Noté arrivé, sans confirmation envoyée')
            : null}
        >
          Client de passage
        </LigneInterrupteur>
      )}
    </div>
  );

  const savoir = (
    <div data-tuto="resa-allergies">
      <div style={{ ...st.label, marginBottom: 6 }}>Allergies, régimes, occasions</div>
      <ReservationTagSelector value={form.tags} onChange={(v) => set('tags', v)} />
    </div>
  );

  const detailsRenseignes = [
    !enLigne && form.canal === 'passage' && 'passage',
    form.email.trim() && 'e-mail',
    form.notes.trim() && 'notes',
    form.groupe && 'groupe',
    form.passeport && 'passeport gourmand',
  ].filter(Boolean);

  // Rappel de la barre du bas : ce qui part si on enregistre maintenant.
  const nbCouverts = Number(form.couverts) || 0;
  const resume = `${dateResumee(form.date)}${anneeAutre}, ${form.service}, ${String(form.heure || '').slice(0, 5) || 'heure ?'}, ${nbCouverts} couvert${nbCouverts > 1 ? 's' : ''}`;

  const titre = initialResa ? 'Modifier la réservation' : 'Nouvelle réservation';
  const gestes = (
    <>
      {/* La fermeture n'est jamais bloquée, même pendant l'enregistrement (voir
          ouvertRef). L'écriture partie ne s'arrête pas : le bouton dit alors
          « Fermer », « Annuler » ferait croire la résa abandonnée. */}
      {initialResa
        ? <Btn onClick={onClose}>{loading ? 'Fermer' : 'Annuler'}</Btn>
        : <Btn disabled={loading} onClick={() => submit(true)}>Réserver, puis une autre</Btn>}
      <Btn variant="primary" data-tuto="resa-reserver" disabled={loading} onClick={() => submit(false)}>
        {loading ? 'Enregistrement…' : initialResa ? 'Enregistrer' : 'Réserver'}
      </Btn>
    </>
  );

  if (!isMobile) {
    return (
      <Fenetre
        id="reservation-form" titre={titre} sousTitre={enLigne ? 'Réservée en ligne par le client' : null}
        largeur={900} onClose={onClose}
        pied={<><span className="resa-resume">{resume}</span>{gestes}</>}
      >
        <div className="resa-form">
          <div className="resa-form-grille">
            {quand}
            <div className="resa-form-col">
              {contact}
              {email}
              {notes}
            </div>
            <div className="resa-form-large">{savoir}</div>
            <div className="resa-form-large">{precisions}</div>
          </div>
        </div>
      </Fenetre>
    );
  }

  // Téléphone : plein écran, pour garder toute la hauteur quand le clavier
  // s'ouvre. Pas de role="dialog" : la règle mobile globale lui impose une marge
  // de 8 px.
  return (
    <div className="resa-plein" data-cadre="">
      <div style={{ ...fen.entete, paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
        <div style={{ minWidth: 0 }}>
          <div style={fen.titre}>{titre}</div>
          {enLigne && <div style={fen.sousTitre}>Réservée en ligne par le client</div>}
        </div>
        <button type="button" onClick={onClose} aria-label="Fermer" className="ui-fermer" style={{ ...fen.fermer, marginTop: -4 }}>×</button>
      </div>

      <div className="resa-plein-corps">
        {quand}
        {contact}
        {/* Les allergies avant les détails : c'est la question qu'on pose au
            bout du fil. */}
        {savoir}
        <button type="button" className="resa-plus" aria-expanded={detailsOuverts} onClick={() => setDetailsOuverts((o) => !o)}>
          <span>
            <strong>Plus de détails</strong>
            <small>{detailsRenseignes.length ? `Renseigné : ${detailsRenseignes.join(', ')}` : 'E-mail, notes, groupe, passeport gourmand'}</small>
          </span>
          <ChevronDown size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
        {detailsOuverts && <>{precisions}{email}{notes}</>}
      </div>

      {/* Le rappel de la saisie au-dessus des deux gestes ; × ferme (il reste
          actif pendant l'écriture). */}
      <div className="resa-plein-pied">
        <div className="resa-resume">{resume}</div>
        <div>{gestes}</div>
      </div>
    </div>
  );
}
