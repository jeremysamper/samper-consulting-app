import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Choix, Fenetre, st } from '../../../components/ui/Fenetres.jsx';
import { makeSearchMatcher } from '../../../utils/searchText.js';
import { chf } from '../facturation/calculs.js';
import { labelRegime } from '../choixMenu.js';
import { NUMERO_COMPLEMENTS, SECTIONS_MENU, TYPES_GROUPE, metaType, plurielSection } from '../typesGroupe.js';

// ─────────────────────────────────────────────────────────────────────────────
// Fenêtres du bloc menu d'un devis (lot 3 des devis, 02.12.2026).
//
// « Ajouter un menu » : les menus du type du devis d'abord, les autres types
// repliés. Un toucher copie le menu en bloc ; le modèle n'est jamais écrit.
//
// « Remplacer » et « Ajouter un plat » : une recherche par mots
// (makeSearchMatcher) parmi les plats des autres menus, puis, dès qu'on tape,
// parmi la carte et les fiches techniques (les mêmes que SelecteurFiche), et
// enfin un plat sans fiche au nom tapé. Un toucher choisit.
// ─────────────────────────────────────────────────────────────────────────────

const s = {
  groupe: { ...st.sectionTitre, marginTop: 8 },
  replie: {
    display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 48, padding: '8px 0',
    background: 'transparent', borderWidth: 0, cursor: 'pointer',
    fontFamily: 'var(--font)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)', textAlign: 'left',
  },
  compte: { fontSize: 'var(--t1)', color: 'var(--text2)', fontWeight: 'var(--g1)' },
  vide: { fontSize: 'var(--t1)', color: 'var(--text2)', margin: '4px 0' },
  barre: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  bascule: { display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, fontSize: 'var(--t1)', color: 'var(--text)', cursor: 'pointer' },
  caseACocher: { width: 20, height: 20, flexShrink: 0, accentColor: 'var(--accent)' },
};

const ordreType = (t) => TYPES_GROUPE.findIndex((x) => x.id === t);
const nbPlats = (m) => (Array.isArray(m?.lignes) ? m.lignes.length : 0);

function detailMenu(m) {
  const morceaux = [];
  if (m.prixPax != null) morceaux.push(<span key="p" data-no-translate>{`${chf(m.prixPax)} CHF`}</span>, ' par personne');
  const n = nbPlats(m);
  morceaux.push(`${morceaux.length ? ', ' : ''}${n} ${n > 1 ? 'plats' : 'plat'}`);
  return <>{morceaux}</>;
}

export function FenetreAjouterMenu({ menus, typeGroupe, onChoisir, onClose }) {
  const [ouverts, setOuverts] = useState(() => new Set());
  const parType = useMemo(() => {
    const map = new Map();
    (menus || [])
      .filter((m) => m && m.numero !== NUMERO_COMPLEMENTS)
      .sort((a, b) => ordreType(a.typeGroupe) - ordreType(b.typeGroupe) || a.numero - b.numero)
      .forEach((m) => {
        if (!map.has(m.typeGroupe)) map.set(m.typeGroupe, []);
        map.get(m.typeGroupe).push(m);
      });
    return map;
  }, [menus]);
  const duType = parType.get(typeGroupe) || [];
  const autres = [...parType.entries()].filter(([t]) => t !== typeGroupe);
  const basculer = (t) => setOuverts((p) => { const n = new Set(p); if (n.has(t)) n.delete(t); else n.add(t); return n; });
  const choix = (m) => (
    <Choix
      key={m.id || `${m.typeGroupe}-${m.numero}`}
      titre={<><span data-no-translate>{`Menu n°${m.numero}`}</span>{m.nom ? `, ${m.nom}` : ''}</>}
      detail={detailMenu(m)}
      onClick={() => onChoisir(m)}
    />
  );
  return (
    <Fenetre id="dv-ajouter-menu" titre="Ajouter un menu" sousTitre="Une copie entre dans le devis, le menu modèle ne change pas." onClose={onClose} largeur={520}>
      <div style={st.section}>
        <div style={s.groupe}>{metaType(typeGroupe).label}</div>
        {duType.length ? duType.map(choix) : <p style={s.vide}>Vous n’avez pas encore composé de menu pour ce type de groupe.</p>}
      </div>
      {autres.map(([t, liste]) => (
        <div key={t} style={st.section}>
          <button type="button" style={s.replie} aria-expanded={ouverts.has(t)} onClick={() => basculer(t)}>
            <span style={{ flex: '1 1 auto' }}>{metaType(t).label} <span style={s.compte}>({liste.length})</span></span>
            <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" style={{ transform: ouverts.has(t) ? 'rotate(180deg)' : undefined }} />
          </button>
          {ouverts.has(t) && liste.map(choix)}
        </div>
      ))}
    </Fenetre>
  );
}

// Un plat choisi, au format d'une ligne de menu (sans montant ni id).
const depuisLigne = (l) => {
  const { id, prix, supplement, ...reste } = l;
  return reste;
};

