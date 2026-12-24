import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { ALLERGENES_LABELS } from '../../utils/allergenes.js';
import { LigneAllergenes } from '../../components/fiches/ColonnesFiches.jsx';
import AccordsFiche from './AccordsFiche.jsx';
import './fichesSalle.css';

// ─── VoletFiche : la fiche d'un plat, lue à droite de la liste ──────────────
// Demandé par Jérémy le 22.12.2026 pour Fiches salle : le serveur garde la
// carte sous les yeux et lit le plat à côté. Au téléphone, le même contenu
// prend tout l'écran (seule).
// enCause : les allergènes choisis dans le damier que cette fiche contient.
// retour : là où mène la flèche (« Entrées ») ; « Retour » sinon.
// Ordre de lecture : le plat et ses allergènes (toujours en tête), ce qu'on en
// dit au client, ce qu'il faut savoir avant de le proposer, le service, puis
// les accords.

// Date ISO (2026-10-14) en date suisse (14.10.2026) ; un autre texte passe tel quel.
export const dateSuisse = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10).split('-').reverse().join('.') : (v || ''));

export default function VoletFiche({
  fiche, photo = null, allergenes = [], enCause = [], champs, plats, boutons, jourBoutons,
  canEdit = false, peutPublier = false, publicationEnCours = false, onPublier, onModifier, onSupprimer, onRetour = null, retour = null, seule = false,
}) {
  // Une photo qui ne se charge pas ne laisse pas de trou : la fiche commence
  // au nom du plat. L'adresse en échec est retenue, une photo changée repart.
  const [srcEnEchec, setSrcEnEchec] = React.useState(null);
  const [srcLue, setSrcLue] = React.useState(null);
  // Plein écran (téléphone) : la fiche s'ouvre en haut, où que l'on soit dans
  // la liste. Le retour et Échap sont ceux d'useEcranModule.
  const hautRef = React.useRef(null);
  React.useLayoutEffect(() => {
    if (!seule) return;
    for (let el = hautRef.current?.parentElement; el; el = el.parentElement) if (el.scrollTop > 0) el.scrollTop = 0;
  }, [seule]);
  const brouillon = fiche.statut === 'brouillon';
  // Température et temps écrits en toutes lettres : la génération les rédige
  // en phrases (« Chaud, assiette chaude. Servir dans les 2 minutes »).
  const auService = [
    fiche.temperatureService && ['Température de service', fiche.temperatureService],
    champs.temps && fiche.tempsPreparation && ['Temps de préparation', fiche.tempsPreparation],
    fiche.dressageNotes && ['Notes de dressage / service', fiche.dressageNotes],
  ].filter(Boolean);

  return (
    <article className="fs-fiche" ref={hautRef} data-fiche-ouverte="">
      {onRetour && (
        <button type="button" className="fs-retour no-print" onClick={onRetour}>
          <ArrowLeft size={20} strokeWidth={1.75} aria-hidden="true" /><span>{retour || 'Retour'}</span>
        </button>
      )}
      {/* Le client ne peut pas en manger : dit avant tout le reste. */}
      {enCause.length > 0 && (
        <p className="fs-alerte" role="alert">
          <span>Contient :</span>{' '}
          {enCause.map((id, i) => <React.Fragment key={id}>{i > 0 && ', '}<span>{ALLERGENES_LABELS[id]}</span></React.Fragment>)}
        </p>
      )}
      {photo && srcEnEchec !== photo && <img className="fs-photo" data-lue={srcLue === photo ? '' : undefined} src={photo} alt="" width={1200} height={600} decoding="async" onLoad={() => setSrcLue(photo)} onError={() => setSrcEnEchec(photo)} />}
      <header className="fs-nom">
        <h2>{fiche.nom}</h2>
        {champs.allergenes && <LigneAllergenes ids={allergenes} className="fs-allergenes" />}
        {brouillon && <p className="fs-brouillon">Brouillon</p>}
        {canEdit && (
          <div className="fs-gestes no-print">
            {/* Plan 15, lot 5 : un brouillon se publie en un geste. */}
            {brouillon && peutPublier && <button type="button" className="cf-bouton cf-bouton--oui" onClick={onPublier} disabled={publicationEnCours}>{publicationEnCours ? 'Publication…' : 'Publier'}</button>}
            <button type="button" className="cf-bouton" onClick={onModifier}>Modifier</button>
            <button type="button" className="cf-bouton cf-bouton--non" onClick={onSupprimer}>Supprimer</button>
          </div>
        )}
      </header>

      <div className="fs-corps">
        {fiche.descriptionService && <p className="fs-description">{fiche.descriptionService}</p>}
        {fiche.infosService && (
          <p className="fs-info"><strong>Info service :</strong> {fiche.infosService}</p>
        )}
        {auService.length > 0 && (
          <section>
            <h3 className="fv-titre-section">Au service</h3>
            <dl className="fv-infos">
              {auService.map(([libelle, valeur]) => <div key={libelle}><dt>{libelle}</dt><dd>{valeur}</dd></div>)}
            </dl>
          </section>
        )}
        {champs.accords && <AccordsFiche fiche={fiche} plats={plats} boutons={boutons} jourBoutons={jourBoutons} canEdit={canEdit} enListe />}
        {fiche.modifie && <p className="fs-pied">Modifiée le <span data-no-translate="">{dateSuisse(fiche.modifie)}</span></p>}
      </div>
    </article>
  );
}
