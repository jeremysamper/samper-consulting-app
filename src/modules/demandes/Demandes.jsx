import React from 'react';
import { Plus } from 'lucide-react';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { BoutonActions, Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { Btn } from '../../components/ui/index.jsx';
import { LigneRegler } from '../../components/ui/BoutonRegler.jsx';
import { notify } from '../../components/toast/index.js';
import { canManageModule } from '../../data/demoData.js';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import { delaiLisible, echeanceDepuis, trierCourantes } from './demandesCourantes.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { dbService } from '../../services/dbService.js';
import { useDemandeEcran } from '../../services/demandeEcran.js';
import { messageErreur as messageErreurApp } from '../../utils/messageErreur.js';
import PhotoUploader from '../consultant-tools/PhotoUploader.jsx';
import {
  ACTIONS_DEMANDE, CATEGORIES_DEMANDE, POLES, PRIORITES, STATUTS_DEMANDE, dateCourte, dateHeureZurich, demandeATraiter, demandeEnRetard, demandeOuverte, equipeDe,
  libelleDe, nomPersonne, poleDuRole, quandLisible, tonDe, trierChambres, useChambres, useDemandes, useDemandesJournal, useSejours,
} from '../hebergement/hotelData.js';
import { ROLES_VERIFICATION_ETAGES, peutVerifier } from './verification.js';
import { Bloc, Champ, Liste, Puce, Vide, h } from '../hebergement/hotelUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Demandes (branche Hôtel, lot H2) : ce qu'un hôte ou un collègue demande à un
// pôle (réception, étages, technique, cuisine, restaurant, spa, direction).
// L'écran s'ouvre sur le pôle de la personne connectée, les demandes ouvertes
// d'abord, les urgentes et les escaladées en tête, l'échéance dépassée en
// rouge. Un geste par étape : Prendre la demande, Faite, Escalader. La liste « Faites »
// garde sept jours. La recherche porte sur le titre, la chambre et l'hôte :
// c'est l'historique par chambre et par hôte.
//
// Droits : toute l'équipe lit, crée et fait avancer (RLS idem) ; supprimer
// demande la case Modifier de Demandes. Le journal est écrit par déclencheur.
//
// Lot 5 de la refonte (H14) : « Prendre la demande » signe l'acceptation (la base pose
// la personne connectée) ; une demande avec vérification passe « à vérifier »
// à la fin du travail, puis « faite » quand une autre personne l'a vérifiée.
// Elle reste dans « À traiter » jusque-là.
// ─────────────────────────────────────────────────────────────────────────────

const ORDRE_PRIORITE = { urgente: 0, haute: 1, normale: 2, basse: 3 };
const SEPT_JOURS_MS = 7 * 86400000;

function useMaintenant() {
  const [iso, setIso] = React.useState(() => new Date().toISOString());
  React.useEffect(() => {
    const id = setInterval(() => setIso(new Date().toISOString()), 60000);
    return () => clearInterval(id);
  }, []);
  return iso;
}

export default function Demandes({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const role = user?.role;
  const peutSupprimer = canManageModule(role, 'demandes');
  const ctxVerification = {
    userId: user?.id || null,
    gereDemandes: canManageModule(role, 'demandes'),
    gereEtages: canManageModule(role, 'etages') && ROLES_VERIFICATION_ETAGES.includes(role),
  };
  const maintenant = useMaintenant();
  const aujourdhui = zurichToday();

  const demandes = useDemandes(etabId);
  const journal = useDemandesJournal(etabId);
  const chambres = useChambres(etabId);
  const sejours = useSejours(etabId);
  const equipe = React.useMemo(() => equipeDe(etabId), [etabId]);
  // Lot 6b : les demandes courantes de la maison (Réglages, Demandes).
  const { reglages: reglagesDemandes } = useReglagesModule(etabId, 'demandes');

  const [pole, setPole] = React.useState(() => poleDuRole(role) || 'tous');
  const [vue, setVue] = React.useState('a_traiter');
  const [recherche, setRecherche] = React.useState('');
  const [form, setForm] = React.useState(null); // { demande: null | demande }
  const [ficheId, setFicheId] = React.useState(null);
  const servirDemande = React.useCallback((d) => { if (d?.demandeId) setFicheId(d.demandeId); }, []);
  useDemandeEcran('demandes', servirDemande);

  const chambreDe = (id) => chambres.rows.find((c) => c.id === id) || null;
  const hoteDe = (id) => sejours.rows.find((s) => s.id === id)?.nomHote || '';
  const correspond = makeSearchMatcher(recherche);
  const liste = demandes.rows
    .filter((d) => (pole === 'tous' || d.pole === pole))
    .filter((d) => (vue === 'a_traiter' ? demandeATraiter(d) : !demandeATraiter(d) && d.updatedAt && (Date.now() - Date.parse(d.updatedAt)) < SEPT_JOURS_MS))
    .filter((d) => !recherche || correspond(`${d.titre} ${d.detail} ${chambreDe(d.chambreId)?.numero || ''} ${hoteDe(d.sejourId)} ${libelleDe(POLES, d.pole)}`))
    .sort((a, b) => {
      if (vue !== 'a_traiter') return String(b.updatedAt).localeCompare(String(a.updatedAt));
      const ra = demandeEnRetard(a, maintenant) ? 0 : 1;
      const rb = demandeEnRetard(b, maintenant) ? 0 : 1;
      return (ra - rb) || (Number(b.escaladee) - Number(a.escaladee)) || (ORDRE_PRIORITE[a.priorite] - ORDRE_PRIORITE[b.priorite])
        || String(a.createdAt).localeCompare(String(b.createdAt));
    });
  const enRetard = vue === 'a_traiter' ? liste.filter((d) => demandeEnRetard(d, maintenant)) : [];
  const suite = enRetard.length ? liste.filter((d) => !enRetard.includes(d)) : liste;
  const ligne = (dm) => (
    <LigneDemande key={dm.id} demande={dm} chambre={chambreDe(dm.chambreId)} hote={hoteDe(dm.sejourId)} maintenant={maintenant} aujourdhui={aujourdhui} onClick={() => setFicheId(dm.id)} />
  );
  const fiche = ficheId ? demandes.rows.find((d) => d.id === ficheId) || null : null;
  const nbParPole = (p) => demandes.rows.filter((d) => demandeATraiter(d) && (p === 'tous' || d.pole === p)).length;

  const changer = async (d, valeurs, message) => {
    const res = await demandes.modifier(d.id, valeurs);
    if (res.error) notify(res.error, 'error');
    else {
      if (message) notify(message, 'success');
      journal.reload();
    }
    return res;
  };

  // Lot 6b : un pôle sans demande ouverte n'a pas d'onglet, sauf le pôle
  // choisi et celui de la personne (huit onglets avant, dont trois vides).
  const monPole = poleDuRole(role);
  const ongletsPoles = [{ id: 'tous', label: <><span>Tous</span>{nbParPole('tous') ? <><span aria-hidden="true"> </span><span>{nbParPole('tous')}</span></> : null}</> },
    ...POLES.filter((p) => nbParPole(p.id) > 0 || p.id === pole || p.id === monPole)
      .map((p) => ({ id: p.id, label: <><span>{p.label}</span>{nbParPole(p.id) ? <><span aria-hidden="true"> </span><span>{nbParPole(p.id)}</span></> : null}</> }))];

  const etatLecture = demandes.status === 'absent' ? 'Les demandes sont désactivées. Contactez le support pour les activer.'
    : demandes.status === 'error' ? 'Vos demandes sont indisponibles. Nous réessayons…' : null;

  return (
    <section className="demandes" style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, maxWidth: '100%' }}>
      {!etabId && <Vide>Choisissez un établissement pour continuer.</Vide>}
      {etabId && (
        <>
          <div className="module-actions hotel-barre tete-courte">
            <SegmentedTabs size="sm" tabs={[{ id: 'a_traiter', label: 'À traiter' }, { id: 'faites', label: 'Faites et annulées' }]} active={vue} onChange={setVue} />
            <LigneRegler section="demandes" user={user} etablissement={etablissement} className="" style={{ marginLeft: 'auto' }} />
            <Btn variant="primary" data-tuto="demande-nouvelle" onClick={() => setForm({ demande: null })}>
              <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>Nouvelle demande</span>
            </Btn>
          </div>
          <div className="ligne-choix">
            <SegmentedTabs tabs={ongletsPoles} active={pole} onChange={setPole} retourLigne />
            <SearchToggle value={recherche} onChange={setRecherche} placeholder="Titre, chambre, hôte…" />
          </div>
          {etatLecture && <Vide>{etatLecture}</Vide>}
          {demandes.status === 'ready' && !liste.length && (
            <Vide>{vue === 'a_traiter' ? 'Vous n’avez rien à traiter pour ce pôle.' : 'Votre équipe n’a terminé ni annulé de demande ces sept derniers jours.'}</Vide>
          )}
          {/* Ce qui a dépassé son heure, dans le bandeau pétrole ; le reste
              le touche, une bande par demande. */}
          {liste.length > 0 && (
            <div className="hotel-page">
              <div className="pile">
                {enRetard.length > 0 && <Bloc ton="nuit" titre="En retard" compte={enRetard.length} colonnes data-demandes-retard="">{enRetard.map(ligne)}</Bloc>}
                <Liste>{suite.map(ligne)}</Liste>
              </div>
            </div>
          )}
        </>
      )}

      {form && (
        <DemandeForm
          demande={form.demande} chambres={trierChambres(chambres.rows.filter((c) => c.actif))} sejours={sejours.rows} demandes={demandes}
          etabId={etabId} roleParDefaut={poleDuRole(role)} aujourdhui={aujourdhui} user={user} peutRetirerVerification={canManageModule(role, 'demandes')}
          courantes={form.demande ? [] : trierCourantes(reglagesDemandes.categories, poleDuRole(role))}
          onClose={() => setForm(null)}
          onCree={() => journal.reload()}
        />
      )}
      {fiche && !form && (
        <DemandeFiche
          demande={fiche} chambre={chambreDe(fiche.chambreId)} hote={hoteDe(fiche.sejourId)} equipe={equipe} journal={journal} user={user}
          peutSupprimer={peutSupprimer} maintenant={maintenant} verifiable={peutVerifier(fiche, ctxVerification)}
          onModifier={() => setForm({ demande: fiche })}
          onChanger={changer}
          onSupprimer={async () => { const r = await demandes.supprimer(fiche.id); if (r.error) notify(r.error, 'error'); else { notify('Votre demande a été supprimée.', 'success'); setFicheId(null); } }}
          onClose={() => setFicheId(null)}
        />
      )}
    </section>
  );
}

