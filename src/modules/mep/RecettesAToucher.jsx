import React from 'react';
import { Coche } from '../../components/ui/index.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Les recettes d'une carte, à toucher : par catégorie, chaque plat puis ses
// sous-recettes. Une préparation déjà dans la liste est soulignée et cochée,
// partout où elle apparaît ; la coche se pose dans la marge, rien ne bouge sous
// le doigt.
//   sections : [[titre, blocs]] (choixParCarte.js)
//   dedans   : Set des clés déjà dans la liste
// ─────────────────────────────────────────────────────────────────────────────

const Preparation = ({ nom, preparation, dedans, onToucher, className = '' }) => (
  <button type="button" className={`mep-prep ${className}`} aria-pressed={dedans} onClick={() => onToucher(preparation)}>
    {dedans && <span className="mep-coche"><Coche taille={20} /></span>}
    <span>{nom}</span>
  </button>
);

// choisies : une chaîne, pour ne redessiner que les plats qui changent.
const Bloc = React.memo(function Bloc({ bloc, choisies, onToucher }) {
  const est = (p) => choisies.split('\n').includes(p.cle);
  return (
    <div className="mep-bloc">
      <Preparation className="mep-prep--plat" nom={bloc.nom} preparation={bloc.tete} dedans={est(bloc.tete)} onToucher={onToucher} />
      {bloc.suite.map((p) => <Preparation key={p.cle} nom={p.nom} preparation={p} dedans={est(p)} onToucher={onToucher} />)}
    </div>
  );
});

export default function RecettesAToucher({ sections, dedans, onToucher }) {
  return sections.map(([titre, blocs]) => (
    <section key={titre}>
      <h3 className="mep-categorie">{titre}</h3>
      <div className="mep-blocs">
        {blocs.map((b) => (
          <Bloc
            key={b.id} bloc={b} onToucher={onToucher}
            choisies={[b.tete, ...b.suite].filter((p) => dedans.has(p.cle)).map((p) => p.cle).join('\n')}
          />
        ))}
      </div>
    </section>
  ));
}
