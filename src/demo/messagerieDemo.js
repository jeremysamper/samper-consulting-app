// Messages privés dans la démo : mêmes règles que la migration 20261226c
// (messagerie_relations et ce qui la lit, politique pm_insert).
const masqueDans = (db, etab, id) => ['planning_masques', 'demo_connexion_masques']
  .some((t) => (db[t] || []).some((m) => m.etablissement_id === etab && m.user_id === id));

// Les personnes que `moi` voit : { id, etablissements, ouvert }.
export function relationsMessagerie(db, moi) {
  const profils = db.profiles || [];
  const p = profils.find((x) => x.id === moi);
  if (!p || p.actif === false) return [];
  const miens = (db.etablissements || [])
    .filter((e) => e.actif !== false && (p.etablissement_ids || []).includes(e.id)).map((e) => e.id).sort();
  const correspondants = new Set((db.private_messages || [])
    .filter((m) => m.sender_id === moi || m.recipient_id === moi)
    .map((m) => (m.sender_id === moi ? m.recipient_id : m.sender_id)));
  return profils.filter((x) => x.id !== moi).flatMap((x) => {
    const communs = miens.filter((e) => (x.etablissement_ids || []).includes(e));
    const ouverts = x.actif === false ? [] : communs.filter((e) => !masqueDans(db, e, x.id) && !masqueDans(db, e, moi));
    if (ouverts.length) return [{ id: x.id, etablissements: ouverts, ouvert: true }];
    if (!correspondants.has(x.id) || communs.some((e) => masqueDans(db, e, x.id))) return [];
    return [{ id: x.id, etablissements: communs, ouvert: false }];
  });
}

export function creerRpcMessagerie() {
  return {
    messagerie_contacts: (ctx) => relationsMessagerie(ctx.db, ctx.uid).map((r) => {
      const p = ctx.db.profiles.find((x) => x.id === r.id);
      return { user_id: r.id, prenom: p.prenom, nom: p.nom, role: p.role, etablissements: r.etablissements, ouvert: r.ouvert };
    }),
    messagerie_non_lus: (ctx) => {
      const vus = new Set(relationsMessagerie(ctx.db, ctx.uid).map((r) => r.id));
      return (ctx.db.private_messages || []).filter((m) => m.recipient_id === ctx.uid && !m.read_at && vus.has(m.sender_id)).length;
    },
    messagerie_peut_ecrire: (ctx, a) => relationsMessagerie(ctx.db, ctx.uid).some((r) => r.ouvert && r.id === a.p_destinataire),
  };
}

export function refusMessagePrive(type, table, nouvelle, { db, uid }) {
  if (table !== 'private_messages' || type !== 'INSERT') return null;
  const permis = nouvelle?.sender_id === uid && relationsMessagerie(db, uid).some((r) => r.ouvert && r.id === nouvelle.recipient_id);
  return permis ? null : Object.assign(new Error('new row violates row-level security policy for table "private_messages"'), { code: '42501' });
}
