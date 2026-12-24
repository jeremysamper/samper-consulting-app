import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { ChoixPilules, Ligne, ui } from '../compte/sections/reglagesUi.jsx';
import { PHRASES_REGLE, refusReglePourboires, versConfigPourboires } from './pourboires.js';

// ─────────────────────────────────────────────────────────────────────────────
// Réglage du partage des pourboires (lot 11 du panel), montré au consultant et
// au patron seulement (peutReglerPourboires, gardesCaisse.js). La règle vit
// dans caisse_reglages.config, clé pourboires (pourboires.js).
//
// Rien ne s'écrit à chaque geste : un brouillon local, puis « Enregistrer la
// règle » d'un seul geste. Une règle à moitié saisie ne part jamais : aucun
// groupe coché, ou des parts qui ne font pas 100 en mode « Par groupe », et
// l'enregistrement est refusé avec la raison. Sans groupes lisibles (lecture
// en cours, en échec, ou maison sans groupe), aucun champ ni bouton : une
// règle bâtie sur une liste vide ne s'enregistre pas.
// Les noms des groupes sont des données : data-no-translate.
// ─────────────────────────────────────────────────────────────────────────────

const MODES = [
  { id: 'egales', label: 'Parts égales' },
  { id: 'heures', label: 'Selon les heures' },
  { id: 'cle', label: 'Par catégorie' },
];

// Brouillon tiré de la règle enregistrée : un état par groupe de la maison.
function brouillonDe(regle, groupes) {
  const parId = new Map((regle?.groupes || []).map((g) => [g.id, g]));
  return {
    mode: regle?.mode || 'heures',
    groupes: Object.fromEntries((groupes || []).map((g) => {
      const r = parId.get(g.id);
      return [g.id, { coche: Boolean(r), part: r?.part != null ? String(r.part) : '' }];
    })),
  };
}

const entier = (t) => {
  const n = Number(String(t ?? '').trim());
  return Number.isFinite(n) && String(t ?? '').trim() !== '' ? Math.round(n) : 0;
};

