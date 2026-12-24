import React from 'react';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { Btn, Etat } from '../../components/ui/index.jsx';
import { parRayon } from './gestes.js';
import { QuantiteDe } from './pieces.jsx';

// La commande relue avant de partir, rangée par rayon, puis ses sorties : PDF,
// imprimante, liste à coller dans un message. Une fois passée, elle se vide ici.
export default function FenetreEnvoi({ lignes, onClose, onPdf, onImprimer, onCopier, onVider }) {
  const [confirme, setConfirme] = React.useState(false);
  const sans = lignes.filter(l => l.quantite == null).length;
  const puis = (geste) => () => { onClose(); geste(); };
  return (
    <Fenetre
      id="commande-envoyer"
      titre="Envoyer la commande"
      onClose={onClose}
      largeur={560}
      pied={confirme ? (
        <>
          <span className="commande-envoi-question">Voulez-vous vider la commande ?</span>
          <Btn onClick={() => setConfirme(false)}>Annuler</Btn>
          <Btn variant="danger" onClick={puis(onVider)}>Vider</Btn>
        </>
      ) : (
        <>
          <Btn className="commande-envoi-vider" onClick={() => setConfirme(true)}>Vider</Btn>
          <Btn onClick={puis(onImprimer)}>Imprimer</Btn>
          <Btn onClick={puis(onCopier)}>Copier la liste</Btn>
          <Btn variant="primary" className="commande-envoi-pdf" onClick={puis(onPdf)}>Télécharger le PDF</Btn>
        </>
      )}
    >
      {sans > 0 && <Etat ton="warning">{`${sans} ${sans > 1 ? 'produits sans quantité' : 'produit sans quantité'}`}</Etat>}
      {parRayon(lignes).map(r => (
        <section key={r.categorie} className="commande-envoi-rayon">
          <h3>{r.categorie}</h3>
          <ul>
            {r.items.map(l => (
              <li key={l.id}>
                <span className="commande-envoi-quantite">{l.quantite != null && <QuantiteDe ligne={l} />}</span>
                <span>{l.nom}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Fenetre>
  );
}
