import React from 'react';
import { BandeauGestes } from '../../components/ui/Couleurs.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// « À compléter » : ce qui manque à la période (un jour sans
// chiffre d'affaires, une facture sans montant hors TVA, ...), dans le bandeau
// pétrole. Une ligne par manque, avec le mot du geste qui le corrige ; elle
// ouvre l'écran où il se corrige. Rien à signaler : rien n'est rendu.
// Le nombre vit dans son propre nœud, la phrase reste une clé du glossaire.
// ─────────────────────────────────────────────────────────────────────────────

const TEXTES = {
  jours: ['jour sans chiffre d’affaires', 'jours sans chiffre d’affaires'],
  sansHt: ['facture sans montant hors TVA', 'factures sans montant hors TVA'],
  sansTaux: ['facture sans taux de TVA', 'factures sans taux de TVA'],
  sansCout: ['personne sans salaire ni coût moyen', 'personnes sans salaire ni coût moyen'],
  nonPointees: ['heure prévue non pointée', 'heures prévues non pointées'],
  apresMinuit: ['horaire après minuit non compté', 'horaires après minuit non comptés'],
  doublons: ['possible doublon avec une charge fixe', 'possibles doublons avec une charge fixe'],
  aucuneCharge: 'Vous n’avez aucune charge fixe saisie.',
  inventaire: 'pas d’inventaire au début ou à la fin',
};
// Le geste écrit au bout de la ligne ; « Voir » quand l'écran ne fait que
// montrer ce qui manque (des heures à pointer se corrigent au planning).
const GESTES = { jours: 'Saisir', sansHt: 'Vérifier', sansTaux: 'Vérifier', sansCout: 'Compléter', doublons: 'Vérifier', aucuneCharge: 'Saisir' };

const capitale = (t) => t.charAt(0).toUpperCase() + t.slice(1);

export function TexteManque({ m }) {
  const t = TEXTES[m.id];
  if (!t) return <span>{m.texte}</span>;
  if (typeof t === 'string') return <span>{capitale(t)}</span>;
  return <><span>{m.n}</span> <span>{m.n > 1 ? t[1] : t[0]}</span></>;
}

// onManque (lot 5) : le manque entier est passé, l'écran qui l'accueille
// ouvre sa saisie ; sans lui, l'écran du manque (onOuvrir).
export default function LigneManques({ manques, onOuvrir, onManque }) {
  if (!manques?.length) return null;
  return (
    <BandeauGestes
      titre="À compléter"
      data-manques=""
      lignes={manques.map((m) => ({
        id: m.id,
        titre: <TexteManque m={m} />,
        geste: GESTES[m.id] || 'Voir',
        onClick: () => (onManque ? onManque(m) : onOuvrir(m.ecran)),
        attrs: { 'data-manque': m.id },
      }))}
    />
  );
}
