import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre } from '../../components/ui/Fenetres.jsx';

// Lot B, B2 : les recettes des cartes qui ne sont pas dans la liste de
// l'inventaire. Rien ne s'ajoute plus à l'ouverture du module : la personne
// qui prépare la liste les voit ici, toutes cochées, et décide. Aucun refus
// n'est retenu (L-6) : la phrase revient tant qu'elles manquent.

export default function FenetreRecettesCartes({ recettes, onAjouter, onClose }) {
  const [cochees, setCochees] = React.useState(() => new Set(recettes.map((r) => r.id)));
  const [envoi, setEnvoi] = React.useState(false);
  const basculer = (id) => setCochees((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const choisies = recettes.filter((r) => cochees.has(r.id));
  const ajouter = async () => {
    if (!choisies.length || envoi) return;
    setEnvoi(true);
    try { await onAjouter(choisies); } finally { setEnvoi(false); }
  };
  return (
    <Fenetre
      id="inventaire-recettes-cartes"
      titre="Recettes des cartes"
      onClose={onClose}
      largeur={460}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={ajouter} disabled={!choisies.length || envoi}>
            <span><span>Ajouter</span> <span data-no-translate="">{choisies.length}</span> <span>{choisies.length > 1 ? 'recettes' : 'recette'}</span></span>
          </Btn>
        </>
      )}
    >
      <p className="phrase" style={{ paddingTop: 0 }}>Comptées en pièces, une pièce par portion.</p>
      <div className="cases cases--une" style={{ maxHeight: '50vh', overflowY: 'auto' }}>
        {recettes.map((r) => (
          <label key={r.id}>
            <input type="checkbox" checked={cochees.has(r.id)} onChange={() => basculer(r.id)} />
            <span data-no-translate>{r.nom}</span>
          </label>
        ))}
      </div>
    </Fenetre>
  );
}
