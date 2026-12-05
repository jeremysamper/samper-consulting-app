// Matrice effective des documents d'achat et de leurs pièces (P0-B-24-AUDIT,
// prompt, section 10). Script d'investigation, base locale seulement.
//
// Chaque acteur est un vrai compte local (jeton du serveur d'authentification
// local, vrai service Storage). Chaque geste porte sur des documents et des
// pièces d'essai neufs, posés par le rôle de service et marqués MARQUE ; le
// résultat se lit dans la base après le geste (jamais la seule réponse de
// l'API). Tout est retiré à la fin. Aucune IA, aucun service distant.
//
//   node --import ./devenv/scripts/reseau-local.mjs devenv/scripts/audit-p0b24-matrice.mjs
import { clientAnonyme, clientService, connecter, psql, sqlTexte } from '../tests/outils.mjs';
import { MOT_DE_PASSE_LOCAL } from './generer-donnees.mjs';
import crypto from 'node:crypto';

const A = 'etab-alpha';
const B = 'etab-beta';
const L = sqlTexte;
const MARQUE = `essai-p0b24-${Date.now().toString(36)}`;
const PDF = Buffer.from('%PDF-1.4\n% pièce d\'essai P0-B-24, aucun contenu réel\n%%EOF\n');
const TYPE = { contentType: 'application/pdf', upsert: false };
let n = 0;
const nom = (s) => `${MARQUE}-${s}-${(n += 1)}`;
const service = clientService();
const comptes = [];

function doc(etab, { regle = false } = {}) {
  const id = nom('achat');
  psql(`insert into public.achats_documents (id, etablissement_id, numero, lignes, total_ht, total_ttc, regle_le)
    values (${L(id)}, ${L(etab)}, ${L(MARQUE)}, '[{"libelle":"Article d''essai","montantLigne":10}]'::jsonb, 10, 10.81, ${regle ? 'current_date' : 'null'});`);
  return id;
}
async function piece(etab, id) {
  const chemin = `${etab}/achats/${id}/1-essai.pdf`;
  const r = await service.storage.from('documents').upload(chemin, PDF, TYPE);
  if (r.error) throw new Error(`pièce d'essai : ${r.error.message}`);
  return chemin;
}
const ligneDoc = (id) => psql(`select coalesce((select coalesce(regle_le::text, '-') || '|' || coalesce(total_ttc::text, '-') || '|' || coalesce(lignes->0->>'libelle', '-') from public.achats_documents where id = ${L(id)}), 'absent');`);
function inventaire(etab, statut = 'en cours') {
  const id = nom('inv');
  psql(`insert into public.inventaires (id, etablissement_id, date, nom, statut, valeur_totale, lignes)
    values (${L(id)}, ${L(etab)}, current_date, 'Essai P0-B-24', ${L(statut)}, 20, '[{"id":"l1","produit":"Article d''essai","stockTheo":10,"prixUnit":2,"stockReel":10,"valeur":20}]'::jsonb);`);
  return id;
}
const ligneInv = (id) => psql(`select coalesce((select statut || '|' || valeur_totale from public.inventaires where id = ${L(id)}), 'absent');`);
const saisir = (c, inv) => c.rpc('inventaire_saisir_stock', { p_inventaire_id: inv, p_ligne_id: 'l1', p_stock_reel: 3, p_compte_le: new Date().toISOString(), p_client_uuid: crypto.randomUUID() });
const objet = (chemin) => psql(`select count(*) from storage.objects where bucket_id = 'documents' and name = ${L(chemin)};`) === '1';

async function compteEssai(libelle, role, etabs, perms = null) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  comptes.push(data.user.id);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(data.user.id)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${etabs.map(L).join(',')}]::text[], true);`);
  if (perms) psql(`insert into public.permissions_utilisateurs (user_id, perms) values (${L(data.user.id)}, ${L(JSON.stringify(perms))}::jsonb);`);
  const client = clientAnonyme();
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion ${libelle} : ${r.error.message}`);
  return { id: data.user.id, client };
}

