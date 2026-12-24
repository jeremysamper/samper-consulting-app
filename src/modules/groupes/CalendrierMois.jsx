import { isoDate } from '../../utils/dateHelpers.js';
import { metaStatut, metaType, rangStatut, typeMenu } from './typesGroupe.js';

// ─────────────────────────────────────────────────────────────────────────────
// Calendrier d'un mois entier, lisible d'un coup d'œil sur l'iPad du passe
// comme sur un téléphone.
//
// Une case = un jour, une semaine = une rangée, sur un seul fond. Un groupe
// s'écrit dans son jour, son nom en gras, et
// un point dit son état : rouge (pas encore lu), orange (lu, pas préparé),
// vert (prêt). Une date gardée pour un client (`options`) porte un cercle vide
// et passe après les groupes : elle n'est pas encore à préparer. Rien d'autre ne porte de couleur, c'est ce qui laisse le mois se
// lire tout seul, de loin, sur l'iPad du passe. Plusieurs groupes le même jour :
// le moins avancé d'abord. Le dessin est dans groupes.css (.cal).
//
// TOUTE LA CASE est la cible tactile, pas le nom : à 50 px de large sur un
// téléphone, viser une étiquette de 14 px de haut est un tap raté sur deux.
// Le parent décide de ce qu'ouvre un tap selon le nombre de groupes du jour.
//
// Trois densités, choisies par le parent d'après la largeur réelle du
// calendrier : 'large' (iPad couché, bureau) « Mariage Dupont, 120 couverts,
// 19:00 », 'moyenne' (iPad debout) « Mariage Dupont, 120 couverts », 'compacte'
// (téléphone) « AD1, 120p ». Dans les trois, le numéro du menu est un élément
// à part qui ne rétrécit pas : c'est le nom du type qui cède (ellipse), jamais
// le « n°4 » - « mariage n°4 » est le vocabulaire de la maison.
//
// Sept colonnes en minmax(0, 1fr) : sans le plancher à 0, une étiquette longue
// élargit sa colonne et le mois déborde de l'écran (la page ne doit jamais
// défiler horizontalement).
// ─────────────────────────────────────────────────────────────────────────────

const JOURS_LONGS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const JOURS_COURTS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const JOURS_ARIA = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

// Grille du mois : semaines complètes du lundi au dimanche. Les jours des mois
// voisins sont rendus (la grille reste rectangulaire) mais vides et éteints.
function grilleDuMois(annee, mois) {
  const premier = new Date(annee, mois, 1);
  const decalage = (premier.getDay() + 6) % 7; // lundi = 0
  const nbJours = new Date(annee, mois + 1, 0).getDate();
  const nbCases = Math.ceil((decalage + nbJours) / 7) * 7;
  return Array.from({ length: nbCases }, (_, i) => {
    const d = new Date(annee, mois, 1 - decalage + i);
    return { iso: isoDate(d), jour: d.getDate(), dansLeMois: d.getMonth() === mois, colonne: i % 7 };
  });
}

