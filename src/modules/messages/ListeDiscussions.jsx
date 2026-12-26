import { Btn } from '../../components/ui/index.jsx';
import { useShell } from '../../layouts/ShellContext.js';
import { roles as roleConfig } from '../moduleConfig.js';
import { formatListDate, fullName } from './conversations.js';
import LigneMessagerie from './LigneMessagerie.jsx';
import Repere from './Repere.jsx';

export const libelleRole = (role) => roleConfig[role]?.label || role || '';

// Le vide d'une liste : ce qui se charge, une lecture en échec, une recherche
// sans résultat, ou personne à qui écrire.
export function VideListe({ etat, search, onReessayer }) {
  if (etat === 'erreur') {
    return (
      <div className="msg-vide">
        <p>Nous n’avons pas pu récupérer les messages. Vérifiez votre connexion.</p>
        <Btn onClick={onReessayer}>Réessayer</Btn>
      </div>
    );
  }
  if (etat === 'chargement') return <p className="msg-vide">Chargement…</p>;
  return <p className="msg-vide">{search ? 'Nous n’avons trouvé aucun compte.' : 'Vous n’avez aucun contact disponible.'}</p>;
}

// Les conversations à deux de l'établissement ouvert, puis les personnes à qui
// l'on n'a pas encore écrit. En tête, les messages non lus qui attendent dans un
// autre établissement : toucher la ligne ouvre cet établissement. Sans elle, le
// compteur de la barre du haut resterait allumé sans raison visible.
export default function ListeDiscussions({ conv, userId, filId, search = '', onOuvrir }) {
  const shell = useShell();
  const { conversations, nouvelles, ailleurs } = conv.discussions;
  const autres = search ? [] : ailleurs
    .map((a) => ({ ...a, etab: (shell?.etablissements || []).find((e) => e.id === a.id) })).filter((a) => a.etab);
  if (conv.etat !== 'pret' || (!conversations.length && !nouvelles.length && !autres.length)) {
    return <VideListe etat={conv.etat} search={search} onReessayer={conv.relire} />;
  }
  const ligne = ({ id, profile, last, unread }) => (
    <LigneMessagerie
      key={id}
      repere={<Repere profile={profile} />}
      nom={fullName(profile)} nomDonnee
      date={last ? formatListDate(last.createdAt) : null}
      deMoi={last?.senderId === userId}
      apercu={last ? last.message : libelleRole(profile.role)} apercuDonnee={Boolean(last)}
      brouillon={filId === id ? '' : conv.brouillons[id]}
      nonLus={unread}
      actif={filId === id}
      onClick={() => onOuvrir(id)}
    />
  );
  return (
    <>
      {autres.length > 0 && <h2 className="msg-rubrique">Autres établissements</h2>}
      {autres.map(({ id, etab, nonLus }) => (
        <LigneMessagerie
          key={id} repere={<Repere picto="etablissement" />} nom={etab.nom} nomDonnee
          apercu={nonLus > 1 ? 'Nouveaux messages' : 'Nouveau message'} nonLus={nonLus}
          onClick={() => shell.setEtablissement(etab)}
        />
      ))}
      {conversations.length > 0 && <h2 className="msg-rubrique">Conversations</h2>}
      {conversations.map(ligne)}
      {nouvelles.length > 0 && <h2 className="msg-rubrique">Nouvelle conversation</h2>}
      {nouvelles.map(ligne)}
    </>
  );
}
