import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Btn, GroupeListe } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { soinVersDB } from './spaData.js';
import { Champ, Encart, EtatVide, Modale, dureeLisible, formatPrix, st } from './spaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// La carte des soins, par famille : une bande par soin, avec sa durée et son
// prix. Toucher un soin l'ouvre pour le modifier. La durée est proposée à la
// prise de rendez-vous. Un soin retiré de la carte se désactive plutôt que de
// se supprimer : les rendez-vous passés gardent son nom (soin_libelle).
// ─────────────────────────────────────────────────────────────────────────────

export default function SoinsSpa({ soins, status, peutGerer, onInserer, onModifier, onSupprimer }) {
  const [edition, setEdition] = useState(null); // {} = nouveau

  const tries = [...soins].sort((a, b) => Number(b.actif) - Number(a.actif)
    || (a.categorie || '').localeCompare(b.categorie || '', 'fr') || a.nom.localeCompare(b.nom, 'fr'));
  const categories = [...new Set(tries.filter((x) => x.actif).map((x) => x.categorie || ''))];
  const retires = tries.filter((x) => !x.actif);

  async function basculer(soin) {
    const { error } = await onModifier(soin.id, { actif: !soin.actif });
    if (error) notify(error, 'error');
    else notify(soin.actif ? 'Soin retiré de la carte.' : 'Soin remis à la carte.', 'success');
  }

  const ajouter = peutGerer && (
    <Btn onClick={() => setEdition({})}>
      <Plus size={18} strokeWidth={1.75} aria-hidden="true" /> <span>Ajouter un soin</span>
    </Btn>
  );
  const ligne = (x) => (
    <LigneSoin key={x.id} soin={x} peutGerer={peutGerer} onModifier={() => setEdition(x)} onBasculer={() => basculer(x)} />
  );

  return (
    <div>
      {status === 'error' && <Encart ton="danger">Nous n’avons pas pu récupérer les soins. Vérifiez votre connexion.</Encart>}
      {status === 'ready' && !soins.length && (
        <EtatVide
          titre="La carte des soins est vide"
          texte={peutGerer
            ? 'Ajoutez les soins avec leur durée.'
            : 'La direction ou la réception peut composer cette carte.'}
          action={peutGerer && (
            <Btn onClick={() => setEdition({})} style={{ marginLeft: -8 }}>
              <Plus size={18} strokeWidth={1.75} aria-hidden="true" /> <span>Premier soin</span>
            </Btn>
          )}
        />
      )}

      {categories.map((cat, i) => (
        <GroupeListe key={cat || 'sans'} titre={cat || (categories.length > 1 ? 'Autres soins' : 'Soins')} outils={i === 0 ? ajouter : null} style={i === 0 ? { paddingTop: 0 } : undefined}>
          {tries.filter((x) => x.actif && (x.categorie || '') === cat).map(ligne)}
        </GroupeListe>
      ))}

      {retires.length > 0 && (
        <GroupeListe titre="Retirés de la carte" outils={categories.length ? null : ajouter}>
          {retires.map(ligne)}
        </GroupeListe>
      )}

      {edition && (
        <SoinForm
          soin={edition.id ? edition : null}
          categories={[...new Set(soins.map((x) => x.categorie).filter(Boolean))]}
          onSave={(v) => (edition.id ? onModifier(edition.id, soinVersDB(v)) : onInserer(soinVersDB(v)))}
          onSupprimer={edition.id ? () => onSupprimer(edition.id) : null}
          onClose={() => setEdition(null)}
        />
      )}
    </div>
  );
}

function LigneSoin({ soin, peutGerer, onModifier, onBasculer }) {
  const texte = (
    <>
      <b data-no-translate>{soin.nom}</b>
      {soin.description && <span data-no-translate>{soin.description}</span>}
    </>
  );
  return (
    <div className="spa-soin">
      {peutGerer
        ? <button type="button" className="spa-soin-texte" onClick={onModifier}>{texte}</button>
        : <span className="spa-soin-texte">{texte}</span>}
      <span className="spa-soin-duree">
        <span data-no-translate>{dureeLisible(soin.dureeMin)}</span>{soin.actif && soin.enLigne && <span>, en ligne</span>}
      </span>
      <span className="spa-soin-prix" data-no-translate>{soin.prix !== null ? formatPrix(soin.prix) : ''}</span>
      <span className="spa-soin-geste">
        {peutGerer && <Btn onClick={onBasculer} style={{ marginLeft: 0 }}>{soin.actif ? 'Retirer' : 'Remettre'}</Btn>}
      </span>
    </div>
  );
}

