import React from 'react';
import { Panneau, ligneStyle } from '../../components/ui/index.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { zonesOf, zonesDesLignes, zoneSuggeree, SANS_ZONE } from './zones.js';
import CasesZones from './CasesZones.jsx';
import ModifierProduit from './ModifierProduit.jsx';

// Lot B, B1 : « Préparer la liste » (L-2), avant le comptage. Ce qui faisait
// du comptage un travail de gestion vit ici : « Modifier le produit » (le
// composant du lot A, tel quel), les cases de zone, les recettes des cartes
// absentes (B2), le rangement d'après le nom des produits sans zone.
// « Ajouter des produits » et « Commencer le comptage » sont dans l'en-tête de
// l'écran. Ouverte à qui compte (L-1) : le retrait et le prix restent à qui
// gère, dans « Modifier le produit ».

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
    <div style={st.root}>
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
        <div style={st.astuce}>
          <span style={{ flex: '1 1 220px', minWidth: 0 }}>
            <span>{recettesManquantes.length}</span> {recettesManquantes.length > 1 ? 'recettes des cartes ne sont pas dans la liste.' : 'recette des cartes n\'est pas dans la liste.'}
          </span>
          <button type="button" style={st.secondaire} onClick={onVoirRecettes}>Voir et ajouter</button>
        </div>
      )}

      {lignes.length > 0 && (
        <div style={st.barre}>
          <span style={st.consigne}>
            Cochez la zone de chaque produit. Deux cases cochées : le produit se compte dans chacune des deux zones.
          </span>
          {nbRangeables > 0 && onRangerSansZone && (
            <button type="button" style={st.secondaire} onClick={onRangerSansZone}>
              Ranger d'après leur nom <span>{nbRangeables}</span> produits sans zone
            </button>
          )}
          <SearchToggle value={recherche} onChange={setRecherche} placeholder="Chercher un produit…" />
        </div>
      )}

      {lignes.length === 0 && (
        <div style={st.vide}>
          Aucun produit dans cet inventaire. Ajoutez-les avec « Ajouter des produits ».
        </div>
      )}
      {lignes.length > 0 && groupes.length === 0 && <div style={st.vide}>Aucun produit ne correspond.</div>}

      {/* Mots des noms composés (aria-labelledby) : traduits une fois, jamais
          assemblés avec le nom d'un produit. */}
      <span id="preparer-libelle-zones" hidden>Zones</span>
      {groupes.map(({ zone, lignes: ls }, gi) => (
        <Panneau key={zone} style={st.zone}>
          <div style={st.zoneTitre}>
            {zone === SANS_ZONE ? SANS_ZONE : <span data-no-translate>{zone}</span>}
            <span style={st.compte}><span>{ls.length}</span> {ls.length > 1 ? 'produits' : 'produit'}</span>
          </div>
          <div style={st.lignes}>
            {ls.map((l, i) => {
              const idNom = `preparer-nom-${gi}-${l.id}`;
              const idModifier = `preparer-modifier-${gi}-${l.id}`;
              return (
              <div key={l.id} style={{ ...ligneStyle({ derniere: i === ls.length - 1 }), ...st.ligne }}>
                <div style={st.tete}>
                  <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                    <div id={idNom} data-no-translate style={st.nom}>{l.produit}</div>
                    <div style={st.detail}>
                      <span data-no-translate>{l.unite}</span>
                      {l.categorie ? <>, <span data-no-translate>{l.categorie}</span></> : null}
                    </div>
                  </div>
                  {onModifier && (
                    <button
                      type="button"
                      style={st.modifier}
                      onClick={() => setEdition({ ligneId: l.id, zone: zone === SANS_ZONE ? '' : zone })}
                      id={idModifier}
                      aria-labelledby={`${idModifier} ${idNom}`}
                    >
                      Modifier
                    </button>
                  )}
                </div>
                {onChangerZones && (
                  <CasesZones zones={zonesOf(l)} nom={l.produit} libelleIds={`preparer-libelle-zones ${idNom}`} onChange={(zs) => onChangerZones(l.id, zs)} />
                )}
              </div>
              );
            })}
          </div>
        </Panneau>
      ))}
    </div>
  );
}

const st = {
  root: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  astuce: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.45 },
  barre: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 },
  consigne: { flex: '1 1 260px', minWidth: 0, fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.45 },
  secondaire: { padding: '8px 16px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)', borderRadius: 'var(--r-full)', background: 'var(--btn-fond)', color: 'var(--btn-texte)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', cursor: 'pointer', fontFamily: 'var(--font)', minHeight: 44, whiteSpace: 'nowrap' },
  vide: { padding: '30px 0', textAlign: 'center', color: 'var(--text2)', fontSize: 'var(--t2)', lineHeight: 1.5 },
  zone: { display: 'flex', flexDirection: 'column', gap: 4, padding: '12px clamp(8px, 2vw, 16px)', minWidth: 0 },
  zoneTitre: { display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  compte: { fontSize: 'var(--t2)', fontWeight: 'var(--g1)', color: 'var(--text3)' },
  lignes: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))', columnGap: 24, rowGap: 0 },
  ligne: { flexDirection: 'column', alignItems: 'stretch', gap: 6, padding: '8px 0', boxSizing: 'border-box' },
  tete: { display: 'flex', alignItems: 'flex-start', gap: 8, minWidth: 0 },
  nom: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)', wordBreak: 'break-word', lineHeight: 1.3 },
  detail: { fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 2 },
  modifier: { flexShrink: 0, background: 'none', border: 'none', padding: '0 4px', minHeight: 44, marginTop: -10, marginBottom: -10, color: 'var(--lien)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', cursor: 'pointer', fontFamily: 'var(--font)' },
};
