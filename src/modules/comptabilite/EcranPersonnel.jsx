import React from 'react';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { BoutonActions, st as fs } from '../../components/ui/Fenetres.jsx';
import { Precisions, Rangee } from '../../components/ui/index.jsx';
import { userDisplayName } from '../../utils/userDisplay.js';
import EtatAbsent from './EtatAbsent.jsx';
import FenetreSalaire from './FenetreSalaire.jsx';
import { ajouterJours } from './periodesCompta.js';
import { Chf, pluriel } from './comptaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Personnel (consultant et patron) : le coût estimé de chaque personne sur la
// période, d'où il vient (salaire mensuel, salaire horaire, coût moyen de la
// maison) et ce qui manque (heures non chiffrées, prévues non pointées, après
// minuit). Un « Gérer » par personne ouvre la fenêtre de son salaire. Jamais
// une fiche de salaire : le pied de l'écran le dit.
// ─────────────────────────────────────────────────────────────────────────────

const PIED = 'Montant estimé. Votre fiduciaire gère la fiche de salaire, l’AVS, la LPP et l’impôt à la source.';

const heuresTexte = (h) => (Math.round(h * 10) / 10).toLocaleString('fr-CH', { maximumFractionDigits: 1 });

function Heures({ h }) {
  return <><span style={{ fontFamily: 'var(--font-num)' }}>{heuresTexte(h)}</span> <span>h</span></>;
}

function Source({ l, coutMoyen }) {
  const s = l.salaire;
  if (l.source === 'mensuel') {
    return <><span>salaire mensuel</span> <Chf v={s.montant} />{s.treizieme !== false && <>, <span>13e salaire</span></>}</>;
  }
  if (l.source === 'horaire') return <><Chf v={s.montant} /> <span>de l'heure</span></>;
  if (l.source === 'moyen') return <><span>coût moyen</span> <Chf v={coutMoyen} /> <span>de l'heure</span></>;
  return <span>sans salaire ni coût moyen</span>;
}

export default function EcranPersonnel({ etabId, libelle, periode, aujourdhui, personnel, etat, salaires, onRetour, onChange }) {
  const [fenetre, setFenetre] = React.useState(null); // { mode, personne, salaire }
  const fermer = React.useCallback(() => setFenetre(null), []);

  const lignes = React.useMemo(() => (personnel?.lignes || [])
    .map(l => ({ ...l, nom: userDisplayName(l.userId) }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr')), [personnel]);

  const etatEcran = etat !== 'ready' || !personnel ? null
    : (
      <>
        <span>{libelle}</span> : <Chf v={personnel.total} /> <span>estimés, charges sociales de</span>{' '}
        <span>{personnel.chargesPct}</span> <span>% comprises</span>
      </>
    );

  // Début proposé d'un nouveau salaire : la période affichée, ou le lendemain
  // du dernier salaire arrêté.
  const ouvrir = (mode, l) => {
    const dernier = l.salaire;
    let debutPropose = periode.debut;
    if (mode === 'nouveau' && dernier?.fin) debutPropose = ajouterJours(dernier.fin, 1);
    if (mode === 'changer') {
      const premierDuMois = `${aujourdhui.slice(0, 7)}-01`;
      debutPropose = premierDuMois > dernier.debut ? premierDuMois : aujourdhui;
    }
    setFenetre({ mode, personne: { userId: l.userId, nom: l.nom }, salaire: dernier || null, debutPropose });
  };

  // Le salaire le plus récent de la personne, même hors de la période.
  const dernierSalaire = (userId) => (salaires || [])
    .filter(s => s.profileId === userId)
    .sort((a, b) => b.debut.localeCompare(a.debut))[0] || null;

  return (
    <EcranTache titre="Personnel" etat={etatEcran} onRetour={onRetour}>
      {etat === 'absente' ? <EtatAbsent />
        : etat === 'loading' ? <p className="phrase">Chargement…</p>
          : etat === 'error' || !personnel ? <p className="phrase" data-ton="danger">Nous n’avons pas pu récupérer les données du personnel. Nous réessayons.</p>
            : (
              <div className="pile">
                {!lignes.length && <p className="phrase">Nous n’avons trouvé ni contrat, ni salaire, ni horaire pour cette période.</p>}
                {personnel.heuresNonChiffrees > 0 && (
                  <p className="phrase" data-ton="warning" data-non-chiffrees="">
                    <span>Sans salaire ni coût moyen :</span> <Heures h={personnel.heuresNonChiffrees} /> <span>non chiffrées</span>
                  </p>
                )}
                <div className="bandes" data-personnel="">
                  {lignes.map((l) => {
                    const salaire = l.salaire || dernierSalaire(l.userId);
                    const items = !salaire
                      ? [{ titre: 'Saisir le salaire', detail: 'Salaire mensuel ou horaire, brut.', onClick: () => ouvrir('nouveau', l) }]
                      : [
                        { titre: 'Modifier le salaire', detail: 'Montant, 13e salaire, dates.', onClick: () => ouvrir('modifier', { ...l, salaire }) },
                        salaire.fin
                          ? { titre: 'Saisir un nouveau salaire', detail: 'Après la fin du salaire précédent.', onClick: () => ouvrir('nouveau', { ...l, salaire }) }
                          : { titre: 'Nouveau salaire dès une date', detail: 'L’ancien reste pour les mois passés.', onClick: () => ouvrir('changer', { ...l, salaire }) },
                      ];
                    const total = l.heures + l.heuresPrevues;
                    return (
                      <Rangee
                        key={l.userId} brut titre={l.nom} data-personne={l.userId}
                        detail={(
                          <>
                            <Source l={l} coutMoyen={personnel.coutMoyen} />, <Heures h={total} />
                            {l.heuresPrevues > 0 && <>, <span>dont</span> <Heures h={l.heuresPrevues} /> <span>prévues non pointées</span></>}
                            {l.heuresNonChiffrees > 0 && <>, <Heures h={l.heuresNonChiffrees} /> <span>non chiffrées</span></>}
                            {l.apresMinuit > 0 && <>, <span>{l.apresMinuit}</span> <span>{pluriel(l.apresMinuit, 'horaire après minuit non compté', 'horaires après minuit non comptés')}</span></>}
                          </>
                        )}
                        droite={l.cout == null ? <span style={{ color: 'var(--text2)' }}>non chiffré</span> : <Chf v={l.cout} />}
                        geste={(
                          <BoutonActions id={`compta-salaire-${l.userId}`} label="Gérer" style={fs.secondaire} brut titre={l.nom} sections={[{ items }]} />
                        )}
                      />
                    );
                  })}
                </div>
                <Precisions data-pied-personnel="">
                  <p>Le calcul utilise les heures pointées, sinon les heures prévues. Ajustez les charges sociales et le coût horaire moyen dans Réglages.</p>
                  <p>{PIED}</p>
                </Precisions>
              </div>
            )}

      {fenetre && (
        <FenetreSalaire
          etabId={etabId}
          personne={fenetre.personne}
          mode={fenetre.mode}
          salaire={fenetre.salaire}
          debutPropose={fenetre.debutPropose}
          onClose={fermer}
          onEnregistre={onChange}
        />
      )}
    </EcranTache>
  );
}