export default function SectionPourboires({ reglages, regler, groupes = [], statutGroupes = 'ready' }) {
  const regle = reglages?.pourboires || null;
  const cleRegle = JSON.stringify(regle);
  const cleGroupes = groupes.map((g) => g.id).join('|');
  const [brouillon, setBrouillon] = React.useState(() => brouillonDe(regle, groupes));
  const [refus, setRefus] = React.useState(null);
  const [enCours, setEnCours] = React.useState(false);
  const occupe = React.useRef(false);
  // La règle enregistrée ou la liste des groupes a changé : on repart d'elles.
  React.useEffect(() => {
    setBrouillon(brouillonDe(regle, groupes));
    setRefus(null);
  }, [cleRegle, cleGroupes]);

  if (statutGroupes === 'loading') return <p className="phrase">Lecture des catégories de l'équipe…</p>;
  if (statutGroupes === 'error') {
    return <p className="phrase" data-ton="danger">Catégories de l&apos;équipe non lues. Réessayez plus tard.</p>;
  }
  if (statutGroupes === 'absent' || !groupes.length) {
    return (
      <div>
        <p className="phrase">Créez d&apos;abord les catégories de l&apos;équipe, par exemple Salle et Cuisine : Réglages, Établissement et équipe, Catégories de l&apos;équipe.</p>
      </div>
    );
  }

  const choisis = groupes.filter((g) => brouillon.groupes[g.id]?.coche);
  const totalParts = choisis.reduce((s, g) => s + entier(brouillon.groupes[g.id]?.part), 0);
  const candidat = {
    mode: brouillon.mode,
    groupes: choisis.map((g) => ({ id: g.id, part: brouillon.mode === 'cle' ? entier(brouillon.groupes[g.id]?.part) : null })),
  };

  const changerGroupe = (id, partiel) => {
    setRefus(null);
    setBrouillon((b) => ({ ...b, groupes: { ...b.groupes, [id]: { ...b.groupes[id], ...partiel } } }));
  };

  async function enregistrer() {
    if (occupe.current) return;
    const raison = refusReglePourboires(candidat);
    if (raison) { setRefus(raison); return; }
    occupe.current = true;
    setEnCours(true);
    try {
      const ok = await regler({ pourboires: versConfigPourboires(candidat) });
      if (ok) notify('Règle de partage enregistrée.', 'success');
    } finally {
      occupe.current = false;
      setEnCours(false);
    }
  }

  async function retirer() {
    if (occupe.current) return;
    occupe.current = true;
    setEnCours(true);
    try {
      const ok = await regler({ pourboires: null });
      if (ok) notify('Règle de partage retirée.', 'success');
    } finally {
      occupe.current = false;
      setEnCours(false);
    }
  }

  return (
    <div style={ui.liste} data-reglage-pourboires="">
      <p className="phrase">
        <span>Le partage se lit dans les rapports de la caisse, onglet Pourboires. Il reste hors chiffre d&apos;affaires.</span>
        {!regle && <>{' '}<span>Aucune règle n'est réglée : le rapport ne propose aucun partage.</span></>}
      </p>

      <Ligne colonne titre="Partage des pourboires" aide={PHRASES_REGLE[brouillon.mode]}>
        <ChoixPilules
          label="Partage des pourboires" valeur={brouillon.mode} options={MODES}
          onChange={(m) => { setRefus(null); setBrouillon((b) => ({ ...b, mode: m })); }}
        />
      </Ligne>

      <Ligne
        colonne titre="Catégories concernées"
        aide={brouillon.mode === 'cle' ? (
          <span data-pourboires-total="">
            <span>La part de chacune, sur 100. Total des parts :</span> <span data-no-translate="">{totalParts}</span> <span>%</span>
          </span>
        ) : null}
      >
        <div className="cases" style={brouillon.mode === 'cle' ? st.parts : undefined}>
          {groupes.map((g) => {
            const e = brouillon.groupes[g.id] || { coche: false, part: '' };
            return (
              <React.Fragment key={g.id}>
                <label>
                  <input type="checkbox" checked={e.coche} onChange={(ev) => changerGroupe(g.id, { coche: ev.target.checked })} />
                  <span data-no-translate>{g.nom}</span>
                </label>
                {brouillon.mode === 'cle' && (
                  <span style={st.part}>
                    {e.coche && (
                      <>
                        <input
                          type="text" inputMode="numeric" value={e.part} aria-label="Part de la catégorie en pour cent"
                          onChange={(ev) => changerGroupe(g.id, { part: ev.target.value.replace(/[^\d]/g, '').slice(0, 3) })}
                          style={st.champ}
                        />
                        <span>%</span>
                      </>
                    )}
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </Ligne>

      {refus && <p className="phrase" data-ton="danger" role="alert">{refus}</p>}
      <div className="regl-gestes" style={{ paddingTop: 14 }}>
        <Btn variant="primary" onClick={enregistrer} disabled={enCours}>Enregistrer la règle</Btn>
        {regle && <Btn onClick={retirer} disabled={enCours}>Retirer la règle</Btn>}
      </div>
    </div>
  );
}

const st = {
  // La part se saisit sur la ligne de sa catégorie, au téléphone aussi.
  parts: { gridTemplateColumns: 'minmax(0, 240px) auto', justifyContent: 'start' },
  part: { display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 52, fontSize: 'var(--t2)', color: 'var(--text)' },
  champ: {
    width: 84, minHeight: 44, boxSizing: 'border-box', padding: '0 10px', textAlign: 'right',
    fontFamily: 'var(--font-num)', fontSize: 'var(--t3)', color: 'var(--text)', background: 'var(--surface)', borderRadius: 'var(--r)',
    borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)',
  },
};
