import { useState, useEffect } from 'react';
import { Btn, Compte, Etat, GroupeListe, Rangee } from '../../components/ui/index.jsx';
import { useReservations } from '../../hooks/useReservations.js';
import { formatDateLongue } from '../../utils/dateHelpers.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { metaStatut } from './statutsReservation.js';

// ═════════════════════════════════════════════════════════════════════════════
// Recherche d'une réservation par nom ou téléphone, toutes dates confondues.
//
// Sans elle, retrouver quelqu'un supposait de connaître sa date - or quand il
// rappelle pour décaler ou ajouter deux couverts, c'est précisément
// l'information qui manque. La recherche balaie donc tout l'établissement, et
// range les résultats à venir avant les passés : on cherche presque toujours
// une réservation future.
// ═════════════════════════════════════════════════════════════════════════════

const DEBOUNCE_MS = 300;
const TON_STATUT = { demande: 'warning', arrive: 'success', no_show: 'danger' };
const N = ({ children }) => <span data-no-translate="">{children}</span>;

export default function RechercheResas({
  etablissementId, terme, refreshKey = 0, onOuvrir, onAllerAuJour,
}) {
  const reservations = useReservations(etablissementId);
  const [resultats, setResultats] = useState(null);
  const [loading,   setLoading]   = useState(false);
  const [error,     setError]     = useState(null);

  useEffect(() => {
    const t = String(terme || '').trim();
    if (t.length < 2) { setResultats(null); setError(null); return undefined; }

    // Annulé à chaque frappe : sans ça, taper « Dupont » lance six requêtes
    // dont les réponses peuvent revenir dans le désordre.
    let vivant = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      const { data, error: err } = await reservations.search(t);
      if (!vivant) return;
      setLoading(false);
      if (err) { setError(err); setResultats(null); return; }
      setResultats(data);
    }, DEBOUNCE_MS);

    return () => { vivant = false; clearTimeout(timer); };
  }, [terme, reservations, refreshKey]);

  const t = String(terme || '').trim();
  if (t.length < 2) return <p className="phrase">Écrivez au moins deux caractères d’un nom ou d’un téléphone.</p>;
  if (error) return <p className="phrase" data-ton="danger" role="alert">{error}</p>;
  if (loading || resultats === null) return <p className="phrase">Recherche…</p>;
  if (resultats.length === 0) {
    return (
      <p className="phrase">
        <span>Aucun résultat pour</span> « <N>{t}</N> ». <span>Essayez un nom ou un numéro de téléphone. Les réservations annulées sont exclues.</span>
      </p>
    );
  }

  const auj = zurichToday();
  const groupes = [
    { titre: 'À venir', liste: resultats.filter((r) => r.date_service >= auj).sort((a, b) => a.date_service.localeCompare(b.date_service)) },
    { titre: 'Passées', liste: resultats.filter((r) => r.date_service < auj) },
  ].filter((g) => g.liste.length > 0);

  return groupes.map(({ titre, liste }) => (
    <GroupeListe key={titre} titre={<Compte titre={titre} n={liste.length} />}>
      {liste.map((r) => {
        const statut = r.statut || 'confirme';
        const nb = Number(r.nb_couverts) || 0;
        return (
          <Rangee
            key={r.id}
            titre={<><N>{r.nom}</N> <span className="resa-nb"><N>{nb}</N> <span>{nb > 1 ? 'couverts' : 'couvert'}</span></span></>}
            detail={<><span>{formatDateLongue(r.date_service)}</span>, <N>{(r.heure_arrivee || '').slice(0, 5)}</N>{r.telephone && <>, <N>{r.telephone}</N></>}</>}
            droite={statut !== 'confirme' ? <Etat ton={TON_STATUT[statut]}>{metaStatut(statut).court}</Etat> : null}
            geste={<Btn title="Ouvrir cette journée" onClick={() => onAllerAuJour(r.date_service)}>Voir le jour</Btn>}
            onClick={() => onOuvrir(r)}
          />
        );
      })}
    </GroupeListe>
  ));
}
