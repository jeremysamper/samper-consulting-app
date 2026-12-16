// Filtre de la grille et du pointage par groupe (lot E : sorti de
// Planning.jsx) : fonctions du rendu, sans hook.
export function filtreDesGroupes({
  activeTab, canWrite, employees, estComptePoste, groupeDeId, groupeFiltre, groupesActifs,
  groupesEtab, mesGroupesPoste, user
}) {
  // ─── Groupes : filtre et sections ───
  // Un compte partagé qui ne gère pas le planning ne voit au pointage que ses
  // groupes ; partout ailleurs, tous les groupes.
  const groupesPointage = groupesActifs && estComptePoste && !canWrite
    ? groupesEtab.groupes.filter(g => mesGroupesPoste.has(g.id))
    : groupesEtab.groupes;
  const groupesProposes = activeTab === 'pointage' ? groupesPointage : groupesEtab.groupes;
  const aSansGroupe = groupesActifs && employees.some(e => !groupeDeId(e.id));
  const restreintPoste = activeTab === 'pointage' && groupesActifs && estComptePoste && !canWrite;
  const groupeParDefaut = activeTab === 'planning' && groupesActifs && groupesProposes.length > 1
    ? (groupesProposes.find(g => g.id === groupeDeId(user.id)) || groupesProposes[0]).id
    : 'tous';
  const filtreEffectif = groupeFiltre == null
    ? groupeParDefaut
    : groupeFiltre !== 'tous' && !groupesProposes.some(g => g.id === groupeFiltre) && groupeFiltre !== 'sans'
      ? 'tous' : groupeFiltre;
  const passeFiltre = (userId) => {
    if (!groupesActifs) return true;
    const gid = groupeDeId(userId);
    if (restreintPoste && userId !== user.id && !mesGroupesPoste.has(gid)) return false;
    if (filtreEffectif === 'tous') return true;
    if (filtreEffectif === 'sans') return !gid;
    return gid === filtreEffectif;
  };
  // Découpe une liste en sections par groupe (ordre des groupes, « Sans groupe »
  // à la fin). Sans groupes ou avec un filtre posé : une seule section sans titre.
  const enSections = (items, userIdOf) => {
    if (!groupesActifs || filtreEffectif !== 'tous') return [{ id: null, nom: null, items }];
    const sections = groupesEtab.groupes.map(g => ({ id: g.id, nom: g.nom, items: items.filter(it => groupeDeId(userIdOf(it)) === g.id) }));
    sections.push({ id: 'sans', nom: 'Sans catégorie', items: items.filter(it => !groupeDeId(userIdOf(it))) });
    return sections.filter(s => s.items.length > 0);
  };
  const ongletsGroupes = groupesActifs && (groupesProposes.length + (aSansGroupe && !restreintPoste ? 1 : 0)) > 1
    ? [
        { id: 'tous', label: restreintPoste ? 'Mes catégories' : 'Tous' },
        ...groupesProposes.map(g => ({ id: g.id, label: g.nom })),
        ...(aSansGroupe && !restreintPoste ? [{ id: 'sans', label: 'Sans catégorie' }] : []),
      ]
    : null;
  return {
    enSections, filtreEffectif, ongletsGroupes, passeFiltre
  };
}
