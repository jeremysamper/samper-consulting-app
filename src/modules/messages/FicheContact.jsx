import { Btn } from '../../components/ui/index.jsx';
import PhoneLink from '../../components/PhoneLink.jsx';
import { fullName } from './conversations.js';
import { libelleRole } from './ListeDiscussions.jsx';
import Repere from './Repere.jsx';
import TeteFil from './TeteFil.jsx';

// Fiche d'une personne (vue Contacts) : nom, rôle, numéro seulement si la base
// le rend (useTeamPhones : consultant et patron), puis les gestes vers elle.
// Écrire, puis Vocal (lot C3 : ouvre le fil et lance l'enregistrement dans le
// même geste, seulement si l'appareil sait enregistrer) ; Appeler (lot C4) se
// rangera à leur suite. Au téléphone, la fiche est un calque : « Retour » la
// referme, comme le geste retour. Ailleurs, elle prend la colonne de droite.
export default function FicheContact({ profile, tel, onEcrire, onVocal, onRetour, cible = 44 }) {
  return (
    <section role="region" aria-label="Fiche de contact" className="msg-fiche">
      <TeteFil repere={<Repere profile={profile} />} nom={fullName(profile)} nomDonnee detail={libelleRole(profile.role)} onRetour={onRetour} />
      <div className="msg-fiche-corps">
        {tel && (
          <dl className="donnees">
            <dt>Téléphone</dt>
            <dd><PhoneLink tel={tel} style={{ minHeight: cible, color: 'var(--lien)' }} /></dd>
          </dl>
        )}
        <div className="msg-fiche-gestes">
          <Btn variant="primary" onClick={onEcrire} style={{ minHeight: cible }}>Écrire</Btn>
          {onVocal && <Btn onClick={onVocal} style={{ minHeight: cible }}>Vocal</Btn>}
        </div>
      </div>
    </section>
  );
}
