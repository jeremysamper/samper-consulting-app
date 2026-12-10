import React from 'react';
import { Btn, Panneau, ligneStyle } from '../../components/ui/index.jsx';
import { resumerEffet } from '../catalogue/effetsHausseFiches.js';
import { dateCH } from '../inventaire/inventaireLignes.js';
import { useEffetsHausses } from './haussesTableau.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Hausses de prix » (Factures & achats) : réservé au droit « Régler les
// factures » (factures_achat), comme les échéances. Les hausses viennent de
// useHaussesPrix (haussesPrixDonnees.js), calculées par haussesPrix
// (analysesAchats.js) sur les documents d'achat déjà lus par l'écran.
// Chaque ligne : l'article, le fournisseur, la pièce et sa date, le prix
// d'avant et le nouveau à l'unité, l'écart en pour cent, en CHF à l'unité et
// sur la pièce. Un seul contrôle par ligne : « Marquer comme vu », ou
// « Remettre à voir ».
// Sous chaque hausse, pour qui voit aussi le widget du tableau de bord
// (`voitFiches`, posé par Inventaire.jsx) : les fiches qui utilisent le
// produit et l'écart de leur coût par portion, trois au plus. Même calcul et
// même lecture que le widget (useEffetsHausses, haussesTableau.js), d'un seul
// tenant pour toute la liste. Une lecture en échec le dit une fois et garde
// les hausses à l'écran.
// Nombres, dates et noms dans leurs propres nœuds (traduction du DOM).
// ─────────────────────────────────────────────────────────────────────────────

const nf = (v, min, max) => Number(v).toLocaleString('fr-CH', { minimumFractionDigits: min, maximumFractionDigits: max });
const prixTexte = (v) => nf(v, 2, Math.abs(v) < 0.1 ? 4 : 2);
const UNITES = { kg: 'CHF/kg', L: 'CHF/L' };
const Unite = ({ u }) => (UNITES[u] ? <span data-no-translate>{UNITES[u]}</span> : <span>CHF la pièce</span>);
const PIECE = { facture: 'facture du', bon_livraison: 'bon de livraison du' };
const FICHES_PAR_HAUSSE = 3;

// Écart d'une fiche : par portion quand la fiche a des portions, sinon le
// coût matière en pour cent, sinon la phrase qui dit qu'il ne se calcule pas.
// Pour cent écrit comme le widget du tableau de bord (une décimale au plus).
function EcartFiche({ f }) {
  const cout = f.deltaPct != null
    ? <><span>coût matière</span> <span style={st.chiffre}>{`${f.deltaPct > 0 ? '+' : ''}${nf(f.deltaPct, 0, 1)} %`}</span></>
    : null;
  if (f.deltaParPortion == null) return cout || <span>l'écart ne peut pas être calculé</span>;
  return (
    <>
      {Math.abs(f.deltaParPortion) < 0.005
        ? <><span>moins de</span> <span style={st.chiffre}>{nf(0.01, 2, 2)}</span></>
        : <span style={st.chiffre}>{`+${nf(f.deltaParPortion, 2, 2)}`}</span>}
      {' '}<span data-no-translate>CHF</span> <span>par portion</span>
      {cout && <>, {cout}</>}
    </>
  );
}

function FichesTouchees({ effet }) {
  const r = resumerEffet(effet, FICHES_PAR_HAUSSE);
  if (!r) return null;
  if (r.cas === 'non-relie') return <span style={st.detail}>Cet article n'est pas relié au catalogue. L'effet sur les fiches n'est pas calculé.</span>;
  if (r.cas === 'aucune') return <span style={st.detail}>Aucune fiche n'utilise ce produit.</span>;
  if (r.cas === 'autre-prix') {
    return (
      <span style={st.detail}>
        <span style={st.chiffre}>{r.nb}</span> <span>{r.nb > 1 ? 'fiches utilisent ce produit.' : 'fiche utilise ce produit.'}</span>
        {' '}<span>Le catalogue retient un autre prix pour ce produit : l'effet sur les fiches n'est pas calculé.</span>
      </span>
    );
  }
  return (
    <>
      <span style={st.fichesTitre}>Fiches touchées</span>
      {r.fiches.map((f) => (
        <span key={f.id} style={st.detail} data-fiche-touchee="">
          <span style={st.ficheNom}>{f.nom}</span> : <EcartFiche f={f} />
        </span>
      ))}
      {/* Une phrase entière : « et » seul ne serait pas traduit (le traducteur du DOM laisse les mots de moins de trois lettres). */}
      {r.reste > 0 && (
        <span style={st.detail}>
          <span style={st.chiffre}>{r.reste}</span> <span>{r.reste > 1 ? 'autres fiches utilisent aussi ce produit.' : 'autre fiche utilise aussi ce produit.'}</span>
        </span>
      )}
    </>
  );
}

