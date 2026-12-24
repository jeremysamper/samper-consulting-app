import React from 'react';
import { Btn, Rangee } from '../ui/index.jsx';
import { BoutonActions, Fenetre, fen, st } from '../ui/Fenetres.jsx';
import PiluleDeroulante from '../ui/PiluleDeroulante.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// CarteTabBar : le choix de la carte, partagé par Cartes & Recettes, Fiches
// salle et la Caisse. Une liste déroulante montre la carte en cours et ouvre
// les autres, puis les choix ajoutés par l'appelant (« Bibliothèque recettes »,
// « Toutes les cartes »).
//
// Les cartes se gèrent depuis le menu « Gérer » de l'écran, qui ouvre les
// fenêtres d'ici par commandesRef.current : creer(), modifier(carte),
// archives(). Sans canManage, elles ne font rien. L'ordre des cartes, la carte
// d'accueil et les cartes cachées ont leur place dans Réglages, Cartes.
//
// Supprimer une carte ne retire que la carte et ses liaisons : aucun plat,
// aucune recette, aucune fiche n'est effacé. Archiver garde tout, liaisons
// comprises. Cacher (canHide, consultant seul) la retire de la liste des autres
// rôles ; elle reste dans la sienne, suivie de « (cachée) ».
// ─────────────────────────────────────────────────────────────────────────────

// Une carte au nom vide (ou fait d'espaces) garde un nom lisible.
const nomCarte = (carte) => String(carte?.nom ?? '').trim() || 'Carte sans nom';
const jour = (iso) => String(iso).slice(0, 10).split('-').reverse().join('.');

const N = ({ children }) => <span data-no-translate="">{children}</span>;

