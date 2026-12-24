import { ChevronRight } from 'lucide-react';
import { Rangee } from '../../components/ui/index.jsx';
import ChoixFiltre from '../../components/ui/ChoixFiltre.jsx';
import { dateCH } from './inventaireLignes.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Gérer l'inventaire » : les gestes de gestion d'un inventaire (renommer le
// périmètre, rouvrir, produits maison, import Excel, supprimer). Jusqu'au
// 14.11.2026 c'était une fenêtre ouverte par la tuile « Gérer » de l'accueil ;
// c'est maintenant l'écran que le module montre quand il est monté dans la
// page des réglages (section 'inventaire_gerer', ecranReglage = 'gerer').
//
// Mêmes gestes, mêmes gardes, mêmes fenêtres : chaque choix appelle la
// fonction du module (Inventaire.jsx), rien n'est recopié. « Sélectionner des
// lignes » n'est pas ici : il agit sur l'écran des écarts, où il a son bouton.
// ─────────────────────────────────────────────────────────────────────────────

//   gerer : { aInventaire, estValide, aRecettes, peutSupprimer, onRenommer,
//             onRouvrir, onProduitsMaison, onImporterXlsx, onModeleXlsx,
//             onSupprimer }, tel que le module le passait à sa fenêtre.
export default function GererInventaire({
  perimetreActif, perimetres, onChoisirPerimetre, inv, inventaires, onChoisirInventaire, canImportXlsx, gerer,
}) {
  // Une seule liste : chaque geste se nomme lui-même, le plus grave en dernier.
  const gestes = [
    gerer.aInventaire && { titre: 'Renommer le périmètre', detail: <><span>Change ce nom sur tous ses inventaires :</span> <span data-no-translate="">{perimetreActif}</span></>, onClick: gerer.onRenommer },
    gerer.aInventaire && gerer.estValide && { titre: 'Rouvrir cet inventaire', detail: 'Retour à « en cours », modifiable', onClick: gerer.onRouvrir },
    gerer.aInventaire && gerer.aRecettes && { titre: 'Produits maison (fiches recettes)', detail: 'Relier les préparations à leur fiche.', onClick: gerer.onProduitsMaison },
    canImportXlsx && { titre: 'Importer un classeur XLSX', detail: 'Avec un classeur Sec / Positif / Négatif, actualisez cet inventaire ou créez-en un autre.', onClick: gerer.onImporterXlsx },
    canImportXlsx && { titre: 'Télécharger le modèle XLSX', detail: 'Le fichier à remplir avant un import.', onClick: gerer.onModeleXlsx },
    gerer.aInventaire && gerer.peutSupprimer && { titre: 'Supprimer cet inventaire', onClick: gerer.onSupprimer, danger: true },
  ].filter(Boolean);
  const plusieurs = inv && inventaires.length > 1;

  return (
    <div className="pile" data-inventaire-gerer="">
      <div className="pile-tete">
        {perimetres.length > 1 && (
          <ChoixFiltre
            libelle="Périmètre" valeur={perimetreActif} onChange={onChoisirPerimetre}
            options={perimetres.map((p) => ({ id: p, label: p, brut: true }))}
          />
        )}
        {plusieurs && (
          <ChoixFiltre
            libelle="Inventaire" valeur={inv.id} onChange={onChoisirInventaire}
            options={inventaires.map((i) => ({ id: i.id, label: `${dateCH(i.date)}, ${i.statut}` }))}
          />
        )}
        {inv && !plusieurs && (
          <p className="phrase" style={{ paddingBlock: 0 }}>
            <span data-no-translate>{perimetreActif}</span>, <span>inventaire du</span> <span data-no-translate>{dateCH(inv.date)}</span>
          </p>
        )}
      </div>
      <div className="bandes">
        {gestes.map((it) => (
          <Rangee
            key={it.titre} detail={it.detail} onClick={it.onClick}
            titre={it.danger ? <span style={{ color: 'var(--danger-text)' }}>{it.titre}</span> : it.titre}
            droite={<ChevronRight size={18} strokeWidth={2} aria-hidden="true" style={{ color: 'var(--text3)' }} />}
          />
        ))}
        {!gestes.length && <p>Vous n’avez aucun inventaire à gérer pour le moment.</p>}
      </div>
    </div>
  );
}
