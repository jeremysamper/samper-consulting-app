import React from 'react';
import { Btn, Input } from '../../components/ui/index.jsx';
import { Fenetre, fen } from '../../components/ui/Fenetres.jsx';
import { libelleOption, basculerCuisson, basculerSans, ajouterMessage, retirerOption } from './options.js';
import { REGLAGES_DEFAUT, libelleMode } from './reglages.js';
import Pas from './Pas.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Fiche d'une ligne du ticket (feuille refermable par le geste retour) :
// quantité, mode (En direct, À suivre...), cuisson, « sans ... » (réglés par la
// maison, derniers utilisés, saisie libre), message pour la cuisine ou le bar,
// suppression. Chaque tap écrit tout de suite (onChange) : rien à enregistrer,
// la feuille se referme quand on veut.
// Suppléments (supplements.js) : un toucher sur un choix ajoute une ligne au
// ticket, la fiche reste ouverte.
// Réservée aux lignes en_attente (une ligne envoyée est figée en base).
// Les valeurs saisies et les noms sont des données : data-no-translate.
// ─────────────────────────────────────────────────────────────────────────────

const chf = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);

// Ligne d'une formule (lot 09 du panel) : `formule` porte son nom. La
// quantité ne se change pas, et « Retirer la formule » retire toutes ses
// lignes (onRetirerFormule) à la place de « Supprimer la ligne ».
export default function FicheLigne({
  ligne, sansRecents, reglages = REGLAGES_DEFAUT, suites = [1, 2, 3], supplements = [], onSupplement, onChange, onSupprimer, onClose,
  formule = null, onRetirerFormule,
}) {
  const [sansLibre, setSansLibre] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [cibleMessage, setCibleMessage] = React.useState('cuisine');

  if (!ligne) return null;
  const options = ligne.options || [];
  const cuissonActive = options.find((o) => o.type === 'cuisson')?.valeur || null;
  const sansActifs = options.filter((o) => o.type === 'sans').map((o) => o.valeur);
  const messages = options.filter((o) => o.type === 'message');
  // Les « sans » réglés par la maison d'abord, puis les derniers utilisés,
  // plus ceux déjà posés sur la ligne.
  const chipsSans = [...new Set([...(reglages.sans_rapides || []), ...(sansRecents || []), ...sansActifs])].slice(0, 14);
  // Une cuisson posée avant un changement de réglages reste retirable.
  const cuissons = cuissonActive && !reglages.cuissons.includes(cuissonActive)
    ? [...reglages.cuissons, cuissonActive]
    : reglages.cuissons;

  const majOptions = (next) => onChange({ options: next });

  function ajouterSansLibre() {
    const v = sansLibre.trim();
    if (!v) return;
    majOptions(basculerSans(options, v));
    setSansLibre('');
  }

  function ajouterLeMessage() {
    const v = message.trim();
    if (!v) return;
    majOptions(ajouterMessage(options, v, cibleMessage));
    setMessage('');
  }

  return (
    <Fenetre
      id="caisse-fiche-ligne"
      titre={ligne.libelle}
      brut
      sousTitre={(
        <>
          <span style={st.num}>{chf(Number(ligne.quantite) * Number(ligne.prix_unitaire))}</span> <span>CHF</span>
          {formule && <span data-fiche-formule=""><span>,</span> <span data-no-translate>{formule.nom}</span></span>}
        </>
      )}
      largeur={560}
      onClose={onClose}
      pied={(
        <>
          {formule
            ? <Btn variant="danger" onClick={onRetirerFormule} style={{ marginRight: 'auto' }}>Retirer la formule</Btn>
            : <Btn variant="danger" onClick={onSupprimer} style={{ marginRight: 'auto' }}>Supprimer la ligne</Btn>}
          <Btn variant="primary" onClick={onClose}>Terminer</Btn>
        </>
      )}
    >
      <div data-caisse-fiche-ligne="" style={fen.colonne}>
        {!formule && (
          <Bloc titre="Quantité">
            <Pas
              moins="Réduire la quantité" onMoins={() => onChange({ quantite: Math.max(1, Number(ligne.quantite) - 1) })} auMinimum={Number(ligne.quantite) <= 1}
              plus="Augmenter la quantité" onPlus={() => onChange({ quantite: Number(ligne.quantite) + 1 })}
            >
              <span style={st.qte}>{Number(ligne.quantite)}</span>
            </Pas>
          </Bloc>
        )}

        <Bloc titre="Mode">
          <div className="caisse-mots">
            {suites.map((s) => (
              <Btn key={s} choisi={ligne.suite === s} onClick={() => onChange({ suite: s })}>
                <span data-no-translate>{libelleMode(reglages, s)}</span>
              </Btn>
            ))}
          </div>
        </Bloc>

        {onSupplement && supplements.map((s) => (
          <Bloc key={s.platId} titre={<><span data-no-translate>{s.nom}</span> <span style={st.num}>{chf(s.prix)}</span> <span>CHF</span></>}>
            <div className="caisse-mots">
              {s.choix.map((c) => (
                <Btn key={c} onClick={() => onSupplement(s, c)}><span data-no-translate>{c}</span></Btn>
              ))}
              {s.choix.length === 0 && <Btn onClick={() => onSupplement(s, null)}>Ajouter</Btn>}
            </div>
            {s.choix.length === 0 && (
              <p style={st.aide}>
                <span>Rangez des produits dans la catégorie</span> <span data-no-translate>{s.source}</span>
                <span> : ils s&apos;afficheront ici.</span>
              </p>
            )}
          </Bloc>
        ))}

        <Bloc titre="Cuisson">
          <div className="caisse-mots">
            {cuissons.map((c) => (
              <Btn key={c} choisi={cuissonActive === c} onClick={() => majOptions(basculerCuisson(options, c))}>
                {reglages.perso?.cuissons ? <span data-no-translate>{c}</span> : c}
              </Btn>
            ))}
          </div>
        </Bloc>

        <Bloc titre="Sans">
          {chipsSans.length > 0 && (
            <div className="caisse-mots">
              {chipsSans.map((v) => (
                <Btn key={v} choisi={sansActifs.includes(v)} onClick={() => majOptions(basculerSans(options, v))}>
                  <span data-no-translate>{v}</span>
                </Btn>
              ))}
            </div>
          )}
          <div style={st.rang}>
            <Input value={sansLibre} onChange={(e) => setSansLibre(e.target.value)} placeholder="Sans quoi ? (gluten, oignon...)" style={st.champ} />
            <Btn onClick={ajouterSansLibre}>Ajouter</Btn>
          </div>
        </Bloc>

        <Bloc titre="Message">
          {messages.map((o, i) => (
            <div key={i} style={st.rang}>
              <span style={st.message} data-no-translate>{libelleOption(o)}</span>
              <Btn onClick={() => majOptions(retirerOption(options, o))}>Retirer</Btn>
            </div>
          ))}
          <div className="caisse-mots">
            <Btn choisi={cibleMessage === 'cuisine'} onClick={() => setCibleMessage('cuisine')}>Cuisine</Btn>
            <Btn choisi={cibleMessage === 'bar'} onClick={() => setCibleMessage('bar')}>Bar</Btn>
          </div>
          <div style={st.rang}>
            <Input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Message libre" style={st.champ} />
            <Btn onClick={ajouterLeMessage}>Ajouter</Btn>
          </div>
        </Bloc>
      </div>
    </Fenetre>
  );
}

// Une question de la fiche : son titre, puis ses réponses.
function Bloc({ titre, children }) {
  return (
    <section style={st.bloc}>
      <h3 style={st.titre}>{titre}</h3>
      {children}
    </section>
  );
}
const st = {
  num: { fontFamily: 'var(--font-num)' },
  bloc: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  titre: { margin: 0, color: 'var(--text)', fontSize: 'var(--t2)', fontWeight: 'var(--g3)' },
  rang: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 },
  champ: { flex: '1 1 auto', width: 'auto', minWidth: 0, minHeight: 44 },
  qte: { minWidth: 36, textAlign: 'center', color: 'var(--text)', fontFamily: 'var(--font-num)', fontSize: 'var(--t4)', fontWeight: 'var(--g2)' },
  message: { flex: '1 1 auto', minWidth: 0, color: 'var(--text)', fontSize: 'var(--t2)', overflowWrap: 'anywhere' },
  aide: { margin: 0, color: 'var(--text2)', fontSize: 'var(--t2)', lineHeight: 1.45 },
};