function SoinForm({ soin, categories, onSave, onSupprimer, onClose }) {
  const [form, setForm] = useState(() => ({
    nom: soin?.nom || '', categorie: soin?.categorie || '', dureeMin: soin?.dureeMin || 60,
    prix: soin?.prix ?? '', description: soin?.description || '', actif: soin?.actif !== false,
    enLigne: soin?.enLigne !== false,
  }));
  const [enCours, setEnCours] = useState(false);
  const set = (cle, valeur) => setForm((p) => ({ ...p, [cle]: valeur }));

  async function enregistrer() {
    if (!form.nom.trim()) { notify('Indiquez le nom du soin pour continuer.', 'error'); return; }
    const d = Number(form.dureeMin);
    if (!Number.isFinite(d) || d < 5 || d > 600) { notify('Choisissez une durée entre 5 et 600 minutes.', 'error'); return; }
    setEnCours(true);
    try {
      const { error } = await onSave(form);
      if (error) { notify(error, 'error'); return; }
      notify(soin ? 'Le soin a été modifié.' : 'Soin ajouté à la carte.', 'success');
      onClose();
    } finally {
      setEnCours(false);
    }
  }

  async function supprimer() {
    if (!window.confirm(`Voulez-vous supprimer « ${soin.nom} » de la carte ? Les rendez-vous déjà pris gardent son nom.`)) return;
    const { error } = await onSupprimer();
    if (error) { notify(error, 'error'); return; }
    notify('Le soin a été supprimé.', 'success');
    onClose();
  }

  return (
    <Modale
      titre={soin ? 'Modifier le soin' : 'Nouveau soin'}
      onClose={onClose}
      largeur={500}
      pied={(
        <>
          {onSupprimer && <Btn variant="danger" onClick={supprimer} style={{ marginRight: 'auto' }}>Supprimer</Btn>}
          <Btn onClick={onClose}>Fermer</Btn>
          <Btn variant="primary" onClick={enregistrer} disabled={enCours}>Enregistrer</Btn>
        </>
      )}
    >
      <Champ label="Nom" htmlFor="soin-nom">
        <input id="soin-nom" style={st.champ} value={form.nom} onChange={(e) => set('nom', e.target.value)} placeholder="Ex. Massage aux pierres chaudes" autoComplete="off" />
      </Champ>
      <Champ label="Famille" htmlFor="soin-cat" aide="Massages, visage, rituels, en duo.">
        {categories.length > 0 && (
          <div className="mots" style={{ marginBottom: 6 }}>
            {categories.map((c) => (
              <button key={c} type="button" aria-pressed={form.categorie === c} onClick={() => set('categorie', form.categorie === c ? '' : c)}>
                <span data-no-translate>{c}</span>
              </button>
            ))}
          </div>
        )}
        <input id="soin-cat" style={st.champ} value={form.categorie} onChange={(e) => set('categorie', e.target.value)} autoComplete="off" />
      </Champ>
      <div style={st.grille2}>
        <Champ label="Durée (minutes)" htmlFor="soin-duree">
          <input id="soin-duree" type="number" min={5} max={600} step={5} inputMode="numeric" style={st.champ} value={form.dureeMin} onChange={(e) => set('dureeMin', e.target.value)} />
        </Champ>
        <Champ label="Prix (CHF)" htmlFor="soin-prix">
          <input id="soin-prix" type="number" min={0} step="0.5" inputMode="decimal" style={st.champ} value={form.prix} onChange={(e) => set('prix', e.target.value)} />
        </Champ>
      </div>
      <Champ label="Description" htmlFor="soin-desc" aide="Affichée aussi sur la réservation en ligne.">
        <textarea id="soin-desc" style={st.zone} value={form.description} onChange={(e) => set('description', e.target.value)} />
      </Champ>
      <label style={st.caseLabel}>
        <input type="checkbox" checked={form.enLigne} onChange={(e) => set('enLigne', e.target.checked)} style={st.case} />
        <span>
          <strong>Réservable en ligne</strong>
          <span style={{ display: 'block', color: 'var(--text2)' }}>Proposé aux clients quand la réservation en ligne est ouverte.</span>
        </span>
      </label>
    </Modale>
  );
}
