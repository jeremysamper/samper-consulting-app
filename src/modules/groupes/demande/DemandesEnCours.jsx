import { useState } from 'react';
import { Phone } from 'lucide-react';
import { Btn, Rangee } from '../../../components/ui/index.jsx';
import { Resume } from './DemandeChamps.jsx';
import { JourProche, Moment } from './DemandeSuite.jsx';
import { trierDemandes } from './demande.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les demandes qui attendent quelqu'un, en tête du module : qui rappeler
// aujourd'hui d'abord, puis les dates gardées. On appelle d'un toucher, on
// reprend la demande en touchant sa ligne. En jaune : le bleu pétrole est aux
// groupes à venir, juste dessous (AlerteAnticipation.jsx).
// ─────────────────────────────────────────────────────────────────────────────

const VISIBLES = 4;

function Echeance({ d, aujourdhui }) {
  if (d.suite === 'confirmee') return <span>À confirmer</span>;
  if (d.statut === 'a_rappeler' && d.echeanceDate) {
    return d.echeanceDate < aujourdhui
      ? <span>{d.rdv ? 'Rendez-vous passé' : 'À rappeler'}</span>
      : <Moment mot={d.rdv ? 'Rendez-vous' : 'Rappeler'} date={d.echeanceDate} heure={d.echeanceHeure} aujourdhui={aujourdhui} />;
  }
  if (d.statut === 'option' && d.echeanceDate) {
    return d.echeanceDate < aujourdhui
      ? <span>Délai passé</span>
      : <span><span>Date gardée jusqu&apos;à</span> <JourProche date={d.echeanceDate} aujourdhui={aujourdhui} /></span>;
  }
  return <span>À terminer</span>;
}

// `surCetAppareil` : la table manque encore en base, aucun collègue ne les voit.
export default function DemandesEnCours({ demandes, aujourdhui, surCetAppareil = false, onOuvrir }) {
  const [tout, setTout] = useState(false);
  const triees = trierDemandes(demandes, aujourdhui);
  if (!triees.length) return null;
  const montrees = tout ? triees : triees.slice(0, VISIBLES);
  return (
    <section className="bandeau ton-soleil dmg-liste" aria-labelledby="dmg-liste-titre">
      <h2 id="dmg-liste-titre" className="groupe-titre" style={{ paddingBottom: 6 }}>Demandes en cours</h2>
      {surCetAppareil && <p className="phrase" style={{ paddingTop: 0 }}>Visibles sur cet appareil seulement.</p>}
      <div className={montrees.length > 1 ? 'deux-colonnes' : undefined}>
        {montrees.map((d) => (
          <Rangee
            key={d.id} brut={Boolean(d.nom)} titre={d.nom || 'Sans nom'} detail={<Resume d={d} />} droite={<Echeance d={d} aujourdhui={aujourdhui} />}
            onClick={() => onOuvrir(d)}
            geste={d.telephone ? (
              <a className="dmg-appel" href={`tel:${d.telephone.replace(/[^0-9+]/g, '')}`} aria-label="Appeler" title="Appeler"><Phone size={20} strokeWidth={1.75} aria-hidden="true" /></a>
            ) : <span className="dmg-appel" aria-hidden="true" />}
          />
        ))}
      </div>
      {triees.length > VISIBLES && (
        <Btn onClick={() => setTout((v) => !v)} aria-expanded={tout}>
          {tout ? <span>Voir moins de demandes</span> : <><span>Voir toutes les demandes</span> <span data-no-translate="">({triees.length})</span></>}
        </Btn>
      )}
    </section>
  );
}
