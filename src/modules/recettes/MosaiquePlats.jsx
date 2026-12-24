import React from 'react';
import { Pencil } from 'lucide-react';
import { colonnesPossibles, colonnesPour } from './mosaiqueLogique.js';
import './mosaique.css';

// ─── MosaiquePlats : les plats d'une carte, en photos jointives ─────────────
// Choisie par Jérémy le 22.12.2026. Un plat photographié montre sa photo, un
// plat sans photo son nom en grand. Une grille stricte : les tuiles ont toutes
// la même largeur, les photos toutes le même format, les bords se suivent de
// haut en bas. Sous chaque nom, ses sous-recettes, une par ligne.
// Toute la tuile ouvre le plat ; le nom d'une sous-recette ouvre le même
// plat, déjà sur elle : un doigt qui dévie n'égare personne.
//   groupes  : [[catégorie, plats]] ; le titre ne s'écrit que s'il y en a
//              plusieurs
//   lignes   : Map qui rend { sienne, sousRecettes } pour un plat.id
//   crayons  : le crayon montré partout (sinon au survol et au clavier)
//   refDe(plat) : la ref de la tuile quittée, à ramener à l'écran au retour
function Tuile({ plat, ligne, bord, teinte, onOuvrir, onModifier, refTuile }) {
  const id = React.useId();
  // Une photo qui ne charge pas laisse la place au nom en grand.
  const [srcEnEchec, setSrcEnEchec] = React.useState(null);
  const photo = plat.photoUrl && plat.photoUrl !== srcEnEchec ? plat.photoUrl : null;
  const { sienne, sousRecettes } = ligne;
  const premiere = sienne || sousRecettes[0] || null;
  return (
    <article className="mo-plat" role="listitem" ref={refTuile} data-vignette="" data-bord={bord ? '' : undefined} data-teinte={teinte} data-photo={photo ? '' : undefined}>
      {photo && <img className="mo-photo" src={photo} alt="" width={800} height={600} loading="lazy" decoding="async" onError={() => setSrcEnEchec(photo)} />}
      <div className="mo-texte">
        <h3 className="mo-nom">
          {premiere
            ? <button type="button" className="mo-ouvrir mini" id={id} onClick={() => onOuvrir(premiere, plat)}>{plat.nom}</button>
            : <span id={id}>{plat.nom}</span>}
        </h3>
        {sousRecettes.length > 0 ? (
          <ul className="mo-sous">
            {sousRecettes.map((r) => <li key={r.id}><button type="button" className="mo-lien mini" onClick={() => onOuvrir(r, plat)}>{r.nom}</button></li>)}
          </ul>
        ) : !premiere && <p className="mo-sous">Fiche à venir</p>}
      </div>
      {onModifier && (
        <button type="button" className="mo-crayon mini" id={`${id}-m`} aria-label="Modifier le plat" aria-labelledby={`${id}-m ${id}`} title="Modifier le plat" onClick={() => onModifier(plat)}>
          <Pencil size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    </article>
  );
}

export default function MosaiquePlats({ groupes, largeur, lignes, crayons = false, onOuvrir, onModifier = null, refDe }) {
  const presents = groupes.filter(([, plats]) => plats.length);
  // Une catégorie seule règle la grille ; à plusieurs, la même pour toutes.
  const possibles = colonnesPossibles(largeur);
  const colonnes = presents.length === 1 ? colonnesPour(presents[0][1].length, possibles) : possibles;
  return (
    <div className="mo" style={{ '--mo-colonnes': colonnes }} data-crayons={crayons ? '' : undefined}>
      {presents.map(([categorie, plats]) => (
        <section key={categorie} aria-label={categorie}>
          {presents.length > 1 && <h2 className="mo-categorie">{categorie}</h2>}
          <div className="mo-plats" role="list">
            {plats.map((plat, i) => (
              <Tuile
                key={plat.id}
                plat={plat}
                ligne={lignes.get(plat.id)}
                bord={i % colonnes === 0}
                teinte={Math.floor(i / colonnes) % 2}
                onOuvrir={onOuvrir}
                onModifier={onModifier}
                refTuile={refDe(plat)}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
