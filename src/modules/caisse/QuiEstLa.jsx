import React from 'react';
import { CalendarCheck, ContactRound, Footprints } from 'lucide-react';
import { Btn, Input } from '../../components/ui/index.jsx';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { makeSearchMatcher } from '../../utils/searchText.js';
import * as caisse from '../../services/caisseService.js';
import { COUVERTS_MAX, COUVERTS_RAPIDES, allergiesDe, estSurTable, heureCourte } from './clients.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Client de la table » : la feuille qui s'ouvre au tap sur une table
// libre (v5). Trois réponses, en gros boutons :
//   - une réservation du jour. Celles posées sur cette table sont proposées
//     d'emblée, en tête : table réservée ouverte en deux gestes (la table,
//     puis la réservation). Les autres se cherchent par nom ;
//   - un client de passage : le nombre de couverts en un tap ;
//   - un compte client : une fiche du fichier clients, puis les couverts.
//     Ni e-mail ni téléphone à l'écran de la caisse.
// La feuille ne crée rien elle-même : elle rend le choix à onChoisir, qui
// appelle la RPC caisse_ouvrir_ticket (idempotente au double tap).
// Refermable par le geste retour et par Échap. Les noms de clients, de
// réservations et de tables sont des données : data-no-translate. Chaque
// nombre vit dans son propre noeud (traduction du DOM).
// ─────────────────────────────────────────────────────────────────────────────

const nomFiche = (c) => [c?.prenom, c?.nom].filter(Boolean).join(' ').trim() || 'Client';

