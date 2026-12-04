import React from 'react';
import { Info, OctagonAlert, TriangleAlert } from 'lucide-react';
import { labelAllergene } from '../../utils/allergenes.js';
import { userDisplay } from '../../utils/userDisplay.js';
import { zurichDateHeure } from '../../utils/zurichTime.js';
import {
  attendLectureCuisine, libelleService, lecturePar, natureDe, niveauDe, pictosDeCase, titreCourt,
} from './vigilances.js';

// ─────────────────────────────────────────────────────────────────────────────
// Le composant unique des points de vigilance (refonte Hôtel, lot 4, planche
// 5) : trois niveaux, trois formes (triangle, octogone, cercle), jamais la
// couleur seule. 16 px dans une case, 18 px dans une ligne, avec un libellé
// lu par le lecteur d'écran.
//   PictoVigilance : la forme seule (aria-hidden).
//   PictosCase     : une case de grille, deux niveaux au plus.
//   LigneVigilance : une ligne de fiche ou de liste (titre, personne,
//                    consignes, services prévenus, lecture par la cuisine).
//   BlocVigilances : la liste d'une fiche, avec Ajouter et Lever.
//   VigilancesCourtes : quelques lignes serrées dans une carte (Étages,
//                    couverts et room service des Repas).
// Les textes typés par l'équipe (titre, personne, consignes) ne passent pas
// au traducteur : data-no-translate.
// ─────────────────────────────────────────────────────────────────────────────

const FORMES = { critique: TriangleAlert, controle_strict: OctagonAlert, information: Info };
const ENCRES = { critique: 'var(--danger-text)', controle_strict: 'var(--warning-text)', information: 'var(--info-text)' };

const masque = {
  position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden',
  clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', borderWidth: 0,
};

export function PictoVigilance({ niveau, taille = 16 }) {
  const Forme = FORMES[niveau] || Info;
  return <Forme size={taille} strokeWidth={1.8} aria-hidden="true" style={{ color: ENCRES[niveau] || ENCRES.information, flex: '0 0 auto' }} />;
}

// Une case : le pictogramme seul, le plus grave d'abord, deux au plus ; le
// lecteur d'écran lit « Vigilance critique : arachides, Lena Keller ».
export function PictosCase({ vigilances }) {
  const pictos = pictosDeCase(vigilances);
  if (!pictos.length) return null;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }} data-vigilances-case="">
      {pictos.map((p) => (
        <React.Fragment key={p.niveau}>
          <PictoVigilance niveau={p.niveau} taille={16} />
          <span style={masque} data-no-translate>{p.label}</span>
        </React.Fragment>
      ))}
    </span>
  );
}

const heure = (iso) => (iso ? zurichDateHeure(iso).heure : '');

const s = {
  ligne: {
    display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 0', minWidth: 0,
    borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)',
  },
  corps: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: '1 1 auto' },
  titre: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)', overflowWrap: 'anywhere' },
  detail: { fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.45, overflowWrap: 'anywhere' },
  lu: { fontSize: 'var(--t1)', color: 'var(--success-text)' },
  nonLu: { fontSize: 'var(--t1)', color: 'var(--warning-text)', fontWeight: 'var(--g2)' },
  actions: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', flex: '0 0 auto' },
  bouton: {
    minHeight: 44, padding: '8px 14px', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', fontFamily: 'var(--font)', cursor: 'pointer',
    background: 'var(--btn-fond)', color: 'var(--btn-texte)', borderRadius: 'var(--r-full)',
    borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)',
  },
};

// État de lecture par la cuisine d'une allergie critique : « Cuisine : lu à
// 18 h 05 par Marc » ou « Cuisine : non lu ».
export function LectureCuisine({ v, lectures }) {
  if (!attendLectureCuisine(v)) return null;
  const l = lecturePar(v, lectures, 'cuisine');
  if (!l) return <span style={s.nonLu}>Cuisine : non lu</span>;
  return (
    <span style={s.lu}>
      <span>Cuisine : lu à</span> <span data-no-translate>{heure(l.luAt)}</span>
      {l.luPar && <> <span>par</span> <span data-no-translate>{userDisplay(l.luPar).name}</span></>}
    </span>
  );
}

