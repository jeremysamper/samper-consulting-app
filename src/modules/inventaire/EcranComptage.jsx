import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import ComptageRapide from './ComptageRapide.jsx';
import ListeZones from './ListeZones.jsx';
import PreparerListe from './PreparerListe.jsx';
import { dateCH, estCompte } from './inventaireLignes.js';
import { avancementZones, zonesOf, SANS_ZONE } from './zones.js';
import { zoneSuivante } from './reglesLotB.js';
import PastillePoints, { porteurPoints } from '../points/PastillePoints.jsx';
import { usePastillesPoints } from '../points/IndicateursPoints.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Écran « Je compte » (lot B, B1) : une zone à la fois.
// - La liste des zones (ListeZones), dans l'ordre du tour, chacune avec son
//   avancement ; « Préparer la liste » et « Terminer le comptage » dans
//   l'en-tête. Sans aucune zone dans l'inventaire, elle est sautée : on arrive
//   sur les produits.
// - Le comptage d'une zone (ComptageRapide) ; le retour de l'écran ramène à la
//   liste des zones.
// - « Préparer la liste » (PreparerListe, L-2) : s'ouvre seule tant qu'aucun
//   produit n'est compté, par son bouton ensuite. Pas sur un inventaire validé,
//   qui s'ouvre en lecture sur la même liste de zones.
// La saisie reste dans Inventaire.jsx (brouillon, blur, file hors-ligne) : tout
// arrive en props. « Changer la date » (lot A, A1) est un lien de la ligne
// d'état, à côté de la date.
// ─────────────────────────────────────────────────────────────────────────────

export default function EcranComptage({
  inv, perimetreActif, estValide, validateurNom, canManage, canEditLignes,
  onRetour, onAjouter, onTerminer, onRouvrir, onChangerDate, comptage, preparation,
}) {
  const pastilles = usePastillesPoints();
  const pointsValidation = estValide ? null : pastilles.pastille('inventaire_valide', { perimetre: perimetreActif });
  const lignes = comptage.lignes;
  const depart = () => (canEditLignes && !lignes.some(estCompte) ? 'preparer' : 'zones');
  // 'zones', 'zone' ou 'preparer'. La préparation ouverte seule renvoie à
  // l'accueil du module ; ouverte par son bouton, à la liste des zones.
  const [vue, setVue] = React.useState(depart);
  const [preparerSeule, setPreparerSeule] = React.useState(() => depart() === 'preparer');
  const [zone, setZone] = React.useState('');
  React.useEffect(() => {
    const d = depart();
    setVue(d);
    setPreparerSeule(d === 'preparer');
    setZone('');
  }, [inv.id]);

  const avancement = avancementZones(lignes);
  const sansZones = avancement.length === 1 && avancement[0].zone === '';
  const vueEffective = vue === 'preparer' && !canEditLignes ? 'zones' : vue;
  const enZone = vueEffective === 'zone' || (vueEffective === 'zones' && sansZones);
  const zoneOuverte = sansZones ? '' : zone;

  // Un produit demandé depuis « Avant de valider » ouvre sa zone sur lui. Une
  // demande venue d'un ajout pendant la préparation reste sans effet.
  const { focusDemande, onFocusFait } = comptage;
  React.useEffect(() => {
    if (!focusDemande) return;
    if (vueEffective === 'preparer') { onFocusFait?.(); return; }
    const ligne = lignes.find(l => l.id === focusDemande);
    if (!ligne) return;
    setZone(sansZones ? '' : (zonesOf(ligne)[0] || SANS_ZONE));
    setVue('zone');
  }, [focusDemande]);

  const ouvrirZone = (z) => { setZone(z); setVue('zone'); };
  const ouvrirPreparation = () => { setPreparerSeule(false); setVue('preparer'); };
  const commencer = () => { setPreparerSeule(false); setVue('zones'); };

  // Nombres et noms dans leurs propres nœuds : la phrase autour reste une
  // entrée du glossaire au lieu de partir à l'IA à chaque date.
  const etatDate = estValide
    ? <>Inventaire du <span>{dateCH(inv.date)}</span>, validé{validateurNom ? <> par <span data-no-translate>{validateurNom}</span></> : null}</>
    : (
      <>
        Inventaire du <span>{dateCH(inv.date)}</span>, en cours
        {onChangerDate && <> <button type="button" style={st.lienDate} onClick={onChangerDate}>Changer la date</button></>}
      </>
    );
  const nomPerimetre = <span data-no-translate>{perimetreActif}</span>;
  const actionsListe = (
    <>
      {canEditLignes && <Btn onClick={ouvrirPreparation}>Préparer la liste</Btn>}
      {canEditLignes && <Btn variant="primary" onClick={onTerminer}>Terminer le comptage<PastillePoints n={pointsValidation} coin="ligne" /></Btn>}
      {canManage && estValide && <Btn onClick={onRouvrir}>Rouvrir</Btn>}
    </>
  );

  if (vueEffective === 'preparer') {
    return (
      <EcranTache
        titre="Préparer la liste"
        etat={<>{nomPerimetre}, {etatDate}</>}
        onRetour={preparerSeule ? onRetour : () => setVue('zones')}
        actions={(
          <>
            <Btn onClick={onAjouter}>Ajouter des produits</Btn>
            {lignes.length > 0 && <Btn variant="primary" onClick={commencer}>Commencer le comptage</Btn>}
          </>
        )}
      >
        <PreparerListe lignes={lignes} {...preparation} />
      </EcranTache>
    );
  }

  if (enZone) {
    const entree = avancement.find(a => a.zone === zoneOuverte);
    const suivante = sansZones ? null : zoneSuivante(avancement, zoneOuverte);
    return (
      <EcranTache
        titre={sansZones ? nomPerimetre : (zoneOuverte === SANS_ZONE ? SANS_ZONE : <span data-no-translate>{zoneOuverte}</span>)}
        etat={sansZones
          ? etatDate
          : <>{nomPerimetre}, <span>{entree?.comptes ?? 0}</span> / <span>{entree?.total ?? 0}</span> comptés</>}
        onRetour={sansZones ? onRetour : () => setVue('zones')}
        actions={sansZones ? actionsListe : null}
      >
        <ComptageRapide
          key={zoneOuverte || '__toutes__'}
          {...comptage}
          zone={zoneOuverte}
          suivante={suivante}
          onZoneSuivante={sansZones ? null : ouvrirZone}
          onRetourZones={sansZones ? null : () => setVue('zones')}
        />
      </EcranTache>
    );
  }

  return (
    <EcranTache titre={nomPerimetre} etat={etatDate} onRetour={onRetour} actions={actionsListe}>
      <ListeZones
        lignes={lignes}
        avancement={avancement}
        canEdit={comptage.canEdit}
        onOuvrirZone={ouvrirZone}
        onReprendreRestants={comptage.onReprendreRestants}
      />
    </EcranTache>
  );
}

const st = {
  // Lien de la ligne d'état : la cible fait 45 px de haut au doigt sans
  // agrandir la ligne (retrait compensé par une marge négative).
  lienDate: { background: 'none', border: 'none', padding: '14px 4px', margin: '-14px 0', minHeight: 0, color: 'var(--lien)', fontFamily: 'var(--font)', fontSize: 'inherit', fontWeight: 'var(--g2)', lineHeight: 'inherit', textDecoration: 'underline', textUnderlineOffset: 2, cursor: 'pointer' },
};
