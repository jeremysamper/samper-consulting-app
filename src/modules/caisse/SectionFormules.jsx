import React from 'react';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, st as stF } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import * as caisse from '../../services/caisseService.js';
import { ChoixPilules } from '../compte/sections/reglagesUi.jsx';
import { estCategorieVirtuelle } from './categories.js';
import { libelleMode } from './reglages.js';
import {
  ETAPES_MAX, FORMULES_ACTIVES_MAX, corpsFormule, erreurFormule, lireFormule,
} from './formules.js';

// ─────────────────────────────────────────────────────────────────────────────
// Réglages de la caisse, onglet « Formules » (lot 09 du panel, 25.11.2026).
//
// Une formule à prix fixe : un nom, un prix, puis des étapes ordonnées, chacune
// avec son mode d'envoi et ses produits cochés parmi les articles en vente.
// Montée par ReglagesCaisse, donc vue par les rôles de l'habillage
// (peutHabillerCaisse) ; la base ne connaît que le rôle (policies de
// caisse_formules) et refuse les autres. Une formule ne se supprime jamais :
// elle s'archive, après confirmation. Les noms sont des données
// (data-no-translate), chaque nombre est dans son propre noeud.
// ─────────────────────────────────────────────────────────────────────────────

const chf = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);
const etapeVide = (n) => ({ cle: `${Date.now()}-${n}`, nom: '', suite: Math.min(n + 1, 3), platIds: [] });

export default function SectionFormules({ etablissementId, formules, lectureEchouee = false, rangement, reglages, onChange }) {
  const [edition, setEdition] = React.useState(null); // null | formule lue | 'nouvelle'
  const [occupe, setOccupe] = React.useState(false);

  const lues = React.useMemo(
    () => (formules || []).map((brut) => ({ brut, lue: lireFormule(brut) })).filter((x) => x.lue),
    [formules],
  );
  const actives = lues.filter((x) => !x.lue.archivee);
  const archivees = lues.filter((x) => x.lue.archivee);
  const pleine = actives.length >= FORMULES_ACTIVES_MAX;

  async function archiver(f) {
    if (occupe) return;
    if (!window.confirm(`Archiver « ${f.nom} » ? La formule quittera la caisse. Les tickets en cours resteront inchangés.`)) return;
    setOccupe(true);
    const { error } = await caisse.archiverFormule(f.id);
    setOccupe(false);
    if (error) { notify(error, 'error'); return; }
    notify('La formule a été archivée.', 'success');
    onChange?.();
  }

  if (lectureEchouee) {
    return <p className="phrase" data-ton="danger">Nous n’avons pas pu récupérer les formules. Rechargez la page pour réessayer.</p>;
  }

  return (
    <>
      <div className="pile-tete">
        <p className="phrase" style={{ flex: '1 1 320px' }}>
          {pleine
            ? <><span>Vous proposez déjà</span> <span data-no-translate="">{FORMULES_ACTIVES_MAX}</span> <span>formules. Pour en créer une nouvelle, archivez l’une des formules actuelles.</span></>
            : 'Prix fixe, un produit au choix par étape.'}
        </p>
        <Btn variant="primary" onClick={() => setEdition('nouvelle')} disabled={pleine}>Nouvelle formule</Btn>
      </div>

      <div className="bandes">
        {actives.length === 0 && <p>Vous n’avez aucune formule pour l’instant.</p>}
        {actives.map(({ lue }) => (
          <Rangee
            key={lue.id} brut titre={lue.nom} data-formule-reglage="" onClick={() => setEdition(lue)}
            detail={<><span data-no-translate="">{lue.etapes.length}</span> <span>{lue.etapes.length > 1 ? 'étapes' : 'étape'}</span></>}
            droite={<><span data-no-translate="">{chf(lue.prix)}</span> <span>CHF</span></>}
            geste={<Btn onClick={() => archiver(lue)} disabled={occupe}>Archiver</Btn>}
          />
        ))}
      </div>

      {archivees.length > 0 && (
        <p className="phrase">
          <span>Formules archivées :</span>{' '}
          {archivees.map(({ lue }, i) => (
            <React.Fragment key={lue.id}>
              {i > 0 && ', '}
              <span data-no-translate="">{lue.nom}</span>
            </React.Fragment>
          ))}
        </p>
      )}

      {edition && (
        <FenetreFormule
          etablissementId={etablissementId}
          formule={edition === 'nouvelle' ? null : edition}
          rangement={rangement}
          reglages={reglages}
          onClose={() => setEdition(null)}
          onEnregistree={() => { setEdition(null); onChange?.(); }}
        />
      )}
    </>
  );
}

