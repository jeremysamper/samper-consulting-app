import { useMemo, useState } from 'react';
import { Check, Clock, HeartPulse, Plus } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { formatJourSemaine } from '../../utils/dateHelpers.js';
import {
  Encart, Modale, TitreSection, decalerJour, dureeLisible, formatPrix, heureFin, hhmm, jourComplet,
  minutes, nomClient, st,
} from './spaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Réserver un soin. Pensé pour la réception au téléphone, dans l'ordre où la
// conversation se déroule : qui (retrouvé en deux lettres, ou créé sur place),
// quel soin (sa durée suit), quand (jour, puis créneau libre du praticien),
// avec qui et dans quelle cabine.
//
// Les chevauchements (même praticien, même cabine ou même client) sont
// signalés mais ne bloquent pas : un soin à quatre mains en duo, c'est un
// chevauchement voulu.
// ─────────────────────────────────────────────────────────────────────────────

const DUREES = [30, 45, 60, 75, 90, 120];
const OUVERTURE = 9 * 60;
const FERMETURE = 20 * 60;
const ACTIF = (r) => !['annulee', 'absent'].includes(r.statut);

function chevauche(debA, dureeA, debB, dureeB) {
  return debA < debB + dureeB && debB < debA + dureeA;
}
const memeTexte = (x, y) => x && y && x.trim().toLowerCase() === y.trim().toLowerCase();

