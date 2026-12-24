import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { envoyerCommande, idAppareil, lireCarte } from './api.js';
import { MESSAGES_COMMANDE } from './messages.js';
import {
  LIMITES, ajouter, chargeLignes, cleArticle, libellePlage, lignesPanier, nbArticles, nettoyerPanier, peutAjouter,
  quantiteDe, retirer, totalPanier, verifierEnvoi,
} from './regles.js';
import { jetonDepuisRecherche, libelleTable } from '../modules/recettes/carteGraphique/zones.js';
import { Champ, Coche, EnTete, Pas, montrerMot, refuse } from '../publique/pieces.jsx';
import './commande.css';

// ─────────────────────────────────────────────────────────────────────────────
// Commande de boissons par QR, vue par le client (lot L3, 22.11.2026).
//
// Un QR fixe par établissement mène ici : /commande/<adresse>. Le client
// choisit dans la carte ouverte au QR, donne sa table (ou « au bar ») et son
// prénom, puis envoie. La commande arrive en caisse « à valider » : l'équipe
// la confirme au bar, où une pièce d'identité peut être demandée pour
// l'alcool. Le paiement se fait à table ou au comptoir, jamais ici.
//
// Pensée pour le téléphone. Apparence de l'app, en bandeaux, par la feuille
// commune des pages publiques (src/publique/).
// Thème : celui du téléphone, ou ?theme=dark | light.
// Le panier tient sur le téléphone le temps de l'onglet (sessionStorage).
//
// Lot 2 de la carte par QR : venue de la carte d'une table (?t=<jeton>), la
// page connaît la table et ne la demande pas. Le jeton reste dans l'adresse,
// jamais dans le stockage du téléphone. Un jeton que la base ne reconnaît
// plus (QR changé) : la page redemande la table, comme avant.
// ─────────────────────────────────────────────────────────────────────────────

const FINE = ' ';
const MESSAGES = MESSAGES_COMMANDE;
// Le champ qu'un refus concerne : sa phrase s'écrit sous lui.
const CHAMP_REFUSE = { table: 'cq-table', prenom: 'cq-prenom' };

const chf = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);
const articles = (n) => `${n} article${n > 1 ? 's' : ''}`;

function lireParametres() {
  const q = new URLSearchParams(window.location.search);
  const chemin = window.location.pathname.match(/\/commande\/([a-z0-9-]+)\/?$/i);
  const prefere = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = q.get('theme') === 'dark' || q.get('theme') === 'light' ? q.get('theme') : (prefere ? 'dark' : 'light');
  return { slug: (chemin?.[1] || '').toLowerCase(), theme, jeton: jetonDepuisRecherche(window.location.search) };
}

function lirePanierGarde(slug) {
  try {
    const brut = JSON.parse(window.sessionStorage.getItem(`sc_commande_panier:${slug}`) || '{}');
    return brut && typeof brut === 'object' ? brut : {};
  } catch {
    return {};
  }
}

function garderPanier(slug, panier) {
  try { window.sessionStorage.setItem(`sc_commande_panier:${slug}`, JSON.stringify(panier)); } catch { /* stockage plein ou refusé */ }
}

