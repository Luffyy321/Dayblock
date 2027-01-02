# Ajouter tes sprites

1. Dépose les GIF dans ce dossier, sans agrandissement et sur fond transparent.
2. Nomme-les `identifiant_action.gif`, avec les actions `repos`, `attaque`, `blesse`, `ko`.
3. Déclare-les dans `sprites.json`. Seul `repos` est obligatoire.

```json
{
  "apprenti": { "repos": "apprenti_repos.gif", "attaque": "apprenti_attaque.gif" }
}
```

Les combattants regardent vers la droite, les monstres vers la gauche.

Identifiants :

- Combattants : apprenti, bretteuse, colosse, alchimiste, messagere
- Monstres : flemmard, notif, chaussette, scrolleur, snooze, linge, onglet, page
- Gardiens : canape, ecran, deadline, burnout, flemme
- Compagnons : chat, pigeon, chien, herisson, renard, tortue, hibou, dragon
