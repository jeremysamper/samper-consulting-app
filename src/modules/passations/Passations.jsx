import React from 'react';
import { AtSign, ListTodo, MessagesSquare, MoreHorizontal, NotebookPen, Plus, Trash2, X } from 'lucide-react';
import AccueilModule from '../../components/parcours/AccueilModule.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import OngletsHotel from '../hebergement/OngletsHotel.jsx';
import { ECRAN_ACCUEIL, useEcranModule } from '../../components/parcours/useEcranModule.js';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { Btn, GroupeListe } from '../../components/ui/index.jsx';
import { BoutonActions, Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import EnTeteSection from '../../components/parcours/EnTeteSection.jsx';
import { peutGererPassations } from './gardesPassations.js';
import { zurichAjouterJours, zurichNowMinutes, zurichToday } from '../../utils/zurichTime.js';
import { isModuleActiveForEtab } from '../moduleConfig.js';
import { inscrireGeste } from '../../services/tempsGagne.js';
import { serviceDeLHeure } from './brouillonPassation.js';
import { preparerPassation } from './donneesPassation.js';
import { Bloc, Case, Champ, Liste, PageHotel, Puce, Vide, enNombre, h } from '../hebergement/hotelUi.jsx';
import {
  CANAL_TOUS, JOURS_SEMAINE, POLES, RECURRENCES, SERVICES_PASSATION, dateCourte, dateHeureZurich, equipeDe, libelleDe, libelleRecurrence,
  nomPersonne, passationsNonLues, poleDuRole, tacheDueLe, useMessagesCanaux, usePassationLectures, usePassations, useTachesFaites, useTachesRecurrentes,
} from '../hebergement/hotelData.js';

// ─────────────────────────────────────────────────────────────────────────────
// Passations (branche Hôtel, lot H6) : le cahier de passation de chaque pôle
// (par jour et par service, marqué lu par chacun), les canaux de pôle avec
// mentions, et les tâches récurrentes du jour à cocher. Un écran par tâche sur
// le socle des parcours ; l'écran s'ouvre sur le pôle de la personne.
//
// Droits : toute l'équipe lit, écrit, marque lu et coche ; chacun corrige son
// texte ; les tâches récurrentes, la correction et la suppression du texte
// d'un autre demandent la case Modifier de Passations (RLS idem).
// ─────────────────────────────────────────────────────────────────────────────

const TITRES = { cahier: 'Cahier de passation', canaux: 'Canaux', taches: 'Tâches du jour', recurrentes: 'Tâches récurrentes' };

function useAujourdhui() {
  const [jour, setJour] = React.useState(() => zurichToday());
  React.useEffect(() => {
    const id = setInterval(() => setJour(zurichToday()), 60000);
    return () => clearInterval(id);
  }, []);
  return jour;
}

function PassationForm({ passation, pole, aujourdhui, passations, onClose, etablissement = null, restantes = [] }) {
  // Nouvelle passation (lot C4) : le service vient de l'heure, et le texte est
  // préparé depuis le service (pertes, relevés hors norme, tâches restantes,
  // réservations du prochain service). La personne relit, corrige, enregistre.
  const [f, setF] = React.useState(() => (passation ? { ...passation } : { pole, jour: aujourdhui, service: serviceDeLHeure(zurichNowMinutes()), contenu: '', important: false }));
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const [brouillon, setBrouillon] = React.useState(passation ? null : { etat: 'chargement' });
  const etabId = etablissement?.id || null;
  // Lot 6b : le brouillon suit le pôle choisi (rubriques et tâches du pôle).
  // Changer de pôle le prépare à nouveau, tant que le texte n'a pas été touché.
  const dernierTexte = React.useRef('');
  React.useEffect(() => {
    if (passation || !etabId) { setBrouillon(null); return undefined; }
    let vivant = true;
    setBrouillon({ etat: 'chargement' });
    preparerPassation({
      etabId, jour: aujourdhui, minutes: zurichNowMinutes(), pole: f.pole,
      tachesRestantes: restantes.filter((t) => !f.pole || t.pole === f.pole).map((t) => t.titre).filter(Boolean),
      avecReservations: isModuleActiveForEtab(etablissement, 'previsions'),
    }).then((b) => {
      if (!vivant) return;
      setF((p) => (p.contenu.trim() && p.contenu !== dernierTexte.current ? p : { ...p, contenu: b.texte }));
      dernierTexte.current = b.texte;
      setBrouillon({ etat: 'pret', sections: b.sections });
    }).catch(() => { if (vivant) setBrouillon(null); });
    return () => { vivant = false; };
  // Préparé à l'ouverture, puis à chaque changement de pôle.
  }, [f.pole]);
  const champ = (k) => (ev) => setF((p) => ({ ...p, [k]: ev.target.value }));
  const enregistrer = async () => {
    setErreur('');
    if (!f.contenu.trim()) { setErreur('Indiquez le texte pour continuer.'); return; }
    setEnCours(true);
    const valeurs = { pole: f.pole, jour: f.jour, service: f.service, contenu: f.contenu.trim(), important: !!f.important };
    const res = passation ? await passations.modifier(passation.id, valeurs) : await passations.inserer(valeurs);
    setEnCours(false);
    if (res.error) { setErreur(res.error); return; }
    if (!passation && brouillon?.etat === 'pret' && brouillon.sections > 0) inscrireGeste(etabId, 'passation_preparee');
    notify(passation ? 'La passation a été modifiée.' : 'La passation a été notée.', 'success');
    onClose();
  };
  return (
    <Fenetre
      id="passation-form"
      titre={passation ? 'Modifier la passation' : 'Nouvelle passation'}
      onClose={onClose}
      largeur={560}
      pied={(
        <>
          <button type="button" style={st.secondaire} onClick={onClose}>Annuler</button>
          <button type="button" data-tuto="passation-enregistrer" style={st.primaire} onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>
        </>
      )}
    >
      <div style={h.grille}>
        <Champ label="Pôle">
          <select style={h.saisie} value={f.pole} onChange={champ('pole')}>
            {POLES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Champ>
        <Champ label="Jour"><input type="date" style={h.saisie} value={f.jour} onChange={champ('jour')} /></Champ>
        <Champ label="Service">
          <select style={h.saisie} value={f.service} onChange={champ('service')}>
            {SERVICES_PASSATION.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Champ>
        {brouillon && (
          <p style={{ gridColumn: '1 / -1', margin: 0, fontSize: 'var(--t2)', lineHeight: 1.45, color: 'var(--text2)' }} aria-live="polite" data-brouillon-passation="">
            {brouillon.etat === 'chargement'
              ? 'Nous préparons le texte depuis le service…'
              : "Texte préparé depuis le service. Relisez-le avant d’enregistrer."}
          </p>
        )}
        <Champ data-tuto="passation-texte" label="À transmettre" large><textarea style={{ ...h.saisie, minHeight: 110 }} value={f.contenu} onChange={champ('contenu')} placeholder="Consignes pour l’équipe suivante" autoFocus /></Champ>
      </div>
      <Case checked={!!f.important} onChange={(ev) => setF((p) => ({ ...p, important: ev.target.checked }))}>Important (en tête, en couleur)</Case>
      {erreur && <div style={h.erreur} role="alert">{erreur}</div>}
    </Fenetre>
  );
}

function TacheForm({ tache, pole, taches, onClose }) {
  const [f, setF] = React.useState(() => (tache ? { ...tache, jourSemaine: tache.jourSemaine || 1, jourMois: tache.jourMois || 1 } : { pole, titre: '', detail: '', recurrence: 'quotidien', jourSemaine: 1, jourMois: 1, heure: '', actif: true, ordre: 0 }));
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const champ = (k) => (ev) => setF((p) => ({ ...p, [k]: ev.target.value }));
  const enregistrer = async () => {
    setErreur('');
    if (!f.titre.trim()) { setErreur('Indiquez le titre pour continuer.'); return; }
    setEnCours(true);
    const valeurs = {
      pole: f.pole, titre: f.titre.trim(), detail: f.detail.trim() || null, recurrence: f.recurrence,
      jour_semaine: f.recurrence === 'hebdomadaire' ? Number(f.jourSemaine) : null, jour_mois: f.recurrence === 'mensuel' ? Number(f.jourMois) : null,
      heure: f.heure || null, actif: !!f.actif, ordre: parseInt(f.ordre, 10) || 0,
    };
    const res = tache ? await taches.modifier(tache.id, valeurs) : await taches.inserer(valeurs);
    setEnCours(false);
    if (res.error) { setErreur(res.error); return; }
    notify(tache ? 'Tâche modifiée.' : 'Tâche créée.', 'success');
    onClose();
  };
  return (
    <Fenetre
      id="tache-form"
      titre={tache ? 'Modifier la tâche récurrente' : 'Nouvelle tâche récurrente'}
      onClose={onClose}
      largeur={560}
      pied={(
        <>
          {tache && <Btn variant="danger" style={{ marginRight: 'auto' }} onClick={async () => { const r = await taches.supprimer(tache.id); if (r.error) setErreur(r.error); else { notify('Tâche supprimée.', 'success'); onClose(); } }}>Supprimer</Btn>}
          <button type="button" style={st.secondaire} onClick={onClose}>Annuler</button>
          <button type="button" style={st.primaire} onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>
        </>
      )}
    >
      <div style={h.grille}>
        <Champ label="Titre" large><input style={h.saisie} value={f.titre} onChange={champ('titre')} placeholder="Contrôle des chariots, clôture de caisse, relevé des températures…" autoFocus /></Champ>
        <Champ label="Pôle">
          <select style={h.saisie} value={f.pole} onChange={champ('pole')}>
            {POLES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Champ>
        <Champ label="Fréquence">
          <select style={h.saisie} value={f.recurrence} onChange={champ('recurrence')}>
            {RECURRENCES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </Champ>
        {f.recurrence === 'hebdomadaire' && (
          <Champ label="Jour de la semaine">
            <select style={h.saisie} value={f.jourSemaine} onChange={champ('jourSemaine')}>
              {JOURS_SEMAINE.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}
            </select>
          </Champ>
        )}
        {f.recurrence === 'mensuel' && <Champ label="Jour du mois"><input type="number" min="1" max="31" inputMode="numeric" style={h.saisie} value={f.jourMois} onChange={champ('jourMois')} /></Champ>}
        <Champ label="Heure"><input type="time" style={h.saisie} value={f.heure} onChange={champ('heure')} /></Champ>
        <Champ label="Ordre"><input type="number" inputMode="numeric" style={h.saisie} value={f.ordre} onChange={champ('ordre')} /></Champ>
        <Champ label="Détail" large><textarea style={{ ...h.saisie, minHeight: 56 }} value={f.detail} onChange={champ('detail')} /></Champ>
      </div>
      <Case checked={!!f.actif} onChange={(ev) => setF((p) => ({ ...p, actif: ev.target.checked }))}>Tâche active</Case>
      {erreur && <div style={h.erreur} role="alert">{erreur}</div>}
    </Fenetre>
  );
}

// ecranReglage : 'recurrentes' quand le module est monté dans la page des
// réglages (SectionTachesRecurrentes.jsx), sur ce seul écran.
export default function Passations({ user, etablissement, ecranReglage = null }) {
  const etabId = etablissement?.id || null;
  const role = user?.role;
  const moi = user?.id || null;
  const peutGerer = peutGererPassations(role);
  const enReglage = ecranReglage === 'recurrentes';
  const aujourdhui = useAujourdhui();

  const passations = usePassations(etabId);
  const lectures = usePassationLectures(etabId);
  const messages = useMessagesCanaux(etabId);
  const taches = useTachesRecurrentes(etabId);
  const faites = useTachesFaites(etabId);
  const equipe = React.useMemo(() => equipeDe(etabId), [etabId]);

  // Les tâches récurrentes se règlent dans la page des réglages (section
  // 'passations_taches') : la tuile y mène, le module y est monté sur ce seul
  // écran (fixe).
  const ecransRepris = ['cahier', 'canaux', 'taches'];
  const { ecran, setEcran, retourAccueil } = useEcranModule('passations', { repris: ecransRepris, fixe: enReglage ? 'recurrentes' : null });
  const [pole, setPole] = React.useState(() => poleDuRole(role) || 'reception');
  const [canal, setCanal] = React.useState(() => poleDuRole(role) || 'tous');
  const [aSupprimer, setASupprimer] = React.useState(null); // le message dont la suppression se confirme
  const [form, setForm] = React.useState(null); // { passation }
  const [tacheForm, setTacheForm] = React.useState(null); // { tache }
  const [texte, setTexte] = React.useState('');
  const [mentions, setMentions] = React.useState([]);
  const [erreur, setErreur] = React.useState('');

  const nonLues = passationsNonLues(passations.rows, lectures.rows, moi, aujourdhui);
  const mesMentions = messages.rows.filter((m) => m.mentions.includes(moi) && m.createdAt && m.createdAt >= `${zurichAjouterJours(aujourdhui, -7)}T00:00:00`);
  const tachesDuJour = taches.rows.filter((t) => tacheDueLe(t, aujourdhui));
  const estFaite = (t) => faites.rows.find((f) => f.tacheId === t.id && f.jour === aujourdhui) || null;
  const restantes = tachesDuJour.filter((t) => !estFaite(t));
  const luePar = (p) => lectures.rows.filter((l) => l.passationId === p.id);
  const estLue = (p) => luePar(p).some((l) => l.userId === moi);

  const cahier = passations.rows
    .filter((p) => p.pole === pole && p.jour >= zurichAjouterJours(aujourdhui, -14))
    .sort((a, b) => b.jour.localeCompare(a.jour) || Number(b.important) - Number(a.important) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const fil = messages.rows.filter((m) => m.canal === canal).slice(0, 200);

  const marquerLue = async (p) => {
    const r = await lectures.inserer({ passation_id: p.id, user_id: moi });
    if (r.error && !/23505|déjà/.test(r.error)) notify(r.error, 'error');
  };
  const cocher = async (t) => {
    const f = estFaite(t);
    const r = f ? await faites.supprimer(f.id) : await faites.inserer({ tache_id: t.id, jour: aujourdhui, fait_par: moi });
    if (r.error) notify(r.error, 'error');
  };
  const envoyer = async () => {
    setErreur('');
    if (!texte.trim()) return;
    const r = await messages.inserer({ canal, contenu: texte.trim(), mentions, created_by: moi });
    if (r.error) { setErreur(r.error); return; }
    setTexte('');
    setMentions([]);
  };
  const supprimerMessage = async (m) => {
    setASupprimer(null);
    const r = await messages.supprimer(m.id);
    if (r.error) notify(r.error, 'error'); else notify('Votre message a été supprimé.', 'success');
  };

  const tuiles = [
    { id: 'cahier', libelle: 'Cahier de passation', Icone: NotebookPen, etat: enNombre(nonLues.length, 'passation à lire', 'passations à lire', 'Vous n’avez aucune passation à lire.'), onClick: () => setEcran('cahier') },
    { id: 'nouvelle', libelle: 'Nouvelle passation', Icone: Plus, onClick: () => setForm({ passation: null }) },
    { id: 'canaux', libelle: 'Canaux', Icone: MessagesSquare, etat: enNombre(mesMentions.length, 'mention cette semaine', 'mentions cette semaine', 'Vous n’avez aucune mention cette semaine.'), onClick: () => setEcran('canaux') },
    { id: 'taches', libelle: 'Tâches du jour', Icone: ListTodo, etat: enNombre(restantes.length, 'tâche à faire', 'tâches à faire', 'Vous n’avez aucune tâche à faire.'), onClick: () => setEcran('taches') },
  ];
  const ongletsPoles = POLES.map((p) => ({ id: p.id, label: p.label }));
  const ongletsCanaux = [CANAL_TOUS, ...POLES].map((p) => ({ id: p.id, label: p.label }));
  const etatLecture = passations.status === 'absent' ? 'Les passations ne sont pas encore activées sur la base de données.'
    : passations.status === 'error' ? 'Nous n’avons pas pu récupérer les passations. Nouvel essai en cours…' : null;

  const lignePassation = (p) => {
    const lue = estLue(p);
    return (
      <article key={p.id} className="hotel-mot" data-passation={p.id}>
        <div className="hotel-mot-tete">
          <div className="hotel-mot-qui">
            <span className="hotel-mot-auteur" data-no-translate>{nomPersonne(p.createdBy)}</span>
            <span style={h.detail}><span data-no-translate>{dateCourte(p.jour)}</span><span>,</span> <span>{libelleDe(SERVICES_PASSATION, p.service)}</span></span>
            {p.important && <Puce ton="danger">Important</Puce>}
            {lue && <Puce ton="success">Lue</Puce>}
            {luePar(p).length > 0 && <span style={h.detail}><span>Lu par</span> <span data-no-translate>{luePar(p).length}</span></span>}
          </div>
          {(p.createdBy === moi || peutGerer) && (
            <BoutonActions
              id={`passation-gerer-${p.id}`} className="picto hotel-mot-suite" ariaLabel="Gérer la passation" titre="Gérer la passation"
              label={<MoreHorizontal size={20} strokeWidth={1.75} aria-hidden="true" />}
              sections={[{ items: [
                { titre: 'Modifier', onClick: () => setForm({ passation: p }) },
                { titre: 'Supprimer', danger: true, onClick: async () => { const r = await passations.supprimer(p.id); if (r.error) notify(r.error, 'error'); else notify('La passation a été supprimée.', 'success'); } },
              ] }]}
            />
          )}
        </div>
        <div className="hotel-mot-texte" data-no-translate>{p.contenu}</div>
        {!lue && p.createdBy !== moi && <div className="hotel-mot-gestes"><Btn variant="success" onClick={() => marquerLue(p)}>Marquer comme lu</Btn></div>}
      </article>
    );
  };

  return (
    <section className="passations" style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0, maxWidth: '100%' }}>
      {!etabId && <Vide>Choisissez un établissement pour continuer.</Vide>}
      {etabId && ecran === ECRAN_ACCUEIL && (
        <PageHotel>
          <div className="pile-tete"><OngletsHotel page="passations" user={user} etablissement={etablissement} /></div>
          {etatLecture && <Vide>{etatLecture}</Vide>}
          {nonLues.length > 0 && (
            <Bloc ton="nuit" titre="À lire" compte={nonLues.length} colonnes data-passations-a-lire="" onOuvrir={() => setEcran('cahier')} libelleOuvrir="Ouvrir le cahier de passation">
              {nonLues.slice(0, 6).map(lignePassation)}
            </Bloc>
          )}
          <AccueilModule tuiles={tuiles} />
        </PageHotel>
      )}
      {etabId && enReglage && peutGerer && (
        <EnTeteSection etat={taches.rows.length > 0 && <><span data-no-translate="">{taches.rows.length}</span> <span>{taches.rows.length > 1 ? 'tâches' : 'tâche'}</span></>} actions={(
          <Btn variant="primary" onClick={() => setTacheForm({ tache: null })}>
            <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
            <span>Nouvelle tâche</span>
          </Btn>
        )} />
      )}
      {etabId && !enReglage && ecran !== ECRAN_ACCUEIL && (
        <EcranTache
          titre={TITRES[ecran] || ''}
          onRetour={retourAccueil}
          actions={ecran === 'cahier' ? (
            <Btn variant="primary" onClick={() => setForm({ passation: null })} style={{ minHeight: 48, padding: '10px 16px', fontSize: 14 }}>
              <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>Nouvelle passation</span>
            </Btn>
          ) : ecran === 'recurrentes' && peutGerer ? (
            <Btn variant="primary" onClick={() => setTacheForm({ tache: null })} style={{ minHeight: 48, padding: '10px 16px', fontSize: 14 }}>
              <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>Nouvelle tâche récurrente</span>
            </Btn>
          ) : null}
        />
      )}

      {etabId && ecran === 'cahier' && (
        <>
          <SegmentedTabs tabs={ongletsPoles} active={pole} onChange={setPole} retourLigne />
          {cahier.length ? <Liste>{cahier.map(lignePassation)}</Liste> : <Vide>Votre pôle n’a laissé aucune note depuis quatorze jours.</Vide>}
        </>
      )}

      {etabId && ecran === 'canaux' && (
        <>
          <SegmentedTabs tabs={ongletsCanaux} active={canal} onChange={setCanal} retourLigne />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <textarea style={{ ...h.saisie, minHeight: 64 }} value={texte} onChange={(ev) => setTexte(ev.target.value)} placeholder="Message pour ce canal…" />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <AtSign size={16} strokeWidth={1.8} aria-hidden="true" style={{ color: 'var(--text2)' }} />
              <select style={{ ...h.saisie, width: 'auto' }} value="" onChange={(ev) => { const id = ev.target.value; if (id && !mentions.includes(id)) setMentions([...mentions, id]); }}>
                <option value="">{'Mentionner quelqu\'un…'}</option>
                {equipe.filter((u) => !mentions.includes(u.id)).map((u) => <option data-no-translate="" key={u.id} value={u.id}>{u.nom}</option>)}
              </select>
              {mentions.map((id) => (
                <Btn key={id} small onClick={() => setMentions(mentions.filter((x) => x !== id))}><span data-no-translate>@{nomPersonne(id)}</span><X size={15} strokeWidth={2} aria-hidden="true" /></Btn>
              ))}
              <span style={{ flex: 1 }} />
              <Btn variant="primary" onClick={envoyer} disabled={!texte.trim()}>Envoyer</Btn>
            </div>
            {erreur && <div style={h.erreur} role="alert">{erreur}</div>}
          </div>
          {!fil.length && <Vide>Vous n’avez aucun message sur ce canal.</Vide>}
          <Liste>
            {fil.map((m) => (
              <article key={m.id} className="hotel-mot" data-message-canal={m.id}>
                <div className="hotel-mot-tete">
                  <div className="hotel-mot-qui">
                    <span className="hotel-mot-auteur" data-no-translate>{nomPersonne(m.createdBy)}</span>
                    <span style={h.detail} data-no-translate>{dateHeureZurich(m.createdAt)}</span>
                    {m.mentions.map((id) => <Puce key={id} ton={id === moi ? 'info' : 'neutre'}><span data-no-translate>@{nomPersonne(id)}</span></Puce>)}
                  </div>
                  {(m.createdBy === moi || peutGerer) && (aSupprimer === m.id ? (
                    <span className="hotel-mot-confirme">
                      <Btn onClick={() => setASupprimer(null)}>Annuler</Btn>
                      <Btn variant="danger" onClick={() => supprimerMessage(m)}>Supprimer</Btn>
                    </span>
                  ) : (
                    <button type="button" className="picto picto--danger hotel-mot-suite" aria-label="Supprimer le message" title="Supprimer le message" onClick={() => setASupprimer(m.id)}>
                      <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  ))}
                </div>
                <div className="hotel-mot-texte" data-no-translate>{m.contenu}</div>
              </article>
            ))}
          </Liste>
        </>
      )}

      {etabId && ecran === 'taches' && (
        <>
          {!tachesDuJour.length && <Vide>Vous n’avez aucune tâche récurrente prévue aujourd’hui.</Vide>}
          <div>{POLES.filter((p) => tachesDuJour.some((t) => t.pole === p.id)).map((p) => (
            <GroupeListe key={p.id} titre={p.label}>
              {tachesDuJour.filter((t) => t.pole === p.id).map((t) => {
                const f = estFaite(t);
                return (
                  <label key={t.id} className="ligne-libre" style={{ ...h.ligne, cursor: 'pointer', justifyContent: 'flex-start' }}>
                    <input type="checkbox" checked={!!f} onChange={() => cocher(t)} style={{ width: 22, height: 22, accentColor: 'var(--accent)', flexShrink: 0 }} />
                    <span style={h.ligneGauche}>
                      <span style={{ ...h.nomHote, textDecoration: f ? 'line-through' : 'none' }} data-no-translate>{t.titre}</span>
                      <span style={h.detail}><span>{libelleRecurrence(t)}</span>{t.heure && <> <span>à</span> <span data-no-translate>{t.heure}</span></>}</span>
                      {t.detail && <span style={h.detail} data-no-translate>{t.detail}</span>}
                      {f && <span style={h.detail}><span>Fait par</span> <span data-no-translate>{nomPersonne(f.faitPar)}</span></span>}
                    </span>
                  </label>
                );
              })}
            </GroupeListe>
          ))}</div>
        </>
      )}

      {etabId && ecran === 'recurrentes' && peutGerer && (
        <>
          {taches.status === 'ready' && !taches.rows.length && <Vide>Vous n’avez aucune tâche récurrente pour l’instant.</Vide>}
          <Liste>
            {taches.rows.map((t) => (
              <button key={t.id} type="button" className="hotel-ligne" style={h.ligne} onClick={() => setTacheForm({ tache: t })} data-tache={t.id}>
                <span style={h.ligneGauche}>
                  <span style={h.nomHote} data-no-translate>{t.titre}</span>
                  <span style={h.detail}><span>{libelleDe(POLES, t.pole)}</span>. <span>{libelleRecurrence(t)}</span>{t.heure && <> <span>à</span> <span data-no-translate>{t.heure}</span></>}</span>
                </span>
                {!t.actif && <Puce ton="neutre">Inactive</Puce>}
              </button>
            ))}
          </Liste>
        </>
      )}

      {form && <PassationForm passation={form.passation} pole={pole} aujourdhui={aujourdhui} passations={passations} etablissement={etablissement} restantes={restantes} onClose={() => setForm(null)} />}
      {tacheForm && <TacheForm tache={tacheForm.tache} pole={pole} taches={taches} onClose={() => setTacheForm(null)} />}
    </section>
  );
}
