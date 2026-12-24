import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { notify } from '../../components/toast/index.js';
import { Btn, encadreStyle } from '../../components/ui/index.jsx';
import { fen, st as stF } from '../../components/ui/Fenetres.jsx';
import EmpruntPlat from './EmpruntPlat.jsx';
import {
  convives, estVege, etatRubrique, exigeVersionVege, formatChf, formuleChoisie, labelRegime, libelleFenetre,
  lignesLibresRemplies, metaSaison, normaliserChoix, phraseRegle, rubriquesDuChoix, saisonDeDate,
  selectionRubrique, tarif, versionVege,
} from './choixMenu.js';
import { typeMenu } from './typesGroupe.js';

// ─────────────────────────────────────────────────────────────────────────────
// Choix du client : la fiche de choix de la maison, cochée dans l'app.
//
// La date du groupe fixe la saison : on ne voit que les plats servis ce
// jour-là, ceux d'une fenêtre plus courte (« de mai à juin ») sont grisés hors
// de leurs mois. Chaque rubrique applique sa règle (une entrée pour toute la
// table, trois entrées retenues dont une végétarienne, quatre pièces dont une
// chaude...) et dit ce qui manque, sans jamais bloquer l'enregistrement : un
// choix partiel se garde, la fiche et la liste de courses le signalent.
//
// À titre exceptionnel, un plat peut être pris dans un autre menu, avec un
// supplément par personne saisi à la main (voir EmpruntPlat).
//
// Demandes spéciales : des lignes libres, texte et prix tapés à la main, par
// personne ou au total. Elles s'ajoutent au tarif et passent dans le devis.
//
// Écriture : bouton « Enregistrer les choix », désactivé pendant l'envoi ; la
// fiche, elle, se ferme toujours. Si elle a été fermée entre-temps, l'issue
// arrive en toast, au nom du groupe.
// ─────────────────────────────────────────────────────────────────────────────

const enTexte = (v) => (v == null ? '' : String(v));
const entierOuNull = (v) => (v === '' || v == null ? null : Math.max(0, Math.round(Number(v) || 0)));

function brouillonDe(groupe) {
  return {
    choix: normaliserChoix(groupe.choix),
    nbVegetariens: enTexte(groupe.nbVegetariens),
    nbEnfants: enTexte(groupe.nbEnfants),
  };
}

// Lignes d'une rubrique par sous-titre (« Entrées froides », « Canapés »),
// dans l'ordre du menu.
function parRubrique(lignes) {
  const groupes = [];
  (lignes || []).forEach((l) => {
    const titre = l.rubrique || '';
    const dernier = groupes[groupes.length - 1];
    if (dernier && dernier.titre === titre) dernier.lignes.push(l);
    else groupes.push({ titre, lignes: [l] });
  });
  return groupes;
}

