import { useMemo, useState } from 'react';
import { SegmentedTabs } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import BonCarte, { etatBon } from './BonCarte.jsx';
import { Encart, EtatVide, dateLongue, nomClient, st } from './spaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Tous les bons cadeaux émis, en grille. Le client arrive avec un code : on le
// tape (avec ou sans tirets), le bon apparaît, on le marque utilisé. Un bon
// expiré reste visible et peut être accepté quand même, après confirmation.
// ─────────────────────────────────────────────────────────────────────────────

const FILTRES = [['valable', 'Valables'], ['utilise', 'Utilisés'], ['expire', 'Expirés'], ['tous', 'Tous']];

export default function BonsSpa({ bons, status, clientsParId, aujourdhui, onModifier, onOuvrirClient }) {
  const [recherche, setRecherche] = useState('');
  const [filtre, setFiltre] = useState('valable');
  const cherche = Boolean(recherche.trim());

  const compte = useMemo(() => {
    const c = { valable: 0, utilise: 0, expire: 0, tous: bons.length };
    for (const b of bons) c[etatBon(b, aujourdhui).id] += 1;
    return c;
  }, [bons, aujourdhui]);

  const visibles = useMemo(() => {
    const match = makeSearchMatcher(recherche.replace(/-/g, ' '));
    return bons
      .filter((b) => {
        const c = clientsParId.get(b.clientId);
        return match(b.code.replace(/-/g, ' '), b.code, c?.prenom, c?.nom, b.valeur);
      })
      // Une recherche (un code tapé au comptoir) cherche dans tous les bons.
      .filter((b) => recherche.trim() || filtre === 'tous' || etatBon(b, aujourdhui).id === filtre)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }, [bons, recherche, filtre, clientsParId, aujourdhui]);

  async function basculer(b) {
    const utilise = !b.utiliseAt;
    if (!utilise && !window.confirm(`Remettre le bon ${b.code} comme non utilisé ?`)) return;
    if (utilise && etatBon(b, aujourdhui).id === 'expire'
      && !window.confirm(`Ce bon a expiré le ${dateLongue(b.valableJusqu)}. Le marquer utilisé quand même ?`)) return;
    const { error } = await onModifier(b.id, { utilise_at: utilise ? new Date().toISOString() : null });
    if (error) { notify(error, 'error'); return; }
    notify(utilise ? `Bon ${b.code} marqué utilisé.` : 'Bon de nouveau disponible.', 'success');
  }

  return (
    <div>
      <div className="spa-barre">
        <SegmentedTabs
          tabs={FILTRES.map(([id, mot]) => ({ id, label: <><span>{mot}</span> <span data-no-translate>{compte[id]}</span></> }))}
          active={cherche ? 'tous' : filtre} onChange={(id) => { setRecherche(''); setFiltre(id); }} size="sm" titre="Filtrer les bons"
        />
        <input
          type="search"
          className="spa-recherche"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          placeholder="Saisir un code ou un nom"
          aria-label="Rechercher un bon par code ou par nom"
          style={{ ...st.champ, letterSpacing: recherche ? '0.05em' : 'normal' }}
          autoComplete="off"
          autoCapitalize="characters"
        />
      </div>

      {status === 'error' && <Encart ton="danger">Nous n’avons pas pu récupérer les bons. Vérifiez votre connexion.</Encart>}
      {status === 'ready' && !bons.length && (
        <EtatVide
          titre="Vous n’avez aucun bon pour l’instant."
          texte="Offrez un bon depuis la fiche client. Pour les anniversaires, activez les bons dans les e-mails du spa."
        />
      )}
      {status === 'ready' && bons.length > 0 && !visibles.length && (
        <EtatVide texte={cherche ? 'Nous n’avons pas trouvé de bon pour ce code. Vérifiez les caractères saisis.' : 'Vous n’avez aucun bon dans cette catégorie.'} />
      )}

      {visibles.length > 0 && (
        <div className="grille">
          {visibles.map((b) => {
            const c = clientsParId.get(b.clientId);
            return (
              <BonCarte
                key={b.id}
                bon={b}
                aujourdhui={aujourdhui}
                nomClient={c ? nomClient(c) : null}
                onClient={c ? () => onOuvrirClient(c) : null}
                onBasculer={() => basculer(b)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
