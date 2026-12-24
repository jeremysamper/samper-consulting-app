import React from 'react';
import { Btn, Input } from '../../components/ui/index.jsx';
import { Fenetre, fen } from '../../components/ui/Fenetres.jsx';
import { COUVERTS_MAX } from './clients.js';
import Pas from './Pas.jsx';
import { ListeReservations, st as stQui } from './QuiEstLa.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// « Corriger » : la feuille du bandeau du ticket (v5). Le service répare une
// erreur de réservation sans quitter la caisse, et seulement ceci :
//   - le nom et les couverts de la réservation du ticket ;
//   - arrivé, ou no-show ;
//   - changer la réservation rattachée au ticket.
// Chaque geste passe par la RPC caisse_corriger_reservation (onCorriger), qui
// refuse tout le reste et laisse une trace au Journal d'activité. Une
// réservation de groupe garde son nom et ses couverts : ils se corrigent dans
// Groupes, la base le refuse ici et l'écran ne le propose pas.
// Les noms sont des données : data-no-translate ; la valeur d'un champ n'est
// jamais traduite.
// ─────────────────────────────────────────────────────────────────────────────

export default function CorrigerClient({ reservation, reservations, tableId, enCours = false, onCorriger, onClose }) {
  const [nom, setNom] = React.useState(reservation?.nom || '');
  const [couverts, setCouverts] = React.useState(reservation?.nb_couverts || 1);
  // La réservation change (rattachement, realtime) : le formulaire la suit.
  React.useEffect(() => {
    setNom(reservation?.nom || '');
    setCouverts(reservation?.nb_couverts || 1);
  }, [reservation?.id, reservation?.nom, reservation?.nb_couverts]);

  const groupe = Boolean(reservation?.groupe_evenement_id);
  const nomPropre = nom.trim();
  const change = reservation
    && ((nomPropre && nomPropre !== reservation.nom) || couverts !== reservation.nb_couverts);
  const autres = reservations.filter((r) => r.id !== reservation?.id);

  function enregistrer() {
    if (!reservation || !change || !nomPropre) return;
    onCorriger({
      reservationId: reservation.id,
      nom: nomPropre !== reservation.nom ? nomPropre : null,
      couverts: couverts !== reservation.nb_couverts ? couverts : null,
    }, 'Réservation corrigée');
  }

  function marquer(statut) {
    if (!reservation) return;
    if (statut === 'no_show' && !window.confirm('Voulez-vous marquer cette réservation en no-show ?')) return;
    onCorriger({ reservationId: reservation.id, statut }, statut === 'no_show' ? 'Réservation marquée no-show' : 'Réservation marquée arrivée');
  }

  return (
    <Fenetre
      id="caisse-corriger"
      titre="Corriger le client de la table"
      sousTitre={reservation ? <span data-no-translate>{reservation.nom}</span> : null}
      largeur={560}
      onClose={onClose}
    >
      <div data-caisse-corriger="" style={fen.colonne}>
        {reservation && (
          <div style={stQui.colonne}>
            <div style={stQui.rangTitre}>Nom et couverts</div>
            {groupe ? (
              <p style={stQui.vide}>Modifiez le nom et le nombre de couverts de cette réservation dans Groupes.</p>
            ) : (
              <>
                <Input value={nom} onChange={(e) => setNom(e.target.value.slice(0, 120))} placeholder="Nom de la réservation" style={{ minHeight: 44 }} />
                <div style={stQui.ligne}>
                  <Pas
                    moins="Un couvert de moins" onMoins={() => setCouverts((c) => Math.max(1, c - 1))} auMinimum={couverts <= 1}
                    plus="Un couvert de plus" onPlus={() => setCouverts((c) => Math.min(COUVERTS_MAX, c + 1))} auMaximum={couverts >= COUVERTS_MAX}
                  >
                    <span style={st.couverts}><span style={stQui.num}>{couverts}</span> <span style={st.couvertsMot}>couverts</span></span>
                  </Pas>
                  <Btn variant="primary" disabled={enCours || !change || !nomPropre} onClick={enregistrer} style={{ ...stQui.btn44, marginLeft: 'auto' }}>Enregistrer</Btn>
                </div>
              </>
            )}

            <div style={stQui.rangTitre}>Statut de la réservation</div>
            <div style={stQui.ligne}>
              {(reservation.statut === 'confirme' || reservation.statut === 'no_show') && (
                <Btn disabled={enCours} onClick={() => marquer('arrive')} style={st.btnStatut}>Marquer arrivé</Btn>
              )}
              {(reservation.statut === 'confirme' || reservation.statut === 'arrive') && (
                <Btn disabled={enCours} onClick={() => marquer('no_show')} style={st.btnStatut}>Marquer no-show</Btn>
              )}
            </div>
          </div>
        )}

        <div style={stQui.colonne}>
          <div style={stQui.rangTitre}>{reservation ? 'Changer de réservation' : 'Rattacher une réservation'}</div>
          <ListeReservations
            reservations={autres}
            tableId={tableId}
            disabled={enCours}
            vide="Vous n’avez aucune autre réservation attendue aujourd’hui."
            onChoisir={(r) => onCorriger({ reservationId: r.id, rattacher: true }, 'Ticket rattaché à la réservation')}
          />
        </div>
      </div>
    </Fenetre>
  );
}

const st = {
  btnStatut: { minHeight: 48, marginInline: '-8px 4px' },
  couverts: { minWidth: 96, textAlign: 'center', color: 'var(--text)', fontSize: 'var(--t4)', fontWeight: 'var(--g2)' },
  couvertsMot: { color: 'var(--text2)', fontSize: 'var(--t2)', fontWeight: 'var(--g1)' },
};