// Gestes : chacun rend 'oui' (fait en base), 'non' (rien en base) ou un code.
const GESTES = {
  async lire(c, etab) { const id = doc(etab); const { data } = await c.from('achats_documents').select('id, lignes, total_ttc').eq('id', id); return (data || []).length === 1 ? 'oui' : 'non'; },
  async lirePiece(c, etab) { const id = doc(etab); const p = await piece(etab, id); const { data, error } = await c.storage.from('documents').createSignedUrl(p, 60); return !error && data?.signedUrl ? 'oui' : 'non'; },
  async lirePieceSansDoc(c, etab) { const p = await piece(etab, nom('sansdoc')); const { data, error } = await c.storage.from('documents').createSignedUrl(p, 60); return !error && data?.signedUrl ? 'oui' : 'non'; },
  async lister(c, etab) { const id = doc(etab); await piece(etab, id); const { data } = await c.storage.from('documents').list(`${etab}/achats/${id}`, { limit: 10 }); return (data || []).some((f) => f.id) ? 'oui' : 'non'; },
  async creer(c, etab) { const id = nom('cree'); await c.from('achats_documents').insert({ id, etablissement_id: etab, numero: MARQUE, lignes: [] }); return ligneDoc(id) !== 'absent' ? 'oui' : 'non'; },
  async modifier(c, etab) { const id = doc(etab); await c.from('achats_documents').update({ lignes: [{ libelle: 'modifié', montantLigne: 999 }] }).eq('id', id); return ligneDoc(id).endsWith('|modifié') ? 'oui' : 'non'; },
  async supprimer(c, etab) { const id = doc(etab); await c.from('achats_documents').delete().eq('id', id); return ligneDoc(id) === 'absent' ? 'oui' : 'non'; },
  async deposer(c, etab) { const p = `${etab}/achats/${nom('import')}/1-essai.pdf`; await c.storage.from('documents').upload(p, PDF, TYPE); return objet(p) ? 'oui' : 'non'; },
  async compenser(c, etab) { const p = `${etab}/achats/${nom('import')}/1-essai.pdf`; const r = await c.storage.from('documents').upload(p, PDF, TYPE); if (r.error) return 'sans dépôt'; await c.storage.from('documents').remove([p]); return objet(p) ? 'non' : 'oui'; },
  async retirerPiece(c, etab) { const id = doc(etab); const p = await piece(etab, id); await c.storage.from('documents').remove([p]); return objet(p) ? 'non' : 'oui'; },
  async regler(c, etab) { const id = doc(etab); await c.from('achats_documents').update({ regle_le: new Date().toISOString().slice(0, 10), regle_mode: 'virement' }).eq('id', id); return ligneDoc(id).startsWith('-') ? 'non' : 'oui'; },
  async annulerReglement(c, etab) { const id = doc(etab, { regle: true }); await c.from('achats_documents').update({ regle_le: null, regle_mode: null, regle_note: null }).eq('id', id); return ligneDoc(id).startsWith('-') ? 'oui' : 'non'; },
  async modifierRegle(c, etab) { const id = doc(etab, { regle: true }); await c.from('achats_documents').update({ total_ttc: 99 }).eq('id', id); return ligneDoc(id).includes('|99|') ? 'oui' : 'non'; },
  async compter(c, etab) { const inv = inventaire(etab); await saisir(c, inv); return ligneInv(inv).endsWith('|20') ? 'non' : 'oui'; },
  async compterValide(c, etab) { const inv = inventaire(etab, 'validé'); await saisir(c, inv); return ligneInv(inv).endsWith('|20') ? 'non' : 'oui'; },
  async rouvrirInventaire(c, etab) { const inv = inventaire(etab, 'validé'); await c.from('inventaires').update({ statut: 'en cours' }).eq('id', inv); return ligneInv(inv).startsWith('en cours') ? 'oui' : 'non'; },
  async supprimerInventaire(c, etab) { const inv = inventaire(etab); await c.from('inventaires').delete().eq('id', inv); return ligneInv(inv) === 'absent' ? 'oui' : 'non'; },
  async supprimerRegle(c, etab) { const id = doc(etab, { regle: true }); await c.from('achats_documents').delete().eq('id', id); return ligneDoc(id) === 'absent' ? 'oui' : 'non'; },
};

