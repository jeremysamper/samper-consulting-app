import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { MAX_MESSAGE_EQUIPE } from './filsEquipe.js';
import FilMessages from './FilMessages.jsx';
import Repere from './Repere.jsx';
import TeteFil from './TeteFil.jsx';
import ZoneSaisie from './ZoneSaisie.jsx';

// Un fil d'équipe (plan 15, D5) : les mêmes pièces qu'une conversation à deux,
// avec le nom de chaque auteur.
//
// Un message peut nommer des personnes (mentions) : « Écrire à l'équipe du
// soir » pose d'office celles qui travaillent ce soir, dans le fil Toute
// l'équipe. La base vérifie que chaque nom est une personne de l'établissement.
//   mentions   leurs prénoms, montrés au-dessus du champ
export default function FilEquipe({
  canal, libelle, detail, messages, repere, nomDe, userId, composerRef, texte, onTexte, onEnvoyer, envoi,
  mentions = [], onRetirerMentions, onRetour, court = false, cible = 44,
}) {
  const lignes = React.useMemo(
    () => messages.map((m) => ({ id: m.id, auteur: m.createdBy, createdAt: m.createdAt, texte: m.contenu, pour: (m.mentions || []).map(nomDe) })),
    [messages, nomDe],
  );
  return (
    <>
      <TeteFil repere={<Repere picto={canal} />} nom={libelle} detail={detail} onRetour={onRetour} />
      <FilMessages
        key={canal} messages={lignes} moi={userId} repere={repere} nomDe={nomDe} label={libelle} cible={cible}
        vide={<p className="msg-vide">Aucun message pour l’instant. Vous pouvez écrire le premier.</p>}
      />
      <ZoneSaisie
        champRef={composerRef} texte={texte} onTexte={onTexte} onEnvoyer={onEnvoyer} envoi={envoi}
        placeholder={`Écrire au fil ${libelle}…`} label={`Message pour le fil ${libelle}`}
        max={MAX_MESSAGE_EQUIPE} cible={cible} court={court}
        avant={mentions.length > 0 && (
          <div className="msg-mentions" data-mentions="">
            <span><span>Pour l’équipe du soir :</span>{' '}<span data-no-translate>{mentions.join(', ')}</span></span>
            <Btn onClick={onRetirerMentions} style={{ minHeight: cible, flexShrink: 0 }}>Retirer les noms</Btn>
          </div>
        )}
      />
    </>
  );
}