function Ligne({ h, derniere, action, fiches }) {
  return (
    <div style={{ ...ligneStyle({ derniere }), ...st.ligne }} data-hausse="">
      <div style={st.texte}>
        <span style={st.nom}>{h.nom}</span>
        <span style={st.detail}>
          <span data-no-translate>{h.fournisseur}</span>, <span>{PIECE[h.typeDocument] || 'facture du'}</span> <span>{dateCH(h.date)}</span>
          {h.numero ? <> <span style={st.numero} data-no-translate>{`n° ${h.numero}`}</span></> : null}
        </span>
        <span style={st.detail}>
          <span style={st.chiffre}>{prixTexte(h.prixAvant)}</span> <span aria-hidden="true">→</span> <span style={st.chiffre}>{prixTexte(h.prix)}</span> <Unite u={h.unite} />
          <span>, prix d'avant du</span> <span>{dateCH(h.dateAvant)}</span>
        </span>
        <span style={st.detail}>
          <span style={st.chiffre}>{`+${prixTexte(h.ecartUnite)}`}</span> <Unite u={h.unite} />
          <span>, soit</span> <span style={st.chiffre}>{nf(h.surcout, 2, 2)}</span> <span>CHF de plus sur ce document</span>
        </span>
        {fiches}
        {h.doute && <span style={st.doute}>Lecture à vérifier : le montant n'a pas été retrouvé sur la ligne imprimée.</span>}
        {h.vu && (
          <span style={st.vu}><span>vue le</span> <span>{dateCH(String(h.vu.vuLe || '').slice(0, 10))}</span></span>
        )}
      </div>
      <div style={st.droite}>
        <span style={st.ecart}>{`+${nf(h.ecartPct, 1, 1)} %`}</span>
        {action}
      </div>
    </div>
  );
}

export default function HaussesPrix({ hausses, etabId = null, voitFiches = false }) {
  const { etat, seuil, aVoir, dejaVues, fenetreJours, marquerVue, remettreAVoir } = hausses;
  // Toutes les hausses de l'écran, à voir et déjà vues : une seule lecture,
  // qu'une hausse marquée comme vue ne refait pas.
  const toutes = React.useMemo(() => (etat === 'ready' ? [...aVoir, ...dejaVues] : null), [etat, aVoir, dejaVues]);
  const lecture = useEffetsHausses({ etabId, hausses: toutes, enabled: Boolean(voitFiches) });
  const fiches = (h) => (voitFiches ? <FichesTouchees effet={lecture.effets.get(h.cle)} /> : null);

  if (etat === 'loading') return <p style={st.attente}>Chargement…</p>;
  if (etat === 'absente') return <p style={st.attente}>Les hausses de prix ne sont pas encore activées sur la base de données.</p>;
  if (etat === 'error') return <p style={st.attente}>Les hausses de prix n'ont pas pu être lues. Réessayez dans un instant.</p>;

  return (
    <div style={st.page}>
      <p style={st.intro}>
        <span>Prix à l'unité (kilo, litre ou pièce) comparé au prix précédent du même article chez le même fournisseur, sur les factures et les bons de livraison des</span>
        {' '}<span>{fenetreJours}</span> <span>derniers jours.</span>
        {' '}<span>Alerte dès</span> <span>{`+${nf(seuil, 0, 1)} %`}</span><span>.</span>
        {' '}<span>Le seuil se règle dans les réglages de Factures & achats.</span>
      </p>
      {voitFiches && lecture.etat === 'erreur' && (
        <p style={st.attente}>Les fiches touchées n'ont pas pu être lues. Réessayez dans un instant.</p>
      )}

      <Panneau style={st.carte}>
        <div style={st.titre}>
          <span>À voir</span>
          {aVoir.length > 0 && <span style={st.compte}>{aVoir.length}</span>}
        </div>
        {aVoir.length === 0
          ? <p style={st.vide}>Aucune hausse à voir.</p>
          : (
            <div style={st.liste}>
              {aVoir.map((h, i) => (
                <Ligne key={h.cle} h={h} derniere={i === aVoir.length - 1} fiches={fiches(h)}
                  action={<Btn small variant="ghost" onClick={() => marquerVue(h.cle)}>Marquer comme vu</Btn>} />
              ))}
            </div>
          )}
      </Panneau>

      {dejaVues.length > 0 && (
        <Panneau style={st.carte}>
          <div style={st.titre}><span>Déjà vues</span></div>
          <div style={st.liste}>
            {dejaVues.map((h, i) => (
              <Ligne key={h.cle} h={h} derniere={i === dejaVues.length - 1} fiches={fiches(h)}
                action={<Btn small variant="ghost" onClick={() => remettreAVoir(h.cle)}>Remettre à voir</Btn>} />
            ))}
          </div>
        </Panneau>
      )}
    </div>
  );
}

// Direction Galet : le texte posé sur la page, chaque liste dans une carte
// blanche (Panneau), lignes séparées par le filet doux de ligneStyle.
const st = {
  page: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  intro: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5 },
  attente: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)' },
  carte: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  titre: { display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font)', fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)', lineHeight: 1.25 },
  compte: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g1)', fontSize: 'var(--t2)', color: 'var(--text2)' },
  vide: { margin: 0, padding: '8px 0', fontSize: 'var(--t2)', color: 'var(--text2)' },
  liste: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  ligne: { alignItems: 'flex-start', padding: '10px 0', boxSizing: 'border-box' },
  texte: { display: 'flex', flexDirection: 'column', gap: 2, flex: '1 1 auto', minWidth: 0 },
  nom: { fontWeight: 'var(--g2)', color: 'var(--text)', overflowWrap: 'anywhere' },
  detail: { fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.5 },
  numero: { color: 'var(--text3)' },
  chiffre: { fontFamily: 'var(--font-num)', color: 'var(--text)' },
  fichesTitre: { marginTop: 4, fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text)', lineHeight: 1.5 },
  ficheNom: { color: 'var(--text)', overflowWrap: 'anywhere' },
  doute: { fontSize: 'var(--t1)', color: 'var(--warning-text)', lineHeight: 1.5 },
  vu: { fontSize: 'var(--t1)', color: 'var(--text3)' },
  droite: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, flexShrink: 0 },
  ecart: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)', fontSize: 'var(--t4)', color: 'var(--warning-text)', whiteSpace: 'nowrap' },
};
