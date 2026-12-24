import { useState } from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import ChoixAllergenes from '../../components/fiches/ChoixAllergenes.jsx';
import { ALLERGENES, LIBELLES_TAGS, VALEURS_TAG_ALLERGENES, libelleTagAllergene, valeurTagAllergene } from '../../utils/allergenes.js';
import './reservations.css';

// ─────────────────────────────────────────────────────────────────────────────
// Ce qu'il faut savoir d'une tablée : les 14 allergènes du référentiel dans leur
// damier, les régimes et les occasions en mots, et ce qui ne figure dans aucune
// liste (« allergie à la fraise »), écrit à la main.
// ─────────────────────────────────────────────────────────────────────────────

const MOTS = [
  { type_tag: 'regime', valeur: 'vegetarien', libelle: 'végétarien' },
  { type_tag: 'regime', valeur: 'vegan', libelle: 'vegan' },
  { type_tag: 'occasion', valeur: 'anniversaire', libelle: 'anniversaire' },
  { type_tag: 'occasion', valeur: 'menu_fixe', libelle: 'menu fixe' },
];

const TYPES = [
  { id: 'allergene', label: 'Allergène' },
  { id: 'regime', label: 'Régime' },
  { id: 'occasion', label: 'Occasion' },
  { id: 'autre', label: 'Autre' },
];

// Les autres valeurs prédéfinies : la valeur enregistrée ne change pas, son
// écriture si.
const libelleLibre = (valeur) => LIBELLES_TAGS[valeur] || libelleTagAllergene(valeur).replace(/_/g, ' ');

const connu = (t) => (t.type_tag === 'allergene' && VALEURS_TAG_ALLERGENES.includes(t.valeur))
  || MOTS.some((m) => m.type_tag === t.type_tag && m.valeur === t.valeur);

export default function ReservationTagSelector({ value = [], onChange }) {
  const [saisie, setSaisie] = useState(null); // { valeur, type } quand la fenêtre est ouverte

  const pose = (type_tag, valeur) => value.some((t) => t.type_tag === type_tag && t.valeur === valeur);
  function basculer(type_tag, valeur) {
    if (pose(type_tag, valeur)) onChange(value.filter((t) => !(t.type_tag === type_tag && t.valeur === valeur)));
    else onChange([...value, { type_tag, valeur, libre: false }]);
  }

  function ajouter() {
    const v = saisie.valeur.trim();
    if (!v) return;
    if (!pose(saisie.type, v)) onChange([...value, { type_tag: saisie.type, valeur: v, libre: true }]);
    setSaisie(null);
  }

  const libres = value.filter((t) => !connu(t));

  return (
    <div className="resa-savoir">
      <ChoixAllergenes
        choisis={ALLERGENES.map((a) => a.id).filter((id) => pose('allergene', valeurTagAllergene(id)))}
        onBasculer={(id) => basculer('allergene', valeurTagAllergene(id))}
      />
      <div className="mots" role="group" aria-label="Régimes et occasions">
        {MOTS.map((m) => (
          <button key={m.valeur} type="button" aria-pressed={pose(m.type_tag, m.valeur)} onClick={() => basculer(m.type_tag, m.valeur)}>
            {m.libelle}
          </button>
        ))}
        {libres.map((t) => (
          <button
            key={`${t.type_tag}-${t.valeur}`} type="button" aria-pressed="true" title="Toucher pour retirer"
            data-allergie={t.type_tag === 'allergene' ? '' : undefined}
            onClick={() => basculer(t.type_tag, t.valeur)}
          >
            <span data-no-translate="">{libelleLibre(t.valeur)}</span>
          </button>
        ))}
        <button type="button" onClick={() => setSaisie({ valeur: '', type: 'allergene' })}>Autre chose à signaler</button>
      </div>

      {saisie && (
        <Fenetre
          id="reservation-precision" titre="Autre chose à signaler" largeur={420} onClose={() => setSaisie(null)}
          pied={(
            <>
              <Btn onClick={() => setSaisie(null)}>Annuler</Btn>
              <Btn variant="primary" disabled={!saisie.valeur.trim()} onClick={ajouter}>Ajouter</Btn>
            </>
          )}
        >
          <label>
            <span style={st.label}>Information pour l&apos;équipe</span>
            <input
              autoFocus
              style={{ ...st.champ, marginTop: 5 }}
              placeholder="Exemple : allergie à la fraise"
              value={saisie.valeur}
              onChange={(e) => setSaisie((s) => ({ ...s, valeur: e.target.value }))}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ajouter(); } }}
            />
          </label>
          <div className="mots" role="group" aria-label="Nature">
            {TYPES.map((t) => (
              <button key={t.id} type="button" aria-pressed={saisie.type === t.id} onClick={() => setSaisie((s) => ({ ...s, type: t.id }))}>
                {t.label}
              </button>
            ))}
          </div>
        </Fenetre>
      )}
    </div>
  );
}
