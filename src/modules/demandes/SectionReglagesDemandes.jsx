import React from 'react';
import { Btn, Compte, Precisions, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, st as fst } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import { ecrireReglagesDemandesQr, lireReglagesDemandesQr } from '../../services/demandesQrService.js';
import { CATEGORIES_DEMANDE_DEFAUT } from '../../utils/reglagesModules.js';
import ListeTriable from '../caisse/ListeTriable.jsx';
import { ChoixPilules, ui } from '../compte/sections/reglagesUi.jsx';
import { EtatModule } from '../compte/sections/reglagesModulesUi.jsx';
import { POLES, PRIORITES, libelleDe } from '../hebergement/hotelData.js';
import { delaiLisible } from './demandesCourantes.js';
import BlocDemandesQr from './BlocDemandesQr.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Section « Demandes » de la page des réglages (plan 15, lot 6b) : les
// demandes courantes de la maison. Chacune a un pôle, une priorité et un
// délai ; un toucher dans le formulaire « Nouvelle demande » remplit tout, et
// l'échéance se calcule depuis le délai.
// reglages_modules, module 'demandes', categories. Sans réglage : la liste
// d'origine (CATEGORIES_DEMANDE_DEFAUT). Écriture : direction de la maison
// (RLS) ; la section n'est proposée qu'à la direction de l'hôtel.
// Une demande renommée garde son ouverture aux hôtes : le nom est la clé des
// deux listes, le bloc des QR suit.
// ─────────────────────────────────────────────────────────────────────────────

const VIDE = { libelle: '', pole: 'etages', priorite: 'normale', delai_minutes: 30 };
const DELAIS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 480, 720, 1440, 2880, 4320, 10080];
const cle = (t) => String(t ?? '').trim().toLowerCase();

// L'ouverture aux hôtes suit le nouveau nom. Rend un message en cas d'échec.
async function suivreLeNom(etabId, ancien, neuf) {
  const { data, error } = await lireReglagesDemandesQr(etabId);
  if (error) return error;
  if (!data.libelles.some((l) => cle(l) === cle(ancien))) return null;
  const r = await ecrireReglagesDemandesQr(etabId, { ...data, libelles: data.libelles.map((l) => (cle(l) === cle(ancien) ? neuf : l)) });
  return r.error || null;
}

