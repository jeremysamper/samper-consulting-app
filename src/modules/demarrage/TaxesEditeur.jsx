import React from 'react';
import { Trash2 } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';
import { st } from '../../components/ui/Fenetres.jsx';
import { ChoixPilules } from '../compte/sections/reglagesUi.jsx';
import { zurichToday } from '../../utils/zurichTime.js';
import { libellePays } from './configuration.js';
import {
  apercuTaxes, apercuTva, changerVolet, garderProposes, GENRES_TAXE, lignesTaux, nombreSaisi, paysAvecReferentiel, STATUTS_TVA, taxeNeuve, UNITES_TAXE, volet,
} from './fiscalite.js';
import './premiereConfiguration.css';

// TVA et taxes : le même éditeur dans le parcours et dans les réglages. Il ne
// calcule aucune vente : c'est la fiche que la maison garde et relit.

const ETATS = { verifie: 'Gardé', propose: 'Proposé', a_revoir: 'À revoir', inconnu: 'Inconnu' };
const jourLisible = (iso) => (iso ? iso.split('-').reverse().join('.') : '');

// Une saisie numérique qui garde ce qui est tapé tant que ce n'est pas un nombre.
function Nombre({ valeur, onValeur, ...props }) {
  const [texte, setTexte] = React.useState(valeur == null ? '' : String(valeur));
  React.useEffect(() => { setTexte((t) => (nombreSaisi(t) === (valeur ?? null) ? t : valeur == null ? '' : String(valeur))); }, [valeur]);
  return <input {...props} type="text" inputMode="decimal" style={st.champ} value={texte} onChange={(e) => { setTexte(e.target.value); onValeur(nombreSaisi(e.target.value)); }} />;
}