export default function ReservationForm({
  reservation = null, dateInitiale = null, heureInitiale = null, praticienInitial = '', clientInitial = null,
  aujourdhui, clients, soins, reservations, praticiens, cabines, onSave, onCreerClient, onClose,
}) {
  const [form, setForm] = useState(() => ({
    clientId: reservation?.clientId || clientInitial?.id || '',
    soinId: reservation?.soinId || '',
    soinLibelle: reservation?.soinLibelle || '',
    dateRdv: reservation?.dateRdv || dateInitiale || aujourdhui,
    heureDebut: reservation?.heureDebut || heureInitiale || '',
    dureeMin: reservation?.dureeMin || 60,
    praticien: reservation?.praticien || praticienInitial || '',
    cabine: reservation?.cabine || '',
    notes: reservation?.notes || '',
  }));
  const [recherche, setRecherche] = useState('');
  const [nouveau, setNouveau] = useState(null); // { prenom, nom, telephone, email }
  const [autreSoin, setAutreSoin] = useState(() => Boolean(reservation && !reservation.soinId && reservation.soinLibelle));
  const [enCours, setEnCours] = useState(false);
  const set = (cle, valeur) => setForm((p) => ({ ...p, [cle]: valeur }));

  const client = clients.find((c) => c.id === form.clientId) || null;
  const soinsActifs = soins.filter((s) => s.actif || s.id === form.soinId);
  const duree = Number(form.dureeMin) || 0;

  const resultats = useMemo(() => {
    const match = makeSearchMatcher(recherche);
    if (!match.active) return [];
    return clients.filter((c) => !c.archive && match(c.prenom, c.nom, c.telephone, c.email)).slice(0, 6);
  }, [clients, recherche]);

  const autresDuJour = useMemo(
    () => reservations.filter((r) => r.id !== reservation?.id && r.dateRdv === form.dateRdv && ACTIF(r)),
    [reservations, reservation, form.dateRdv]
  );

  // Créneaux de 30 min : occupés quand le praticien choisi (ou la cabine) est
  // déjà pris sur la durée du soin.
  const creneaux = useMemo(() => {
    const liste = [];
    for (let m = OUVERTURE; m + Math.min(duree, 30) <= FERMETURE; m += 30) {
      const occupe = autresDuJour.some((r) => chevauche(m, duree || 30, minutes(r.heureDebut), r.dureeMin)
        && (memeTexte(r.praticien, form.praticien) || memeTexte(r.cabine, form.cabine)));
      liste.push({ m, occupe });
    }
    return liste;
  }, [autresDuJour, duree, form.praticien, form.cabine]);
  const horsGrille = form.heureDebut && !creneaux.some((c) => hhmm(c.m) === form.heureDebut);

  const conflits = useMemo(() => {
    if (!form.heureDebut) return [];
    const d = minutes(form.heureDebut);
    return autresDuJour.filter((r) => chevauche(d, duree, minutes(r.heureDebut), r.dureeMin)
      && (memeTexte(r.praticien, form.praticien) || memeTexte(r.cabine, form.cabine) || r.clientId === form.clientId));
  }, [autresDuJour, form, duree]);

  const jours = Array.from({ length: 7 }, (_, i) => decalerJour(aujourdhui, i));
  const soinChoisi = soins.find((s) => s.id === form.soinId) || null;

  function choisirSoin(s) {
    setAutreSoin(false);
    if (form.soinId === s.id) { setForm((p) => ({ ...p, soinId: '', soinLibelle: '' })); return; }
    setForm((p) => ({ ...p, soinId: s.id, soinLibelle: s.nom, dureeMin: s.dureeMin }));
  }

  function commencerNouveau() {
    const mots = recherche.trim().split(/\s+/).filter(Boolean);
    setNouveau({ prenom: mots[0] || '', nom: mots.slice(1).join(' '), telephone: '', email: '' });
  }

  async function creerClient() {
    if (!nouveau.prenom.trim() && !nouveau.nom.trim()) { notify('Indiquez au moins le prénom ou le nom.', 'error'); return; }
    setEnCours(true);
    try {
      const { data, error } = await onCreerClient(nouveau);
      if (error) { notify(error, 'error'); return; }
      set('clientId', data.id);
      setNouveau(null);
      setRecherche('');
      notify('Fiche créée. Vous pourrez ajouter la date de naissance et l’accord du client pour les e-mails plus tard.', 'success');
    } finally {
      setEnCours(false);
    }
  }

  async function enregistrer() {
    if (!form.clientId) { notify('Choisissez ou créez le client.', 'error'); return; }
    if (!form.dateRdv || !form.heureDebut) { notify('Choisissez le jour et l’heure.', 'error'); return; }
    if (!Number.isFinite(duree) || duree < 5 || duree > 600) { notify('Choisissez une durée entre 5 et 600 minutes.', 'error'); return; }
    if (conflits.length && !window.confirm(`Ce créneau chevauche ${conflits.length} autre${conflits.length > 1 ? 's' : ''} rendez-vous. Voulez-vous enregistrer quand même ?`)) return;
    setEnCours(true);
    try {
      const { error } = await onSave({ ...form, dureeMin: duree });
      if (error) { notify(error, 'error'); return; }
      notify(reservation ? 'Rendez-vous modifié.' : 'Rendez-vous enregistré.', 'success');
      onClose();
    } finally {
      setEnCours(false);
    }
  }

  const pret = form.clientId && form.dateRdv && form.heureDebut;
  const reste = !form.clientId && !form.heureDebut ? "Il reste à choisir le client et l’heure."
    : !form.clientId ? 'Il reste à choisir le client.' : "Il reste à choisir l’heure.";

  return (
    <Modale
      titre={reservation ? 'Modifier le rendez-vous' : 'Réserver un soin'}
      onClose={onClose}
      largeur={680}
      pied={(
        <>
          <div className="spa-recap">
            {pret ? (
              <>
                <b data-no-translate>{nomClient(client)}</b>
                <span data-no-translate>{capitaliser(jourComplet(form.dateRdv))}</span><span>, de </span><span data-no-translate>{form.heureDebut}</span><span> à </span><span data-no-translate>{heureFin(form.heureDebut, duree)}</span>
                {form.soinLibelle ? <span>, {form.soinLibelle}</span> : null}
              </>
            ) : (
              <span>{reste}</span>
            )}
          </div>
          <Btn onClick={onClose}>Fermer</Btn>
          <Btn variant="primary" data-tuto="spa-enregistrer" onClick={enregistrer} disabled={enCours || Boolean(nouveau)} style={!pret ? { opacity: 0.6 } : undefined}>
            {enCours ? 'Enregistrement…' : reservation ? 'Enregistrer' : 'Réserver'}
          </Btn>
        </>
      )}
    >
      {/* ── 1. Client ── */}
      <Etape titre="Client">
        {client ? (
          <div className="spa-ligne spa-ligne--sans-repere">
            <span className="spa-ligne-corps">
              <span className="spa-ligne-nom"><span data-no-translate>{nomClient(client)}</span></span>
              {client.telephone || client.email
                ? <span className="spa-ligne-detail" data-no-translate>{[client.telephone, client.email].filter(Boolean).join(', ')}</span>
                : <span className="spa-ligne-detail">Pas de coordonnées</span>}
            </span>
            {!reservation && (
              <span className="spa-ligne-fin"><Btn onClick={() => set('clientId', '')} style={{ marginLeft: 0 }}>Changer</Btn></span>
            )}
          </div>
        ) : nouveau ? (
          <div className="spa-colonne-champs" style={{ gap: 12 }}>
            <div style={st.grille2}>
              <input aria-label="Prénom" placeholder="Prénom" style={st.champ} value={nouveau.prenom} onChange={(e) => setNouveau({ ...nouveau, prenom: e.target.value })} autoComplete="off" />
              <input aria-label="Nom" placeholder="Nom" style={st.champ} value={nouveau.nom} onChange={(e) => setNouveau({ ...nouveau, nom: e.target.value })} autoComplete="off" />
              <input aria-label="Téléphone" placeholder="Téléphone" type="tel" style={st.champ} value={nouveau.telephone} onChange={(e) => setNouveau({ ...nouveau, telephone: e.target.value })} autoComplete="off" />
              <input aria-label="E-mail" placeholder="E-mail" type="email" style={st.champ} value={nouveau.email} onChange={(e) => setNouveau({ ...nouveau, email: e.target.value })} autoComplete="off" />
            </div>
            <div className="spa-gestes-fin">
              <Btn onClick={() => setNouveau(null)}>Retour</Btn>
              <Btn onClick={creerClient} disabled={enCours}>
                <Check size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Créer le client</span>
              </Btn>
            </div>
          </div>
        ) : (
          <>
            <input
              type="search"
              data-tuto="spa-client"
              style={st.champ}
              placeholder="Nom, prénom, téléphone ou e-mail"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              autoComplete="off"
              aria-label="Rechercher un client"
            />
            {recherche.trim() && (
              <div style={{ marginTop: 6 }}>
                {resultats.map((c) => (
                  <button key={c.id} type="button" className="spa-ligne spa-ligne--sans-repere" onClick={() => { set('clientId', c.id); setRecherche(''); }}>
                    <span className="spa-ligne-corps">
                      <span className="spa-ligne-nom"><span data-no-translate>{nomClient(c)}</span></span>
                      <span className="spa-ligne-detail" data-no-translate>{[c.telephone, c.email].filter(Boolean).join(', ')}</span>
                    </span>
                  </button>
                ))}
                <Btn onClick={commencerNouveau} style={{ marginLeft: -8 }}>
                  <Plus size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Créer la fiche de</span> <span data-no-translate>{recherche.trim()}</span>
                </Btn>
              </div>
            )}
          </>
        )}
        {client?.notesSante && (
          <div style={{ marginTop: 10 }}>
            <Encart icone={HeartPulse} ton="danger"><b>Santé :</b> <span data-no-translate>{client.notesSante}</span></Encart>
          </div>
        )}
      </Etape>

      {/* ── 2. Soin ── */}
      <Etape titre="Soin">
        {soinsActifs.length > 0 && (
          <div className="touches touches--libres" style={{ '--case': '150px' }}>
            {soinsActifs.map((so) => (
              <button key={so.id} type="button" className="spa-choix-soin" aria-pressed={form.soinId === so.id} onClick={() => choisirSoin(so)}>
                <span data-no-translate>{so.nom}</span>
                <span data-no-translate><span>{dureeLisible(so.dureeMin)}</span>{so.prix !== null && <span>{formatPrix(so.prix)}</span>}</span>
              </button>
            ))}
            <button
              type="button"
              className="spa-choix-soin"
              aria-pressed={autreSoin}
              onClick={() => { setAutreSoin(true); setForm((p) => ({ ...p, soinId: '', soinLibelle: p.soinId ? '' : p.soinLibelle })); }}
            >
              <span>Autre soin</span>
            </button>
          </div>
        )}
        {(autreSoin || !soinsActifs.length) && (
          <input
            style={{ ...st.champ, marginTop: soinsActifs.length ? 10 : 0 }}
            placeholder={soinsActifs.length ? 'Nom du soin' : 'Vous pouvez ajouter vos soins dans l’onglet Carte des soins.'}
            value={form.soinLibelle}
            onChange={(e) => set('soinLibelle', e.target.value)}
            aria-label="Soin en texte libre"
            autoComplete="off"
          />
        )}
        <div className="spa-rang">
          <span className="spa-rang-nom">Durée</span>
          <div className="mots" role="group" aria-label="Durée">
            {DUREES.map((d) => (
              <button key={d} type="button" data-no-translate aria-pressed={duree === d} onClick={() => set('dureeMin', d)}>{dureeLisible(d)}</button>
            ))}
          </div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <input
              type="number" min={5} max={600} step={5} inputMode="numeric"
              aria-label="Durée en minutes"
              style={{ ...st.champ, width: 84 }}
              value={form.dureeMin}
              onChange={(e) => set('dureeMin', e.target.value)}
            />
            <span className="spa-rang-nom">minutes</span>
          </span>
        </div>
      </Etape>

      {/* ── 3. Praticien et cabine (avant l'heure : les créneaux en dépendent) ── */}
      <div style={{ ...st.grille2, gap: '20px 28px' }}>
        <Etape titre="Praticien">
          <ChoixTexte label="Praticien" valeur={form.praticien} options={praticiens} onChange={(v) => set('praticien', v)} />
        </Etape>
        <Etape titre="Cabine">
          <ChoixTexte label="Cabine" valeur={form.cabine} options={cabines} onChange={(v) => set('cabine', v)} />
        </Etape>
      </div>

      {/* ── 4. Jour et heure ── */}
      <Etape titre="Jour et heure">
        <div className="touches spa-jours">
          {jours.map((iso, i) => (
            <button key={iso} type="button" className="spa-choix-jour" aria-pressed={form.dateRdv === iso} aria-label={jourComplet(iso)} onClick={() => set('dateRdv', iso)}>
              <span>{i === 0 ? 'Auj.' : i === 1 ? 'Demain' : formatJourSemaine(iso)}</span>
              <b data-no-translate>{Number(iso.slice(8))}</b>
            </button>
          ))}
        </div>
        <div className="spa-rang">
          <label htmlFor="rdv-date" className="spa-rang-nom">Autre date</label>
          <input id="rdv-date" type="date" value={form.dateRdv} onChange={(e) => e.target.value && set('dateRdv', e.target.value)} style={{ ...st.champ, width: 'auto' }} />
        </div>

        <p className="spa-note" style={{ paddingTop: 10 }}>
          {form.praticien
            ? <><span>Heures de</span> <span data-no-translate>{form.praticien}</span><span>, pour un soin de</span> <span data-no-translate>{dureeLisible(duree || 30)}</span></>
            : <><span>Heures pour un soin de</span> <span data-no-translate>{dureeLisible(duree || 30)}</span></>}
        </p>
        <div className="touches touches--libres spa-heures" style={{ '--case': '74px' }}>
          {creneaux.map(({ m, occupe }) => {
            const h = hhmm(m);
            return (
              <button
                key={m} type="button" data-no-translate
                data-pris={occupe ? '' : undefined}
                aria-pressed={form.heureDebut === h}
                aria-label={`${h}${occupe ? ', occupé' : ''}`}
                onClick={() => set('heureDebut', h)}
              >
                {h}
              </button>
            );
          })}
        </div>
        <div className="spa-rang">
          <label htmlFor="rdv-heure" className="spa-rang-nom" style={horsGrille ? { color: 'var(--text)', fontWeight: 'var(--g3)' } : undefined}>Autre heure</label>
          <input
            id="rdv-heure" type="time" step="300"
            style={{ ...st.champ, width: 'auto' }}
            value={form.heureDebut}
            onChange={(e) => set('heureDebut', e.target.value)}
          />
        </div>

        {conflits.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <Encart icone={Clock} ton="alerte">
              <span>Ce créneau est déjà pris par :</span>
              {conflits.map((r) => (
                <span key={r.id} style={{ display: 'block' }} data-no-translate>
                  {`${nomClient(clients.find((x) => x.id === r.clientId))}, ${r.heureDebut} à ${heureFin(r.heureDebut, r.dureeMin)}${r.praticien ? `, ${r.praticien}` : ''}${r.cabine ? `, ${r.cabine}` : ''}`}
                </span>
              ))}
            </Encart>
          </div>
        )}
      </Etape>

      <Etape titre="Note pour l’équipe">
        <textarea style={{ ...st.zone, minHeight: 60 }} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Offert, en duo, arrivée plus tôt…" aria-label="Note pour l’équipe" />
        {soinChoisi?.description && <div style={st.aide} data-no-translate>{soinChoisi.description}</div>}
      </Etape>
    </Modale>
  );
}

function Etape({ titre, children }) {
  return (
    <section>
      <TitreSection>{titre}</TitreSection>
      {children}
    </section>
  );
}

// Choix rapide parmi les valeurs déjà utilisées, ou saisie libre.
function ChoixTexte({ label, valeur, options, onChange }) {
  return (
    <div style={{ minWidth: 0 }}>
      {options.length > 0 && (
        <div className="mots" style={{ marginBottom: 6 }}>
          {options.map((o) => {
            const actif = Boolean(memeTexte(o, valeur));
            return <button key={o} type="button" data-no-translate aria-pressed={actif} onClick={() => onChange(actif ? '' : o)}>{o}</button>;
          })}
        </div>
      )}
      <input aria-label={label} style={st.champ} value={valeur} onChange={(e) => onChange(e.target.value)} placeholder={options.length ? 'Ou saisir un nom' : ''} autoComplete="off" />
    </div>
  );
}

const capitaliser = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