export default function ChoixGroupe({
  groupe, menu, complements, menus, canEdit = false, voirPrix = false, onSave,
  // Menu ajusté au devis (menuEffectif) : `menu` est alors le menu vendu,
  // sans ses plats retirés ; le prix est celui du devis.
  ajuste = null,
}) {
  const [brouillon, setBrouillon] = useState(() => brouillonDe(groupe));
  const [modifie, setModifie] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [emprunt, setEmprunt] = useState(null); // id de rubrique
  const ouvertRef = useRef(true);
  const groupeRef = useRef(groupe);
  groupeRef.current = groupe;
  useEffect(() => () => { ouvertRef.current = false; }, []);

  // Une relecture venue d'une autre tablette remplace le brouillon tant
  // qu'on n'a rien modifié ici.
  const empreinte = JSON.stringify([groupe.choix, groupe.nbVegetariens, groupe.nbEnfants]);
  useEffect(() => {
    if (!modifie) setBrouillon(brouillonDe(groupeRef.current));
  }, [empreinte, modifie]);

  const typeGroupe = typeMenu(groupe);
  const rubriques = useMemo(() => rubriquesDuChoix({
    menu, complements, typeGroupe, dateISO: groupe.dateEvenement,
  }), [menu, complements, typeGroupe, groupe.dateEvenement]);

  const choix = brouillon.choix;
  const ctx = convives({
    nbPax: groupe.nbPax,
    nbVegetariens: Number(brouillon.nbVegetariens) || 0,
    nbEnfants: Number(brouillon.nbEnfants) || 0,
  });
  const saison = saisonDeDate(groupe.dateEvenement);
  const conseille = menu?.regles?.aperitifConseille || null;
  const prix = voirPrix && !ajuste ? tarif({ menu, rubriques, choix, menus }) : null;
  const retires = useMemo(() => new Set((ajuste?.retires || []).map((l) => l.id)), [ajuste]);

  // ── Écritures dans le brouillon ──────────────────────────────────────────
  const appliquer = (nouveau) => { setBrouillon((b) => ({ ...b, choix: nouveau })); setModifie(true); };
  const sectionDe = (sid) => choix.sections[sid] || { items: [], vege: null };
  const avecSection = (sid, s) => ({ ...choix, sections: { ...choix.sections, [sid]: s } });

  function basculer(rub, ligne) {
    const s = sectionDe(rub.id);
    if (s.items.some((i) => i.id === ligne.id)) {
      appliquer(avecSection(rub.id, { ...s, items: s.items.filter((i) => i.id !== ligne.id) }));
      return;
    }
    // La limite de la rubrique ne bloque pas : au-delà, son compte passe en
    // rouge (« 3 sur 1 ») et la rubrique n'est pas complète.
    const item = { id: ligne.id, libelle: ligne.libelle, quantite: null };
    appliquer(avecSection(rub.id, { ...s, items: [...s.items, item] }));
  }

  function changerQuantite(rub, ligne, valeur) {
    const q = valeur === '' ? null : Math.max(0, Math.round(Number(valeur) || 0));
    if (ligne.emprunt) {
      appliquer({ ...choix, emprunts: choix.emprunts.map((e) => (e.id === ligne.id ? { ...e, quantite: q } : e)) });
      return;
    }
    const s = sectionDe(rub.id);
    const existe = s.items.some((i) => i.id === ligne.id);
    if (rub.regle.mode === 'quantites') {
      // Une station se retient en saisissant sa quantité, se retire à zéro.
      const items = !q
        ? s.items.filter((i) => i.id !== ligne.id)
        : existe
          ? s.items.map((i) => (i.id === ligne.id ? { ...i, quantite: q } : i))
          : [...s.items, { id: ligne.id, libelle: ligne.libelle, quantite: q }];
      appliquer(avecSection(rub.id, { ...s, items }));
      return;
    }
    appliquer(avecSection(rub.id, { ...s, items: s.items.map((i) => (i.id === ligne.id ? { ...i, quantite: q } : i)) }));
  }

  function choisirFormule(rub, formule) {
    const s = sectionDe(rub.id);
    const formules = { ...choix.formules, [rub.id]: formule.id };
    appliquer({
      ...choix,
      formules,
      sections: formule.aucunChoix ? { ...choix.sections, [rub.id]: { ...s, items: [] } } : choix.sections,
    });
  }

  function choisirVege(rub, ligneId) {
    const s = sectionDe(rub.id);
    const ligne = [...rub.lignes, ...rub.puisees].find((l) => l.id === ligneId);
    appliquer(avecSection(rub.id, { ...s, vege: ligne ? { id: ligne.id, libelle: ligne.libelle } : null }));
  }

  function reprendreConseille(rub) {
    const ids = (conseille?.[saison] || []).filter((id) => rub.lignes.some((l) => l.id === id));
    if (!ids.length) return;
    const formule = conseille?.formule?.[saison];
    appliquer({
      ...avecSection(rub.id, {
        items: ids.map((id) => ({ id, libelle: rub.lignes.find((l) => l.id === id)?.libelle || '', quantite: null })),
        vege: null,
      }),
      formules: formule ? { ...choix.formules, [rub.id]: formule } : choix.formules,
    });
  }

  function ajouterEmprunt(rub, { source, ligne, supplement }) {
    const e = {
      id: `emp-${Date.now()}`,
      section: rub.id,
      source,
      libelle: ligne.libelle,
      platId: ligne.platId || null,
      recetteIds: Array.isArray(ligne.recetteIds) ? ligne.recetteIds : [],
      regime: ligne.regime || '',
      supplement,
      quantite: null,
    };
    appliquer({ ...choix, emprunts: [...choix.emprunts, e] });
    setEmprunt(null);
  }

  const retirerEmprunt = (id) => appliquer({ ...choix, emprunts: choix.emprunts.filter((e) => e.id !== id) });
  const changerSupplement = (id, valeur) => {
    const n = Number(String(valeur).replace(',', '.'));
    appliquer({ ...choix, emprunts: choix.emprunts.map((e) => (e.id === id ? { ...e, supplement: Number.isFinite(n) ? n : 0 } : e)) });
  };

  // ── Demandes spéciales (lignes libres) ───────────────────────────────────
  // Le prix reste le texte tapé pendant la saisie (« 12, » en cours de
  // frappe) ; il est lu par prixLibre au tarif et à l'enregistrement.
  const nouvelleLigneRef = useRef(null);
  function ajouterLigneLibre() {
    const id = `libre-${Date.now()}`;
    nouvelleLigneRef.current = id;
    appliquer({ ...choix, lignesLibres: [...(choix.lignesLibres || []), { id, libelle: '', prix: '', parPersonne: true }] });
  }
  const changerLigneLibre = (id, patch) => appliquer({
    ...choix, lignesLibres: (choix.lignesLibres || []).map((l) => (l.id === id ? { ...l, ...patch } : l)),
  });
  const retirerLigneLibre = (id) => appliquer({
    ...choix, lignesLibres: (choix.lignesLibres || []).filter((l) => l.id !== id),
  });

  function changerConvives(cle, valeur) {
    setBrouillon((b) => ({ ...b, [cle]: valeur.replace(/[^0-9]/g, '').slice(0, 4) }));
    setModifie(true);
  }

  function annulerModifications() {
    setBrouillon(brouillonDe(groupe));
    setModifie(false);
  }

  async function enregistrer() {
    const v = entierOuNull(brouillon.nbVegetariens);
    const e = entierOuNull(brouillon.nbEnfants);
    if ((v || 0) > groupe.nbPax || (e || 0) > groupe.nbPax) {
      notify(`Végétariens et enfants sont comptés parmi les ${groupe.nbPax} convives.`, 'error');
      return;
    }
    setEnCours(true);
    const nom = groupe.nom;
    // Prix des lignes libres lus en nombre, lignes laissées vides écartées.
    const aEnvoyer = { ...normaliserChoix(choix), lignesLibres: lignesLibresRemplies(choix) };
    try {
      const { error } = await onSave(groupe.id, { choix: aEnvoyer, nbVegetariens: v, nbEnfants: e });
      if (!ouvertRef.current) {
        notify(error ? `Nous n’avons pas pu enregistrer le choix de « ${nom} » : ${error}` : `Vos choix pour « ${nom} » ont été enregistrés.`, error ? 'error' : 'success');
        return;
      }
      if (error) { notify(error, 'error'); return; }
      setModifie(false);
      notify('Choix enregistrés. Le groupe repasse « à lire » pour la brigade.', 'success');
    } finally {
      if (ouvertRef.current) setEnCours(false);
    }
  }

  if (!menu) {
    return (
      <div style={st.vide}>
        Touchez « Modifier » pour choisir le menu. Cochez ensuite les choix du client.
      </div>
    );
  }

  const rubEmprunt = emprunt ? rubriques.find((r) => r.id === emprunt) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }} data-brouillon={modifie ? '' : undefined}>
      {/* ── Saison et convives ── */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {saison && (
          <div style={{ ...st.aide, margin: 0 }}>
            <span>Carte de saison</span>&nbsp;: <span>{metaSaison(saison).label}</span>, <span>{metaSaison(saison).detail}</span>
          </div>
        )}
        <div style={st.convives}>
          <span style={{ fontSize: 14, color: 'var(--text)' }}>
            <strong style={{ fontWeight: 'var(--g3)', fontFamily: 'var(--font-num)' }}>{groupe.nbPax}</strong> convives, dont
          </span>
          <label style={st.champConvives}>
            <input
              type="text" inputMode="numeric" value={brouillon.nbVegetariens} disabled={!canEdit}
              onChange={(e) => changerConvives('nbVegetariens', e.target.value)}
              placeholder="0" aria-label="Nombre de végétariens"
              style={{ ...st.champ, width: 64, textAlign: 'center', minHeight: 44 }}
            />
            <span>végétariens</span>
          </label>
          <label style={st.champConvives}>
            <input
              type="text" inputMode="numeric" value={brouillon.nbEnfants} disabled={!canEdit}
              onChange={(e) => changerConvives('nbEnfants', e.target.value)}
              placeholder="0" aria-label="Nombre d’enfants"
              style={{ ...st.champ, width: 64, textAlign: 'center', minHeight: 44 }}
            />
            <span>enfants</span>
          </label>
        </div>
        {ctx.enfants > 0 && (
          <div style={st.aide}>
            <span>Quantités pour les adultes :</span> <span data-no-translate="">{ctx.adultes}</span>. <span>Enfants, avec leur propre menu :</span> <span data-no-translate="">{ctx.enfants}</span>.
          </div>
        )}
      </div>

      {/* ── Rubriques ── */}
      {rubriques.map((rub) => (
        <Rubrique
          key={rub.id}
          rub={rub}
          choix={choix}
          menus={menus}
          ctx={ctx}
          canEdit={canEdit}
          voirPrix={voirPrix}
          retires={retires}
          dateISO={groupe.dateEvenement}
          conseille={rub.id === 'aperitif' && (conseille?.[saison] || []).length ? conseille : null}
          onBasculer={(l) => basculer(rub, l)}
          onQuantite={(l, v) => changerQuantite(rub, l, v)}
          onFormule={(f) => choisirFormule(rub, f)}
          onVege={(id) => choisirVege(rub, id)}
          onConseille={() => reprendreConseille(rub)}
          onEmprunter={() => setEmprunt(rub.id)}
          onRetirerEmprunt={retirerEmprunt}
          onSupplement={changerSupplement}
        />
      ))}

      {/* ── Demandes spéciales ── */}
      {(canEdit || (choix.lignesLibres || []).length > 0) && (
        <section>
          <div style={st.rubriqueTitre}>Demandes spéciales</div>
          <div style={st.regle}>
            Demandes hors menu, avec leur prix.
          </div>
          <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {(choix.lignesLibres || []).map((l) => (
              <div key={l.id} style={st.ligneLibre} data-ligne-libre="">
                <input
                  type="text" value={l.libelle} disabled={!canEdit}
                  autoFocus={nouvelleLigneRef.current === l.id}
                  onChange={(e) => changerLigneLibre(l.id, { libelle: e.target.value })}
                  placeholder="Ex. gâteau d’anniversaire, bouteille de champagne"
                  aria-label="Demande spéciale"
                  style={{ ...st.champ, minHeight: 44, flex: '1 1 220px', minWidth: 0 }}
                />
                {voirPrix && (
                  <span style={st.prixLibre}>
                    <input
                      type="text" inputMode="decimal" value={l.prix ?? ''} disabled={!canEdit}
                      onChange={(e) => changerLigneLibre(l.id, { prix: e.target.value.replace(/[^0-9.,-]/g, '').slice(0, 10) })}
                      placeholder="0" aria-label="Prix en CHF"
                      style={{ ...st.champ, width: 84, minHeight: 44, textAlign: 'right', fontFamily: 'var(--font-num)' }}
                    />
                    <span>CHF</span>
                    <select
                      value={l.parPersonne === false ? 'total' : 'personne'} disabled={!canEdit}
                      onChange={(e) => changerLigneLibre(l.id, { parPersonne: e.target.value === 'personne' })}
                      aria-label="Le prix compte"
                      style={{ ...st.champ, width: 'auto', minHeight: 44 }}
                    >
                      <option value="personne">par personne</option>
                      <option value="total">au total</option>
                    </select>
                  </span>
                )}
                {canEdit && (
                  <Btn variant="danger" onClick={() => retirerLigneLibre(l.id)} aria-label={l.libelle ? `Retirer ${l.libelle}` : 'Retirer la ligne'}>Retirer</Btn>
                )}
              </div>
            ))}
          </div>
          {canEdit && (
            <Btn onClick={ajouterLigneLibre} style={st.lien}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ajouter une ligne</span></Btn>
          )}
        </section>
      )}

      {/* ── Tarif ── */}
      {voirPrix && ajuste && (
        <div>
          <div style={st.rubriqueTitre}>Tarif par personne</div>
          <div style={st.ligneTarif}>
            <span>Prix au devis <span data-no-translate>{ajuste.devisNumero}</span></span>
          </div>
        </div>
      )}
      {prix && prix.lignes.length > 0 && (
        <div>
          <div style={st.rubriqueTitre}>Tarif par personne</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {prix.lignes.map((l, i) => (
              <div key={i} style={st.ligneTarif}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{l.label}</span>
                <span style={st.montant}>{formatChf(l.prix)}</span>
              </div>
            ))}
            <div style={{ ...st.ligneTarif, fontWeight: 'var(--g3)', paddingTop: 6 }}>
              <span>Total par personne</span>
              <span style={st.montant}>{formatChf(prix.parPersonne)}</span>
            </div>
            {prix.stations > 0 && (
              <div style={st.ligneTarif}>
                <span>Stations, au total</span>
                <span style={st.montant}>{formatChf(prix.stations)}</span>
              </div>
            )}
            {prix.forfaits.map((f, i) => (
              <div key={`f${i}`} style={st.ligneTarif}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{f.label}, au total</span>
                <span style={st.montant}>{formatChf(f.prix)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {prix && !prix.lignes.length && prix.forfaits.length > 0 && (
        <div>
          <div style={st.rubriqueTitre}>Demandes spéciales au total</div>
          {prix.forfaits.map((f, i) => (
            <div key={`f${i}`} style={st.ligneTarif}>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{f.label}</span>
              <span style={st.montant}>{formatChf(f.prix)}</span>
            </div>
          ))}
        </div>
      )}

      {canEdit && (
        <div style={st.barreEnregistrer}>
          {modifie && <Btn onClick={annulerModifications} disabled={enCours}>Annuler les modifications</Btn>}
          <Btn variant="primary" onClick={enregistrer} disabled={enCours || !modifie}>
            {enCours ? 'Enregistrement…' : 'Enregistrer les choix'}
          </Btn>
        </div>
      )}

      {rubEmprunt && (
        <EmpruntPlat
          menus={menus}
          exclure={{ typeGroupe, numero: groupe.menuNumero }}
          section={rubEmprunt.id}
          dateISO={groupe.dateEvenement}
          voirPrix={voirPrix}
          onChoisir={(e) => ajouterEmprunt(rubEmprunt, e)}
          onClose={() => setEmprunt(null)}
        />
      )}
    </div>
  );
}

function Rubrique({
  rub, choix, menus, ctx, canEdit, voirPrix, dateISO, conseille, retires,
  onBasculer, onQuantite, onFormule, onVege, onConseille, onEmprunter, onRetirerEmprunt, onSupplement,
}) {
  const r = rub.regle;
  const etat = etatRubrique(rub, choix, menus, ctx);
  const selection = selectionRubrique(rub, choix, menus);
  const retenus = new Set(selection.map((s) => s.cle));
  const formules = Array.isArray(r.formules) ? r.formules : [];
  const formule = formuleChoisie(rub, choix);
  const sansChoix = formule?.aucunChoix;
  const vege = versionVege(rub, choix);
  const seul = selection.filter((s) => !s.horsSaison);
  const besoinVege = r.mode === 'table' && r.versionVege && seul.length === 1 && exigeVersionVege(seul[0].ligne) && ctx.vegetariens > 0;
  const optionsVege = [...rub.lignes, ...rub.puisees].filter((l) => estVege(l));
  const emprunts = selection.filter((s) => s.emprunt);
  const anciens = selection.filter((s) => s.horsSaison);
  const pris = (l) => retenus.has(l.id);
  const quantiteDe = (l) => selection.find((s) => s.cle === l.id)?.quantite ?? '';

  return (
    <section>
      <div style={st.rubriqueEntete}>
        <div style={st.rubriqueTitre}>{rub.label}</div>
        {r.mode !== 'servi' && (
          <span
            style={{ ...st.etat, color: etat.depasse ? 'var(--danger-text)' : etat.complet ? 'var(--success-text)' : 'var(--warning-text)' }}
          >
            {etat.resume}
          </span>
        )}
      </div>
      <div style={st.regle}>{phraseRegle(r)}</div>

      {formules.length > 0 && (
        <div className="mots" style={{ marginTop: 6 }}>
          {formules.map((f) => (
            <button key={f.id} type="button" aria-pressed={formule?.id === f.id} disabled={!canEdit} onClick={() => onFormule(f)}>
              {f.label}{voirPrix && Number(f.prix) > 0 ? `, ${formatChf(f.prix)} par personne` : ''}
            </button>
          ))}
        </div>
      )}

      {conseille && canEdit && !sansChoix && (
        <Btn onClick={onConseille} style={st.lien}>Reprendre l'apéritif conseillé</Btn>
      )}

      {!sansChoix && (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {parRubrique(rub.lignes).map((g) => (
            <div key={g.titre || 'sans-titre'}>
              {g.titre && <div style={st.sousTitre}>{g.titre}</div>}
              {g.lignes.map((l) => (
                <LigneOption
                  key={l.id} ligne={l} mode={r.mode} actif={pris(l)} canEdit={canEdit}
                  quantite={quantiteDe(l)}
                  premiumBloque={formules.length > 0 && formule && !formule.premium && l.premium}
                  onBasculer={() => onBasculer(l)}
                  onQuantite={(v) => onQuantite(l, v)}
                />
              ))}
            </div>
          ))}

          {rub.puisees.length > 0 && r.mode !== 'servi' && (
            <div>
              <div style={st.sousTitre}>Ou une deuxième entrée, la même pour toute la table</div>
              {rub.puisees.map((l) => (
                <LigneOption
                  key={l.id} ligne={l} mode={r.mode} actif={pris(l)} canEdit={canEdit}
                  quantite="" onBasculer={() => onBasculer(l)} onQuantite={() => {}}
                />
              ))}
            </div>
          )}

          {rub.horsFenetre.map((l) => (
            <div key={l.id} style={{ ...st.option, opacity: 0.65 }}>
              <span style={st.caseVide} aria-hidden="true" />
              <span style={{ minWidth: 0 }}>
                <span style={st.libelle}>{l.libelle}</span>
                <span style={st.detail}>{libelleFenetre(l)} : pas servi à cette date</span>
              </span>
            </div>
          ))}

          {emprunts.map((s) => (
            <div key={s.cle} style={{ ...st.option, ...st.optionEmprunt }} data-cadre>
              <span style={{ minWidth: 0, flex: '1 1 auto' }}>
                <span style={st.libelle}>{s.ligne.libelle}</span>
                <span style={st.detail}>
                  Pris dans un autre menu{labelRegime(s.ligne.regime) ? `, ${labelRegime(s.ligne.regime).toLowerCase()}` : ''}
                </span>
              </span>
              {r.mode === 'carte' && (
                <input
                  type="text" inputMode="numeric" value={s.quantite ?? ''} disabled={!canEdit}
                  onChange={(e) => onQuantite(s.ligne, e.target.value)}
                  placeholder="nb" aria-label={`Nombre de ${s.ligne.libelle}`}
                  style={{ ...st.champ, width: 64, minHeight: 44, textAlign: 'center', flexShrink: 0 }}
                />
              )}
              {voirPrix && (
                <label style={st.supplement}>
                  <span>+</span>
                  <input
                    type="text" inputMode="decimal"
                    defaultValue={String((choix.emprunts.find((e) => e.id === s.cle)?.supplement) ?? 0)}
                    disabled={!canEdit}
                    onBlur={(e) => onSupplement(s.cle, e.target.value)}
                    aria-label="Supplément par personne en CHF"
                    style={{ ...st.champ, width: 64, minHeight: 44, textAlign: 'center' }}
                  />
                  <span>CHF / pers.</span>
                </label>
              )}
              {canEdit && (
                <Btn variant="danger" onClick={() => onRetirerEmprunt(s.cle)} aria-label={`Retirer ${s.ligne.libelle}`}>Retirer</Btn>
              )}
            </div>
          ))}

          {anciens.filter((s) => !s.emprunt).map((s) => (
            <div key={s.cle} style={{ ...st.option, ...st.optionAncienne }} data-cadre>
              <span style={{ minWidth: 0, flex: '1 1 auto' }}>
                <span style={st.libelle}>{s.ligne.libelle}</span>
                <span style={st.detail}>
                  {retires?.has(s.ligne.id) ? 'Retiré au devis : à remplacer' : 'Choisi plus tôt, pas servi à cette date : à remplacer'}
                </span>
              </span>
              {canEdit && (
                <Btn variant="danger" onClick={() => onBasculer(s.ligne)}>Retirer</Btn>
              )}
            </div>
          ))}
        </div>
      )}

      {besoinVege && (
        <label style={{ display: 'block', marginTop: 10 }}>
          <span style={st.label}>Version végétarienne pour les {ctx.vegetariens} végétariens</span>
          {optionsVege.length ? (
            <select
              value={vege?.id || ''} disabled={!canEdit}
              onChange={(e) => onVege(e.target.value)}
              style={{ ...st.champ, minHeight: 44 }}
            >
              <option value="">À choisir</option>
              {optionsVege.map((l) => <option key={l.id} value={l.id}>{l.libelle}</option>)}
            </select>
          ) : (
            <span style={st.detail}>Aucune option végétarienne n’est prévue. Vous pouvez la préciser dans les modifications.</span>
          )}
        </label>
      )}

      {canEdit && !sansChoix && (r.mode === 'table' || r.mode === 'carte') && (
        <Btn onClick={onEmprunter} style={st.lien}>Prendre dans un autre menu</Btn>
      )}

      {etat.messages.length > 0 && (
        <div style={{ ...st.messages, ...(etat.depasse ? { color: 'var(--danger-text)' } : null) }}>{etat.messages.join('. ')}.</div>
      )}
      {etat.quantitesASaisir && (
        <div style={st.aide}>
          Quantités par plat non saisies. Convives répartis à parts égales.
        </div>
      )}
    </section>
  );
}

function LigneOption({ ligne, mode, actif, canEdit, quantite, premiumBloque, onBasculer, onQuantite }) {
  const details = [
    labelRegime(ligne.regime).toLowerCase(),
    libelleFenetre(ligne),
    ligne.chaud ? 'chaud' : '',
    ligne.premium ? 'premium' : '',
    ligne.prix || '',
  ].filter(Boolean).join(', ');

  if (mode === 'servi') {
    return (
      <div style={st.option}>
        <span style={{ minWidth: 0 }}>
          <span style={st.libelle}>{ligne.libelle}</span>
          {details && <span style={st.detail}>{details}</span>}
        </span>
      </div>
    );
  }

  if (mode === 'quantites') {
    return (
      <div style={st.option}>
        <span style={{ minWidth: 0, flex: '1 1 auto' }}>
          <span style={st.libelle}>{ligne.libelle}</span>
          {details && <span style={st.detail}>{details}</span>}
        </span>
        <input
          type="text" inputMode="numeric" value={quantite ?? ''} disabled={!canEdit}
          onChange={(e) => onQuantite(e.target.value)}
          placeholder="0" aria-label={`Quantité de ${ligne.libelle}`}
          style={{ ...st.champ, width: 72, minHeight: 44, textAlign: 'center', flexShrink: 0 }}
        />
      </div>
    );
  }

  return (
    <div style={st.option}>
      {/* Case dessinée à 20 px dans une cible de 44 : sur iPad, un tap raté
          passe pour un bug. */}
      <label style={st.cible}>
        <input
          type="checkbox" checked={actif} disabled={!canEdit}
          onChange={onBasculer}
          aria-label={ligne.libelle}
          style={st.case}
        />
      </label>
      <span style={{ minWidth: 0, flex: '1 1 auto', cursor: canEdit ? 'pointer' : 'default' }} onClick={canEdit ? onBasculer : undefined}>
        <span style={st.libelle}>{ligne.libelle}</span>
        {details && <span style={st.detail}>{details}</span>}
        {ligne.note && <span style={st.note}>{ligne.note}</span>}
        {actif && premiumBloque && <span style={{ ...st.detail, color: 'var(--warning-text)' }}>Pièce premium : formule premium nécessaire</span>}
      </span>
      {mode === 'carte' && actif && (
        <input
          type="text" inputMode="numeric" value={quantite ?? ''} disabled={!canEdit}
          onChange={(e) => onQuantite(e.target.value)}
          placeholder="nb" aria-label={`Nombre de ${ligne.libelle}`}
          style={{ ...st.champ, width: 64, minHeight: 44, textAlign: 'center', flexShrink: 0 }}
        />
      )}
    </div>
  );
}
const st = {
  vide: { fontSize: 'var(--t2)', color: 'var(--text2)' },
  convives: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 14px' },
  champConvives: { display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 'var(--t2)', color: 'var(--text)' },
  aide: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45, marginTop: 6 },
  rubriqueEntete: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  rubriqueTitre: { ...fen.rubrique, margin: 0 },
  etat: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)' },
  regle: { fontSize: 'var(--t2)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.4 },
  sousTitre: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text2)', margin: '10px 0 2px' },
  option: { display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, padding: '4px 0' },
  optionEmprunt: { flexWrap: 'wrap', padding: '8px 12px', borderRadius: 'var(--r)', marginTop: 6, background: 'var(--zone-demi)' },
  optionAncienne: { ...encadreStyle('alerte'), flexWrap: 'wrap', marginTop: 6 },
  cible: {
    width: 32, height: 44, flexShrink: 0, margin: '-4px 0',
    display: 'flex', alignItems: 'center', justifyContent: 'flex-start', cursor: 'pointer',
  },
  case: { width: 20, height: 20, margin: 0, accentColor: 'var(--accent)', cursor: 'pointer' },
  caseVide: { width: 32, flexShrink: 0 },
  libelle: { display: 'block', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)', lineHeight: 1.35, overflowWrap: 'anywhere' },
  detail: { display: 'block', fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 1 },
  note: { display: 'block', fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 1 },
  label: { ...stF.label, display: 'block', marginBottom: 6 },
  champ: stF.champ,
  supplement: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--t2)', color: 'var(--text2)' },
  ligneLibre: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingBottom: 6 },
  prixLibre: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--t2)', color: 'var(--text2)', flexShrink: 0 },
  lien: { marginTop: 4, marginLeft: -8 },
  messages: { fontSize: 'var(--t2)', color: 'var(--warning-text)', marginTop: 6, lineHeight: 1.45 },
  ligneTarif: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 'var(--t2)', color: 'var(--text)' },
  montant: { flexShrink: 0, fontFamily: 'var(--font-num)', whiteSpace: 'nowrap' },
  barreEnregistrer: {
    position: 'sticky', bottom: -20, zIndex: 1, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: '6px 18px',
    padding: '10px 0 14px', background: 'var(--surface)',
  },
};
