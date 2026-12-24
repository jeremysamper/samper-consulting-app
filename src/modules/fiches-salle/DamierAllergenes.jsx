import React from 'react';
import { ChevronDown } from 'lucide-react';
import { ALLERGENES } from '../../utils/allergenes.js';
import { ICONES_ALLERGENES } from '../../components/fiches/visuelFiche.js';
import { trierParAllergenes } from './triAllergenes.js';

// ─── DamierAllergenes : « Allergènes », en deux touchers ────────────────────
// Choisi par Jérémy le 22.12.2026. Le serveur touche ce que son client ne
// peut pas manger (un allergène ou plusieurs) : les plats de la carte
// affichée se rangent dessous. « Avec fruits à coque » d'abord, en rouge,
// puis « Sans fruits à coque ». Une fiche qui ne déclare rien n'est jamais
// donnée pour sûre : elle est à demander en cuisine.
//   fiches, allergenesDe : les fiches affichées et leurs allergènes
//   choisis, onChoisir(id) : les cases enfoncées
//   lueId, onOuvrir(fiche) : la fiche lue dans le volet, et l'ouvrir
//   refDe(fiche) : la ref de la fiche quittée, à ramener à l'écran au retour
//   plis, onPlis : au téléphone, les groupes ouverts ({ non, sans, verifier })
//                  et de quoi les changer, sous une tête posée par l'appelant
//                  (id « al-titre ») ; sans eux, tout est ouvert, côte à côte.
//                  L'appelant les garde : une fiche lue puis refermée rend les
//                  groupes comme on les a laissés.
//   children : la carte telle quelle, montrée tant qu'aucune case n'est touchée
// Avec le volet (ordinateur, tablette), le damier attend à la place de la fiche
// (CasesAllergenes) et la liste se range à gauche (TriAllergenes).

// « Avec gluten, lait ou œufs », « Sans gluten, lait ni œufs ». Chaque mot dans
// son nœud : il se traduit par le glossaire.
const Choisis = ({ mot, lien, ids }) => (
  <>
    <span>{mot}</span>{' '}
    <span className="al-noms">
      {ids.map(({ id, label }, i) => (
        <React.Fragment key={id}>
          {i > 0 && (i === ids.length - 1 ? <>{' '}<span>{lien}</span>{' '}</> : ', ')}
          <span>{label}</span>
        </React.Fragment>
      ))}
    </span>
  </>
);

function Groupe({ titre, type, fiches, vide = null, lueId, onOuvrir, refDe, pli = null }) {
  const id = React.useId();
  const compte = <span className="cf-groupe-nombre" data-no-translate="">{fiches.length}</span>;
  const liste = fiches.length > 0 && (
    <ul id={id}>
      {fiches.map((f) => (
        <li key={f.id}><button type="button" ref={refDe(f)} aria-current={f.id === lueId ? 'true' : undefined} onClick={() => onOuvrir(f)}>{f.nom}</button></li>
      ))}
    </ul>
  );
  return (
    <section className="al-groupe" data-tri={type} data-vide={fiches.length ? undefined : ''} data-ouvert={pli?.ouvert ? '' : undefined}>
      <h3>
        {pli && fiches.length > 0 ? (
          <button type="button" className="al-pli" aria-expanded={pli.ouvert} aria-controls={pli.ouvert ? id : undefined} onClick={pli.onBasculer}>
            <span className="al-pli-titre">{titre}</span>{compte}
            <ChevronDown size={22} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : <><span className="al-pli-titre">{titre}</span> {(pli || fiches.length > 0) && compte}</>}
      </h3>
      {pli ? pli.ouvert && liste : liste || <p className="al-aide">{vide}</p>}
    </section>
  );
}

export function CasesAllergenes({ choisis, onChoisir }) {
  return (
    <div className="al-damier" role="group" aria-labelledby="al-titre">
      {ALLERGENES.map(({ id, label }) => {
        const Icone = ICONES_ALLERGENES[id];
        return (
          <button key={id} type="button" className="al-case" aria-pressed={choisis.includes(id)} onClick={() => onChoisir(id)}>
            <Icone size={26} strokeWidth={1.5} aria-hidden="true" />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function TriAllergenes({ fiches, allergenesDe, choisis, lueId = null, onOuvrir, refDe, plis = null, onPlis }) {
  const tri = trierParAllergenes(fiches, choisis, allergenesDe);
  const ids = ALLERGENES.filter((a) => choisis.includes(a.id));
  if (!ids.length) return null;
  const groupe = (type, liste) => ({
    type, fiches: liste, lueId, onOuvrir, refDe,
    pli: plis && { ouvert: Boolean(plis[type]), onBasculer: () => onPlis({ ...plis, [type]: !plis[type] }) },
  });
  return (
    <>
      <div className="al-listes" aria-live="polite">
        <Groupe {...groupe('non', tri.non)} titre={<Choisis mot="Avec" lien="ou" ids={ids} />} vide={ids.length > 1 ? 'Aucune de vos fiches ne mentionne ces allergènes.' : 'Aucune de vos fiches ne mentionne cet allergène.'} />
        {tri.sans.length > 0 && <Groupe {...groupe('sans', tri.sans)} titre={<Choisis mot="Sans" lien="ni" ids={ids} />} />}
        {tri.aVerifier.length > 0 && <Groupe {...groupe('verifier', tri.aVerifier)} titre="À demander en cuisine" />}
      </div>
      <p className="al-note">Confirmez toujours avec la cuisine avant de servir.</p>
    </>
  );
}

export default function DamierAllergenes({ children, ...props }) {
  return (
    <>
      <div className="al" data-allergenes="" data-plis={props.plis ? '' : undefined}>
        {!props.plis && <h2 className="al-titre" id="al-titre">Allergènes</h2>}
        <CasesAllergenes choisis={props.choisis} onChoisir={props.onChoisir} />
        <TriAllergenes {...props} />
      </div>
      {props.choisis.length === 0 && children}
    </>
  );
}
