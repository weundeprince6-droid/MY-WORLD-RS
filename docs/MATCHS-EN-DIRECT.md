# Matchs en direct (Lecteur Pro)

Onglet « ⚽ Matchs en direct » de `public/television.html`.

- Le Worker `cloudflare-matchs/worker.js` (`https://lecteur-pro-matchs.weundeprince6.workers.dev/`) lit la liste publique de Kooralive
  (`/matches?day=yesterday|today|tomorrow`) et trouve l'adresse du lecteur vidéo seul d'un match (`/player?u=<page du match>`).
- Le lecteur affiche la liste des matchs ; un clic ouvre **seulement le lecteur vidéo** (sans menus ni bandeaux du site), avec choix du serveur
  et plein écran réel. « 🌐 Site complet » ouvre l'ancien affichage du site Kooralive en secours.
- Si Kooralive change l'apparence de ses pages ou ses domaines (`pinkshooters.com`), adapter `parseMatches`, `parsePlayer` et `PAGE_HOSTS`.

## Plusieurs sources de matchs

La liste des matchs vient de plusieurs sites de la même famille, fusionnés par le Worker `cloudflare-matchs` :

1. **Kooralive** (prioritaire, heures de Riyad)
2. **live-sport-tv.net** (heures de Riyad)
3. **live24sport.net** (heures du Caire)

- Un match présent sur plusieurs sites n'apparaît qu'une fois : les informations de Kooralive gardent la priorité, les autres sites ne complètent que ce qui manque (lien, logos, compétition).
- Le lien de l'autre site est gardé comme source de secours (bouton « ↻ Autre source » dans le lecteur de match).
- Toutes les heures sont ramenées à l'heure de Riyad par le Worker, puis converties à l'heure de l'appareil par le lecteur.
- Pour ajouter un site : une ligne dans `SOURCES` (adresse + fuseau) et son nom d'hôte dans `PAGE_HOSTS`, dans `cloudflare-matchs/worker.js`.

## VelKoora : football, basketball, historique, buteurs

Le Worker `lecteur-pro-matchs` lit aussi VelKoora (heures en UTC, converties côté lecteur). Toutes ces routes sont réservées aux abonnés (jeton `lps_…`).

| Route | Rôle | Cache |
|---|---|---|
| `/football` | scores, minute et statut du jour | 10 s |
| `/events?m=<slug>` | buts d'un match (minute, buteur, passeur, penalty, csc) | 15 s |
| `/basket` | scores et programme du basketball | 15 s |
| `/history?date=AAAA-MM-JJ` | tous les matchs d'une date passée (depuis 2020, jusqu'à J+8) | 1 h si plus de 2 jours, sinon 15 s |

Côté lecteur :
- **📅 Historique** : choix de la date (calendrier, ◀ ▶), recherche d'équipe, clic sur un match = détail des buts. Les championnats prestigieux (Ligue des champions, Premier League, Liga, Serie A, Bundesliga, Ligue 1…) passent en premier ; les autres sont repliés. L'ordre est dans le tableau `matchsPrestige`.
- **Traduction** : les noms arabes/anglais sont rendus en français (dictionnaires + translittération, `matchsFr`) ; les grands championnats ont leur nom français via `matchsLigues` (id → nom).
- **Alertes de but** : minute et buteur affichés dans la bande et l'alerte.

Points à surveiller : VelKoora peut bloquer les serveurs Cloudflare (le lecteur affiche alors « Impossible de charger ») ; l'application Windows doit être réinstallée pour chaque évolution.
