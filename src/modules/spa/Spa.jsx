import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, UserPlus } from 'lucide-react';
import { Btn, SegmentedTabs } from '../../components/ui/index.jsx';
import { BandeCouleurs, CarteCouleur } from '../../components/ui/Couleurs.jsx';
import { notify } from '../../components/toast/index.js';
import { canManageModule } from '../../data/demoData.js';
import { confirmationEffacement, effacerPersonne, exporterPersonne, telechargerExport } from '../../services/personneService.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { jourAbrege, zurichAjouterJours, zurichNowMinutes, zurichToday } from '../../utils/zurichTime.js';
import AgendaSpa from './AgendaSpa.jsx';
import BonForm from './BonForm.jsx';
import BonsSpa from './BonsSpa.jsx';
import ClientFiche from './ClientFiche.jsx';
import ClientForm from './ClientForm.jsx';
import ClientsSpa from './ClientsSpa.jsx';
import MailingSpa from './MailingSpa.jsx';
import RendezVousDetail from './RendezVousDetail.jsx';
import ReservationForm from './ReservationForm.jsx';
import SeanceForm from './SeanceForm.jsx';
import SoinsSpa from './SoinsSpa.jsx';
import {
  appelerMailer, clientVersDB, mapBon, mapClient, mapReservation, mapSeance, mapSoin,
  plancherReservations, reservationVersDB, seanceVersDB, useSpaParametres, useSpaTable,
} from './spaData.js';
import { Encart, dateLongue, dureeLisible, heureFin, jourComplet, minutes, nomClient, prochainAnniversaire } from './spaUi.jsx';
import { ACTIF_SPA, minutesSpa } from './serieSpa.js';
import { estDirectionSpa } from './gardesSpa.js';

// ─────────────────────────────────────────────────────────────────────────────
// SPA - réservations, fiches clients et suivi des séances, bons cadeaux,
// e-mails d'anniversaire et d'actualités.
//
// Le module suit la direction de l'app depuis le 23.12.2026 : une barre
// (onglets, « Nouveau client », « Réserver un soin »), puis l'écran de
// l'onglet. L'agenda s'ouvre sur la rangée de couleur de la semaine et du jour,
// et sur les demandes du site quand il y en a.
//
// Module « à activer » (moduleConfig.optInModuleKeys) : il n'apparaît que dans
// les établissements où le consultant l'a coché dans Paramètres.
//
// Droits :
//   • toute l'équipe ayant le module lit l'agenda et les fiches, prend les
//     rendez-vous et rédige les comptes rendus (droit « gérer » du module,
//     ouvert à tous les rôles par défaut) ;
//   • carte des soins et bons offerts : direction et réception (RLS) ;
//   • suppression d'une fiche (droit à l'effacement) : consultant et patron ;
//   • e-mails (anniversaires, actualités, historique) : consultant et patron.
// ─────────────────────────────────────────────────────────────────────────────

const ROLES_CATALOGUE = ['consultant', 'patron', 'hote'];

// Heure de Zurich, relue chaque minute (prochain soin, ligne « maintenant »).
function useMaintenant() {
  const [m, setM] = useState(() => zurichNowMinutes());
  useEffect(() => {
    const id = setInterval(() => setM(zurichNowMinutes()), 60000);
    return () => clearInterval(id);
  }, []);
  return m;
}