export function FenetreChoixPlat({
  mode, plat = null, section: sectionDepart, menus, exclure, plats, recettes, onChoisir, onClose,
}) {
  const [recherche, setRecherche] = useState('');
  const [section, setSection] = useState(sectionDepart || 'plat');
  const [toutes, setToutes] = useState(false);
  const match = useMemo(() => makeSearchMatcher(recherche), [recherche]);

  const dansMenus = useMemo(() => (menus || [])
    .filter((m) => m && m.numero !== NUMERO_COMPLEMENTS)
    .filter((m) => !(m.typeGroupe === exclure?.typeGroupe && Number(m.numero) === Number(exclure?.numero)))
    .sort((a, b) => ordreType(a.typeGroupe) - ordreType(b.typeGroupe) || a.numero - b.numero)
    .map((m) => ({
      menu: m,
      lignes: (m.lignes || []).filter((l) => l && String(l.libelle || '').trim()
        && (toutes || l.section === section) && match(l.libelle, l.description, l.rubrique)),
    }))
    .filter((b) => b.lignes.length), [menus, exclure, section, toutes, match]);
  const carte = useMemo(() => (match.active
    ? (plats || []).filter((p) => p.actif !== false && match(p.nom, p.categorie)).slice(0, 30) : []), [plats, match]);
  const fiches = useMemo(() => (match.active
    ? (recettes || []).filter((r) => match(r.nom)).slice(0, 30) : []), [recettes, match]);
  const libre = recherche.trim();

  const choisir = (choisi) => onChoisir(choisi, section);
  const titre = mode === 'remplacer' ? 'Remplacer un plat' : 'Ajouter un plat';
  const sousTitre = mode === 'remplacer' && plat ? `À la place de « ${plat.libelle} »` : undefined;

  return (
    <Fenetre id="dv-choix-plat" titre={titre} sousTitre={sousTitre} onClose={onClose} largeur={560}>
      <div style={st.section}>
        <input
          type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)} style={st.champ}
          placeholder="Chercher un plat : truite, morilles, burrata" aria-label="Chercher un plat" autoFocus
        />
        <div style={s.barre}>
          {mode === 'ajouter' && (
            <select value={section} onChange={(e) => setSection(e.target.value)} aria-label="Rubrique" style={{ ...st.champ, flex: '1 1 180px', width: 'auto' }}>
              {SECTIONS_MENU.map((x) => <option key={x.id} value={x.id}>{x.pluriel}</option>)}
            </select>
          )}
          <label style={{ ...s.bascule, flex: '1 1 220px' }}>
            <input type="checkbox" checked={toutes} onChange={(e) => setToutes(e.target.checked)} style={s.caseACocher} />
            <span>Toutes les rubriques des autres menus</span>
          </label>
        </div>
      </div>

      {libre && (
        <div style={st.section}>
          <Choix titre={`« ${libre} »`} detail="Plat sans fiche, à relier plus tard" onClick={() => choisir({ libelle: libre })} />
        </div>
      )}

      <div style={st.section}>
        <div style={s.groupe}>Dans les autres menus, {toutes ? 'toutes les rubriques' : plurielSection(section).toLowerCase()}</div>
        {!dansMenus.length && <p style={s.vide}>Nous n’avons trouvé aucun plat qui corresponde à votre recherche.</p>}
        {dansMenus.map((b) => (
          <div key={b.menu.id || `${b.menu.typeGroupe}-${b.menu.numero}`} style={st.section}>
            <div style={{ ...st.sectionTitre, color: 'var(--text3)' }}>
              {metaType(b.menu.typeGroupe).label} <span data-no-translate>{`n°${b.menu.numero}`}</span>{b.menu.nom ? `, ${b.menu.nom}` : ''}
            </div>
            {b.lignes.map((l) => (
              <Choix
                key={l.id} titre={l.libelle}
                detail={[toutes ? plurielSection(l.section) : '', l.regime ? labelRegime(l.regime).toLowerCase() : ''].filter(Boolean).join(', ') || undefined}
                onClick={() => choisir(depuisLigne(l))}
              />
            ))}
          </div>
        ))}
      </div>

      {match.active ? (
        <>
          {carte.length > 0 && (
            <div style={st.section}>
              <div style={s.groupe}>Carte</div>
              {carte.map((p) => (
                <Choix key={p.id} titre={p.nom} detail={p.categorie || undefined} onClick={() => choisir({ libelle: p.nom, platId: p.id, recetteIds: [] })} />
              ))}
            </div>
          )}
          {fiches.length > 0 && (
            <div style={st.section}>
              <div style={s.groupe}>Fiches techniques</div>
              {fiches.map((r) => (
                <Choix key={r.id} titre={r.nom} onClick={() => choisir({ libelle: r.nom, platId: null, recetteIds: [r.id] })} />
              ))}
            </div>
          )}
        </>
      ) : (
        <p style={s.vide}>Recherche aussi dans la carte et les fiches techniques.</p>
      )}
    </Fenetre>
  );
}
