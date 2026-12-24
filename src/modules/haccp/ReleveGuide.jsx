import React from 'react';
import ActionsCorrectives, { Mesure, PlageTexte } from './ActionsCorrectives.jsx';
import ChampTemperature from './ChampTemperature.jsx';
import { Btn, Etat } from '../../components/ui/index.jsx';
import PastillePoints, { porteurPoints } from '../points/PastillePoints.jsx';
import { usePastillesPoints } from '../points/IndicateursPoints.jsx';
import { creneauLePlusProche, parseHaccpNumber } from './HACCP.utils.js';
import { verdictReleve } from './haccpJour.js';
import { Camera } from 'lucide-react';
import { notify } from '../../components/toast/index.js';
import { inscrireGeste } from '../../services/tempsGagne.js';

// ─────────────────────────────────────────────────────────────────────────────
// Relevé guidé (écran « tournee ») : la tournée et l'ancienne saisie rapide en
// un seul écran. Toutes les zones actives, un champ vide chacune, la plage en
// clair, le verdict en mots dès la frappe et quoi faire si le chiffre sort de
// la plage. Un bouton « Enregistrer » dans un pied collant.
//
// Jamais de valeur pré-remplie : la valeur idéale n'est qu'un texte grisé du
// champ. Un registre HACCP contient des mesures, et celui qui débute ne doit
// pas apprendre à valider sans lire le thermomètre. Une ligne vide n'est pas
// enregistrée.
//
// Clavier : « suivant » (Entrée) passe au champ vide suivant ; après le
// dernier, le focus va sur « Enregistrer », jamais d'enregistrement par
// Entrée. Pas d'inputMode="decimal" : sur iPhone ce pavé n'a pas de touche
// « suivant ». Le signe moins, absent de plusieurs pavés, est un bouton du
// champ (ChampTemperature.jsx). Le premier champ vide est focalisé
// par autoFocus, au rendu qui suit le toucher du bouton (écran importé
// statiquement, rendu synchrone : le clavier s'ouvre sur iOS).
//
// Une ligne ne change pas de hauteur quand on tape : l'état (« Bon »,
// « Enregistré ») prend la place du relevé déjà fait, sous la plage. Seul un
// chiffre hors plage ouvre la suite dessous.
//
// Les chiffres tapés vivent chez le parent (brouillon de HACCP.jsx) : Retour,
// le geste retour ou Échap ne les perdent pas tant que le module reste ouvert.
//
//   brouillon = { [zoneId]: { valeur, choisies, autre } }
//   etatLignes = { [zoneId]: 'ok' | 'attente' | 'echec' } après un enregistrement partiel
//   ('attente' : gardé sur l'appareil, parti en file hors ligne ; compte comme enregistré)
//
// Crochets du banc : data-haccp-valeur (chaque champ), data-haccp-enregistrer.
// ─────────────────────────────────────────────────────────────────────────────

const lisible = (v) => v !== '' && v != null && !Number.isNaN(parseHaccpNumber(v));

