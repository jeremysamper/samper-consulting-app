import React from 'react';
import { Fenetre, st as fst } from '../../../components/ui/Fenetres.jsx';
import { vueDuJour } from '../../../carteDigitale/vueDuJour.js';
import { zurichToday } from '../../../utils/zurichTime.js';
import { pageDeVue } from '../../../carteDigitale/pageCarte.js';
import { lireApparenceMaison } from '../../../qr/liensQrService.js';

// ─────────────────────────────────────────────────────────────────────────────
// Aperçu de la carte digitale (C-16) : ce qu'un client voit tel jour. Depuis
// le lot 3 (D-8), la page publique elle-même (ApercuPage, pageDeVue) ;
// ApercuTelephone garde le dessin neutre du lot 2, rendu depuis vueDuJour. Les données des clients (noms des plats, descriptions) ne passent
// pas au traducteur de l'interface (data-no-translate) : le lot 3 aura ses
// propres langues.
// ─────────────────────────────────────────────────────────────────────────────

export function ApercuTelephone({ vue }) {
  if (!vue) return <div style={sa.vide}>Aucune carte à montrer ce jour-là.</div>;
  const rien = !vue.suggestions.length && !vue.volets.length;
  return (
    <div style={sa.telephone} data-apercu-carte="">
      <div style={sa.tete} data-no-translate="">{vue.titre}</div>
      {rien && <div style={sa.vide}>Rien à montrer ce jour-là : tout est masqué ou hors de ses dates.</div>}
      {vue.suggestions.length > 0 && (
        <section style={sa.suggestions}>
          <div style={sa.rubrique}>Suggestions du moment</div>
          {vue.suggestions.map((s) => (
            <div key={s.id} style={sa.article}>
              <div style={sa.ligneNom}>
                <span style={sa.nom} data-no-translate="">{s.titre}</span>
                {s.prix && <span style={sa.prix} data-no-translate="">{s.prix.texte}</span>}
              </div>
              {s.description && <div style={sa.description} data-no-translate="">{s.description}</div>}
              {s.epuise && <span style={sa.epuise}>Épuisé</span>}
            </div>
          ))}
        </section>
      )}
      {vue.volets.map((v) => (
        <section key={v.id} style={sa.volet}>
          <div style={sa.voletTitre} data-no-translate="">{v.titre}</div>
          {v.rubriques.map((r) => (
            <div key={r.id} style={sa.blocRubrique}>
              <div style={sa.rubrique} data-no-translate="">{r.titre}</div>
              {r.articles.map((a) => (
                <div key={a.id} style={{ ...sa.article, ...(a.epuise ? sa.articleEpuise : null) }}>
                  {a.photo && <img src={a.photo} alt="" style={sa.photo} loading="lazy" />}
                  <div style={sa.ligneNom}>
                    <span style={sa.nom} data-no-translate="">{a.nom}</span>
                    {a.prix.length === 1 && !a.prix[0].libelle && <span style={sa.prix} data-no-translate="">{a.prix[0].texte}</span>}
                  </div>
                  {(a.prix.length > 1 || (a.prix.length === 1 && a.prix[0].libelle)) && (
                    <div style={sa.formats} data-no-translate="">
                      {a.prix.map((p, i) => <span key={i}>{p.libelle ? `${p.libelle} ` : ''}{p.texte}</span>)}
                    </div>
                  )}
                  {a.description && <div style={sa.description} data-no-translate="">{a.description}</div>}
                  <div style={sa.marques}>
                    {a.epuise && <span style={sa.epuise}>Épuisé</span>}
                    {a.enAvant && <span style={sa.marque}>Suggestion du chef</span>}
                    {a.regimes.map((x) => <span key={x.id} style={sa.marque}>{x.libelle}</span>)}
                  </div>
                  {a.allergenes.texte && <div style={sa.allergenes}>{a.allergenes.texte}</div>}
                </div>
              ))}
            </div>
          ))}
        </section>
      ))}
      <div style={sa.pied}>Prix en CHF. Pour toute allergie ou intolérance, adressez-vous à notre équipe avant de commander.</div>
    </div>
  );
}

