import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, fen, st as fst } from '../../components/ui/Fenetres.jsx';
import Pas from './Pas.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Lot 12 du panel (26.11.2026) : disponibilité d'un produit de la caisse.
// Quatre choix exclusifs, posés par la RPC caisse_poser_disponibilite : en
// vente, rupture aujourd'hui, épuisé jusqu'à nouvel arrivage, ou « il en
// reste N » aujourd'hui (1 à 999). Ouverte par l'appui long sur une case et
// par la fiche de la case (BoutonFiche), pour les rôles de ROLES_RUPTURE.
//
// La fermeture n'est jamais désactivée pendant l'écriture ; le verrou contre
// la double écriture vit chez l'appelant (verrouRupture de TicketEcran).
// ─────────────────────────────────────────────────────────────────────────────

const CHOIX = [
  { id: 'en_vente', titre: 'En vente', aide: 'Le produit se commande normalement sur toutes les caisses.' },
  { id: 'rupture_jour', titre: 'Rupture aujourd\'hui', aide: 'Retour en vente automatique demain matin.' },
  { id: 'epuise', titre: 'Épuisé jusqu\'à nouvel arrivage', aide: 'À remettre en vente vous-même.' },
  { id: 'portions', titre: "Quantité restante aujourd'hui", aide: 'Chaque vente retire une portion. À zéro, le produit est en rupture jusqu\'au lendemain.' },
];

// État de la règle pure (etatDisponibilite) vers le choix de la feuille.
function choixDepuisEtat(etat) {
  if (etat === 'rupture') return 'rupture_jour';
  if (etat === 'epuise') return 'epuise';
  if (etat === 'compte') return 'portions';
  return 'en_vente';
}

const borner = (n) => Math.min(999, Math.max(1, Math.round(Number(n) || 1)));

export default function FeuilleDisponibilite({
  nom, etat, restant = null, enCours = false, onPoser, onClose, piedSecondaire = null, zIndex = null,
}) {
  const [choix, setChoix] = React.useState(() => choixDepuisEtat(etat));
  const [portions, setPortions] = React.useState(() => (etat === 'compte' && restant > 0 ? restant : 10));
  const [saisie, setSaisie] = React.useState(() => String(etat === 'compte' && restant > 0 ? restant : 10));

  function changerPortions(n) {
    const b = borner(n);
    setPortions(b);
    setSaisie(String(b));
  }

  const inchange = choix === choixDepuisEtat(etat) && (choix !== 'portions' || portions === restant);

  return (
    <Fenetre
      id="caisse-disponibilite"
      titre={nom}
      brut
      sousTitre="Disponibilité du produit"
      onClose={onClose}
      largeur={460}
      zIndex={zIndex}
      pied={(
        <>
          {piedSecondaire || <Btn onClick={onClose}>Annuler</Btn>}
          <Btn
            variant="primary"
            disabled={enCours || inchange}
            data-caisse-disponibilite-poser={choix}
            onClick={() => onPoser(choix, choix === 'portions' ? portions : null)}
          >
            Enregistrer
          </Btn>
        </>
      )}
    >
      <div style={fen.colonne}>
        <div className="cases cases--une" role="radiogroup" aria-label="Disponibilité du produit" data-caisse-disponibilite="">
          {CHOIX.map((c) => (
            <label key={c.id}>
              <input type="radio" name="caisse-disponibilite" data-choix={c.id} checked={choix === c.id} onChange={() => setChoix(c.id)} />
              <span><span style={s.choix}>{c.titre}</span><span className="cases-aide">{c.aide}</span></span>
            </label>
          ))}
        </div>
        {choix === 'portions' && (
          <div style={fst.section} data-caisse-portions="">
            <span style={fst.label}>Portions restantes aujourd&apos;hui</span>
            <div>
              <Pas
                moins="Une portion de moins" onMoins={() => changerPortions(portions - 1)} auMinimum={portions <= 1}
                plus="Une portion de plus" onPlus={() => changerPortions(portions + 1)} auMaximum={portions >= 999}
              >
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Portions restantes aujourd'hui"
                  value={saisie}
                  onChange={(e) => {
                    const brut = e.target.value.replace(/\D/g, '').slice(0, 3);
                    setSaisie(brut);
                    if (brut) setPortions(borner(brut));
                  }}
                  onBlur={() => changerPortions(saisie || portions)}
                  style={{ ...fst.champ, ...s.nombre }}
                  data-no-translate
                />
              </Pas>
            </div>
          </div>
        )}
      </div>
    </Fenetre>
  );
}
const s = {
  choix: { display: 'block', fontWeight: 'var(--g3)' },
  nombre: { width: 88, textAlign: 'center', fontFamily: 'var(--font-num)', fontSize: 'var(--t4)' },
};