//   v : une vigilance mappée ; lectures : vigilance_lectures mappées (facultatif)
//   avecServices : montrer « Prévenus : cuisine, salle » (réception, direction)
//   action : un bouton à droite (Lever, Confirmer la lecture), { titre, onClick, enCours }
export function LigneVigilance({ v, lectures = null, avecServices = false, action = null, derniere = false }) {
  const n = niveauDe(v.niveau);
  return (
    <div style={{ ...s.ligne, ...(derniere ? { borderBottomWidth: 0 } : null) }} data-vigilance={v.id} data-niveau={v.niveau}>
      <span style={{ paddingTop: 1 }}><PictoVigilance niveau={v.niveau} taille={18} /></span>
      <span style={s.corps}>
        <span style={s.titre}>
          <span style={masque}>{n.label} :</span>
          <span data-no-translate>{titreCourt(v)}</span>
        </span>
        <span style={s.detail}>
          <span>{natureDe(v.nature).label}</span>
          {v.allergenes?.length > 0 && <>, <span>{v.allergenes.map(labelAllergene).join(', ')}</span></>}
          {v.consignes && <>. <span data-no-translate>{v.consignes}</span></>}
        </span>
        {avecServices && (
          <span style={s.detail}>
            {v.services?.length
              ? <><span>Prévenus :</span> <span>{v.services.map(libelleService).join(', ')}</span></>
              : <span>Réception et direction seulement</span>}
            {v.cibleType === 'hote' && <>. <span>Gardée sur la fiche du client</span></>}
          </span>
        )}
        {lectures && <LectureCuisine v={v} lectures={lectures} />}
      </span>
      {action && (
        <span style={s.actions}>
          <button type="button" style={s.bouton} onClick={action.onClick} disabled={!!action.enCours}>{action.titre}</button>
        </span>
      )}
    </div>
  );
}

// La liste d'une fiche (séjour, chambre). Rien n'est rendu sans vigilance ni
// bouton Ajouter.
export function BlocVigilances({ titre = 'Points de vigilance', vigilances, lectures = null, avecServices = true, onAjouter = null, onLever = null, vide = null }) {
  if (!vigilances.length && !onAjouter && !vide) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }} data-bloc-vigilances="">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text2)' }}>{titre}</span>
        {onAjouter && <button type="button" style={s.bouton} onClick={onAjouter}>Ajouter une vigilance</button>}
      </div>
      {!vigilances.length && vide && <span style={s.detail}>{vide}</span>}
      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {vigilances.map((v, i) => (
          <LigneVigilance
            key={v.id} v={v} lectures={lectures} avecServices={avecServices} derniere={i === vigilances.length - 1}
            action={onLever ? { titre: 'Lever', onClick: () => onLever(v) } : null}
          />
        ))}
      </div>
    </div>
  );
}

// Quelques lignes serrées dans une carte : la forme, le titre et la consigne.
// Au-delà de max, « et N autres » renvoie à la fiche.
export function VigilancesCourtes({ vigilances, max = 3 }) {
  if (!vigilances?.length) return null;
  const vues = vigilances.slice(0, max);
  const reste = vigilances.length - vues.length;
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }} data-vigilances-courtes="">
      {vues.map((v) => (
        <span key={v.id} style={{ display: 'flex', gap: 6, alignItems: 'flex-start', minWidth: 0, fontSize: 'var(--t1)', lineHeight: 1.45, color: 'var(--text)' }} data-vigilance={v.id} data-niveau={v.niveau}>
          <span style={{ paddingTop: 1, display: 'inline-flex' }}><PictoVigilance niveau={v.niveau} taille={16} /></span>
          <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <span style={masque}>{niveauDe(v.niveau).label} :</span>
            <span style={{ fontWeight: 'var(--g2)' }} data-no-translate>{titreCourt(v)}</span>
            {v.consignes && <>. <span data-no-translate>{v.consignes}</span></>}
          </span>
        </span>
      ))}
      {reste > 0 && <span style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}><span>et</span> <span data-no-translate>{reste}</span> <span>{reste > 1 ? 'autres points de vigilance' : 'autre point de vigilance'}</span></span>}
    </span>
  );
}
