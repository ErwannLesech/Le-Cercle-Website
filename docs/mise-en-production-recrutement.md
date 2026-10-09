# Mise en production du recrutement

Ce document liste **ce qu'il reste à faire avant d'ouvrir le formulaire de
recrutement au public**, et détaille surtout la **feuille de route pour créer une
adresse mail du Cercle** (par exemple `recrutement@lecercle.fr`) **et envoyer les
notifications depuis cette adresse**.

Le fonctionnement du bot Discord et le détail des réglages SMTP sont dans
[`notifications-recrutement.md`](notifications-recrutement.md). Ici : ce qu'il
faut décider, dans quel ordre, et comment vérifier.

## Où on en est

| Élément | En développement (aujourd'hui) | À faire pour la production |
| --- | --- | --- |
| Envoi des emails | Compte Gmail personnel (`lesech.erwann@gmail.com`) avec un mot de passe d'application | Adresse **du Cercle**, sur le nom de domaine du Cercle |
| Bot Discord | Selon la configuration locale | Bot et salon de production, application détenue par une équipe |
| Adresse IP des visiteurs | Vue derrière le proxy de développement | `FORWARDED_ALLOW_IPS` à régler (voir la checklist) |
| Base de données | Contrainte de rôles remplacée à la main | Même correction si la base de production existe déjà |

Pourquoi ne pas rester sur le Gmail personnel en production :

- les candidats verraient (ou pourraient deviner) une adresse personnelle au lieu
  de celle du Cercle ;
- le service dépendrait du compte d'une seule personne : si elle change de mot de
  passe, quitte le projet ou supprime le mot de passe d'application, les emails
  cessent ;
- des mails de `@gmail.com` envoyés « au nom » d'un autre domaine partent
  facilement en indésirables.

---

## Feuille de route : créer l'adresse mail du Cercle et envoyer depuis celle-ci

Comptez **une à deux heures de travail**, mais **prévoyez 24 à 48 h de délai** :
les changements de DNS (étape 5) peuvent mettre du temps à se propager.

### Étape 1. Confirmer le nom de domaine

Le site affiche pour l'instant `contact.lecercle1@gmail.com` (boîte Gmail, cf.
`frontend/src/data/socials.ts`) : le **nom de domaine réel n'est pas encore confirmé** (point ouvert du DAT §3.5, à
trancher avec le client).

À établir avant toute chose :

- Quel est le nom de domaine du Cercle (`lecercle.fr` ou autre) ?
- Est-il **déjà acheté**, et **au nom de qui** ? (Idéalement de l'association ou
  du fondateur, pas d'un prestataire.)
- **Où se gèrent ses DNS** (chez le bureau d'enregistrement : OVH, Gandi, IONOS,
  Cloudflare…) et qui a le mot de passe ?

Sans accès à la zone DNS, il est impossible d'authentifier les emails (étape 5).

### Étape 2. Choisir où héberger la boîte mail

Trois solutions courantes. Le code du site fonctionne avec toutes : il parle
simplement SMTP.

| Option | Principe | Pour | Contre |
| --- | --- | --- | --- |
| **A. Google Workspace** | Vraies boîtes Gmail sur le domaine du Cercle | Interface Gmail que l'équipe connaît, très bonne délivrabilité, agenda et Drive en plus | Payant par utilisateur ; les mots de passe d'application doivent être autorisés par l'administrateur |
| **B. Boîte mail chez l'hébergeur du domaine** (OVH, Gandi, Infomaniak, IONOS…) | Une ou plusieurs boîtes incluses ou peu chères | Simple, souvent le moins cher | Interface plus basique ; la délivrabilité dépend de l'hébergeur |
| **C. Service d'envoi dédié** (Brevo, Mailjet, Postmark…) + une adresse de réception | Le site envoie par le service, les réponses arrivent dans une boîte existante | Meilleure délivrabilité pour les envois automatiques, statistiques d'envoi | Un service de plus à gérer ; il faut quand même une boîte pour recevoir |

Les tarifs et offres changent : les comparer au moment du choix.

**Recommandation :** **B** si le budget est serré et que l'équipe se contente d'un
webmail simple, **A** si l'équipe veut travailler dans Gmail. **C** seulement si
un jour le volume d'envoi devient important (peu probable : le mapping de la base
prévoit environ 20 à 200 candidatures par an).

