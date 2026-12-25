import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { ecrireNombre } from './lireLigne.js';
import { uniteDe } from './gestes.js';
import { MotUnite } from './pieces.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// La carte à toucher : une touche par produit. Un toucher en ajoute un ; le mot
// de l'unité, au coin de la touche, ouvre le réglage au pied de l'écran sans
// rien ajouter. La place de la quantité est gardée d'avance : une touche ne
// grandit pas sous le doigt.
// ─────────────────────────────────────────────────────────────────────────────

const Touche = React.memo(function Touche({ produit, ligne, actif, onToucher, onRegler }) {
  const id = React.useId();
  return (
    <div className="commande-touche" data-choisi={ligne ? '' : undefined} data-actif={actif ? '' : undefined}>
      <button type="button" className="commande-plus" aria-labelledby={`commande-lbl-plus ${id}`} onClick={() => onToucher(produit)}>
        <span id={id}>{produit.nom}</span>
        {ligne?.quantite != null && <span className="commande-nombre" data-no-translate="">{ecrireNombre(ligne.quantite)}</span>}
      </button>
      {ligne && (
        <button type="button" className="commande-unite" aria-expanded={actif} aria-describedby={id} onClick={() => onRegler(ligne)}>
          {ligne.quantite == null ? <span>Quantité</span> : <MotUnite unite={uniteDe(ligne)} quantite={ligne.quantite} />}
          {uniteDe(ligne).length < 8 && <ChevronDown size={16} aria-hidden="true" />}
        </button>
      )}
    </div>
  );
});

function Touches({ produits, ligneDe, actifId, onToucher, onRegler }) {
  return (
    <div className="commande-touches">
      {produits.map(p => {
        const ligne = ligneDe(p);
        return <Touche key={p.cle} produit={p} ligne={ligne} actif={!!ligne && ligne.id === actifId} onToucher={onToucher} onRegler={onRegler} />;
      })}
    </div>
  );
}

// Par rayon, ou les fonds de cuisine : un bandeau par titre, tout est ouvert.
export function ProduitsParRayon({ rayons, titre: Titre = 'h2', ...suite }) {
  return (
    <div className="bandes">
      {rayons.map(r => (
        <section key={r.id} className="commande-rayon">
          <Titre className="groupe-titre">{r.titre}</Titre>
          <Touches produits={r.produits} {...suite} />
        </section>
      ))}
    </div>
  );
}

// Seconde partie : les produits de toutes les autres cartes. Ils sont parfois un
// millier : un rayon s'ajoute quand la fin de la liste approche de l'écran, avant
// d'être vue. Écrire dans le champ ne la redessine pas.
export const ProduitsDesAutresCartes = React.memo(function ProduitsDesAutresCartes({ rayons, ...suite }) {
  const [combien, setCombien] = React.useState(1);
  const fin = React.useRef(null);
  const reste = combien < rayons.length;
  React.useEffect(() => {
    if (!reste) return undefined;
    const guet = new IntersectionObserver(
      (vus) => { if (vus.some(v => v.isIntersecting)) setCombien(n => n + 1); },
      { root: fin.current.closest('main'), rootMargin: '1200px 0px' },
    );
    guet.observe(fin.current);
    return () => guet.disconnect();
  }, [reste, combien]);
  const id = React.useId();
  return (
    <section className="commande-autres" aria-labelledby={id}>
      <h2 id={id} className="commande-autres-titre">Produits des autres cartes</h2>
      <ProduitsParRayon rayons={rayons.slice(0, combien)} titre="h3" {...suite} />
      {reste && <div ref={fin} aria-hidden="true" />}
    </section>
  );
});

// Par plat : un bandeau par plat, qui s'ouvre au toucher et dit ce qui est déjà
// commandé.
export function ProduitsParPlat({ categories, estOuvert, onBasculer, ...suite }) {
  return categories.map(c => (
    <section key={c.id} className="commande-categorie">
      {categories.length > 1 && c.titre && <h2 className="commande-categorie-titre">{c.titre}</h2>}
      <div className="bandes">
        {c.blocs.map(b => {
          if (b.sansFiche) return <div key={b.id} className="commande-rayon"><Touches produits={b.produits} {...suite} /></div>;
          const ouvert = estOuvert(b.id);
          const pris = b.produits.filter(p => suite.ligneDe(p)).length;
          const total = b.produits.length;
          return (
            <div key={b.id} className="commande-plat">
              <button type="button" className="commande-plat-tete" aria-expanded={ouvert} onClick={() => onBasculer(b.id)}>
                {ouvert ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
                <span className="commande-plat-nom">{b.titre}</span>
                <span className="commande-plat-compte">
                  {pris > 0 ? `${pris} ${pris > 1 ? 'commandés' : 'commandé'}` : `${total} ${total > 1 ? 'produits' : 'produit'}`}
                </span>
              </button>
              {ouvert && <Touches produits={b.produits} {...suite} />}
              {ouvert && b.preparations.length > 0 && (
                <p className="phrase">
                  <span>Préparations maison</span>
                  {b.preparations.map((nom, i) => <React.Fragment key={nom}><span data-no-translate="">{i ? ', ' : ' : '}</span><span>{nom}</span></React.Fragment>)}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  ));
}