function LigneDemande({ demande: dm, chambre, hote, maintenant, aujourdhui, onClick }) {
  const retard = demandeEnRetard(dm, maintenant);
  // Lot 6b : chaque donnée a son mot (chambre, hôte, « pris par »), et une
  // échéance proche se lit « aujourd'hui 15:00 » au lieu de « 22.11.2026 15:00 ».
  const quand = quandLisible(dm.echeance, aujourdhui);
  return (
    <button type="button" className="hotel-ligne" style={{ flexWrap: 'wrap', gap: '4px 16px' }} onClick={onClick} data-demande={dm.id}>
      <span style={h.ligneGauche}>
        <span style={h.nomHote} data-no-translate>{dm.titre}</span>
        <span style={h.detail}>
          <span>{libelleDe(POLES, dm.pole)}</span>
          {chambre && <>, <span>chambre</span> <span data-no-translate>{chambre.numero}</span></>}
          {hote && <>, <span data-no-translate>{hote}</span></>}
          {dm.categorie && libelleDe(CATEGORIES_DEMANDE, dm.categorie) !== libelleDe(POLES, dm.pole) && <>, <span>{libelleDe(CATEGORIES_DEMANDE, dm.categorie).toLowerCase()}</span></>}
          {dm.assigneeA && <>, <span>pris par</span> <span data-no-translate>{nomPersonne(dm.assigneeA)}</span></>}
          {quand && <>, <span style={retard ? { color: 'var(--danger-text)', fontWeight: 500 } : null}>{retard ? 'en retard depuis' : 'pour'}</span> {quand.jour ? <span>{quand.jour}</span> : <span data-no-translate>{quand.date}</span>} <span data-no-translate>{quand.heure}</span></>}
        </span>
      </span>
      <span style={h.ligneDroite}>
        {dm.escaladee && <Puce ton="danger">Escaladée</Puce>}
        {dm.priorite !== 'normale' && <Puce ton={tonDe(PRIORITES, dm.priorite)}>{libelleDe(PRIORITES, dm.priorite)}</Puce>}
        {dm.parQr && <Puce>Par QR</Puce>}
        <Puce ton={tonDe(STATUTS_DEMANDE, dm.statut)}>{libelleDe(STATUTS_DEMANDE, dm.statut)}</Puce>
      </span>
    </button>
  );
}

