import React from 'react';
import { Package, PackageOpen } from 'lucide-react';
import AccueilModule from '../../components/parcours/AccueilModule.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { dateCH, estCompte } from './inventaireLignes.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Périmètre du comptage » : quand l'établissement compte plusieurs périmètres, ou
// qu'aucun inventaire n'est en cours, « Compter le stock » passe par ici. Une tuile
// par périmètre (grille partagée AccueilModule) avec l'état de sa pile :
//   - un inventaire en cours : la tuile l'ouvre ;
//   - le dernier est validé (ou la pile est vide) : la tuile ouvre la fenêtre
//     « Nouvel inventaire », préremplie (ce périmètre, la date du jour, reprise
//     du dernier). Rien n'est écrit avant sa confirmation (lot A, A1).
// En dernier, « Autre inventaire » ouvre la fenêtre « Nouvel inventaire »
// (autre date, départ vierge ou catalogue, nouveau périmètre).
// ─────────────────────────────────────────────────────────────────────────────

export default function ChoixPerimetre({ perimetres, pilesParPerimetre, onRetour, onOuvrir, onAutre }) {
  const tuiles = [
    ...perimetres.map((nom) => {
      const dernier = (pilesParPerimetre.get(nom) || [])[0];
      const enCours = dernier && dernier.statut !== 'validé';
      const lignes = dernier?.lignes || [];
      const etat = !dernier
        ? <>Vous n’avez pas encore d’inventaire. Commencez le premier.</>
        : enCours
          ? <>en cours, <span>{lignes.filter(estCompte).length}</span> / <span>{lignes.length}</span> comptés</>
          : <>dernier validé le <span>{dateCH(dernier.date)}</span>, commencer un nouveau comptage</>;
      // Le nom du périmètre est une donnée : jamais traduit (brut).
      return { id: nom, libelle: nom, brut: true, Icone: Package, etat, onClick: () => onOuvrir(nom) };
    }),
    { id: '__autre__', libelle: 'Autre inventaire', Icone: PackageOpen, etat: 'autre date, départ vierge ou catalogue, nouveau périmètre', onClick: onAutre },
  ];

  return (
    <EcranTache titre="Périmètre du comptage" onRetour={onRetour}>
      <AccueilModule tuiles={tuiles} />
    </EcranTache>
  );
}