async function main() {
  const acteurs = [];
  const ajouter = (libelle, client, etab) => acteurs.push({ libelle, client, etab });
  for (const [cle, etab] of [['consultant', A], ['patron_alpha', A], ['resp_cuisine_alpha', A], ['cuisinier_alpha', A], ['serveur_alpha', A],
    ['hote_alpha', A], ['praticien_spa_alpha', A], ['gouvernante_beta', B], ['receptionniste_beta', B], ['patron_multi', B]]) {
    ajouter(cle, await connecter(cle), etab);
  }
  ajouter('consultant non rattaché (Bêta seule), document d\'Alpha', (await compteEssai('consultant-beta', 'consultant', [B])).client, A);
  ajouter('cuisinier avec Inventaire et Modifier personnels', (await compteEssai('cuisinier-perso', 'cuisinier', [A], { inventaire: true, 'manage:inventaire': true })).client, A);
  ajouter('responsable de cuisine, Inventaire et Modifier retirés', (await compteEssai('resp-retire', 'resp_cuisine', [A], { inventaire: false, 'manage:inventaire': false })).client, A);
  ajouter('responsable de cuisine avec Régler les factures personnel', (await compteEssai('resp-regle', 'resp_cuisine', [A], { 'manage:factures_achat': true })).client, A);
  const retire = await compteEssai('retire-maison', 'resp_cuisine', [A]);
  psql(`update public.profiles set etablissement_ids = '{}' where id = ${L(retire.id)};`);
  ajouter('responsable de cuisine retiré de la maison (ancien jeton)', retire.client, A);
  const desactive = await compteEssai('desactive', 'patron', [A]);
  psql(`update public.profiles set actif = false where id = ${L(desactive.id)};`);
  ajouter('patron désactivé (ancien jeton)', desactive.client, A);
  ajouter('patron de Bêta, document d\'Alpha', await connecter('patron_beta'), A);
  ajouter('anonyme', clientAnonyme(), A);
  ajouter('rôle de service', service, A);

  const noms = Object.keys(GESTES);
  const lignes = [`| Acteur | ${noms.join(' | ')} |`, `| --- | ${noms.map(() => '---').join(' | ')} |`];
  for (const a of acteurs) {
    const res = [];
    for (const g of noms) {
      try { res.push(await GESTES[g](a.client, a.etab)); } catch (e) { res.push(`erreur ${String(e.message).slice(0, 40)}`); }
    }
    lignes.push(`| ${a.libelle} | ${res.join(' | ')} |`);
  }
  console.log(lignes.join('\n'));
}

try {
  await main();
} finally {
  const objets = psql(`select coalesce(string_agg(name, '|'), '') from storage.objects where bucket_id = 'documents' and name like ${L(`%${MARQUE}%`)};`).split('|').filter(Boolean);
  for (let i = 0; i < objets.length; i += 100) await service.storage.from('documents').remove(objets.slice(i, i + 100));
  psql(`delete from public.achats_documents where id like ${L(`${MARQUE}%`)} or numero = ${L(MARQUE)};
    delete from public.inventaires where id like ${L(`${MARQUE}%`)};
    delete from public.inventaire_saisies_offline where inventaire_id like ${L(`${MARQUE}%`)};
    delete from public.journal_activite where ligne_id like ${L(`${MARQUE}%`)};
    delete from public.permissions_utilisateurs where user_id in (select id from public.profiles where email like ${L(`${MARQUE}%`)});
    delete from public.profiles where email like ${L(`${MARQUE}%`)};`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
  const restes = psql(`select (select count(*) from storage.objects where name like ${L(`%${MARQUE}%`)})
    + (select count(*) from public.achats_documents where id like ${L(`${MARQUE}%`)} or numero = ${L(MARQUE)})
    + (select count(*) from public.inventaires where id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.inventaire_saisies_offline where inventaire_id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.journal_activite where ligne_id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.profiles where email like ${L(`${MARQUE}%`)})
    + (select count(*) from auth.users where email like ${L(`${MARQUE}%`)});`);
  console.log(`restes après nettoyage : ${restes}`);
}
