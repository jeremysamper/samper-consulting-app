import React from 'react';
import { confirmLegacy, notifyLegacy } from '../../../legacy/legacyApi.js';
import { dbService } from '../../../services/dbService.js';
import { messageErreur } from '../../../utils/messageErreur.js';
import { ALLERGENES_OPTIONS } from '../../consultant-tools/ConsultantTools.constants.js';
import { Anneau, Btn } from '../../../components/ui/index.jsx';
import { Fenetre } from '../../../components/ui/Fenetres.jsx';
import '../../catalogue/catalogue.css';

// ─────────────────────────────────────────────────────────────────────────────
// Détection des allergènes de toutes les fiches (IA, consultant seul), dans
// Gérer de Cartes & Recettes. Reprise des Outils consultant : par lots de
// trois, ajoute sans retirer, interruptible. Les archivées ne sont pas
// analysées ; les cachées le sont (leurs allergènes comptent dans les plats).
// commandesRef : la détection part du menu « Gérer » de l'écran d'arrivée
// (commandesRef.current.lancer()) ; le composant ne rend que la fenêtre de son
// avancement. La refermer n'arrête rien : la fin se dit par un message.
// ─────────────────────────────────────────────────────────────────────────────

export default function DetectionAllergenes({ recettes = [], onFini, commandesRef }) {
  const legacySB = dbService.getBridge();
  const [progression, setProgression] = React.useState(null);
  const [cachee, setCachee] = React.useState(false);
  const [arret, setArret] = React.useState(false);
  const annulerRef = React.useRef(false);

  const lancer = async () => {
    const cibles = recettes.filter(r => r.statut !== 'archivée' && (r.ingredients || []).length > 0);
    if (!cibles.length) { notifyLegacy('Nous n’avons pas trouvé de fiche contenant des ingrédients à analyser.', 'info'); return; }
    if (!confirmLegacy(`Rechercher les allergènes de ${cibles.length > 1 ? `${cibles.length} fiches` : 'cette fiche'} ?\n\nSeuls les nouveaux allergènes seront ajoutés.`)) return;
    annulerRef.current = false;
    setArret(false);
    setCachee(false);
    setProgression({ fait: 0, total: cibles.length, ajoutes: 0 });
    let fait = 0;
    let ajoutes = 0;
    try {
      const { detectAllergens } = await import('../../../services/aiService.js');
      const valides = new Set(ALLERGENES_OPTIONS.map(a => a.id));
      for (let i = 0; i < cibles.length; i += 3) {
        if (annulerRef.current) break;
        const lot = cibles.slice(i, i + 3);
        const res = await Promise.allSettled(lot.map(async (r) => {
          const noms = (r.ingredients || []).map(x => x.nom).filter(Boolean);
          const out = await detectAllergens(noms, r.nom);
          const trouves = (out.allergenes || []).filter(id => valides.has(id));
          const actuels = r.allergenesIds || [];
          const fusion = [...new Set([...actuels, ...trouves])];
          const n = fusion.length - actuels.length;
          if (n > 0) await legacySB.db.upsertRecette({ ...r, allergenesIds: fusion });
          return n;
        }));
        res.forEach((x) => { fait += 1; if (x.status === 'fulfilled') ajoutes += x.value; });
        setProgression({ fait, total: cibles.length, ajoutes });
      }
    } catch (err) {
      notifyLegacy('Détection groupée interrompue. ' + messageErreur(err, 'recettes'), 'error');
    }
    setProgression(null);
    notifyLegacy(`${annulerRef.current ? 'Détection interrompue.' : 'Détection terminée.'} Fiches analysées : ${fait}. Allergènes ajoutés : ${ajoutes}.`, 'success');
    onFini?.();
  };

  // Sans dépendances : lancer lit la liste de fiches du rendu en cours.
  React.useImperativeHandle(commandesRef, () => ({ lancer: () => { if (progression) setCachee(false); else lancer(); } }));
  if (!progression || cachee) return null;
  return (
    <Fenetre
      id="detection-allergenes"
      titre="Détection des allergènes"
      onClose={() => setCachee(true)}
      largeur={440}
      pied={<Btn variant="danger" disabled={arret} onClick={() => { annulerRef.current = true; setArret(true); }}>{arret ? 'Arrêt en cours…' : 'Arrêter'}</Btn>}
    >
      <div className="imp-avance" role="status">
        <Anneau part={progression.total ? progression.fait / progression.total : 0} taille={56} />
        <span>
          <span data-no-translate="">{progression.fait}</span> <span>sur</span> <span data-no-translate="">{progression.total}</span> <span>fiches</span>
          <span className="rangee-detail"><span>Allergènes ajoutés :</span> <span data-no-translate="">{progression.ajoutes}</span></span>
        </span>
      </div>
    </Fenetre>
  );
}
