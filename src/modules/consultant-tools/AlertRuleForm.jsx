import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { Choix, Fenetre, st as fst } from '../../components/ui/Fenetres.jsx';
import { dbService } from '../../services/dbService.js';
import { roles as ROLE_CONFIG } from '../moduleConfig.js';

// ─────────────────────────────────────────────────────────────────────────────
// Une alerte, en deux temps : ce qu'il faut surveiller, d'un toucher, puis un
// seul formulaire déjà rempli (seuil, moment, destinataires, nom). Une alerte
// déjà créée s'ouvre sur son formulaire.
//
// Les réglages (rule_config) partent toujours en entier, valeurs d'origine
// comprises : ce sont celles que l'évaluateur du serveur prend à défaut
// (supabase/functions/alerts-evaluator/evaluators).
// ─────────────────────────────────────────────────────────────────────────────

// « cachee » : une réservation saisie est confirmée d'emblée dans l'app, cette
// alerte ne peut plus se déclencher. Elle reste ici pour lire une alerte créée
// avant.
const TYPES = [
  { id: 'pointage_manquant', label: 'Pointage manquant', detail: "Une personne prévue au planning n’a pas pointé.", config: { delay_minutes: 30, notify_employee: true } },
  { id: 'haccp_manquant', label: 'Relevé HACCP manquant', detail: "Un frigo ou un appareil n’a pas été relevé à l’heure prévue.", config: { zone_ids: [], expected_by: '12:00' } },
  { id: 'stock_critique', label: 'Stock critique', detail: "Un produit passe sous la quantité fixée.", config: { product_name: '', threshold: 5, unite: '' } },
  { id: 'pertes_elevees', label: 'Pertes élevées', detail: 'Le total des pertes dépasse le montant fixé.', config: { threshold_chf: 200, period_days: 7 } },
  { id: 'ventes_inactives', label: 'Aucune vente', detail: "La caisse ne reçoit aucune vente depuis quelques jours.", config: { inactive_days: 2 } },
  { id: 'personnalisee', label: 'Rappel', detail: 'Un message de votre choix, à l’heure choisie.', config: { title: '', message: '' } },
  { id: 'reservation_non_confirmee', label: 'Réservation non confirmée', cachee: true, config: { delay_hours: 24 } },
];
export const typeAlerte = (id) => TYPES.find((t) => t.id === id) || null;

export const GRAVITES = [
  { id: 'info', label: 'Information', ton: 'info' },
  { id: 'warning', label: 'Attention', ton: 'warning' },
  { id: 'critical', label: 'Urgent', ton: 'danger' },
];

const JOURS = [
  { id: 1, label: 'Lun' }, { id: 2, label: 'Mar' }, { id: 3, label: 'Mer' }, { id: 4, label: 'Jeu' },
  { id: 5, label: 'Ven' }, { id: 6, label: 'Sam' }, { id: 7, label: 'Dim' },
];

const ROLES = Object.entries(ROLE_CONFIG).map(([id, r]) => ({ id, label: r.label }));

// Une alerte HACCP d'avant le choix des appareils portait un seul zone_id.
function configDe(regle) {
  const c = { ...(typeAlerte(regle?.rule_type)?.config || {}), ...(regle?.rule_config || {}) };
  if (c.zone_id) { if (!Array.isArray(c.zone_ids) || !c.zone_ids.length) c.zone_ids = [c.zone_id]; }
  delete c.zone_id;
  return c;
}

// Ce qui manque pour enregistrer, en une phrase ; null quand tout y est.
function manque(f) {
  const c = f.rule_config;
  if (f.rule_type === 'haccp_manquant' && !(c.zone_ids || []).length) return 'Choisissez au moins un appareil à surveiller.';
  if (f.rule_type === 'stock_critique' && !(c.product_name || '').trim()) return 'Choisissez le produit à surveiller.';
  if (f.rule_type === 'personnalisee' && !(c.message || '').trim()) return 'Écrivez le message à recevoir.';
  if (f.rule_type === 'pointage_manquant' && !(c.delay_minutes >= 5 && c.delay_minutes <= 480)) return 'Choisissez un délai de 5 à 480 minutes avant de signaler un retard.';
  if (f.rule_type === 'ventes_inactives' && !(c.inactive_days > 0)) return 'Indiquez un nombre de jours.';
  if (f.rule_type === 'pertes_elevees' && !(c.threshold_chf > 0)) return 'Indiquez un montant.';
  if (f.rule_type === 'reservation_non_confirmee' && !(c.delay_hours > 0)) return "Indiquez un nombre d’heures.";
  if (!f.name.trim()) return "Donnez un nom à l’alerte.";
  if (!f.target_roles.length) return 'Choisissez au moins un destinataire.';
  return null;
}

