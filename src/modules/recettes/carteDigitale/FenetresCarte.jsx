import React from 'react';
import { Check, X } from 'lucide-react';
import { Fenetre, st as fst } from '../../../components/ui/Fenetres.jsx';
import { fen } from '../../../components/ui/fenetreStyles.js';
import { Btn, Encadre } from '../../../components/ui/index.jsx';
import ChampRecherche from '../../../components/ui/ChampRecherche.jsx';
import { LigneInterrupteur } from '../../roles/Interrupteur.jsx';
import { LigneACocher, TeteACocher } from '../ListeACocher.jsx';
import { notify } from '../../../components/toast/index.js';
import { makeSearchMatcher } from '../../../utils/searchText.js';
import { zurichAjouterJours, zurichInstantIso, zurichToday } from '../../../utils/zurichTime.js';
import { labelAllergene } from '../../../utils/allergenes.js';
import {
  LIMITES, REGIMES, LIBELLES_REGIMES, arrondiChf, chfValide, photoNormalisee, longueur, jourValide, idNeuf, nouvelArticle,
} from '../../../carteDigitale/contenu.js';
import { allergenesContraires, articleDuPlat, preparationsAVerifier, CHAMPS_ECART, contenuDepuisCartes } from '../../../carteDigitale/fiches.js';
import { prixTexte } from '../../../carteDigitale/vueDuJour.js';
import * as service from './carteDigitaleService.js';
import './carteDigitale.css';

// ─────────────────────────────────────────────────────────────────────────────
// Fenêtres de la carte digitale. Celles qui écrivent en base suivent la règle
// de la maison : la fermeture n'est jamais désactivée pendant une écriture
// (le bouton du pied dit alors « Fermer ») ; une écriture finie après la
// fermeture le dit par un message ; la fenêtre se ferme elle-même, jamais le
// parent à l'aveugle.
// ─────────────────────────────────────────────────────────────────────────────

function useOuvert() {
  const ouvert = React.useRef(true);
  React.useEffect(() => { ouvert.current = true; return () => { ouvert.current = false; }; }, []);
  return ouvert;
}

const Champ = ({ label, children, aide }) => (
  <label style={fst.section}>
    <span style={fst.label}>{label}</span>
    {children}
    {aide && <span style={fst.remarque}>{aide}</span>}
  </label>
);

const Erreur = ({ children }) => <p className="phrase" data-ton="danger" role="alert" style={{ paddingBlock: 0 }}>{children}</p>;

const Pied = ({ enCours, onClose, valider, libelle, desactive = false, danger = null }) => (
  <>
    {danger}
    <Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>
    {valider && <Btn variant="primary" disabled={desactive || enCours} onClick={valider}>{enCours ? 'Un instant…' : libelle}</Btn>}
  </>
);
const Retirer = ({ children, ...props }) => <Btn variant="danger" style={{ marginRight: 'auto' }} {...props}>{children}</Btn>;

// Un choix parmi deux ou trois, chacun avec ce qu'il change.
function Choix({ nom, valeur, onChange, options }) {
  return (
    <div role="radiogroup" aria-label={nom} className="cases cases--une">
      {options.map((o) => (
        <label key={o.v}>
          <input type="radio" name={nom} checked={valeur === o.v} onChange={() => onChange(o.v)} />
          <span><strong style={{ fontWeight: 'var(--g3)' }}>{o.label}</strong><span className="cases-aide">{o.detail}</span></span>
        </label>
      ))}
    </div>
  );
}