// « 2026-10-28T14:00 » local Zurich pour un champ datetime-local, depuis un ISO UTC.
function versLocal(iso) {
  if (!iso) return '';
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const v = (t) => parts.find((p) => p.type === t)?.value;
  return `${v('year')}-${v('month')}-${v('day')}T${v('hour')}:${v('minute')}`;
}
// L'inverse : une heure saisie à Zurich devient un ISO UTC (décalage lu sur la date même).
function versIso(local) {
  if (!local) return null;
  const [date, heure] = local.split('T');
  const [y, m, j] = date.split('-').map(Number);
  const [hh, mm] = heure.split(':').map(Number);
  const utcDevine = Date.UTC(y, m - 1, j, hh, mm);
  const zurich = new Date(new Date(utcDevine).toLocaleString('en-US', { timeZone: 'Europe/Zurich' }));
  const decalage = zurich.getTime() - new Date(new Date(utcDevine).toLocaleString('en-US', { timeZone: 'UTC' })).getTime();
  return new Date(utcDevine - decalage).toISOString();
}

function DemandeForm({ demande, chambres, sejours, demandes, etabId, roleParDefaut, aujourdhui, user, courantes = [], peutRetirerVerification = false, onClose, onCree }) {
  const [f, setF] = React.useState(() => demande
    ? { ...demande, chambreId: demande.chambreId || '', sejourId: demande.sejourId || '', echeanceLocale: versLocal(demande.echeance), categorie: demande.categorie || '' }
    : { titre: '', detail: '', origine: 'hote', pole: roleParDefaut && roleParDefaut !== 'reception' ? 'reception' : 'etages', priorite: 'normale', chambreId: '', sejourId: '', echeanceLocale: '', photoUrl: null, categorie: '', verificationRequise: false });
  // H14 : la vérification ne change plus sur une demande finie, et ne se
  // retire qu'avec le droit Modifier des Demandes.
  const verificationFigee = Boolean(demande && (demande.statut === 'a_verifier' || demande.statut === 'faite'));
  const verificationVerrouillee = verificationFigee || Boolean(demande?.verificationRequise && !peutRetirerVerification);
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const champ = (k) => (ev) => setF((p) => ({ ...p, [k]: ev.target.value }));
  // Lot 6b : un toucher sur une demande courante remplit la demande, son pôle,
  // sa priorité et son échéance (maintenant plus le délai de la maison).
  const [courante, setCourante] = React.useState('');
  const choisirCourante = (c) => {
    setCourante(c.libelle);
    const echeance = echeanceDepuis(c.delai_minutes);
    setF((p) => ({ ...p, titre: c.libelle, pole: c.pole, priorite: c.priorite, echeanceLocale: echeance ? versLocal(echeance) : '' }));
  };
  const sejoursDeLaChambre = f.chambreId
    ? sejours.filter((s) => s.chambreId === f.chambreId && (s.statut === 'prevu' || s.statut === 'en_maison' || s.depart >= aujourdhui)).slice(0, 20)
    : [];

  const enregistrer = async () => {
    setErreur('');
    if (!f.titre.trim()) { setErreur('Décrivez en quelques mots ce dont vous avez besoin.'); return; }
    setEnCours(true);
    const valeurs = {
      titre: f.titre.trim(), detail: f.detail.trim() || null, origine: f.origine, pole: f.pole, priorite: f.priorite,
      chambre_id: f.chambreId || null, sejour_id: f.sejourId || null, echeance: versIso(f.echeanceLocale), photo_url: f.photoUrl || null,
      categorie: f.categorie || null,
      ...(verificationVerrouillee ? null : { verification_requise: f.verificationRequise === true }),
    };
    const res = demande ? await demandes.modifier(demande.id, valeurs) : await demandes.inserer({ ...valeurs, cree_par: user?.id || null });
    setEnCours(false);
    if (res.error) { setErreur(res.error); return; }
    notify(demande ? 'Votre demande a été modifiée.' : 'Votre demande a été envoyée au pôle concerné.', 'success');
    onCree?.();
    onClose();
  };

  const televerser = async (file) => {
    try {
      const bridge = dbService.getDb();
      const { url } = await bridge.uploadRecettePhoto({ etabId, type: 'demande', id: demande?.id || `nouvelle-${Date.now()}`, file });
      setF((p) => ({ ...p, photoUrl: url }));
    } catch (err) {
      notify(`Nous n’avons pas pu envoyer votre photo. ${messageErreurApp(err, 'demandes')}`, 'error');
    }
  };

  return (
    <Fenetre
      id="demande-form"
      titre={demande ? 'Modifier la demande' : 'Nouvelle demande'}
      onClose={onClose}
      largeur={560}
      pied={(
        <>
          <button type="button" style={st.secondaire} onClick={onClose}>Annuler</button>
          <button type="button" data-tuto="demande-envoyer" style={st.primaire} onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : demande ? 'Enregistrer' : 'Envoyer'}</button>
        </>
      )}
    >
      {courantes.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={h.sousTitre}>Demandes courantes</div>
          <div className="segmented-tabs segmented-tabs--retour" role="group" aria-label="Demandes courantes" style={{ maxWidth: '100%' }}>
            {courantes.map((c) => (
              <button
                key={c.libelle}
                type="button"
                className={`segmented-tab${courante === c.libelle ? ' is-active' : ''}`}
                aria-pressed={courante === c.libelle}
                onClick={() => choisirCourante(c)}
              >
                <span data-no-translate>{c.libelle}</span>
              </button>
            ))}
          </div>
          {courante && (() => {
            const c = courantes.find((x) => x.libelle === courante);
            return c ? (
              <div style={h.detail}>
                <span>{libelleDe(POLES, c.pole)}</span>, <span>{libelleDe(PRIORITES, c.priorite).toLowerCase()}</span>
                {c.delai_minutes ? <>, <span>à faire dans</span> <span data-no-translate>{delaiLisible(c.delai_minutes)}</span></> : null}.
                {' '}<span>Choisissez la chambre, puis envoyez votre demande.</span>
              </div>
            ) : null;
          })()}
        </div>
      )}
      <div style={h.grille}>
        <Champ label="Demande" large>
          <input style={h.saisie} value={f.titre} onChange={(ev) => { setCourante(''); champ('titre')(ev); }} autoFocus={!courantes.length} placeholder="Oreiller en plus, douche qui fuit…" />
        </Champ>
        <Champ label="Pour quel pôle">
          <select style={h.saisie} value={f.pole} onChange={champ('pole')}>
            {POLES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Champ>
        <Champ label="Demandeur">
          <select style={h.saisie} value={f.origine} onChange={champ('origine')}>
            <option value="hote">Hôte</option>
            <option value="collegue">Collègue</option>
          </select>
        </Champ>
        <Champ label="Priorité">
          <select style={h.saisie} value={f.priorite} onChange={champ('priorite')}>
            {PRIORITES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Champ>
        <Champ label="Pour quand">
          <input type="datetime-local" style={h.saisie} value={f.echeanceLocale} onChange={champ('echeanceLocale')} />
        </Champ>
        <Champ data-tuto="demande-chambre" label="Chambre">
          <select style={h.saisie} value={f.chambreId} onChange={(ev) => setF((p) => ({ ...p, chambreId: ev.target.value, sejourId: '' }))}>
            <option value="">Sans chambre</option>
            {chambres.map((c) => <option key={c.id} value={c.id}>{c.numero}</option>)}
          </select>
        </Champ>
        <Champ label="Séjour">
          <select style={h.saisie} value={f.sejourId} onChange={champ('sejourId')} disabled={!f.chambreId}>
            <option value="">Aucun séjour</option>
            {sejoursDeLaChambre.map((s) => <option data-no-translate="" key={s.id} value={s.id}>{s.nomHote} ({dateCourte(s.arrivee)})</option>)}
          </select>
        </Champ>
        <Champ label="Catégorie">
          <select style={h.saisie} value={f.categorie} onChange={champ('categorie')}>
            <option value="">Sans catégorie</option>
            {CATEGORIES_DEMANDE.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Champ>
        <Champ label="Détail" large>
          <textarea style={{ ...h.saisie, minHeight: 64 }} value={f.detail} onChange={champ('detail')} />
        </Champ>
        <label style={{ ...st.option, gridColumn: '1 / -1' }}>
          <input type="checkbox" style={st.radio} checked={f.verificationRequise === true} disabled={verificationVerrouillee}
            onChange={(ev) => setF((p) => ({ ...p, verificationRequise: ev.target.checked }))} />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={st.optionTitre}>Vérifier une fois faite</span>
            <span style={st.optionDetail}>Une autre personne vérifiera le travail avant la clôture.</span>
          </span>
        </label>
        <Champ label="Photo" large>
          <PhotoUploader photoUrl={f.photoUrl} size={72} onUpload={televerser} onRemove={() => setF((p) => ({ ...p, photoUrl: null }))} />
        </Champ>
      </div>
      {erreur && <div style={h.erreur} role="alert">{erreur}</div>}
    </Fenetre>
  );
}

function DemandeFiche({ demande: dm, chambre, hote, equipe, journal, user, peutSupprimer, maintenant, verifiable = false, onModifier, onChanger, onSupprimer, onClose }) {
  const [enCours, setEnCours] = React.useState('');
  const lignes = journal.rows.filter((l) => l.demandeId === dm.id);
  const retard = demandeEnRetard(dm, maintenant);
  const lancer = async (nom, valeurs, message, fermer = false) => {
    setEnCours(nom);
    const res = await onChanger(dm, valeurs, message);
    setEnCours('');
    if (!res?.error && fermer) onClose();
  };
  const detailJournal = (l) => {
    if (l.action === 'statut') return libelleDe(STATUTS_DEMANDE, l.detail);
    if (l.action === 'assignation' || l.action === 'acceptee') return l.detail ? nomPersonne(l.detail) : 'personne';
    if (l.action === 'escalade') return '';
    if (l.action === 'echeance') return l.detail ? dateHeureZurich(l.detail) : 'aucune';
    if (l.action === 'pole' || l.action === 'creee') return libelleDe(POLES, l.detail);
    return l.detail || '';
  };
  const motJournal = (l) => (l.action === 'escalade'
    ? (l.detail === 'oui' ? 'Escaladée' : 'Escalade retirée')
    : ACTIONS_DEMANDE[l.action] || l.action);
  return (
    <Fenetre
      id="demande-fiche"
      titre={<span data-no-translate>{dm.titre}</span>}
      sousTitre={<><span>{libelleDe(POLES, dm.pole)}</span>{dm.origine === 'hote' ? <> <span>(demande d’un hôte)</span></> : <> <span>(demande d’un collègue)</span></>}</>}
      onClose={onClose}
      largeur={560}
      pied={(
        <>
          <BoutonActions
            id="demande-gerer" label="Gérer" titre="Gérer la demande" sousTitre={<span data-no-translate="">{dm.titre}</span>} style={{ ...st.secondaire, marginRight: 'auto' }} disabled={!!enCours}
            sections={[{
              items: [
                { titre: 'Modifier', detail: 'Titre, détail, pôle et échéance', onClick: onModifier },
                demandeOuverte(dm) && !dm.escaladee && { titre: 'Escalader', detail: 'En tête de liste, en rouge', onClick: () => lancer('escalader', { escaladee: true }, 'Demande escaladée.') },
                demandeOuverte(dm) && { titre: 'Annuler la demande', detail: 'Gardée dans l’historique', onClick: () => lancer('annuler', { statut: 'annulee' }, 'Votre demande a été annulée.', true) },
                peutSupprimer && { titre: 'Supprimer la demande', detail: 'Supprimée de la liste et de l’historique', danger: true, onClick: onSupprimer },
              ],
            }]}
          />
          {demandeOuverte(dm) && (
            <button type="button" style={dm.statut === 'ouverte' ? st.secondaire : st.primaire} onClick={() => lancer('faire', { statut: 'faite' }, dm.verificationRequise ? 'Vous avez terminé l’intervention. Il reste à vérifier la demande.' : 'Vous avez marqué la demande comme faite.', true)} disabled={!!enCours}>
              {dm.verificationRequise ? 'Travail fait' : 'Faite'}
            </button>
          )}
          {dm.statut === 'ouverte' && (
            <button type="button" style={st.primaire} onClick={() => lancer('prendre', { statut: 'en_cours', assignee_a: user?.id || null, acceptee_par: user?.id || null }, 'Vous avez pris cette demande en charge.')} disabled={!!enCours}>Prendre la demande</button>
          )}
          {verifiable && (
            <button type="button" style={st.secondaire} onClick={() => lancer('reprendre', { statut: 'en_cours' }, 'Cette demande nécessite une nouvelle intervention.')} disabled={!!enCours}>À reprendre</button>
          )}
          {verifiable && (
            <button type="button" style={st.primaire} onClick={() => lancer('verifier', { statut: 'faite' }, 'La demande a été vérifiée et clôturée.', true)} disabled={!!enCours}>Vérifiée</button>
          )}
          {!demandeATraiter(dm) && (
            <button type="button" style={st.secondaire} onClick={() => lancer('rouvrir', { statut: 'ouverte' }, 'Votre demande a été rouverte.')} disabled={!!enCours}>Rouvrir</button>
          )}
        </>
      )}
    >
      <div style={{ display: 'flex', gap: '4px 16px', flexWrap: 'wrap', alignItems: 'center' }}>
        <Puce ton={tonDe(STATUTS_DEMANDE, dm.statut)}>{libelleDe(STATUTS_DEMANDE, dm.statut)}</Puce>
        <Puce ton={tonDe(PRIORITES, dm.priorite)}>{libelleDe(PRIORITES, dm.priorite)}</Puce>
        {dm.escaladee && <Puce ton="danger">Escaladée</Puce>}
        {retard && <Puce ton="danger">En retard</Puce>}
        {dm.verificationRequise && dm.statut !== 'a_verifier' && dm.statut !== 'faite' && <Puce>Vérification demandée</Puce>}
      </div>
      {dm.statut === 'a_verifier' && !verifiable && (
        <div style={h.detail}>{dm.faitePar && dm.faitePar === user?.id
          ? 'Demandez à une autre personne de vérifier l’intervention.'
          : 'La personne qui a créé la demande ou la réception peut la vérifier.'}</div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {chambre && <Ligne label="Chambre"><span data-no-translate>{chambre.numero}</span></Ligne>}
        {hote && <Ligne label="Hôte"><span data-no-translate>{hote}</span></Ligne>}
        {dm.echeance && <Ligne label="Échéance"><span data-no-translate>{dateHeureZurich(dm.echeance)}</span></Ligne>}
        {dm.detail && <Ligne label="Détail"><span data-no-translate>{dm.detail}</span></Ligne>}
        {/* Seule une URL https (le bucket de l'app) devient un lien : jamais un
            texte saisi, la base l'impose aussi (demandes_photo_url_https). */}
        {dm.photoUrl && /^https:\/\//.test(dm.photoUrl) && <Ligne label="Photo"><a href={dm.photoUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>Voir la photo</a></Ligne>}
        <Ligne label="Demandé par">{dm.parQr ? <span>L’hôte, par le QR de la chambre</span> : <span data-no-translate>{nomPersonne(dm.creePar) || 'Système'}</span>} <span data-no-translate>{dateHeureZurich(dm.createdAt)}</span></Ligne>
        {dm.categorie && <Ligne label="Catégorie"><span>{libelleDe(CATEGORIES_DEMANDE, dm.categorie)}</span></Ligne>}
        {dm.accepteePar && <Ligne label="Acceptée par"><span data-no-translate>{nomPersonne(dm.accepteePar)}</span> <span data-no-translate>{dateHeureZurich(dm.accepteeAt)}</span></Ligne>}
        {dm.faitePar && <Ligne label="Faite par"><span data-no-translate>{nomPersonne(dm.faitePar)}</span> <span data-no-translate>{dateHeureZurich(dm.faiteAt)}</span></Ligne>}
        {dm.verifieePar && <Ligne label="Vérifiée par"><span data-no-translate>{nomPersonne(dm.verifieePar)}</span> <span data-no-translate>{dateHeureZurich(dm.verifieeAt)}</span></Ligne>}
      </div>
      {demandeOuverte(dm) && (
        <Champ label="Chargée de la demande">
          <select style={h.saisie} value={dm.assigneeA || ''} onChange={(ev) => lancer('attribuer', { assignee_a: ev.target.value || null }, ev.target.value ? 'Votre demande a été attribuée.' : 'L’attribution a été retirée.')} disabled={!!enCours}>
            <option value="">Personne</option>
            {equipe.map((p) => <option data-no-translate="" key={p.id} value={p.id}>{p.nom}</option>)}
            {dm.assigneeA && !equipe.some((p) => p.id === dm.assigneeA) && <option data-no-translate="" value={dm.assigneeA}>{nomPersonne(dm.assigneeA)}</option>}
          </select>
        </Champ>
      )}
      <div>
        <div style={h.sousTitre}>Historique</div>
        {!lignes.length && <div style={h.detail}>Rien pour l’instant.</div>}
        {lignes.map((l) => (
          <div key={l.id} style={d.ligneJournal}>
            <span style={{ ...h.detail, fontVariantNumeric: 'tabular-nums' }} data-no-translate>{dateHeureZurich(l.at)}</span>
            <span style={{ fontSize: 13, color: 'var(--text)' }}><span>{motJournal(l)}</span> <span data-no-translate>{detailJournal(l)}</span></span>
            <span style={h.detail}>{l.par ? <span data-no-translate>{nomPersonne(l.par)}</span> : <span>{dm.parQr && l.action === 'creee' ? 'Hôte' : 'Système'}</span>}</span>
          </div>
        ))}
      </div>
    </Fenetre>
  );
}

function Ligne({ label, children }) {
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'baseline', flexWrap: 'wrap' }}>
      <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text2)', flex: '0 0 130px' }}>{label}</span>
      <span style={{ fontSize: 14, color: 'var(--text)', flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' }}>{children}</span>
    </div>
  );
}

const d = {
  ligneJournal: { display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', padding: '6px 0', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)' },
};
