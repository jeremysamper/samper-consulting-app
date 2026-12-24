import React from 'react';
import { BoutonFleche, CarteAvant, Rangee } from './index.jsx';
import { Arc, Barres } from './Graphiques.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Rangée de couleur d'un module, celle du tableau de bord (22.12.2026) : deux ou
// trois cartes jointives, de toute la largeur de l'écran. Le jaune (soleil) dit
// un volume et ses barres, le bleu (ciel) une répartition et son arc, le blanc
// (neutre) une liste courte. Une rangée par écran au plus, et seulement là où
// l'écran a déjà des chiffres à montrer : rien n'est lu en plus.
// Au téléphone, il reste les chiffres, côte à côte : les graphiques et la carte
// blanche partent, les gestes du module montent.
// Couleurs, encres et bords : app.css (« Bandeaux de couleur »).
// ─────────────────────────────────────────────────────────────────────────────
export function BandeCouleurs({ children, className = '', style = {}, ...props }) {
  const cartes = React.Children.toArray(children);
  if (!cartes.length) return null;
  return <div className={`couleurs${className ? ` ${className}` : ''}`} style={{ '--couleurs-n': cartes.length, ...style }} {...props}>{cartes}</div>;
}

// Ce qui attend un geste : le bandeau pétrole, sa phrase et une ligne par
// chose à faire, sur deux colonnes dès que la place le permet. Le mot du geste
// est au bout de la ligne ; la ligne entière se touche.
//   lignes : [{ id, titre, detail, geste, onClick, brut, attrs }]
export function BandeauGestes({ titre, lignes = [], ...props }) {
  const visibles = lignes.filter(Boolean);
  if (!visibles.length) return null;
  return (
    <section className="bandeau ton-nuit" {...props}>
      <h2 className="groupe-titre" style={{ paddingBottom: 6 }}>{titre}</h2>
      <div className={visibles.length > 1 ? 'deux-colonnes' : undefined}>
        {visibles.map((l) => (
          <Rangee
            key={l.id} titre={l.titre} detail={l.detail} brut={l.brut} onClick={l.onClick} {...l.attrs}
            droite={l.geste ? <span style={{ fontWeight: 'var(--g3)' }}>{l.geste}</span> : null}
          />
        ))}
      </div>
    </section>
  );
}

// Une carte de la rangée.
//   valeur, unite : le chiffre et son mot (chacun dans son nœud)
//   barres : { valeurs, libelles, textes, fort }  (Barres)
//   arc    : { parts: [{ id, valeur, texte, mot, couleur }], total }  (Arc) ; le
//            chiffre se lit alors au pied de l'arc, ses parts en légende
//   lignes : [{ id, titre, detail, droite, onClick }], une liste courte ; avec
//            onClick, la ligne ouvre son écran
//   vide   : la phrase à lire quand il n'y a rien à compter ; la carte reprend
//            le blanc, sans gros zéro ni graphique vide
export function CarteCouleur({ ton = 'neutre', titre, sous = null, valeur = null, unite = null, barres = null, arc = null, lignes = null, vide = null, onOuvrir, libelleOuvrir, children, ...props }) {
  const encres = ton === 'soleil' ? { encre: 'var(--carte-soleil-trait)', texte: 'var(--carte-soleil-texte)' } : { encre: 'var(--text)' };
  return (
    <CarteAvant ton={vide ? 'neutre' : ton} {...props}>
      <div className="couleur-tete">
        <div style={{ minWidth: 0 }}>
          <h2 className="couleur-titre">{titre}</h2>
          {sous && <p className="couleur-sous">{sous}</p>}
        </div>
        <BoutonFleche onClick={onOuvrir} libelle={libelleOuvrir} />
      </div>
      {vide ? <p className="couleur-sous">{vide}</p> : (
        <>
          {valeur != null && (
            <p className={`couleur-chiffre${arc ? ' couleur-chiffre--arc' : ''}`}>
              <span className="couleur-valeur" data-no-translate="">{valeur}</span>
              {unite && <span className="couleur-unite">{unite}</span>}
            </p>
          )}
          {barres && <div className="couleur-graphe"><Barres {...encres} {...barres} /></div>}
          {arc && (
            <div className="couleur-graphe couleur-graphe--arc">
              <Arc parts={arc.parts} total={arc.total} piste="var(--surface)">
                <span className="couleur-valeur" style={{ display: 'block' }} data-no-translate="">{valeur}</span>
                <span className="couleur-unite" style={{ display: 'block', marginTop: 4 }}>{unite}</span>
              </Arc>
              <ul className="couleur-legende">
                {arc.parts.filter((p) => p.valeur > 0).map((p) => (
                  <li key={p.id}>
                    <span aria-hidden="true" style={{ background: p.couleur }} />
                    <b data-no-translate="">{p.texte ?? p.valeur}</b>
                    <span>{p.mot}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {lignes && (
            <ul className="couleur-lignes">
              {lignes.map((l) => {
                const contenu = (
                  <>
                    <span style={{ minWidth: 0 }}><b>{l.titre}</b>{l.detail && <small>{l.detail}</small>}</span>
                    {l.droite != null && <span className="couleur-droite">{l.droite}</span>}
                  </>
                );
                return <li key={l.id}>{l.onClick ? <button type="button" onClick={l.onClick}>{contenu}</button> : contenu}</li>;
              })}
            </ul>
          )}
          {children}
        </>
      )}
    </CarteAvant>
  );
}