### Étape 3. Créer la boîte et décider qui la reçoit

1. Créer la boîte `recrutement@<domaine>` chez le fournisseur choisi.
2. Décider **qui lit les candidatures** : soit une personne, soit plusieurs
   membres de l'équipe. Dans `RECRUITMENT_EMAIL_TO`, on peut lister plusieurs
   adresses séparées par des virgules : chacune reçoit chaque candidature.
3. Prévoir un **plan de continuité** : au moins deux personnes doivent avoir accès
   à la boîte d'envoi et savoir changer son mot de passe.

À noter : l'adresse d'envoi (`SMTP_USER`) et les adresses qui reçoivent
(`RECRUITMENT_EMAIL_TO`) sont deux réglages distincts. Le candidat, lui, n'écrit
jamais à `recrutement@` : le bouton « Répondre » du mail reçu écrit directement à
l'adresse que le candidat a donnée (quand c'est une adresse mail).

### Étape 4. Récupérer les identifiants d'envoi (SMTP)

Selon l'option choisie, dans l'aide du fournisseur :

- **A (Google Workspace)** : hôte `smtp.gmail.com`, port `587`, sécurité
  `starttls`, identifiant = l'adresse Workspace complète, mot de passe = un
  **mot de passe d'application** créé **depuis ce compte** (validation en deux
  étapes requise ; si l'option n'apparaît pas, l'administrateur Workspace doit
  l'autoriser).
- **B (hébergeur)** : chercher « paramètres SMTP » ou « configurer un client
  mail » dans son aide : elle donne l'hôte, le port (587 ou 465) et le type de
  sécurité. L'identifiant est l'adresse complète et le mot de passe celui de la
  boîte.
