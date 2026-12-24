import React from 'react';
import { FileText } from 'lucide-react';
import { Btn, Compte, GroupeListe, Rangee } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { canManageModule } from '../../data/demoData.js';
import { userDisplayName } from '../../utils/userDisplay.js';
import BandeauNonActualise from '../previsions/BandeauNonActualise.jsx';
import FenetreNote from './FenetreNote.jsx';
import { STATUT_TRAITE, chf, dateSuisse, sections } from './regles.js';
import { changerStatut, estPdf, liensPhotos, messageNote, useNotesFrais } from './notesFraisService.js';
import './notesFrais.css';

// ─────────────────────────────────────────────────────────────────────────────
// Notes de frais (18.12.2026, catégorie Administratif). Une personne
// photographie son ticket et note son total ; la note attend « À traiter »
// jusqu'à ce que la direction la passe « Traitées ». Chaque liste dit le total
// de ses notes. « À traiter » est le bandeau pétrole de ce qui attend un
// geste ; sans rien à traiter, il redevient blanc.
//
// Qui gère (case « Modifier » du module, consultant et patron par défaut)
// voit les notes de toute l'équipe et les traite ; les autres voient les
// leurs, et les corrigent tant qu'elles sont à traiter. La base tient la même
// règle (migration 20261218_notes_de_frais).
// ─────────────────────────────────────────────────────────────────────────────

const TRAITEES_VISIBLES = 20;

