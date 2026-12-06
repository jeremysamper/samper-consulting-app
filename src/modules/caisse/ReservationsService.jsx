import React from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { Btn } from '../../components/ui/index.jsx';
import { heureCourte } from './clients.js';
import { GestesRetard } from './BandeauService.jsx';

const STATUTS = {
  confirme: 'Attendue', arrive: 'Arrivée', parti: 'Partie',
  no_show: 'No-show', en_attente: 'À confirmer', retard: 'En retard',
};

export default function ReservationsService({ reservations, jour, erreur, relire, nomsTables, resasService,
  statutEnCours, actions, onPoser, delaiMinutes }) {
  const [toutes, setToutes] = React.useState(false);
  const [choisie, setChoisie] = React.useState(null);
  const retards = new Map(resasService.retard.map((r) => [r.id, r]));
  const arrivees = new Map(resasService.arrivees.map((r) => [r.id, r]));
  const duJour = reservations.filter((r) => r.date_service === jour);
  const statut = (r) => retards.has(r.id) ? 'retard'
    : arrivees.has(r.id) && r.statut === 'confirme' ? 'arrive' : r.statut;
  const aVenir = duJour.filter((r) => ['confirme', 'retard'].includes(statut(r)));
  const liste = toutes ? duJour : aVenir;
  const detail = duJour.find((r) => r.id === choisie);
  const infos = (r) => {
    const tables = (r.reservation_tables || []).map((l) => nomsTables.get(l.table_id)).filter(Boolean);
    return [heureCourte(r.heure_arrivee), r.nb_couverts ? r.nb_couverts + ' couv.' : '', tables.length ? 'Table ' + tables.join(', ') : ''].filter(Boolean).join(' · ');
  };

  return (
    <>
      <div className="service-segment" role="group" aria-label="Réservations du jour" data-selection={toutes ? 1 : 0}>
        <button type="button" aria-pressed={!toutes} onClick={() => setToutes(false)}>À venir <span>{aVenir.length}</span></button>
        <button type="button" aria-pressed={toutes} onClick={() => setToutes(true)}>Toutes <span>{duJour.length}</span></button>
      </div>
      {erreur && <p role="status" className="service-etat">{erreur} <Btn onClick={relire}>Réessayer</Btn></p>}
      {!erreur && !liste.length && <p className="service-etat">{toutes ? 'Aucune réservation aujourd’hui.' : 'Plus aucune réservation attendue aujourd’hui.'}</p>}
      <ul className="service-liste service-reservations">
        {liste.map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => setChoisie(r.id)}>
              <span className="service-ligne-contenu"><strong data-no-translate="">{r.nom}</strong><small>{infos(r)}</small></span>
              <span className="service-pastille" data-etat={statut(r)}>{STATUTS[statut(r)] || 'Réservation'}</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {detail && <Fenetre id="service-reservation-detail" titre={detail.nom} onClose={() => setChoisie(null)} largeur={420}>
        <p>{infos(detail)}</p>
        <p role="status">{STATUTS[statut(detail)] || 'Réservation'}</p>
        {actions && (retards.has(detail.id)
          ? <GestesRetard resa={retards.get(detail.id)} onPoser={onPoser} enCours={statutEnCours === detail.id} delaiMinutes={delaiMinutes} />
          : statut(detail) === 'confirme'
            ? <Btn variant="primary" disabled={statutEnCours === detail.id} onClick={() => onPoser(detail, 'arrive')}><Check size={16} /> Marquer arrivé</Btn>
            : arrivees.get(detail.id)?.peutLiberer
              ? <Btn disabled={statutEnCours === detail.id} onClick={() => onPoser(detail, 'parti')}>Libérer la table</Btn>
              : null)}
      </Fenetre>}
    </>
  );
}