export default function SectionReglagesDemandes({ etablissement }) {
  const etabId = etablissement?.id || null;
  const { reglages, status, enregistrer } = useReglagesModule(etabId, 'demandes');
  const [enCours, setEnCours] = React.useState(false);
  const [edition, setEdition] = React.useState(null); // { source (null = neuve), v }
  const [confirmer, setConfirmer] = React.useState(false);
  const [version, setVersion] = React.useState(0);
  if (!etabId) return null;
  if (status !== 'ready') return <EtatModule status={status} />;

  const ecrire = async (categories) => {
    if (enCours) return false;
    setEnCours(true);
    const { error } = await enregistrer({ categories });
    setEnCours(false);
    if (error) { notify(error, 'error'); return false; }
    return true;
  };

  const liste = reglages.categories;
  const fermer = () => setEdition(null);
  const regler = (k, v) => setEdition((e) => ({ ...e, v: { ...e.v, [k]: v } }));

  const garder = async () => {
    const { source, v } = edition;
    const libelle = v.libelle.trim();
    if (!libelle) { notify('Donnez un nom à la demande.', 'warning'); return; }
    if (liste.some((c) => cle(c.libelle) === cle(libelle) && c.libelle !== source?.libelle)) { notify('Cette demande est déjà dans la liste.', 'warning'); return; }
    if (!source && liste.length >= 40) { notify('40 demandes au plus.', 'warning'); return; }
    const neuve = { libelle, pole: v.pole, priorite: v.priorite, delai_minutes: v.delai_minutes ? Number(v.delai_minutes) : null };
    if (!(await ecrire(source ? liste.map((c) => (c.libelle === source.libelle ? { ...c, ...neuve } : c)) : [...liste, neuve]))) return;
    fermer();
    if (source && source.libelle !== libelle) {
      const refus = await suivreLeNom(etabId, source.libelle, libelle);
      if (refus) notify(refus, 'error');
      setVersion((n) => n + 1);
    }
  };
  const retirer = async () => {
    if (await ecrire(liste.filter((x) => x.libelle !== edition.source.libelle))) fermer();
  };

  return (
    <div style={ui.liste} data-section-reglages="demandes">
      <section className="groupe" style={{ paddingTop: 0 }}>
        <div className="groupe-tete">
          <h2 className="groupe-titre"><Compte titre="Demandes courantes" n={liste.length} /></h2>
          <Btn ariaLabel="Ajouter une demande courante" disabled={enCours} onClick={() => setEdition({ source: null, v: VIDE })}>Ajouter</Btn>
        </div>
        {liste.length === 0 && <p className="phrase">Vous n’avez pas encore de demande courante. Le formulaire s’ouvrira vide.</p>}
        <ListeTriable
          items={liste} cle={(c) => c.libelle} desactive={liste.length < 2}
          onOrdonner={(ids) => ecrire(ids.map((id) => liste.find((c) => c.libelle === id)).filter(Boolean))}
          rendu={(c) => (
            <Rangee
              titre={c.libelle} brut data-valeur-liste="" onClick={() => setEdition({ source: c, v: { ...VIDE, ...c } })}
              detail={(
                <>
                  <span>{libelleDe(POLES, c.pole)}</span>, <span>{libelleDe(PRIORITES, c.priorite).toLowerCase()}</span>
                  {c.delai_minutes ? <>, <span>dans</span> <span data-no-translate="">{delaiLisible(c.delai_minutes)}</span></> : null}
                </>
              )}
              droite={<span className="regl-action">Modifier</span>}
            />
          )}
        />
        <Precisions titre="Affichage des demandes">
          <p>En haut de « Nouvelle demande », touchez un raccourci. Le pôle, la priorité et l’échéance se remplissent.</p>
          {reglages.categoriesReglees && (confirmer ? (
            <div className="regl-gestes">
              <p className="phrase" data-ton="warning" role="alert">Si vous confirmez, les neuf demandes d’origine remplaceront votre liste actuelle.</p>
              <Btn onClick={() => setConfirmer(false)}>Garder ma liste</Btn>
              <Btn variant="danger" disabled={enCours} onClick={async () => { setConfirmer(false); await ecrire(CATEGORIES_DEMANDE_DEFAUT); }}>Remplacer</Btn>
            </div>
          ) : <div className="regl-gestes"><Btn onClick={() => setConfirmer(true)}>Reprendre la liste d&apos;origine</Btn></div>)}
        </Precisions>
      </section>

      <BlocDemandesQr
        etablissement={etablissement}
        categories={liste}
        categoriesReglees={reglages.categoriesReglees}
        enregistrerCategories={ecrire}
        version={version}
      />

      {edition && (
        <Fenetre
          key={edition.source?.libelle || 'neuve'} id="demande-courante" titre={edition.source?.libelle || 'Nouvelle demande courante'} onClose={fermer}
          pied={(
            <>
              {edition.source && <Btn variant="danger" style={{ marginRight: 'auto' }} disabled={enCours} onClick={retirer}>Retirer</Btn>}
              <Btn onClick={fermer} disabled={enCours}>Annuler</Btn>
              <Btn variant="primary" disabled={enCours || !edition.v.libelle.trim()} onClick={garder}>{edition.source ? 'Enregistrer' : 'Ajouter'}</Btn>
            </>
          )}
        >
          <label style={st.champ}>
            <span style={fst.label}>Demande</span>
            <input
              type="text" value={edition.v.libelle} maxLength={60} placeholder="Peignoir en plus" autoFocus={!edition.source} style={fst.champ}
              onChange={(e) => regler('libelle', e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') garder(); }}
            />
          </label>
          <label style={st.champ}>
            <span style={fst.label}>Pôle</span>
            <select value={edition.v.pole} onChange={(e) => regler('pole', e.target.value)} style={fst.champ}>
              {POLES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <div style={st.champ}>
            <span style={fst.label}>Priorité</span>
            <ChoixPilules label="Priorité" valeur={edition.v.priorite} options={PRIORITES} onChange={(p) => regler('priorite', p)} />
          </div>
          <label style={st.champ}>
            <span style={fst.label}>À faire dans</span>
            <select value={edition.v.delai_minutes || ''} onChange={(e) => regler('delai_minutes', e.target.value ? Number(e.target.value) : null)} style={fst.champ}>
              <option value="">Sans délai</option>
              {[...new Set([...DELAIS, Number(edition.v.delai_minutes) || 30])].sort((a, b) => a - b).map((m) => <option key={m} value={m} data-no-translate="">{delaiLisible(m)}</option>)}
            </select>
          </label>
        </Fenetre>
      )}
    </div>
  );
}

const st = { champ: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 } };