export default function ReleveGuide({
  zones, creneaux, tournee, relevesDuJour, brouillon, etatLignes, enregistrement, onLigne, onEnregistrer, etabId = null,
}) {
  // Relevé par photo (lot C5) : l'IA lit l'afficheur et remplit le champ ; la
  // personne voit la valeur, la corrige si besoin, puis enregistre comme
  // d'habitude. Sans la tâche en ligne, la saisie au clavier reste.
  const photoRef = React.useRef(null);
  // Zone visée gardée dans une référence : le choix du fichier peut revenir
  // avant le rendu qui suit le toucher.
  const photoZone = React.useRef(null);
  const [lecture, setLecture] = React.useState(null);
  const ouvrirPhoto = (zoneId) => { photoZone.current = zoneId; photoRef.current?.click(); };
  const lirePhoto = async (file) => {
    const zoneId = photoZone.current;
    if (!file || !zoneId) return;
    setLecture(zoneId);
    try {
      const { lireAfficheur } = await import('../../services/aiService.js');
      const r = await lireAfficheur(file);
      if (r.valeur == null) { notify("L'afficheur n'a pas pu être lu. Tapez la valeur.", 'warning'); return; }
      onLigne(zoneId, { valeur: String(r.valeur) });
      inscrireGeste(etabId, 'releve_photo');
      notify(r.confiance === 'haute' ? 'Valeur lue. Vérifiez-la, puis enregistrez.' : "Valeur lue, à vérifier sur l'afficheur avant d'enregistrer.", 'info');
    } catch {
      notify("La lecture de la photo n'a pas abouti. Tapez la valeur.", 'warning');
    } finally {
      setLecture(null);
    }
  };
  const champs = React.useRef({});
  // Pastille « +N » par zone : la zone déjà payée pour la demi-journée (par
  // n'importe qui) n'en porte pas (lot P3).
  const pastilles = usePastillesPoints();
  const piedRef = React.useRef(null);

  const faite = (id) => etatLignes[id] === 'ok' || etatLignes[id] === 'attente';
  const aEnregistrer = zones.filter(z => !faite(z.id) && lisible(brouillon[z.id]?.valeur));
  const tapes = zones.filter(z => lisible(brouillon[z.id]?.valeur)).length;
  const echecs = aEnregistrer.filter(z => etatLignes[z.id] === 'echec').length;
  // Premier champ vide : il reçoit le focus (autoFocus) à l'ouverture.
  const premierVide = zones.find(z => !faite(z.id) && !brouillon[z.id]?.valeur)?.id;

  // Dernier relevé du jour de chaque zone pour cette tournée (rattaché au
  // créneau le plus proche), ou du jour sans heures de relevé.
  const deja = {};
  relevesDuJour.forEach(r => {
    if (tournee && creneauLePlusProche(creneaux, r.heure)?.id !== tournee.id) return;
    const prec = deja[r.zoneId];
    if (!prec || String(r.heure) > String(prec.heure)) deja[r.zoneId] = r;
  });

  const suivant = (zoneId) => {
    const i = zones.findIndex(z => z.id === zoneId);
    for (const z of zones.slice(i + 1)) {
      const champ = champs.current[z.id];
      if (champ && !champ.disabled && champ.value === '') { champ.focus(); return; }
    }
    piedRef.current?.querySelector('[data-haccp-enregistrer]')?.focus();
  };

  let libelle;
  if (enregistrement) libelle = <span>Enregistrement…</span>;
  else if (!aEnregistrer.length) libelle = <span>Enregistrer</span>;
  else if (echecs > 0) libelle = <span>Réessayer (<span data-no-translate="">{aEnregistrer.length}</span>)</span>;
  else libelle = <span>Enregistrer <span data-no-translate="">{aEnregistrer.length}</span> {aEnregistrer.length > 1 ? 'relevés' : 'relevé'}</span>;

  return (
    <div className="hr-ecran">
      <input
        ref={photoRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; lirePhoto(file); }}
      />
      <span id="haccp-temperature-de" hidden>Température de</span>
      <p className="phrase">
        <span>Tapez la température lue sur chaque appareil.</span>{' '}
        <span className="couleur-sous">Une ligne vide n'est pas enregistrée.</span>
      </p>

      <div className="hr-liste">
        {zones.map((z) => {
          const ligne = brouillon[z.id] || {};
          const etat = etatLignes[z.id];
          const verdict = verdictReleve(z, ligne.valeur);
          const d = deja[z.id];
          const fige = enregistrement || etat === 'ok' || etat === 'attente';
          return (
            <div key={z.id} data-haccp-ligne={z.id} className="hr-ligne">
              <div className="hr-texte">
                <div id={`haccp-nom-${z.id}`} className="hr-nom" style={porteurPoints(pastilles.pastille('releve_haccp', { zoneId: z.id }))}>
                  {z.nom}
                  <PastillePoints n={pastilles.pastille('releve_haccp', { zoneId: z.id })} />
                </div>
                <div className="hr-plage">
                  <PlageTexte zone={z} />.
                  {z.cible != null && z.cible !== '' && <> Idéal : <Mesure valeur={z.cible} unite={z.unite || '°C'} />.</>}
                </div>
                <div className="hr-etat" role="status">
                  {etat === 'ok' ? <Etat ton="success">Enregistré</Etat>
                    : etat === 'attente' ? <Etat>Gardé sur cet appareil.</Etat>
                      : etat === 'echec' ? <Etat ton="danger">Pas enregistré. Réessayez.</Etat>
                        : verdict?.ton === 'ok' ? <Etat ton="success">Bon</Etat>
                          : d && <>Déjà relevé à <span data-no-translate="">{String(d.heure).slice(0, 5)}</span> : <Mesure valeur={d.valeur} unite={z.unite || '°C'} /></>}
                </div>
              </div>
              <div className="hr-saisie">
                <ChampTemperature
                  zone={z}
                  champRef={el => { champs.current[z.id] = el; }}
                  className="hr-champ"
                  data-haccp-valeur=""
                  data-hors-plage={verdict?.ton === 'danger' ? '' : undefined}
                  step="0.1" enterKeyHint="next"
                  autoFocus={z.id === premierVide}
                  aria-labelledby={`haccp-temperature-de haccp-nom-${z.id}`}
                  placeholder={z.cible != null ? String(z.cible) : ''}
                  valeur={ligne.valeur}
                  disabled={fige}
                  onValeur={valeur => onLigne(z.id, { valeur })}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); suivant(z.id); } }}
                />
                <span data-no-translate="" className="hr-unite">{z.unite || '°C'}</span>
                <button
                  type="button"
                  className="picto"
                  disabled={fige || lecture === z.id}
                  onClick={() => ouvrirPhoto(z.id)}
                  aria-label={lecture === z.id ? 'Lecture de la photo en cours' : "Lire l'afficheur en photo"}
                  title="Lire l'afficheur en photo"
                  data-haccp-photo=""
                >
                  <Camera size={20} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
              <ActionsCorrectives
                zone={z} valeur={ligne.valeur} desactive={fige}
                choix={{ choisies: ligne.choisies || [], autre: ligne.autre || '' }}
                onChoix={c => onLigne(z.id, c)}
              />
            </div>
          );
        })}
      </div>

      {/* Collée en bas de l'écran sur les trois coques ; à gauche, ce qu'il
          reste à faire en toutes lettres. */}
      <div ref={piedRef} className="barre-bas">
        <span className="couleur-sous">
          {tapes ? (
            <><span data-no-translate="">{tapes}</span> {tapes > 1 ? 'chiffres tapés sur' : 'chiffre tapé sur'} <span data-no-translate="">{zones.length}</span></>
          ) : 'Tapez au moins une température'}
        </span>
        <Btn
          variant="primary" data-haccp-enregistrer="" style={{ minHeight: 48, paddingInline: 22 }}
          disabled={enregistrement || !aEnregistrer.length} onClick={onEnregistrer}
        >{libelle}</Btn>
      </div>
    </div>
  );
}
