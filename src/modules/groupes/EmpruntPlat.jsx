import { useMemo, useState } from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { fen, st as stF } from '../../components/ui/Fenetres.jsx';
import Portail from '../../components/ui/Portail.jsx';
import { makeSearchMatcher } from '../../utils/searchText.js';
import {
  labelRegime, libelleFenetre, ligneServieLe, metaSaison, saisonDeDate,
} from './choixMenu.js';
import { NUMERO_COMPLEMENTS, TYPES_GROUPE, metaType, plurielSection } from './typesGroupe.js';

// ─────────────────────────────────────────────────────────────────────────────
// Prendre un plat dans un autre menu, à titre exceptionnel : une entrée du
// menu à 119 pour un mariage à 95, le plat d'un séminaire pour un groupe.
//
// On ne propose que ce qui est servi à la date du groupe : la saison et les
// fenêtres courtes (« de mai à juin ») s'appliquent aussi aux emprunts. Par
// défaut la même rubrique (une entrée pour une entrée), avec un interrupteur
// pour élargir. Le supplément par personne se saisit à la main : il s'ajoute
// au prix du menu dans le récapitulatif. Sans accès aux prix (cuisinier), il
// reste à zéro et se règle avec le patron.
// ─────────────────────────────────────────────────────────────────────────────