// Une réservation en rang tappable : heure, nom, couverts, allergies.
export function RangReservation({ resa, tableId, principal = false, disabled = false, onClick }) {
  const allergies = allergiesDe(resa);
  const ici = tableId && estSurTable(resa, tableId);
  return (
    <button
      type="button"
      data-cadre=""
      data-resa={resa.id}
      disabled={disabled}
      onClick={onClick}
      style={{ ...st.rang, ...(principal ? st.rangPrincipal : null), opacity: disabled ? 0.6 : 1 }}
    >
      <span style={st.rangHeure}>{heureCourte(resa.heure_arrivee)}</span>
      <span style={st.rangCorps}>
        <span style={st.rangNom} data-no-translate>{resa.nom}</span>
        <span style={{ ...st.rangDetail, ...(principal ? st.detailPrincipal : null) }}>
          <span><span style={st.num}>{resa.nb_couverts}</span> <span>couverts</span></span>
          {resa.statut === 'arrive' && <span>déjà à l'accueil</span>}
          {ici && <span>sur cette table</span>}
        </span>
        {allergies.length > 0 && (
          <span style={{ ...st.rangDetail, ...(principal ? st.detailPrincipal : null) }}>
            <span>Allergies :</span> <span data-no-translate>{allergies.join(', ')}</span>
          </span>
        )}
      </span>
    </button>
  );
}

// Recherche et liste des réservations qu'on peut asseoir.
export function ListeReservations({ reservations, tableId, disabled, onChoisir, vide = 'Vous n’avez aucune réservation attendue aujourd’hui.' }) {
  const [recherche, setRecherche] = React.useState('');
  const match = makeSearchMatcher(recherche);
  const visibles = recherche.trim() ? reservations.filter((r) => match(r.nom)) : reservations;
  return (
    <div style={st.colonne}>
      {reservations.length > 6 && (
        <Input
          data-saisie-libre=""
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          placeholder="Chercher un nom"
          style={{ minHeight: 44 }}
        />
      )}
      {!reservations.length && <p style={st.vide}>{vide}</p>}
      {reservations.length > 0 && !visibles.length && <p style={st.vide}>Nous n’avons trouvé aucune réservation à ce nom.</p>}
      <div className="caisse-choix">
        {visibles.map((r) => (
          <RangReservation key={r.id} resa={r} tableId={tableId} disabled={disabled} onClick={() => onChoisir(r)} />
        ))}
      </div>
    </div>
  );
}

// Couverts en un tap (1 à 8), puis « + » pour un nombre plus grand.
export function CasesCouverts({ disabled, onChoisir }) {
  const [plus, setPlus] = React.useState(false);
  const [autre, setAutre] = React.useState('');
  const n = Math.min(COUVERTS_MAX, Number(autre) || 0);
  return (
    <div style={st.colonne}>
      <div className="touches">
        {COUVERTS_RAPIDES.map((c) => (
          <button
            key={c}
            type="button"
            data-cadre=""
            data-couverts={c}
            disabled={disabled}
            onClick={() => onChoisir(c)}
            style={st.case}
          >
            {c}
          </button>
        ))}
        <button
          type="button"
          data-cadre=""
          disabled={disabled}
          onClick={() => setPlus(true)}
          aria-label="Plus de 8 couverts"
          aria-pressed={plus}
          style={st.case}
        >
          +
        </button>
      </div>
      {plus && (
        <div style={st.ligne}>
          <Input
            value={autre}
            onChange={(e) => setAutre(e.target.value.replace(/\D/g, '').slice(0, 2))}
            placeholder="Nombre de couverts"
            type="text"
            inputMode="numeric"
            style={{ flex: 1, minWidth: 120, minHeight: 44 }}
          />
          <Btn variant="primary" disabled={disabled || n < 1} onClick={() => onChoisir(n)} style={st.btn44}>Ouvrir la table</Btn>
        </div>
      )}
    </div>
  );
}

// tableIds : les tables de la tablée (plan du service), sinon la table seule.
export default function QuiEstLa({ table, tableIds = null, etablissementId, reservations, enCours = false, onChoisir, onClose }) {
  const ici = tableIds?.length ? tableIds : table.id;
  const [etape, setEtape] = React.useState('menu'); // menu | reservations | passage | compte | compteCouverts
  const [clients, setClients] = React.useState(null);
  const [erreurClients, setErreurClients] = React.useState(null);
  const [rechercheClient, setRechercheClient] = React.useState('');
  const [client, setClient] = React.useState(null);

  // Le fichier clients n'est lu que si on en a besoin.
  React.useEffect(() => {
    if (etape !== 'compte' || clients || !etablissementId) return undefined;
    let vivant = true;
    caisse.listClients(etablissementId).then(({ data, error }) => {
      if (!vivant) return;
      if (error) { setErreurClients(error); return; }
      setErreurClients(null);
      setClients(data);
    });
    return () => { vivant = false; };
  }, [etape, clients, etablissementId]);

  const surTable = reservations.filter((r) => estSurTable(r, ici));
  const match = makeSearchMatcher(rechercheClient);
  const trouves = rechercheClient.trim().length >= 2
    ? (clients || []).filter((c) => match(c.nom, c.prenom, nomFiche(c))).slice(0, 30)
    : [];

  // Depuis un choix, « Retour » revient à la question ; depuis les couverts d'une
  // fiche, à la recherche.
  const retour = etape === 'menu' ? null : (
    <Btn onClick={() => setEtape(etape === 'compteCouverts' ? 'compte' : 'menu')} style={{ marginRight: 'auto' }}>Retour</Btn>
  );

  return (
    <Fenetre
      id="caisse-qui"
      titre="Client de la table"
      sousTitre={<><span>Table</span> <span data-no-translate>{table.nom}</span></>}
      largeur={560}
      onClose={onClose}
      pied={retour}
    >
      <div data-caisse-qui={etape}>
        {etape === 'menu' && (
          <div style={st.colonne}>
            {surTable.length > 0 && (
              <>
                <div style={st.rangTitre}>Réservée pour cette table</div>
                <div className="caisse-choix">
                  {surTable.map((r) => (
                    <RangReservation
                      key={r.id}
                      resa={r}
                      principal={surTable.length === 1}
                      disabled={enCours}
                      onClick={() => onChoisir({ qui: 'reservation', reservationId: r.id })}
                    />
                  ))}
                </div>
                <div style={st.rangTitre}>Ou bien</div>
              </>
            )}
            <div className="caisse-choix">
            <button type="button" data-cadre="" data-qui="reservation" style={st.choix} onClick={() => setEtape('reservations')}>
              <CalendarCheck size={26} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0 }} />
              <span style={st.choixCorps}>
                <span style={st.choixNom}>Réservation</span>
                <span style={st.choixEtat}><span style={st.num}>{reservations.length}</span> <span>attendues aujourd'hui</span></span>
              </span>
            </button>
            <button type="button" data-cadre="" data-qui="passage" style={st.choix} onClick={() => setEtape('passage')}>
              <Footprints size={26} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0 }} />
              <span style={st.choixCorps}>
                <span style={st.choixNom}>Client de passage</span>
                <span style={st.choixEtat}>Sans réservation, compté avec ses couverts</span>
              </span>
            </button>
            <button type="button" data-cadre="" data-qui="compte" style={st.choix} onClick={() => setEtape('compte')}>
              <ContactRound size={26} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0 }} />
              <span style={st.choixCorps}>
                <span style={st.choixNom}>Compte client</span>
                <span style={st.choixEtat}>Fichier clients</span>
              </span>
            </button>
            </div>
          </div>
        )}

        {etape === 'reservations' && (
          <div style={st.colonne}>
            <div style={st.rangTitre}>Réservations du jour</div>
            <ListeReservations
              reservations={reservations}
              tableId={ici}
              disabled={enCours}
              onChoisir={(r) => onChoisir({ qui: 'reservation', reservationId: r.id })}
            />
          </div>
        )}

        {etape === 'passage' && (
          <div style={st.colonne}>
            <div style={st.rangTitre}>Couverts</div>
            <CasesCouverts disabled={enCours} onChoisir={(n) => onChoisir({ qui: 'passage', couverts: n })} />
          </div>
        )}

        {etape === 'compte' && (
          <div style={st.colonne}>
            <div style={st.rangTitre}>Chercher dans le fichier clients</div>
            <Input
              data-saisie-libre=""
              value={rechercheClient}
              onChange={(e) => setRechercheClient(e.target.value)}
              placeholder="Nom ou prénom"
              style={{ minHeight: 44 }}
            />
            {erreurClients && <p style={st.vide}>{erreurClients}</p>}
            {!erreurClients && !clients && <p style={st.vide}>Chargement…</p>}
            {clients && rechercheClient.trim().length < 2 && <p style={st.vide}>Tapez au moins deux lettres.</p>}
            {clients && rechercheClient.trim().length >= 2 && !trouves.length && <p style={st.vide}>Nous n’avons trouvé aucune fiche à ce nom.</p>}
            <div className="caisse-choix">
            {trouves.map((c) => (
              <button
                key={c.id}
                type="button"
                data-cadre=""
                data-client={c.id}
                style={st.rang}
                onClick={() => { setClient(c); setEtape('compteCouverts'); }}
              >
                <span style={st.rangCorps}>
                  <span style={st.rangNom} data-no-translate>{nomFiche(c)}</span>
                  {c.allergies && (
                    <span style={st.rangDetail}><span>Allergies :</span> <span data-no-translate>{c.allergies}</span></span>
                  )}
                </span>
              </button>
            ))}
            </div>
          </div>
        )}

        {etape === 'compteCouverts' && client && (
          <div style={st.colonne}>
            <div style={st.rangTitre}>
              <span>Couverts pour</span> <span data-no-translate>{nomFiche(client)}</span> <span>?</span>
            </div>
            {client.allergies && (
              <p style={st.vide}><span>Allergies :</span> <span data-no-translate>{client.allergies}</span></p>
            )}
            <CasesCouverts disabled={enCours} onChoisir={(n) => onChoisir({ qui: 'compte', clientId: client.id, couverts: n })} />
          </div>
        )}
      </div>
    </Fenetre>
  );
}