export default function Spa({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const role = user?.role;
  const peutGerer = canManageModule(role, 'spa');
  const direction = estDirectionSpa(role);
  const peutCatalogue = ROLES_CATALOGUE.includes(role);
  const aujourdhui = zurichToday();
  const maintenant = useMaintenant();
  const mobile = useIsMobile();

  const [onglet, setOnglet] = useState('agenda');
  const [filtreClients, setFiltreClients] = useState('tous');
  const [date, setDate] = useState(aujourdhui);
  const [depuis, setDepuis] = useState(plancherReservations);

  const [ficheId, setFicheId] = useState(null);
  const [clientForm, setClientForm] = useState(null); // { client? }
  const [rdvForm, setRdvForm] = useState(null); // { reservation?, date?, heure?, praticien?, clientInitial? }
  const [rdvOuvertId, setRdvOuvertId] = useState(null);
  const [finSeance, setFinSeance] = useState(null); // reservation
  const [bonPour, setBonPour] = useState(null); // client

  const clients = useSpaTable('spa_clients', etabId, { map: mapClient, limit: 10000 });
  const soins = useSpaTable('spa_soins', etabId, { map: mapSoin });
  const reservations = useSpaTable('spa_reservations', etabId, {
    map: mapReservation, filtres: [['date_rdv', 'gte', depuis]], cle: depuis, order: [['date_rdv', true]], limit: 10000,
  });
  const seances = useSpaTable('spa_seances', etabId, { map: mapSeance, limit: 10000 });
  const bons = useSpaTable('spa_bons', etabId, { map: mapBon, order: [['created_at', false]], limit: 3000 });
  const { parametres } = useSpaParametres(etabId);

  // L'agenda remonte avant la fenêtre chargée : on l'élargit.
  useEffect(() => { if (date < depuis) setDepuis(date); }, [date, depuis]);

  const clientsParId = useMemo(() => new Map(clients.rows.map((c) => [c.id, c])), [clients.rows]);

  // Par client : nombre de séances, dernière visite, soin le plus reçu.
  const statsClients = useMemo(() => {
    const m = new Map();
    for (const s of seances.rows) {
      const e = m.get(s.clientId) || { nb: 0, derniere: '', soins: new Map() };
      e.nb += 1;
      if (s.dateSeance > e.derniere) e.derniere = s.dateSeance;
      if (s.soin) e.soins.set(s.soin, (e.soins.get(s.soin) || 0) + 1);
      m.set(s.clientId, e);
    }
    for (const e of m.values()) {
      e.soinPrefere = [...e.soins.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    }
    return m;
  }, [seances.rows]);

  const seanceParRdv = useMemo(
    () => new Map(seances.rows.filter((s) => s.reservationId).map((s) => [s.reservationId, s])),
    [seances.rows]
  );
  const praticiens = useMemo(
    () => [...new Set([...reservations.rows.map((r) => r.praticien), ...seances.rows.map((s) => s.praticien)].filter(Boolean))].sort(),
    [reservations.rows, seances.rows]
  );
  const cabines = useMemo(() => [...new Set(reservations.rows.map((r) => r.cabine).filter(Boolean))].sort(), [reservations.rows]);

  // ── La journée et les sept prochains jours ──
  const semaine = useMemo(() => Array.from({ length: 7 }, (_, i) => zurichAjouterJours(aujourdhui, i)), [aujourdhui]);
  const journee = useMemo(() => {
    const actifs = reservations.rows.filter((r) => ACTIF_SPA(r) && r.dateRdv >= aujourdhui && r.dateRdv <= semaine[6]);
    const duJour = actifs.filter((r) => r.dateRdv === aujourdhui).sort((a, b) => a.heureDebut.localeCompare(b.heureDebut));
    // Fini : le compte rendu est fait, ou l'heure de fin est passée.
    const fini = (r) => r.statut === 'terminee' || minutes(r.heureDebut) + r.dureeMin <= maintenant;
    const aConfirmer = duJour.filter((r) => r.statut === 'demande').length;
    const finis = duJour.filter((r) => r.statut !== 'demande' && fini(r)).length;
    return {
      parJour: semaine.map((d) => actifs.filter((r) => r.dateRdv === d).length),
      total: actifs.length,
      duJour,
      suite: duJour.filter((r) => !fini(r)),
      aConfirmer,
      finis,
      aVenir: duJour.length - aConfirmer - finis,
      minutes: minutesSpa(duJour),
    };
  }, [reservations.rows, semaine, aujourdhui, maintenant]);
  const anniversaires = useMemo(() => clients.rows.filter((c) => {
    if (c.archive) return false;
    const a = prochainAnniversaire(c.dateNaissance, aujourdhui);
    return a && a.jours <= 7;
  }).length, [clients.rows, aujourdhui]);
  const bonsValables = useMemo(
    () => bons.rows.filter((b) => !b.utiliseAt && (!b.valableJusqu || b.valableJusqu >= aujourdhui)).length,
    [bons.rows, aujourdhui]
  );

  // Demandes venues du site, à confirmer (aujourd'hui et après).
  const demandes = useMemo(
    () => reservations.rows
      .filter((r) => r.statut === 'demande' && r.dateRdv >= aujourdhui)
      .sort((a, b) => (a.dateRdv + a.heureDebut).localeCompare(b.dateRdv + b.heureDebut)),
    [reservations.rows, aujourdhui]
  );

  const fiche = ficheId ? clientsParId.get(ficheId) || null : null;
  const rdvOuvert = rdvOuvertId ? reservations.rows.find((r) => r.id === rdvOuvertId) || null : null;
  const absent = [clients, soins, reservations].some((t) => t.status === 'absent');

  // ── Clients ──
  const sauverClient = useCallback(async (form) => {
    const cible = clientForm?.client;
    return cible ? clients.modifier(cible.id, clientVersDB(form)) : clients.inserer(clientVersDB(form));
  }, [clientForm, clients]);

  const creerClientRapide = useCallback((c) => clients.inserer(clientVersDB(c)), [clients]);

  async function archiver(client, archive) {
    const { error } = await clients.modifier(client.id, { archive });
    if (error) { notify(error, 'error'); return; }
    notify(archive ? 'Fiche archivée : elle reste dans le filtre « Archivés ».' : 'La fiche a été réactivée.', 'success');
  }

  async function supprimerClient(client) {
    const ok = window.confirm(
      `Effacer définitivement la fiche de ${nomClient(client)} à sa demande ?\n\n`
      + 'Les rendez-vous, comptes rendus, bons cadeaux et e-mails envoyés seront aussi supprimés. '
      + 'Pour les conserver, choisissez « Archiver ».'
    );
    if (!ok) return;
    const { error } = await clients.supprimer(client.id);
    if (error) { notify(error, 'error'); return; }
    notify('La fiche client a été supprimée.', 'success');
    setFicheId(null);
    reservations.reload();
    seances.reload();
    bons.reload();
  }

  // Export des données du client (droit d'accès, lot SI3) : un JSON téléchargé.
  async function exporterClient(client) {
    const { data, error } = await exporterPersonne('spa', client.id);
    if (error) { notify(error, 'error'); return; }
    telechargerExport(data, 'spa');
    notify('Export téléchargé : fiche, rendez-vous, séances, bons et envois.', 'success');
  }

  // Effacement anonymisant (droit à l'effacement, lot SI3) : la fiche reste,
  // le nom devient « Client effacé », contact, notes et santé sont vidés.
  async function effacerClient(client) {
    if (!window.confirm(confirmationEffacement(nomClient(client)))) return;
    const { error } = await effacerPersonne('spa', client.id);
    if (error) { notify(error, 'error'); return; }
    notify('Données effacées : la fiche est anonymisée et archivée.', 'success');
    setFicheId(null);
    clients.reload();
    reservations.reload();
    seances.reload();
    bons.reload();
  }

  // ── Rendez-vous ──
  async function sauverRdv(form) {
    const cible = rdvForm?.reservation;
    if (cible) return reservations.modifier(cible.id, reservationVersDB(form));
    const res = await reservations.inserer({ ...reservationVersDB(form), statut: 'prevue' });
    if (!res.error && form.dateRdv) setDate(form.dateRdv);
    return res;
  }

  // Demande venue du site : on la confirme ou on la refuse, puis le client en
  // est prévenu par e-mail (si l'envoi est branché).
  async function traiterDemande(r, evenement) {
    const client = clientsParId.get(r.clientId);
    if (evenement === 'refus' && !window.confirm(`Voulez-vous refuser la demande de ${nomClient(client)} pour le ${dateLongue(r.dateRdv)} à ${r.heureDebut} ?

Le client sera prévenu par e-mail.`)) return;
    const statut = evenement === 'confirmation' ? 'confirmee' : 'annulee';
    const { error } = await reservations.modifier(r.id, { statut });
    if (error) { notify(error, 'error'); return; }
    const { data } = await appelerMailer('rdv_statut', { etablissementId: etabId, reservationId: r.id, evenement });
    const base = evenement === 'confirmation' ? 'Rendez-vous confirmé.' : 'Votre demande a été refusée.';
    if (data?.envoye) notify(`${base} Le client a reçu un e-mail.`, 'success');
    else if (data?.raison === 'non_configure') notify(`${base} Messagerie non connectée. Aucun e-mail envoyé. Pensez à prévenir le client.`, 'warning');
    else notify(`${base} Nous n’avons pas pu envoyer l’e-mail au client : pensez à le prévenir.`, 'warning');
    setRdvOuvertId(null);
  }

  async function changerStatut(r, statut) {
    if (statut === 'annulee' && !window.confirm(`Voulez-vous annuler le rendez-vous de ${nomClient(clientsParId.get(r.clientId))} le ${dateLongue(r.dateRdv)} à ${r.heureDebut} ?`)) return;
    const { error } = await reservations.modifier(r.id, { statut });
    if (error) { notify(error, 'error'); return; }
    const messages = {
      confirmee: 'Rendez-vous confirmé.', annulee: 'Rendez-vous annulé.', absent: 'Client noté absent.', prevue: 'Rendez-vous rétabli.',
    };
    if (messages[statut]) notify(messages[statut], 'success');
    if (statut === 'annulee' || statut === 'absent') setRdvOuvertId(null);
  }

  // Compte rendu de fin de séance : un par rendez-vous (index unique), puis le
  // rendez-vous passe à « terminé ».
  async function sauverFinSeance(s) {
    const existante = seanceParRdv.get(finSeance.id);
    const res = existante
      ? await seances.modifier(existante.id, seanceVersDB(s))
      : await seances.inserer(seanceVersDB(s));
    if (res.error) return res;
    if (finSeance.statut !== 'terminee') {
      const { error } = await reservations.modifier(finSeance.id, { statut: 'terminee' });
      if (error) return { error: `Compte rendu enregistré, mais le rendez-vous n’a pas pu passer à « terminé » : ${error}` };
    }
    setRdvOuvertId(null);
    return res;
  }

  const reserver = (extra = {}) => setRdvForm({ date: onglet === 'agenda' ? date : aujourdhui, ...extra });

  if (!etabId) return <Encart ton="alerte">Choisissez un établissement pour continuer.</Encart>;

  const onglets = [
    { id: 'agenda', label: 'Agenda' },
    { id: 'clients', label: 'Clients' },
    { id: 'bons', label: 'Bons cadeaux' },
    { id: 'soins', label: 'Carte des soins' },
    // La réservation en ligne et les réglages des e-mails s'ouvrent par la page
    // des réglages seule (sections 'spa_en_ligne' et 'spa_emails').
    ...(direction ? [{ id: 'emails', label: 'E-mails' }] : []),
  ];

  const nomDe = (r) => <span data-no-translate>{nomClient(clientsParId.get(r.clientId))}</span>;
  const reperes = (anniversaires > 0 || bonsValables > 0) && (
    <div className="spa-reperes">
      {anniversaires > 0 && (
        <button type="button" onClick={() => { setFiltreClients('anniversaires'); setOnglet('clients'); }}>
          <span data-no-translate>{anniversaires}</span> <span>{anniversaires > 1 ? 'anniversaires cette semaine' : 'anniversaire cette semaine'}</span>
        </button>
      )}
      {bonsValables > 0 && (
        <button type="button" onClick={() => setOnglet('bons')}>
          <span data-no-translate>{bonsValables}</span> <span>{bonsValables > 1 ? 'bons valables' : 'bon valable'}</span>
        </button>
      )}
    </div>
  );
  const pluriel = (n, un, des) => (n > 1 ? des : un);

  return (
    <section className="spa-page">
      <div className="pile">
        <div className="pile-tete spa-tete">
          <SegmentedTabs tabs={onglets} active={onglet} onChange={setOnglet} titre="Spa" />
          {peutGerer && !absent && (
            <div className="spa-gestes">
              <Btn onClick={() => setClientForm({})}>
                <UserPlus size={18} strokeWidth={1.75} aria-hidden="true" /> <span className="spa-mot-large">Nouveau client</span>
              </Btn>
              <Btn variant="primary" data-tuto="spa-reserver" onClick={() => reserver()}>
                <Plus size={18} strokeWidth={1.75} aria-hidden="true" /> <span>{mobile ? 'Réserver' : 'Réserver un soin'}</span>
              </Btn>
            </div>
          )}
        </div>

        {absent && <Encart ton="alerte">Votre établissement n’a pas encore activé le module Spa.</Encart>}

        {!absent && onglet === 'agenda' && reservations.status === 'ready' && (
          <BandeCouleurs>
            <CarteCouleur
              ton="soleil" titre="Soins réservés" sous="Sept prochains jours" valeur={journee.total} unite={pluriel(journee.total, 'soin', 'soins')}
              vide={journee.total ? null : 'Vous n’avez aucun soin réservé dans les sept prochains jours.'}
              barres={{ valeurs: journee.parJour, libelles: semaine.map((d) => jourAbrege(d, aujourdhui)), fort: 0 }}
            />
            <CarteCouleur
              titre="Prochains soins"
              lignes={journee.suite.length ? journee.suite.slice(0, reperes ? 3 : 4).map((r) => ({
                id: r.id,
                titre: nomDe(r),
                detail: <><span data-no-translate>{r.heureDebut}</span><span>, </span><span>{r.soinLibelle || 'soin à préciser'}</span></>,
                droite: minutes(r.heureDebut) <= maintenant ? <span>En cours</span> : null,
              })) : null}
            >
              {!journee.suite.length && <p className="couleur-sous">Plus de soin prévu aujourd’hui.</p>}
              {reperes}
            </CarteCouleur>
            <CarteCouleur
              ton="ciel" titre="Soins du jour" sous={journee.minutes ? <><span data-no-translate>{dureeLisible(journee.minutes)}</span> <span>en cabine</span></> : null}
              valeur={journee.duJour.length} unite={pluriel(journee.duJour.length, "soin aujourd'hui", "soins aujourd'hui")}
              vide={journee.duJour.length ? null : "Vous n’avez aucun soin prévu aujourd’hui."}
              arc={{ total: journee.duJour.length, parts: [
                { id: 'finis', valeur: journee.finis, mot: pluriel(journee.finis, 'terminé', 'terminés'), couleur: 'var(--serie-1)' },
                { id: 'demandes', valeur: journee.aConfirmer, mot: 'à confirmer', couleur: 'var(--warning-strong)' },
                { id: 'suite', valeur: journee.aVenir, mot: 'à venir', couleur: 'var(--arc-libre)' },
              ] }}
            />
          </BandeCouleurs>
        )}
        {!absent && onglet === 'agenda' && demandes.length > 0 && (
          <DemandesEnLigne demandes={demandes} nomDe={nomDe} onOuvrir={(r) => setRdvOuvertId(r.id)} />
        )}
        {!absent && onglet === 'agenda' && (
          <AgendaSpa
            date={date}
            setDate={setDate}
            aujourdhui={aujourdhui}
            maintenant={maintenant}
            reservations={reservations.rows}
            clientsParId={clientsParId}
            praticiens={praticiens}
            status={reservations.status}
            peutCreer={peutGerer}
            onNouveau={(extra) => setRdvForm({ date, ...extra })}
            onOuvrir={(r) => setRdvOuvertId(r.id)}
          />
        )}
        {!absent && onglet === 'clients' && (
          <ClientsSpa
            clients={clients.rows}
            status={clients.status}
            statsClients={statsClients}
            aujourdhui={aujourdhui}
            filtre={filtreClients}
            setFiltre={setFiltreClients}
            onOuvrir={(c) => setFicheId(c.id)}
            onNouveau={peutGerer ? () => setClientForm({}) : null}
          />
        )}
        {!absent && onglet === 'bons' && (
          <BonsSpa
            bons={bons.rows}
            status={bons.status}
            clientsParId={clientsParId}
            aujourdhui={aujourdhui}
            onModifier={bons.modifier}
            onOuvrirClient={(c) => setFicheId(c.id)}
          />
        )}
        {!absent && onglet === 'soins' && (
          <SoinsSpa
            soins={soins.rows}
            status={soins.status}
            peutGerer={peutCatalogue}
            onInserer={soins.inserer}
            onModifier={soins.modifier}
            onSupprimer={soins.supprimer}
          />
        )}
        {!absent && onglet === 'emails' && direction && (
          <MailingSpa etablissement={etablissement} clients={clients.rows} />
        )}
      </div>

      {/* ── Fenêtres ── */}
      {rdvOuvert && !rdvForm && !finSeance && (
        <RendezVousDetail
          reservation={rdvOuvert}
          client={clientsParId.get(rdvOuvert.clientId)}
          seanceExiste={seanceParRdv.has(rdvOuvert.id)}
          peutModifier={peutGerer}
          aujourdhui={aujourdhui}
          onStatut={changerStatut}
          onDemande={traiterDemande}
          onTerminer={(r) => setFinSeance(r)}
          onModifier={(r) => setRdvForm({ reservation: r })}
          onFicheClient={(c) => { setRdvOuvertId(null); setFicheId(c.id); }}
          onClose={() => setRdvOuvertId(null)}
        />
      )}

      {finSeance && clientsParId.get(finSeance.clientId) && (
        <SeanceForm
          client={clientsParId.get(finSeance.clientId)}
          reservation={finSeance}
          seance={seanceParRdv.get(finSeance.id) || null}
          onSave={sauverFinSeance}
          onClose={() => setFinSeance(null)}
        />
      )}

      {fiche && !clientForm && !rdvForm && !bonPour && (
        <ClientFiche
          client={fiche}
          etablissementId={etabId}
          reservations={reservations.rows}
          stats={statsClients.get(fiche.id)}
          peutGerer={peutGerer}
          peutSupprimer={direction}
          peutEffacer={direction}
          peutOffrir={peutCatalogue}
          onModifier={(c) => setClientForm({ client: c })}
          onReserver={(c) => setRdvForm({ clientInitial: c, date: aujourdhui })}
          onOffrirBon={(c) => setBonPour(c)}
          onArchiver={archiver}
          onSupprimer={supprimerClient}
          onExporter={exporterClient}
          onEffacer={effacerClient}
          onClose={() => setFicheId(null)}
        />
      )}

      {clientForm && (
        <ClientForm
          client={clientForm.client || null}
          onSave={sauverClient}
          onClose={(cree) => {
            setClientForm(null);
            if (cree && !clientForm.client) setFicheId(cree.id);
          }}
        />
      )}

      {rdvForm && peutGerer && (
        <ReservationForm
          reservation={rdvForm.reservation || null}
          dateInitiale={rdvForm.date || null}
          heureInitiale={rdvForm.heure || null}
          praticienInitial={rdvForm.praticien || ''}
          clientInitial={rdvForm.clientInitial || null}
          aujourdhui={aujourdhui}
          clients={clients.rows}
          soins={soins.rows}
          reservations={reservations.rows}
          praticiens={praticiens}
          cabines={cabines}
          onSave={sauverRdv}
          onCreerClient={creerClientRapide}
          onClose={() => setRdvForm(null)}
        />
      )}

      {bonPour && (
        <BonForm
          client={bonPour}
          etablissementId={etabId}
          valeurDefaut={parametres.bonValeur}
          validiteDefaut={parametres.bonValiditeJours}
          onEnvoye={() => bons.reload()}
          onClose={() => setBonPour(null)}
        />
      )}
    </section>
  );
}

// Demandes venues du site : dans le bandeau pétrole, jusqu'à ce que la
// réception y réponde. Une ligne ouvre le rendez-vous.
function DemandesEnLigne({ demandes, nomDe, onOuvrir }) {
  return (
    <section className="bandeau ton-nuit" aria-labelledby="spa-demandes">
      <h2 id="spa-demandes" className="groupe-titre">
        <span data-no-translate>{demandes.length}</span> <span>{demandes.length > 1 ? 'demandes en ligne à confirmer' : 'demande en ligne à confirmer'}</span>
      </h2>
      <div className="deux-colonnes" style={{ paddingTop: 6 }}>
        {demandes.map((r) => (
          <button key={r.id} type="button" className="spa-ligne spa-ligne--sans-repere" onClick={() => onOuvrir(r)}>
            <span className="spa-ligne-corps">
              <span className="spa-ligne-nom">{nomDe(r)}</span>
              <span className="spa-ligne-detail">
                <span data-no-translate>{capitaliser(jourComplet(r.dateRdv))}</span><span> de </span><span data-no-translate>{r.heureDebut}</span><span> à </span><span data-no-translate>{heureFin(r.heureDebut, r.dureeMin)}</span><span>, {r.soinLibelle || 'soin à préciser'}</span>
              </span>
            </span>
            <span className="spa-ligne-fin" style={{ fontWeight: 'var(--g3)' }}>Répondre</span>
          </button>
        ))}
      </div>
    </section>
  );
}

const capitaliser = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
