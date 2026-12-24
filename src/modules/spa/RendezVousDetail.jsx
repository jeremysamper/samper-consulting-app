import { Check, Globe, HeartPulse, Leaf, NotebookPen, Pencil } from 'lucide-react';
import { Btn, Etat } from '../../components/ui/index.jsx';
import { Encart, Mention, Modale, dureeLisible, heureFin, jourComplet, metaStatutRdv, nomClient } from './spaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Un rendez-vous ouvert depuis l'agenda. L'état du soin se lit comme un
// parcours (prévu, confirmé, terminé) ; l'action principale suit le moment :
// « Confirmer » avant le jour J, « Terminer la séance » (compte rendu) ensuite.
// Annuler et absent ne suppriment rien : le rendez-vous reste visible, barré,
// et se rétablit d'un tap.
//
// Une DEMANDE venue du site du client se confirme ou se refuse ici ; le client
// en est prévenu par e-mail (onDemande).
// ─────────────────────────────────────────────────────────────────────────────

const ETAPES = [
  { id: 'prevue', label: 'Prévu' },
  { id: 'confirmee', label: 'Confirmé' },
  { id: 'terminee', label: 'Terminé' },
];

export default function RendezVousDetail({
  reservation: r, client, seanceExiste, peutModifier, aujourdhui,
  onStatut, onDemande, onTerminer, onModifier, onFicheClient, onClose,
}) {
  const demande = r.statut === 'demande';
  const m = metaStatutRdv(r.statut);
  const clos = ['annulee', 'absent'].includes(r.statut);
  const passeOuJour = r.dateRdv <= aujourdhui;
  const rang = ETAPES.findIndex((e) => e.id === r.statut);
  const modifier = (
    <Btn onClick={() => onModifier(r)}>
      <Pencil size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Modifier</span>
    </Btn>
  );

  return (
    <Modale
      titre={r.soinLibelle || 'Soin à préciser'}
      sousTitre={(
        <>
          <span data-no-translate>{capitaliser(jourComplet(r.dateRdv))}</span><span>, de </span><span data-no-translate>{r.heureDebut}</span><span> à </span><span data-no-translate>{heureFin(r.heureDebut, r.dureeMin)}</span>
        </>
      )}
      onClose={onClose}
      largeur={580}
      feuille
      pied={peutModifier ? (
        clos ? (
          <Btn variant="primary" onClick={() => onStatut(r, 'prevue')}>Rétablir le rendez-vous</Btn>
        ) : demande ? (
          <>
            <Btn variant="danger" onClick={() => onDemande(r, 'refus')} style={{ marginRight: 'auto' }}>Refuser</Btn>
            {modifier}
            <Btn variant="primary" onClick={() => onDemande(r, 'confirmation')}>
              <Check size={18} strokeWidth={1.75} aria-hidden="true" /> <span>Confirmer la demande</span>
            </Btn>
          </>
        ) : (
          <>
            <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginRight: 'auto' }}>
              <Btn variant="danger" onClick={() => onStatut(r, 'annulee')}>Annuler</Btn>
              {passeOuJour && r.statut !== 'terminee' && <Btn onClick={() => onStatut(r, 'absent')} style={{ marginRight: 0 }}>Absent</Btn>}
            </span>
            {modifier}
            {r.statut === 'prevue' && !passeOuJour ? (
              <Btn variant="primary" onClick={() => onStatut(r, 'confirmee')}>
                <Check size={18} strokeWidth={1.75} aria-hidden="true" /> <span>Confirmer</span>
              </Btn>
            ) : (
              <Btn variant="primary" onClick={() => onTerminer(r)}>
                <NotebookPen size={17} strokeWidth={1.75} aria-hidden="true" />
                <span>{r.statut === 'terminee' || seanceExiste ? 'Compte rendu' : 'Terminer la séance'}</span>
              </Btn>
            )}
          </>
        )
      ) : null}
    >
      <div className="spa-mentions">
        <Mention><span data-no-translate>{dureeLisible(r.dureeMin)}</span></Mention>
        {r.praticien && <Mention><span>avec</span> <span data-no-translate>{r.praticien}</span></Mention>}
        {r.cabine && <Mention><span data-no-translate>{r.cabine}</span></Mention>}
        {r.origine === 'en_ligne' && <Mention icone={Globe}>Réservé en ligne</Mention>}
        {(clos || demande) && <Etat ton={m.ton}>{m.label}</Etat>}
      </div>

      {demande && (
        <Encart icone={Globe} ton="alerte">
          <b>Demande reçue depuis votre site.</b> Confirmez ou refusez. Le client est prévenu par e-mail.
        </Encart>
      )}

      {/* ── Où en est le soin ── */}
      {!clos && !demande && (
        <ol className="spa-parcours" aria-label={`État : ${m.label}`}>
          {ETAPES.map((e, i) => (
            <li key={e.id} data-fait={i <= rang ? '' : undefined}>
              {i <= rang && <Check size={17} strokeWidth={2} aria-hidden="true" />}
              {/* Le jour même, l'action principale est « Terminer la séance » :
                  confirmer reste possible ici. */}
              {e.id === 'confirmee' && peutModifier && passeOuJour && r.statut === 'prevue'
                ? <Btn onClick={() => onStatut(r, 'confirmee')}>Confirmer</Btn>
                : <span>{e.label}</span>}
            </li>
          ))}
        </ol>
      )}

      {/* ── Le client ── */}
      {client && (
        <button type="button" className="spa-ligne spa-ligne--sans-repere" onClick={() => onFicheClient(client)}>
          <span className="spa-ligne-corps">
            <span className="spa-ligne-nom"><span data-no-translate>{nomClient(client)}</span></span>
            {client.telephone || client.email
              ? <span className="spa-ligne-detail" data-no-translate>{[client.telephone, client.email].filter(Boolean).join(', ')}</span>
              : <span className="spa-ligne-detail">Pas de coordonnées</span>}
          </span>
          <span className="spa-ligne-fin" style={{ color: 'var(--lien)', fontWeight: 'var(--g3)' }}>Ouvrir la fiche</span>
        </button>
      )}

      {client?.notesSante && (
        <Encart icone={HeartPulse} ton="danger"><b>Santé :</b> <span data-no-translate>{client.notesSante}</span></Encart>
      )}
      {client?.preferences && (
        <Encart icone={Leaf}><b>Préférences :</b> <span data-no-translate>{client.preferences}</span></Encart>
      )}
      {r.notes && <Encart><b>Note :</b> <span data-no-translate>{r.notes}</span></Encart>}
    </Modale>
  );
}

const capitaliser = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