export default function CarteTabBar({
  cartes = [],
  activeId,
  onSelect,
  extraTabs = [],
  canManage = false,
  onAddCarte,
  onRenameCarte,
  onDeleteCarte,
  archivedCartes = [],
  onArchiveCarte,
  canHide = false,
  onHideCarte,
  commandesRef,
}) {
  // edition : null, { carte: null } pour une carte neuve, ou { carte }.
  const [edition, setEdition] = React.useState(null);
  const [form, setForm] = React.useState({ nom: '', dateDebut: '', dateFin: '' });
  const [enCours, setEnCours] = React.useState(false);
  const [aSupprimer, setASupprimer] = React.useState(false);
  const [archivesOuvertes, setArchivesOuvertes] = React.useState(false);

  const ouvrir = (carte) => {
    setForm({ nom: carte?.nom || '', dateDebut: carte?.dateDebut || '', dateFin: carte?.dateFin || '' });
    setASupprimer(false);
    setEnCours(false);
    setEdition({ carte: carte || null });
  };
  const fermer = () => setEdition(null);
  // Une écriture finie ne ferme que sa fenêtre, jamais celle ouverte depuis.
  const finir = (ouverte) => { setEnCours(false); setEdition((e) => (e === ouverte ? null : e)); };

  React.useImperativeHandle(commandesRef, () => ({
    creer: () => { if (canManage) ouvrir(null); },
    modifier: (carte) => { if (canManage && carte) ouvrir(carte); },
    archives: () => { if (canManage && onArchiveCarte) setArchivesOuvertes(true); },
  }), [canManage, onArchiveCarte]);

  const enregistrer = async () => {
    const nom = form.nom.trim();
    if (!nom || enCours) return;
    const ouverte = edition;
    setEnCours(true);
    if (!ouverte.carte) {
      const creee = await onAddCarte?.(nom, { dateDebut: form.dateDebut || null, dateFin: form.dateFin || null });
      // Refusée : le nom saisi reste à l'écran, un message a dit pourquoi.
      if (!creee?.id) { setEnCours(false); return; }
      onSelect?.(creee.id);
    } else {
      await onRenameCarte?.(ouverte.carte.id, { nom, dateDebut: form.dateDebut || null, dateFin: form.dateFin || null });
    }
    finir(ouverte);
  };

  // La carte affichée s'en va : une autre prend sa place.
  const quitter = (carte) => {
    const autre = cartes.find((c) => c.id !== carte.id)?.id || extraTabs[0]?.id || null;
    if (activeId === carte.id && autre) onSelect?.(autre);
  };

  const supprimer = async () => {
    const ouverte = edition;
    setEnCours(true);
    await onDeleteCarte?.(ouverte.carte.id);
    quitter(ouverte.carte);
    finir(ouverte);
  };

  const archiver = async () => {
    const ouverte = edition;
    const ok = await onArchiveCarte(ouverte.carte.id, true);
    if (ok === false) return;
    quitter(ouverte.carte);
    finir(ouverte);
  };

  // Relue dans la liste courante : son état caché reste juste si un collègue l'a
  // changé pendant que la fenêtre est ouverte.
  const carteEditee = edition?.carte ? (cartes.find((c) => c.id === edition.carte.id) || edition.carte) : null;
  const cachee = carteEditee?.masquee === true;
  const basculerCachee = async () => {
    const ouverte = edition;
    const ok = await onHideCarte(carteEditee.id, !cachee);
    if (ok !== false) finir(ouverte);
  };

  const options = [
    ...cartes.map((c) => ({ id: c.id, label: <>{nomCarte(c)}{c.masquee === true && ' (cachée)'}</> })),
    ...(cartes.length > 0 && extraTabs.length > 0 ? [{ divider: true }] : []),
    ...extraTabs.map((t) => ({ id: t.id, label: t.label })),
  ];

  return (
    <div className="no-print" style={{ display: 'flex', alignItems: 'center', minWidth: 0, maxWidth: '100%' }}>
      {options.length > 0 && <PiluleDeroulante options={options} valeur={activeId} onChange={(id) => onSelect?.(id)} titre="Cartes" />}

      {edition && (
        <Fenetre
          id="cartes-edition"
          titre={carteEditee ? nomCarte(carteEditee) : 'Nouvelle carte'}
          onClose={fermer}
          pied={aSupprimer ? (
            <>
              <p className="phrase" data-ton="danger" role="alert" style={{ flex: '1 1 100%', paddingBlock: 0 }}>Les plats, les recettes et les fiches sont gardés.</p>
              <Btn onClick={() => setASupprimer(false)}>Garder la carte</Btn>
              <Btn variant="danger" onClick={supprimer} disabled={enCours}>{enCours ? 'Suppression…' : 'Supprimer la carte'}</Btn>
            </>
          ) : (
            <>
              {carteEditee && (
                <BoutonActions
                  id="carte-gerer"
                  label="Gérer"
                  style={{ ...st.secondaire, marginRight: 'auto' }}
                  titre={nomCarte(carteEditee)}
                  sections={[{ items: [
                    onArchiveCarte && { titre: 'Archiver', detail: 'Retirée de la liste. Elle peut être restaurée.', onClick: archiver },
                    canHide && onHideCarte && (cachee
                      ? { titre: 'Montrer à l\'équipe', onClick: basculerCachee }
                      : { titre: 'Cacher', detail: 'Visible par vous seul. Rien n’est supprimé.', onClick: basculerCachee }),
                    { titre: 'Supprimer', danger: true, onClick: () => setASupprimer(true) },
                  ].filter(Boolean) }]}
                />
              )}
              <Btn onClick={fermer}>Annuler</Btn>
              <Btn variant="primary" type="submit" form="carte-edition" disabled={!form.nom.trim() || enCours}>
                {enCours ? 'Enregistrement…' : carteEditee ? 'Enregistrer' : 'Créer la carte'}
              </Btn>
            </>
          )}
        >
          <form id="carte-edition" onSubmit={(e) => { e.preventDefault(); enregistrer(); }} style={fen.colonne}>
            {cachee && <p className="phrase" data-ton="warning" style={{ paddingBlock: 0 }}>Cette carte est cachée à l’équipe.</p>}
            <label style={st.section}><span style={st.label}>Nom de la carte</span>
              <input
                autoFocus={!carteEditee}
                type="text"
                style={st.champ}
                value={form.nom}
                placeholder="Carte d’été, Brunch, Banquets…"
                onChange={(e) => setForm((f) => ({ ...f, nom: e.target.value }))}
              />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '16px 18px' }}>
              <label style={st.section}><span style={st.label}>Premier jour, si besoin</span>
                <input type="date" style={st.champ} value={form.dateDebut} onChange={(e) => setForm((f) => ({ ...f, dateDebut: e.target.value }))} />
              </label>
              <label style={st.section}><span style={st.label}>Dernier jour, si besoin</span>
                <input type="date" style={st.champ} value={form.dateFin} onChange={(e) => setForm((f) => ({ ...f, dateFin: e.target.value }))} />
              </label>
            </div>
          </form>
        </Fenetre>
      )}

      {archivesOuvertes && (
        <Fenetre id="cartes-archives" titre="Cartes archivées" onClose={() => setArchivesOuvertes(false)} pied={<Btn onClick={() => setArchivesOuvertes(false)}>Fermer</Btn>}>
          {archivedCartes.length === 0 && <p className="phrase" style={{ paddingTop: 0 }}>Vous n’avez aucune carte archivée.</p>}
          {archivedCartes.length > 0 && (
            <div className="fenetre-bandes">
              <div className="bandes">
                {archivedCartes.map((carte) => (
                  <Rangee
                    key={carte.id}
                    titre={nomCarte(carte)}
                    detail={(carte.dateDebut || carte.dateFin) ? (
                      <>
                        {carte.dateDebut && <><span>du</span> <N>{jour(carte.dateDebut)}</N></>}
                        {carte.dateFin && <> <span>au</span> <N>{jour(carte.dateFin)}</N></>}
                      </>
                    ) : null}
                    geste={(
                      <Btn onClick={async () => {
                        await onArchiveCarte?.(carte.id, false);
                        if (archivedCartes.length <= 1) setArchivesOuvertes(false);
                      }}>Restaurer</Btn>
                    )}
                  />
                ))}
              </div>
            </div>
          )}
        </Fenetre>
      )}
    </div>
  );
}
