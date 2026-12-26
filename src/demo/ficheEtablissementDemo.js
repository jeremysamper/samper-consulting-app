// Fiche d'un établissement dans la démo : mêmes règles que la migration
// 20261226b (droits, liste des champs, valeurs admises, copie vers la caisse).
const COMMUNES = ['adresse', 'tel', 'email', 'heures_semaine', 'raison_sociale', 'rue', 'numero', 'npa', 'localite', 'pays', 'iban', 'numero_tva'];
const CONSULTANT = ['nom', 'type', 'couleur', 'modules_actifs', 'notes'];
const IDENTITE = ['raison_sociale', 'rue', 'numero', 'npa', 'localite', 'pays', 'iban', 'numero_tva'];
const LONGUEURS = {
  nom: 120, type: 60, couleur: 20, adresse: 200, tel: 40, email: 160, raison_sociale: 120, rue: 70, numero: 16,
  npa: 16, localite: 35, pays: 2, iban: 40, numero_tva: 24, notes: 4000,
};
const net = (v) => String(v ?? '').trim() || null;
const joindre = (sep, ...parts) => parts.map(net).filter(Boolean).join(sep) || null;
const estObjet = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const ligneDe = (db, table, etab) => (db[table] || []).find((r) => r.etablissement_id === etab) || null;

// Un champ rempli dans la fiche remplace celui de la copie de la caisse.
export function identiteLegale(db, etab, legal) {
  const f = ligneDe(db, 'facturation_reglages', etab);
  const champs = f ? {
    raison_sociale: net(f.raison_sociale), adresse: joindre(' ', f.rue, f.numero),
    localite: joindre(' ', f.npa, f.localite), numero_tva: net(f.numero_tva),
  } : {};
  return { ...(estObjet(legal) ? legal : {}), ...Object.fromEntries(Object.entries(champs).filter(([, v]) => v)) };
}

// Déclencheur trg_caisse_reglages_identite.
export function poserIdentiteCaisse(db, ligne) {
  if (!estObjet(ligne?.config)) return;
  const legal = identiteLegale(db, ligne.etablissement_id, ligne.config.legal);
  if (Object.keys(legal).length) ligne.config = { ...ligne.config, legal };
}

