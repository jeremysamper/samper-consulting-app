import React from 'react';
import { BoutonFleche, Btn, CarteRepere, Panneau } from '../../components/ui/index.jsx';
import { zurichNowMinutes, zurichToday } from '../../utils/zurichTime.js';
import { demanderEcran } from '../../services/demandeEcran.js';
import { navigateToPage } from '../../services/navigationService.js';

// Pièces communes aux accueils des quatre espaces : le bandeau et ses états
// (en cours de lecture, en échec avec reprise, vide), la ligne qui ouvre sa
// fiche, le point de couleur d'un état.

// Jour et heure de Zurich, relus chaque minute : un accueil ouvert à minuit
// change de jour sans rechargement.
export function useMoment() {
  const lire = () => ({ jour: zurichToday(), minutes: zurichNowMinutes(), iso: new Date().toISOString() });
  const [moment, setMoment] = React.useState(lire);
  React.useEffect(() => {
    const id = setInterval(() => setMoment(lire()), 60000);
    return () => clearInterval(id);
  }, []);
  return moment;
}

// Ouvre la page d'un module, sur une fiche ou un écran quand il en est donné.
export function allerA(page, demande = null) {
  if (demande) demanderEcran(page, demande);
  navigateToPage(page);
}

// État commun à plusieurs lectures. Chaque module dit ses états avec ses mots.
const EN_COURS = new Set(['loading', 'chargement']);
const EN_ECHEC = new Set(['error', 'erreur']);
export function etatDesLectures(...statuts) {
  if (statuts.some((s) => EN_ECHEC.has(s))) return 'erreur';
  if (statuts.some((s) => EN_COURS.has(s))) return 'lecture';
  return 'pret';
}

export function Carte({ titre, compte = null, onOuvrir, libelleOuvrir, etat = 'pret', onReessayer, echec = 'Nous n’avons pas pu récupérer ces informations.', vide = null, ton = null, className = '', children, ...props }) {
  const id = React.useId();
  // Un bandeau de couleur garde la sienne quand il a quelque chose à dire.
  const couleur = ton && etat === 'pret' && !vide ? ` ton-${ton}` : '';
  return (
    <Panneau as="section" className={`esp-carte${couleur} ${className}`} aria-labelledby={id} {...props}>
      <div className="esp-carte-tete">
        <h3 id={id} className="esp-carte-titre">
          <span>{titre}</span>
          {compte != null && etat === 'pret' && <span className="esp-compte" data-no-translate="">{compte}</span>}
        </h3>
        <BoutonFleche onClick={onOuvrir} libelle={libelleOuvrir} />
      </div>
      <div className="esp-corps">
        {etat === 'lecture' && <p className="esp-muet" role="status">Chargement…</p>}
        {etat === 'erreur' && (
          <div className="esp-echec" role="alert">
            <p className="esp-muet">{echec}</p>
            {onReessayer && <Btn small onClick={onReessayer}>Réessayer</Btn>}
          </div>
        )}
        {etat === 'pret' && (vide ? <p className="esp-muet">{vide}</p> : children)}
      </div>
    </Panneau>
  );
}

// Les chiffres d'un service, dans un seul bandeau bleu : la même pièce en
// cuisine et en salle. Chaque chiffre a son picto et son mot, tous de la même
// taille et sur la même ligne. Pendant une lecture, le bandeau garde sa place.
//   chiffres : [{ Icone, valeur, libelle, ...props }]
export function BandeauChiffres({ chiffres, enLecture = false, note = null, ...props }) {
  const n = chiffres.length;
  return (
    <section className="esp-reperes ton-nuit" style={{ '--rep-n': n, '--rep-tel': n === 3 ? 3 : 2 }} aria-busy={enLecture || undefined} {...props}>
      {chiffres.map(({ valeur, libelle, ...repere }) => (
        <CarteRepere key={libelle} valeur={enLecture ? '…' : valeur} libelle={libelle} {...repere} />
      ))}
      {note && <p className="esp-muet esp-reperes-note">{note}</p>}
    </section>
  );
}

// Un chiffre et son mot, dans la rangée de chiffres d'un bandeau.
export const Chiffre = ({ valeur, libelle, total = false, ...props }) => (
  <span className={total ? 'esp-chiffre esp-chiffre--total' : 'esp-chiffre'}>
    <span className="esp-chiffre-valeur" data-no-translate="" {...props}>{valeur}</span>
    {libelle && <span>{libelle}</span>}
  </span>
);

// Une ligne : un bouton quand elle ouvre une fiche, sinon un simple rang.
export function Ligne({ onClick, repere, titre, detail, droite, ...props }) {
  const contenu = (
    <>
      {repere != null && <span className="esp-ligne-repere" data-no-translate="">{repere}</span>}
      <span className="esp-ligne-corps">
        <span className="esp-ligne-titre">{titre}</span>
        {detail && <span className="esp-ligne-detail">{detail}</span>}
      </span>
      {droite && <span className="esp-ligne-droite">{droite}</span>}
    </>
  );
  if (!onClick) return <li className="esp-rang" {...props}><div className="esp-ligne">{contenu}</div></li>;
  return <li className="esp-rang" {...props}><button type="button" className="esp-ligne esp-ligne--bouton" onClick={onClick}>{contenu}</button></li>;
}

export const Liste = ({ children, className = '' }) => <ul className={`esp-liste ${className}`}>{children}</ul>;

// Un état se dit par un point de couleur et un mot.
export function Etat({ ton = 'neutre', children }) {
  return <span className="esp-etat" data-ton={ton}><span className="esp-point" aria-hidden="true" />{children}</span>;
}

// Un nombre et son mot, chacun dans son nœud.
export const Nombre = ({ children }) => <span className="esp-nombre" data-no-translate="">{children}</span>;

// « 1 couvert », « 2 couverts » : le nombre et son mot, accordés.
export const Compte = ({ n, un, des }) => <><Nombre>{n}</Nombre> <span>{Math.abs(Number(n)) > 1 || Number(n) === 0 ? des : un}</span></>;

// Une liste longue montre ses premières lignes, le reste se déplie sur place.
export function useDepli(lignes, max) {
  const [tout, setTout] = React.useState(false);
  const reste = Math.max(0, lignes.length - max);
  return {
    vues: tout ? lignes : lignes.slice(0, max),
    bouton: reste > 0 ? (
      <button type="button" className="esp-depli" aria-expanded={tout} onClick={() => setTout((v) => !v)}>
        {tout ? 'Réduire la liste' : <><span>Voir la suite</span> <span data-no-translate="">({reste})</span></>}
      </button>
    ) : null,
  };
}

// Fermées par défaut : une page dont la garde n'est pas lue ne s'ouvre pas.
export const ouvrirSi = (permis, geste) => (permis ? geste : undefined);
