import React from 'react';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { resoudreAccord } from './accordsCarte.js';
import '../../components/fiches/fiches.css';

// ─── AccordsFiche : les accords mets et boissons d'une fiche salle ──────────
// Partagé par la fiche ouverte depuis la Caisse (FicheDetail : un onglet par
// famille) et par le volet de Fiches salle (VoletFiche.jsx, enListe : les
// familles à la suite, tout se lit sans toucher un onglet).

// Familles de boissons pour les accords. L'ordre est celui des onglets.
// Les fiches n'avaient que « vin » et « sans_alcool » : une maison qui sert
// ses propres cocktails, ses spiritueux et une carte de thés n'avait aucun
// endroit où les poser, tout finissait empilé sous « Sans alcool ».
export const ACCORD_TYPES = [
  { id: 'vin', label: 'Vins' },
  { id: 'cocktail', label: 'Cocktails' },
  { id: 'spiritueux', label: 'Spiritueux' },
  { id: 'the', label: 'Thés & infusions' },
  { id: 'sans_alcool', label: 'Sans alcool' },
];
export const ACCORD_TYPE_IDS = ACCORD_TYPES.map(t => t.id);

// plats, boutons, jourBoutons : de quoi résoudre un accord relié à la carte des
// boissons. canEdit : montre aussi une boisson retirée de la carte.
export default function AccordsFiche({ fiche, plats = [], boutons = {}, jourBoutons = '', canEdit = false, enListe = false }) {
  // Lot 15 du panel : chaque accord relié se résout sur les plats lus (nom
  // actuel, retiré de la carte) et sur les ruptures de la Caisse.
  const platsParId = React.useMemo(() => new Map((plats || []).filter(p => p && p.id).map(p => [p.id, p])), [plats]);
  const resoudre = React.useCallback(a => resoudreAccord(a, platsParId, boutons, jourBoutons), [platsParId, boutons, jourBoutons]);
  // Un onglet par famille réellement présente sur la fiche. Un type inconnu
  // (import ancien, famille ajoutée plus tard) garde son propre onglet plutôt
  // que d'être avalé : sans ça l'accord n'a pas d'onglet, donc il est invisible
  // en salle - exactement ce qui arrivait aux cocktails et aux thés.
  const groupes = React.useMemo(() => {
    const parType = new Map();
    (fiche.accords || []).forEach(a => {
      const id = (a && a.type) || 'vin';
      if (!parType.has(id)) parType.set(id, []);
      parType.get(id).push(a);
    });
    const connus = ACCORD_TYPES
      .filter(t => parType.has(t.id))
      .map(t => ({ ...t, items: parType.get(t.id) }));
    const inconnus = [...parType.keys()]
      .filter(id => !ACCORD_TYPE_IDS.includes(id))
      .map(id => ({ id, label: id, items: parType.get(id) }));
    return [...connus, ...inconnus];
  }, [fiche.accords]);
  const [accordTab, setAccordTab] = React.useState(null);
  const groupeActif = groupes.find(g => g.id === accordTab) || groupes[0] || null;

  const boissons = (items) => (
    <ul className="fv-accords">
      {items.map((a, i) => {
        // 'libre' : l'affichage d'avant le lot. Relié : le nom de la boisson,
        // nom propre jamais traduit. L'état se dit par le texte ; le trait ne
        // fait que l'appuyer.
        const r = resoudre(a);
        return (
          <li key={i} className={r.etat === 'rupture' ? 'fv-accord fv-accord--rupture' : 'fv-accord'}>
            {r.etat === 'libre'
              ? <span className="fv-accord-nom">{a.nom}</span>
              : <span className="fv-accord-nom" data-no-translate="">{r.nom}</span>}
            {r.etat === 'rupture' && <span className="fv-accord-etat">En rupture aujourd’hui</span>}
            {r.etat === 'retire' && canEdit && <span className="fv-accord-etat fv-accord-etat--retire">Cette boisson n’est plus à la carte.</span>}
            {a.region && <span className="fv-accord-region">{a.region}</span>}
            {a.alternative && <span className="fv-accord-alt">{a.alternative}</span>}
            {a.notes && <span className="fv-accord-notes">{a.notes}</span>}
          </li>
        );
      })}
    </ul>
  );

  const familles = (fiche.accordsGeneraux || []).map(g => String(g || '').trim()).filter(Boolean);

  return (
    <section className="fv-bloc">
      <h3 className="fv-titre-section">Accords mets & boissons</h3>
      {familles.length > 0 && (
        <p className="fv-familles">
          <span>Familles recommandées :</span>{' '}
          {familles.map((g, i) => (
            <React.Fragment key={i}>{i > 0 && ', '}<span>{g}</span></React.Fragment>
          ))}
        </p>
      )}
      {!groupeActif ? <p className="fv-vide">Vous n’avez aucun accord renseigné.</p> : enListe ? (
        groupes.map(g => <div key={g.id} className="fs-famille"><h4 className="fv-sous-titre">{g.label}</h4>{boissons(g.items)}</div>)
      ) : (
        <>
          <SegmentedTabs
            size="sm"
            active={groupeActif.id}
            onChange={setAccordTab}
            tabs={groupes.map(g => {
              const nbRupture = g.items.filter(a => resoudre(a).etat === 'rupture').length;
              return {
                id: g.id,
                label: <>{g.label}<span className="fv-onglet-nombre" data-no-translate="">{g.items.length}</span>{nbRupture > 0 && <span className="fv-onglet-rupture"><span data-no-translate="">{nbRupture}</span> <span>en rupture</span></span>}</>,
              };
            })}
          />
          {boissons(groupeActif.items)}
        </>
      )}
    </section>
  );
}