- **C (service d'envoi)** : créer un compte, puis relever dans son tableau de
  bord les identifiants **SMTP** (souvent une « clé SMTP » qui sert de mot de
  passe).

### Étape 5. Authentifier le domaine (SPF, DKIM, DMARC)

Sans cette étape, les mails du site risquent fort d'arriver **en indésirables**
ou d'être refusés. Ce sont trois enregistrements à ajouter dans la zone DNS du
domaine (chez le bureau d'enregistrement de l'étape 1) :

| Enregistrement | À quoi il sert | D'où vient sa valeur |
| --- | --- | --- |
| **SPF** | Liste les serveurs autorisés à envoyer des mails pour le domaine | Donnée par le fournisseur de la boîte (à copier telle quelle) |
| **DKIM** | Signe chaque mail pour prouver qu'il n'a pas été modifié ni falsifié | Donnée par le fournisseur (une clé à copier ; il faut souvent d'abord « activer » la signature dans son interface) |
| **DMARC** | Dit aux destinataires quoi faire des mails qui échouent aux deux tests | À créer : un enregistrement TXT nommé `_dmarc` |

Pour DMARC, commencer en mode observation, sans rien bloquer :

```
Nom  : _dmarc
Type : TXT
Valeur : v=DMARC1; p=none; rua=mailto:recrutement@<domaine>
```

Après quelques semaines sans problème, on peut durcir la consigne (`p=quarantine`).

Point clé : **l'adresse expéditrice du mail (`SMTP_FROM`) doit être sur le domaine
authentifié.** Un mail « de `recrutement@lecercle.fr` » envoyé par un serveur qui
n'est pas autorisé pour ce domaine sera mal classé.

### Étape 6. Renseigner le `.env` de production

Sur le serveur, jamais dans le dépôt :

```env
SMTP_HOST=<serveur donné par le fournisseur>
SMTP_PORT=587
SMTP_SECURITY=starttls
SMTP_USER=recrutement@<domaine>
SMTP_PASSWORD=<mot de passe ou mot de passe d'application>
SMTP_FROM=Le Cercle <recrutement@<domaine>>
RECRUITMENT_EMAIL_TO=<adresse 1>, <adresse 2>
```

(Port 465 avec `SMTP_SECURITY=ssl` si le fournisseur l'impose.) Puis recréer le
backend :

```bash
docker compose up -d --force-recreate --no-deps backend
```

### Étape 7. Tester la délivrabilité

1. Lancer le test de l'étape 9 de
   [`notifications-recrutement.md`](notifications-recrutement.md) : le log doit
   afficher `équipe prévenue par email`.
2. Envoyer une vraie candidature de test depuis le site, et vérifier l'arrivée dans
   **la boîte de réception** (pas les indésirables) chez au moins **Gmail et
   Outlook**.
3. Dans Gmail : ouvrir le mail → menu `⋮` → **Afficher l'original**. Les trois
   lignes `SPF`, `DKIM` et `DMARC` doivent indiquer **`PASS`**.
4. Facultatif : envoyer un mail de test à l'adresse fournie par
   <https://www.mail-tester.com> ; viser une note d'au moins 9/10.
5. Supprimer ensuite les candidatures de test de la base.

### Étape 8. Retirer l'accès du compte Gmail personnel

Une fois la nouvelle adresse en service :

- supprimer le mot de passe d'application « Le Cercle Recrutement » du compte
  personnel (<https://myaccount.google.com/apppasswords>) ;
- retirer les identifiants Gmail personnels de tout `.env` (développement compris)
  ou les remplacer par la boîte du Cercle.

---

## Checklist avant ouverture au public

**Notifications**

- [ ] Adresse mail du Cercle créée, DNS authentifiés (SPF, DKIM, DMARC), test `PASS`.
- [ ] `.env` de production renseigné (bloc de l'étape 6), backend recréé.
- [ ] Bot Discord de production : application détenue par une **équipe** Discord
      (pas un compte personnel), **Public Bot désactivé**, jeton dans le `.env` du
      serveur uniquement.
- [ ] Salon `#candidatures` **privé**, visible des seuls recruteurs, et le bot y
      est autorisé **explicitement** (voir le « piège classique » du guide du bot).
- [ ] Message de test reçu **sur Discord et par email**.

**Sécurité et anti-spam**

- [ ] `FORWARDED_ALLOW_IPS` défini sur le serveur : l'adresse du reverse proxy, ou
      `*` seulement si le port du backend n'est pas joignable directement de
      l'extérieur. Sans cela, **tous les visiteurs partagent le plafond de 5
      candidatures par heure**.
- [ ] Site en HTTPS et `SESSION_COOKIE_SECURE=true`.
- [ ] Aucun secret dans le dépôt ; les fichiers `.env` réels restent hors de git.

**Base de données**

- [ ] Si la base de production a été créée avant l'extension à 9 rôles : remplacer
      la contrainte de `applications.role_sought` (commande SQL fournie dans le
      `README.md`, section « Réinitialiser la base »).
- [ ] Aucune candidature de test restante.

**Données personnelles (RGPD)**

- [ ] La politique de confidentialité mentionne que les candidatures transitent par
      **Discord** et par le **fournisseur de messagerie** choisi.
- [ ] Un contact RGPD est désigné (souvent le fondateur) pour les demandes
      d'accès et de suppression.
- [ ] La durée de conservation (12 mois par défaut) est validée par le client ; le
      texte affiché sur le formulaire (`RETENTION_MONTHS` dans
      `frontend/src/data/recruitment.ts`) reste aligné sur `APPLICATION_RETENTION_DAYS`.

**Exploitation**

- [ ] Quelqu'un sait lire les logs (`docker compose logs backend`) et repérer une
      ligne `notification … échouée`. Une candidature dont la notification échoue
      **reste enregistrée en base** : elle n'est pas perdue, mais l'équipe n'est pas
      prévenue tant que la liste d'administration n'existe pas.

## Décisions à valider avec le client

Ces points s'écartent du DAT signé ou le complètent ; ils sont aussi listés dans
le classeur de mapping de la base (onglet « Points ouverts », n° 10, 14 et 15) :

1. **Rôles proposés** : 9 rôles au lieu des 4 du DAT §4.1.6 (joueur, coach,
   analyste, manager, staff, community manager, créateur, design & vidéo, autre).
2. **Notification de l'équipe** : bot Discord **et** email (le DAT évoquait
   « email ou webhook Discord »).
3. **Durée de conservation** des candidatures non acceptées : 12 mois proposés (le
   DAT évoque 12 à 24 mois).
4. **Nom de domaine et hébergeur de la messagerie** (étapes 1 et 2 ci-dessus).

## Ce qui n'est pas encore fait

- La **liste des candidatures dans l'espace d'administration** (statut nouveau /
  accepté / refusé, notes). Tant qu'elle n'existe pas, Discord et l'email sont les
  seuls endroits où l'équipe voit les candidatures.
- Le passage d'une candidature « Créateur » acceptée vers la page Créateurs.
