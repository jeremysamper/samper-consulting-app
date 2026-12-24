import React from 'react';
import { TriangleAlert } from 'lucide-react';
import { Btn, encadreStyle } from '../../components/ui/index.jsx';
import { Fenetre, fen } from '../../components/ui/Fenetres.jsx';
import { choixInitiaux } from './formules.js';

// ─────────────────────────────────────────────────────────────────────────────
// Feuille de choix d'une formule (lot 09 du panel, 25.11.2026) : refermable par
// le geste retour et par Échap.
//
// Le nom et le prix de la formule, puis ses étapes l'une sous l'autre, chaque
// produit en case à toucher. Une étape à un seul produit vendable est déjà choisie. Un
// produit en rupture est grisé et ne se choisit pas. Un produit en conflit
// avec les allergènes de la table porte l'alerte et reste choisissable :
// l'alerte est répétée au-dessus de « Ajouter au ticket ».
//
// L'identifiant du groupe est tiré une fois à l'ouverture : un double toucher
// rejoue le même groupe, et la base ne pose qu'une formule. L'écran n'envoie
// que des identifiants ; le prix est celui de la table, relu.
// ─────────────────────────────────────────────────────────────────────────────

const chf = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);
const nouveauGroupe = () => (typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : ((r % 4) + 8)).toString(16);
  }));

export default function FeuilleFormule({ formule, conflitsDe, onPoser, onClose }) {
  const [choix, setChoix] = React.useState(() => choixInitiaux(formule));
  const [enCours, setEnCours] = React.useState(false);
  const groupe = React.useRef(nouveauGroupe());
  const verrou = React.useRef(false);

  const complet = choix.length === formule.etapes.length && choix.every(Boolean);
  // Alertes des produits choisis, répétées au-dessus du bouton.
  const alertes = formule.etapes.flatMap((e, i) => {
    const p = e.produits.find((x) => x.article.id === choix[i]);
    const conflits = p ? (conflitsDe?.(p.article) || []) : [];
    return conflits.length ? [{ nom: p.article.nom, conflits }] : [];
  });

  async function ajouter() {
    if (!complet || verrou.current) return;
    verrou.current = true;
    setEnCours(true);
    try {
      const ok = await onPoser(choix, groupe.current);
      if (ok) onClose();
    } finally {
      verrou.current = false;
      setEnCours(false);
    }
  }

  return (
    <Fenetre
      id="caisse-feuille-formule"
      titre={formule.nom}
      brut
      sousTitre={<><span style={st.num}>{chf(formule.prix)}</span> <span>CHF</span></>}
      largeur={600}
      onClose={onClose}
      pied={(
        <>
          {!complet && <span style={st.aide}>Choisissez un produit par étape.</span>}
          <Btn variant="primary" onClick={ajouter} disabled={!complet || enCours}>Ajouter au ticket</Btn>
        </>
      )}
    >
      <div data-feuille-formule="" style={fen.colonne}>
        {formule.etapes.map((e, i) => (
          <section key={`${i}-${e.nom}`} data-etape={i + 1}>
            <h3 style={st.etape} data-no-translate>{e.nom}</h3>
            <div className="touches touches--libres caisse-etape">
              {e.produits.map(({ article, rupture }) => {
                const conflits = conflitsDe?.(article) || [];
                const choisi = choix[i] === article.id;
                return (
                  <button
                    key={article.id}
                    type="button"
                    aria-pressed={choisi}
                    aria-disabled={rupture || undefined}
                    data-produit-formule={article.id}
                    data-rupture={rupture ? '' : undefined}
                    data-allergene={conflits.length ? '' : undefined}
                    onClick={() => {
                      if (rupture) return;
                      setChoix((c) => { const n = [...c]; n[i] = article.id; return n; });
                    }}
                  >
                    <span data-no-translate>{article.nom}</span>
                    {rupture && <span style={st.note}>Rupture</span>}
                    {!rupture && conflits.length > 0 && (
                      <span style={st.alerte}>
                        <TriangleAlert size={14} strokeWidth={2} aria-hidden="true" style={{ flexShrink: 0 }} />
                        <span>{conflits.join(', ')}</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        ))}

        {alertes.length > 0 && (
          <div style={{ ...encadreStyle('alerte'), display: 'flex', gap: 8, fontSize: 'var(--t2)', lineHeight: 1.4 }} data-feuille-formule-alerte="">
            <TriangleAlert size={16} strokeWidth={2} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <span>Attention aux allergènes de la table :</span>{' '}
              {alertes.map((a, k) => (
                <React.Fragment key={a.nom}>
                  {k > 0 && ' ; '}
                  <span data-no-translate>{a.nom}</span> <span>({a.conflits.join(', ')})</span>
                </React.Fragment>
              ))}
            </span>
          </div>
        )}

      </div>
    </Fenetre>
  );
}
const st = {
  num: { fontFamily: 'var(--font-num)' },
  etape: { margin: '0 0 8px', color: 'var(--text)', fontSize: 'var(--t2)', fontWeight: 'var(--g3)' },
  note: { fontSize: 'var(--t1)', fontWeight: 'var(--g1)' },
  alerte: { display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--warning-text)', fontSize: 'var(--t1)', fontWeight: 'var(--g2)' },
  aide: { marginRight: 'auto', color: 'var(--text2)', fontSize: 'var(--t2)' },
};