export default function EmpruntPlat({
  menus, exclure, section, dateISO, voirPrix = false, onChoisir, onClose,
}) {
  const [recherche, setRecherche] = useState('');
  const [toutes, setToutes] = useState(false);
  const [choisi, setChoisi] = useState(null); // { menu, ligne }
  const [supplement, setSupplement] = useState('');
  const saison = saisonDeDate(dateISO);

  const blocs = useMemo(() => {
    const match = makeSearchMatcher(recherche);
    const ordreType = (t) => TYPES_GROUPE.findIndex((x) => x.id === t);
    return (menus || [])
      .filter((m) => m.numero !== NUMERO_COMPLEMENTS)
      .filter((m) => !(m.typeGroupe === exclure?.typeGroupe && m.numero === Number(exclure?.numero)))
      .sort((a, b) => ordreType(a.typeGroupe) - ordreType(b.typeGroupe) || a.numero - b.numero)
      .map((m) => ({
        menu: m,
        lignes: (m.lignes || []).filter((l) => (toutes || l.section === section)
          && ligneServieLe(l, dateISO)
          && match(l.libelle, l.description, l.rubrique)),
      }))
      .filter((b) => b.lignes.length);
  }, [menus, exclure, section, dateISO, toutes, recherche]);

  function valider() {
    if (!choisi) return;
    const n = Number(String(supplement).replace(',', '.'));
    onChoisir({
      source: { typeGroupe: choisi.menu.typeGroupe, numero: choisi.menu.numero, ligneId: choisi.ligne.id },
      ligne: choisi.ligne,
      supplement: Number.isFinite(n) ? n : 0,
    });
  }

  // La page est un conteneur de requêtes : une fenêtre fixe s'y calerait sur la
  // page, pas sur l'écran. Elle se rend au bout du document.
  return (
    <Portail><div
      className="modal-full-overlay"
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 1100, padding: 16,
      }}
      onClick={onClose}
    >
      <div
        className="modal-full"
        style={{
          background: 'var(--surface)', width: 620, maxWidth: '100%', maxHeight: '90vh',
          borderRadius: 'var(--r-xl)', display: 'flex', flexDirection: 'column',
          boxShadow: 'var(--sh-lg)', overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={fen.entete}>
          <div style={{ minWidth: 0 }}>
            <div style={fen.titre}>Prendre dans un autre menu</div>
            <div style={fen.sousTitre}>
              {plurielSection(section)}, servis {saison ? `en ${metaSaison(saison).label.toLowerCase()}` : ''} à la date du groupe
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="ui-fermer" style={fen.fermer}>×</button>
        </div>

        <div style={fen.corps}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <input
              type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)}
              placeholder="Chercher un plat : truite, morilles, burrata"
              aria-label="Chercher un plat"
              style={{ ...st.champ, minHeight: 44 }}
            />
            <label style={st.bascule}>
              <input type="checkbox" checked={toutes} onChange={(e) => setToutes(e.target.checked)} style={st.case} />
              <span>Toutes les rubriques, pas seulement {plurielSection(section).toLowerCase()}</span>
            </label>

            {!blocs.length && <div style={st.vide}>Aucun des plats servis à cette date ne correspond à votre recherche.</div>}

            {blocs.map((b) => (
              <div key={b.menu.id}>
                <div style={st.menuTitre}>
                  {metaType(b.menu.typeGroupe).label}, menu n°{b.menu.numero}
                  {b.menu.nom ? `, ${b.menu.nom}` : ''}
                  {voirPrix && b.menu.prixPax != null ? `, ${b.menu.prixPax} CHF` : ''}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {b.lignes.map((l) => {
                    const actif = choisi?.ligne.id === l.id && choisi?.menu.id === b.menu.id;
                    const details = [
                      toutes ? plurielSection(l.section) : '',
                      labelRegime(l.regime).toLowerCase(),
                      libelleFenetre(l),
                    ].filter(Boolean).join(', ');
                    return (
                      <button
                        key={l.id} type="button" aria-pressed={actif}
                        onClick={() => setChoisi({ menu: b.menu, ligne: l })}
                        style={st.option}
                      >
                        <span style={actif ? st.optionChoisie : undefined}>{l.libelle}</span>
                        {details && <span style={st.detail}>{details}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={fen.pied}>
          {choisi && (
            <div style={{ flex: '1 1 100%', fontSize: 'var(--t2)', color: 'var(--text2)' }}>
              Retenu : <span style={{ color: 'var(--text)' }}>{choisi.ligne.libelle}</span>
            </div>
          )}
          {voirPrix ? (
            <label style={{ ...st.supplement, flex: '1 1 220px' }}>
              <span>Supplément par personne (CHF)</span>
              <input
                type="text" inputMode="decimal" value={supplement}
                onChange={(e) => setSupplement(e.target.value.replace(/[^0-9.,-]/g, ''))}
                placeholder="0"
                style={{ ...st.champ, width: 90, minHeight: 44, textAlign: 'center' }}
              />
            </label>
          ) : (
            <div style={{ flex: '1 1 220px', fontSize: 'var(--t2)', color: 'var(--text2)' }}>
              Si un supplément est prévu, voyez avec le patron pour le régler.
            </div>
          )}
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={valider} disabled={!choisi}>Ajouter ce plat</Btn>
        </div>
      </div>
    </div></Portail>
  );
}
const st = {
  champ: stF.champ,
  bascule: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 'var(--t2)', color: 'var(--text)', cursor: 'pointer' },
  case: { width: 20, height: 20, flexShrink: 0, accentColor: 'var(--accent)' },
  menuTitre: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text2)', margin: '8px 0 2px' },
  option: {
    display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-start', width: '100%', minHeight: 44, padding: '7px 0', cursor: 'pointer', textAlign: 'left',
    background: 'transparent', borderWidth: 0, borderRadius: 0, color: 'var(--text)', fontFamily: 'var(--font)', fontSize: 'var(--t2)', fontWeight: 'var(--g3)', lineHeight: 1.35,
  },
  optionChoisie: { boxShadow: 'inset 0 -3px 0 var(--accent-encre)', paddingBottom: 4 },
  detail: { display: 'block', fontSize: 'var(--t1)', fontWeight: 'var(--g1)', color: 'var(--text2)', marginTop: 2 },
  vide: { fontSize: 'var(--t2)', color: 'var(--text2)' },
  supplement: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 'var(--t2)', color: 'var(--text2)' },
};