export const st = {
  colonne: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 },
  ligne: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  rangTitre: { margin: '6px 0 0', color: 'var(--text)', fontSize: 'var(--t2)', fontWeight: 'var(--g3)' },
  vide: { margin: 0, color: 'var(--text2)', fontSize: 'var(--t2)', lineHeight: 1.45 },
  num: { fontFamily: 'var(--font-num)' },
  btn44: { minHeight: 44, flexShrink: 0 },
  // Gros boutons des trois choix.
  choix: {
    display: 'flex', alignItems: 'center', gap: 16, minHeight: 72, width: '100%', padding: '12px 18px',
    color: 'var(--text)', border: 'none', borderRadius: 0,
    cursor: 'pointer', fontFamily: 'var(--font)', textAlign: 'left', boxSizing: 'border-box',
  },
  choixCorps: { display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 },
  choixNom: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', lineHeight: 1.2 },
  choixEtat: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.3 },
  // Une réservation en rang tappable.
  rang: {
    display: 'flex', alignItems: 'center', gap: 14, minHeight: 60, width: '100%', padding: '10px 18px',
    color: 'var(--text)', border: 'none', borderRadius: 0,
    cursor: 'pointer', fontFamily: 'var(--font)', fontSize: 'var(--t2)', textAlign: 'left', boxSizing: 'border-box',
  },
  rangPrincipal: { background: 'var(--accent)', color: 'var(--on-accent)', minHeight: 72 },
  rangHeure: { fontFamily: 'var(--font-num)', fontSize: 'var(--t3)', fontWeight: 'var(--g2)', flexShrink: 0, minWidth: 52 },
  rangCorps: { display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 },
  rangNom: { fontSize: 'calc(var(--t2) + 1px)', fontWeight: 'var(--g3)', lineHeight: 1.25, overflowWrap: 'anywhere' },
  rangDetail: { display: 'flex', flexWrap: 'wrap', gap: '2px 10px', fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.3 },
  detailPrincipal: { color: 'var(--on-accent)' },
  // Cases de couverts : 1 à 8, puis « + ».
  case: { fontFamily: 'var(--font-num)' },
};
