import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { zonesOf, zonesDesLignes, zoneSuggeree, SANS_ZONE } from './zones.js';
import CasesZones from './CasesZones.jsx';
import ModifierProduit from './ModifierProduit.jsx';
import './inventaire.css';

// Lot B, B1 : « Préparer la liste » (L-2), avant le comptage. Ce qui faisait
// du comptage un travail de gestion vit ici : « Modifier le produit » (le
// composant du lot A, tel quel), les cases de zone, les recettes des cartes
// absentes (B2), le rangement d'après le nom des produits sans zone.
// « Ajouter des produits » et « Commencer le comptage » sont dans l'en-tête de
// l'écran. Ouverte à qui compte (L-1) : le retrait et le prix restent à qui
// gère, dans « Modifier le produit ».

const N = ({ children }) => <span data-no-translate="">{children}</span>;

export default function PreparerListe({
  lignes, canGerer = false, onModifier, onAnnulerSaisie, onSupprimer, onChangerZones, onRangerSansZone,
  recettesManquantes = [], onVoirRecettes,
}) {
  const [recherche, setRecherche] = React.useState('');
  // Produit ouvert dans « Modifier le produit » : { ligneId, zone }.
  const [edition, setEdition] = React.useState(null);

  const match = makeSearchMatcher(recherche);
  const zones = zonesDesLignes(lignes);
  const nbRangeables = lignes.filter(l => !zonesOf(l).length && zoneSuggeree(l)).length;
  const groupes = [...zones, SANS_ZONE]
    .map((z) => ({
      zone: z,
      lignes: lignes.filter(l => (z === SANS_ZONE ? !zonesOf(l).length : zonesOf(l).includes(z))
        && match(l.produit, l.categorie, z === SANS_ZONE ? '' : z)),
    }))
    .filter(g => g.lignes.length > 0);
  const parId = new Map(lignes.map(l => [l.id, l]));
  const ligneEditee = edition ? parId.get(edition.ligneId) : null;

  return (
    <div className="inv-ecran">
      {ligneEditee && (
        <ModifierProduit
          key={ligneEditee.id}
          ligne={ligneEditee}
          zone={edition.zone}
          lignes={lignes}
          canGerer={canGerer}
          onEnregistrer={(patch) => onModifier(ligneEditee.id, patch)}
          onAnnulerSaisie={(z) => onAnnulerSaisie(ligneEditee.id, z)}
          onSupprimer={() => onSupprimer(ligneEditee.id)}
          onClose={() => setEdition(null)}
        />
      )}

      {recettesManquantes.length > 0 && onVoirRecettes && (
        <div className="pile-tete">
          <p className="phrase" style={{ flex: '1 1 180px' }}>
            <N>{recettesManquantes.length}</N> <span>{recettesManquantes.length > 1 ? 'recettes des cartes ne sont pas dans la liste.' : 'recette des cartes n’est pas dans la liste.'}</span>
          </p>
          <Btn onClick={onVoirRecettes}>Voir et ajouter</Btn>
        </div>
      )}

      {lignes.length > 0 && (
        <div className="pile-tete" style={{ paddingBottom: 12 }}>
          <p className="phrase" style={{ flex: '1 1 220px', paddingTop: 0 }}>
            Touchez les zones de chaque produit. Un produit peut être compté dans deux zones.
          </p>
          {nbRangeables > 0 && onRangerSansZone && (
            <Btn onClick={onRangerSansZone}>
              <span><span>Ranger d’après leur nom</span> <N>{nbRangeables}</N> <span>produits sans zone</span></span>
            </Btn>
          )}
          <SearchToggle value={recherche} onChange={setRecherche} placeholder="Chercher un produit" />
        </div>
      )}

      {lignes.length === 0 && <p className="phrase">Votre inventaire est vide. Vous pouvez le compléter avec « Ajouter des produits ».</p>}
      {lignes.length > 0 && groupes.length === 0 && <p className="phrase">Nous n’avons pas trouvé de produit correspondant à votre recherche.</p>}

      {/* Mots des noms composés (aria-labelledby) : traduits une fois, jamais
          assemblés avec le nom d'un produit. */}
      <span id="preparer-libelle-zones" hidden>Zones</span>
      <div className="bandeaux">
        {groupes.map(({ zone, lignes: ls }, gi) => (
          <section key={zone} className="bandeau">
            <h3 className="groupe-titre cpt-titre">
              {zone === SANS_ZONE ? <span>{SANS_ZONE}</span> : <span data-no-translate>{zone}</span>}
              <span className="rangee-detail" data-no-translate="">{ls.length}</span>
            </h3>
            <div className="cpt-grille">
              {ls.map((l) => {
                const idNom = `preparer-nom-${gi}-${l.id}`;
                const idModifier = `preparer-modifier-${gi}-${l.id}`;
                return (
                  <div key={l.id} className="cpt-produit">
                    <div className="cpt-ligne">
                      <div className="cpt-gauche">
                        <div id={idNom} data-no-translate className="cpt-nom">{l.produit}</div>
                        <div className="rangee-detail">
                          <span data-no-translate>{l.unite}</span>
                          {l.categorie ? <>, <span data-no-translate>{l.categorie}</span></> : null}
                        </div>
                      </div>
                      {onModifier && (
                        <Btn
                          onClick={() => setEdition({ ligneId: l.id, zone: zone === SANS_ZONE ? '' : zone })}
                          id={idModifier}
                          aria-labelledby={`${idModifier} ${idNom}`}
                          style={{ marginLeft: 'auto', marginRight: -8 }}
                        >
                          Modifier
                        </Btn>
                      )}
                    </div>
                    {onChangerZones && (
                      <CasesZones zones={zonesOf(l)} nom={l.produit} libelleIds={`preparer-libelle-zones ${idNom}`} onChange={(zs) => onChangerZones(l.id, zs)} />
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
