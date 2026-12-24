import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Btn } from '../ui/index.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Écran de tâche d'un module : l'en-tête puis l'écran lui-même (enfants).
// En-tête : « Retour » (le geste retour, Échap et ce bouton ramènent à
// l'accueil du module, cf. useEcranModule), titre, ligne d'état, puis les
// actions de l'écran dans une barre .module-actions posée dans le flux,
// jamais flottante. Le retour à l'accueil de l'app reste celui de la coque.
// Au téléphone, « Retour » n'est plus que sa flèche et les actions se calent à
// droite (.ecran-tete d'app.css).
//
//   <EcranTache titre="Je compte" etat={...} onRetour={retourAccueil} actions={<>...</>}>
//     {l'écran : grille, formulaire, liste, tel quel}
//   </EcranTache>
// ─────────────────────────────────────────────────────────────────────────────

// retour : le mot du bouton, quand l'écran ramène ailleurs qu'à l'accueil du
// module (« Retour à la semaine »).
// periode : la période affichée (NavPeriode), à la place du titre quand c'est
// elle que l'on cherche en arrivant (la semaine du planning) ; le titre reste lu
// par le lecteur d'écran.
export default function EcranTache({ titre, periode = null, etat, onRetour, retour = 'Retour', actions, children }) {
  return (
    <>
      <div style={st.enTete} className="no-print ecran-tete">
        <div style={st.gauche} className="ecran-tete-gauche">
          {/* Sans onRetour, l'écran est l'accueil de son module (Bons cadeaux) :
              le retour est celui de la coque. */}
          {onRetour && (
            <Btn variant="ghost" className="ecran-tete-retour" onClick={onRetour} style={st.retour} aria-label={retour}>
              <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>{retour}</span>
            </Btn>
          )}
          <div style={{ minWidth: 0 }}>
            {/* Un titre pour le lecteur d'écran, sous le h1 de la coque (nom du module). */}
            <h2 style={periode ? st.horsEcran : st.titre}>{titre}</h2>
            {periode}
            {etat && <div style={st.etat}>{etat}</div>}
          </div>
        </div>
        {actions && <div className="module-actions">{actions}</div>}
      </div>
      {children}
    </>
  );
}

const st = {
  enTete: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', minWidth: 0 },
  gauche: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 260px' },
  // 44 px au toucher comme à la souris : c'est le bouton le plus pressé du module.
  retour: { minHeight: 44, flexShrink: 0 },
  // Titre d'écran : --t4, graisse --g2 (les titres de carte sont en --g3).
  titre: { margin: 0, fontSize: 'var(--t4)', fontWeight: 'var(--g2)', fontFamily: 'var(--font)', color: 'var(--text)', lineHeight: 1.15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  etat: { fontSize: 'var(--t2)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.4 },
  horsEcran: { position: 'absolute', width: 1, height: 1, margin: 0, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' },
};