function FenetreFormule({ etablissementId, formule, rangement, reglages, onClose, onEnregistree }) {
  const [nom, setNom] = React.useState(formule?.nom || '');
  const [prix, setPrix] = React.useState(formule ? chf(formule.prix) : '');
  const [etapes, setEtapes] = React.useState(() => (formule?.etapes?.length
    ? formule.etapes.map((e, n) => ({ cle: `e${n}`, nom: e.nom, suite: e.suite, platIds: [...e.platIds] }))
    : [etapeVide(0)]));
  const [ouverte, setOuverte] = React.useState(formule ? null : 0);
  const [enCours, setEnCours] = React.useState(false);
  const verrou = React.useRef(false);

  const suites = React.useMemo(() => {
    const max = 1 + (reglages?.modes?.max ?? 0);
    return Array.from({ length: Math.max(1, Math.min(max, 9)) }, (_, i) => i + 1);
  }, [reglages]);
  const categories = React.useMemo(
    () => (rangement?.categories || []).filter((c) => c.articles.length > 0 && (c.actif !== false || estCategorieVirtuelle(c.id))),
    [rangement],
  );
  const nomsArticles = React.useMemo(() => {
    const m = new Map();
    (rangement?.categories || []).forEach((c) => c.articles.forEach((a) => m.set(a.id, a.nom)));
    return m;
  }, [rangement]);

  const changerEtape = (i, partiel) => setEtapes((liste) => liste.map((e, k) => (k === i ? { ...e, ...partiel } : e)));
  const basculer = (i, id) => setEtapes((liste) => liste.map((e, k) => {
    if (k !== i) return e;
    const ids = e.platIds.includes(id) ? e.platIds.filter((x) => x !== id) : [...e.platIds, id];
    return { ...e, platIds: ids };
  }));
  const toutCocher = (i, ids) => setEtapes((liste) => liste.map((e, k) => {
    if (k !== i) return e;
    const tous = ids.every((id) => e.platIds.includes(id));
    return { ...e, platIds: tous ? e.platIds.filter((x) => !ids.includes(x)) : [...new Set([...e.platIds, ...ids])] };
  }));
  const deplacer = (i, sens) => setEtapes((liste) => {
    const j = i + sens;
    if (j < 0 || j >= liste.length) return liste;
    const copie = [...liste];
    [copie[i], copie[j]] = [copie[j], copie[i]];
    return copie;
  });

  const erreur = erreurFormule({ nom, prix, etapes });

  async function enregistrer() {
    if (erreur) { notify(erreur, 'warning'); return; }
    if (verrou.current) return;
    verrou.current = true;
    setEnCours(true);
    const corps = corpsFormule({ nom, prix: String(prix).replace(',', '.'), etapes, actif: true, archivee: false });
    const { error } = await caisse.enregistrerFormule({ ...corps, id: formule?.id, etablissementId });
    verrou.current = false;
    setEnCours(false);
    if (error) { notify(error, 'error'); return; }
    notify(formule ? 'La formule a été enregistrée.' : 'La formule a été créée.', 'success');
    onEnregistree();
  }

  return (
    <Fenetre
      id="formule-caisse"
      titre={formule ? formule.nom : 'Nouvelle formule'}
      onClose={onClose}
      largeur={620}
      pied={(
        <>
          {erreur && <span style={st.manque}>{erreur}</span>}
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={enregistrer} disabled={enCours}>{formule ? 'Enregistrer' : 'Créer la formule'}</Btn>
        </>
      )}
    >
      <div style={st.tete}>
        <label style={{ ...stF.section, flex: '1 1 240px' }}>
          <span style={stF.label}>Nom de la formule</span>
          <input type="text" value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Formule midi" maxLength={40} style={stF.champ} data-no-translate="" />
        </label>
        <label style={{ ...stF.section, flex: '0 1 150px' }}>
          <span style={stF.label}>Prix en francs</span>
          <input type="text" value={prix} onChange={(e) => setPrix(e.target.value.replace(/[^0-9.,]/g, ''))} placeholder="24.00" inputMode="decimal" style={stF.champ} />
        </label>
      </div>

      {etapes.map((e, i) => (
        <section key={e.cle} data-etape-formule="" style={stF.section}>
          <div style={st.etapeTete}>
            <h3 className="groupe-titre"><span>Étape</span> <span data-no-translate="">{i + 1}</span></h3>
            {etapes.length > 1 && (
              <span style={st.gestes}>
                {i > 0 && <Btn onClick={() => deplacer(i, -1)}>Monter</Btn>}
                {i < etapes.length - 1 && <Btn onClick={() => deplacer(i, 1)}>Descendre</Btn>}
                <Btn variant="danger" onClick={() => setEtapes((l) => l.filter((_, k) => k !== i))}>Retirer</Btn>
              </span>
            )}
          </div>
          <label style={stF.section}>
            <span style={stF.label}>Nom de l'étape</span>
            <input
              type="text" value={e.nom} onChange={(ev) => changerEtape(i, { nom: ev.target.value })}
              placeholder="Entrée" maxLength={30} style={stF.champ} data-no-translate=""
            />
          </label>
          <div style={stF.section}>
            <span style={stF.label}>Envoi en cuisine</span>
            <ChoixPilules
              label="Envoi en cuisine" valeur={e.suite} options={suites.map((n) => ({ id: n, label: libelleMode(reglages, n) }))}
              onChange={(n) => changerEtape(i, { suite: n })}
            />
          </div>
          <div style={st.etapeTete}>
            <span style={stF.label}>
              <span data-no-translate="">{e.platIds.length}</span> <span>{e.platIds.length > 1 ? 'produits cochés' : 'produit coché'}</span>
            </span>
            <Btn onClick={() => setOuverte(ouverte === i ? null : i)} aria-expanded={ouverte === i}>
              {ouverte === i ? 'Fermer la liste' : 'Choisir les produits'}
            </Btn>
          </div>
          {ouverte !== i && e.platIds.length > 0 && (
            <p style={stF.remarque} data-no-translate="">{e.platIds.map((id) => nomsArticles.get(id) || '').filter(Boolean).join(', ')}</p>
          )}
          {ouverte === i && categories.map((c) => {
            const ids = c.articles.map((a) => a.id);
            return (
              <div key={c.id}>
                <div style={st.etapeTete}>
                  <span style={st.nomCat} data-no-translate="">{c.nom}</span>
                  <Btn onClick={() => toutCocher(i, ids)}>{ids.every((id) => e.platIds.includes(id)) ? 'Tout décocher' : 'Tout cocher'}</Btn>
                </div>
                <div className="cases">
                  {c.articles.map((a) => (
                    <label key={a.id}>
                      <input type="checkbox" checked={e.platIds.includes(a.id)} onChange={() => basculer(i, a.id)} />
                      <span data-no-translate="">{a.nom}</span>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      ))}
      {etapes.length < ETAPES_MAX && (
        <div>
          <Btn onClick={() => { setEtapes((l) => [...l, etapeVide(l.length)]); setOuverte(etapes.length); }}>Ajouter une étape</Btn>
        </div>
      )}
    </Fenetre>
  );
}
const st = {
  tete: { display: 'flex', flexWrap: 'wrap', gap: '14px 20px' },
  etapeTete: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0 16px', minHeight: 44 },
  gestes: { display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 12px' },
  nomCat: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  manque: { flex: '1 1 180px', marginRight: 'auto', fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.4 },
};