// La page publique rendue par pageDeVue dans un cadre isolé : sandbox sans
// allow-scripts (la page n'a aucun script), même origine gardée pour que ses
// polices se chargent. Ni réservation ni site au pied : un toucher dans
// l'aperçu ne mène nulle part et ne compte aucun passage.
export function ApercuPage({ vue, jour, apparence }) {
  const html = React.useMemo(() => {
    if (!vue) return null;
    try {
      return pageDeVue(vue, { jour, espace: '', maison: { nom: apparence?.nom || '' }, identite: apparence?.identite || null });
    } catch {
      return null;
    }
  }, [vue, jour, apparence]);
  if (!html) return <div style={sa.vide}>Aucune carte à montrer ce jour-là.</div>;
  return <iframe title="Aperçu de la page de la carte" srcDoc={html} sandbox="allow-same-origin" style={sa.cadre} data-apercu-carte="" data-no-translate="" />;
}

// Fenêtre d'aperçu : choix du jour (un volet daté n'apparaît qu'entre ses dates).
export default function ApercuCarte({ etabId, version, etats, disponibilites, suggestions, allergenes, onClose }) {
  const [jour, setJour] = React.useState(() => zurichToday());
  const [apparence, setApparence] = React.useState(null);
  React.useEffect(() => {
    let vivant = true;
    lireApparenceMaison(etabId).then((r) => { if (vivant && !r?.erreur) setApparence(r); });
    return () => { vivant = false; };
  }, [etabId]);
  const vue = React.useMemo(
    () => vueDuJour(version, etats, disponibilites, suggestions, allergenes, jour),
    [version, etats, disponibilites, suggestions, allergenes, jour],
  );
  return (
    <Fenetre id="carte-digitale-apercu" titre="Aperçu de la carte" sousTitre="Ce que le client voit sur son téléphone, tel jour." largeur={460} onClose={onClose}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={fst.label}>Jour de l'aperçu</span>
        <input type="date" data-saisie-libre="" value={jour} onChange={(e) => e.target.value && setJour(e.target.value)} style={fst.champ} />
      </label>
      <ApercuPage vue={vue} jour={jour} apparence={apparence} />
    </Fenetre>
  );
}

// Style neutre et provisoire, par les jetons de l'app.
const sa = {
  cadre: { display: 'block', width: 'min(375px, 100%)', height: 'min(640px, 70vh)', margin: '0 auto', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)', borderRadius: 'var(--r-lg)', background: 'var(--surface)' },
  telephone: { width: 'min(375px, 100%)', margin: '0 auto', boxSizing: 'border-box', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)', borderRadius: 'var(--r-lg)', background: 'var(--surface)', padding: '18px 16px', display: 'flex', flexDirection: 'column', gap: 18, fontFamily: 'var(--font)', color: 'var(--text)', minWidth: 0, overflowWrap: 'anywhere' },
  tete: { fontSize: 'var(--t4)', fontWeight: 'var(--g2)', textAlign: 'center' },
  vide: { fontSize: 'var(--t2)', color: 'var(--text2)', textAlign: 'center', padding: '12px 0' },
  suggestions: { display: 'flex', flexDirection: 'column', gap: 10, padding: 12, borderRadius: 'var(--r)', background: 'var(--piste)' },
  volet: { display: 'flex', flexDirection: 'column', gap: 14 },
  voletTitre: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)', paddingBottom: 6 },
  blocRubrique: { display: 'flex', flexDirection: 'column', gap: 10 },
  rubrique: { fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: 'var(--text2)' },
  article: { display: 'flex', flexDirection: 'column', gap: 4 },
  articleEpuise: { opacity: 0.7 },
  photo: { width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 'var(--r)' },
  ligneNom: { display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' },
  nom: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', minWidth: 0 },
  prix: { fontSize: 'var(--t2)', fontFamily: 'var(--font-num)', flexShrink: 0 },
  formats: { display: 'flex', flexWrap: 'wrap', gap: '2px 12px', fontSize: 'var(--t1)', color: 'var(--text2)', fontFamily: 'var(--font-num)' },
  description: { fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.45 },
  marques: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  marque: { fontSize: 'var(--t1)', color: 'var(--text2)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)', borderRadius: 'var(--r-full)', padding: '1px 8px' },
  epuise: { fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--danger-text)', background: 'var(--danger-bg-soft)', borderRadius: 'var(--r-full)', padding: '1px 8px', alignSelf: 'flex-start' },
  allergenes: { fontSize: 'var(--t1)', color: 'var(--text3)' },
  pied: { fontSize: 'var(--t1)', color: 'var(--text3)', textAlign: 'center', lineHeight: 1.45 },
};
