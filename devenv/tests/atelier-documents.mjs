// Atelier commun des tests du bucket `documents` de QA-L-c (QA-B3, QA-B6,
// PV-17) : fichiers, lignes, dossiers et comptes d'essai marqués, retirés par
// nettoyer(). Base locale seulement. Pas un fichier de test (aucun suffixe
// .test.mjs) : le banc ne le lance pas.
import assert from 'node:assert/strict';
import { clientAnonyme, clientService, psql, sqlTexte as L } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';

export const A = 'etab-alpha';
export const B = 'etab-beta';
export const PDF = Buffer.from('%PDF-1.4\n% fichier d\'essai QA-L-c, aucun contenu réel\n%%EOF\n');
export const AUTRE = Buffer.from('%PDF-1.4\n% remplacement d\'essai QA-L-c\n%%EOF\n');
export const TYPE = { contentType: 'application/pdf' };

export function atelierDocuments(prefixe) {
  const MARQUE = `${prefixe}-${Date.now().toString(36)}`;
  const comptes = [];
  let service = null;
  let n = 0;
  const svc = () => (service ||= clientService());
  const nom = (s) => `${MARQUE}-${s}-${(n += 1)}`;
  const existe = (chemin) => psql(`select count(*) from storage.objects where bucket_id = 'documents' and name = ${L(chemin)};`) === '1';
  const ligne = (doc) => psql(`select coalesce((select etablissement_id || '|' || coalesce(parent_id, '-') || '|' || coalesce(storage_path, '-') from public.documents where id = ${L(doc)}), 'absente');`);
  const proprietaire = (chemin) => psql(`select coalesce((select coalesce(owner_id, '-') from storage.objects where bucket_id = 'documents' and name = ${L(chemin)}), 'absent');`);

  async function contenu(chemin) {
    const { data, error } = await svc().storage.from('documents').download(chemin);
    return error ? null : Buffer.from(await data.arrayBuffer());
  }
  async function lit(client, chemin) {
    const { data, error } = await client.storage.from('documents').download(chemin);
    return error ? null : Buffer.from(await data.arrayBuffer());
  }
  /** Dossier (ligne), réservé aux rôles donnés s'ils le sont. */
  function dossier(etab = A, roles = null) {
    const d = nom('dossier');
    psql(`insert into public.documents (id, etablissement_id, type, nom, roles_visibles)
      values (${L(d)}, ${L(etab)}, 'folder', 'Dossier d''essai', ${roles === null ? 'null' : `array[${roles.map(L).join(',')}]::text[]`});`);
    return d;
  }
  /** Ligne de fichier posée par le rôle de service, sans objet. */
  function ligneSeule(chemin, etab = A, parent = null) {
    const doc = nom('ligne');
    psql(`insert into public.documents (id, etablissement_id, parent_id, type, nom, storage_path, mime_type)
      values (${L(doc)}, ${L(etab)}, ${L(parent)}, 'file', 'essai.pdf', ${L(chemin)}, 'application/pdf');`);
    return doc;
  }
  /** Fichier suivi (objet et ligne), posé par le rôle de service. */
  async function fichierSuivi(etab = A, parent = null) {
    const doc = nom('doc');
    const chemin = `${etab}/${doc}.pdf`;
    const r = await svc().storage.from('documents').upload(chemin, PDF, TYPE);
    assert.equal(r.error, null, `dépôt d'essai : ${r.error?.message}`);
    psql(`insert into public.documents (id, etablissement_id, parent_id, type, nom, storage_path, mime_type)
      values (${L(doc)}, ${L(etab)}, ${L(parent)}, 'file', 'essai.pdf', ${L(chemin)}, 'application/pdf');`);
    return { doc, chemin };
  }
  const droits = (uid, perms) => psql(`insert into public.permissions_utilisateurs (user_id, perms) values (${L(uid)}, ${L(JSON.stringify(perms))}::jsonb)
    on conflict (user_id) do update set perms = excluded.perms;`);
  /** Compte d'essai : compte Auth local, profil, droits personnalisés, session ouverte. */
  async function compteEssai(libelle, role, etabs, perms = null) {
    const email = `${MARQUE}-${libelle}@essai.test`;
    const { data, error } = await svc().auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
    if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
    const uid = data.user.id;
    comptes.push(uid);
    psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
      values (${L(uid)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${etabs.map(L).join(',')}]::text[], true);`);
    if (perms) droits(uid, perms);
    const client = clientAnonyme();
    const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
    if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
    return { id: uid, client };
  }
  async function nettoyer() {
    const objets = psql(`select coalesce(string_agg(name, '|'), '') from storage.objects where bucket_id = 'documents' and name like ${L(`%${MARQUE}%`)};`).split('|').filter(Boolean);
    // Aucune suppression directe dans storage.objects : le Storage local la
    // refuse (storage.protect_delete), tout passe par son API.
    for (let i = 0; i < objets.length; i += 500) await svc().storage.from('documents').remove(objets.slice(i, i + 500));
    psql(`delete from public.documents where id like ${L(`${MARQUE}%`)};
      delete from public.permissions_utilisateurs where user_id in (select id from public.profiles where email like ${L(`${MARQUE}%`)});
      delete from public.profiles where email like ${L(`${MARQUE}%`)};
      delete from public.documents_fichiers_retires where storage_path like ${L(`%${MARQUE}%`)};`);
    for (const uid of comptes) await svc().auth.admin.deleteUser(uid);
    const restes = psql(`select (select count(*) from storage.objects where name like ${L(`%${MARQUE}%`)})
      + (select count(*) from public.documents where id like ${L(`${MARQUE}%`)})
      + (select count(*) from public.profiles where email like ${L(`${MARQUE}%`)})
      + (select count(*) from auth.users where email like ${L(`${MARQUE}%`)})
      + (select count(*) from public.documents_fichiers_retires where storage_path like ${L(`%${MARQUE}%`)});`);
    assert.equal(restes, '0', 'aucun fichier, aucune ligne ni aucun compte d\'essai ne reste');
  }
  return { MARQUE, svc, nom, existe, ligne, proprietaire, contenu, lit, dossier, ligneSeule, fichierSuivi, droits, compteEssai, nettoyer };
}
