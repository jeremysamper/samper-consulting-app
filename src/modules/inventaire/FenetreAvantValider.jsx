import React from 'react';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import { dateCH } from './inventaireLignes.js';
import { controleValidation } from './controleValidation.js';
import { ecrireNombre } from './unitesInventaire.js';

// Contrôle avant validation (lot A, A3). « Terminer le comptage » ouvre cette
// fenêtre de l'app, jamais une boîte du navigateur. Elle dit le total et sa
// comparaison au dernier inventaire validé du même périmètre, les produits
// pas comptés (enregistrés à zéro), les produits comptés sans prix et les
// lignes à la valeur inhabituelle. Elle avertit, elle ne bloque pas (D5).
// Toucher un produit listé ramène au comptage, sur lui.
//
// Props : inventaire, perimetre, reference (dernier inventaire validé du
//         périmètre, ou null), onRevenir(ligneId?), onValider(), onClose

const N = ({ children }) => <span data-no-translate>{children}</span>;

// Même écriture que la vue « Écarts » : deux décimales, séparateurs suisses.
const chf = (n) => (Number(n) || 0).toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const montantSigne = (n) => `${n < 0 ? '−' : '+'}CHF ${chf(Math.abs(n))}`;
const pourCent = (n) => `${n < 0 ? '−' : '+'}${Math.abs(n).toLocaleString('fr-CH', { maximumFractionDigits: 1 })} %`;

// `affiches` : produits montrés d'emblée. Les longues listes (pas comptés,
// sans prix) partent repliées : les deux actions du pied restent en vue.
function ListeProduits({ produits, detail, onToucher, affiches = 5 }) {
  const [tout, setTout] = React.useState(false);
  const vus = tout ? produits : produits.slice(0, affiches);
  return (
    <div>
      {vus.map(p => (
        <Rangee key={p.id} brut titre={p.produit} detail={detail ? detail(p) : null} onClick={() => onToucher(p.id)} />
      ))}
      {!tout && produits.length > affiches && (
        <Btn onClick={() => setTout(true)} style={{ marginLeft: -8 }}>
          <span><span>{affiches ? 'Voir tout' : 'Voir les produits'}</span> <N>({produits.length})</N></span>
        </Btn>
      )}
    </div>
  );
}

export default function FenetreAvantValider({ inventaire, perimetre, reference, onRevenir, onValider, onClose }) {
  const controle = React.useMemo(() => controleValidation({ inventaire, reference }), [inventaire, reference]);
  const [busy, setBusy] = React.useState(false);
  const { nonComptes, sansPrix, signalees, total, totalReference, ecart, ecartPct, totalSignale } = controle;

  const valider = async () => {
    setBusy(true);
    try { await onValider(); } finally { setBusy(false); }
  };

  return (
    <Fenetre
      id="inventaire-avant-valider"
      titre="Vérifications"
      sousTitre={<><span>Périmètre</span> <N>{perimetre}</N>, <span>inventaire du</span> <N>{dateCH(inventaire.date)}</N></>}
      onClose={onClose}
      largeur={560}
      pied={(
        <>
          <span style={{ flex: '1 1 20px' }} />
          <Btn onClick={() => onRevenir()} disabled={busy}>Revenir au comptage</Btn>
          <Btn variant="primary" onClick={valider} disabled={busy}>Valider l'inventaire</Btn>
        </>
      )}
    >
      <section style={st.bloc}>
        <div style={st.totalLigne}>
          <span style={st.libelle}>Total</span>
          <N><span style={st.chiffre}>CHF{' '}{chf(total)}</span></N>
        </div>
        {controle.reference ? (
          <>
            <p style={st.phrase}>
              <span>Dernier inventaire validé, le</span> <N>{dateCH(controle.reference.date)}</N> : <N>CHF{' '}{chf(totalReference)}</N>.
            </p>
            <p style={{ ...st.phrase, ...(totalSignale ? st.alerte : null) }}>
              <span>Écart</span> : <N>{montantSigne(ecart)}{ecartPct != null ? ` (${pourCent(ecartPct)})` : ''}</N>.
              {totalSignale && <> <span>Plus de</span> <N>30{' '}%</N> : <span>vérifiez les quantités et les unités.</span></>}
            </p>
          </>
        ) : (
          <p style={st.phrase}>Premier inventaire de ce périmètre, sans comparaison.</p>
        )}
      </section>

      {signalees.length > 0 && (
        <section style={st.bloc}>
          <p style={{ ...st.phrase, ...st.alerte }}>
            {signalees.length > 1
              ? <><N>{signalees.length}</N> <span>valeurs inhabituelles. Vérifiez la quantité et l&apos;unité.</span></>
              : <span>1 valeur inhabituelle. Vérifiez la quantité et l&apos;unité.</span>}
          </p>
          <ListeProduits
            produits={signalees}
            detail={p => <><span>avant</span> <N>CHF{' '}{chf(p.valeurAvant)}</N>, <span>aujourd'hui</span> <N>CHF{' '}{chf(p.valeur)}</N></>}
            onToucher={onRevenir}
          />
        </section>
      )}

      {nonComptes.length > 0 && (
        <section style={st.bloc}>
          <p style={st.phrase}>
            {nonComptes.length > 1
              ? <><N>{nonComptes.length}</N> <span>produits ne sont pas comptés. Ils seront enregistrés à zéro.</span></>
              : <span>1 produit n'est pas compté. Il sera enregistré à zéro.</span>}
          </p>
          <ListeProduits produits={nonComptes} affiches={0} onToucher={onRevenir} />
        </section>
      )}

      {sansPrix.length > 0 && (
        <section style={st.bloc}>
          <p style={st.phrase}>
            {sansPrix.length > 1
              ? <><N>{sansPrix.length}</N> <span>produits comptés sans prix. Ils valent CHF 0 dans le total.</span></>
              : <span>1 produit compté sans prix. Il vaut CHF 0 dans le total.</span>}
          </p>
          <ListeProduits produits={sansPrix} affiches={0} detail={p => <N>{ecrireNombre(p.quantite)} {p.unite}</N>} onToucher={onRevenir} />
        </section>
      )}
    </Fenetre>
  );
}

const st = {
  bloc: { padding: '12px 0', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)' },
  phrase: { margin: '0 0 8px', fontSize: 'var(--t2)', lineHeight: 1.45, color: 'var(--text)' },
  alerte: { color: 'var(--warning-text)' },
  totalLigne: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 6 },
  libelle: { fontSize: 'var(--t2)', color: 'var(--text3)' },
  chiffre: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)', fontSize: 'var(--t5)', color: 'var(--text)', whiteSpace: 'nowrap' },
};
