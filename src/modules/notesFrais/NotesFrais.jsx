import React from 'react';
import { FileText, ReceiptText } from 'lucide-react';
import { Btn, Encadre, Panneau, ligneStyle } from '../../components/ui/index.jsx';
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
// jusqu'à ce que la direction la passe « Traitées ». Chaque section dit le
// total de ses notes.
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
      <div className="ndf-page">
        <Encadre ton="info" titre="Notes de frais">Les notes de frais ne sont pas encore installées sur la base de données.</Encadre>
      </div>
    );
  }

  return (
    <div className="ndf-page">
      <div className="ndf-grille">
        <div className="ndf-entete">
          <p className="ndf-intro">
            {gere
              ? "Les notes de frais de toute l'équipe. Marquez une note traitée une fois remboursée."
              : 'Photographiez le ticket et notez son total. La direction le traite ensuite.'}
          </p>
          <Btn variant="primary" onClick={() => setFenetre({ nouvelle: true })}>Nouvelle note</Btn>
        </div>

        {echec && statut === 'pret' && <BandeauNonActualise onRetry={relire} />}

        {statut === 'erreur' ? (
          <Panneau>
            <div className="ndf-vide">
              <span>Les notes n&apos;ont pas pu être lues. Nouvel essai en cours.</span>
              <Btn small onClick={relire}>Réessayer</Btn>
            </div>
          </Panneau>
        ) : (
          <div className="ndf-sections">
            <Section
              titre="À traiter"
              donnees={aTraiter}
              notes={aTraiter.notes}
              chargement={statut === 'chargement'}
              vide={gere ? 'Aucune note à traiter.' : "Vous n'avez aucune note à traiter."}
              vignettes={vignettes}
              montrerAuteur={gere}
              onOuvrir={(n) => setFenetre({ note: n })}
              action={gere ? (n) => (
                <Btn small variant="success" onClick={() => traiter(n)} disabled={Boolean(enTraitement[n.id])}>
                  {enTraitement[n.id] ? 'En cours…' : 'Traitée'}
                </Btn>
              ) : null}
            />
            <Section
              titre="Traitées"
              donnees={traitees}
              notes={traiteesAffichees}
              chargement={statut === 'chargement'}
              vide="Aucune note traitée pour l'instant."
              vignettes={vignettes}
              montrerAuteur={gere}
              onOuvrir={(n) => setFenetre({ note: n })}
              suite={!toutesTraitees && traitees.nombre > TRAITEES_VISIBLES ? (
                <button type="button" className="ndf-suite" onClick={() => setToutesTraitees(true)}>
                  Afficher toutes les notes traitées <span data-no-translate>({traitees.nombre})</span>
                </button>
              ) : null}
            />
          </div>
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

// Une section : son titre, le total de toutes ses notes et leur nombre, puis
// la liste. Une ligne s'ouvre au toucher ; « Traitée » est son seul autre
// contrôle, pour qui gère.
function Section({ titre, donnees, notes, chargement, vide, vignettes, montrerAuteur, onOuvrir, action = null, suite = null }) {
  return (
    <Panneau style={{ padding: 0, overflow: 'hidden' }}>
      <section className="ndf-section" aria-label={titre}>
        <header className="ndf-tete">
          <div className="ndf-tete-texte">
            <h2 className="ndf-titre">{titre}</h2>
            {!chargement && <span className="ndf-nombre" data-no-translate>{donnees.nombre}</span>}
          </div>
          <div className="ndf-total">
            <span className="ndf-total-libelle">Total</span>
            <span className="ndf-total-chiffre" data-no-translate>
              {chargement ? '…' : <>CHF {chf(donnees.total)}</>}
            </span>
          </div>
        </header>
        {chargement ? (
          <div className="ndf-vide">Chargement…</div>
        ) : notes.length === 0 ? (
          <div className="ndf-vide">{vide}</div>
        ) : (
          <div className="ndf-liste">
            {notes.map((n) => (
              <div key={n.id} style={{ ...ligneStyle(), paddingRight: action ? 14 : 0 }}>
                <button type="button" className="ndf-ligne" onClick={() => onOuvrir(n)}>
                  <Vignette chemin={n.photoPath} lien={n.photoPath ? vignettes[n.photoPath] : null} />
                  <span className="ndf-ligne-texte">
                    <span className="ndf-ligne-titre" data-no-translate>{n.libelle || dateSuisse(n.dateTicket)}</span>
                    <span className="ndf-ligne-detail" data-no-translate>
                      {[n.libelle ? dateSuisse(n.dateTicket) : null, montrerAuteur ? userDisplayName(n.creePar) : null].filter(Boolean).join(', ')}
                    </span>
                    {!n.photoPath && <span className="ndf-ligne-detail">Sans photo</span>}
                  </span>
                  <span className="ndf-ligne-montant" data-no-translate>{chf(n.montant)}</span>
                </button>
                {action ? action(n) : null}
              </div>
            ))}
            {suite}
          </div>
        )}
      </section>
    </Panneau>
  );
}

function Vignette({ chemin, lien }) {
  return (
    <span className="ndf-vignette" aria-hidden="true">
      {lien ? <img src={lien} alt="" loading="lazy" decoding="async" /> : (
        estPdf(chemin) ? <FileText size={18} strokeWidth={1.75} /> : <ReceiptText size={18} strokeWidth={1.75} />
      )}
    </span>
  );
}
