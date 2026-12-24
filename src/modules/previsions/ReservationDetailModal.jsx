import { useState, useRef, useEffect } from 'react';
import { BookUser } from 'lucide-react';
import { notify } from '../../components/toast/index.js';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { useReservations } from '../../hooks/useReservations.js';
import { formatDateLongue } from '../../utils/dateHelpers.js';
import { libelleTagAllergene } from '../../utils/allergenes.js';
import { LigneInterrupteur } from '../roles/Interrupteur.jsx';
import { STATUTS, metaStatut } from './statutsReservation.js';
import ClientFiche from './ClientFiche.jsx';
import { supabase } from '../../services/supabase.js';
import './reservations.css';

// ─────────────────────────────────────────────────────────────────────────────
// Une réservation ouverte : quand et combien sous le nom, puis où elle en est
// (d'un toucher), puis ce que l'équipe doit savoir. Les allergies viennent
// avant tout le reste.
// ─────────────────────────────────────────────────────────────────────────────

const N = ({ children }) => <span data-no-translate="">{children}</span>;
const SERVICES = { midi: 'midi', soir: 'soir', brunch: 'brunch' };
const LIBELLES_TAG = { vegetarien: 'végétarien', menu_fixe: 'menu fixe', fruits_de_mer: 'fruits de mer' };
const RUBRIQUES = [
  ['allergene', 'Allergies'], ['regime', 'Régime'], ['occasion', 'Occasion'], ['autre', 'Précisions'],
];

// Une ligne de la fiche : ce qu'elle dit, puis sa valeur. Vide, elle ne se rend pas.
function Ligne({ libelle, ton, children }) {
  if (!children && children !== 0) return null;
  return <><dt>{libelle}</dt><dd data-ton={ton}>{children}</dd></>;
}

