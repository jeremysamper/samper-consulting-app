import { useEffect, useState } from 'react';
import { notify } from '../../components/toast/index.js';
import { Btn } from '../../components/ui/index.jsx';
import { useResumeRefresh } from '../../hooks/useResumeRefresh.js';
import { formatDateLongue } from '../../utils/dateHelpers.js';
import { listerDemandes, traiterDemande } from './reservationEnLigne.js';

// ─────────────────────────────────────────────────────────────────────────────
// Demandes de réservation venues du site, en tête du module.
//
// Une demande en ligne n'est pas une réservation comme les autres : le client
// attend une réponse. Elle doit se voir sans chercher dans quel jour elle est
// tombée, et se traiter d'un geste. Confirmer ou refuser prévient le client
// par e-mail (quand l'envoi est branché), sinon le toast rappelle de l'appeler.
// Rien ne s'affiche tant qu'il n'y a aucune demande. En jaune, comme les
// demandes en cours des groupes : ce qui attend une réponse. `style` ajuste les
// marges du bloc là où il est posé (en tête de l'accueil du module).
// ─────────────────────────────────────────────────────────────────────────────

const SERVICES = { midi: 'Midi', soir: 'Soir', brunch: 'Brunch' };

export default function DemandesEnLigne({ etablissementId, refreshKey, onTraitee, onAllerAuJour, style }) {
  const [demandes, setDemandes] = useState([]);
  const [enCours, setEnCours] = useState(null); // id en cours de traitement

  async function charger() {
    if (!etablissementId) return;
    const { data } = await listerDemandes(etablissementId);
    setDemandes(data);
  }

  useEffect(() => { charger(); }, [etablissementId, refreshKey]); // charger est défini dans le composant, stable par construction
  useResumeRefresh(charger);

  async function traiter(resa, evenement) {
    if (evenement === 'refus' && !window.confirm(`Voulez-vous refuser la demande de ${resa.nom} (${resa.nb_couverts} ${resa.nb_couverts > 1 ? 'personnes' : 'personne'}) du ${formatDateLongue(resa.date_service).toLowerCase()} ?`)) return;
    setEnCours(resa.id);
    const res = await traiterDemande(resa, evenement);
    setEnCours(null);
    if (res.error) { notify(res.error, 'error'); return; }
    notify(res.message, res.ton);
    setDemandes((prev) => prev.filter((r) => r.id !== resa.id));
    onTraitee?.();
  }

  if (!demandes.length) return null;

  return (
    <section className="bandeau ton-soleil resa-demandes" aria-label="Demandes en ligne à confirmer" style={{ marginTop: 18, minWidth: 0, ...style }}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 10, margin: 0, fontSize: 'var(--t4)', fontWeight: 'var(--g2)', color: 'var(--text)' }}>
        <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: '50%', background: 'var(--warning-strong)', flexShrink: 0 }} />
        {demandes.length === 1 ? '1 demande en ligne à confirmer' : `${demandes.length} demandes en ligne à confirmer`}
      </h2>
      <div className="grille">
        {demandes.map((r) => (
          <div
            key={r.id}
            style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)' }}>
                <span data-no-translate>{r.nom}</span> <span style={{ fontWeight: 'var(--g1)', color: 'var(--text2)' }}>{`(${r.nb_couverts} ${r.nb_couverts > 1 ? 'personnes' : 'personne'})`}</span>
              </div>
              <button
                type="button"
                className="touch-target"
                onClick={() => onAllerAuJour?.(r.date_service)}
                style={{
                  display: 'flex', alignItems: 'center', minHeight: 24,
                  padding: 0, border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left',
                  fontSize: 'var(--t2)', color: 'var(--lien)', fontFamily: 'var(--font)', fontWeight: 'var(--g2)',
                }}
              >
                {formatDateLongue(r.date_service)}, {SERVICES[r.service] || r.service} {(r.heure_arrivee || '').slice(0, 5)}
              </button>
              {/* La page publique écrit une réponse par ligne : les lignes sont gardées. */}
              {r.notes_libres && (
                <div style={{ fontSize: 'var(--t2)', lineHeight: 1.45, color: 'var(--text2)', marginTop: 2, overflowWrap: 'anywhere', whiteSpace: 'pre-line' }} data-no-translate>{r.notes_libres.replace(/\n{2,}/g, '\n')}</div>
              )}
              {r.telephone && (
                <a href={`tel:${String(r.telephone).replace(/\s/g, '')}`} className="touch-target" style={{ display: 'flex', alignItems: 'center', minHeight: 24, width: 'fit-content', fontSize: 'var(--t1)', color: 'var(--text2)', textDecoration: 'none' }}>
                  {r.telephone}
                </a>
              )}
            </div>
            <div style={{ display: 'flex', gap: 12, marginTop: 'auto' }}>
              <Btn disabled={enCours === r.id} onClick={() => traiter(r, 'refus')}>Refuser</Btn>
              <Btn variant="success" data-tuto="resa-confirmer" disabled={enCours === r.id} onClick={() => traiter(r, 'confirmation')}>{enCours === r.id ? '…' : 'Confirmer'}</Btn>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
