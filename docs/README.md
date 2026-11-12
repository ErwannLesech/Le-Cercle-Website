# Documentation de cadrage

- `DAT_Le_Cercle_v1.3.docx` - Document d'Architecture Technique
  (référence contractuelle du projet)
- `DAT_Le_Cercle_v1.2.docx` - version précédente, conservée pour
  l'historique
- Roadmap indicative : voir §9 du DAT
- `equipes.md` - page Équipes : l'anneau des équipes, la fiche d'une équipe
  (composition, palmarès, chronologie) et l'administration qui la remplit
- `joueurs-riot.md` - équipes, fiches joueurs et classement SoloQ :
  comment la base se remplit depuis l'API Riot, à quel rythme, et comment
  déclencher une synchronisation à la main
- `notifications-recrutement.md` - créer le bot Discord et configurer
  l'email qui préviennent l'équipe à chaque candidature
- `mise-en-production-recrutement.md` - feuille de route pour créer l'adresse
  mail du Cercle, envoyer depuis celle-ci, et checklist avant ouverture au public
- `annonce-actualites-discord.md` - annonce d'une actualité dans un salon Discord par le bot du
  classement, après quelques minutes de publication
- `roles-administration.md` - rôles (rédacteur, manager, manager d'équipe) et page Permissions
- `journal-audit.md` - journal des modifications pour la modération (texte avant/après),
  périmètre, RGPD et conservation
- `deploiement-vps.md` - mise en production sur un VPS : Docker Compose,
  PostgreSQL en conteneur, reverse proxy Caddy (HTTPS), sauvegardes
- `sauvegardes.md` - sauvegardes des bases (production et recette) : cron du VPS, rapatriement
  quotidien sur le poste d'Erwann, conservation alignée sur la politique de confidentialité, restauration
- `recette.md` - environnement de recette sur un sous-domaine du même VPS (copie indépendante
  pour les testeurs, Stripe en mode test, Riot et Twitch coupés)
- `legal.md` - pages légales (mentions, CGU, confidentialité, cookies), pied de
  page, données collectées, points à traiter avant la production, et pistes
  tracking / boutique / monétisation
- `organigramme.md` - organigramme en cercle de l'accueil : pôles, liaison aux fiches joueur,
  page d'administration
- `coaching.md` - coaching payant (Lot 2) : coachs, agenda, réservation, Stripe Connect,
  mineurs, administration, variables, recette et procédure de passage en production
- `coaching-cahier-des-charges.md` - cahier des charges du coaching (v1.0), base de développement
- `a-faire.md` - ce qui reste à compléter avant l'ouverture au public (placeholders,
  comptes à créer, points à valider avec le client)
- `riot-legal-disclaimer.txt` - mention légale obligatoire à afficher
  sur le site tant que l'intégration Riot API est active

Toute décision de développement doit rester cohérente avec le DAT. Les
points encore ouverts sont listés en §10 et repris dans `CLAUDE.md` à la
racine du dépôt, pour que Claude Code les ait en tête à chaque session.