export default function NotesFrais({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const userId = user?.id || null;
  const gere = canManageModule(user?.role, 'notes_frais');
  const { statut, notes, echec, relire } = useNotesFrais(etabId);
  // Sans le droit « gérer », la base ne rend que ses propres notes (politique
  // notes_frais_select) ; l'écran suit la même règle, totaux compris.
  const visibles = React.useMemo(
    () => (gere ? notes : notes.filter((n) => n.creePar === userId)),
    [notes, gere, userId],
  );
  const { aTraiter, traitees } = React.useMemo(() => sections(visibles), [visibles]);

  // Fenêtre ouverte : { nouvelle: true } ou la note telle qu'elle était au
  // toucher (le formulaire ne se remet pas à zéro sur une relecture).
  const [fenetre, setFenetre] = React.useState(null);
  const [toutesTraitees, setToutesTraitees] = React.useState(false);
  const [enTraitement, setEnTraitement] = React.useState({});

  const traiteesAffichees = toutesTraitees ? traitees.notes : traitees.notes.slice(0, TRAITEES_VISIBLES);

  // Vignettes : liens signés des photos affichées, en un appel.
  const [vignettes, setVignettes] = React.useState({});
  const chemins = React.useMemo(
    () => [...aTraiter.notes, ...traiteesAffichees].map((n) => n.photoPath).filter((p) => p && !estPdf(p)),
    [aTraiter.notes, traiteesAffichees],
  );
  const cleChemins = chemins.join('|');
  React.useEffect(() => {
    let vivant = true;
    const manquants = chemins.filter((p) => !(p in vignettes));
    if (!manquants.length) return undefined;
    liensPhotos(manquants).then((liens) => {
      if (!vivant) return;
      setVignettes((v) => ({ ...v, ...Object.fromEntries(manquants.map((p) => [p, liens[p] || null])) }));
    });
    return () => { vivant = false; };
  }, [cleChemins]);

  const traiter = async (note) => {
    if (enTraitement[note.id]) return;
    setEnTraitement((e) => ({ ...e, [note.id]: true }));
    const { error } = await changerStatut(note, STATUT_TRAITE);
    setEnTraitement((e) => { const { [note.id]: _retire, ...reste } = e; return reste; });
    relire();
    if (error) notify(messageNote(error), 'error');
    else notify('La note est traitée.', 'success');
  };

  if (statut === 'absent') {
    return (
      <div className="ndf-page"><p className="phrase">Les notes de frais ne sont pas disponibles pour le moment.</p></div>
    );
  }

  const chargement = statut === 'chargement';
  const lignes = (notes, action = null) => (
    <Lignes notes={notes} vignettes={vignettes} montrerAuteur={gere} onOuvrir={(n) => setFenetre({ note: n })} action={action} />
  );
  // Ce que dit le bandeau quand il n'a pas de note à montrer. À la première
  // visite d'une personne de l'équipe : le geste, en deux phrases.
  let phrase = null;
  if (statut === 'erreur') phrase = "Nous n’avons pas pu récupérer les notes. Nouvel essai en cours.";
  else if (chargement) phrase = 'Chargement…';
  else if (!aTraiter.nombre && gere) phrase = 'Vous n’avez aucune note à traiter.';
  else if (!aTraiter.nombre && traitees.nombre) phrase = "Vous n’avez aucune note à traiter.";
  else if (!aTraiter.nombre) phrase = 'Photographiez le ticket et notez son total. La direction le traite ensuite.';

  return (
    <div className="ndf-page">
      <div className="pile">
        {echec && statut === 'pret' && <BandeauNonActualise onRetry={relire} />}

        <section className={`bandeau${phrase ? '' : ' ton-nuit'}`} aria-label="À traiter" data-ndf="a-traiter">
          <div className="ndf-tete">
            <div>
              <h2 className="groupe-titre">{phrase ? 'À traiter' : <Compte titre="À traiter" n={aTraiter.nombre} />}</h2>
              {phrase ? <span className="couleur-sous">{phrase}</span> : (
                <span className="couleur-chiffre"><span className="couleur-valeur" data-no-translate="">{chf(aTraiter.total)}</span><span className="couleur-unite">CHF</span></span>
              )}
            </div>
            {statut === 'erreur' && <Btn onClick={relire}>Réessayer</Btn>}
            <Btn variant="primary" onClick={() => setFenetre({ nouvelle: true })}>Nouvelle note</Btn>
          </div>
          {!phrase && (
            <div className={aTraiter.nombre > 1 ? 'deux-colonnes' : undefined}>
              {lignes(aTraiter.notes, gere ? (n) => (
                <Btn variant="success" onClick={() => traiter(n)} disabled={Boolean(enTraitement[n.id])}>
                  {enTraitement[n.id] ? 'En cours…' : 'Traiter'}
                </Btn>
              ) : null)}
            </div>
          )}
        </section>

        {statut !== 'erreur' && !chargement && traitees.nombre > 0 && (
          <GroupeListe
            titre={<Compte titre="Traitées" n={traitees.nombre} />} data-ndf="traitees"
            outils={<span data-no-translate="" className="ndf-montant">CHF {chf(traitees.total)}</span>}
          >
            {lignes(traiteesAffichees)}
            {!toutesTraitees && traitees.nombre > TRAITEES_VISIBLES && (
              <Rangee titre="Afficher toutes les notes traitées" droite={traitees.nombre} onClick={() => setToutesTraitees(true)} />
            )}
          </GroupeListe>
        )}
      </div>

      {fenetre && (
        <FenetreNote
          key={fenetre.note?.id || 'nouvelle'}
          note={fenetre.note || null}
          etabId={etabId}
          userId={userId}
          gere={gere}
          onEcrit={relire}
          onClose={() => setFenetre(null)}
        />
      )}
    </div>
  );
}
// Les lignes d'une liste. Une ligne s'ouvre au toucher ; « Traiter » est son seul
// autre contrôle, pour qui gère. La place de la photo n'est gardée que si une
// note de la liste en a une.
function Lignes({ notes, vignettes, montrerAuteur, onOuvrir, action = null }) {
  const avecPhotos = notes.some((n) => n.photoPath);
  return notes.map((n) => (
    <Rangee
      key={n.id} brut titre={n.libelle || dateSuisse(n.dateTicket)} onClick={() => onOuvrir(n)} data-note={n.id}
      avant={avecPhotos ? <Photo chemin={n.photoPath} lien={n.photoPath ? vignettes[n.photoPath] : null} /> : null}
      detail={(
        <>
          <span data-no-translate="">{[n.libelle ? dateSuisse(n.dateTicket) : null, montrerAuteur ? userDisplayName(n.creePar) : null].filter(Boolean).join(', ')}</span>
          {!n.photoPath && <>, <span>sans photo</span></>}
        </>
      )}
      droite={<span className="ndf-montant" data-no-translate="">{chf(n.montant)}</span>}
      geste={action ? action(n) : null}
    />
  ));
}

function Photo({ chemin, lien }) {
  return (
    <span className="ndf-photo" aria-hidden="true">
      {lien ? <img src={lien} alt="" loading="lazy" decoding="async" /> : (estPdf(chemin) && <FileText size={20} strokeWidth={1.75} />)}
    </span>
  );
}