export default function ReservationDetailModal({
  resa, onClose, onResaUpdated, onEdit, onStatut, onTraiter, onOuvrirGroupe = null, canEdit = true,
}) {
  const demande = resa.statut === 'demande';
  // Réservation tenue à jour par un groupe du module Groupes : date, couverts,
  // nom et annulation se changent là-bas, la base réécrirait ici. onOuvrirGroupe
  // est absent quand la personne n'a pas accès à Groupes.
  const groupeLie = Boolean(resa.groupe_evenement_id);
  const reservations  = useReservations(resa.etablissement_id);
  const [showConfirm, setShowConfirm] = useState(false);
  const [deleting,    setDeleting]    = useState(false);
  const [ficheClient, setFicheClient] = useState(false);
  // Passeport gourmand : bascule optimiste, le parent relit ensuite. Null =
  // suivre la valeur de la réservation reçue.
  const [passeportLocal, setPasseportLocal] = useState(null);
  const passeport = passeportLocal ?? !!resa.passeport_gourmand;
  const tags = Array.isArray(resa.reservation_tags) ? resa.reservation_tags : [];
  // Table choisie par le client en ligne (lot L9) : son numéro, lu à part.
  // La place réelle reste celle du plan de salle, que l'équipe change.
  const [tableDemandee, setTableDemandee] = useState(null);
  useEffect(() => {
    if (!resa.table_demandee_id) { setTableDemandee(null); return undefined; }
    let vivant = true;
    supabase.from('salle_tables').select('nom').eq('id', resa.table_demandee_id).maybeSingle()
      .then(({ data }) => { if (vivant) setTableDemandee(data?.nom || null); });
    return () => { vivant = false; };
  }, [resa.table_demandee_id]);

  async function basculerPasseport() {
    const valeur = !passeport;
    setPasseportLocal(valeur);
    const { error } = await reservations.update(resa.id, { passeport_gourmand: valeur });
    if (error) {
      if (ouverteRef.current) setPasseportLocal(!valeur);
      notify(`Nous n’avons pas pu enregistrer le passeport gourmand de ${resa.nom} : ${error}`, 'error');
      return;
    }
    notify(valeur ? `Passeport gourmand ajouté pour ${resa.nom}` : `Passeport gourmand retiré pour ${resa.nom}`, 'success');
    onResaUpdated?.();
  }

  // Faux dès que la fenêtre est fermée. On peut la fermer pendant l'annulation
  // (le fetch est borné, mais 25 s au doigt c'est long) : l'écriture va quand
  // même à son terme et son résultat s'affiche en toast, mais elle ne pilote
  // plus l'interface - elle refermerait la fenêtre ouverte entre-temps.
  const ouverteRef = useRef(true);
  useEffect(() => {
    ouverteRef.current = true;
    return () => { ouverteRef.current = false; };
  }, []);

  async function handleDelete() {
    setDeleting(true);
    let res;
    try {
      res = await reservations.delete(resa.id);
    } finally {
      setDeleting(false);
    }
    if (res.error) {
      // Encore ouverte : on y reste pour laisser réessayer. Déjà fermée : le
      // toast doit dire de quelle réservation il s'agit.
      notify(ouverteRef.current ? res.error : `Nous n’avons pas pu annuler la réservation ${resa.nom} : ${res.error}`, 'error');
      return;
    }
    notify(`Votre réservation ${resa.nom} a été annulée.`, 'success');
    onResaUpdated?.(resa.id);
    if (ouverteRef.current) onClose();
  }

  const heure = (resa.heure_arrivee || '').slice(0, 5);
  const couverts = Number(resa.nb_couverts) || 0;
  const quand = (
    <>
      {resa.date_service && <><span>{formatDateLongue(resa.date_service)}</span>, </>}
      {resa.service && <><span>{SERVICES[resa.service] || resa.service}</span>, </>}
      {heure && <><N>{heure}</N>, </>}
      <N>{couverts}</N> <span>{couverts > 1 ? 'couverts' : 'couvert'}</span>
    </>
  );

  let pied = null;
  if (showConfirm) {
    pied = (
      <>
        <p className="phrase resa-pied-phrase" data-ton="danger" role="alert">
          <span>Voulez-vous annuler la réservation de</span> <N>{resa.nom}</N> ? <span>Retirée du planning et du plan de salle.</span>
        </p>
        {/* Jamais désactivé. Une fois l'annulation partie, revenir en arrière ne
            l'arrêterait pas : le bouton devient « Fermer » et le toast donnera
            l'issue. */}
        <Btn onClick={deleting ? onClose : () => setShowConfirm(false)}>{deleting ? 'Fermer' : 'Garder la réservation'}</Btn>
        <Btn variant="danger" disabled={deleting} onClick={handleDelete}>{deleting ? 'Annulation…' : 'Annuler la réservation'}</Btn>
      </>
    );
  } else if (groupeLie) {
    // Aussi pour qui ne fait que consulter les réservations : le raccourci
    // dépend de l'accès à Groupes, pas du droit de modifier ici.
    pied = onOuvrirGroupe ? <Btn variant="primary" onClick={() => { onClose?.(); onOuvrirGroupe(resa); }}>Ouvrir le groupe</Btn> : null;
  } else if (canEdit) {
    // « Annuler » et non « Supprimer » : l'action passe le statut à 'annule', la
    // ligne reste en base pour l'historique et le prévisionnel se recalcule.
    pied = (
      <>
        <Btn variant="danger" style={{ marginRight: 'auto' }} onClick={() => setShowConfirm(true)}>Annuler la réservation</Btn>
        <Btn variant={demande ? 'ghost' : 'primary'} onClick={() => onEdit?.(resa)}>Modifier</Btn>
      </>
    );
  }

  return (
    <>
      <Fenetre id="reservation-detail" brut titre={resa.nom} sousTitre={quand} largeur={500} onClose={onClose} pied={pied}>
        {/* Demande venue du site : on y répond avant tout suivi de service. */}
        {demande && (
          <div className="resa-demande">
            <p className="phrase" data-ton="warning">Demande faite en ligne : le client attend votre réponse.</p>
            {canEdit && onTraiter && (
              <div className="module-actions">
                <Btn onClick={() => onTraiter(resa, 'refus')}>Refuser</Btn>
                <Btn variant="primary" onClick={() => onTraiter(resa, 'confirmation')}>Confirmer</Btn>
              </div>
            )}
          </div>
        )}

        {/* Suivi du service : où en est la tablée. */}
        {canEdit && onStatut && !demande && (
          <div className="touches resa-cases resa-statuts" style={{ '--n': STATUTS.length }} role="group" aria-label="Statut">
            {STATUTS.map((s) => (
              <button key={s} type="button" aria-pressed={(resa.statut || 'confirme') === s} onClick={() => onStatut(resa, s)}>
                {metaStatut(s).label}
              </button>
            ))}
          </div>
        )}

        <dl className="resa-fiche">
          {RUBRIQUES.map(([type, libelle]) => {
            const valeurs = tags.filter((t) => t.type_tag === type && t.valeur)
              .map((t) => (type === 'allergene' ? libelleTagAllergene(t.valeur) : LIBELLES_TAG[t.valeur] || t.valeur));
            return valeurs.length > 0 && (
              <Ligne key={type} libelle={libelle} ton={type === 'allergene' ? 'danger' : undefined}>{valeurs.join(', ')}</Ligne>
            );
          })}
          <Ligne libelle="Notes">{resa.notes_libres && <N>{resa.notes_libres.replace(/\n{2,}/g, '\n')}</N>}</Ligne>
          {/* Numéro appelable : quand un groupe n'est pas arrivé à 20h30, on le
              rappelle depuis l'iPad, on ne recopie pas le numéro. */}
          <Ligne libelle="Téléphone">{resa.telephone && <a href={`tel:${String(resa.telephone).replace(/\s/g, '')}`}>{resa.telephone}</a>}</Ligne>
          <Ligne libelle="E-mail">{resa.email && <a href={`mailto:${resa.email}`}>{resa.email}</a>}</Ligne>
          {tableDemandee && (
            <Ligne libelle="Table demandée">
              {/^\d+[a-z]?$/i.test(tableDemandee) ? 'Table ' : ''}<N>{tableDemandee}</N>, <span>choisie par le client, modifiable sur le plan de salle.</span>
            </Ligne>
          )}
          {resa.origine === 'en_ligne' && <Ligne libelle="Origine">Réservée en ligne</Ligne>}
          {resa.origine === 'passage' && <Ligne libelle="Origine">Client de passage</Ligne>}
          {resa.est_groupe && <Ligne libelle="Groupe">{groupeLie ? 'Oui, saisi dans Groupes' : 'Oui'}</Ligne>}
          {!canEdit && passeport && <Ligne libelle="Offre">Passeport gourmand</Ligne>}
        </dl>

        {/* Un toucher, enregistré aussitôt : le nom passe en vert dans le
            planning. */}
        {canEdit && (
          <LigneInterrupteur checked={passeport} onChange={basculerPasseport} label="Passeport gourmand">Passeport gourmand</LigneInterrupteur>
        )}

        {/* Fiche du client : rattachée en base dès que la réservation porte un
            e-mail ou un téléphone. Historique des tables, préférences, accord
            pour les actualités. */}
        {resa.client_id && (
          <div>
            <Btn onClick={() => setFicheClient(true)}>
              <BookUser size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>Voir la fiche du client</span>
            </Btn>
          </div>
        )}
      </Fenetre>

      {ficheClient && resa.client_id && (
        <ClientFiche
          etablissementId={resa.etablissement_id}
          clientId={resa.client_id}
          canEdit={canEdit}
          onClose={() => setFicheClient(false)}
        />
      )}
    </>
  );
}