// Un choix parmi quelques mots, celui qui vaut est souligné.
function Mots({ label, valeur, options, onChange }) {
  return (
    <div className="mots" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === valeur} onClick={() => onChange(o.id)}>
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

function Partie({ titre, children }) {
  return (
    <section style={s.partie}>
      <h3 style={s.titre}>{titre}</h3>
      {children}
    </section>
  );
}

// Un nombre dans sa phrase : « Prévenir après [30] minutes de retard ».
function Nombre({ avant, apres, valeur, min = 0, max, onChange, label }) {
  return (
    <label style={s.phraseNombre}>
      {avant && <span>{avant}</span>}
      <input
        type="number" inputMode="numeric" min={min} max={max} aria-label={label}
        style={{ ...fst.champ, width: 92, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}
        value={valeur ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
      {apres && <span>{apres}</span>}
    </label>
  );
}

// ── Appareils du HACCP ────────────────────────────────────────────────────────
// Leurs identifiants sont fabriqués par l'app : on choisit dans la liste réelle.
function ChoixAppareils({ etablissementId, choisis, onChange }) {
  const [zones, setZones] = React.useState(null);
  const [echec, setEchec] = React.useState(false);

  React.useEffect(() => {
    let vivant = true;
    if (!etablissementId) { setZones([]); return undefined; }
    setZones(null);
    setEchec(false);
    (async () => {
      try {
        const liste = await dbService.getDb()?.listHaccpZones(etablissementId);
        if (vivant) setZones(Array.isArray(liste) ? liste : []);
      } catch (err) {
        console.error('[alertes] lecture des appareils HACCP', err);
        if (vivant) { setZones([]); setEchec(true); }
      }
    })();
    return () => { vivant = false; };
  }, [etablissementId]);

  if (zones === null) return <p style={fst.apercu}>Chargement…</p>;
  const actives = zones.filter((z) => z.actif !== false);
  // Un appareil choisi puis retiré du HACCP reste en vue, pour pouvoir l'ôter.
  const retirees = choisis
    .filter((id) => !actives.some((z) => z.id === id))
    .map((id) => ({ id, nom: zones.find((z) => z.id === id)?.nom || null, retiree: true }));
  const lignes = [...actives, ...retirees];
  if (!lignes.length) {
    return (
      <p className="phrase" data-ton={echec ? 'danger' : undefined}>
        {echec
          ? "Nous n’avons pas pu récupérer les appareils. Vérifiez votre connexion, puis rouvrez cette fenêtre."
          : "Vous n’avez pas encore d’appareil dans HACCP. Vous pouvez en ajouter dans les réglages du module."}
      </p>
    );
  }
  const tous = actives.length > 0 && actives.every((z) => choisis.includes(z.id));
  const basculer = (id) => onChange(choisis.includes(id) ? choisis.filter((x) => x !== id) : [...choisis, id]);
  return (
    <>
      <div className="cases">
        {lignes.map((z) => (
          <label key={z.id}>
            <input type="checkbox" checked={choisis.includes(z.id)} onChange={() => basculer(z.id)} />
            <span>
              {z.nom ? <span data-no-translate="">{z.nom}</span> : <span>L’appareil a été supprimé.</span>}
              {z.retiree && <span className="cases-aide">N’est plus relevé, à décocher</span>}
            </span>
          </label>
        ))}
      </div>
      {actives.length > 2 && (
        <div>
          <Btn style={s.texteAligne} onClick={() => onChange(tous ? [] : actives.map((z) => z.id))}>{tous ? 'Tout décocher' : 'Tout cocher'}</Btn>
        </div>
      )}
    </>
  );
}

// ── Produits de l'inventaire ──────────────────────────────────────────────────
// Le nom doit être exactement celui d'une ligne d'inventaire : saisi avec une
// faute, l'alerte ne se déclencherait jamais, sans un signe.
function useProduitsComptes(etablissementId) {
  const [produits, setProduits] = React.useState(null);
  React.useEffect(() => {
    let vivant = true;
    if (!etablissementId) { setProduits([]); return undefined; }
    (async () => {
      try {
        const liste = await dbService.getDb()?.listInventaires(etablissementId);
        const noms = new Map();
        (liste || []).forEach((inv) => (inv.lignes || []).forEach((l) => {
          const nom = (l.produit || '').trim();
          if (nom && !noms.has(nom.toLowerCase())) noms.set(nom.toLowerCase(), { nom, unite: l.unite || '' });
        }));
        if (vivant) setProduits([...noms.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr')));
      } catch {
        if (vivant) setProduits([]);
      }
    })();
    return () => { vivant = false; };
  }, [etablissementId]);
  return produits;
}

function ReglageStock({ config, onChange, etablissementId }) {
  const produits = useProduitsComptes(etablissementId);
  const saisi = (config.product_name ?? '').trim().toLowerCase();
  const connu = produits?.find((p) => p.nom.toLowerCase() === saisi);
  const choisir = (valeur) => {
    const trouve = produits?.find((p) => p.nom.toLowerCase() === valeur.trim().toLowerCase());
    onChange({ ...config, product_name: valeur, ...(trouve && !config.unite ? { unite: trouve.unite } : {}) });
  };
  return (
    <>
      <label style={fst.section}>
        <span style={fst.label}>Produit, tel qu’il est écrit dans l’inventaire</span>
        <input type="text" style={fst.champ} list="alerte-produits" value={config.product_name ?? ''} onChange={(e) => choisir(e.target.value)} />
        <datalist id="alerte-produits">{(produits || []).map((p) => <option key={p.nom} value={p.nom} />)}</datalist>
        {saisi && produits && !connu && (
          <span style={{ ...fst.apercu, color: 'var(--warning-text)' }}>Produit absent des inventaires : aucune alerte possible.</span>
        )}
      </label>
      <div style={s.phraseNombre}>
        <Nombre avant="Prévenir sous" label="Quantité minimale" valeur={config.threshold} onChange={(n) => onChange({ ...config, threshold: n ?? 0 })} />
        <input type="text" aria-label="Unité" placeholder="kg" style={{ ...fst.champ, width: 84 }} value={config.unite ?? ''} onChange={(e) => onChange({ ...config, unite: e.target.value })} />
      </div>
      <p style={s.aide}>Quantité du dernier inventaire validé, tous périmètres compris.</p>
    </>
  );
}

function Reglage({ type, config, onChange, etablissementId }) {
  const poser = (cle, valeur) => onChange({ ...config, [cle]: valeur });
  switch (type) {
    case 'pointage_manquant':
      return (
        <>
          <Nombre avant="Prévenir après" apres="minutes de retard" label="Minutes de retard" min={5} max={480} valeur={config.delay_minutes} onChange={(n) => poser('delay_minutes', n)} />
          <div className="cases cases--une">
            <label>
              <input type="checkbox" checked={config.notify_employee !== false} onChange={(e) => poser('notify_employee', e.target.checked)} />
              <span>Prévenir aussi la personne concernée<span className="cases-aide">Seulement pour sa propre alerte</span></span>
            </label>
          </div>
        </>
      );
    case 'haccp_manquant':
      return (
        <>
          <ChoixAppareils etablissementId={etablissementId} choisis={config.zone_ids ?? []} onChange={(ids) => poser('zone_ids', ids)} />
          <label style={s.phraseNombre}>
            <span>Relevé attendu avant</span>
            <input type="time" style={{ ...fst.champ, width: 130 }} value={config.expected_by ?? '12:00'} onChange={(e) => poser('expected_by', e.target.value)} />
          </label>
        </>
      );
    case 'reservation_non_confirmee':
      return <Nombre avant="Prévenir après" apres="heures sans confirmation" label="Heures sans confirmation" min={1} max={168} valeur={config.delay_hours} onChange={(n) => poser('delay_hours', n)} />;
    case 'stock_critique':
      return <ReglageStock config={config} onChange={onChange} etablissementId={etablissementId} />;
    case 'ventes_inactives':
      return <Nombre avant="Prévenir après" apres="jours sans vente" label="Jours sans vente" min={1} max={30} valeur={config.inactive_days} onChange={(n) => poser('inactive_days', n)} />;
    case 'pertes_elevees':
      return (
        <div style={s.phraseNombre}>
          <Nombre avant="Prévenir au-dessus de" apres="CHF" label="Montant des pertes en CHF" valeur={config.threshold_chf} onChange={(n) => poser('threshold_chf', n)} />
          <Nombre avant="sur" apres="jours" label="Nombre de jours" min={1} max={90} valeur={config.period_days} onChange={(n) => poser('period_days', n ?? 7)} />
        </div>
      );
    case 'personnalisee':
      return (
        <>
          <label style={fst.section}>
            <span style={fst.label}>Titre (facultatif)</span>
            <input type="text" style={fst.champ} value={config.title ?? ''} onChange={(e) => poser('title', e.target.value)} placeholder="Fermeture" />
          </label>
          <label style={fst.section}>
            <span style={fst.label}>Message</span>
            <textarea rows={3} style={fst.champ} value={config.message ?? ''} onChange={(e) => poser('message', e.target.value)} placeholder="Vérifier les congélateurs avant de partir." />
          </label>
        </>
      );
    default:
      return null;
  }
}

/**
 * @param {{ regle?: object|null, etablissementId?: string, onSave: (donnees) => Promise<boolean>, onClose: () => void }} props
 * regle : l'alerte à modifier, null pour une nouvelle.
 * onSave : rend vrai quand l'écriture a réussi (l'appelant ferme alors).
 */
export default function AlertRuleForm({ regle, etablissementId, onSave, onClose }) {
  const [choixType, setChoixType] = React.useState(!regle);
  const [envoi, setEnvoi] = React.useState(false);
  const [refus, setRefus] = React.useState(null);
  const ouverte = React.useRef(true);
  React.useEffect(() => { ouverte.current = true; return () => { ouverte.current = false; }; }, []);
  const [f, setF] = React.useState(() => ({
    name: regle?.name ?? '',
    description: regle?.description ?? '',
    severity: regle?.severity ?? 'warning',
    rule_type: regle?.rule_type ?? '',
    rule_config: configDe(regle),
    schedule_type: regle?.schedule_type ?? 'hourly',
    schedule_time: (regle?.schedule_time ?? '08:00:00').slice(0, 5),
    schedule_days: regle?.schedule_days ?? [],
    target_roles: regle?.target_roles ?? ['consultant', 'patron'],
  }));
  const poser = (cle, valeur) => { setRefus(null); setF((p) => ({ ...p, [cle]: valeur })); };
  const basculer = (cle, id) => poser(cle, f[cle].includes(id) ? f[cle].filter((x) => x !== id) : [...f[cle], id]);

  const choisirType = (type) => {
    setRefus(null);
    setF((p) => ({
      ...p,
      rule_type: type.id,
      rule_config: p.rule_type === type.id ? p.rule_config : { ...type.config },
      // Le nom suit le choix tant que la personne n'a pas écrit le sien.
      name: !p.name.trim() || TYPES.some((t) => t.label === p.name) ? type.label : p.name,
    }));
    setChoixType(false);
  };

  const enregistrer = async () => {
    const m = manque(f);
    if (m) { setRefus(m); return; }
    setEnvoi(true);
    const jour = f.schedule_type === 'daily';
    await onSave({
      name: f.name.trim(),
      description: f.description.trim() || null,
      severity: f.severity,
      rule_type: f.rule_type,
      rule_config: f.rule_config,
      schedule_type: f.schedule_type,
      schedule_time: jour ? `${f.schedule_time}:00` : null,
      schedule_days: jour && f.schedule_days.length ? f.schedule_days : null,
      target_roles: f.target_roles,
      is_active: regle?.is_active ?? true,
    });
    if (ouverte.current) setEnvoi(false);
  };

  if (choixType) {
    return (
      <Fenetre key="type" id="alerte-type" titre={f.rule_type ? 'Changer de type d\'alerte' : 'Type d\'alerte'} onClose={f.rule_type ? () => setChoixType(false) : onClose} largeur={520}>
        <div style={fst.options}>
          {TYPES.filter((t) => !t.cachee).map((t) => (
            <Choix key={t.id} titre={t.label} detail={t.detail} actif={t.id === f.rule_type} onClick={() => choisirType(t)} />
          ))}
        </div>
      </Fenetre>
    );
  }

  const type = typeAlerte(f.rule_type);
  return (
    <Fenetre
      key="reglage" id="alerte" titre={regle ? regle.name : 'Nouvelle alerte'} sousTitre={type?.label} onClose={onClose} largeur={600}
      pied={(
        <>
          <Btn onClick={onClose}>{envoi ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="primary" onClick={enregistrer} disabled={envoi}>{envoi ? 'Enregistrement…' : regle ? 'Enregistrer' : "Créer l'alerte"}</Btn>
        </>
      )}
    >
      <Partie titre="Déclenchement">
        <Reglage type={f.rule_type} config={f.rule_config} onChange={(c) => poser('rule_config', c)} etablissementId={etablissementId} />
        {!type?.cachee && <div><Btn style={s.texteAligne} onClick={() => setChoixType(true)}>Changer de type d&apos;alerte</Btn></div>}
      </Partie>

      <Partie titre="Fréquence">
        <Mots
          label="Fréquence" valeur={f.schedule_type} onChange={(v) => poser('schedule_type', v)}
          options={[{ id: 'hourly', label: 'Toutes les heures' }, { id: 'daily', label: 'À une heure fixe' }]}
        />
        {f.schedule_type === 'daily' && (
          <>
            <label style={s.phraseNombre}>
              <span>À</span>
              <input type="time" aria-label="Heure de la vérification" style={{ ...fst.champ, width: 130 }} value={f.schedule_time} onChange={(e) => poser('schedule_time', e.target.value)} />
            </label>
            <div className="mots" role="group" aria-label="Jours de la vérification">
              {JOURS.map((j) => (
                <button key={j.id} type="button" aria-pressed={f.schedule_days.includes(j.id)} onClick={() => basculer('schedule_days', j.id)}><span>{j.label}</span></button>
              ))}
            </div>
            {!f.schedule_days.length && <p style={s.aide}>Sans jour choisi, elle est vérifiée tous les jours.</p>}
          </>
        )}
      </Partie>

      <Partie titre="Destinataires">
        <div className="cases">
          {ROLES.map((r) => (
            <label key={r.id}>
              <input type="checkbox" checked={f.target_roles.includes(r.id)} onChange={() => basculer('target_roles', r.id)} />
              <span>{r.label}</span>
            </label>
          ))}
        </div>
      </Partie>

      <Partie titre="Affichage">
        <Mots label="Gravité" valeur={f.severity} onChange={(v) => poser('severity', v)} options={GRAVITES} />
        <label style={fst.section}>
          <span style={fst.label}>Nom de l'alerte</span>
          <input type="text" style={fst.champ} value={f.name} maxLength={120} onChange={(e) => poser('name', e.target.value)} />
        </label>
        <label style={fst.section}>
          <span style={fst.label}>Note pour vous (facultatif)</span>
          <input type="text" style={fst.champ} value={f.description} onChange={(e) => poser('description', e.target.value)} />
        </label>
      </Partie>

      {refus && <p className="phrase" data-ton="danger" role="alert">{refus}</p>}
    </Fenetre>
  );
}

const s = {
  partie: { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 },
  titre: { margin: 0, fontSize: 'var(--t3)', fontWeight: 'var(--g3)', lineHeight: 1.3, color: 'var(--text)' },
  phraseNombre: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 10px', fontSize: 'var(--t2)', color: 'var(--text)' },
  aide: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45 },
  texteAligne: { marginLeft: -8 },
};