export default function TaxesEditeur({ fiscalite, pays, taux, onChange, hotel = false }) {
  const uid = React.useId();
  const jour = zurichToday();
  const v = volet(fiscalite, pays);
  const lignes = lignesTaux(fiscalite, pays, taux.liste, jour).filter((l) => hotel || l.id !== 'hebergement' || v.taux.hebergement);
  const poser = (changement) => onChange(changerVolet(fiscalite, pays, changement));
  const poserTaux = (id, valeur) => {
    const suite = { ...v.taux };
    if (valeur) suite[id] = valeur; else delete suite[id];
    poser({ taux: suite });
  };
  const poserTaxe = (id, changement) => poser({ taxes: v.taxes.map((t) => (t.id === id ? { ...t, ...changement } : t)) });
  const [sejour, setSejour] = React.useState({ nuits: 2, chambres: 1, adultes: 2, enfants: 1, prixNuit: null });
  const apercu = apercuTaxes(v.taxes, sejour);
  const aGarder = lignes.some((l) => l.etat === 'propose' || l.etat === 'a_revoir');

  return (
    <div className="pc-taxes">
      <div className="pc-champ">
        <span style={st.label}>TVA en <span>{libellePays(pays)}</span></span>
        <ChoixPilules label="Statut de TVA" valeur={v.statut} options={STATUTS_TVA} onChange={(statut) => poser({ statut })} />
      </div>
      {v.statut !== 'non_assujetti' && (
        <>
          {taux.status === 'error' && <p className="pc-aide" role="alert">Les taux n'ont pas pu être lus. Vous pouvez les saisir, ou y revenir plus tard.</p>}
          {taux.status === 'ready' && !paysAvecReferentiel(pays) && <p className="pc-aide">L'app n'a pas de taux pour ce pays. Saisissez les vôtres avec leur date, ou revenez-y plus tard : un taux vide reste inconnu, il ne compte pas pour zéro.</p>}
          <ul className="pc-lignes">
            {lignes.map((l) => {
              const ex = apercuTva(20, l.taux);
              return (
                <li key={l.id} className="pc-ligne pc-taux">
                  <span className="pc-ligne-texte">
                    <span id={`${uid}-${l.id}`} className="pc-ligne-titre">{l.label}</span>
                    <span className="pc-aide" data-etat={l.etat}>
                      <span>{ETATS[l.etat]}</span>
                      {l.depuis && <>{', '}<span>depuis le</span> <span data-no-translate>{jourLisible(l.depuis)}</span></>}
                      {ex && <>{'. '}<span>Sur 20.00 :</span> <span data-no-translate>{ex.tva.toFixed(2)}</span></>}
                    </span>
                    {l.etat === 'a_revoir' && <span className="pc-aide"><span>Le taux en vigueur est de</span> <span data-no-translate>{l.propose.taux} %</span></span>}
                  </span>
                  <span className="pc-taux-saisie">
                    <Nombre aria-labelledby={`${uid}-${l.id}`} valeur={l.taux} placeholder="Inconnu" onValeur={(n) => poserTaux(l.id, n == null || n >= 100 ? null : { taux: n, depuis: l.propose?.taux === n ? l.propose.depuis : jour, ...(l.propose?.taux === n ? { code: l.propose.code } : {}) })} />
                    <span data-no-translate>%</span>
                  </span>
                </li>
              );
            })}
          </ul>
          {aGarder && <div><Btn small onClick={() => onChange(garderProposes(fiscalite, pays, taux.liste, jour))}>Garder les taux proposés</Btn></div>}
        </>
      )}

      <h4 className="pc-sous-titre">Taxes locales</h4>
      {!v.taxes.length && <p className="pc-aide">Aucune taxe saisie. Votre commune donne le montant et les exemptions.</p>}
      {v.taxes.map((t) => (
        <fieldset key={t.id} className="pc-taxe">
          <legend className="pc-ligne-titre">{t.nom || 'Taxe'}</legend>
          <div className="pc-champs">
            <label className="pc-champ"><span style={st.label}>Genre</span>
              <select style={st.champ} value={t.genre} onChange={(e) => poserTaxe(t.id, { genre: e.target.value, nom: GENRES_TAXE.find((g) => g.id === e.target.value).label })}>{GENRES_TAXE.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</select>
            </label>
            {t.genre === 'autre' && <label className="pc-champ"><span style={st.label}>Nom</span><input style={st.champ} value={t.nom} onChange={(e) => poserTaxe(t.id, { nom: e.target.value })} /></label>}
            <label className="pc-champ"><span style={st.label}>Commune</span><input style={st.champ} value={t.commune} onChange={(e) => poserTaxe(t.id, { commune: e.target.value })} /></label>
            <label className="pc-champ"><span style={st.label}>Unité</span>
              <select style={st.champ} value={t.unite} onChange={(e) => poserTaxe(t.id, { unite: e.target.value })}>{UNITES_TAXE.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}</select>
            </label>
            <label className="pc-champ"><span style={st.label}>{{ pourcent: 'Pourcentage', personne_nuit: 'Montant par adulte' }[t.unite] || 'Montant'}</span><Nombre valeur={t.montant} placeholder="Inconnu" onValeur={(montant) => poserTaxe(t.id, { montant })} /></label>
            {t.unite === 'personne_nuit' && (
              <>
                <label className="pc-champ"><span style={st.label}>Montant par enfant</span><Nombre valeur={t.montantEnfant} placeholder="Inconnu" onValeur={(montantEnfant) => poserTaxe(t.id, { montantEnfant })} /></label>
                <label className="pc-champ"><span style={st.label}>Exonéré avant (ans)</span><Nombre valeur={t.exonereAvant} onValeur={(exonereAvant) => poserTaxe(t.id, { exonereAvant })} /></label>
                <label className="pc-champ"><span style={st.label}>Tarif enfant avant (ans)</span><Nombre valeur={t.reduitAvant} onValeur={(reduitAvant) => poserTaxe(t.id, { reduitAvant })} /></label>
              </>
            )}
            <label className="pc-champ"><span style={st.label}>En vigueur depuis</span><input type="date" style={st.champ} value={t.depuis} onChange={(e) => poserTaxe(t.id, { depuis: e.target.value })} /></label>
            <label className="pc-champ pc-champ--large"><span style={st.label}>Autres exemptions</span><input style={st.champ} value={t.exemptions} onChange={(e) => poserTaxe(t.id, { exemptions: e.target.value })} placeholder="Séjours professionnels, résidents" /></label>
          </div>
          <div><Btn small onClick={() => poser({ taxes: v.taxes.filter((x) => x.id !== t.id) })}><Trash2 size={16} aria-hidden="true" /> Retirer cette taxe</Btn></div>
        </fieldset>
      ))}
      <div className="pc-actions">
        {GENRES_TAXE.filter((g) => g.id === 'autre' || !v.taxes.some((t) => t.genre === g.id)).map((g) => (
          <Btn key={g.id} small onClick={() => poser({ taxes: [...v.taxes, taxeNeuve(g.id, v.taxes[0]?.commune || '')] })}><span>Ajouter</span>{' : '}<span>{g.label}</span></Btn>
        ))}
      </div>

      {v.taxes.length > 0 && (
        <div className="pc-apercu" aria-live="polite">
          <span className="pc-ligne-titre">Aperçu pour un séjour</span>
          <div className="pc-champs pc-champs--courts">
            {[['nuits', 'Nuits'], ['adultes', 'Adultes'], ['enfants', 'Enfants'], ['chambres', 'Chambres'], ...(v.taxes.some((t) => t.unite === 'pourcent') ? [['prixNuit', 'Prix de la nuit']] : [])].map(([cle, label]) => (
              <label key={cle} className="pc-champ"><span style={st.label}>{label}</span><Nombre valeur={sejour[cle]} onValeur={(n) => setSejour((s) => ({ ...s, [cle]: cle === 'prixNuit' ? n : n || 0 }))} /></label>
            ))}
          </div>
          <ul className="pc-lignes">
            {apercu.lignes.map((l) => <li key={l.id} className="pc-ligne"><span>{l.nom || 'Taxe'}</span><span data-no-translate={l.montant == null ? undefined : ''}>{l.montant == null ? 'Montant inconnu' : l.montant.toFixed(2)}</span></li>)}
            <li className="pc-ligne pc-ligne--total"><span>Total des taxes</span><span data-no-translate={apercu.total == null ? undefined : ''}>{apercu.total == null ? 'Incomplet' : apercu.total.toFixed(2)}</span></li>
          </ul>
        </div>
      )}
      <p className="pc-aide">Ces taux et ces taxes servent de référence. Vos ventes, vos devis et vos notes déjà faits ne changent pas. Faites-les vérifier par votre fiduciaire.</p>
    </div>
  );
}
