import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { semaineEnLettres } from '../../../supabase/functions/notifications/planningPublie.js';
import { messageConfirmation, messageErreurPublication } from './publicationPlanning.js';

// ─────────────────────────────────────────────────────────────────────────────
// Publication de la semaine (lot C de l'audit du planning) : l'état dans la
// barre de la semaine et son bouton, la marque d'un horaire changé depuis la
// publication, l'état d'une semaine côté employé. Les règles sont dans
// publicationPlanning.js.
//
// Traduction : chaque phrase fixe est son propre nœud (glossaire) ; les
// nombres vivent dans des nœuds data-no-translate.
// ─────────────────────────────────────────────────────────────────────────────

export const LIBELLES_CHANGEMENT = {
  ajoute: 'Ajouté depuis la publication',
  modifie: 'Modifié depuis la publication',
};

const point = {
  display: 'inline-block',
  width: 8,
  height: 8,
  borderRadius: 'var(--r-full)',
  background: 'var(--info-strong)',
  flexShrink: 0,
};

// Marque discrète d'un horaire ajouté ou modifié depuis la publication (grille,
// carte du téléphone). Le lecteur d'écran lit le libellé par aria-labelledby
// sur le nom de l'horaire ; le point lui-même est caché.
export function PointChangement({ type, style = null }) {
  if (!type) return null;
  return <span className="no-print" aria-hidden="true" title={LIBELLES_CHANGEMENT[type]} data-marque-publication={type} style={{ ...point, ...style }} />;
}

// Marque lisible (« Mes horaires ») : le point et sa phrase.
export function MarqueChangement({ type }) {
  if (!type) return null;
  return (
    <span data-marque-publication={type} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--t1)', color: 'var(--info-text)' }}>
      <span aria-hidden="true" style={point} />
      <span>{LIBELLES_CHANGEMENT[type]}</span>
    </span>
  );
}

// « 19 jours avant », « la veille », « le jour même », « pendant la semaine ».
function Avance({ jours }) {
  if (jours == null) return null;
  if (jours > 1) return <><span>, </span><span data-no-translate>{jours}</span> <span>jours avant</span></>;
  if (jours === 1) return <><span>, </span><span>la veille</span></>;
  if (jours === 0) return <><span>, </span><span>le jour même</span></>;
  return <><span>, </span><span>pendant la semaine</span></>;
}

function TexteEtat({ etat }) {
  switch (etat.type) {
    case 'pas_publiee':
      return <span>{etat.nombre > 1 ? 'Pas publiées' : 'Pas publiée'}</span>;
    case 'en_partie':
      return <><span data-no-translate>{etat.publiees}</span> <span>{etat.publiees > 1 ? 'semaines publiées sur' : 'semaine publiée sur'}</span> <span data-no-translate>{etat.total}</span></>;
    case 'changements':
      return <><span data-no-translate>{etat.nombre}</span> <span>{etat.nombre > 1 ? 'changements depuis la publication' : 'changement depuis la publication'}</span></>;
    case 'publiee':
      return <><span>Publiée le</span> <span>{semaineEnLettres(etat.jour)}</span><Avance jours={etat.avance} /></>;
    case 'publiees':
      return <span>Publiées</span>;
    default:
      return null;
  }
}

const ACTIONS = {
  publier: 'Publier',
  prevenir: 'Prévenir les personnes concernées',
};

// État de la semaine et son bouton, dans la barre de la semaine (grille) ou
// en tête de la liste du jour (téléphone, compact : la semaine nommée au-dessus
// de l'état). barre : etatBarre ; null, rien n'est rendu. onPublier(cibles)
// rend { ajoutees, error } ; la confirmation passe par notify.
export function BarrePublication({ barre, onPublier, compact = false, semaine = null }) {
  const [enCours, setEnCours] = React.useState(false);
  if (!barre) return null;
  const { etat, action, cibles } = barre;
  const agir = async () => {
    if (enCours || !cibles.length) return;
    setEnCours(true);
    try {
      const { ajoutees, error } = await onPublier(cibles);
      if (error) notify(messageErreurPublication(error), 'error');
      else notify(messageConfirmation(ajoutees), 'success');
    } finally {
      setEnCours(false);
    }
  };
  const texte = (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, color: etat.type === 'changements' ? 'var(--text)' : 'var(--text2)' }}>
      {etat.type === 'changements' && <span aria-hidden="true" style={point} />}
      <span><TexteEtat etat={etat} /></span>
    </span>
  );
  return (
    <div
      className="no-print"
      data-publication-semaine={etat.type}
      role="group"
      aria-label="Publication de la semaine"
      style={{ display: 'flex', alignItems: 'center', gap: '4px 8px', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', lineHeight: 1.3, ...(compact ? { justifyContent: 'space-between', padding: '2px 2px 4px' } : null) }}
    >
      {compact ? (
        <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          {semaine && <span style={{ color: 'var(--text3)', fontWeight: 'var(--g1)' }}><span>Semaine du</span> <span>{semaineEnLettres(semaine)}</span></span>}
          {texte}
        </span>
      ) : texte}
      {action && (
        <Btn small onClick={agir} disabled={enCours} style={{ flexShrink: 0 }}>
          {ACTIONS[action]}
        </Btn>
      )}
    </div>
  );
}

// État d'une semaine côté employé (« Mes horaires ») : etatEmploye.
export function EtatPublicationEmploye({ etat }) {
  if (!etat) return null;
  return (
    <div data-publication-employe={etat.provisoire ? 'provisoire' : 'publiee'} style={{ fontSize: 'var(--t1)', color: etat.provisoire ? 'var(--warning-text)' : 'var(--text2)', marginTop: 2 }}>
      {etat.provisoire
        ? <span>Horaire provisoire</span>
        : <><span>Publié le</span> <span>{semaineEnLettres(etat.jour)}</span></>}
    </div>
  );
}