export default function CommandeQr() {
  const parametres = useMemo(lireParametres, []);
  const { slug, theme } = parametres;
  const [carte, setCarte] = useState(null);
  const [etat, setEtat] = useState('chargement'); // chargement | pret | ferme | introuvable | erreur
  const [etape, setEtape] = useState('carte'); // carte | panier | envoye
  const [panier, setPanier] = useState(() => lirePanierGarde(slug));
  const [auBar, setAuBar] = useState(false);
  const [table, setTable] = useState('');
  const [jeton, setJeton] = useState(parametres.jeton);
  const [prenom, setPrenom] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState(null);
  const [fautif, setFautif] = useState(null); // id du champ que l'erreur concerne
  const [resultat, setResultat] = useState(null);
  const [categorie, setCategorie] = useState(null);
  const sections = useRef({});
  const bande = useRef(null);
  const cible = useRef(0); // jusqu'à quand la catégorie touchée tient, le temps du défilement
  const appareil = useMemo(idAppareil, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { garderPanier(slug, panier); }, [slug, panier]);

  const charger = useCallback(async () => {
    if (!slug) { setEtat('introuvable'); return null; }
    const c = await lireCarte(slug, jeton);
    if (c?.erreur === 'introuvable') { setEtat('introuvable'); return null; }
    if (!c || c.erreur) { setEtat('erreur'); return null; }
    if (jeton && !c.table) setJeton('');
    setCarte(c);
    setEtat(c.ouvert ? 'pret' : 'ferme');
    setPanier((p) => nettoyerPanier(p, c.produits));
    setCategorie((x) => x || c.categories?.[0]?.id || null);
    return c;
  }, [slug, jeton]);

  // Premier chargement seulement : quitter le jeton ne relit pas la carte.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { charger(); }, [slug]);

  const tableConnue = Boolean(jeton && carte?.table);

  const produits = useMemo(() => carte?.produits || [], [carte]);
  const lignes = useMemo(() => lignesPanier(panier, produits), [panier, produits]);
  const total = useMemo(() => totalPanier(panier, produits), [panier, produits]);
  const nb = nbArticles(panier);
  const parCategorie = useMemo(() => {
    const m = new Map();
    produits.forEach((p) => {
      if (!m.has(p.categorie_id)) m.set(p.categorie_id, []);
      m.get(p.categorie_id).push(p);
    });
    return m;
  }, [produits]);

  // Le mot souligné suit la lecture : la dernière catégorie passée en haut.
  const categories = carte?.categories;
  useEffect(() => {
    if (etat !== 'pret' || etape !== 'carte') return undefined;
    let image = 0;
    const lire = () => {
      image = 0;
      if (Date.now() < cible.current) return;
      const vues = (categories || []).filter((c) => sections.current[c.id]);
      const enFin = window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const lue = enFin ? vues.at(-1) : vues.filter((c) => sections.current[c.id].getBoundingClientRect().top <= 90).at(-1) || vues[0];
      if (lue) setCategorie(lue.id);
    };
    const suivre = () => { if (!image) image = requestAnimationFrame(lire); };
    window.addEventListener('scroll', suivre, { passive: true });
    return () => { window.removeEventListener('scroll', suivre); cancelAnimationFrame(image); };
  }, [etat, etape, categories]);

  useEffect(() => { montrerMot(bande.current); }, [categorie, etape]);

  function allerA(id) {
    cible.current = Date.now() + 900;
    setCategorie(id);
    const el = sections.current[id];
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Un champ refusé dit ce qui manque et prend la main ; il se tait dès qu'on le corrige.
  function refuser(code) {
    const id = CHAMP_REFUSE[code] || null;
    setErreur(MESSAGES[code] || MESSAGES.reseau);
    setFautif(id && document.getElementById(id) ? id : null);
    const el = id && document.getElementById(id);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'center' });
  }
  function corrige(id) {
    if (fautif !== id) return;
    setFautif(null);
    setErreur(null);
  }

  async function envoyer() {
    if (envoi) return;
    const manque = verifierEnvoi({ panier, produits, prenom, auBar, table, tableConnue });
    if (manque) { refuser(manque); return; }
    setErreur(null);
    setFautif(null);
    setEnvoi(true);
    try {
      const r = await envoyerCommande({
        slug, table, auBar, prenom, lignes: chargeLignes(panier), appareil, jeton: tableConnue ? jeton : '',
      });
      if (r?.ok) {
        const pour = tableConnue ? carte.table : (auBar ? null : table.trim());
        setResultat({ total: r.total, articles: r.articles, prenom: prenom.trim(), table: pour });
        setPanier({});
        setEtape('envoye');
        window.scrollTo({ top: 0 });
        return;
      }
      const code = r?.erreur || 'reseau';
      if (code === 'table' && tableConnue) {
        setJeton('');
        setAuBar(false);
        setErreur(MESSAGES.tableQr);
        return;
      }
      if (code === 'rupture' || code === 'produit' || code === 'format' || code === 'ferme') {
        const c = await charger();
        if (code === 'ferme' || (c && !c.ouvert)) { setEtape('carte'); return; }
      }
      refuser(code);
    } finally {
      setEnvoi(false);
    }
  }

  const refusDe = (id) => (fautif === id ? erreur : null);
  const versCarte = () => { setEtape('carte'); setErreur(null); setFautif(null); };

  return (
    <div className="pub" data-theme={theme}>
      <main>
        <EnTete
          nom={carte?.etablissement}
          titre={etat === 'chargement' ? null : 'Commande en ligne'}
          sous="Commander depuis votre place"
        />

        {etat === 'chargement' && (
          <div className="pub-liste" aria-busy="true" aria-label="Nous chargeons la carte…">
            {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="pub-ligne"><div className="pub-attente cq-attente" style={{ animationDelay: `${i * 60}ms` }} /></div>)}
          </div>
        )}

        {etat === 'introuvable' && <p className="pub-bande pub-phrase pub-entre">{MESSAGES.introuvable}</p>}

        {etat === 'erreur' && (
          <div className="pub-bande pub-entre">
            <p className="pub-phrase">Nous n’arrivons pas à afficher la carte. Vérifiez votre connexion.</p>
            <div className="pub-gestes">
              <button type="button" className="pub-plein" onClick={() => { setEtat('chargement'); charger(); }}>Réessayer</button>
            </div>
          </div>
        )}

        {etat === 'ferme' && (
          <div className="pub-bande pub-entre">
            <h2 className="pub-titre">Vous ne pouvez pas commander en ligne pour le moment.</h2>
            {(carte?.plages || []).length > 0 && (
              <>
                <p className="pub-phrase">Vous pouvez commander chaque jour aux horaires suivants.</p>
                <ul className="cq-plages">
                  {carte.plages.map((p) => <li key={`${p.de}-${p.a}`}>{libellePlage(p)}</li>)}
                </ul>
              </>
            )}
            <p className="pub-phrase">Notre équipe prendra volontiers votre commande.</p>
          </div>
        )}

        {etat === 'pret' && etape === 'carte' && (
          <div className="pub-etape">
            {(carte.categories || []).length > 1 && (
              <nav className="cq-onglets" aria-label="Catégories">
                <div className="pub-mots pub-mots--glisse" ref={bande}>
                  {carte.categories.map((c) => (
                    <button key={c.id} type="button" className="pub-mot" aria-current={categorie === c.id ? 'true' : undefined} onClick={() => allerA(c.id)}>
                      {c.nom}
                    </button>
                  ))}
                </div>
              </nav>
            )}
            {produits.length === 0 && (
              <p className="pub-bande pub-phrase pub-entre">Nous ne proposons pas de boissons en ligne pour le moment. Notre équipe prendra volontiers votre commande.</p>
            )}
            {(carte.categories || []).map((c) => {
              const liste = parCategorie.get(c.id) || [];
              if (!liste.length) return null;
              return (
                <section key={c.id} className="cq-section pub-entre" ref={(el) => { sections.current[c.id] = el; }} aria-labelledby={`cq-cat-${c.id}`}>
                  <h2 id={`cq-cat-${c.id}`} className="pub-rang pub-titre cq-cat">{c.nom}</h2>
                  <ul className="pub-liste">
                    {liste.map((p) => {
                      const formats = Array.isArray(p.formats) ? p.formats : [];
                      // Sans format, ou un seul format : une ligne, comme avant.
                      if (formats.length <= 1) {
                        const f = formats[0] || null;
                        const cle = cleArticle(p.id, f?.id);
                        return (
                          <LigneProduit
                            key={cle}
                            produit={f ? { ...p, prix: f.prix } : p}
                            detail={f?.libelle || null}
                            quantite={quantiteDe(panier, cle)}
                            peutPlus={peutAjouter(panier, cle)}
                            onPlus={() => setPanier((x) => ajouter(x, cle))}
                            onMoins={() => setPanier((x) => retirer(x, cle))}
                          />
                        );
                      }
                      // Plusieurs formats : le nom, puis une ligne par format.
                      return (
                        <li key={p.id} className="cq-groupe" data-formats="">
                          <div className="cq-groupe-tete">
                            {p.photo ? <img className="cq-photo" src={p.photo} alt="" loading="lazy" /> : null}
                            <span className="pub-ligne-titre">{p.nom}</span>
                          </div>
                          <ul>
                            {formats.map((f) => {
                              const cle = cleArticle(p.id, f.id);
                              return (
                                <LigneProduit
                                  key={cle}
                                  produit={{ id: cle, nom: f.libelle, prix: f.prix }}
                                  nomAccessible={`${p.nom}, ${f.libelle}`}
                                  quantite={quantiteDe(panier, cle)}
                                  peutPlus={peutAjouter(panier, cle)}
                                  onPlus={() => setPanier((x) => ajouter(x, cle))}
                                  onMoins={() => setPanier((x) => retirer(x, cle))}
                                />
                              );
                            })}
                          </ul>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
            {nb > 0 && (
              <div className="pub-barre pub-barre--monte">
                <p className="pub-barre-texte"><strong>{chf(total)} CHF</strong>{articles(nb)}</p>
                <button type="button" className="pub-plein" onClick={() => { setEtape('panier'); setErreur(null); setFautif(null); window.scrollTo({ top: 0 }); }}>Voir le panier</button>
              </div>
            )}
          </div>
        )}

        {etat === 'pret' && etape === 'panier' && (
          <div className="pub-entre">
            <div className="pub-rang">
              <button type="button" className="pub-texte" onClick={versCarte}>
                <ArrowLeft size={18} strokeWidth={2} aria-hidden="true" />Retour à la carte
              </button>
              <h2 className="pub-titre cq-panier-titre">Votre commande</h2>
            </div>
            {lignes.length === 0 ? <p className="pub-bande pub-phrase">{MESSAGES.vide}</p> : (
              <>
                <ul className="pub-liste">
                  {lignes.map((l) => (
                    <LigneProduit
                      key={l.id}
                      produit={l}
                      quantite={l.quantite}
                      peutPlus={peutAjouter(panier, l.id)}
                      onPlus={() => setPanier((x) => ajouter(x, l.id))}
                      onMoins={() => setPanier((x) => retirer(x, l.id))}
                      sousTotal
                    />
                  ))}
                </ul>
                <div className="pub-bande pub-bande--ciel cq-total">
                  <span>Total</span>
                  <strong>{chf(total)} CHF</strong>
                </div>
              </>
            )}

            <section className="pub-bande" aria-labelledby="cq-ou-titre">
              <h2 id="cq-ou-titre" className="pub-titre">{tableConnue ? libelleTable(carte.table) : <>Où êtes-vous{FINE}?</>}</h2>
              {!tableConnue && (
                <div className="pub-touches cq-ou" style={{ '--n': 2 }} role="group" aria-label="Où êtes-vous ?">
                  <button type="button" className="pub-touche" aria-pressed={!auBar} onClick={() => { setAuBar(false); corrige('cq-table'); }}>À une table</button>
                  <button type="button" className="pub-touche" aria-pressed={auBar} onClick={() => { setAuBar(true); corrige('cq-table'); }}>Au bar</button>
                </div>
              )}
              <div className="pub-champs">
                {!tableConnue && !auBar && (
                  <Champ id="cq-table" libelle="Numéro de la table" erreur={refusDe('cq-table')}>
                    <input
                      id="cq-table"
                      className="pub-champ"
                      value={table}
                      onChange={(e) => { setTable(e.target.value); corrige('cq-table'); }}
                      maxLength={LIMITES.table}
                      autoComplete="off"
                      enterKeyHint="next"
                      placeholder="Le numéro est inscrit sur votre table."
                      {...refuse('cq-table', refusDe('cq-table'))}
                    />
                  </Champ>
                )}
                <Champ id="cq-prenom" libelle="Votre prénom" erreur={refusDe('cq-prenom')}>
                  <input
                    id="cq-prenom"
                    className="pub-champ"
                    value={prenom}
                    onChange={(e) => { setPrenom(e.target.value); corrige('cq-prenom'); }}
                    maxLength={LIMITES.prenom}
                    autoComplete="given-name"
                    enterKeyHint="send"
                    placeholder="Comment pouvons-nous vous retrouver ?"
                    {...refuse('cq-prenom', refusDe('cq-prenom'))}
                  />
                </Champ>
              </div>
            </section>

            <section className="pub-bande pub-bande--doux" aria-label="Avant d’envoyer votre commande">
              <p>Le bar confirmera votre commande avant de la préparer. Pour l’alcool, une pièce d’identité pourra vous être demandée.</p>
              <p className="cq-payer">Vous pourrez régler à table ou au comptoir, comme d’habitude.</p>
              {erreur && !fautif && <p key={erreur} className="pub-refus pub-entre" role="alert">{erreur}</p>}
              <div className="pub-gestes">
                <button type="button" className="pub-plein" onClick={envoyer} disabled={envoi || lignes.length === 0}>
                  {envoi && <span className="pub-roue" aria-hidden="true" />}
                  {envoi ? 'Envoi en cours' : 'Envoyer la commande'}
                </button>
              </div>
            </section>
          </div>
        )}

        {etape === 'envoye' && resultat && (
          <section className="pub-bande pub-entre" aria-live="polite">
            <div className="pub-envoye"><Coche /><h2>Commande envoyée</h2></div>
            <p>
              Merci {resultat.prenom}. Notre équipe confirmera votre commande au bar
              {resultat.table ? ` pour la table ${resultat.table}` : ''}.
            </p>
            <p className="pub-phrase">{articles(resultat.articles)}, vous pouvez régler les {chf(resultat.total)} CHF à table ou au comptoir.</p>
            <div className="pub-gestes">
              <button type="button" className="pub-texte" onClick={() => { setEtape('carte'); setResultat(null); charger(); }}>Commander autre chose</button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

// detail : le format d'un produit vendu dans un seul format (« 75 cl »), dit
// devant son prix. Sous le nom de sa boisson, un format est lui-même une ligne.
function LigneProduit({ produit, quantite, peutPlus, onPlus, onMoins, sousTotal = false, detail = null, nomAccessible = null }) {
  const prix = Number(produit.prix) || 0;
  const nomLu = nomAccessible || produit.nom;
  return (
    <li className="pub-ligne" data-choisi={quantite > 0 ? '1' : undefined}>
      {produit.photo ? <img className="cq-photo" src={produit.photo} alt="" loading="lazy" /> : null}
      <div className="pub-ligne-corps">
        <span className="pub-ligne-titre">{produit.nom}</span>
        <span className="pub-ligne-detail">
          {detail ? `${detail}, ` : ''}
          {sousTotal && quantite > 1 ? `${quantite} × ${chf(prix)} = ${chf(prix * quantite)} CHF` : `${chf(prix)} CHF`}
        </span>
      </div>
      <Pas n={quantite} plein={!peutPlus} onMoins={onMoins} onPlus={onPlus} moins={`Retirer ${nomLu}`} plus={`Ajouter ${nomLu}`} />
    </li>
  );
}
