import React from 'react';
import { Anneau, Btn, Etat, Rangee } from '../../components/ui/index.jsx';
import { estCompte } from './inventaireLignes.js';
import { SANS_ZONE } from './zones.js';
import './inventaire.css';

// Lot B, B1 : « Compter le stock » ouvre l'inventaire sur la liste de ses zones, dans
// l'ordre du tour (avancementZones : zones principales, autres, « Sans zone »
// en dernier, L-5). Chaque zone dit son avancement ; un toucher ouvre ses
// produits. La progression d'ensemble et « Reprendre la quantité précédente
// pour les N restants » restent ici. Un nom de zone tapé par l'équipe est une
// donnée : jamais traduit.

const N = ({ children }) => <span data-no-translate="">{children}</span>;

export default function ListeZones({ lignes, avancement, canEdit, onOuvrirZone, onReprendreRestants }) {
  const total = lignes.length;
  const nbComptes = lignes.filter(estCompte).length;
  const restants = total - nbComptes;
  return (
    <div className="inv-ecran pile">
      <section className="bandeau cpt-total">
        <Anneau part={total ? nbComptes / total : 0} couleur="var(--success-strong)" taille={52} />
        <p><span className="cpt-chiffre" data-no-translate="">{nbComptes}</span> <span>sur</span> <N>{total}</N> <span>{total > 1 ? 'produits comptés' : 'produit compté'}</span></p>
        {canEdit && restants > 0 && nbComptes > 0 && lignes.some(l => !estCompte(l) && l.precedent != null) && (
          <Btn onClick={onReprendreRestants} style={{ whiteSpace: 'normal' }}>
            {restants > 1
              ? <span><span>Reprendre la quantité précédente pour les</span> <N>{restants}</N> <span>restants</span></span>
              : 'Reprendre la quantité précédente pour le dernier produit'}
          </Btn>
        )}
      </section>

      <div className="bandes">
        {avancement.map((a) => {
          const reste = a.total - a.comptes;
          return (
            <Rangee
              key={a.zone || '__sans__'}
              className="inv-zone-ligne"
              onClick={() => onOuvrirZone(a.zone)}
              avant={<Anneau part={a.total ? a.comptes / a.total : 0} couleur="var(--success-strong)" taille={32} />}
              titre={a.zone} brut={a.zone !== SANS_ZONE}
              detail={reste > 0 ? <><N>{reste}</N> <span>{reste > 1 ? 'produits à compter' : 'produit à compter'}</span></> : null}
              droite={a.total > 0 && reste <= 0 ? <Etat ton="success">comptée</Etat> : <N>{a.comptes} / {a.total}</N>}
            />
          );
        })}
      </div>
    </div>
  );
}
