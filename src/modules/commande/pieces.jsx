import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { useLangueAffichee } from '../../components/ui/PetitMot.jsx';
import { accorder, ecrireNombre } from './lireLigne.js';
import { uniteDe } from './gestes.js';

// Nombres dans leurs propres nœuds : la phrase autour reste une entrée du
// glossaire.
export const N = ({ children }) => <span data-no-translate="">{children}</span>;

// « caisse » se traduit « till » dans tout le reste de l'app (la caisse du
// restaurant) : la caisse de légumes s'écrit donc ici, dans chaque langue.
const CAISSE = {
  fr: ['caisse', 'caisses'], en: ['crate', 'crates'], es: ['cajón', 'cajones'],
  de: ['Kiste', 'Kisten'], it: ['cassetta', 'cassette'], pt: ['caixote', 'caixotes'],
};

// Le mot de l'unité, accordé à la quantité.
export function MotUnite({ unite, quantite = 1 }) {
  const langue = useLangueAffichee();
  if (unite === 'caisse') return <N>{(CAISSE[langue] || CAISSE.fr)[Number(quantite) >= 2 ? 1 : 0]}</N>;
  const mot = accorder(unite, quantite);
  return mot.length < 3 ? <N>{mot}</N> : <span>{mot}</span>;
}

// « 5 kg », « 2 bottes ».
export const Quantite = ({ quantite, unite }) => <><N>{ecrireNombre(quantite)}</N> <MotUnite unite={unite} quantite={quantite} /></>;
// Ce que l'écran vient de faire, et de quoi revenir en arrière.
export const Message = ({ message, onAnnuler, className = '' }) => (
  <div role="status" className={`commande-message ${className}`}>
    {message && <><span>{message.contenu}</span>{message.retour && <Btn onMouseDown={e => e.preventDefault()} onClick={onAnnuler}>Annuler</Btn>}</>}
  </div>
);

export const QuantiteDe = ({ ligne }) => <Quantite quantite={ligne.quantite} unite={uniteDe(ligne)} />;