export default function CalendrierMois({
  annee, mois, groupes, options = [], aujourdhui, densite = 'large', peutCreer = false, onJour,
}) {
  const compact = densite === 'compacte';
  const cases = grilleDuMois(annee, mois);

  const parJour = new Map();
  (groupes || []).forEach((g) => {
    if (!parJour.has(g.dateEvenement)) parJour.set(g.dateEvenement, []);
    parJour.get(g.dateEvenement).push(g);
  });
  const gardeesLe = (iso) => options.filter((o) => o.date === iso);

  const maxEtiquettes = compact ? 2 : 3;

  return (
    <div className="cal" data-densite={densite}>
      <div className="cal-tete" aria-hidden="true">
        {(compact ? JOURS_COURTS : JOURS_LONGS).map((j, i) => <div key={i}>{j}</div>)}
      </div>

      {/* Pas de role="grid" : ce motif promet une navigation aux flèches et
          remplacerait le rôle natif des boutons (VoiceOver n'annoncerait plus
          qu'un jour est activable). Des boutons étiquetés suffisent. */}
      <div className="cal-jours" role="group" aria-label="Calendrier des groupes">
        {cases.map((c) => {
          const duJour = c.dansLeMois
            ? (parJour.get(c.iso) || []).slice().sort((a, b) =>
              rangStatut(a.statut) - rangStatut(b.statut) || (a.heure || '').localeCompare(b.heure || ''))
            : [];
          const gardees = c.dansLeMois ? gardeesLe(c.iso) : [];
          const actif = c.dansLeMois && (duJour.length > 0 || gardees.length > 0 || peutCreer);
          const visibles = duJour.slice(0, maxEtiquettes);
          const gardeesVisibles = gardees.slice(0, maxEtiquettes - visibles.length);
          const reste = duJour.length + gardees.length - visibles.length - gardeesVisibles.length;
          const etat = {
            className: 'cal-jour',
            'data-hors': c.dansLeMois ? undefined : '',
            'data-aujourdhui': c.iso === aujourdhui ? '' : undefined,
            'data-passe': c.iso < aujourdhui ? '' : undefined,
          };

          const contenu = (
            <>
              <span className="cal-numero">{c.jour}</span>
              {visibles.map((g) => {
                // Le sigle devant un numéro est celui du menu : « G3 » pour un
                // anniversaire au menu Groupe 3.
                const type = metaType(typeMenu(g));
                const nomType = compact ? type.court : densite === 'moyenne' ? type.moyen : type.label;
                // Le client nomme la case dès qu'elle a la place (iPad, bureau) ;
                // au téléphone, le sigle du type et du menu, un code maison : pas
                // de traduction.
                return (
                  <span key={g.id} className="cal-groupe">
                    <span className="grp-point" style={{ color: metaStatut(g.statut).barre }} aria-hidden="true" />
                    <span className="cal-nom" data-no-translate={compact || g.nom ? '' : undefined}>
                      {!compact && g.nom
                        ? g.nom
                        : <>{(!compact && g.occasion) || nomType}{g.menuNumero ? (compact ? g.menuNumero : ` n°${g.menuNumero}`) : null}</>}
                    </span>
                    <span className="cal-couverts">
                      {g.nbPax}{compact ? 'p' : (g.nbPax > 1 ? ' couverts' : ' couvert')}{densite === 'large' && g.heure ? `, ${g.heure}` : ''}
                    </span>
                  </span>
                );
              })}
              {gardeesVisibles.map((o) => (
                <span key={o.id} className="cal-groupe">
                  <span className="grp-point grp-point--garde" aria-hidden="true" />
                  <span className="cal-nom" data-no-translate={compact || o.nom ? '' : undefined}>
                    {!compact && o.nom ? o.nom : compact ? metaType(o.type).court : metaType(o.type).label}
                  </span>
                  <span className="cal-couverts">
                    {compact ? (o.nb ? `${o.nb}p` : '') : 'date gardée'}
                  </span>
                </span>
              ))}
              {reste > 0 && <span className="cal-reste">+{reste}</span>}
            </>
          );

          if (!actif) return <div key={c.iso} {...etat}>{contenu}</div>;

          const d = new Date(c.iso + 'T00:00:00');
          const etiquetteAria = `${JOURS_ARIA[(d.getDay() + 6) % 7]} ${c.jour}, `
            + (duJour.length ? `${duJour.length} groupe${duJour.length > 1 ? 's' : ''}` : gardees.length ? 'date gardée' : 'aucun groupe, ajouter');

          return (
            <button key={c.iso} type="button" {...etat} aria-label={etiquetteAria} onClick={() => onJour?.(c.iso, duJour, gardees)}>
              {contenu}
            </button>
          );
        })}
      </div>
    </div>
  );
}