export function creerRpcFiche({ ErreurRpc }) {
  const refus = () => { throw new ErreurRpc('CHAMP_REFUSE', '22023'); };
  const roleDe = (ctx, etabId) => {
    const p = (ctx.db.profiles || []).find((x) => x.id === ctx.uid && x.actif !== false);
    const etab = (ctx.db.etablissements || []).find((e) => e.id === etabId);
    const permis = etab && (p?.role === 'consultant'
      || (p?.role === 'patron' && etab.actif !== false && (p.etablissement_ids || []).includes(etabId)));
    if (!permis) throw new ErreurRpc('DROIT_REFUSE', '42501');
    return p.role;
  };
  const lire = (ctx, etabId, role) => {
    const f = ligneDe(ctx.db, 'facturation_reglages', etabId) || {};
    const legal = ligneDe(ctx.db, 'caisse_reglages', etabId)?.config?.legal || {};
    return {
      raison_sociale: net(f.raison_sociale) || net(legal.raison_sociale),
      numero_tva: net(f.numero_tva) || net(legal.numero_tva),
      iban: net(f.iban),
      rue: f.rue ?? null, numero: f.numero ?? null, npa: f.npa ?? null, localite: f.localite ?? null, pays: f.pays || 'CH',
      adresse_caisse: joindre(' ', f.rue, f.numero, f.npa, f.localite) ? null : joindre(', ', legal.adresse, legal.localite),
      notes: role === 'consultant' ? ligneDe(ctx.db, 'etablissement_notes', etabId)?.notes ?? null : null,
    };
  };

  return {
    etablissement_fiche_lire(ctx, a) {
      const etabId = String(a.p_etab || '');
      return lire(ctx, etabId, roleDe(ctx, etabId));
    },
    etablissement_fiche_enregistrer(ctx, a) {
      const etabId = String(a.p_etab || '');
      const role = roleDe(ctx, etabId);
      const fiche = a.p_fiche;
      if (!estObjet(fiche) || Object.keys(fiche).some((k) => ![...COMMUNES, ...CONSULTANT].includes(k))) refus();
      if (role !== 'consultant' && CONSULTANT.some((k) => k in fiche)) throw new ErreurRpc('DROIT_REFUSE', '42501');
      const v = {};
      for (const cle of Object.keys(LONGUEURS)) {
        if (!(cle in fiche)) continue;
        if (fiche[cle] != null && typeof fiche[cle] !== 'string') refus();
        v[cle] = net(fiche[cle]);
        if (v[cle] && v[cle].length > LONGUEURS[cle]) refus();
      }
      if ('nom' in v && !v.nom) refus();
      if ('pays' in v) v.pays = (v.pays || 'CH').toUpperCase();
      if (v.pays && !/^[A-Z]{2}$/.test(v.pays)) refus();
      if (v.iban) v.iban = v.iban.replace(/\s/g, '').toUpperCase();
      if (v.iban && !/^(CH|LI)\d{2}[0-9A-Z]{17}$/.test(v.iban)) refus();
      if ('heures_semaine' in fiche && ![42, 43.5, 45].includes(fiche.heures_semaine)) refus();
      if ('modules_actifs' in fiche && fiche.modules_actifs !== null && !Array.isArray(fiche.modules_actifs)) refus();

      const etab = ctx.db.etablissements.find((e) => e.id === etabId);
      const garder = (cles) => Object.fromEntries(cles.filter((k) => k in v).map((k) => [k, v[k]]));
      ctx.maj('etablissements', etab, {
        ...garder(['nom', 'type', 'couleur', 'adresse', 'tel', 'email']),
        ...('modules_actifs' in fiche ? { modules_actifs: fiche.modules_actifs } : {}),
        ...('heures_semaine' in fiche ? { ccnt_heures_semaine: fiche.heures_semaine } : {}),
      });

      if ([...IDENTITE, 'tel', 'email'].some((k) => k in fiche)) {
        const valeurs = garder(IDENTITE);
        if ('tel' in v) valeurs.telephone = v.tel;
        if ('email' in v) valeurs.email = v.email;
        const facturation = ligneDe(ctx.db, 'facturation_reglages', etabId);
        if (facturation) ctx.maj('facturation_reglages', facturation, valeurs);
        else {
          ctx.inserer('facturation_reglages', {
            pays: 'CH', assujetti_tva: true, delai_paiement_jours: 30, validite_devis_jours: 30, acompte_pct: 30, ...valeurs, etablissement_id: etabId,
          });
        }
        // Un champ vidé dans la fiche se vide aussi dans la caisse.
        const vides = [['raison_sociale', ['raison_sociale']], ['numero_tva', ['numero_tva']], ['adresse', ['rue', 'numero']], ['localite', ['npa', 'localite']]]
          .filter(([, champs]) => champs.every((c) => c in v) && !champs.some((c) => v[c])).map(([cle]) => cle);
        const caisse = ligneDe(ctx.db, 'caisse_reglages', etabId);
        const legal = identiteLegale(ctx.db, etabId, Object.fromEntries(Object.entries(caisse?.config?.legal || {}).filter(([k]) => !vides.includes(k))));
        if (caisse) ctx.maj('caisse_reglages', caisse, { config: { ...caisse.config, legal } });
        else if (Object.keys(legal).length) ctx.inserer('caisse_reglages', { etablissement_id: etabId, config: { legal } });
      }

      if ('notes' in v) {
        ctx.db.etablissement_notes = (ctx.db.etablissement_notes || []).filter((n) => n.etablissement_id !== etabId);
        if (v.notes) ctx.db.etablissement_notes.push({ etablissement_id: etabId, notes: v.notes });
      }
      return { etablissement: { ...etab }, fiche: lire(ctx, etabId, role) };
    },
  };
}