// ── Fiche d'un article ──────────────────────────────────────────────────────
// plat : la fiche liée (ou null pour un article libre). allergenes : le
// résultat d'allergenesDuPlat. prixFiche : les prix de la fiche, pour dire un
// écart. Rien n'est écrit en base ici : l'article change dans la version, que
// « Enregistrer » envoie.
export function FicheArticle({ article, plat, recettes, allergenes, prixFiche, lectureSeule, nouveau = false, onAppliquer, onRetirer, onClose }) {
  const [a, setA] = React.useState(() => ({ ...article, prix: (article.prix || []).map((p) => ({ libelle: p.libelle, chf: String(p.chf).replace('.', ',') })) }));
  const maj = (champs) => setA((x) => ({ ...x, ...champs }));
  const prixLus = a.prix.map((p) => ({ libelle: p.libelle.trim(), chf: arrondiChf(p.chf) }));
  const erreurs = [];
  if (!a.nom.trim()) erreurs.push('Donnez un nom à l’article.');
  if (longueur(a.nom) > LIMITES.nom) erreurs.push(`Limitez le nom à ${LIMITES.nom} caractères.`);
  if (longueur(a.description || '') > LIMITES.description) erreurs.push(`Limitez la description à ${LIMITES.description} caractères.`);
  if (prixLus.some((p) => p.chf === null || !chfValide(p.chf))) erreurs.push('Vérifiez le prix. Il doit être compris entre 0 et 10 000 CHF, avec deux décimales au maximum.');
  if (prixLus.some((p) => longueur(p.libelle) > LIMITES.libelle)) erreurs.push(`Le libellé d’un prix dépasse ${LIMITES.libelle} caractères.`);
  if ((a.photo || '').trim() && !photoNormalisee(a.photo)) erreurs.push('L’adresse de la photo doit commencer par https:// et compter au maximum 500 caractères.');

  const ids = allergenes?.ids || [];
  const contradictions = (a.regimes || []).map((r) => ({ r, contraires: allergenesContraires(r, ids) })).filter((x) => x.contraires.length);
  const preparations = plat ? preparationsAVerifier(plat, recettes) : [];
  const prixDiff = prixFiche && JSON.stringify(prixFiche) !== JSON.stringify(prixLus.map((p) => ({ libelle: p.libelle, chf: p.chf })));

  const appliquer = () => {
    if (erreurs.length) return;
    onAppliquer({
      ...article,
      nom: a.nom.trim(),
      description: (a.description || '').trim() || null,
      prix: prixLus,
      photo: photoNormalisee(a.photo),
      regimes: REGIMES.filter((r) => (a.regimes || []).includes(r)),
      en_avant: a.en_avant === true,
    });
  };
  const basculerRegime = (r) => maj({ regimes: (a.regimes || []).includes(r) ? a.regimes.filter((x) => x !== r) : [...(a.regimes || []), r] });

  const allergenesTexte = !plat ? 'Article libre : aucun allergène n’est connu. Le client sera invité à demander à l’équipe.'
    : allergenes?.sansFiche ? 'Ce plat n’a pas de fiche recette : le client sera invité à demander à l’équipe.'
      : (ids.length || allergenes?.libres?.length) ? [...ids.map(labelAllergene), ...(allergenes.libres || [])].join(', ') : 'Aucun allergène déclaré sur les fiches.';

  return (
    <Fenetre
      id="carte-digitale-article"
      titre={nouveau ? 'Nouvel article' : 'Article de la carte'}
      sousTitre={plat ? <>Lié au plat <span data-no-translate="">{plat.nom}</span></> : 'Article libre, sans fiche'}
      largeur={520}
      onClose={onClose}
      pied={lectureSeule ? <Btn onClick={onClose}>Fermer</Btn> : (
        <Pied
          onClose={onClose}
          valider={appliquer}
          desactive={erreurs.length > 0}
          libelle={nouveau ? 'Ajouter' : 'Appliquer'}
          danger={!nouveau && onRetirer ? <Retirer onClick={onRetirer}>Retirer de la carte</Retirer> : null}
        />
      )}
    >
      <div style={fen.colonne}>
        <Champ label="Nom">
          <input style={fst.champ} value={a.nom} disabled={lectureSeule} maxLength={LIMITES.nom} onChange={(e) => maj({ nom: e.target.value })} data-no-translate="" />
        </Champ>
        <Champ label="Description" aide={`${longueur(a.description || '')} sur ${LIMITES.description} caractères.`}>
          <textarea style={{ ...fst.champ, minHeight: 80, resize: 'vertical' }} value={a.description || ''} disabled={lectureSeule} maxLength={LIMITES.description} onChange={(e) => maj({ description: e.target.value })} data-no-translate="" />
        </Champ>

        <div style={fst.section}>
          <span style={fst.label}>Prix en CHF</span>
          {a.prix.length === 0 && <span style={fst.remarque}>Vous n’avez pas indiqué de prix. L’article s’affichera sans montant.</span>}
          {a.prix.map((p, i) => (
            <div key={i} className="cd-prix-ligne">
              <input style={fst.champ} placeholder="Libellé (75 cl, pour deux…)" value={p.libelle} disabled={lectureSeule} maxLength={LIMITES.libelle}
                onChange={(e) => maj({ prix: a.prix.map((x, k) => (k === i ? { ...x, libelle: e.target.value } : x)) })} aria-label="Libellé du prix" />
              <input style={{ ...fst.champ, textAlign: 'right' }} inputMode="decimal" value={p.chf} disabled={lectureSeule}
                onChange={(e) => maj({ prix: a.prix.map((x, k) => (k === i ? { ...x, chf: e.target.value } : x)) })} aria-label="Montant en CHF" data-no-translate="" />
              {!lectureSeule && (
                <button type="button" className="picto" title="Retirer" aria-label="Retirer le prix" onClick={() => maj({ prix: a.prix.filter((_, k) => k !== i) })}>
                  <X size={18} strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
          {!lectureSeule && a.prix.length < LIMITES.prix && (
            <Btn style={{ alignSelf: 'flex-start', marginLeft: -8 }} onClick={() => maj({ prix: [...a.prix, { libelle: '', chf: '' }] })}>Ajouter un prix</Btn>
          )}
          {prixDiff && (
            <Encadre ton="alerte">
              {prixFiche.length
                ? <>Le prix indiqué sur la fiche est de <span data-no-translate="">{prixFiche.map((p) => `${p.libelle ? `${p.libelle} ` : ''}${prixTexte(p.chf)}`).join(', ')}</span>. Vérifiez que vos clients paient bien le prix affiché.</>
                : 'Le prix manque sur la fiche. Indiquez le montant affiché au client.'}
            </Encadre>
          )}
        </div>

        <Champ label="Photo" aide="Si vous le souhaitez, ajoutez l’adresse HTTPS d’une image.">
          <input style={fst.champ} value={a.photo || ''} disabled={lectureSeule} maxLength={LIMITES.photo} onChange={(e) => maj({ photo: e.target.value })} placeholder="https://" data-no-translate="" />
        </Champ>

        <div style={fst.section}>
          <span style={fst.label}>Régimes</span>
          <div className="cases">
            {REGIMES.map((r) => (
              <label key={r}>
                <input type="checkbox" checked={(a.regimes || []).includes(r)} disabled={lectureSeule} onChange={() => basculerRegime(r)} />
                <span>{LIBELLES_REGIMES[r]}</span>
              </label>
            ))}
          </div>
          {(a.regimes || []).length > 0 && plat && preparations.length > 0 && (
            <Encadre ton="info" titre="Vérifiez chaque préparation du plat">
              Toutes les préparations du plat doivent respecter le régime. À vérifier : <span data-no-translate="">{preparations.map((p) => p.nom).join(', ')}</span>.
            </Encadre>
          )}
          {(a.regimes || []).length > 0 && !plat && <span style={fst.remarque}>Article sans fiche. Vérifiez le régime avec la cuisine.</span>}
          {contradictions.map(({ r, contraires }) => (
            <Encadre key={r} ton="erreur">
              {LIBELLES_REGIMES[r]} : la fiche de <span data-no-translate="">{plat?.nom || a.nom}</span> indique la présence de {contraires.map(labelAllergene).join(', ').toLowerCase()}. Vérifiez-la et décochez le régime incompatible pour publier.
            </Encadre>
          ))}
        </div>

        <LigneInterrupteur label="Mettre en avant sur la carte" checked={a.en_avant === true} disabled={lectureSeule} onChange={() => maj({ en_avant: a.en_avant !== true })}>
          Mettre en avant sur la carte
        </LigneInterrupteur>

        <div style={fst.section}>
          <span style={fst.label}>Allergènes, lus sur les fiches</span>
          <span style={{ fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.45 }}>{allergenesTexte}</span>
        </div>

        {!lectureSeule && erreurs.map((e) => <Erreur key={e}>{e}</Erreur>)}
      </div>
    </Fenetre>
  );
}

// ── Volet : titre et dates ──────────────────────────────────────────────────
export function FenetreVolet({ volet, nouveau = false, onAppliquer, onRetirer, onClose }) {
  const [titre, setTitre] = React.useState(volet.titre || '');
  const [date, setDate] = React.useState(Boolean(volet.du));
  const [du, setDu] = React.useState(volet.du || zurichToday());
  const [au, setAu] = React.useState(volet.au || zurichToday());
  const erreur = !titre.trim() ? 'Donnez un titre au volet.'
    : longueur(titre) > LIMITES.titre ? `Le titre dépasse ${LIMITES.titre} caractères.`
      : date && (!jourValide(du) || !jourValide(au)) ? 'Choisissez les deux dates.'
        : date && au < du ? 'La date de fin précède la date de début.' : null;
  return (
    <Fenetre id="carte-digitale-volet" titre={nouveau ? 'Nouveau volet' : 'Volet de la carte'} sousTitre="La carte, les vins, le brunch, un menu d’événement." onClose={onClose}
      pied={<Pied onClose={onClose} libelle={nouveau ? 'Ajouter' : 'Appliquer'} desactive={Boolean(erreur)}
        valider={() => !erreur && onAppliquer({ ...volet, titre: titre.trim(), du: date ? du : null, au: date ? au : null })}
        danger={!nouveau && onRetirer ? <Retirer onClick={onRetirer}>Retirer le volet</Retirer> : null} />}>
      <div style={fen.colonne}>
        <Champ label="Titre"><input style={fst.champ} value={titre} maxLength={LIMITES.titre} onChange={(e) => setTitre(e.target.value)} data-no-translate="" /></Champ>
        <LigneInterrupteur label="Seulement entre deux dates" detail="Affichage automatique à ces dates, par exemple à Pâques." checked={date} onChange={() => setDate((d) => !d)}>
          Seulement entre deux dates
        </LigneInterrupteur>
        {date && (
          <div className="cd-deux">
            <Champ label="Du"><input type="date" style={fst.champ} value={du} onChange={(e) => setDu(e.target.value)} /></Champ>
            <Champ label="Au"><input type="date" style={fst.champ} value={au} onChange={(e) => setAu(e.target.value)} /></Champ>
          </div>
        )}
        {erreur && titre && <Erreur>{erreur}</Erreur>}
      </div>
    </Fenetre>
  );
}

// ── Un texte : titre d'une rubrique ou d'une version ────────────────────────
export function FenetreTexte({ id, titre, label, valeur, max, libelle = 'Appliquer', onAppliquer, onClose }) {
  const [v, setV] = React.useState(valeur || '');
  const ok = v.trim() && v.length <= max;
  return (
    <Fenetre id={id} titre={titre} onClose={onClose}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" type="submit" form={`${id}-form`} disabled={!ok}>{libelle}</Btn>
        </>
      )}>
      <form id={`${id}-form`} onSubmit={(e) => { e.preventDefault(); if (ok) onAppliquer(v.trim()); }}>
        <Champ label={label}><input style={fst.champ} value={v} maxLength={max} onChange={(e) => setV(e.target.value)} data-no-translate="" /></Champ>
      </form>
    </Fenetre>
  );
}

// ── Ajouter des plats de la maison ──────────────────────────────────────────
export function FenetreAjoutPlats({ plats, dejaPoses, formats, onAjouter, onClose }) {
  const [q, setQ] = React.useState('');
  const [choix, setChoix] = React.useState(() => new Set());
  const match = React.useMemo(() => makeSearchMatcher(q), [q]);
  const actifs = (plats || []).filter((p) => p.actif !== false && String(p.nom || '').trim());
  const vus = actifs.filter((p) => match(`${p.nom} ${p.categorie || ''}`));
  const basculer = (id) => setChoix((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <Fenetre id="carte-digitale-ajout-plats" titre="Ajouter des plats" sousTitre="Nom, description, prix et photo viennent de la fiche." largeur={520} onClose={onClose}
      pied={<Pied onClose={onClose} libelle={choix.size > 1 ? `Ajouter ${choix.size} plats` : 'Ajouter le plat'} desactive={!choix.size}
        valider={() => onAjouter(actifs.filter((p) => choix.has(p.id)).map((p) => articleDuPlat(p, formats)))} />}>
      <ChampRecherche value={q} onChange={setQ} placeholder="Chercher un plat" libelle="Chercher un plat" style={{ flex: 'none', maxWidth: 'none' }} />
      <div className="cocher">
        {vus.length === 0 && <p className="phrase">Nous n’avons trouvé aucun plat qui corresponde à votre recherche.</p>}
        {vus.map((p) => (
          <LigneACocher
            key={p.id}
            nom={<span data-no-translate="">{p.nom}</span>}
            detail={dejaPoses.has(p.id) ? 'Déjà sur cette version' : null}
            droite={p.categorie}
            coche={choix.has(p.id)}
            onBasculer={() => basculer(p.id)}
          />
        ))}
      </div>
    </Fenetre>
  );
}

// ── Écarts avec les fiches ──────────────────────────────────────────────────
const valeurEcart = (champ, v) => {
  if (champ === 'prix') return (v || []).length ? v.map((p) => `${p.libelle ? `${p.libelle} ` : ''}${prixTexte(p.chf)}`).join(', ') : 'sans prix';
  if (champ === 'photo') return v ? 'une photo' : 'sans photo';
  return v || 'vide';
};

export function FenetreEcarts({ ecarts, lectureSeule, onReprendre, onClose }) {
  const reprenables = ecarts.filter((e) => e.champ !== 'plat');
  const [choix, setChoix] = React.useState(() => new Set(reprenables.map((e) => e.cle)));
  const basculer = (cle) => setChoix((s) => { const n = new Set(s); if (n.has(cle)) n.delete(cle); else n.add(cle); return n; });
  const tous = reprenables.length > 0 && reprenables.every((e) => choix.has(e.cle));
  return (
    <Fenetre id="carte-digitale-ecarts" titre="Écarts avec les fiches" sousTitre={ecarts.length ? 'Changements sur les fiches depuis l’ajout des articles.' : null} largeur={560} onClose={onClose}
      pied={lectureSeule || !reprenables.length ? <Btn onClick={onClose}>Fermer</Btn>
        : <Pied onClose={onClose} libelle={choix.size === reprenables.length ? 'Tout reprendre' : 'Reprendre la sélection'} desactive={!choix.size} valider={() => onReprendre([...choix])} />}>
      {ecarts.length === 0 && <p className="phrase" style={{ paddingBlock: 0 }}>Votre carte est à jour avec vos fiches.</p>}
      {lectureSeule && ecarts.length > 0 && <p className="phrase" style={{ paddingBlock: 0 }}>Version en ligne, non modifiable. Dupliquez-la pour corriger ces écarts.</p>}
      {ecarts.length > 0 && (
        <div className="cocher">
          {!lectureSeule && reprenables.length > 1 && (
            <TeteACocher titre="Écarts" n={reprenables.length} tout={{ coche: tous, basculer: () => setChoix(tous ? new Set() : new Set(reprenables.map((e) => e.cle))) }} />
          )}
          {ecarts.map((e) => {
            const nom = <><span data-no-translate="">{e.nomArticle}</span>, <span>{e.champ === 'plat' ? 'le plat lié n’existe plus ou n’est plus actif' : CHAMPS_ECART[e.champ].toLowerCase()}</span></>;
            const detail = e.champ !== 'plat' && (
              <>Sur la carte : <span data-no-translate="">{valeurEcart(e.champ, e.avant)}</span>. Sur la fiche : <span data-no-translate="">{valeurEcart(e.champ, e.apres)}</span>.</>
            );
            if (lectureSeule || e.champ === 'plat') {
              return <div key={e.cle} className="rangee"><span className="rangee-corps"><span>{nom}</span>{detail && <span className="rangee-detail">{detail}</span>}</span></div>;
            }
            return <LigneACocher key={e.cle} nom={nom} detail={detail} coche={choix.has(e.cle)} onBasculer={() => basculer(e.cle)} />;
          })}
        </div>
      )}
    </Fenetre>
  );
}

// ── Publier, programmer, restaurer ──────────────────────────────────────────
// action(le) : écriture ; le vaut null pour tout de suite. bloquants : phrases
// qui interdisent la publication (contradictions de régime, contenu refusé).
export function FenetreDate({ id, titre, sousTitre, modeInitial = 'maintenant', permettreMaintenant = true, bloquants = [], action, messageFait, onFait, onClose }) {
  const ouvert = useOuvert();
  const [mode, setMode] = React.useState(permettreMaintenant ? modeInitial : 'programmer');
  const [jour, setJour] = React.useState(() => zurichAjouterJours(zurichToday(), 1));
  const [heure, setHeure] = React.useState('06:00');
  const [enCours, setEnCours] = React.useState(false);
  const instant = mode === 'programmer' && jourValide(jour) ? zurichInstantIso(jour, heure) : null;
  const avenir = mode === 'maintenant' || (instant && Date.parse(instant) > Date.now());
  const valider = async () => {
    if (enCours || bloquants.length || !avenir) return;
    setEnCours(true);
    const r = await action(mode === 'maintenant' ? null : instant);
    if (!r.erreur) {
      notify(messageFait(mode, jour, heure), 'success');
      onFait(r);
      if (ouvert.current) onClose();
      return;
    }
    notify(service.messageErreur(r.erreur), 'error');
    if (ouvert.current) setEnCours(false);
  };
  return (
    <Fenetre id={id} titre={titre} sousTitre={sousTitre} onClose={onClose}
      pied={<Pied enCours={enCours} onClose={onClose} libelle={mode === 'maintenant' ? 'Mettre en ligne maintenant' : 'Programmer'} desactive={bloquants.length > 0 || !avenir} valider={valider} />}>
      <div style={fen.colonne}>
        {bloquants.length > 0 && (
          <Encadre ton="erreur" titre="Nous n’avons pas pu terminer la publication.">
            <span style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{bloquants.map((b) => <span key={b}>{b}</span>)}</span>
          </Encadre>
        )}
        {permettreMaintenant && (
          <Choix nom="Quand" valeur={mode} onChange={setMode} options={[
            { v: 'maintenant', label: 'Maintenant', detail: 'La version remplace aussitôt celle en ligne.' },
            { v: 'programmer', label: 'À une date et une heure', detail: 'Le changement aura lieu automatiquement, à l’heure de Zurich.' },
          ]} />
        )}
        {mode === 'programmer' && (
          <div className="cd-deux">
            <Champ label="Jour"><input type="date" style={fst.champ} value={jour} min={zurichToday()} onChange={(e) => setJour(e.target.value)} /></Champ>
            <Champ label="Heure de Zurich"><input type="time" style={fst.champ} value={heure} onChange={(e) => setHeure(e.target.value)} /></Champ>
          </div>
        )}
        {mode === 'programmer' && !avenir && <Erreur>Choisissez une date et une heure à venir.</Erreur>}
      </div>
    </Fenetre>
  );
}

// ── Nouvelle version ────────────────────────────────────────────────────────
export function FenetreCreer({ etabId, role, platsMaison, onCree, onClose }) {
  const ouvert = useOuvert();
  const [titre, setTitre] = React.useState('');
  const [source, setSource] = React.useState('cartes');
  const [sources, setSources] = React.useState({ etat: 'chargement' });
  const [choix, setChoix] = React.useState(() => new Set());
  const [enCours, setEnCours] = React.useState(false);
  React.useEffect(() => {
    let vivant = true;
    service.lireSourcesCartes(etabId).then((r) => {
      if (!vivant) return;
      if (r.erreur) { setSources({ etat: 'erreur' }); return; }
      const visibles = r.cartes.filter((c) => c.masquee !== true || role === 'consultant');
      setSources({ etat: 'pret', ...r, cartes: visibles });
      setChoix(new Set(visibles.filter((c) => c.genre !== 'boissons').slice(0, 1).map((c) => c.id)));
    });
    return () => { vivant = false; };
  }, [etabId, role]);
  const basculer = (id) => setChoix((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ok = titre.trim() && titre.length <= 120 && (source === 'vide' || (sources.etat === 'pret' && choix.size > 0));
  const creer = async () => {
    if (!ok || enCours) return;
    setEnCours(true);
    const ordre = sources.etat === 'pret' ? sources.cartes.filter((c) => choix.has(c.id)).map((c) => c.id) : [];
    const contenu = source === 'vide'
      // titre-libre : nom du premier volet, lu par le client.
      ? { volets: [{ id: idNeuf(), titre: 'La carte', du: null, au: null, rubriques: [] }] }
      : contenuDepuisCartes({ cartes: sources.cartes, carteIds: ordre, plats: platsMaison, cartePlats: sources.cartePlats, formats: sources.formats, role });
    const r = await service.creerVersion({ etabId, titre: titre.trim(), contenu });
    if (r.erreur) {
      notify(service.messageErreur(r.erreur, 'La version n’a pas été créée. Réessayez dans un instant.'), 'error');
      if (ouvert.current) setEnCours(false);
      return;
    }
    notify('Votre brouillon a été créé.', 'success');
    onCree(r.id, ouvert.current);
    if (ouvert.current) onClose();
  };
  return (
    <Fenetre id="carte-digitale-creer" titre="Nouvelle version" sousTitre="Brouillon invisible pour les clients avant la publication." largeur={500} onClose={onClose}
      pied={<Pied enCours={enCours} onClose={onClose} libelle="Créer le brouillon" desactive={!ok} valider={creer} />}>
      <div style={fen.colonne}>
        <Champ label="Titre de la version"><input style={fst.champ} value={titre} maxLength={120} placeholder="Carte d’hiver" onChange={(e) => setTitre(e.target.value)} data-no-translate="" /></Champ>
        <Choix nom="Départ" valeur={source} onChange={setSource} options={[
          { v: 'cartes', label: 'Depuis des cartes de la maison', detail: 'Un volet par carte, une rubrique par catégorie.' },
          { v: 'vide', label: 'Carte vide', detail: 'Un volet à remplir de plats et d’articles.' },
        ]} />
        {source === 'cartes' && sources.etat === 'chargement' && <p className="phrase" style={{ paddingBlock: 0 }}>Nous chargeons les cartes…</p>}
        {source === 'cartes' && sources.etat === 'erreur' && <Erreur>Nous n’avons pas pu récupérer les cartes. Fermez et rouvrez la fenêtre.</Erreur>}
        {source === 'cartes' && sources.etat === 'pret' && (
          <div style={fst.section}>
            <span style={fst.label}>Cartes à reprendre</span>
            {sources.cartes.length === 0 && <p className="phrase" style={{ paddingBlock: 0 }}>Vous n’avez pas encore de carte pour cet établissement.</p>}
            <div className="cases">
              {sources.cartes.map((c) => (
                <label key={c.id}>
                  <input type="checkbox" checked={choix.has(c.id)} onChange={() => basculer(c.id)} />
                  <span><span data-no-translate="">{c.nom}</span>{c.genre === 'boissons' && <span className="cases-aide">Boissons</span>}</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
    </Fenetre>
  );
}

// ── Suggestion du moment ────────────────────────────────────────────────────
export function FenetreSuggestion({ etabId, suggestion, onFait, onClose }) {
  const ouvert = useOuvert();
  const s0 = suggestion || {};
  const [titre, setTitre] = React.useState(s0.titre || '');
  const [description, setDescription] = React.useState(s0.description || '');
  const [prix, setPrix] = React.useState(s0.prix_chf != null ? String(s0.prix_chf).replace('.', ',') : '');
  const [du, setDu] = React.useState(s0.du || zurichToday());
  const [au, setAu] = React.useState(s0.au || zurichAjouterJours(zurichToday(), 6));
  const [enCours, setEnCours] = React.useState(false);
  const prixLu = prix.trim() ? arrondiChf(prix) : null;
  const jours = jourValide(du) && jourValide(au) ? (Date.parse(`${au}T12:00:00Z`) - Date.parse(`${du}T12:00:00Z`)) / 86400000 : -1;
  const erreur = !titre.trim() ? 'Donnez un titre.'
    : description.length > 400 ? 'Raccourcissez votre description à 400 caractères maximum.'
      : prix.trim() && !(prixLu > 0 && chfValide(prixLu)) ? 'Saisissez un prix positif.'
        : jours < 0 ? 'La date de fin précède la date de début.'
          : jours > 30 ? 'Une suggestion dure 31 jours au plus, premier et dernier jour compris.' : null;
  const ecrire = async (fn, fait) => {
    if (enCours) return;
    setEnCours(true);
    const r = await fn();
    if (r.erreur) {
      notify(service.messageErreur(r.erreur), 'error');
      if (ouvert.current) setEnCours(false);
      return;
    }
    notify(fait, 'success');
    onFait();
    if (ouvert.current) onClose();
  };
  const enregistrer = () => !erreur && ecrire(() => service.enregistrerSuggestion(etabId, {
    id: s0.id, titre: titre.trim(), description: description.trim() || null, prix_chf: prixLu, plat_id: s0.plat_id ?? null, du, au, ordre: s0.ordre ?? 0,
  }), 'La suggestion a été enregistrée.');
  return (
    <Fenetre id="carte-digitale-suggestion" titre={s0.id ? 'Suggestion du moment' : 'Nouvelle suggestion'} sousTitre="En tête de la carte, entre deux jours, sans republier." onClose={onClose}
      pied={<Pied enCours={enCours} onClose={onClose} libelle="Enregistrer" desactive={Boolean(erreur)} valider={enregistrer}
        danger={s0.id ? <Retirer disabled={enCours} onClick={() => ecrire(() => service.supprimerSuggestion(s0.id), 'La suggestion a été retirée.')}>Retirer</Retirer> : null} />}>
      <div style={fen.colonne}>
        <Champ label="Titre"><input style={fst.champ} value={titre} maxLength={120} onChange={(e) => setTitre(e.target.value)} data-no-translate="" /></Champ>
        <Champ label="Description"><textarea style={{ ...fst.champ, minHeight: 64, resize: 'vertical' }} value={description} maxLength={400} onChange={(e) => setDescription(e.target.value)} data-no-translate="" /></Champ>
        <Champ label="Prix en CHF" aide="Laissez ce champ vide pour proposer une suggestion sans prix."><input style={{ ...fst.champ, maxWidth: 160 }} inputMode="decimal" value={prix} onChange={(e) => setPrix(e.target.value)} data-no-translate="" /></Champ>
        <div className="cd-deux">
          <Champ label="Du"><input type="date" style={fst.champ} value={du} onChange={(e) => setDu(e.target.value)} /></Champ>
          <Champ label="Au"><input type="date" style={fst.champ} value={au} onChange={(e) => setAu(e.target.value)} /></Champ>
        </div>
        {erreur && titre && <Erreur>{erreur}</Erreur>}
      </div>
    </Fenetre>
  );
}

// ── État du jour d'un article ───────────────────────────────────────────────
export function FenetreEtat({ etabId, article, etat, caisse, jour, onFait, onClose }) {
  const ouvert = useOuvert();
  const [enCours, setEnCours] = React.useState(false);
  const epuise = Boolean(etat?.epuise_le) && String(etat.epuise_le).slice(0, 10) === jour;
  const masque = etat?.masque === true;
  const actuel = masque ? 'masque' : epuise ? 'epuise' : 'vente';
  const poser = async (choix) => {
    if (enCours || choix === actuel) { if (choix === actuel) onClose(); return; }
    setEnCours(true);
    const r = await service.poserEtat({ etabId, articleId: article.id, platId: article.plat_id, epuise: choix === 'epuise', masque: choix === 'masque' });
    if (r.erreur) {
      notify(service.messageErreur(r.erreur, 'L’état n’a pas été posé. Réessayez dans un instant.'), 'error');
      if (ouvert.current) setEnCours(false);
      return;
    }
    notify(choix === 'epuise' ? 'Épuisé pour aujourd’hui.' : choix === 'masque' ? 'Retiré de la carte.' : 'De nouveau sur la carte.', 'success');
    onFait();
    if (ouvert.current) onClose();
  };
  const choix = [
    { v: 'vente', titre: 'Sur la carte', detail: 'Vos clients voient le plat comme d’habitude.' },
    { v: 'epuise', titre: 'Épuisé pour aujourd\'hui', detail: 'Le plat sera marqué « Épuisé » jusqu’à minuit, puis remis en vente automatiquement.' },
    { v: 'masque', titre: 'Retiré de la carte', detail: 'Caché jusqu’à ce que vous le remettiez.' },
  ];
  return (
    <Fenetre id="carte-digitale-etat" brut titre={article.nom} onClose={onClose}
      pied={<Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>}>
      {caisse && <Encadre ton="alerte">{caisse}</Encadre>}
      <div className="fenetre-bandes">
        <div className="bandes">
          {choix.map((c) => (
            <button key={c.v} type="button" className="rangee" onClick={() => poser(c.v)} aria-pressed={actuel === c.v}>
              <span className="rangee-corps">
                <span className="rangee-titre">{c.titre}</span>
                <span className="rangee-detail">{c.detail}</span>
              </span>
              {actuel === c.v && <span className="rangee-droite"><Check size={20} strokeWidth={2.25} aria-hidden="true" /></span>}
            </button>
          ))}
        </div>
      </div>
    </Fenetre>
  );
}

export { nouvelArticle };
