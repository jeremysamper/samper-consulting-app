import React from 'react';
import { MAX_LENGTH, fullName } from './conversations.js';
import { libelleRole } from './ListeDiscussions.jsx';
import FilMessages from './FilMessages.jsx';
import Repere from './Repere.jsx';
import TeteFil from './TeteFil.jsx';
import ZoneSaisie from './ZoneSaisie.jsx';
import ZoneVocale from './ZoneVocale.jsx';

// Une conversation à deux, la même dans la page Messages et dans le panneau de la
// barre du haut. Le parent fournit la colonne qui la contient ; les messages, le
// brouillon et l'envoi viennent de useConversations (`conv`).
//
//   onRetour  « Retour » (téléphone, panneau)
//   court     zone de saisie à une seule touche (téléphone, panneau)
//   enregistreur, onVocal  messages vocaux (lot C3) : hors repos, la zone
//             vocale prend la place de la zone de saisie
//
// Quand on ne peut plus écrire à la personne (compte fermé, plus aucun
// établissement en commun), la conversation se relit et une phrase le dit.
export default function FilConversation({ conv, userId, composerRef, onEnvoyer, onRetour, court = false, cible = 44, enregistreur, onVocal }) {
  const { selected, thread, repere, brouillon, ecrire, envoi, supprimer } = conv;
  const messages = React.useMemo(() => thread.map((m) => ({ ...m, auteur: m.senderId, texte: m.message })), [thread]);
  const nom = fullName(selected);
  let bas;
  if (!selected.ouvert) {
    bas = <p className="msg-saisie msg-clos">Vous ne pouvez plus écrire à cette personne. La conversation reste lisible.</p>;
  } else if (enregistreur && enregistreur.etat !== 'repos') {
    bas = <ZoneVocale enregistreur={enregistreur} destinataire={selected} cible={cible} />;
  } else {
    bas = (
      <ZoneSaisie
        champRef={composerRef} texte={brouillon} onTexte={ecrire} onEnvoyer={onEnvoyer} envoi={envoi}
        placeholder={`Écrire à ${selected.prenom || nom}…`} label={`Message pour ${nom}`}
        max={MAX_LENGTH} cible={cible} court={court}
        onVocal={enregistreur?.disponible && onVocal ? onVocal : undefined}
      />
    );
  }
  return (
    <>
      <TeteFil repere={<Repere profile={selected} />} nom={nom} nomDonnee detail={libelleRole(selected.role)} onRetour={onRetour} />
      <FilMessages
        key={selected.id} messages={messages} moi={userId} repere={repere} suivi label="Conversation" cible={cible}
        onSupprimer={supprimer}
        vide={(
          <div className="msg-vide">
            <p>Vous pouvez écrire le premier message.</p>
            <p>Seuls vous et votre interlocuteur pourrez lire cette conversation.</p>
          </div>
        )}
      />
      {bas}
    </>
  );
}
