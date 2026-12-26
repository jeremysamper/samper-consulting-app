import { ArrowLeft } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';

// La tête d'un fil ou d'une fiche : « Retour » en toutes lettres au téléphone et
// dans le panneau, le rond, le nom, puis le rôle ou les participants.
export default function TeteFil({ repere, nom, nomDonnee = false, detail, onRetour }) {
  return (
    <div className="msg-fil-tete">
      {onRetour && (
        <Btn onClick={onRetour} style={{ minHeight: 44, flexShrink: 0 }}>
          <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>Retour</span>
        </Btn>
      )}
      {repere}
      {nom && (
        <span className="msg-fil-noms">
          <span className="msg-fil-nom" data-no-translate={nomDonnee ? '' : undefined}>{nom}</span>
          {detail && <span className="msg-fil-detail">{detail}</span>}
        </span>
      )}
    </div>
  );
}
