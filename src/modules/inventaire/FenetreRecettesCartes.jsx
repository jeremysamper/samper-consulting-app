import React from 'react';
import { Fenetre, st as stFenetre } from '../../components/ui/Fenetres.jsx';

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
          <button type="button" style={stFenetre.secondaire} onClick={onClose}>Annuler</button>
          <button type="button" style={stFenetre.primaire} onClick={ajouter} disabled={!choisies.length || envoi}>
            Ajouter <span>{choisies.length}</span>
          </button>
        </>
      )}
    >
      <p style={st.phrase}>Elles se comptent en pièces, une pièce par portion de la fiche.</p>
      <div style={st.liste} data-cadre="">
        {recettes.map((r) => (
          <label key={r.id} style={st.ligne}>
            <input type="checkbox" checked={cochees.has(r.id)} onChange={() => basculer(r.id)} style={st.case} />
            <span data-no-translate style={st.nom}>{r.nom}</span>
          </label>
        ))}
      </div>
    </Fenetre>
  );
}

const st = {
  phrase: { margin: '0 0 12px', fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45 },
  liste: { display: 'flex', flexDirection: 'column', maxHeight: '50vh', overflowY: 'auto' },
  ligne: { display: 'flex', alignItems: 'center', gap: 12, minHeight: 'var(--ligne)', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)', cursor: 'pointer' },
  case: { width: 20, height: 20, flexShrink: 0, cursor: 'pointer' },
  nom: { fontSize: 'var(--t2)', color: 'var(--text)', minWidth: 0, wordBreak: 'break-word' },
};
