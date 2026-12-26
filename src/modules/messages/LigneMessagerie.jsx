import './messages.css';

// Une ligne de la messagerie, la même pour une personne, un fil d'équipe et un
// établissement, dans la page et dans le panneau de la barre du haut : le rond,
// le nom, la date, une ligne d'aperçu et le nombre de messages non lus. La ligne
// ouverte prend le gris du fil : elle s'y prolonge.
//   nomDonnee, apercuDonnee   un nom ou un message saisi : jamais traduit
//   deMoi                     le dernier message est le mien
//   brouillon                 un texte commencé, montré à la place de l'aperçu
export default function LigneMessagerie({
  repere, nom, nomDonnee = false, date, apercu, apercuDonnee = false, deMoi = false, brouillon = '', nonLus = 0, actif = false, onClick,
}) {
  const saisi = brouillon.trim();
  return (
    <button type="button" className="msg-ligne" onClick={onClick} aria-current={actif ? 'true' : undefined} data-non-lu={nonLus > 0 ? '' : undefined}>
      {repere}
      <span className="msg-ligne-corps">
        <span className="msg-ligne-haut">
          <span className="msg-nom-place"><span className="msg-nom" data-no-translate={nomDonnee ? '' : undefined}>{nom}</span></span>
          {date ? <span className="msg-date">{date}</span> : null}
        </span>
        <span className="msg-ligne-bas">
          {saisi ? (
            <span className="msg-apercu"><b>Brouillon :</b>{' '}<span data-no-translate>{saisi}</span></span>
          ) : (
            <span className="msg-apercu">{deMoi && <><span>Vous :</span>{' '}</>}<span data-no-translate={apercuDonnee ? '' : undefined}>{apercu}</span></span>
          )}
          {nonLus > 0 && (
            <span className="msg-non-lus" aria-label={nonLus > 1 ? `${nonLus} messages non lus` : '1 message non lu'}>{nonLus}</span>
          )}
        </span>
      </span>
    </button>
  );
}
