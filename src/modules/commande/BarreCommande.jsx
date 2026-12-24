import React from 'react';
import { ChevronDown, ListChecks, Minus, Plus } from 'lucide-react';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import { AUTRES, RAYONS } from './classerProduit.js';
import { UNITES, UNITES_COURANTES, ecrireNombre, lireNombre } from './lireLigne.js';
import { rayonDe, uniteDe } from './gestes.js';
import { Message, MotUnite, N } from './pieces.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Le pied de l'écran, sous le pouce. Dès qu'un produit est touché ou écrit, sa
// quantité et ses unités s'y règlent ; un toucher change l'unité. Dessous,
// toujours en vue : la commande et l'envoi. Ce que l'on vient de retirer ou de
// remplacer s'y dit aussi, avec « Annuler ».
// ─────────────────────────────────────────────────────────────────────────────

function ChampNombre({ ligne, onNombre, onRetirer }) {
  // Ce qui s'écrit, tant que le champ est ouvert : « 2, » n'est pas encore 2,5.
  const [ecrit, setEcrit] = React.useState(null);
  return (
    <input
      className="commande-champ commande-champ-nombre" data-saisie-libre="" type="text" inputMode="decimal" enterKeyHint="done" autoComplete="off"
      aria-label="Quantité" aria-describedby="commande-regle-nom"
      value={ecrit ?? (ligne.quantite == null ? '' : ecrireNombre(ligne.quantite))}
      onFocus={e => e.currentTarget.select()}
      onChange={e => {
        setEcrit(e.target.value);
        const q = lireNombre(e.target.value);
        if (q) onNombre(ligne, q);
      }}
      onBlur={() => {
        if (ecrit != null && !ecrit.trim()) onNombre(ligne, null);
        else if (ecrit != null && lireNombre(ecrit) === 0) onRetirer(ligne);
        setEcrit(null);
      }}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}

const BoutonsUnite = ({ unites, choisie, onChoisir }) => unites.map(u => (
  <button key={u} type="button" aria-pressed={u === choisie} onClick={() => onChoisir(u)}><MotUnite unite={u} /></button>
));

// Toutes les unités, et le rayon où le produit se range à l'envoi.
function FenetreProduit({ ligne, onUnite, onRayon, onClose }) {
  const rayon = rayonDe(ligne);
  const rayons = RAYONS.filter(r => r !== 'Hygiène / non alimentaire');
  return (
    <Fenetre id="commande-produit" titre={<span>{ligne.nom}</span>} onClose={onClose} largeur={480}>
      <div role="group" aria-label="Unités" className="touches" style={{ '--n': 3 }}>
        <BoutonsUnite unites={UNITES} choisie={uniteDe(ligne)} onChoisir={(u) => { onUnite(ligne, u); onClose(); }} />
      </div>
      <Rangee
        titre="Rayon"
        geste={(
          <select aria-label="Rayon" value={rayon} onChange={e => onRayon(ligne, e.target.value)}>
            {(rayons.includes(rayon) ? rayons : [rayon || AUTRES, ...rayons]).map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        )}
      />
    </Fenetre>
  );
}

export default function BarreCommande({
  ligne, message, nombre, surFeuille, onVue, onEnvoyer, onPas, onNombre, onUnite, onRayon, onRetirer, onAnnuler,
}) {
  const [toutes, setToutes] = React.useState(false);
  const unite = ligne ? uniteDe(ligne) : '';
  // Une unité hors de la rangée prend la place de « Autre » : tout tient sur une
  // ligne, et la toucher montre les autres.
  const ailleurs = !!ligne && !UNITES_COURANTES.includes(unite);
  React.useEffect(() => { if (!ligne) setToutes(false); }, [ligne]);
  return (
    <div className="barre-bas commande-barre no-print">
      <Message message={message} onAnnuler={onAnnuler} />
      {ligne && (
        <div className="commande-reglage" role="group" aria-labelledby="commande-regle-nom">
          <span id="commande-regle-nom" className="commande-reglage-nom">{ligne.nom}</span>
          <span className="commande-pas">
            <button type="button" className="picto" aria-label="Réduire la quantité" onClick={() => onPas(ligne, -1)}><Minus size={22} strokeWidth={2} aria-hidden="true" /></button>
            <ChampNombre key={ligne.id} ligne={ligne} onNombre={onNombre} onRetirer={onRetirer} />
            <button type="button" className="picto" aria-label="Augmenter la quantité" onClick={() => onPas(ligne, 1)}><Plus size={22} strokeWidth={2} aria-hidden="true" /></button>
          </span>
          <div role="group" aria-label="Unités" className="commande-unites">
            <BoutonsUnite unites={ailleurs ? UNITES_COURANTES.slice(0, -1) : UNITES_COURANTES} choisie={unite} onChoisir={(u) => onUnite(ligne, u)} />
            <button type="button" aria-haspopup="dialog" aria-pressed={ailleurs || undefined} onClick={() => setToutes(true)}>
              {ailleurs ? <><MotUnite unite={unite} /><ChevronDown size={16} aria-hidden="true" /></> : <span>Autre</span>}
            </button>
          </div>
        </div>
      )}
      <div className="commande-pied">
        <Btn className="commande-vue" onClick={onVue}>
          {surFeuille ? <span>Revenir à la carte</span> : <><ListChecks size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ma commande{nombre > 0 && <> <N>{nombre}</N></>}</span></>}
        </Btn>
        <Btn variant="primary" disabled={!nombre} onClick={onEnvoyer}>Envoyer</Btn>
      </div>
      {toutes && ligne && <FenetreProduit ligne={ligne} onUnite={onUnite} onRayon={onRayon} onClose={() => setToutes(false)} />}
    </div>
  );
}
