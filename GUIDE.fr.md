# sepia — guide d'utilisation

[English](GUIDE.md)

sepia configure [pi](https://pi.dev) pour qu'il se comporte comme Claude Code : modes de
permission avec classifieur automatique, subagents, messagerie entre agents, orchestration
« ultracode », bascule de provider en cours de session, navigateur Playwright branché.

Tout vit dans ce dépôt. `task apply` fusionne la configuration dans `~/.pi/agent` sans jamais
écraser une valeur que tu as changée, ni rajouter ce que tu as retiré de ce qui élargit ce que
l'agent peut faire (une règle `allow`, un outil, un serveur MCP).

## Démarrer

pi vient avec le dépôt : `package.json` en épingle la version, `task setup` l'installe dans
`node_modules`, et `bin/pi` le lance.

```bash
devbox shell
```

```bash
task setup
```

```bash
task apply
```

```bash
task doctor
```

`devbox shell` installe les outils du dépôt (node, task, ripgrep, fd ; `devbox install` fait
la même chose sans ouvrir de shell) et met le dossier `bin/` du dépôt en tête du `PATH`.
`task doctor` affiche la version de pi, l'état du serveur Playwright et les forfaits connectés.
Lance ensuite `pi` dans le dossier d'un projet.

ripgrep et fd, que les outils `grep` et `find` de pi lancent, sont ceux de devbox (avec le
dépôt ; le binaire autonome lance les siens) tant que ton dossier d'agent n'en contient pas : pi prend d'abord `~/.pi/agent/bin/rg` et
`~/.pi/agent/bin/fd` s'ils existent (pi les y télécharge quand il n'en trouve aucun dans le
`PATH`), et seulement ensuite ceux du `PATH`.

Quel pi répond quand tu tapes `pi` :

| Où | Ce que `pi` lance |
|---|---|
| dans un shell devbox du dépôt (`devbox shell`, `devbox run`) | `bin/pi` : le pi épinglé par le dépôt, celui avec lequel ses tests tournent, sur le node de devbox |
| partout ailleurs | le pi que ton `PATH` trouve, si tu en as installé un sur ta machine : par exemple l'installation gérée de pi (`~/.local/bin/pi`), à la version qu'elle se donne par `pi update`. Sans pi installé, la commande n'existe pas hors de devbox |

Les deux lisent le même dossier d'agent (`~/.pi/agent`) et chargent sepia depuis ce dépôt :
`task apply` vaut pour l'un comme pour l'autre. Une installation de pi sur ta machine reste
donc valable hors de devbox ; elle peut seulement être à une autre version que celle que le
dépôt a testée.

`pi update` suit la même règle. Dans un shell devbox, c'est le pi du dépôt qui répond :
d'après le code de pi (lu, pas exécuté), il demande la dernière version à `pi.dev` et, s'il y
en a une plus récente, dit qu'il ne peut pas se mettre à jour lui-même ; sa version se change
par `task pin`. Hors de devbox, c'est le pi installé sur ta machine qui se met à jour.

Pour avoir le pi du dépôt partout, fais un lien symbolique vers `bin/pi` dans un dossier de
ton `PATH` :

```bash
ln -s /chemin/du/dépôt/bin/pi ~/bin/pi
```

Il faut un lien symbolique : `bin/pi` cherche pi à côté de l'endroit où il se trouve vraiment,
et une copie ou un lien physique (`ln` sans `-s`) le chercherait au-dessus du dossier où tu
l'as posé. Il lui faut aussi `node` (22.19 ou plus) dans le `PATH`. Tant que `task setup` n'a pas
tourné, `bin/pi` s'arrête en disant de le lancer.

## Connecter les forfaits

Dans pi, `/login` puis le provider. Depuis un terminal : `pi auth login <provider>`.

| Forfait | Provider pi | Connexion |
|---|---|---|
| Codex (ChatGPT Plus/Pro) | `openai-codex` | navigateur |
| OpenCode Go | `opencode-go` | clé d'API |
| Kimi For Coding | `kimi-coding` | navigateur ou clé |
| Z.AI Coding Plan | `zai` | clé d'API |
| Claude Pro/Max | `anthropic` | navigateur |

Claude : pi prévient que l'abonnement utilisé depuis un harness tiers est facturé au token en
« extra usage », pas sur les limites du forfait. C'est le choix retenu ici, en connaissance de
cause.

Les identifiants sont stockés par pi dans `~/.pi/agent/auth.json`. sepia interdit à l'agent
de lire ce fichier.

## Changer de modèle ou de provider en cours de session

| Geste | Effet |
|---|---|
| `/provider` | choisir un provider, puis un de ses modèles |
| `/provider zai` | choisir parmi les modèles de ce provider |
| `/provider zai/glm-5.3` | basculer directement |
| `/model` | recherche floue dans tous les modèles |
| `Ctrl+P` | modèle suivant de la liste courte (`/scoped-models` pour la composer) |
| `Ctrl+S` dans `/model` | enregistrer comme modèle par défaut |
| `Alt+T` | niveau de réflexion suivant |

La session garde son historique à travers la bascule.

### Endpoint custom

`/provider add` pose les questions une à une : identifiant, URL de base, protocole (Chat
Completions, Responses, Anthropic Messages, Gemini), origine de la clé, puis interroge
l'endpoint pour lister ses modèles et te laisse retirer ceux dont tu ne veux pas. Le résultat
est écrit dans `~/.pi/agent/models.json`.

La clé n'est jamais saisie ni écrite : l'assistant enregistre le nom d'une variable
d'environnement (`"apiKey": "$MA_VARIABLE"`), ou laisse la clé à `/login`. Le nom de la
variable s'écrit en majuscules, chiffres et `_` : toute autre saisie est refusée sans être
écrite ni réaffichée, pour qu'une clé collée là par erreur n'aille ni dans `models.json` ni à
l'écran. Pour lister les modèles, `/provider add` n'interroge que l'adresse saisie : si
l'endpoint redirige, la redirection n'est pas suivie (la clé partirait avec), l'hôte et le
chemin de la cible sont indiqués et les modèles se saisissent à la main.

L'URL de base ne contient qu'un hôte et un chemin : avec des identifiants
(`utilisateur:clé@hôte`), des paramètres (`?key=…`) ou un `#`, elle est refusée sans être
réaffichée ni écrite. Si la découverte échoue, le message nomme l'endpoint par son adresse et
dit le genre d'échec (code HTTP, code réseau, réponse qui n'est pas du JSON), jamais le texte
de l'erreur, qui citerait la clé ou la réponse. Une clé coupée par un saut de ligne est
signalée par le nom de sa variable ; un saut de ligne en fin de clé est retiré à l'envoi, sans
message. Un endpoint dont l'adresse de base exige un paramètre ne peut donc pas être ajouté par
la commande, et l'écrire à la main dans `models.json` ne suffit pas : les clients OpenAI et
Anthropic de pi ajoutent leur chemin derrière le paramètre.

`/provider remove` supprime un endpoint, `/provider list` montre ce qui est disponible.
`models.json` est lu comme pi le lit (marque d'ordre des octets, commentaires `//`, virgule
avant une accolade fermante). S'il contient des commentaires, `/provider add` et
`/provider remove` ne le réécrivent pas, pour ne pas les effacer : ils le disent, et le
fichier est à modifier à la main.

Seul le provider ajouté, remplacé ou supprimé change dans le fichier : les autres, leur ordre,
leur indentation et le reste du fichier restent octet pour octet. L'écriture se fait sous le
verrou que pi pose sur ses fichiers (un dossier `models.json.lock` à côté du fichier), en
remplaçant le fichier d'un coup (un lien `models.json` reste un lien, sa cible est remplacée,
en mode 0600). Si `models.json` a changé pendant que tu répondais aux questions (modifié à la
main, ou par une autre session), rien n'est écrit : la commande le dit, et il suffit de la
relancer.

Quand une clé est enregistrée par sepia (ce que fera l'assistant de l'interface), elle va dans
`auth.json`, écrite comme pi l'écrit (même verrou, mode 0600 à la création), comme clé
littérale : pi remplace `$VAR` et `${VAR}` dans une clé stockée et exécute une clé qui commence
par `!`, alors sepia l'échappe (`$` doublé, `!` initial écrit `$!`) et pi la relit telle que tu
l'as saisie. Une clé qui contient `sk-ant-oat` (un jeton d'abonnement Claude) destinée à une
autre adresse que celle d'Anthropic est signalée : pi l'envoie là-bas en se présentant comme
Claude Code. Si la clé ne peut pas être écrite après la définition, la définition est remise
comme elle était ; une clé n'est jamais laissée sans son provider.

## Fournisseurs et imports dans les réglages

Ouvre la roue dentée ou appuie sur `Ctrl+,`, puis choisis **Fournisseurs et modèles**. Ajoute un
fournisseur intégré ou une adresse compatible OpenAI, Anthropic ou Google. Pour une adresse
personnalisée, tu peux rechercher les modèles ou saisir leurs identifiants. Vérifie la fenêtre
de contexte, le raisonnement et la prise en charge des images avant d’enregistrer. Un prix
inconnu est affiché comme tel.

Une clé saisie passe une fois par le canal réservé aux identifiants ; le champ est ensuite
vidé. Sepia la conserve dans son propre dossier d’agent, sans modifier la configuration d’un
autre outil. La recherche de modèles ne suit pas les redirections. Avant d’envoyer une clé
en HTTP sans chiffrement au-delà des destinations locales, l’interface nomme la destination
et demande confirmation. Modifier la clé ou le formulaire invalide cet accord. Une
configuration modifiée ailleurs impose de l’actualiser.

Pour les abonnements pris en charge, **Se connecter à ce fournisseur** démarre une connexion
propre à Sepia. Suis le lien, le code ou la question proposés. Tu peux annuler ; si la requête
échoue, l’interface continue à vérifier si le serveur a annulé ou terminé l’opération. Fermer
les réglages vide les identifiants saisis et annule une connexion encore en attente lorsque
c’est possible. Un compte déjà enregistré n’est pas supprimé par la fermeture du panneau ni
par l’annulation de son actualisation ultérieure.

Après l’enregistrement ou la connexion, une proposition **Créer un profil** conserve le
fournisseur et le modèle choisis. Ouvre-la, nomme le profil et vérifie son classifieur des
actions, puis enregistre-le. Enregistrer seulement le fournisseur ne crée aucun profil et
ne change aucune conversation. Un profil en cours d’édition garde son texte non enregistré
lorsqu’un fournisseur termine son enregistrement.

**Détecter les configurations** recherche les configurations locales prises en charge uniquement
sur ta demande. Vérifie chaque source, destination et modèle avant d’importer. Aucun fichier
source n’est modifié ; aucune clé ni valeur d’en-tête privé n’apparaît dans l’aperçu.

| Source | Ce que l’import peut reprendre |
| --- | --- |
| OpenCode v1 et v2 | Définitions connues de fournisseurs et modèles JSON/JSONC, clés API littérales et identifiants actifs reconnus de la base de données. |
| Codex | Définitions TOML connues, adresses responses, en-têtes statiques et clés API. Un abonnement passe par une nouvelle connexion Sepia. |
| Kimi Code | Configurations reconnues actuelles et anciennes de fournisseurs et modèles, clés littérales ; les abonnements gérés passent par la connexion Sepia. |
| Claude Code | Adresse, modèle, clé et en-têtes statiques du bloc `env` des réglages. Son fichier d’identifiants n’est jamais lu. |
| ZCode | Définitions reconnues de fournisseurs et identifiants de modèles. La clé doit être saisie à nouveau, y compris si elle est chiffrée. |

Un format inconnu, une commande d’authentification, des identifiants seulement dans le trousseau,
une référence à une variable ou à un fichier, ou un routage non pris en charge demandent un
réglage manuel. Les sources sont présentées séparément : la recherche ne reproduit pas toute
la priorité des configurations d’un autre outil. Une adresse personnalisée exige un
identifiant de modèle. La matrice détaillée figure dans [la référence d’import](gui/IMPORT.md).

Un aperçu expire après dix minutes et la recherche suivante le remplace. Si la destination
ou les identifiants de ce fournisseur ont changé depuis l’aperçu, relance la recherche avant
d’importer. Fermer le panneau vide les clés saisies et les confirmations en attente ; un
enregistrement déjà envoyé peut néanmoins se terminer. Les conversations ouvertes actualisent
leur catalogue après enregistrement, ou l’interface nomme celles à redémarrer.

Les agents ne peuvent pas lire les fichiers de configuration pris en charge pouvant contenir
des clés en clair, y compris leurs réglages non secrets. Le `models.json` de Sepia est aussi
protégé car ses en-têtes peuvent contenir des identifiants. L’import explicite par ce panneau
de réglages reste possible.

## Onglets de conversation et sessions liées

Sur le bureau et dans le navigateur, la barre du haut affiche les conversations actives. Clique sur **+** pour ouvrir un brouillon. Choisis son fournisseur et son modèle puis envoie un premier message pour démarrer la session. Chaque onglet garde son texte en cours. Les flèches gauche et droite déplacent le focus. Entrée ou Espace ouvre l’onglet ciblé.

**×** masque l’onglet sélectionné. La touche Suppr masque l’onglet ciblé. L’agent continue de travailler et ses liaisons restent actives. Rouvre le fil depuis la liste latérale. Pour arrêter l’agent, utilise **Session → Terminer**.

Pour faire dialoguer deux agents principaux dans la même interface en mode ordinaire, démarre deux sessions, puis suis ces étapes.

1. Dans la première, ouvre **Session → Sessions liées** et choisis la seconde.
2. Vérifie les deux dossiers et les deux modèles. Clique sur **Autoriser les échanges**. Le symbole **↔** signale les sessions qui peuvent s’écrire.
3. Utilise l’adresse affichée dans le menu. Par exemple, demande « Avec session_message, envoie le résumé de ton diagnostic au seul agent lié et demande-lui de te répondre avec ses objections. » Les adresses changent à la réouverture et à la création d’une branche.

Chaque message contient le texte choisi par l’agent et l’adresse de la session émettrice. L’autre agent peut le lire et répondre, même si son onglet est masqué. Les messages peuvent donc transmettre des informations à un autre fournisseur et déclencher des appels payants. Une liaison ne partage automatiquement ni l’historique ni les permissions. Les échanges sont limités à 12 messages au total par liaison et à 4 096 octets UTF-8 par message.

Dans **Sessions liées**, clique sur **Délier** pour couper la liaison. Recrée-la pour renouveler la limite. Les messages déjà transmis restent dans les conversations. Changer les réglages du profil, actualiser les fournisseurs, créer une branche ou terminer une session retire les liaisons concernées. Elles ne survivent pas au redémarrage du serveur. Le mode strict et les équipes pilotées par Ultracode gardent leur propre isolation. Les sous-agents d’une même équipe utilisent toujours `send_message`.

## Profils et classifieur des actions

Dans **Réglages → Fournisseurs et modèles**, crée un profil nommé avec un fournisseur et, si tu le souhaites, un modèle, un niveau de réflexion et un classifieur des actions. Tu peux choisir un profil par défaut pour les nouvelles conversations.

Dans un brouillon, choisis d’abord **Profil** ou **Sans profil** pour partir sans les réglages du profil par défaut. Choisir un profil réinitialise les autres choix du brouillon. Tu peux ensuite régler **Modèle**, **Réflexion** et **Juge** avant le premier envoi. Filtre la liste locale ou saisis directement `fournisseur/modèle`. Ces choix restent propres au brouillon, y compris si tu le mets de côté.

Pour travailler en parallèle, envoie un message avec un profil « Rédaction », puis ouvre **Nouvelle session** et choisis un profil « Relecture » sur un autre fournisseur. La première conversation continue pendant la seconde. En mode ordinaire, elles peuvent travailler dans le même dossier et voient alors les mêmes fichiers. Les comptes et le catalogue des fournisseurs restent communs.

En terminal, lance par exemple `pi --profile "Rédaction"` et `pi --profile "Relecture"` dans deux terminaux. Utilise le nom exact du profil enregistré. Une session reprise conserve son propre choix. Si son modèle est indisponible, l’envoi reste bloqué jusqu’à ce qu’un modèle valide soit appliqué.

Chaque conversation conserve sa propre copie du profil et ses réglages de modèle, réflexion et classifieur. Ils survivent au rechargement, à la reprise et aux forks, même si le fork part avant le choix du profil. Modifier ou supprimer le profil enregistré ne change pas les conversations existantes. Enregistre les réglages de la session comme profil pour les réutiliser. Les modifications concurrentes sont vérifiées : un éditeur devenu obsolète garde ton texte et demande de recharger, sans écraser une autre modification.

Les changements s’appliquent au repos. Pendant une exécution ou une question ouverte, le dernier choix attend ; l’interface distingue les réglages effectifs du choix en attente. En cas d’échec, Sepia restaure les réglages précédents. S’il ne peut pas les restaurer ou les enregistrer, il indique l’état réel et bloque les nouveaux messages jusqu’à la réussite d’un choix valide.

Un changement de profil vérifie uniquement le fournisseur choisi. L’authentification pendant son application dispose de dix secondes ; la restauration du modèle précédent dispose de dix secondes supplémentaires. Un choix natif de modèle est également refusé si son authentification ne répond pas dans les dix secondes. L’indisponibilité d’un autre fournisseur ne bloque pas un choix explicite.

Le classifieur utilise le réglage de la conversation, puis celui du profil, puis le défaut du fournisseur (Sonnet pour Anthropic). Un juge nommé ne se replie jamais vers un autre fournisseur ni vers le modèle de conversation : s’il est indisponible, Sepia te demande de décider de l’action. L’interface nomme le juge avant sa première exécution en mode auto ; choisir explicitement le mode auto demande aussi une confirmation. Sans juge nommé, la liste configurée des classifieurs et son repli vers le modèle de session s’appliquent.

## Composer l’interface avec l’IA

Dans l’application ou le navigateur, écris directement ta demande dans le fil.
Par exemple, « Mets les sessions à droite, agrandis le texte et ajoute au-dessus du
message un champ Sujet avec deux boutons pour préparer un plan ou une relecture. »
**Créer** dans le composeur permet de choisir parmi onze emplacements. Tu peux
aussi partir de la zone à enrichir. Utilise **+ Page** dans la barre des sessions,
**Ajouter** dans l’atelier ou **Créer une vue avec l’IA** dans le menu de la
session. Dès la première vue, **+ Vue** apparaît à côté des onglets. Ces
raccourcis ajoutent une suggestion au brouillon et gardent le texte et les
images. Complète ta demande et envoie-la quand tu es prêt.

Tu peux aussi passer par **Créer → Création guidée**. Essaie **Minuteur
de concentration** et **Fenêtre flottante**. Choisis un aperçu, trois
variantes ou une extension réutilisable. Pour demander aussi l’installation
et un contrôle du rendu, choisis **Extension avec proposition d’installation**.
**Voir la demande complète** affiche les instructions. **Ajouter au brouillon**
te laisse les modifier avant l’envoi.

Tu veux d’abord une idée ? Demande « Suggère un widget pour comparer
mes séances ». Si une carte apparaît sous la réponse, choisis où afficher
le widget et clique sur **Personnaliser cette idée**. Tu peux aussi
**Ignorer cette suggestion** ou ouvrir un exemple dans le Studio.

Pour retoucher un élément visible, ouvre **Créer → Cibler un élément**, puis
clique sur un bloc ou sur une zone de Sepia, par exemple la zone de rédaction.
Le clic prépare une demande à l’IA et laisse l’action habituelle de côté.
La liste donne aussi accès aux vues fermées et aux groupes repliés.
Le brouillon indique la zone ou l’emplacement et le type du bloc. Le contenu
affiché reste privé. **Fermer** quitte le ciblage.

Dès qu’un widget personnel est libre, ouvre **Créer → Organiser les
widgets**. Fais-le glisser vers un emplacement, ou clique sur le widget
puis sur la destination. Tu peux aussi réunir deux widgets en onglets,
essayer un autre ordre au clavier avec les flèches haut et bas, ou
annuler un déplacement. Fais glisser un onglet vers un autre groupe
pour l’y placer. **Dissocier** rend aux widgets leurs emplacements
d’origine. Vérifie l’**Aperçu** avant **Appliquer**.

Pour inventer un comportement, sélectionne **Créer → Widget JavaScript** puis
un emplacement, par exemple **Au-dessus du message**. Décris le résultat en
français, comme « Estime la durée de lecture du brouillon à deux vitesses et
laisse-moi changer de vitesse au clic ». **Créer → Outil de sélection** prépare
une demande pour une transformation locale, par exemple un tri des lignes.
Le raccourci ne recopie pas la sélection. Relis le brouillon entier avant de
l’envoyer, y compris le texte présent avant le clic.

1. L’agent utilise `compose_ui` pour préparer une proposition dans le fil. Tu
   peux changer l’emplacement de chaque widget sous la réponse.
2. **Aperçu** te laisse essayer l’interface réelle. **Détails** montre les
   changements, les boutons et leurs actions. **Voir l’original** permet de comparer.
   Les saisies faites dans les widgets de l’aperçu restent temporaires.
3. Continue dans le même fil, par exemple « Garde les boutons et ajoute un onglet
   avec la progression de mes tâches ». **Écarter** abandonne la proposition.
4. **Appliquer** enregistre l’interface pour tous les dossiers de ce répertoire
   d’agent. **Annuler** restaure la version précédente. **Rétablir** revient à
   la composition que tu viens d’annuler. Si une autre fenêtre applique des
   changements, vérifie à nouveau la proposition.

### Un composeur à ta main

Essaie « Place le choix du modèle au-dessus du texte, garde Envoyer à droite
et ajoute un bouton pour préparer une revue ». Le raccourci **Créer → Composer
avec l’IA** prépare cette demande. Pour le faire toi-même, ouvre **Ctrl+, →
Composer l’interface → Composeur**. Pars de **Barre compacte** ou de **Mode
écriture**. Dans le schéma, dépose une commande sur une autre ou utilise les
flèches pour la déplacer. Ajoute ou retire les éléments ligne par ligne.
Les widgets au-dessus du message et dans les actions peuvent rejoindre
ces lignes. Si tu as installé une extension, **Disposition à modifier** permet
de choisir **Mon composeur personnel** ou celui de l’extension. Après modification
d’une extension, autorise-la à nouveau pour utiliser sa nouvelle disposition.
Le bouton **Modifier le composeur** au-dessus du brouillon retrouve directement
la disposition à l’écran. **Composeur d’origine** permet de la quitter temporairement.

**Formulaire guidé** remplace le champ par des questions. Une fois le formulaire
rempli, **Relire le brouillon** prépare un message. L’envoi reste ton choix.
**Revenir au message** retrouve le texte et les images du brouillon,
**Retrouver ma composition** réaffiche le formulaire. L’interruption reste
accessible même si tu retires sa commande de toutes les lignes.

Pour adapter les commandes à la situation, choisis **Nouvelle condition**
puis **Ajouter une disposition**. Une ligne plus courte sur écran étroit,
le sélecteur de pièces jointes quand une image est présente ou un bouton
bien visible pendant la réponse peuvent coexister. La première condition
remplie l’emporte. Si tu utilises un clavier qui compose un
caractère en plusieurs frappes, la disposition attend la fin de la saisie
pour changer.

### Fenêtres et ancrage

Avec **Créer → Ajuster les dimensions**, fais glisser les séparateurs des
colonnes ou utilise les flèches du clavier. Ajuste la largeur de lecture,
la hauteur du composeur et la taille du code. Vérifie le résultat avant
de l’appliquer.

Dans **Widgets → Réunir deux widgets**, choisis deux widgets personnels,
leur disposition et leur destination. Essaie les panneaux redimensionnables
ou les onglets. Dans l’éditeur d’un widget, **Lier des widgets** permet de
lire un champ publié par un autre widget du même groupe. Tu peux par
exemple reprendre le titre d’une note dans un bouton qui prépare un message.
Pour cocher une étape du tableau depuis le composeur, relie la case au
widget du composeur. Active **Autoriser les boutons de ce widget à modifier…**
puis choisis ce champ comme cible du bouton. L’aperçu permet de l’essayer
sans changer tes saisies.

Choisis **Créer → Fenêtre flottante** ou le bouton **↗** sur un widget ancré.
Fais glisser son titre puis le coin inférieur droit pour le redimensionner.
Le clavier fonctionne aussi avec les flèches, **Maj** pour aller plus vite
et **Échap** pour revenir au placement initial. **Garder** mémorise la
position et les dimensions. Pour ancrer, dépose le titre sur une des quatre
zones proposées ou choisis une destination dans **Ancrer**. Dans un aperçu,
ces changements restent à l’essai.

### Créer, tester et partager une extension

1. Choisis **Créer → Créer une extension avec l’IA**. Décris les widgets, les
   données nécessaires et les gestes souhaités. L’IA peut vérifier le manifeste
   avant de le proposer et te demander un test dans le fil. Lis le code puis
   choisis **Tester et répondre à l’IA** ou **Refuser le test**. Après 90 secondes
   sans réponse, l’essai expire. L’IA peut corriger une erreur à partir de sa
   catégorie et de sa position. **Créer → Gérer les extensions → Exemples**
   permet aussi de commencer sans modèle, par exemple avec **Concentration**.
2. Dans **Aperçu → Examiner et tester**, lis les accès et le code.
   **Tester en isolation** vérifie le premier affichage et jusqu’à quatre
   interactions par composant avec des données fictives. Si le test échoue,
   **Joindre la source et le diagnostic** prépare la demande de correction.
   Relis le manifeste et ton brouillon avant d’envoyer.
3. **Autoriser dans l’aperçu** donne accès aux données indiquées pour cet essai.
   Le JavaScript attend encore **Essayer le code**. Un bouton de modèle ouvre
   le sélecteur. Tu confirmes toi-même le choix. Une action native dans un
   widget indépendant demande ton accord à chaque clic.
4. **Installer en pause** enregistre l’extension. Ouvre **Gérer les extensions
   → Mes extensions**, puis **Autoriser et activer**. Pour lancer un composant
   JavaScript, clique aussi sur **Activer** sur son widget. Avec **Par défaut**,
   un nouveau composeur met en pause l’extension qui fournissait le précédent.
   Pour garder les deux, choisis une condition comme **Brouillon vide** ou
   **Widgets seulement**. **Donner la priorité à…** détermine quelle extension
   l’emporte si plusieurs conditions sont remplies.
5. Pour partager, ouvre **Versions, partage et suppression**, puis choisis
   **Copier l’extension** ou **Enregistrer le fichier
   JSON** si le navigateur le propose. **Créer avec mes widgets** prépare un
   manifeste à partir de tes propres widgets. Il contient le code, les textes
   et les valeurs initiales. Les saisies, la mémoire et les accords restent sur
   ta machine. **Importer ou mettre à jour** accepte un fichier ou le texte
   collé. Une mise à jour reprend l’identifiant avec une version supérieure
   et demande une nouvelle activation. Dans **Mes extensions**, cherche le nom
   d’une extension ou d’un de ses widgets. **Préparer une nouvelle version**
   reprend le manifeste et incrémente sa version. L’aperçu indique les nouveaux
   accès demandés. Tu peux aussi **Mettre en pause** ou **Préparer la suppression**.

L’IA peut te proposer une installation dans le fil. Vérifie le nom, la
version et les accès. **Installer, autoriser et répondre** active l’extension.
Les composants JavaScript demandent encore ton accord. Tu peux refuser
chaque opération. **Bilan local** dans **Mes extensions** montre les widgets
affichés et les échecs. Si l’IA demande une vérification, tu décides
séparément de partager les compteurs. Si l’extension propose un composeur,
le bilan indique aussi si tu l’utilises dans cette fenêtre.

Dans **Exemples**, essaie **Adapter avec l’IA**. La demande reprend
l’identifiant du modèle fourni avec Sepia. Décris ce que tu veux garder
et ce que tu veux changer. Ton éventuelle copie personnalisée reste privée.

Pour voir deux extensions coopérer, active **Cap de la séance** et saisis
un objectif. Active **Concentration**. L’objectif rejoint le minuteur grâce
à un emplacement nommé. Suspends **Concentration** dans **Mes extensions**
pour retrouver l’objectif dans l’atelier. Dans **Widgets et réglages**, tu
peux aussi suspendre un seul widget. Les préférences enregistrées localement
restent distinctes du manifeste exporté. Dans **Préférences**, tu peux
choisir **Régler avec l’IA** et préciser « Masque le nombre de mots sous
le minuteur ». Relis les valeurs proposées et confirme pour tous tes fils.
Tes anciennes valeurs restent sur cet appareil.

Dans **Exemples**, essaie le **Bureau de rédaction**. Une fois l’extension
activée, **Cadrer le texte** ouvre le sujet, le public et le format à gauche,
la consigne et la relecture à droite. **Préparer le plan** et **Préparer le
texte** reprennent ces trois champs. Les notes personnelles restent dans le
fil. Sur écran étroit, essaie aussi `//plan` et `//texte` dans le composeur.

Dans **Versions, partage et suppression**, choisis **Conserver cette version**.
Le **Catalogue local** permet de retrouver une version conservée ou récente,
de comparer ses accès puis de la rétablir en pause sans changer les autres
extensions. Le catalogue se partage aussi sous forme de fichier JSON.

Le [guide du format des extensions](docs/studio-plugins.md) contient un exemple
prêt à importer et les limites des actions disponibles.

### Variantes et galerie

Pour comparer des idées, demande « Propose trois versions du composeur,
une compacte, une pour rédiger et une orientée code ». **Créer → Comparer des
variantes** prépare cette demande. **Variante** permet de passer d’une version
à l’autre dans la réponse et dans l’aperçu. Chaque version conserve ses
emplacements et ses essais dans cette fenêtre. **Ajuster avec l’IA** poursuit
sur la version sélectionnée. **Appliquer** garde cette seule composition
et abandonne les valeurs des essais.

Tu peux aussi tout faire dans **Ctrl+, → Composer l’interface**. La **Galerie**
propose quatre espaces complets et des exemples de widgets modifiables. Essaie
**Rédaction**, **Suivi de projet**, **Lecture** ou **Prise de parole**.
Chaque aperçu combine une
palette, une disposition et de nouveaux widgets, en gardant les tiens.
Choisis **Ajuster avec l’IA** pour poursuivre à partir de cet aperçu.
Dans **Prise de parole**, ouvre l’onglet **Répétition** et choisis **Essayer
le code**. Écris ton discours dans le composeur. L’indicateur de durée a
seulement besoin du nombre de mots. Déplace les curseurs pour tester un autre
débit ou changer la durée cible. **Brouillon · Adapter à l’oral** ajoute une
consigne en tête du texte, à relire avant l’envoi.

Dans **Widgets**, crée ou duplique une carte,
ajoute des blocs, déplace-les et choisis où les afficher. Une **Vue centrale**
apparaît comme un onglet à côté de la conversation. Une **Page globale** est
aussi accessible depuis la barre des sessions. **Disposition** règle la palette,
les colonnes, l’atelier, le texte et le composeur. Les **Variantes**
gardent des compositions nommées. Dans **Source**, sélectionne un fichier JSON
ou colle une composition. **Aperçu** te permet de l’essayer avant de l’appliquer.
**Interface d’origine** prépare une remise à zéro à vérifier
avant de l’appliquer. Les douze dernières modifications peuvent être annulées.

Dans **Widgets**, recherche un nom ou un identifiant. Tu peux afficher les
widgets masqués ou ceux qui contiennent du JavaScript. **Monter** et **Descendre**
changent l’ordre dans un même emplacement. Choisis une icône dans **Modifier**.
Pour une page ou une vue, **Épinglé par défaut** règle sa présence au démarrage.

Pour avoir des notes et une liste distinctes dans chaque conversation, essaie
**Carnet du fil**. Tu peux aussi demander « Garde les saisies de mon widget
uniquement dans le fil courant » ou choisir **Conservation des saisies → Par fil,
dans cette fenêtre**. La mention **Ce fil · temporaire** rappelle que ces
valeurs, y compris l’activation du code, restent en mémoire. Elles suivent
le premier message du brouillon et disparaissent au rechargement. Changer de
mode ne transfère pas les valeurs. Les autres widgets gardent leurs réglages.

Dans la barre des sessions, **Toutes les pages** donne aussi accès aux pages
détachées. **Vues et pages** fait de même près de la conversation. L’épingle
change les raccourcis uniquement pour cette fenêtre et cette composition.
Ouvrir une entrée détachée la laisse accessible jusqu’au changement d’onglet.
Tu peux demander « Épingle ma page de suivi, donne-lui une icône d’horloge et
garde ma vue Statistiques dans le menu ».

Dans **Disposition → Couleurs par zone**, choisis l’interface entière, la
zone de rédaction, la conversation et ses vues, la barre des sessions,
l’atelier ou l’en-tête et ses onglets. Les widgets héritent de la palette de
leur zone. **Hériter de la palette générale** réinitialise uniquement la zone
choisie. Tu peux demander « Mets seulement la zone de rédaction en vert
sombre avec des boutons menthe. Garde la conversation sur fond clair. »

Pour un seul widget, ouvre son menu **…** puis **Couleurs de ce widget**. Choisis le fond
et l’accent. Les deux couleurs du mode sombre sont facultatives. Vider un
champ rend la couleur héritée. Sepia ajuste le contraste du texte. Tu peux
aussi demander « Donne à mon bloc-notes un fond lavande le jour et un fond
bleu nuit en mode sombre, garde les autres couleurs ».

Dans l’éditeur, **Apparence du bloc** règle le fond, les angles, la police,
la taille du texte, l’espacement, l’alignement et la largeur d’un seul élément
ou d’un groupe. Tu peux aussi ajouter une icône ou souligner le bouton principal.
Essaie « Dans mon tableau de bord, centre le titre et agrandis le compteur
de jetons. Laisse les autres blocs tels quels. » **Rétablir l’apparence héritée**
efface les choix de cette section et conserve le contenu.

Pour réutiliser un seul widget, ouvre son menu **…** et choisis **Garder dans
la galerie**. Dans **Galerie → Mes widgets**, **Ajouter une copie** l’insère
dans la composition en cours avec les vues qu’il ouvre. Tu peux conserver
douze modèles. **Copier le widget** prépare un JSON à coller dans **Source**.
**Ajouter seulement les widgets** garde ta disposition. Les copies conservent
les valeurs initiales et laissent de côté les saisies personnelles.

Pour placer un bouton à côté d’un champ existant, utilise **Grouper dans →
Rangée**, puis **Ajouter un bloc**. Tu peux aussi demander « Mets ce champ et
un bouton Planifier sur la même ligne ». **Dégrouper** enlève un groupe
qui ne contient plus qu’un bloc.

Tu peux mélanger les deux façons de travailler. Déplace un widget dans la
proposition puis choisis **Ajuster avec l’IA**, ou ouvre-le dans **Widgets**
et clique sur **Modifier avec l’IA**. Sepia joint la composition au brouillon.
Sur un bloc imbriqué, **Cibler avec l’IA** précise sa position dans le
brouillon, ce qui aide à distinguer deux boutons semblables.
**Détacher** retire la composition avant l’envoi. Quand tu envoies, l’hôte prépare la
composition pour ce fil et l’agent peut en consulter la structure. Les
saisies privées et le JSON de la composition ne sont pas ajoutés au message.
Si une autre fenêtre a changé la proposition, ton brouillon reste en attente.

Essaie **Tableau de ma journée**. Coche deux tâches sur trois pour voir la
progression passer à 67 %. Dans **Calculs locaux**, tu peux utiliser un champ,
un indicateur du fil ou un résultat précédent, puis afficher un bloc sous
condition. Par exemple, demande « Ajoute un compteur de séances, un bouton +2 et
montre un message quand j’arrive à quatre ». Les calculs se font dans la page.
Quand tu annules une modification de disposition, les champs compatibles gardent
leur contenu le plus récent.

Dans **Objectif de rédaction**, choisis un nombre de mots avec le curseur.
La progression change pendant la frappe. Tu peux demander « Affiche un
rappel au-dessus du message à partir de 200 mots ». Pour le faire toi-même,
utilise **Afficher sous condition** sur un bloc avec `{{words}}`, **Est au moins
égal à** et la valeur 200.

Pour personnaliser le composeur, essaie **Mise en forme du message**. Sélectionne
un mot et clique sur **Gras** pour l’entourer de doubles astérisques. Un bouton peut
aussi insérer du texte au curseur ou ajouter un paragraphe au début ou à la fin.
**Horizon de rédaction** dessine un soleil dont la position suit le nombre de mots.
Demande à l’IA de changer la scène ou édite les formes et leurs coordonnées dans
le bloc **Illustration**. Le dessin ne reçoit que les compteurs du brouillon.

Pour rédiger au clavier, ajoute **Raccourcis de rédaction** depuis la galerie.
Tape `//` dans le message puis quelques lettres, par exemple `//rel` pour
**Relire**. Les flèches changent le choix. Tab ou Entrée remplace le raccourci
au curseur, Échap ferme la liste. Relis le brouillon avant de l’envoyer.
Pour créer le tien, demande « Ajoute un raccourci //plan qui prépare un plan
en trois parties » ou remplis **Raccourci après //** sur un bouton **Préparer
un brouillon**. Les commandes à une seule barre oblique restent inchangées.

Une carte peut combiner des grilles, onglets, tableaux, graphiques et contrôles.
Dans un texte, `{{model}}` représente le modèle courant et `{{local.sujet}}` la
saisie du champ `sujet` de ce widget. Pour ajouter une référence sans la taper,
sélectionne l’endroit à remplacer, ouvre **Choisir une donnée**, puis clique sur
**Insérer**. Tu peux choisir un indicateur du fil, un champ local ou un calcul.
Dans les valeurs d’un calcul, place le curseur sur la valeur à remplacer.
Un bouton de rédaction complète le brouillon.
C’est toi qui envoies le message. Un bouton peut aussi ouvrir les réglages
d’apparence, de langue, d’exécution, de composition ou de raccourcis clavier.
Aucun widget ne peut accepter une permission, lancer une commande ou charger
du code externe. Par défaut, les données saisies sont conservées dans
`sepia/studio.json` côté hôte et séparées des variantes et des textes transmis par
`compose_ui`. Un brouillon envoyé à ton modèle contient ce que tu y vois, y compris
les valeurs qu’un bouton y a insérées. Ne saisis pas de secrets dans les widgets.

### Un widget avec sa propre logique

Demande dans le fil « Au-dessus de mon message, affiche le temps de parole au
rythme de 160 mots par minute. Ajoute deux boutons pour changer de vitesse de
20 mots par minute et souviens-toi de mon choix. » Tu peux aussi partir de
**Galerie → Durée de lecture** ou de **Roue des sujets**.

1. Déplie **Code JS** pour lire le programme et la liste des données auxquelles
   il aura accès. Dans **Aperçu**, clique sur **Essayer le code**. Seuls les
   résultats de ce test changent. **Voir l’original** interrompt le test.
2. Après **Appliquer**, clique sur **Activer** sur le composant. L’activation
   et les choix du widget sont enregistrés pour tes prochaines sessions.
   **Suspendre** garde ces choix. Pour les effacer, déplie **Code JS** puis
   clique sur **Effacer la mémoire du composant**.
3. Dans **…**, modifie le programme ou ses données autorisées. Le nouveau
   composant demande une nouvelle activation, y compris si un champ autorisé
   change de nom ou de type. **Joindre le code au brouillon**
   prépare une demande à l’IA avec le code visible. Vérifie-le avant l’envoi.
   L’inspection ordinaire par l’IA donne la structure et les noms des données.

Si un composant échoue, **Joindre le code pour correction** prépare une
demande avec le code et un diagnostic court. Le brouillon peut indiquer une
ligne ou un emplacement de bloc. Relis le code avant l’envoi. Les valeurs des
champs, la mémoire et le texte de l’exception restent hors du diagnostic.

Les programmes sont des fonctions JavaScript synchrones dans QuickJS isolé. Ils
peuvent dessiner des blocs Sepia et proposer un texte à insérer au clic. Ils
n’ont accès ni à la page, ni au réseau, ni aux fichiers, ni aux messages. Leur
mémoire privée se limite à 4 Kio. Seule une interaction avec un bouton, un
curseur, une case, un compteur ou une liste de choix peut la modifier. Dans
**Durée de lecture**, déplace le curseur pour changer le débit ou coche
**Lecture silencieuse**. Le code est inclus dans les copies et les exports.
L’activation et la mémoire restent sur place.

Pour essayer un exemple dans **Widgets**, ajoute un **Composant JavaScript**.
Avec `words` comme seule donnée autorisée, remplace le code par ceci.

```js
if (event === "mark") state.start = data.words ?? 0;
const written = Math.max(0, (data.words ?? 0) - (state.start ?? 0));
return h("row", null,
  h("stat", { label: "Nouveaux mots" }, written),
  h("button", { event: "mark" }, "Repartir de zéro")
);
```

Pour traiter une sélection, essaie **Galerie → Listes depuis la sélection**.
Sélectionne quelques lignes dans le brouillon, puis clique sur
**Sélection · Cases à cocher**. Le composant reçoit seulement le texte
sélectionné à ce clic. Examine les deux versions et choisis **Remplacer la
sélection** ou **Garder l’original**. Tu peux annuler le remplacement avant ta
prochaine modification. La mémoire du composant ne reçoit pas le texte.

[Le guide des composants](docs/studio-components.md) décrit les entrées, les
événements et les blocs disponibles.

## Régler l’exécution de l’agent

Dans un fil, demande par exemple « Limite mes commandes à trente secondes et
lance au plus deux sous-agents par lot ». **Créer → Exécution de l’agent** peut
préparer le début de la demande. **Examiner** montre les valeurs actuelles et
les propositions. Corrige les champs si nécessaire, puis clique sur
**Enregistrer les réglages**. Tu peux aussi demander une retouche ou écarter
la suggestion. Un profil de sous-agent se choisit dans la liste locale. L’IA
ne reçoit ni ce nom ni son identifiant. Appliquer une composition graphique
ne valide jamais les réglages d’exécution.

Dans l’application ou le navigateur, utilise **Ctrl+, → Exécution de l’agent**.
Dans le terminal pi, utilise **`/harness`**. Choisis une rubrique puis une valeur.
**Enregistrer** applique le brouillon. Fermer sans enregistrer l’abandonne.
**Rétablir** ou un champ numérique vide reprend la valeur proposée.
**Recharger** relit les réglages sur disque et abandonne les changements locaux,
par exemple après une modification dans une autre fenêtre.

- **Appels d’outils** limite les appels externes simultanés d’un lot. Pi prépare
  tout le lot avant de l’exécuter. Les appels en trop sont refusés et l’agent peut
  les redemander à l’étape suivante. Zéro conserve le comportement de pi.
- **Terminal** limite la durée de l’outil `bash` en millisecondes et le nombre
  d’octets conservés à la fin de sa sortie combinée. Un délai plus court demandé
  par le modèle reste valable. Zéro conserve la limite habituelle pour chaque champ.
- **Sous-agents** règle la profondeur (zéro désactive la délégation), le nombre
  d’agents actifs par parent et les lancements parallèles par lot. Le profil de
  secours sert quand ni l’appel ni la définition ne précisent de modèle ou de
  profil. Tu peux interdire à l’appel de choisir les siens. Les autorisations
  habituelles et les plafonds du mode strict restent en vigueur.
- **Web** règle le nombre de recherches par exécution, les résultats par défaut,
  la longueur de page par défaut et le délai. Zéro résultat désactive `web_search`,
  zéro caractère désactive `web_fetch`. La limite de recherches à zéro laisse
  le nombre de recherches libre. Les règles par site restent actives.
- **Outils intégrés** active ou désactive `todo`, `ask_user` et les outils LSP.
  Les demandes de permission restent indépendantes de `ask_user`.
- **Conversation** règle l’ouverture des détails et le rôle d’Entrée pendant une
  exécution. Alt+Entrée prend l’autre rôle. Ces choix s’appliquent immédiatement
  dans la fenêtre qui enregistre et dès l’ouverture des suivantes.

Les réglages sont communs aux projets du même dossier d’agent, dans
`sepia/harness.json`. Les limites sont lues au démarrage de chaque processus.
Une session ouverte garde ses limites. En mode strict, modifie-les depuis
l’interface graphique. Le terminal strict affiche les valeurs reçues en lecture seule.
Un fichier illisible ou incompatible reste intact et les sessions utilisent les
valeurs par défaut.

## Modes de permission

Le mode courant est affiché dans le pied de page. `Shift+Tab` (ou `Alt+M`) passe au suivant ;
`/permissions` les propose tous ; `pi --permission-mode auto` démarre directement dans un mode.

| Mode | Comportement |
|---|---|
| `default` | lecture libre ; toute édition ou commande qui modifie est soumise à ton accord |
| `acceptEdits` | les éditions dans le projet passent ; les autres commandes sont demandées |
| `plan` | lecture seule ; l'agent présente un plan, tu choisis le mode de la suite |
| `auto` | la routine passe ; un modèle classifieur juge le reste et bloque ce qui est risqué |
| `bypass` | plus aucune question ; seules les règles `deny` restent |

Le mode par défaut est `default`. Pour démarrer en `auto`, mets `"defaultMode": "auto"` dans
`~/.pi/agent/sepia/permissions.json` (avec le binaire autonome :
`<data root>/agent/sepia/permissions.json`).

Une session reprise (`pi --continue`, `/resume`) ne démarre jamais dans un mode plus souple
que celui où tu l'as laissée, même avec `--permission-mode`, et même reprise depuis une
conversation qui tournait dans un mode plus souple : repasse au mode voulu une fois dedans.
Le mode d'une session est écrit dans son fichier dès son démarrage, qu'il vienne d'un
drapeau, du réglage par défaut ou de la conversation d'où elle est née.

Quand une question s'affiche, tu peux autoriser une fois, autoriser pour la session,
enregistrer la règle, refuser, ou refuser en expliquant pourquoi (transmis à l'agent). Les
questions arrivent une à la fois : celle d'un subagent attend que tu aies répondu à celle de
ta session, et inversement, pour qu'une touche ne réponde jamais à une autre question que
celle que tu lisais.

Toutes les questions ne proposent pas les cinq choix. Pour une ligne qui lance, ou peut
lancer, un programme du projet par son nom (« Starts a program of the workspace by its
name », « May start… »), la question ne propose pas d'enregistrer : une règle enregistrée
vaudrait dans tous tes projets, où la même ligne lance un autre fichier. Elle propose une
fois, ou « Toujours autoriser bash(…) — cette session » ; pour une ligne qui contient `*` ou
`?`, qui ne s'écrit pas comme règle, une fois seulement. Une règle `allow` que tu écris
toi-même pour la ligne exacte reste lue, hors `plan`. Une écriture dans un dossier du `PATH`
et la question des outils `grep` et `find` de pi ne proposent aucune règle : une fois, ou
refuser (voir « Les programmes que la session lance par leur nom » plus bas).

Une question trop haute pour tenir à l'écran est montrée sur plusieurs pages : « Suite »
jusqu'à la dernière, la seule qui propose d'autoriser ; refuser reste possible à chaque
page. C'est la session qui dessine le dialogue qui le découpe, pour l'écran qu'elle a :
la question d'un subagent arrive entière et est paginée comme les tiennes, de même qu'une
question de l'agent (`ask_user`) ou une confirmation, dont les pages proposent « Suite » ou
« Annuler ». Une ligne trop longue pour une page est coupée, et chaque morceau sauf le dernier
finit par « ↴ » : la ligne continue à la page suivante, là où elle n'a pas de saut de ligne.
L'interface web, dont la page défile, reçoit chaque question entière jusqu'à 200 000 caractères,
et en pages de 200 000 caractères au plus au-delà (voir « L'interface web »).
Dans le terminal de pi, les pages sont mesurées comme il les dessine : lignes
repliées aux mots, caractères larges, rangées de la raison et des choix comptées, pour que
les choix restent à l'écran sous ce qu'ils approuvent. Une page est aussi haute que l'écran
le permet, au-dessus des choix qu'elle propose : plus le terminal est haut, moins il y a de
pages (une écriture de 100 lignes en prend 4 sur 50 lignes de terminal, 15 sur 24). Chaque
page d'une écriture ou d'une édition redit dans son en-tête le fichier concerné, y compris
celle qui propose d'autoriser. Un en-tête de plus de cinq rangées (un chemin qui contient
des sauts de ligne) est paginé avec le reste, sous un titre court. Il faut un terminal d'au moins 19 lignes pour qu'un dialogue à cinq choix tienne en
entier : en dessous, agrandis la fenêtre avant de répondre. La liste de tâches affichée
au-dessus de l'éditeur est retirée le temps d'une question, pour laisser l'écran au
dialogue, puis revient. Un champ de saisie libre n'est
pas paginé. Rien n'est approuvé sans avoir été affiché en entier dans la question même :
une écriture y figure avec tout son contenu, une édition avec chacun de ses remplacements,
sur plusieurs pages s'il le faut. Dans le terminal de pi tu vois donc le changement deux
fois, dessiné par pi au-dessus puis repris par la question : ce que pi dessine n'est pas
ce qui fait foi (il replie une longue écriture, laisse défiler ce qui dépasse l'écran, et
dessine un appel d'après des arguments qui ne sont pas toujours ceux qui s'exécutent). Les
caractères qui ne s'affichent pas comme eux-mêmes (contrôles, formats, invisibles, sélecteurs de
variante d'un emoji, étiquettes d'un drapeau, séparateurs de ligne) sont écrits en clair
(`\x1b[2K`, `\u061c`), et « Toujours autoriser » n'est pas proposé pour une ligne qui en
contient, au lieu d'être envoyés au
terminal : ceux d'une commande, du contenu d'une écriture, et ceux d'un plan, que la
question reprend alors elle-même plutôt que de s'en remettre à l'affichage de pi (un plan
sans tels caractères reste, lui, dessiné par pi). Il en va de même de ce que
sepia affiche hors dialogue : ses notifications, la liste de tâches, l'appel et le
résultat d'un agent. Une règle trop longue pour un choix est affichée avec la commande, et
les choix disent « la règle proposée ».

### Mode auto

Passent sans appel au classifieur : les lectures, les éditions dans le projet, les commandes
reconnues en lecture seule (`git status`, `ls`, `rg`…) et `mkdir`, `touch`, `mv`, `cp` dans le
projet. Tout le reste est jugé par un modèle qui voit tes messages et l'action en attente, mais
ni les sorties d'outils ni la prose de l'agent : un fichier ou une page web piégés ne peuvent
pas lui parler.

- Bloqué : l'agent reçoit la raison et doit changer d'approche.
- Trois blocages de suite, ou vingt dans la session : la question te revient.
- Classifieur indisponible, réponse qui n'est pas un verdict net, ou délai dépassé : la
  question te revient. Jamais d'autorisation par défaut.
- Action trop longue pour être montrée en entier au juge : la question te revient. Un verdict
  sur un texte tronqué ne dit rien de la partie coupée.
- Lancer un autre agent depuis le shell (`pi`, `claude`, `codex`, `opencode`…) te revient
  toujours : il travaillerait hors des contrôles de cette session. Une règle `allow` de
  famille (`bash(codex exec:*)`) ne suffit pas : seule une règle pour la ligne exacte le
  laisse passer. L'application de bureau `sepia-desktop` compte comme un pi (elle lance
  l'interface, qui lance un pi par fil), par son nom, son chemin (`/usr/bin/sepia-desktop
  ~/projet`) ou derrière un autre programme (`env sepia-desktop`), et `sepia-desktop --help`
  ou `--version` aussi : `--version` n'est pas une de ses options et ouvre la fenêtre, et la règle
  ne fait pas d'exception pour `--help`, qui répond sans rien ouvrir. Un programme qui lance le
  raccourci que le paquet installe (`gtk-launch sepia`, `gio launch
  /usr/share/applications/sepia.desktop`, `dex`, `exo-open`, `kioclient5 exec`) n'est pas lu :
  la ligne est une commande ordinaire, demandée en `default` et `acceptEdits`, refusée en `plan`,
  mais qu'en `auto` le classifieur juge sans savoir qu'elle lance l'application. Demander à bash ce qu'est un nom (`command -v pi`, `command -V pi`) ne
  lance rien : c'est une commande ordinaire, sauf derrière un autre programme (`env
  command -v pi`), où tout mot compte. Les lanceurs de sepia lui-même comptent aussi, où
  que soit leur dossier pourvu que son `package.json` porte le nom `sepia` : `node
  gui/server.ts` (l'interface, qui lance un pi par fil et répond à ses questions pour qui
  tient son adresse), `bin/pi-store`, `bin/pi`, nommés en entier, par un motif (`node
  gu*/server.ts`), par un lien, y compris un lien que la même ligne crée (`ln -s
  gui/server.ts dev.ts && node dev.ts`), ou derrière un programme qui en lance un autre, nom
  nu compris (`cd gui && nohup node server.ts`, `cd gui && npx tsx server.ts`) ; ce qu'un
  `find` trouve et lance quand un point de départ est un lanceur, son dossier ou celui du
  paquet (`find gui -name server.ts -exec node {} \;`), et tout `find` qui lit ses points de
  départ dans une liste (`-files0-from`) et lance ce qu'il trouve, quoi que la liste
  contienne et dans n'importe quel projet, quand la ligne montre l'option — écrite devant le
  `find` (`find -files0-from liste -exec node {} \;`) ou imprimée par la commande qui
  l'alimente (`echo -files0-from liste | xargs find -exec node {} \;`) : la liste n'est pas
  lue ; ce que `xargs` reçoit, les mots qu'une commande qui imprime les siens ou un
  here-string lui donne (`echo gui/server.ts | xargs node`, `cd gui && xargs node <<<
  server.ts`), et, quand la ligne ne les montre pas, ce que nomme la commande qui l'alimente
  si c'est un lanceur, son dossier ou celui du paquet (`find gui -name server.ts | xargs
  node`). Un programme des tables de lecture lit ce qu'on lui donne et ne le lance pas quand
  `env`, `stdbuf`, `nice` ou `timeout`, nommés tels que le PATH les trouve, le lancent à la
  place où leur grammaire met le programme lancé, mots lus tels qu'écrits (derrière leurs
  options, les affectations d'`env`, la durée de `timeout`) : `cd gui && timeout 10 grep -n port server.ts`, `cd bin &&
  env -i cat pi-store`. Si un mot que leur grammaire a consommé peut devenir plusieurs mots une
  fois développé par bash (`env -u $X cat …` avec `X` vide ou à blancs, `"$@"`, un glob non
  quoté), la coupe est refusée : chaque mot compte de nouveau, et le lanceur est demandé.
  Derrière tout autre programme qui en lance un autre (`flock`,
  `taskset`, `watch`, `chroot`, `nohup`, `strace`, `sudo`…), derrière `env -S`, une option
  que leur grammaire ne connaît pas ou abrégée, ou un fichier du projet nommé comme eux
  (`./env`), tout mot peut être le programme lancé, et compte.
- Une action qui nomme la configuration de l'agent te revient toujours, quel que soit le
  mode hors `bypass` : `.pi/`, `.git/`, le répertoire de pi, les fichiers d'instructions
  (`AGENTS.md`, `AGENTS.override.md`, `CLAUDE.md`), et tout ce que cette configuration
  nomme pour le charger ou le lancer (les tiens et ceux du projet). Dans `settings.json`,
  ce sont les clés d'où pi charge ou lance quelque chose (une extension, un paquet, des
  skills, le shell, la commande mise devant chaque commande, l'éditeur) ; dans `mcp.json`,
  la ligne de commande de chaque serveur (programme, arguments, variables, dossier de
  travail) et les valeurs que pi exécute quand elles commencent par `!` (un en-tête, une
  variable, un secret client) ; dans `models.json` et `auth.json`, toute valeur qui commence
  par `!`, que pi exécute pour obtenir une clé ou un en-tête (`"apiKey": "!outils/cle.sh"`),
  y compris quand le `!` est écrit par un échappement ou que la valeur suit un commentaire.
  Les autres clés ne nomment rien : la description d'un
  serveur ou le nom d'un fournisseur ne font pas d'un dossier du projet « la configuration
  de l'agent ». Ce qui est nommé est protégé — un fichier avec le dossier où il se trouve
  et les modules qu'il importe par un chemin relatif, un dossier avec ce qu'il contient et
  ce que son `index` ou son `package.json` fait démarrer —, de même que les extensions que
  pi trouve seul (`.pi/extensions/`) avec ce qu'elles importent, une extension passée par
  `--extension`, tout `node_modules` d'un projet qui configure pi, et les commandes git qui
  réécrivent la configuration du dépôt (`git config`, `git remote`, `git submodule`). Un
  nom est lu comme son chargeur le lit : `node outils/serveur` désigne `outils/serveur.js`,
  `python3 -m a.b` désigne `a/b.py`, `${VARIABLE}` est remplacée comme pi la remplace. Un
  fichier nommé qui n'existe pas encore est protégé de même quand le mot est un nom de
  fichier — une barre oblique, ou une extension courte (`"args": ["serveur.js"]`, `"main":
  "index.js"`) ; un drapeau (`-y`) et le nom d'un paquet n'en sont pas. Une
  entrée `pi.extensions` du `package.json` d'un paquet est lue comme pi la lit : un dossier
  vaut pour toutes les extensions qu'il contient et pour celles qu'on y ajouterait, un motif
  (`../src/plugins/*.ts`) pour ce qu'il désigne et désignerait. Quand un réglage nomme le
  projet lui-même comme paquet ou comme extension (`"packages": [".."]`, le cas d'un projet
  qui développe un paquet pi et se charge lui-même), ce que pi y charge est protégé : ce que
  son `package.json` nomme, son `index`, son dossier `extensions/`. Un dossier qui contient le
  projet, nommé comme paquet ou comme extension (un monorepo de paquets pi installé en entier,
  un dossier de projets d'extensions), est lu comme pi le lit : ce que son `package.json` nomme
  dans le projet (chemin ou motif, présent ou non), ce que son `index` importe, les extensions
  de son dossier `extensions/` et ce qu'elles importent, et, lu comme dossier d'extensions,
  chaque script et chaque dossier qu'il contient, donc l'entrée `pi.extensions` ou l'`index` du
  projet lui-même. Dans un tel monorepo, les fichiers que pi charge depuis le paquet où tu
  travailles, le dossier de chaque entrée et ce qu'elle importe sont demandés en `acceptEdits`
  et en `auto` ; les tests, la documentation, les scripts et le `package.json` du paquet
  suivent le mode. Si son manifeste désigne par un motif les dossiers des paquets eux-mêmes
  (`"extensions": ["packages/*"]`), chaque paquet est pris en entier : toute écriture y est
  demandée, tests et `package.json` compris. Les réglages `skills`, `prompts` et `themes` qui
  nomment le projet ne sont pas suivis ainsi : ce que pi charge par eux s'écrit sans question.
  La question dit alors « Changes what the agent's configuration names » pour un outil de pi
  qui écrit, et « May change what the agent's configuration names » pour une ligne shell, qui
  nomme l'endroit sans dire si elle y écrit ; de même « Changes » ou « May change the agent's
  own configuration » pour la configuration elle-même. Ce qu'une commande en lecture seule
  (celles des tables : `cat`, `head`, `grep`, `du`, `git diff`…) ne fait que lire là ne compte
  pas : dans un projet qui contient `AGENTS.md`, `du -sh *` est jugé comme dans un projet qui
  n'en contient pas (en `auto`, par le classifieur). Une ligne qui lit par un autre programme
  (`sed -n 1p AGENTS.md`, `awk 1 AGENTS.md`, `jq . .pi/settings.json`) reste demandée, avec
  « May change the agent's own configuration ». À savoir :
  - un dossier que la ligne d'un serveur nomme est tenu pour son code, quel que soit le
    programme qui le lance (`go run ./cmd/serveur`, `env … node ./serveur`, `npx tsx
    ./serveur`). Seuls les serveurs connus pour travailler sur ce qu'on leur donne (les
    serveurs de fichiers et git de référence, `@modelcontextprotocol/server-filesystem`,
    `mcp-server-git`) laissent libre le dossier donné après leur nom, lancés tels quels ou
    par `npx -y`, `uvx`… sans autre option : avec `npx -p paquet node ./serveur` ou
    `uvx --from paquet python ./serveur`, ce qui démarre est la ligne qui suit, et le
    dossier est protégé. Avec un autre serveur, les éditions dans ce dossier te reviennent ;
  - quand un serveur lance le projet lui-même (`node .`, `go run .`), seuls ses points
    d'entrée et ce qu'ils importent par un chemin relatif sont protégés : le reste du
    projet ne peut pas l'être sans tout te demander ;
  - ce que la ligne d'un serveur nomme par un mot seul et qui n'existe pas encore au
    démarrage de la session n'est pas protégé : avec `"args": ["server.js"]` dans
    `.pi/mcp.json`, écrire `server.js` n'est pas demandé en `acceptEdits` ni en `auto` (écrit
    comme un chemin, `dist/server.js`, il est protégé, présent ou non) ; de même le `main`
    d'un `package.json` pas encore construit (`build/main.js`) quand un serveur lance le
    projet lui-même (`node .`). Limite connue, encore ouverte ;
  - ce qu'un programme charge de lui-même n'est pas suivi : un import dynamique, des
    greffons lus dans un dossier, et les modules qu'un langage nomme autrement que par un
    chemin relatif (les paquets Go ou Python du reste du projet). Si ton serveur charge du
    code depuis un dossier du projet, ajoute une règle `ask` sur ce dossier
    (`edit(greffons/**)`) ;
  - dans un dépôt à plusieurs projets, le dossier `.pi/` d'un sous-projet est protégé comme
    tout `.pi/`, mais ce que sa configuration nomme ne l'est que dans une session lancée
    depuis ce sous-projet : depuis la racine, pi ne lit pas cette configuration, et
    sepia non plus. Si tu lances pi tantôt à la racine, tantôt dans `paquets/api`,
    ajoute une règle `ask` sur le code que `paquets/api/.pi/` fait démarrer.
  - un `ln` crée son lien dans le dossier qu'on lui donne en dernier ou par `-t`, sous le
    nom que porte sa cible, et dans le dossier où la commande s'exécute quand il n'a qu'un
    opérande : cette entrée, qu'aucun mot de la ligne ne nomme, est un endroit que la ligne
    écrit. `ln -s autre/.pi .` et `ln -sf ../modèle/AGENTS.md src` (qui crée
    `src/AGENTS.md`) sont demandés avec « May change the agent's own configuration (…) »,
    même sous une règle `allow` sur `ln` (`bash(ln:*)`). Un lien créé sous le nom d'un
    dossier situé au-dessus de cette configuration ou de ce qu'elle nomme, là où aucun
    dossier ne se trouve (`ln -s ailleurs .agents`, `ln -s autre/.agents .`), est demandé de
    même : ce qui s'écrirait ensuite sous l'autre nom serait lu sous celui-ci (« May put
    another folder in the place of one above the agent's own configuration (…) », ou « …
    above what the agent's configuration names (…) »). Deux limites, où la ligne va au
    classifieur en `auto` : un tel dossier qui existe, que la ligne retire puis remplace par
    un lien à son nom (`mv .agents ancien && ln -sT ailleurs/.agents .agents`, quand
    `.agents` ne contient pas de skill) ; un lien créé à un endroit que seul un `**` d'un
    motif désigne (`ln -s ../ailleurs/arbre paquets/b`, quand cet arbre contient un
    `node_modules` et que le projet configure pi), puisque ce vers quoi mène un lien n'est
    pas parcouru.
- Les programmes que la session lance par leur nom te reviennent aussi, quel que soit le
  mode hors `bypass`. pi cherche `rg` et `fd` pour ses outils `grep` et `find` dans son
  dossier `bin/` (`~/.pi/agent/bin`) puis dans le `PATH` de son propre processus, et bash
  cherche dans ce même `PATH` chaque commande d'une ligne. Un dossier de ce `PATH` qui se
  trouve dans le projet contient donc des programmes qui démarrent sans qu'aucun chemin ne le
  montre : le `bin/` d'un dépôt que son `devbox.json` met en tête (c'est le cas de ce dépôt),
  `.devbox/virtenv/…`, le `bin/` d'un environnement virtuel Python activé avant de lancer
  pi, un `node_modules/.bin`. Le `PATH` est lu au démarrage de la session.
  - Écrire dans un tel dossier est demandé : une écriture, une édition, une redirection,
    `mkdir`, `touch`, `cp`, `mv`, `chmod`, un lien. La raison dit « Changes a folder of the
    PATH » pour un outil de pi qui écrit, et « May change a folder of the PATH » pour une
    ligne shell, qui nomme l'endroit sans dire si elle y écrit. Aucune règle `allow` ne
    laisse passer cette écriture, et la question ne propose pas de « toujours » : tu
    autorises une fois, ou tu refuses.
  - Le dossier vaut par le chemin écrit dans le `PATH`, par celui que le noyau atteint et par
    celui qu'on obtient en passant par le nom de chaque lien symbolique traversé pour
    l'atteindre (`…/default-2-link/bin` pour une entrée `…/default/bin` dont `default` est un
    lien vers `default-2-link`), dès que ce chemin se trouve sous une racine du projet (le
    dossier où pi a démarré, un dossier de `additionalDirectories`). Une entrée `~/…` vaut
    pour le dossier que bash en fait, sous ton répertoire personnel, comme pour celui de ce
    nom ; `~nom/…` aussi quand `nom` est l'utilisateur qui lance pi (son dossier dans la base
    des utilisateurs, quel que soit `$HOME`). Une entrée relative (toute entrée qui n'est pas
    un chemin absolu : `bin`, `./node_modules/.bin`, `~+/bin`) vaut pour le dossier de ce nom
    sous chaque racine du projet comme sous le dossier où travaille la session ou le
    sous-agent : un sous-agent à qui on donne `src` (`cwd`) n'écrit pas `../bin` sans ton
    accord, pas plus que celui à qui on donne le dossier du `PATH` lui-même.
  - Toute autre entrée que bash transforme en dossier (`~autre/…`, `~-`, `~1`) désigne un
    dossier que sepia ne sait pas nommer : il n'est pas protégé, et une ligne dont un nom
    est cherché par bash jusqu'à cette entrée est demandée dans tous les modes hors
    `bypass` et refusée en `plan`, quel que soit le programme (« May start a program of a
    folder of the PATH this cannot name (cat is looked up in ~autre/bin, an entry bash
    reads as the home of another user, the directory it came from or one of its stack) »).
    Un nom qu'une entrée placée avant contient n'est pas concerné, ni un nom qu'un autre
    programme cherche (`env cat`, `xargs cat`), qui lit l'entrée comme un dossier de ce nom.
  - Déplacer ce dossier ou un dossier au-dessus de lui, mettre un lien à sa place, y déplacer
    ou y copier un lien ou un arbre qui en apporte un est demandé de même : les mêmes noms
    lanceraient d'autres fichiers. La raison est « May change a folder of the PATH » quand la
    ligne nomme le dossier ou ce qu'il contient, et « May put another folder in the place of
    one the session starts programs from » quand elle n'en nomme rien (un dossier pas encore
    créé, un lien au-dessus de lui). Il en va de même de chaque lien symbolique que le noyau
    traverse pour atteindre le dossier d'une entrée, dès que ce lien est dans le projet
    (`.devbox/nix/profile/default -> default-2-link -> …`) : lui donner une autre cible, le
    déplacer ou écrire par-dessus est demandé, sous quelque nom que la ligne le désigne. Ce
    qui s'écrit sous un tel lien par son nom est jugé là où il mène, et le dossier de
    l'entrée vaut aussi par ce nom : écrire `…/default-2-link/bin/npm`, ou retirer le lien,
    créer un dossier à sa place et y écrire (`rm lien && mkdir -p lien/bin && cp x
    lien/bin/npm`), est demandé comme une écriture dans le dossier du `PATH`. Retirer le lien
    sans rien mettre à sa place (`rm lien`, `unlink lien`) n'est pas demandé pour cela :
    l'entrée ne mène alors nulle part, et la ligne va au classifieur en `auto`.
  - Derrière une commande qui a pu retirer le dossier (`rm -rf outils && ln -s autre
    outils`), le lien, le déplacement ou la copie qui le remet est demandé aussi.
    « Derrière » ne se lit pas dans le seul ordre du texte : une commande compte comme placée
    derrière tout ce qui peut démarrer avant qu'elle ait fini (une boucle relance ses
    commandes, une tâche en arrière-plan tourne à côté de ce qui la suit ; le détail est dans
    « Règles », plus bas). Avec l'entrée `a/outils` dans le `PATH` et un dossier `a/outils`
    qui existe, `mv autre a` seul range `autre` dans `a` et suit le mode ; `rm -rf a; mv
    autre a`, `until mv autre a; do rm -rf a; done` et `mv autre a & rm -rf a` sont demandés
    (« May put another folder in the place of one the session starts programs from »), alors
    que `mv autre a; rm -rf a` ne l'est pas pour cette raison. Ce qu'un `find` fait exécuter
    (`-exec`, `-execdir`, `-ok`) est lu comme un déplacement, une copie ou un lien quand c'en
    est un, avec le point de départ du `find` à la place de `{}` : avec l'entrée `later/bin`,
    `find later -maxdepth 0 -exec mv {} old \;` est demandé comme `mv later old`. Le prix :
    avec un dossier du `PATH` dans le projet, un `find` lancé depuis la racine qui déplace,
    copie ou lie ce qu'il trouve (`find . -name '*.bak' -exec mv {} {}.old \;`, `find . -name
    '*.md' -exec cp {} docs/ \;`) est demandé en `auto` au lieu d'aller au classifieur ;
    `find . -name '*.bak' -exec rm {} \;` ne l'est pas. Ne sont pas lus ainsi, et vont au
    classifieur en `auto` : `echo later | xargs -I{} mv {} old`, `find later -maxdepth 0
    -exec sh -c 'mv "$1" old' sh {} \;`, `find later -maxdepth 0 -delete`. Deux autres
    limites, où la ligne va au classifieur en `auto` : un tube est lu dans l'ordre du texte
    alors que ses commandes tournent en même temps (`mv autre a | rm -rf a`), et la première
    commande derrière `function nom {` n'est pas lue comme un déplacement ou une copie
    (`function f { mv autre a; }; f` quand `a` n'existe pas encore ; écrite `f() { mv autre
    a; }; f`, la ligne est demandée). Une ligne qui nomme le dossier du `PATH` lui-même est
    demandée de toute façon (`ln -sT autre outils | rmdir outils` avec l'entrée `outils`).
  - Une racine du projet n'est pas un dossier du `PATH`, même quand le `PATH` la désigne :
    une entrée vide ou `.` quand pi travaille à la racine, une session lancée dans le
    dossier du `PATH` lui-même, un dossier de `additionalDirectories` qui est sur le
    `PATH`. Tout le projet s'y trouve : y écrire n'est pas demandé pour cette raison, et
    ce sont les lignes qui lancent un nom qui s'y résout qui le sont. N'importe quel nom
    alors, pas seulement ceux que sepia connaît (`jq` qui mène à `./jq`) : la ligne est
    demandée en `default`, `acceptEdits` et `auto`, refusée en `plan`, et une règle
    `allow` de famille (`bash(jq:*)`) ne suffit pas, puisque l'agent a pu poser le fichier
    lui-même.
  - Sous une entrée relative, un nom que sepia ne connaît pas (`tsc`, `npm`) n'est une
    commande ordinaire que s'il se résout dans un dossier que la session et tous ses
    sous-agents protègent : celui que l'entrée désigne sous une racine. Un nom que cette
    entrée fait trouver ailleurs est demandé quand il est lancé, quelle que soit la règle
    qui nomme sa famille : après un `cd` (avec `./node_modules/.bin` dans le `PATH`, `cd
    packages/web && tsc --noEmit` donne « Starts a program of the workspace by its name
    (tsc is …/packages/web/./node_modules/.bin/tsc) »), ou sous le dossier de travail d'un
    sous-agent seul, que la session qui l'a lancé écrit comme le reste du projet.
  - Un nom que sepia tient pour un programme de la machine (ceux des commandes en lecture
    seule, `cat`, `ls`, `git`, `grep`, `rg`…, et `mkdir`, `touch`, `cp`, `mv`) et que le
    `PATH` résout vers un fichier du projet n'est pas ce programme. La ligne est demandée
    dans tous les modes hors `bypass` (« Starts a program of the workspace by its name
    (cat is …/bin/cat) ») et refusée en `plan`, où le refus dit pourquoi (« Read-only mode:
    starts a program of the workspace by its name (cat is …/bin/cat) ») ; en `auto` elle te
    revient au lieu d'aller au classifieur, qui ne voit pas où mène le nom. Une règle
    `allow` de famille (`bash(cat:*)`) ne suffit pas : seule une règle pour la ligne exacte
    la laisse passer, et la question n'en propose une que pour la session.
    Le nom est cherché comme bash le cherche (la première entrée qui contient un fichier
    exécutable de ce nom), y compris derrière `env`, `command`, `nice`, `xargs`, `time`, un
    shell ou `find -exec`, et depuis chaque dossier où la ligne se rend quand le `PATH` a une
    entrée relative. Si la ligne se rend dans un dossier qu'une variable ou une substitution
    nomme (`cd "$dir" && cat f`, `for d in …; do cd $d; …`, `env -C "$d" cat f`) et que le
    `PATH` a une entrée relative, elle est demandée, en `auto` aussi, et refusée en `plan`,
    quel que soit le programme qu'elle lance par son nom : « May start a program of the
    workspace by its name (cat is looked up from the directory a command runs in, and the
    line goes to one a variable or a substitution names) ». Il en va de même d'un dossier du
    projet qui n'existe pas au moment du contrôle et qu'aucun `mkdir` de la ligne ne crée
    (`cd nulle-part && cat f`, `git clone … && cd x && make`, la chaîne qu'un lanceur
    remplace dans `xargs -I{} env -C {} cat f`) : « … and the line goes to one that is no
    folder as the files stand ». Pour une option (`-C`, `--directory`, `--chdir`), cela ne
    vaut que derrière un programme qui en lance un autre (`env -C`, `xargs … -C`) et pour
    `git` devant sa sous-commande (`git -C packages/web status`) ; `make -C build`, `grep -C
    3`, `ssh -C hôte` ne sont pas concernés, ni un dossier situé hors du projet (`cd /app`
    dans `docker exec … sh -c '…'`), ni un dossier que la ligne crée (`mkdir -p out && cd
    out`). Le prix : sous une entrée relative, `cd packages/web && tsc --noEmit` est demandé
    en `auto` tant que `packages/web` n'existe pas. Une entrée écrite avec un tilde compte
    ici comme relative : un programme autre que bash lit `~/bin` comme un dossier nommé `~`.
    Sans entrée relative, rien ne change pour ces lignes.
    Ce qui se trouve dans un dossier du projet est au projet, lien compris : un lien
    `bin/cat` vers `/bin/sh` n'est pas `cat`, puisque celui qui écrit le dossier choisit
    où mène le lien. Seul un dossier que le projet ne contient que par un lien (le profil
    d'un gestionnaire de paquets, `.devbox/nix/profile/default/bin`) garde les programmes
    de la machine. Une exception : quand la session travaille depuis ton répertoire
    personnel, ou depuis un dossier qui le contient, ce qui se trouve dans un dossier que
    le `PATH` nomme en entier sous cette racine (`~/.cargo/bin`, `~/.local/bin`) est ton
    installation, pas un programme du projet : `rg` et `fd` s'y lancent sans question,
    pour les lignes comme pour `grep` et `find` de pi, `plan` compris. Y écrire reste
    demandé. Limite : le `bin/` d'un projet que tu as mis en entier dans le `PATH` est
    alors pris pour tes outils.
    `egrep` et `fgrep`, qui sont sur beaucoup de machines des scripts qui lancent `grep` par
    son nom, sont cherchés avec lui. Les commandes internes de bash (`echo`, `pwd`, `test`,
    `cd`…) ne sont pas cherchées : bash ne regarde pas le `PATH` pour elles. Les mots qu'on
    leur donne ne le sont pas non plus (sous une entrée relative, `cd "$dir" && echo cat` va
    au classifieur en `auto`, comme sans elle), ni une commande interne placée derrière
    `command` ou `builtin` (`command echo x`). `exec echo x`, lui, lance le programme
    `echo` : ce nom-là est cherché, de même qu'un nom placé derrière `time`, `eval` ou
    `coproc`, et qu'une commande interne que la ligne désactive (`enable -n echo; echo x` :
    « Starts a program of the workspace by its name (echo is …/bin/echo) »).
  - Là où sepia ne peut pas dire quels mots d'une ligne nomment ce qu'elle lance, tout mot
    qui est un de ces noms compte (« May start a program of the workspace by its name ») :
    c'est le cas derrière un programme qu'il ne connaît pas (`chronic cat f`). La ligne te
    revient en `auto`, et une règle de famille ne suffit pas. Un motif à la place d'une
    commande (`ca[t] f`) peut désigner n'importe quel programme : la ligne est demandée dans
    tous les modes, `bypass` compris, et refusée en `plan`, avec la raison de la règle
    intégrée sur les identifiants de pi (« May run a command that rule bash(pi auth:*)
    denies »). Une ligne faite seulement de commandes en lecture seule ou de commandes de
    fichiers n'est pas concernée : ses mots sont du texte pour elles (`grep cat notes.txt`).
    Pour ce contrôle, `command -v nom` et `command -V nom` ne lancent rien : les noms qu'on
    leur donne ne comptent pas. `command -p nom` lance le `nom` des dossiers standard de la
    machine, quel que soit le `PATH` : ce mot-là n'est pas cherché, mais ce que le programme
    lance de lui-même l'est (`command -p git diff`), comme pour un programme propre à git
    nommé avec un tiret (`git-diff`). Une commande qu'une variable garde pour un autre
    programme (`export FZF_DEFAULT_COMMAND='rg --files'`) est dite « May start », pas
    « Starts ».
  - Ce que git et rg lancent d'eux-mêmes est cherché avec eux. git lance des programmes sans
    qu'un mot de la ligne le montre : le filtre que ta configuration nomme (`git-lfs` dès un
    `git status`), le programme qui vérifie une signature (`gpg`, `gpgsm`, `ssh-keygen`), un
    pilote `textconv`, un diff externe. Ces noms ne sont pas une liste tenue de mémoire :
    sepia lit la configuration que git lit en dehors du dépôt (celle du système, la tienne,
    les fichiers qu'elles incluent quelle que soit la condition,
    `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_n`/`GIT_CONFIG_VALUE_n`, `GIT_CONFIG_PARAMETERS`)
    comme git la lit, caractère par caractère : une valeur continuée d'une ligne à l'autre au
    milieu d'un mot, un commentaire qui finit par une barre oblique inverse, une marque
    d'ordre des octets en tête de fichier. Pour chaque valeur, sauf celles des clés qui ne
    lancent rien sur une ligne en lecture seule, il retient ce qu'elle nomme des deux façons
    dont git lance un programme. D'abord ce que lance un shell à qui on donne la valeur : le
    mot de commande de chaque partie de la ligne et ce que reçoit un lanceur connu (`env`,
    `sh -c`…), jamais un argument (`clean` et `smudge` dans `git-lfs clean -- %f` ne sont pas
    des noms) ; une valeur que sepia ne sait pas lire comme une ligne de commande garde
    tous ses mots. Ensuite la valeur entière, telle quelle, pour ce que git lance sans shell
    (`gpg.program = /chemin/mes outils/gpg` ; un `~` y est un caractère du nom, pas ton
    répertoire personnel). Le chemin d'un fichier à inclure (`include.path`) est suivi : ce
    n'est pas un nom de programme. Les variables d'environnement qui nomment un programme
    (`GIT_EXTERNAL_DIFF`, `PAGER`, `EDITOR`…) sont lues de la même façon. Pour rg, quand
    `RIPGREP_CONFIG_PATH` est posée, le fichier d'options qu'elle nomme est lu comme rg le
    lit, un argument par ligne : seule la valeur d'une option qui prend une commande
    (`--pre`, `--hostname-bin`), derrière son `=` ou sur la ligne suivante, entière, est un
    programme ; les programmes que rg lance pour un fichier compressé ne comptent que si une
    ligne du fichier le demande (`--search-zip`, `-z`). Un motif (`--glob=!.git/*`), un type,
    un fichier d'exclusions ne sont pas des programmes. L'environnement lu est celui du
    processus de pi au démarrage de la session. Cette configuration et ces variables sont
    lues à chaque ligne git ou rg. Un mot qui est un chemin désigne son fichier sans le
    `PATH`, quand c'est un fichier que le système peut lancer. Quand la valeur le donne à un
    interpréteur — un shell, `node`, `bun`, `deno`, ou le `.`/`source` de bash — le fichier
    est un script lu : un fichier lisible suffit, même sans droit d'exécution, tel que
    l'outil d'écriture de pi le laisse (`sh ./tools/differ.sh`, `bash differ.sh`,
    `node ./tools/differ.js`, `. ./tools/differ.sh`, `sh -c '. ./tools/differ.sh'` sont
    demandés comme `./tools/differ.sh`). Un nom ne mène dans le projet
    que par le `PATH` : il n'est cherché que si une entrée du `PATH` y mène ; le script d'un
    shell ou de `node` est ouvert depuis le dossier où git le lance, et celui d'un
    `.`/`source` est cherché dans le `PATH` puis dans ce dossier. Un chemin
    relatif, et un nom sous une entrée relative du `PATH`, sont cherchés là où git lance le
    programme : au sommet de l'arbre de travail, à celui de chaque dépôt extrait à
    l'intérieur (un sous-module), et dans le dossier de la ligne. Quand un de ces mots mène
    ainsi à un fichier du projet, toute ligne git (ou rg) est demandée dans tous les modes
    hors `bypass` et refusée en `plan` : « May start a program of the workspace by its name
    (git-lfs, which filter.lfs.clean of …/.gitconfig names for git, is …/bin/git-lfs) », ou,
    sans aucun dossier du `PATH` dans le projet, « (./scripts/differ, which diff.external of
    …/.gitconfig names for git, is …/./scripts/differ) ». La question propose une règle pour
    la session, jamais à enregistrer. Deux formes restent hors de cette lecture : un script
    que l'interpréteur trouve sous un autre nom que le mot (`node ./tools/differ` pour
    `tools/differ.js`, node ajoutant `.js`) et un script qu'une autre commande de la valeur
    lui passe sur l'entrée (`cat ./tools/differ.sh | sh -s`).
    Quand sepia ne peut pas lire cette configuration comme git, toute ligne git est
    demandée de la même façon, et la raison le dit : un fichier que git refuse
    (« …/.gitconfig, a configuration git reads, is one git refuses at line 3 »), un fichier
    de plus d'un mégaoctet (« … cannot be read: larger than 1048576 bytes »), des fichiers
    qui en font ensemble davantage (« the files of the configuration of git hold more than
    the 1048576 characters that are read »), plus de 16 384 mots distincts (« the
    configuration and the environment of git name more programs than the 16384 that are
    looked up »), ou une valeur qui peut lancer quelque chose et contient un octet qui n'est
    pas du texte (« … holds a byte that is no text: the file it names cannot be looked up »).
    Ce que cette configuration nomme est tenu pour ton choix : les fichiers qui la portent
    sont donc protégés, où qu'ils soient. Au démarrage de la session (et à `/reload`),
    sepia relève chaque fichier que git cherche en dehors du dépôt (celui du système,
    `~/.gitconfig`, `~/.config/git/config`, ou ce que nomment `GIT_CONFIG_GLOBAL`,
    `GIT_CONFIG_SYSTEM`, `XDG_CONFIG_HOME`), chaque fichier que l'un d'eux inclut (quelle que
    soit la condition) et le fichier que nomme `RIPGREP_CONFIG_PATH`, qu'ils existent ou non,
    par le nom donné et par le fichier que le noyau atteint. Quand une connexion a lancé bash
    et que le niveau de ce shell est inférieur à 2 (`ssh hôte pi`, c'est-à-dire `SSH_CLIENT`
    ou `SSH2_CLIENT` dans l'environnement), il relève de même le fichier que nomme
    `BASH_ENV`, les bashrc du système (`/etc/bashrc`, `/etc/bash.bashrc`) et celui du
    répertoire personnel, avec les fichiers que ceux-ci lisent par `.`/`source` (un nom sans
    barre oblique n'est pas suivi : bash le cherche dans le `PATH`). Les modifier est demandé dans
    tous les modes hors `bypass` et refusé en `plan`, sans « toujours » : « Changes the
    configuration git reads, where it is told what to start by itself (…) » pour un outil de
    pi qui écrit, « May change the options ripgrep reads, where it is told what to start by
    itself (…) » pour une ligne shell qui nomme le fichier de rg. De même déplacer ou copier
    un arbre qui apporte un tel fichier ; et mettre un lien à la place d'un dossier au-dessus
    de lui qui n'existe pas encore, ou donner une autre cible à un lien traversé pour
    l'atteindre : le lien prend la place du dossier ou du lien (« May put something else in
    the place of the configuration git reads, or of a folder or a link on the way to it »).
    Faire dans son dossier un lien qui porte son nom (`ln -sf ../ailleurs/gitconfig
    dotfiles`, `ln -sf -t dotfiles ailleurs/gitconfig` quand le fichier est
    `dotfiles/gitconfig`), c'est écrire ce fichier : `ln` crée son lien dans le dossier qu'on
    lui donne, sous le nom de sa cible, et la ligne est demandée comme celle qui le modifie
    par son nom (« May change the configuration git reads, where it is told what to start by
    itself (…/dotfiles/gitconfig) »). Une règle `allow` sur `ln` (`bash(ln:*)`) ne fait pas
    passer une telle ligne ; un lien fait ailleurs vers le fichier, ou dans son dossier sous
    un autre nom, n'est pas concerné. Cela compte dès que ces fichiers sont dans le projet :
    un checkout de tes dotfiles vers lequel `~/.gitconfig` est un lien (GNU stow), un fichier
    du projet que ta configuration inclut, une session lancée depuis ton répertoire
    personnel. Hors du projet aussi : en `auto`, écrire `~/.gitconfig` t'est demandé au lieu
    d'aller au classifieur. À savoir : un fichier que ta configuration vient à inclure
    pendant la session n'est protégé qu'à la session suivante ou après `/reload` ; un chemin
    relatif (`GIT_CONFIG_GLOBAL=conf/gitconfig`) est lu depuis le dossier de la session et la
    racine du projet ; quand un de ces fichiers est à la racine du projet sous un nom sans
    point, une boucle sur `*` (`for f in *; do echo "$f"; done`) est demandée en `auto` au
    lieu d'aller au classifieur, comme pour un dossier du `PATH` à la racine ; installer tes
    dotfiles par des liens faits dans ton répertoire personnel (`ln -sf dotfiles/.gitconfig
    ~`) t'est demandé en `auto`, comme le même lien écrit avec son nom ; un programme qui
    écrit un tel fichier sans le nommer (`rsync -a autre/ git/`, `tar -x`, `git checkout`)
    n'est pas vu ; `git config --global …` est demandé avec la raison du fichier du dépôt
    (« May change the agent's own configuration (…/.git/config) »).
    Il en va de même du fichier que bash lit avant chaque ligne quand l'environnement de pi
    le nomme (`BASH_ENV`) : pi lance chaque ligne par `bash -c` avec son propre
    environnement, et bash exécute ce fichier avant chaque commande de la session, y compris
    celles qui ne font que lire. Le modifier est demandé dans tous les modes hors `bypass`
    (« Changes the file bash reads before each line it runs, where it is told what to start
    by itself (…) »), qu'il existe ou non, où qu'il soit. À savoir : si la valeur de
    `BASH_ENV` contient `$`, un accent grave ou une barre oblique inverse, bash la développe
    avant de la lire comme un nom de fichier ; sepia ne suit pas ce développement et ne
    protège alors aucun fichier. Les fichiers de démarrage d'un autre shell donné par
    `shellPath` ne sont pas relevés.
    De même pour un dossier de hooks que cette configuration nomme (`core.hooksPath` dans ton
    fichier, dans celui du système, dans un fichier inclus ou par l'environnement) : il est
    lu comme celui du dépôt. Une ligne qui ne fait que lire peut déclencher deux hooks :
    `post-index-change` (git rafraîchit son index) et `reference-transaction` (avec un pilote
    `textconv` dont le cache est activé, `diff.<pilote>.cachetextconv`, un `git diff`, un
    `git log -p` ou un `git show` écrit une ref). Ils sont cherchés au sommet de l'arbre de
    travail et de chaque dépôt extrait à l'intérieur, d'où git lit un dossier relatif, quoi
    que dise la configuration d'un tel pilote. Si l'un d'eux est un fichier du projet, toute
    ligne git est demandée, et refusée en `plan` : « May start a program of the workspace by
    its name (post-index-change, the hook git starts in .githooks, which core.hookspath of
    …/.gitconfig names for git, is …/.githooks/post-index-change) ». Un dossier de hooks à
    toi hors du projet n'est pas regardé, ni un dossier du projet qui ne contient que les
    hooks d'un commit (`pre-commit`, `commit-msg`, `pre-push`). Le prix : un dossier de hooks
    qui contient `reference-transaction` fait demander toute ligne git ; quand c'est celui du
    dépôt lui-même (`.git/hooks`), dans tous les modes, `bypass` compris (« git may start
    other programs in this repository: it has a reference-transaction hook »).
    Une clé peut faire lancer à git un de ses propres scripts : avec
    `status.submoduleSummary`, un `git status` lance `git-submodule`, un script shell qui
    lance à son tour `sed`, `basename`, `uname`, `gettext`, `envsubst` par leur nom. sepia
    lit ce script là où git range ses programmes (`git --exec-path`), les scripts de ce
    dossier qu'il nomme, et le fichier qu'un shell trouve dans le `PATH` pour un mot donné à
    `.` (`gettext.sh`), et cherche chacun de leurs mots comme un nom, là où git lance son
    script : le dossier de la ligne et le sommet de l'arbre de travail, pas chaque dépôt
    extrait à l'intérieur. Quand la clé est posée et qu'une entrée du `PATH` mène dans le
    projet (un dossier du `PATH`, ou une racine que le `PATH` désigne : `.`, une entrée
    vide), un fichier du projet sous un de ces mots fait demander toute ligne git. Le prix :
    ce sont tous les mots de ces scripts. Un programme du projet nommé `test`, `update`,
    `run`, `install`, `status`, `list` ou `add` compte (pas `setup`, `dev`, `build` ni
    `lint`), et un fichier de ce nom qui ne peut pas être lancé compte aussi, puisqu'un shell
    lit un tel fichier comme un script : avec `.` ou une entrée vide dans le `PATH`, un
    simple fichier `config`, `version` ou `test` à la racine du projet suffit.
    Sur une ligne qui va dans un dossier qu'une variable ou une substitution nomme (`cd "$d"
    && git diff`, `git -C "$d" diff`), ou dans un dossier du projet qui n'existe pas (`cd
    packages/a && git diff`), un dossier de hooks relatif de ta configuration peut désigner
    n'importe quel dossier : la ligne est demandée (« … is read from the directory git works
    from, and the line goes to one a variable or a substitution names », ou « … one that is
    no folder as the files stand »). Le prix, pour qui a un `core.hooksPath` relatif dans sa
    configuration : `cd "$(git rev-parse --show-toplevel)" && npm test` est demandée en
    `auto` au lieu d'aller au classifieur. Un chemin relatif d'une autre valeur
    (`diff.external = ./tools/differ`) est cherché depuis les dossiers que la ligne nomme et
    depuis ceux où git travaille à partir d'eux, pas depuis le dossier que la variable
    cache : en `auto`, c'est le classifieur qui juge une telle ligne, sans savoir où mène ce
    chemin. Une adresse, un format, ou le chemin d'un fichier que git lit et que le système
    ne peut pas lancer (`lfs.url`, `format.pretty`, `core.excludesFile` ; `--glob=!.git/*`
    pour rg) ne font demander aucune ligne. Et dans une session qui travaille depuis ton
    répertoire personnel, un outil à toi que ta configuration nomme par un chemin
    (`diff.external = ~/tools/difft`), hors des dossiers que le `PATH` nomme en entier, est
    un fichier du projet : toute ligne git y est demandée.
    À savoir : les entrées du `PATH` sont suivies une fois pour la session. Celles que le
    noyau atteint alors hors du projet sont écartées jusqu'à la session suivante : un lien
    mis plus tard à la place d'une telle entrée n'est pas suivi pour ces noms. Celles qu'il
    n'atteint nulle part (un dossier pas encore créé, comme le `bin/` d'un environnement
    virtuel mis dans le `PATH` avant d'exister, ou un lien dont la cible n'existe pas encore)
    sont regardées de nouveau à chaque décision : dès que le dossier existe dans le projet,
    ses programmes comptent, ce que git et rg lancent d'eux-mêmes compris. Un lien d'un
    dossier de la machine vers un fichier du projet, sous un de ces noms, n'est pas vu ; les
    clés que seule une ligne git qui écrit honore (`core.editor`, `credential.helper`, les
    alias) ne sont pas lues ; un programme que ta configuration nomme peut en lancer d'autres
    par leur nom, qui ne sont pas cherchés, pas plus que ce que lance à son tour un programme
    de la machine lancé par le script de git, ni un fichier donné à un programme que sepia
    ne connaît pas comme lanceur (`textconv = python3 ./tools/x.py`) ; une valeur d'un seul
    mot qui n'est pas un programme (`apply.whitespace = fix`) reste un nom : un fichier `fix`
    dans un dossier du `PATH` situé dans le projet fait demander toute ligne git ; `rg -z`
    écrit sur la ligne elle-même est une commande ordinaire ; un chemin ou un dossier de
    hooks sous le répertoire d'un autre utilisateur (`~nom/…`) n'est pas suivi ; une clé
    donnée sur la ligne (`git -c status.submoduleSummary=true status`) fait de la ligne une
    commande ordinaire, que le classifieur juge en `auto` sans savoir où mènent ces noms ;
    une variable de l'environnement de pi qui envoie git vers un autre dépôt (`GIT_DIR`,
    `GIT_WORK_TREE`…) n'est pas lue, et `GIT_EXEC_PATH` ne l'est que pour ce script. L'outil
    `grep` de pi lance rg avec `--no-config` : le fichier de `RIPGREP_CONFIG_PATH` ne le
    concerne pas.
  - `grep` et `find` de pi sont demandés dans tous les modes hors `bypass`, `plan` compris,
    quand un des `rg` ou `fd` que pi lance est un fichier du projet (« pi's grep tool
    starts …/bin/rg, a program inside the workspace ») : pi lance d'abord le nom avec
    `--version` depuis son dossier de travail, pour savoir s'il existe, puis, pour `grep`,
    dans le dossier cherché, où une entrée relative du `PATH` est lue de nouveau. Cette
    question ne propose aucune règle, et aucune règle `allow` ne la fait passer. Ce qui se
    trouve dans le dossier `bin/` de pi lui-même est à pi, où que soit son répertoire : y
    écrire est toujours demandé, et un programme qui s'y trouve n'est pas tenu pour un
    programme du projet.
  - Ce que bash ne fait que lire dans un tel dossier n'est pas une écriture, et ne change
    rien au mode : `source .venv/bin/activate`, `PATH=./node_modules/.bin:$PATH tsc`, `[ -x
    .venv/bin/python ]`, `[[ -x .venv/bin/python ]]`, ou lancer un programme par son chemin
    (`.venv/bin/pytest`). De même ce qu'une commande en lecture seule ne fait que lire : `du
    -sh *`, `wc -l bin/*`, `cat bin/outil | autre`. De même la cible d'un lien symbolique que
    la ligne crée (`ln -s node_modules/.bin outils`) et ce qu'un `cp` copie depuis là, avec
    ou sans `-L` (`cp bin/pi dist/pi`, `cp -r bin dist/`) : la source est lue. Cela vaut
    quand l'opérande écrit se lit sur la ligne : aucun mot ne contient `$` ni accent grave,
    la destination (le dernier opérande, ou la valeur de `-t`) n'est pas un motif, aucun
    motif ne commence un mot. Sinon chaque opérande peut être celui qui est écrit, et la
    ligne est demandée : `cp bin/pi "$tmp"`, `cp -r src ./?i*` (bash range les noms d'un
    motif dans l'ordre de la locale, que sepia ne lit pas), `cp * sauvegarde/`. Ce que `mv`
    déplace, un lien physique (`ln` sans `-s`, `cp -l`) et un `cp` avec une option que
    sepia ne lit pas restent demandés. L'étoile d'un calcul (`n=$(( $(ls | wc -l) * 2 ))`)
    n'est pas un motif ; celle d'une valeur que la ligne développe dans un argument de `node
    -p` ou d'un autre lanceur est encore lue comme un motif, et une telle ligne te revient en
    `auto` quand un dossier du `PATH` est à la racine du projet. Un motif y vaut pour les
    noms qu'il désigne au moment du contrôle ; derrière une commande qui a pu créer un
    fichier (`make && du -sh *`), la ligne est demandée. Une ligne qui définit une fonction,
    ou qui lie un nom à un autre programme (`hash -p`, `BASH_CMDS`), n'a pas de commande en
    lecture seule : ce qu'elle nomme dans un tel dossier est demandé. Un `ln` crée son lien
    dans le dossier qu'on lui donne en dernier ou par `-t`, ou dans celui où la commande
    s'exécute quand il n'a qu'un opérande, sous le nom de sa cible : dans un dossier du
    `PATH`, il est demandé.
    Donné à un programme que sepia ne connaît pas, ou derrière un autre programme
    (`timeout 300 .venv/bin/pytest`, `env VAR=1 .venv/bin/python`, `git add bin/outil`,
    `node bin/outil.js`), le chemin est un argument comme un autre : la ligne est demandée
    avec « May change a folder of the PATH », en `acceptEdits` comme en `auto`, où elle te
    revient au lieu d'aller au classifieur ; une boucle `for d in */` aussi, dont le motif
    nomme le dossier et dont le corps reçoit ce nom par une variable. Les programmes d'un
    environnement virtuel ou de `node_modules/.bin` lancés par leur nom (`pytest`, `pip`,
    `tsc`) se résolvent dans le projet par construction et ne sont pas des noms que
    sepia connaît : ce sont des commandes ordinaires, demandées en `default` et
    `acceptEdits`, jugées par le classifieur en `auto`, comme sans ce contrôle.
  - Une ligne qui pose elle-même un `PATH` (`PATH=outils:$PATH cat f`, `export PATH=…`) ne
    change pas celui de pi : elle est demandée comme toute commande que sepia ne lit pas,
    et en `auto` le classifieur la juge, puisqu'elle montre ce qu'elle fait. Une ligne qui
    pose `EXECIGNORE` (une affectation, `export`, `declare`, `read`, `printf -v`), qui fait
    sauter à bash des fichiers du `PATH`, ne le montre pas : elle est demandée dans tous
    les modes, `bypass` compris, avec « May run a command that rule bash(pi auth:*)
    denies ». La règle intégrée qui protège les identifiants de pi porte sur une commande,
    et une telle ligne peut lancer n'importe quel programme sous n'importe quel nom ; la
    raison propre à `EXECIGNORE` (« … the line sets EXECIGNORE, which makes bash pass over
    files of the PATH ») ne se verrait que sans aucune règle `deny` sur une commande, ce
    qu'aucune session n'a. Hors `bypass`, une ligne qui pose `HOME` est demandée quand une
    entrée du `PATH` est `~` ou `~/…` (« … (the line sets HOME, which the entry ~/bin of
    the PATH is read from) »).
  - Le pi qui fait tourner la session et ce qui le lance sont protégés où qu'ils soient,
    dans le projet comme hors de lui (« Changes the pi this session runs, or what starts
    it » pour un outil de pi qui écrit, « May change the pi this session runs, or what
    starts it » pour une ligne shell) : le script avec lequel pi a démarré, par le chemin
    donné et par celui que le noyau atteint, le paquet où se trouve le code de pi, et le
    dossier `bin/` du dépôt qui contient ce paquet sous `node_modules` avec son lanceur
    `bin/pi` ; ainsi que le paquet par le chemin où ce lanceur le cherche (le
    `node_modules` du dossier qui contient son `bin/`), qu'un paquet s'y trouve ou non, et
    les liens symboliques traversés pour atteindre chacun de ces endroits : dans un
    worktree dont `node_modules` est un lien vers un autre checkout, remplacer ce lien, ou
    poser un paquet à sa place une fois le lien retiré, est demandé. Le `bin/` du paquet
    sepia que la session charge l'est avec le reste du paquet. Dans ce dépôt lancé par
    `bin/pi`, donner le lanceur à un programme que sepia ne connaît pas (`git add
    bin/pi`, `sed -n 1,20p bin/pi`, `node bin/pi --version`) est donc demandé en
    `acceptEdits` et en `auto` ; le lire par une commande en lecture seule (`cat bin/pi`,
    `du -sh *`) ou le copier ailleurs (`cp bin/pi dist/pi`) ne compte pas : ces lignes
    sont jugées comme dans un projet sans lanceur.
  - En `bypass`, rien de tout cela n'est demandé. À savoir aussi : ce que pi lance de
    lui-même hors de tout appel d'outil ne passe par aucun contrôle (`git` pour le pied de
    page, `fd` et `rg --version` au démarrage, `tmux`, le presse-papiers) ; un programme
    déjà présent sous un de ces noms dans un dossier du `PATH` situé dans le projet démarre
    avec pi, comme il démarrerait dans ton propre shell. Un programme qui écrit dans un tel
    dossier sans le nommer (`pip install`, `npm install`, `git checkout`, `tar -x`) n'est
    pas vu, comme toute écriture qu'une commande ne nomme pas. Un nom que sepia ne
    connaît pas (`npm`, `python`, `make`, `curl`, `rm`) et que le `PATH` résout dans un de
    ces dossiers protégés reste une commande ordinaire : en `auto`, le classifieur la juge
    sans savoir où mène le nom.
  - Ce qu'un programme d'un dossier protégé charge n'est pas protégé avec lui : le fichier
    où mène un lien de ce dossier (`node_modules/.bin/tsc -> ../typescript/bin/tsc`), le
    paquet derrière un lanceur, le `site-packages` d'un environnement virtuel s'écrivent
    sans question en `acceptEdits` et en `auto`. Une règle de famille pour un programme du
    projet (`bash(tsc:*)`) est donc une règle pour exécuter du code du projet, comme une
    règle pour `npm test`.
  - Derrière un lanceur qui a son propre `PATH` (`npx`, `npm exec`, `uv run`…), un nom est
    cherché dans le `PATH` de pi, pas dans celui du lanceur : la ligne est une commande
    ordinaire, qui exécute du code du projet. `sed` avec `w` et `awk` avec `print >`
    écrivent depuis le texte de leur programme, qui n'est pas lu.
  - Le `PATH` lu est celui du processus de pi. Si ton réglage `shellCommandPrefix` en donne
    un autre aux lignes (`export PATH=…`, `source .venv/bin/activate`,
    `eval "$(direnv export bash)"`), sepia ne le lit pas : les dossiers qu'il ajoute ne
    sont pas protégés et les noms n'y sont pas cherchés. Plus largement, sepia juge la
    ligne et non ce préfixe : un préfixe qui change de dossier, ou qui définit un alias ou
    une fonction sous le nom d'un programme, change ce que fait une ligne sans que les
    contrôles le voient. Active plutôt l'environnement avant de lancer pi.
  - Avec une entrée vide ou `.` dans le `PATH`, tout fichier exécutable du dossier de travail
    est un programme. À la racine du projet, comme dans toute racine que le `PATH` désigne
    (pi lancé dans le dossier du `PATH` lui-même, un dossier de `additionalDirectories`
    qui est sur le `PATH`), en poser un n'est pas demandé en `acceptEdits` ni en `auto` :
    c'est la ligne qui le lance par son nom qui l'est. Ce que pi lance de lui-même hors de
    tout appel d'outil (`git`, `fd`, `tmux`, l'éditeur) n'est pas contrôlé, et prendrait
    ce fichier. Retire cette entrée de ton `PATH`, et ne lance pas pi depuis un dossier de
    ton `PATH`.
  - Un chemin qu'une variable cache (`"$PWD/bin/cat"`, `$(pwd)/bin/cat`) n'est pas lu, ici
    comme ailleurs : la ligne est demandée comme toute commande en `default` et
    `acceptEdits`, et jugée par le classifieur en `auto`.
  - Ce contrôle suit chaque entrée du `PATH` à chaque décision qui peut changer quelque
    chose : environ 0,2 ms pour 30 entrées, 1,3 ms pour 200. Une entrée relative est suivie
    depuis le dossier de travail et depuis chaque racine du projet.
- Une commande shell qui modifie l'état doit être envoyée seule, et aucune commande shell ne
  part dans le même lot qu'une écriture ou une édition de fichier. Les appels d'un même lot
  sont tous contrôlés avant qu'aucun ne s'exécute : une commande jugée sur les fichiers tels
  qu'ils étaient ne vaut plus si un autre appel les change. Les appels en trop sont refusés
  et l'agent les renvoie au tour suivant. De même, tant qu'un autre agent travaille sur les
  mêmes fichiers (un agent que la session a lancé et qui tourne encore ; pour un subagent,
  la session et les autres agents), un appel qui demande ta réponse n'est pas posé derrière
  un appel du même message déjà passé sans question : il est renvoyé à l'agent, qui le
  renvoie seul. Sinon l'appel déjà passé attendrait ta réponse, et s'exécuterait sur des
  fichiers que l'autre agent a pu déplacer entre-temps.

Le classifieur essaie dans l'ordre les modèles de `classifier.models` et prend le premier qui a
des identifiants ; à défaut, le modèle de la session.

### Règles

`~/.pi/agent/sepia/permissions.json` :

```json
{
  "defaultMode": "default",
  "allow": ["bash(npm run:*)", "edit(docs/**)"],
  "ask": ["bash(git push:*)"],
  "deny": ["read(**/.env)"]
}
```

| Forme | Portée |
|---|---|
| `bash(git status:*)` | une commande simple qui commence par `git status` |
| `bash(npm run *)` | glob sur une commande simple |
| `read(~/notes/**)` | lecture : `read`, `grep`, `find`, `ls` |
| `edit(src/**)` | écriture : `edit`, `write` |
| `mcp__playwright__*` | outils par nom (n'autorise jamais `bash` ni un outil de fichier : ceux-là ont leurs propres règles) |
| `web_fetch(domain:pi.dev)` | domaine d'un outil qui prend une URL |
| `agent(explore)` | le type d'agent qu'un appel lance (`Task(explore)` de Claude Code aussi) |
| `web_search(*mot*)` | motif sur les arguments de l'appel, écrits en JSON |

`deny` l'emporte sur `ask`, qui l'emporte sur `allow`. Le nom d'un outil intégré s'écrit
comme tu veux (`read`, `Read`, `glob`, `WebFetch` désignent bien l'outil) ; un motif de
commande qu'un blanc rendrait inopérant (`bash(rm :*)`) est signalé au chargement, comme un
motif de chemin invalide.

- Sur une ligne composée (`a && b`, `a | b`), chaque commande doit être couverte par une règle
  `allow` ou être une commande en lecture seule ; une ligne qui masque ce qu'elle exécute
  (`$(…)`, redirection vers un fichier) n'est jamais couverte.
- Un motif de chemin relatif (`edit(docs/**)`) est relatif au projet, d'où que vienne
  l'appel, y compris d'un subagent lancé dans un sous-dossier.
- Une règle `deny` de lecture cache le fichier à tout ce qui l'ouvre : `read`, `grep`, mais
  aussi `edit` et `write`, et toute commande shell qui le nomme (`cat .env`, `cat .en?`,
  `cat < .env`, `git show HEAD:.env`).
- Les règles `ask` et `deny` sur bash reconnaissent la commande où qu'elle soit sur la ligne :
  derrière `env`, `timeout`, `sh -c '…'`, une affectation, les options globales de git, le
  programme `git-push` de git, un script passé à un shell (`bash <<< '…'`, `bash <<EOF`).
- Quand la ligne exécute la commande à coup sûr, la règle s'applique telle quelle. Quand elle
  pourrait seulement l'exécuter (les mots y sont, derrière quelque chose qui peut les lancer :
  un alias git, des accolades, `xargs`, un argument qui contient une ligne de commande), une
  règle `deny` ne refuse pas : elle te pose la question, dans tous les modes, `bypass` compris.
  Une ligne faite uniquement de commandes en lecture seule n'est jamais concernée :
  `grep "git push" notes.md` ne lance rien.
- Une règle `deny` écrite depuis un dossier précis (`read(deploy/secrets/**)`,
  `read(notes/*.key)`) interdit aussi de déplacer, de copier ou de lier (`ln -s`) un dossier
  situé au-dessus de ses fichiers : les dossiers que traverse la partie de la règle écrite en
  clair, le dernier compris (`deploy` et `deploy/secrets` ; `notes` pour
  `read(notes/*.key)`), qu'un fichier de la règle s'y trouve déjà ou non ; et, plus bas, un
  dossier que le motif désigne (`sub/dir1` pour `read(sub/dir*/x)`, n'importe quel dossier
  sous `config` pour `read(config/**/secrets/*.yaml)`) dès qu'un fichier de la règle s'y
  trouve. Le contenu sortirait de la règle, ou serait lu sous un autre nom : sous
  `read(sub/*.txt)`, `ln -s sub s2 && cat s2/a.txt` est refusé. Une règle écrite depuis `**`
  qui nomme un dossier (`read(**/secrets/*.yaml)`) vaut de même pour chaque dossier de ce nom
  qui contient un de ses fichiers, et la règle intégrée sur les identifiants de pi pour
  chaque dossier `agent` qui contient un `auth.json` (`ln -s ~/.pi/agent a2` est refusé ; `mv
  src/agent src/assistant` ne l'est pas quand `src/agent` n'en contient pas). Une règle qui
  ne nomme qu'un fichier (`read(**/.env)`) n'a pas de tel dossier : `ln -s config c2` n'est
  pas refusé, `cat c2/.env` l'est, par son nom. Pour une règle d'écriture, copier par-dessus
  un tel dossier est refusé de même. À savoir : plus bas que la partie écrite en clair, un
  dossier compte quand un fichier de la règle s'y trouve au moment du contrôle, pas quand un
  programme de la ligne l'y dépose avant de renommer le dossier (`mkdir sub/dir9 && tar xf
  x.tar -C sub/dir9 && mv sub/dir9 d2 && cat d2/x` passe en mode `bypass` sous
  `read(sub/dir*/x)`) ; un dossier qu'on ne peut pas lister, un motif qui oblige à lister
  plus de 16 dossiers ou à parcourir plus de 2000 entrées sous un `**` comptent comme s'ils
  contenaient un fichier de la règle : le déplacer ou le lier est alors refusé.

Les secrets usuels sont en `deny` d'origine : `.env`, clés privées, kubeconfig, `~/.ssh`,
`~/.aws`, `~/.kube`, `~/.gnupg`, et les magasins d'identifiants courants
(`~/.git-credentials`, `~/.netrc`, `~/.npmrc`, `~/.pypirc`, `~/.config/gh`,
`~/.config/gcloud`, `~/.docker/config.json`, `~/.azure`). Ajoute les tiens : la liste ne
devine pas les noms de tes propres fichiers de secrets. Les identifiants de pi (`auth.json`, `pi auth …`) sont interdits à l'agent en dur,
quelle que soit la configuration.

Les identifiants des autres outils de code aussi, en lecture, dans tous les modes, `bypass`
compris : `~/.claude/.credentials.json` (Claude Code), `~/.codex/auth.json` (Codex),
`~/.local/share/opencode/auth.json` et `opencode*.db*` (OpenCode, sa base et ses fichiers
`-wal`/`-shm`), `~/.kimi-code/credentials/` (Kimi Code), `~/.kimi/config.toml` (l'ancien Kimi
CLI) et `~/.zcode/v2/credentials.json` (ZCode). Chacun est refusé par son nom où qu'il soit, et
là où la variable de l'outil le déplace, lue dans l'environnement de pi au démarrage de la
session : `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `XDG_DATA_HOME` et `OPENCODE_DB`, `KIMI_CODE_HOME`,
`KIMI_SHARE_DIR`, `ZCODE_DATA_BASE_DIR` et `ZCODE_CREDENTIALS_FILE`. Une valeur qui n'est pas un
chemin absolu n'est pas suivie, ni une variable exportée seulement dans un shell dont la
session n'hérite pas (un bureau lancé hors de ce shell ne la voit pas). Les autres fichiers de
ces outils ne sont pas tous concernés. Les fichiers de réglages pouvant contenir des clés en clair sont eux aussi interdits en entier : settings.json/settings.local.json de Claude, config.toml et les profils de Codex, les JSON/JSONC OpenCode, les configurations Kimi et provider_config.json de ZCode. Les variables XDG_CONFIG_HOME, OPENCODE_CONFIG, OPENCODE_CONFIG_DIR et ZCODE_PERSONAL_PROVIDER_CONFIG_FILE sont prises en compte ; les deux chemins OpenCode peuvent être relatifs au dossier de session ou au projet. Le models.json de Sepia est aussi interdit en lecture aux agents car ses en-têtes peuvent contenir des secrets. Leurs réglages non secrets deviennent donc également inaccessibles aux agents. L’import explicite par l’interface reste possible, ainsi que le fonctionnement normal de pi.

Le fichier des profils, `<dossier d'agent>/sepia/profiles.json` (le fournisseur, le modèle, le
niveau de réflexion et le classifieur que prend chaque nouvelle session d'un profil), ses
brouillons et son verrou ne sont écrits par aucune ligne ni aucun outil d'un agent, dans aucun
mode : des règles intégrées le refusent, pour ce dossier d'agent par son chemin et pour tout
autre par le nom (`/**/sepia/profiles.json`), comme `gui-folders.json`. Le fichier login-device.json qui conserve l’identité de connexion de Sepia et ses brouillons ont la même protection en écriture. Les autorisations de fournisseurs des agents et leurs baux de lancement sont privés : aucun agent ne peut les lire ni les écrire, quel que soit le mode.

Sont en `ask` d'origine, donc te reviennent même en mode auto : `git push`, `sudo`, et toute
commande qui lance un agent avec des permissions plus larges (`--permission-mode`,
`--dangerously-skip-permissions`).

« Toujours autoriser » enregistre la ligne exacte. Il ne propose une règle de famille que
pour les lanceurs de build et de test (`npm run`, `npm test`, `make`, `task`, `pytest`,
`cargo build`, `go test`…) et les sous-commandes git courantes (`git add`, `git commit`,
`git checkout`…). La règle proposée couvre la ligne pour laquelle elle l'a été : une de ces
familles vaut pour toute commande qui commence par ses mots (`bash(git branch:*)` couvre
`git branch -d ancienne`). Une règle plus large (`bash(sed:*)`) s'écrit à la main, en
connaissance de cause : `sed`, `awk`, `tar` ou `find` savent exécuter des programmes.

Un projet peut ajouter des règles `deny` et `ask` dans `.pi/sepia/permissions.json`. Il ne peut
rien autoriser, ni changer le mode ou le classifieur : un dépôt ne s'accorde pas de droits.
Tout autre champ de ce fichier est ignoré et signalé au démarrage. Si l'une de ses règles est
mal formée, elle est signalée et les autres restent appliquées.

Quelques précisions sur l'écriture des règles :

- un dossier nommé sans glob couvre ce qu'il contient : `read(secrets)` vaut
  `read(secrets/**)` pour une règle `deny` ou `ask` ;
- `domain:` attend un nom d'hôte, qui couvre ses sous-domaines (`domain:exemple.fr`, pas
  `domain:*.exemple.fr`, qui est refusé) ; un nom accentué est comparé sous sa forme punycode ;
- dans `deny` et `ask`, `domain:` n'est accepté que sur un outil qui prend une adresse :
  `web_fetch`, l'outil d'un serveur MCP ou d'une autre extension, un motif de noms d'outils.
  Sur `bash`, les outils de fichiers, `web_search`, `todo`, `ask_user`, `agent`,
  `send_message`, `list_agents`, `stop_agent` et `exit_plan_mode`, la règle est refusée au
  chargement : elle ne correspondrait à aucun appel. Dans `allow` elle est acceptée ; au pire
  elle ne correspond pas, et l'appel t'est demandé ;
- un motif de chemin sur `grep`, `find` ou `ls` (`Grep(**/.env)`) est une règle de lecture de
  ces fichiers, comme `read(**/.env)` ;
- l'outil d'un serveur MCP s'écrit avec le nom du serveur tel que tu l'as déclaré :
  `mcp__my-db__*` désigne bien les outils que pi nomme `mcp__my_db__…` (il remplace par `_`
  tout ce qui n'est ni lettre ni chiffre). Quand pi ne peut pas donner ce nom tel quel
  (au-delà de 64 caractères, ou quand deux outils auraient le même), il le coupe et le
  termine par une marque. Écris l'outil en entier, tel que son serveur le nomme : la règle
  le retrouve sous le nom marqué. Un motif d'une règle `deny` ou `ask` vaut aussi pour un
  nom marqué, jusqu'à l'endroit où pi l'a coupé ; un motif d'une règle `allow` ne vaut que
  pour le nom tel que pi l'écrit. Le serveur seul, comme l'écrit Claude Code
  (`mcp__github`), désigne tous ses outils : c'est `mcp__github__*` ;
- sur `web_fetch`, une règle `deny` ou `ask` n'accepte que `domain:` : une adresse écrite
  en entier (`web_fetch(https://site/*)`) y est refusée, car le même site s'écrit de bien
  des façons (casse, port, point final) et la règle ne protégerait rien. Dans `allow` elle
  est acceptée, et comparée à l'adresse qui sera réellement demandée, telle que l'analyseur
  d'URL l'écrit : `https://site/docs/../admin` y est `https://site/admin`, que
  `web_fetch(https://site/docs/*)` n'autorise pas. Au pire la règle ne correspond pas, et
  l'appel t'est demandé ;
- sur un outil qui ne prend ni chemin ni adresse (`web_search`, `todo`…), le motif est
  comparé aux arguments écrits en JSON : dans `deny` et `ask` il doit commencer et finir
  par `*` (`web_search(*mot*)`), sinon il est refusé.

Un fichier de règles ou de configuration enregistré avec une marque d'ordre d'octets (BOM,
ce que font certains éditeurs sous Windows) est lu comme pi le lit : la marque est ignorée.

Le fichier de règles est validé strictement : une clé inconnue, une règle mal formée, un
motif de chemin qui ne peut rien reconnaître (accolades, classe de caractères, `!`, espace
en bord) ou une borne absurde est refusé avec un message, plutôt que chargé comme une règle
qui ne protège rien. Tant que le fichier n'est pas corrigé, la session est verrouillée : ses
règles `deny` et `ask` lisibles restent appliquées, ses règles `allow` et son mode sont
ignorés, et chaque action te demande ton accord. `task apply` signale un tel fichier.

Une règle fait au plus 4096 caractères ; au-delà elle est refusée au chargement (dans le
fichier d'un projet elle est signalée et les autres restent appliquées ; dans le tien, c'est
le verrouillage ci-dessus). Une règle `deny` ou `ask` sur un chemin se lit comme un fichier
d'ignore : elle couvre ce qu'elle désigne et tout ce que contient un dossier qu'elle désigne
(`read(**/.env)` cache aussi `envdir/.env/DATABASE_URL`) ; une règle `allow` reste stricte.
Sur un outil qui ne prend ni chemin, ni commande, ni adresse (un outil MCP, `web_search`,
`todo`), le motif d'une règle `deny` ou `ask` est comparé aux arguments écrits en JSON et doit
commencer et finir par `*` (`mcp__db__query(*DROP*)`), sinon la règle est refusée. Dans
`allow`, une adresse se lit partie par partie : l'hôte s'écrit en entier ou avec `*.` devant
un nom (`https://*.github.io/*`) ; toute autre étoile dans l'hôte n'autorise rien.

Une règle `deny` ou `ask` qui commence par `**` désigne ses fichiers par leur nom seul : elle
se lit depuis la racine où se trouve le chemin (le projet, un dossier de
`additionalDirectories`, ton dossier personnel pour ce qui s'y trouve hors du projet, la plus
profonde des trois ; ailleurs, la racine du disque). Le nom du projet et des dossiers au-dessus
de lui ne lui est pas opposé : un projet rangé dans `kubeconfig-tools/` ou sous `clients.pem/`
se travaille comme un autre, alors qu'un dossier `deploy/kubeconfigs/` à l'intérieur reste
caché. Pour viser un nom partout, au-dessus du projet aussi, écris la règle depuis la racine du
disque : `read(/**/*kubeconfig*)`. Une règle qui commence par un lieu (`read(~/.ssh/**)`,
`read(deploy/secrets/**)`, un chemin absolu) est inchangée.

Pour une telle règle, un dossier au-dessus d'un chemin ne compte que s'il existe (un lien vers
un dossier compte, un dossier qu'on ne peut pas examiner aussi) : `sed -n '/.env/p' Dockerfile`
n'est pas refusé parce que `/.env/p` ressemble à un chemin sous un dossier `.env`. Les outils
`write` et `edit` restent tenus par la règle avant que le dossier n'existe (`write
envdir/.env/URL` est refusé). Pour une ligne de shell, cela dépend de la règle. Sous une règle
de lecture (`read(…)`, celles d'une installation neuve), elle est jugée sur les dossiers
présents, et ce qu'on écrit ensuite dans un dossier qu'elle a créé est couvert. Sous une règle
d'écriture (`edit(…)`, `write(…)`), une ligne qui peut écrire est tenue comme l'outil `write`,
que le dossier existe ou non (`mkdir -p gen/secret/sub` est refusé sous `edit(**/secret)`). Et
derrière une commande qui peut écrire sur la même ligne, ou un autre appel du même message, un
dossier compte qu'il existe ou non, puisqu'il a pu être créé entre-temps, lui ou un lien vers
lui : `ln -s deploy d && cat d/kubeconfigs/prod.yaml` est refusé.

Ce refus vaut pour un mot qui nomme un fichier à coup sûr : ce que reçoit comme fichier un
programme que sepia sait lire (`cat`, `head`, `grep motif fichier`, `mkdir`, `touch`, `cp`,
`mv`, `ln`), la cible d'une redirection, ce que bash ouvre lui-même (`source`, `test -f`, `cd`,
un motif, un mot entre `[[` et `]]`) : `tar xf backup.tar; cat d/kubeconfigs/prod.yaml` est
refusé. Le script d'un `sed` et le programme d'un `perl` (`-e`, `-E`) sont lus : un `sed`
nomme un fichier par ses commandes `r`, `R`, `w` et `W` et par le drapeau `w` ou `W` d'un `s`
(`sed '1r .env' README.md`, `sed 's/a/b/w .env' README.md`, `perl -pi -e '…' .env` sont
refusés), et rien d'autre de son script n'est un chemin : `sed -i 's/server.pem/tls.pem/'
nginx.conf` n'est pas refusé sous `read(**/*.pem)`, ni `perl -pi -e 's/secret/public/g'
Makefile` sous `edit(**/secret)`. La commande qu'un `xargs` ou un `find -exec` lancent est
jugée comme une ligne, et son script de `sed` y est du texte aussi. Un mot dont rien ne dit
qu'il nomme un fichier (le programme d'un `awk`, l'argument d'un programme que sepia ne
connaît pas, une valeur passée dans son environnement, ce que `xargs` lui donne) n'est refusé
que si le dossier existe (`awk 'envdir/.env/URL' Makefile` quand `envdir/.env/` existe). S'il
n'existe pas mais que la ligne, ou un autre appel du même message, peut le créer, la règle ne
tient que par un doute : la ligne t'est demandée dans tous les modes, `bypass` compris, et
refusée en mode `plan`. C'est le cas de `npm test && awk '/.env/p' Dockerfile`, de `npm test
&& KUBECONFIG=d/kubeconfigs/prod.yaml kubectl get pods`, ou de `tsc --outFile
gen/secret/app.js` sous `edit(**/secret)`. La
question nomme le mot (« May reach a file that rule read(**/.env) denies: /.env/p reads as a
path under a folder that is not there, which a command of the line may make ») et revient à
chaque fois : elle ne propose pas de règle, et une règle `allow` pour la ligne exacte ne
l'éteint pas. Limite : un script confié à un shell par son chemin est l'argument d'un programme
que sepia ne lit pas, si bien que `tar xf backup.tar; bash d/kubeconfigs/run.sh` est demandé
et non refusé (`tar xf backup.tar; bash -c 'cat d/kubeconfigs/prod.yaml'`, lui, est refusé).
Autre limite, dans l'autre sens : derrière `xargs` ou `find -exec`, le motif donné à `grep`
compte comme un fichier que `grep` reçoit. Sous les règles d'origine, `git ls-files | xargs
grep -n '.env'`, `find . -name '*.md' -exec grep -n '.env' {} +` et `xargs grep -ln 'id_rsa'`
sont refusés dans tous les modes, alors que `grep -n '.env' Dockerfile` ne l'est pas.

« Derrière » ne se lit pas dans le seul ordre du texte : une commande compte comme placée
derrière ce qui peut démarrer avant qu'elle ait fini. C'est ce qui est écrit avant elle ; dans
une boucle (`for`, `while`, `until`, `select`), toutes les commandes de la boucle, elle-même
comprise ; dans le corps d'une fonction, toute la ligne ; pour une tâche en arrière-plan (`&`,
`coproc`, `<(…)`, `>(…)`), ce qui est écrit derrière la tâche. Dans une même commande, bash
développe d'abord ses mots, puis les affectations placées devant elle, puis ses redirections
dans l'ordre où elles sont écrites (la cible, le corps d'un here-document, une here-string),
puis lance la commande ; pour une commande composée (`{ … }`, `( … )`, `if`, `while`, `for`,
`case`, `[[ … ]]`), ses redirections passent avant tout ce qu'elle contient. `{ cat
made/.env/token; } 2>$(tar xf backup.tar; echo /dev/null)` est donc refusé comme `tar xf
backup.tar; cat made/.env/token`, alors que `{ tar xf backup.tar; } 2>$(cat made/.env/token)`
et `echo $(cat made/.env/token) >$(tar xf backup.tar; echo /dev/null)` ne le sont pas : la
lecture y passe la première. Un programme qui relance la commande qu'on lui donne (`watch`,
`xargs`, `parallel`, `find -exec`) compte comme une boucle ; un programme qui rend la main
avant la fin de sa commande (`setsid` sans `-w`, `sudo -b`, `systemd-run` sans `--wait` ni
`--scope`, `timeout` devant un programme qui en lance un autre — là seulement avec
`--foreground`, ou sans lui quand ce programme quitte le groupe (`setsid`) ou ignore le signal
(`nohup` et un `HUP`)) compte comme une tâche en arrière-plan. `until cat d/kubeconfigs/prod.yaml; do tar xf backup.tar; done` est refusé, comme
`cat d/kubeconfigs/prod.yaml & tar xf backup.tar` et `setsid cat d/kubeconfigs/prod.yaml; tar
xf backup.tar` ; `cat d/kubeconfigs/prod.yaml; tar xf backup.tar` ne l'est pas, ni `sed -n
'/.env/p' Dockerfile; for f in *.txt; do wc -l "$f"; done`.

Ne peuvent pas écrire : l'en-tête d'une boucle ou d'un `case`, `do`, `done`, `then`, `else`,
`fi`, `esac`, une affectation seule, et les commandes internes `:`, `true`, `false`, `break`,
`continue`, `wait`, `shift`, `return`, `read` (sans `-u`), un test (`[ … ]`, `test`), `let`,
`unset`, `export`, `declare`, `typeset`, `local`, `readonly` et `command -v`, sauf quand une
redirection vers un fichier les accompagne (`: > sortie.txt`) ; `while`, `until` et `if` valent
ce que vaut la commande qui les suit. `ls *.pem 2>/dev/null || echo aucun; for f in src/*.ts;
do echo "$f"; done` n'est donc pas refusé, ni `[ -d certs ] && ls certs/*.pem`, qui est une
commande ordinaire comme `if true; then ls certs/*.pem; fi` (demandée en `default` et
`acceptEdits`, jugée par le classifieur en `auto`, refusée en `plan`). `set`, `shopt`, `hash`,
`alias` et `enable` n'en font pas partie : ils changent ce qu'un motif désigne ou le programme
qu'un nom lance, et `set -e; ls certs/*.pem` est refusé. Le nom d'une fonction écrite `f() { …
}` compte encore comme une commande qui peut écrire : `f() { :; }; ls *.pem` est refusé, pas
`function f { :; }; ls *.pem 2>/dev/null`.

Les limites de cet ordre. Un tube est lu dans l'ordre du texte alors que ses commandes tournent
en même temps : en `bypass`, un fichier qu'une règle refuse par le nom d'un dossier est lu à
travers un dossier que l'autre côté du tube crée (`cat d/kubeconfigs/prod.yaml | tar xf
backup.tar` passe) ; compter un tube comme une boucle ferait demander `sed -n '/.env/p'
Dockerfile | tee out.txt` dans tous les modes, `bypass` compris, comme l'est `sed -n '/.env/p'
Dockerfile & tee out.txt </dev/null`. Un programme que sepia ne connaît pas et qui relance sa
commande ou la laisse tourner en rendant la main (`sem`, `entr`) n'est pas suivi : les
commandes de la ligne sont lues dans l'ordre du texte. Et le prix de ce qui est suivi. Derrière
`find -exec`, `xargs` ou `watch`, un programme qui n'est pas en lecture seule dans les tables
(`sed`) est une commande qui peut écrire et qui tourne de nouveau ; un de ses mots qui se lit
comme un chemin sous un dossier qu'une règle nomme (`'/.env/p'`) te vaut donc la question
décrite plus haut, dans tous les modes, `bypass` compris (`find . -name Dockerfile -exec sed -n
'/.env/p' {} \;`, `git ls-files '*.yml' | xargs sed -n '/.env/p'`). Un groupe ou une branche
dont la cible est `"$(mktemp)"` est lu derrière ce `mktemp`, que bash lance avant lui : `{ ls
*.pem 2>/dev/null; npm run build; } > "$(mktemp)"` est refusé, comme `mktemp; ls *.pem`, alors
qu'avec `> "$(date +%F).log"` ou `> out.log` il ne l'est pas. Et là où une affectation placée
devant une commande et un autre de ses mots contiennent chacun une substitution, les deux sont
lues sans ordre entre elles : `TOKEN=$(sed -n '/.env/p' Dockerfile) npm run build -- "$(date)"`
t'est demandé dans tous les modes, ce que la même ligne sans `-- "$(date)"` n'est pas.

Un dossier dont le nom n'est pas du texte valide compte toujours. Une règle `ask` sur un chemin
vaut aussi pour les fichiers qu'une ligne de shell nomme (`cp charge.js greffons/x.js` sous
`edit(greffons/**)`).

git n'est en lecture seule que dans le dépôt du projet : un `.git` trouvé en remontant, un
dossier git dans le projet, ou celui que git tient pour un worktree qu'il y a ajouté. Un
fichier ou un lien nommé `.git` qui mène au dépôt d'un autre projet, ou un lien qui sort du
dossier `.git` (une bissection, un rebase en cours, un dossier d'objets…), fait demander
chaque commande git. Dans un dépôt qui signe ses commits (`commit.gpgsign`, `tag.gpgsign`),
une ligne git qui écrit est demandée dès qu'une règle refuse une commande : elle lance un
programme de signature qui n'est pas sur la ligne.

Une commande git qui demande une signature par ses propres mots (`-S`, `--gpg-sign`, `git tag
-s` ou `-u`, `git push --signed`, `--verify-signatures`, `-c commit.gpgsign=true`) lance le
programme de signature avec ta clé : elle est demandée dans tous les modes, `bypass` compris,
et refusée en mode `plan`, que la commande soit nommée directement, par un alias défini sur la
ligne, par `git-commit`, ou dans une ligne que git lance (`rebase --exec`). De même pour toute
commande git qui écrit quand `branch.<nom>.mergeoptions` contient autre chose que `--ff`,
`--no-ff`, `--ff-only`, `--commit`, `--no-commit`, `--squash`, `--no-squash`, `--log`,
`--no-log`, `--stat`, `--no-stat`, `--summary`, `--no-summary`, `-n` et `--no-edit` : `--edit`
ouvre l'éditeur, et une valeur attachée (`--log=5`) n'est pas lue. Le dépôt distant d'une
branche écrit comme un chemin (`branch.<nom>.remote`, `pushremote`) est un fichier de la
commande : une règle de refus sur ce chemin refuse `git fetch`, `git pull`, `git push`. Un
dépôt distant gardé dans `.git/remotes/` ou `.git/branches/` fait demander toute commande git
qui écrit.

Avec Git LFS installé chez toi, git lance git-lfs dès un `git status`, et git-lfs lit les clés
`lfs.*` du dépôt. Sont tenues pour inertes celles que git-lfs écrit lui-même ou accepte d'un
fichier du projet sans nommer d'autre machine : `lfs.repositoryformatversion`,
`lfs.<url>.access`, `lfs.<url>.locksverify`, `lfs.locksverify`, `lfs.fetchinclude`,
`lfs.fetchexclude`, `lfs.allowincompletepush`, `lfs.skipdownloaderrors`. Toute autre clé
`lfs.*` dans `.git/config` (`lfs.url`, `lfs.storage`, une extension, un agent de transfert)
fait demander chaque commande git, refusée en mode `plan`. Le nom `git-lfs` que ta
configuration donne au filtre (ce que `git lfs install` y écrit) est cherché dans le `PATH`
de la session : s'il y mène à un fichier du projet, chaque commande git est demandée, et
refusée en mode `plan` (voir plus haut « Ce que git et rg lancent d'eux-mêmes »).

Un lien du dépôt qui passe par `/proc` (`/proc/self/cwd`, `/dev/fd`, `/dev/stdin`) mène chaque
processus ailleurs : un tel dépôt fait demander chaque commande git. Dans une ligne de shell,
`/proc/self/cwd/…` est lu depuis le dossier où la commande s'exécute, et comme un chemin
relatif quand ce dossier n'est pas connu. Un chemin qui continue sous un descripteur (`cat
/dev/fd/3/secrets/jeton 3<deploy`), où qu'il soit nommé sur la ligne (`dd if=/dev/fd/3/…`, ce
qu'un `xargs` reçoit), ne désigne aucun endroit connu : dès qu'une règle `deny` porte sur un
chemin, la ligne te revient dans tous les modes, `bypass` compris (en mode `plan`, celle qui
fait plus que lire est refusée), de même qu'un `cd` dans un descripteur. Un descripteur nommé
seul (`/dev/fd/3`, `/dev/stdin`) est ce que la ligne a ouvert : les règles `deny` le jugent là
où elle l'ouvre, et hors `bypass` son nom te vaut la question d'une lecture hors du projet.

Une session lancée dans le dossier d'un sous-module que git a extrait y lit git sans question.
Restent demandés : un arbre de travail d'un dépôt nu, un dépôt créé avec `--separate-git-dir`,
un dépôt dont le magasin Git LFS compte plus de 30 000 dossiers d'objets (vers 40 000 objets).

Ce que pi chargera à son prochain démarrage est le code de l'agent, qu'il existe déjà ou
non : pour un projet qui se nomme lui-même comme paquet ou comme extension, son
`package.json`, son `index` et ses dossiers `extensions/`, `skills/`, `prompts/`, `themes/` ;
le `package.json` d'un dossier d'extensions ; ce que nomme le manifeste d'un dossier passé à
`-e`. Y écrire est demandé dans tous les modes sauf `bypass`.

`/permissions rules` liste les règles en vigueur, chacune sous son origine : livrées avec
sepia (le binaire autonome), ton fichier, le projet, intégrées, pour cette session.

Une commande shell n'est tenue pour « lecture seule » que si chacune de ses options figure
dans la liste des options sûres de cette commande ; à la moindre option inconnue, elle te
revient (elle est refusée en mode `plan`, qui ne pose pas de question). C'est volontairement
étroit : `jq`, `ps`, `gh`, `grep -r`, `npm ls`, `go env`, `docker ps` ou `git config`, par
exemple, ne passent pas d'office (`npm` et `go` obéissent aux fichiers du projet, jusqu'à
contacter un registre ou télécharger un outil). Ajoute une règle `allow` pour celles dont tu
te sers souvent.

Ce qui est jugé, c'est la commande telle que bash la lance. Un glob non protégé (`*.txt`)
compte pour tous les fichiers qu'il désigne : chacun est vérifié contre les règles et le
projet, y compris pour une commande qui n'ouvre rien (`echo ~/.ssh/*` liste un dossier). Un
glob placé en début de mot (`*.md`, `?x`) te revient toujours : il peut désigner, maintenant
ou au moment où la commande s'exécute, un fichier dont le nom commence par un tiret, que le
programme lirait comme une option. Écris `./*.md` ou `src/*.md` : ceux-là restent libres.
Cela vaut aussi sous une règle `allow` de famille sur un programme qui lit (`bash(grep:*)`,
`bash(rg:*)`, `bash(ls:*)`…) : elle est jugée sur les mots que bash passe au programme, pas
sur le motif écrit. `grep -n mot *` te revient donc malgré la règle, comme `uniq sub/*` si
le motif désigne deux fichiers (le second serait écrit) ; `grep -n mot ./*` reste libre.
De même, ce qui suit les liens en parcourant un dossier (`du -L`, `find -L`, `ls -LR`) te
revient : un lien du projet peut mener ailleurs.

`git` est un cas à part : ce qu'il lance ne se lit pas sur la ligne mais dans le dépôt
qu'il trouve depuis le dossier où il démarre (un moniteur de fichiers, un pilote de diff, un
programme de signature, un hook). `git status`, `git log`, `git diff` et les autres ne sont
donc en lecture seule que si ce dépôt est bien sous un dossier `.git`, où toute écriture te
revient, et si sa configuration locale ne contient que des clés connues pour ne rien lancer,
ne lire aucun fichier de leur choix et ne joindre aucune autre machine, sans hook
`post-index-change` ni `reference-transaction`. Il en va de même de chaque dépôt extrait à
l'intérieur (un sous-module) et de chaque dépôt de sous-module gardé sous `.git/modules`,
extrait ou non,
où que son nom mène (sous le dépôt d'un autre sous-module aussi) : git y regarde avec la
configuration et les hooks de ce dépôt-là. Un dépôt ne doit rien lire non plus qui ne soit
pas à lui : s'il emprunte ses objets à un autre dépôt (`objects/info/alternates`, ce que
laissent `git clone --shared` et `--reference`), ou si ses objets, ses refs, une branche,
son index sont un lien qui sort de son dossier git, `git log -p` afficherait l'historique
de cet autre dépôt. Les chemins qu'un dépôt nomme (un fichier `.git`, `commondir`,
`core.worktree`, `core.hooksPath`) sont suivis comme git les suit, liens compris, et lus
comme git les lit : un blanc que git garde fait partie du nom, `~` est ton dossier
personnel, `~autre` celui d'un autre compte, que sepia ne cherche pas. Un dossier `.git`
que git lui-même écarterait (sans `refs`, avec un `HEAD` qui ne nomme rien ou dont le nom de
branche commence au-delà de ce que git en lit, avec un `objects` ou un `refs` où l'on ne
peut pas entrer) n'est pas tenu pour le dépôt : git irait en chercher un autre autour. Une
option ou une clé qui fait regarder dans les sous-modules (`--submodule`, `diff.submodule`,
`--recurse-submodules`) n'est pas de la lecture seule. Sinon chaque
commande git te revient, dans tous les modes, `bypass` compris, et elle est refusée en mode
`plan` ; la raison affichée nomme ce qui gêne (« its configuration holds core.fsmonitor »).
C'est le cas d'un dépôt dont la configuration locale porte des filtres (git-lfs installé
avec `--local`), `core.fsmonitor`, un pager, un fichier à lire (`core.excludesFile`,
`blame.ignoreRevsFile`) ou une clé que sepia ne connaît pas ; d'un clone partiel
(`git clone --filter=…`), qui va chercher ce qui lui manque dès qu'on le lit ; d'un clone
qui emprunte ses objets (`--shared`, `--reference`) ; d'un index scindé ; et de tout dossier
git écrit ailleurs que sous `.git`. Les clés qui ne servent
qu'à écrire ou à ouvrir un outil (`credential.helper`, `core.editor`, `core.sshCommand`,
`diff.tool`, `merge.tool`, un alias, un pilote de merge) ne gênent pas
une commande qui lit. Elles comptent pour les autres : dans un dépôt dont la configuration
locale en porte une, une commande git qui fait plus que lire (`git commit`, `git fetch`,
`git x` pour un alias) te revient dans tous les modes, `bypass` compris, dès qu'une règle
`deny` porte sur une commande, parce que le programme nommé là pourrait être celle-ci ; la
question nomme la clé. Ne comptent pas un alias d'un seul mot (`co = checkout`, qui n'est
qu'une autre sous-commande) ni une façon de mettre à jour un sous-module qui est celle de
git (`rebase`, `merge`). La question est posée pour toute commande git qui écrit, pas
seulement pour celles qui lanceraient le programme : c'est large, et connu. D'autres clés
nomment un fichier ou un dépôt du disque qu'une telle commande ouvre : `commit.template`,
un dépôt distant qui est un chemin (`remote.<nom>.url`, `pushurl`, l'URL d'un sous-module,
la base d'un `url.<base>.insteadOf`). Ce fichier ou ce dépôt compte alors parmi ceux que
la commande touche : une règle `deny` de lecture qui le couvre refuse la commande. Limite
ouverte : écrite sur deux lignes (une barre oblique inverse en fin de ligne), une telle
valeur n'est pas lue, et la règle ne refuse pas la commande ; toute commande git est alors
demandée, dans tous les modes (« … its configuration holds a value that goes on over the
next line »). De
même `git commit`, `git tag` ou `git notes` ne prennent ce que la ligne leur donne en
entrée pour un message que si chaque mot de la ligne est connu pour n'ouvrir aucun
éditeur : le message donné (`-m`, `-F`, `-C` ; `--no-edit` pour `git commit`) et les
options courantes (`-a`, `-q`, `-s`, `--amend`, `--allow-empty`, `--author`…). Avec tout
autre mot (`-e` ou `--edit` même abrégé, `-p`, `--interactive`, `git tag --no-edit` sans
message) un éditeur peut s'ouvrir, et un éditeur exécute ce que les touches qu'on lui
envoie composent : la ligne te revient alors dès qu'une règle `deny` ou `ask` porte sur
une commande. Ta configuration globale, elle, n'est pas tenue à cette liste de clés : elle
est lue à chaque ligne git pour ce qu'elle nomme, et c'est un nom qui mène à un fichier du
projet qui fait demander la ligne (voir plus haut « Ce que git et rg lancent d'eux-mêmes »).
`git remote show origin` interroge l'autre machine : il te
revient, `git remote show -n origin` non. De même, une variable ou une option qui envoie
git lire ailleurs (`GIT_DIR=…`, `HOME=…`, `--git-dir`, `-C` vers un autre dépôt) te revient
dans tous les modes, `bypass` compris, parce qu'un alias défini là-bas pourrait lancer une
commande qu'une règle `deny` interdit. Le prix : une ligne qui contient `git rev-parse
--git-dir` et qui n'est pas faite seulement de commandes en lecture seule te revient de même
(`npm test 2> "$(git rev-parse --git-dir)/x.log"` ; avec `--show-toplevel`, non).

Cette liste n'est pas tenue de mémoire : `task guarantee` lance pour de bon, sous `strace`
et sans réseau, chaque ligne que le moteur laisse passer sans question (toutes les options de
chaque programme, des milliers d'écritures d'un même chemin, des globs, des opérateurs) dans
un projet piégé, et vérifie ce qu'elle a réellement ouvert, écrit et exécuté. Pour git, il
règle chaque clé tenue pour inoffensive sur des valeurs qui se verraient si git en tenait
compte, plante tous les hooks, un sous-module, un clone partiel, et relance les commandes
git de la liste. Il compare aussi, sur 2 432 états d'un dossier `.git`, le dépôt que sepia
trouve avec celui que git lui-même annonce.

Une recherche de contenu lancée depuis le shell sur un dossier (`rg motif`, `rg motif src`,
`diff` entre deux dossiers) n'est jamais en lecture seule : sa sortie ne peut pas être
filtrée, et `rg -g '*'` ou un fichier `.ignore` suffisent à lui faire lire les fichiers
cachés. Elle te revient en mode `default`, passe par le classifieur en `auto`, et est refusée
en `plan`. L'outil `grep` de pi, lui, retire de ses résultats les lignes des fichiers
interdits : c'est lui que l'agent est invité à utiliser. La recherche d'un seul fichier
n'est pas filtrée : ses lignes sont les siennes, et un fichier interdit n'est pas ouvert.
Le filtre lit les noms comme pi
les imprime : le nom seul pour un fichier sous un dossier dont le nom commence par deux
points (`..services/…` : une ligne `token.txt:1: …` est alors retirée dès qu'un fichier
interdit de ce nom s'y trouve), un nom coupé par un saut de ligne. Quand ripgrep échoue,
pi renvoie tout ce qu'il a écrit sur sa sortie d'erreur : sepia n'en garde que ce qui
nomme un chemin de la recherche ou le motif de l'appel, car ripgrep y cite les lignes des
fichiers `.gitignore`, `.ignore` et `.rgignore` qu'il n'a pas su lire comme motifs, y
compris quand l'un d'eux est un lien vers un autre fichier. Limite assumée : ripgrep et fd
ouvrent ces fichiers-là (et ton `~/.config/git/ignore`) pour savoir quoi sauter ; rien de
leur contenu ne revient, mais un lien nommé `.ignore` les leur fait lire. `rg` sur des fichiers nommés reste
libre. Si tu préfères la vitesse, `bash(rg:*)` dans `allow` rend `rg` libre partout, pipes
compris : les règles `deny` ne s'appliquent alors plus à ce qu'il imprime. Cette règle de
famille (c'est celle que « Toujours autoriser » propose pour une recherche) couvre les
options de recherche de `rg`, pas celles qui exécutent un programme ou suivent les liens
(`--pre`, `-L`) : celles-là te reviennent toujours. Il en va de même de toute règle de
famille sur un programme qui lit (`bash(du:*)`, `bash(ls:*)`, `bash(grep:*)`,
`bash(find:*)`, `bash(git log:*)`) : elle libère ce que ce programme lit, hors du projet
aussi, pas ses options qui suivent les liens, écrivent ou lancent autre chose (`du -L`,
`find -delete`, `find -exec`). Une famille qui fait plus que lire (`bash(git commit:*)`,
`bash(make:*)`) couvre, elle, toute commande qui commence par ces mots.

Limites à connaître. Ces contrôles décident ce qui demande ton accord, ils ne confinent pas
un processus :

- une commande qui transporte son contenu (`git apply`, `tar x`, `patch`, `git checkout`) peut
  écrire dans `.pi/` ou `.git/` sans les nommer : elle t'est soumise comme une commande shell
  ordinaire, pas comme un changement de configuration ;
- un fichier interdit qui a été commité reste lisible par l'historique (`git log -p`,
  `git grep`) ;
- en mode `bypass`, une commande déguisée par ce que le texte ne montre pas (variables, `eval`,
  substitution de commande) échappe aux règles `deny` sur bash, qui lisent le texte de la
  commande ; de même une recherche récursive (`grep -r motif ~`) ou une copie par un autre
  outil que `mv` et `cp` (`rsync`, `tar`) atteignent des fichiers interdits sans les nommer ;
  un texte assemblé à partir de plusieurs variables (`z=$x$y; echo $((z))`), une commande
  interne nommée par une variable ou reçue par une fonction (`m=mapfile; $m -C '…'`) ne sont
  pas lus non plus ;
- lancer un autre agent te revient toujours quand son programme ou son paquet est reconnu
  (`pi`, `claude`, `codex`, `npx @anthropic-ai/claude-code`…) : c'est une liste de noms, un
  agent inconnu d'elle passe pour une commande ordinaire, de même qu'un agent nommé, comme
  commande de la ligne, par un chemin qui contient un blanc (`'my tools/pi' -p tâche` ;
  derrière `env` ou `find -exec`, il est reconnu). Un lanceur de sepia n'est pas reconnu
  quand le binaire ou le paquet porte un autre nom (`sepia-copy self gui`), quand une
  variable le nomme, quand la même ligne fait le checkout qu'elle lance, quand seul le PATH
  trouve son nom (`pi-store`), derrière un interpréteur que le moteur ne connaît pas écrit
  seul (`tsx gui/server.ts`), dans ce qu'un `find` parti d'un dossier au-dessus du paquet
  trouve, dans une copie sous un autre nom (`cp gui/server.ts x.ts && node x.ts`), par un
  lien que la ligne ne crée pas elle-même par `ln` (un lien dur, `cp -s`, un `ln` lancé par
  `find` ou `xargs`, un autre appel), ni dans ce que `xargs` reçoit d'une commande qui ne
  nomme rien de tel (`cat liste | xargs node`) ou d'un fichier (`xargs -a`). En retour, dans
  un checkout de sepia, `npx prettier`, `npx eslint` ou `npx tsc` sur un de ces fichiers
  (`cd gui && npx prettier --check server.ts` compris), `node --check gui/server.ts`, `bash
  -n bin/pi-store`, un `find` qui lance sur ce qu'il trouve, depuis la racine, `gui` ou
  `bin`, un programme hors des tables de lecture (`-exec node --check {} \;`, `-exec bash -n
  {}`, `-exec node --test {} +`, `find . -name '*.test.ts' | xargs node --test`), et un
  programme des tables de lecture derrière un autre programme que `env`, `stdbuf`, `nice` ou
  `timeout` (`sudo -E cat gui/server.ts`, `flock verrou cat …`, `nohup cat …`, `strace -o t
  cat …`, `/usr/bin/env cat …`) te sont posés en `auto` ; dans n'importe quel projet, un
  `find -files0-from` qui lance ce qu'il trouve l'est aussi. Restent invisibles : un tilde
  entre guillemets ou échappé, que node ouvre comme un dossier `~` (`node '~/gui/server.ts'`,
  le même donné à `xargs`), ce qu'un tuyau donne à `script` (`echo 'node gui/server.ts' |
  script -q /dev/null`), un motif extglob après `shopt -s extglob`, et `env -S` collé à sa
  chaîne (`env -S'node gui/server.ts' cat`), un mot qui peut ne rien donner devant le programme
  lu (`env -u $X cat node gui/server.ts` avec `X` vide), un `env` du projet trouvé par le PATH
  sous ce nom nu (`bin/env` dans un dossier du PATH que tu gardes), et un `find` que `xargs`
  construit à partir de mots imprimés (`echo -files0-from liste | xargs find -exec node {}
  \;`). Lire un fichier qu'un autre processus tient sous
  bail coûte une seule attente (`lease-break-time`, 45 s ici) par décision, par réponse
  « que change cette ligne » et par démarrage de session ; au-delà, le fichier tenu sous bail
  est traité comme présent mais illisible : ce qu'il nomme est demandé (refusé en mode plan),
  et un démarrage qui le rencontre s'arrête en demandant de corriger puis de recharger.
  Le reste (boîte d'équipe, pages de l'interface, empreinte du store) attend comme avant ;
- `cd dossier && commande` n'est pas reconnu comme lecture seule ; ses chemins relatifs sont
  en revanche bien lus depuis `dossier` pour les règles `deny`, de même qu'avec `env -C`,
  `git -C` ou `make -C`, et depuis tout dossier donné à un programme qui en lance un autre
  (`unshare -w dossier commande`). Le `cd` est suivi comme bash le fait (`lien/..` ramène
  au dossier qui contient le lien) et comme le noyau le ferait ; `cd -`, `popd`, un `cd`
  vers un motif (`cd sr*`) et `CDPATH` mènent à des dossiers connus, et un tilde en début
  de mot est lu comme bash le lit (`~+` le dossier courant, `~-` celui d'avant, `~toi` ton
  dossier personnel, `~0` le dossier courant), y compris dans la cible d'une redirection
  (`cat < ~/…`), dans la valeur d'un opérande écrit `nom=valeur` (`dd if=~/…`) et dans un
  `CDPATH` posé sur la ligne. Des accolades comptent pour chacun des mots que bash en tire
  (`cat {.env,}` nomme `.env`, `cd {dossier,}` y va, `{pi,} auth` lance `pi auth`). Un tilde
  entre guillemets, ou ailleurs qu'en début de mot, n'est que du texte (`grep '~>' fichier`).
  Un crochet ouvrant que rien ne ferme avant la barre oblique suivante n'est que lui-même,
  comme pour bash : `[ -e fichier ]` et `[[ … ]]` sont des commandes ordinaires.
  Ce que bash compare à du texte sans le développer n'est que du texte : entre `[[` et `]]`
  seul ce qu'un test de fichier reçoit (`-f`, `-r`, `-nt`…) est un fichier de la ligne, et
  les motifs des branches d'un `case` ne sont ni des commandes ni des fichiers. La valeur
  d'une affectation n'est pas un glob (`DEBUG=* npm run dev`), et `${VAR}` n'est pas une
  liste entre accolades. Pour une commande de lecture de la table, un glob qui ne correspond
  à rien ne nomme aucun fichier (`ls *.pem` dans un projet sans `.pem`, y compris dans le
  corps d'une boucle : `for f in a b; do ls *.pem 2>/dev/null; done`), sauf si une
  commande d'avant sur la ligne a pu en créer un ; le dossier que bash parcourt pour
  chercher reste lu. Pour les autres programmes le texte du glob est jugé comme un chemin,
  parce qu'ils peuvent le faire correspondre eux-mêmes : `rm -f *.pem`, `git diff -- '*.pem'`
  et `--exclude=*.pem` d'un programme inconnu sont refusés là où une règle couvre ce texte.
  Un script confié à un shell est lu comme la ligne elle-même, de quelque façon qu'il lui
  arrive : `bash -c '…'`, un here-document ou une here-string, `eval`, `trap`, `source
  /dev/stdin`, la chaîne de `env -S` ; la ligne de commande qu'une commande interne de bash
  reçoit par une option (`mapfile -C '…'`, `readarray -C`, `compgen -C`, `complete -C`, `bind
  -x`, `fc -e`, `history -s`), que sa valeur soit un mot à part, collée à l'option ou derrière
  un groupe de lettres (`mapfile -tC'…'`) ; ce qu'un `echo` ou un `printf` de la ligne lui
  envoie par un tube (`echo 'cat .env' | bash`, que le shell soit juste derrière le tube, dans
  un groupe, une boucle, ou derrière un saut de ligne) ou par une substitution de processus
  (`bash <(echo …)`, `{ bash; } < <(echo …)`) ; ce qu'une substitution de commande met parmi
  ses mots (`bash -c "$(echo …)"`, `eval "$(…)"`) ; la valeur d'une variable ou d'un réglage de
  git qu'un programme peut exécuter (`GIT_SSH_COMMAND='…'`, `EDITOR='…'`, `git -c
  core.sshCommand='…'`, un alias qui commence par `!`) dès qu'elle contient une ligne de
  commande ; la ligne que `tmux`, `screen`, `rsync -e`, `watch`, `su -c`, `flock -c` donnent à
  un shell ; les recettes données à `make -f -` ; la valeur d'une variable que la ligne lance
  elle-même (`cmd='…'; $cmd`, `eval "$x"`). Un programme dont le nom finit par `sh` (`rbash`,
  `busybox sh`) ou nommé par un lien que sepia ne peut pas suivre (`/proc/self/exe`) est tenu
  pour un shell ; un script du projet nommé avec une extension (`./scripts/release.sh "…"`)
  n'en est pas un, ses arguments sont les siens, et plus loin sur la ligne un mot qui finit par
  `sh` n'est un shell que s'il reçoit une ligne par `-c` ou lit son entrée (`timeout 5 rbash -c
  '…'`, pas `npx vsce publish -m "…"`). Les mots qu'`echo` ou `printf` envoient à `xargs` ou
  `parallel` sont des fichiers de la ligne (`echo .env | xargs cat`). Les commandes d'une
  substitution sont lues qu'elle soit entre guillemets ou non (`echo "$(cat .env)"`), dans un
  here-document dont le délimiteur n'est pas entre guillemets, entre accents graves. Les
  fichiers qu'un script nomme, où il va et ce qu'il déplace sont ceux de la ligne.
  Un texte que bash peut évaluer après avoir lu la ligne n'est pas un script certain : un mot
  resté tel quel (entre apostrophes, derrière une barre oblique inverse, dans `$'…'`) qui
  contient `$(…)` ou des accents graves. Un tel texte ne compte que là où bash lui-même peut
  l'évaluer : la valeur d'une affectation, écrite seule ou devant un programme (`FOO='…' node
  x.js`), un mot d'une commande que bash exécute lui-même (`test`, `[[`, `let`, `declare` ; une
  fonction de la ligne ; une commande nommée par une variable), une valeur de tableau, la cible
  d'une redirection, un here-document que bash garde (lu par `read` ou `mapfile`, ou repris
  dans une variable par une substitution). bash l'évalue s'il devient une invite (`PS4`,
  `${x@P}`) ou un nombre (un indice, `$((x))`, `$[…]`, `test -v`), et sepia ne cherche pas
  quel mot de la ligne le fait. Quand les commandes d'un tel texte nomment un fichier qu'une
  règle `deny` couvre, la ligne t'est soumise dans tous les modes, `bypass` compris, et elle
  est refusée en mode `plan` (« May reach a file that rule read(**/.env) denies: a text of the
  line holds a command that bash runs once it evaluates that text ») ; elle n'est jamais
  refusée d'office. Il en va de même de la ligne qu'une variable exécutée reçoit autrement que
  par une affectation écrite (`read -r cmd <<< '…'; $cmd`, `printf -v PROMPT_COMMAND …`,
  `x=$(cat <<'EOF' … EOF); $x`, `eval "$(cat <<'EOF' … EOF)"`), et d'une lecture sous un
  dossier qu'une règle nomme quand un tel texte peut créer ce dossier, qu'il soit écrit avant
  ou après elle (`x='$(tar xf backup.tar)'; echo "${x@P}"; cat made/.env/token`).
  Un mot confié à un programme (`git commit -m '…'`, `gh pr create --body '…'`, `node -e '…'`,
  `grep '…' fichier`) et le texte qu'`echo` ou `printf` écrivent dans un fichier sont des
  données : la ligne ne t'est pas soumise pour eux. Elle l'est encore si ce que le programme
  affiche peut revenir à bash : la ligne contient une substitution (`$(…)`, des accents graves,
  un calcul `$((…))`) ou une commande interne qui range ce qu'elle lit dans une variable
  (`read`, `mapfile`). C'est le prix qui reste : ``gh pr create --title "$(git log -1
  --format=%s)" --body 'Use `cat .env` to check'`` est demandé, comme un message de commit
  gardé dans une variable (`msg=$(…); git commit -m "$msg"`). Ce qu'un programme fait lui-même
  de ses mots (`ssh hôte '…'`, `make VAR='$(shell …)'`) n'est pas lu.
  `{nom[indice]}` collé devant `<` ou `>` est la variable à laquelle bash donne un descripteur,
  quels que soient les guillemets de l'indice : bash calcule l'indice, et exécute les
  substitutions qu'il contient. Leurs commandes sont lues comme celles de la ligne (`echo x
  {a['$(cat .env)']}>/dev/null` est refusé), et une telle ligne n'est jamais une ligne de
  simple lecture. Écrit avec un blanc devant l'opérateur (`{a['…']} >/dev/null`), le mot n'est
  qu'un argument.
  Restent du texte : le message d'un commit, d'un tag ou d'une note (`git commit -m "retire
  config/.env"`) ; une adresse (`curl https://exemple.org/.env`), sauf `file://`, qui nomme le
  fichier, et sauf si un dossier nommé comme son schéma (`https:`) existe ou est nommé sur la
  ligne. Ne sont pas lus comme des commandes, mais restent des mots de la ligne, dont chacun
  peut nommer un fichier : ce qu'on donne à un programme qui n'est pas un shell, derrière `-c`
  compris (un motif de recherche, `psql -c '…'`, `python3 -c "…"`) ; la valeur d'une variable
  qu'aucun programme connu n'exécute et que la ligne ne lance pas (`msg="corrige .env"; git
  commit -m "$msg"`, du JSON, un motif) ; la ligne de `ssh hôte '…'`, qui s'exécute ailleurs ;
  les valeurs d'un tableau (`fichiers=(src/*.ts)`). Un tel mot est refusé quand, lu comme un
  chemin, il tombe sous une règle : `psql -c 'cat config/.env'`, `ssh hôte 'cat
  /srv/app/.env'`, `msg="corrige config/.env"`. Quand le programme garde un téléchargement sous
  le nom de son adresse (`curl -O`, `wget` sans `-O`), ce nom est un fichier que la ligne écrit
  (`curl -O https://exemple.org/.env` est refusé), et un fichier passé par une marque (`curl -d
  @.env`, `-F champ=@.env`) est un fichier de la ligne. Une expression arithmétique faite de
  noms, de nombres et d'opérateurs (`$((2*3))`, `((i++))`, `for ((i = 0; i < n; i++))`) ne
  lance rien.
  Une ligne qui lie un nom à un programme (`hash -p`, `BASH_CMDS`, un `alias` là où bash les
  développe) peut lancer n'importe lequel : une règle sur une commande te la fait demander.
  Copier ou déplacer un arbre (`cp -r modèle/. .`, `mv dossier nom`) écrit chaque fichier qu'il
  apporte : s'il apporte du code de l'agent ou un fichier qu'une règle couvre, la ligne est
  demandée ou refusée comme si chacun était écrit par son nom, et lu là où il est (`cp -r
  sauvegarde/agent copie` est refusé s'il contient un fichier qu'une règle couvre par le nom
  qu'il a là). Cela vaut pour `mv` et `cp` écrits avec les options que sepia connaît. `mv -t
  dossier source`, `cp -t`, `--target-directory` : le dossier nommé est la destination. Avec
  une option que `cp` et `mv` acceptent mais qu'un mode d'édition n'autorise pas (`--backup`,
  `-L`), derrière un autre programme (`env cp -r`, `nice mv`), ou quand l'opérande écrit ne se
  lit pas sur la ligne (un mot avec `$`, un motif pour la destination), les fichiers que
  l'arbre apporte ne sont pas jugés là où la copie les écrirait, mais chaque fichier des arbres
  qu'elle peut prendre est lu là où il est : `cp -rL sauvegarde/agent copie`, `env cp -r
  sauvegarde/agent copie`, `cp -r --backup sauvegarde/agent copie` et `cp -r sauvegarde/agent
  "$d"` sont refusés si l'arbre contient un fichier qu'une règle couvre par son nom. Un arbre
  de plus de 2000 entrées n'est pas lu : la ligne est alors une commande ordinaire (demandée en
  `default` et `acceptEdits`, jugée par le classifieur en `auto`), et en `bypass` elle passe.
  Avec `cp -L`, `-H` ou `--dereference`, les liens de l'arbre copié sont suivis, et ce vers
  quoi chacun mène est un fichier de la ligne : un tel arbre de plus de 2000 entrées te vaut
  une question dans tous les modes, `bypass` compris, et un refus en mode `plan`. Une source
  qu'une variable cache (`cp -r "$src" copie`) n'est pas lue, et `rsync` et `tar` restent des
  programmes ordinaires : en mode `bypass`, ils sortent un fichier du nom sous lequel une règle
  le couvre. Ce qu'un `find` fait exécuter (`-exec`, `-execdir`, `-ok`) est lu comme un
  déplacement, une copie ou un lien quand c'en est un, avec le point de départ du `find` à la
  place de `{}`. Ce qu'il trouve peut n'avoir rien à voir avec la règle : quand ce point de
  départ est au-dessus des fichiers d'une règle écrite par leur lieu
  (`read(later/secrets/**)`), `find later -maxdepth 0 -exec mv {} old \;` est demandé dans tous
  les modes, `bypass` compris, et refusé en mode `plan` (« … find is told to move, copy or link
  what reads as …/later with its starting point in the place of {}, a folder above the files of
  the rule »), là où `mv later old` est refusé. Sous les règles d'origine (`read(~/.ssh/**)`),
  cela vaut pour tout `find` de ce genre lancé depuis ton répertoire personnel (`find . -name
  '*.bak' -exec mv {} {}.old \;` ; `find . -name '*.bak' -exec rm {} \;` n'est pas concerné).
  Les fichiers de l'arbre sous ce que `find` a trouvé ne sont pas listés : en mode `bypass`,
  `find conf -maxdepth 0 -exec cp -r {} out \;` copie `conf/.secrets/`, là où `cp -r conf out`
  est refusé. Autre limite, dans l'autre sens : une copie ou un déplacement dont les rôles ne
  se lisent pas, vers un dossier situé au-dessus des fichiers d'une règle, est refusé, parce
  que sa destination est prise pour ce qu'il emporte. Sous `read(~/.ssh/**)`, `env cp a.txt ~`,
  `timeout 5 cp a.txt ~` et `find . -name '*.md' -exec cp {} ~ \;` sont refusés dans tous les
  modes, alors que `cp a.txt ~` ne l'est pas. La cible d'un `ln -s` relatif est lue depuis le
  dossier du lien, et un lien vers un dossier situé au-dessus des fichiers d'une règle (`ln
  -s ~ h`, `ln -s deploy d` sous `read(deploy/secrets/**)`, `ln -s sub s2` sous
  `read(sub/*.txt)`) est refusé comme le déplacement de ce dossier : ses fichiers seraient
  lus sous un autre nom. `ln` crée son lien dans le dossier qu'on lui donne en dernier ou par
  `-t`, sous le nom que porte sa cible (`ln -s ../modèle/AGENTS.md src` crée
  `src/AGENTS.md`), et dans le dossier où la commande s'exécute quand il n'a qu'un opérande :
  cette entrée, qu'aucun mot de la ligne ne nomme, compte parmi ce que la ligne écrit, pour
  les règles sur un chemin comme pour ce qui protège la configuration de l'agent ; sous
  `edit(sub/data.txt)`, `ln -sf ../data.txt sub` est refusé dans tous les modes. Avec `-T`,
  l'entrée est le dernier opérande lui-même ; avec `-n`, un lien vers un dossier placé là est
  remplacé au lieu d'être traversé ; avec `-b` ou `-S suffixe`, ce qui se trouvait là est
  gardé à côté sous le nom suivi de `~` ou du suffixe donné, et ce nom compte aussi. Ne sont
  pas lus : un nom de sauvegarde numéroté (`--backup=numbered` est pris pour `~`), un suffixe
  que l'environnement donne (`export SIMPLE_BACKUP_SUFFIX=.bak` plus tôt sur la ligne), les
  sauvegardes que font `cp`, `mv` et `install`. Une cible donnée par une variable (`ln -s
  $CIBLE src`) laisse le nom de l'entrée inconnu : la ligne est une commande ordinaire, que
  le classifieur juge en `auto`. `install`, `rsync`, `tar`, `unzip` et `git mv` restent des
  programmes ordinaires : sous une règle qui interdit d'écrire l'entrée qu'ils créent, ils
  passent en mode `bypass`, comme `cp --backup` qui copie dans un dossier (`cp --backup
  data.txt sub/x` sous `edit(sub/*/data.txt)`, là où `cp data.txt sub/x` est refusé).
  Un mot dont sepia ne sait pas dire où il mène te vaut une question dès qu'une règle
  `deny` porte sur un chemin, dans tous les modes : un tilde qu'il ne sait pas nommer
  (`~autre/…`, `~2/…`), des accolades en partie entre guillemets ou qui donnent plus de 512
  mots, un tilde ou un `cd` sans dossier sur une ligne qui change `HOME`, un `cd -` ou un
  `~-` sur une ligne qui change `OLDPWD`, un glob sur une ligne qui change la façon dont
  bash lit les globs (`shopt`, `BASHOPTS`). Quand le dossier ne
  peut vraiment pas être établi (plus de seize dossiers sur une ligne, un `CDPATH` tenu
  dans une variable), un chemin relatif te vaut une question dès qu'il pourrait tomber sous
  une règle `deny`, dans tous les modes ; un glob relatif aussi, puisque les noms qu'il
  désigne là-bas ne sont pas connus. De même un glob dont sepia ne peut pas dresser la
  liste des noms, parce qu'il en désigne plus de 500 ou que le dossier contient un nom qui
  n'est pas du texte valide : la ligne te revient dans tous les modes dès qu'une règle
  `deny` porte sur un chemin (`cat node_modules/*` dans un gros projet). Un `cd` vers une variable (`cd "$DOSSIER"`) n'est
  pas suivi : comme tout chemin écrit avec une variable, il échappe aux règles `deny` en
  mode `bypass` ;
- ne sont pas suivis : un fichier de script que la ligne écrit puis lance (`echo 'cat .env' >
  s.sh; bash s.sh`) ; ce qu'exécute l'interpréteur d'un autre langage (`python3 -c
  "…os.system(…)"`, `perl -e`, `awk 'BEGIN{system(…)}'`) ; un programme hors de la liste qui
  passe sa ligne à un shell (`outil -c 'cat .env'`) ; une variable que la ligne ne pose pas
  (`bash -c "$x"`) ou que seul un autre programme exécute (`CC='…' make`) ; derrière un autre
  programme, un shell dont le nom ne finit pas par `sh` (`env nu -c '…'`) ou qui reçoit une
  autre option avant `-c`. Le prix de ce qui est suivi : dès qu'un tube précède un shell
  sur une ligne, ce que les `echo` et `printf` d'avant impriment est lu comme son script (`echo
  "voir .env" | tee journal; bash run.sh` est refusé) ; `rsync -e "ssh -i ~/.ssh/clé"` est
  refusé comme `ssh -i ~/.ssh/clé` ; un téléchargement gardé sous un nom qu'une règle couvre
  est refusé (`curl -O …/ca.pem`, `wget …/.env.example`, avec les règles d'origine). Une ligne
  où un `[[` reste ouvert, imbriquée sur plus de 256 niveaux, ou dont les `((` obligent à lire
  trop loin, te revient dans tous les modes dès qu'une règle `deny` existe ;
- un hook du dépôt qu'une commande git qui écrit déclenche (`pre-commit`, `commit-msg`,
  `pre-push`, ceux de husky) est du code du projet, comme un `Makefile` : `git commit` le
  lance sans autre question que celle de la commande elle-même, et en mode `bypass` une
  règle `deny` sur une commande ne voit pas ce qu'il exécute ;
- git peut prendre sa configuration ailleurs que sur la ligne (variables `GIT_CONFIG…`,
  `-c include.path=…`, `--config-env`) : ce qu'il lance alors n'est pas connu, et la ligne te
  revient dès qu'une règle `deny` ou `ask` porte sur une commande ;
- hors du projet, l'agent ne lit sans question que ses propres ressources et les fichiers de
  sortie que pi a écrits pour cette session, pas le reste du répertoire temporaire, sauf ce
  qu'une règle `allow` libère (`bash(cat:*)` rend `cat ../ailleurs/fichier` libre).

Pour du travail non surveillé sur du code non fiable, lance pi dans un conteneur.

## Subagents

L'agent délègue avec l'outil `agent`. Chaque subagent a sa propre fenêtre de contexte et suit
le mode de permission de la session ; ses questions s'affichent chez toi, préfixées de son nom.

| Type | Rôle |
|---|---|
| `explore` | recherche en lecture seule dans le code |
| `plan` | plan d'implémentation, lecture seule |
| `general` | exécute une tranche de travail, tous les outils |
| `review` | revue adversariale, sans édition |
| `browser` | pilote le navigateur Playwright pour vérifier une page ou un parcours (avec le dépôt seulement : le binaire autonome ne le porte pas) |

`/agents` liste les types et les agents en cours. Pour en définir un, ou remplacer un type
fourni, crée `~/.pi/agent/agents/<nom>.md` :

```markdown
---
name: review
description: Revue par un modèle d'une autre famille
tools: read, grep, find, ls, bash
model: openai-codex/gpt-6-sol
---
Consignes ajoutées au prompt système de l'agent.
```

`model` fait tourner un agent sur un autre provider que la session : c'est ainsi qu'on mélange
les forfaits. `permissionMode` ne peut que durcir le mode de la session, jamais l'assouplir ;
toute valeur qui n'est pas un mode rend l'agent en lecture seule, et un champ `tools` qui ne
nomme rien le laisse sans outils. `/agents` signale ces définitions, les noms d'outils
inconnus et les fichiers illisibles (qui n'empêchent plus pi de démarrer).

Un subagent reste dans le cadre de la session : son répertoire de travail est dans le projet,
il n'a aucun outil que la session n'a pas (un agent qui se connecte lui-même aux serveurs
MCP ne garde de leurs outils que ceux que la session peut appeler à ce moment-là, nommés un
à un : ce que tu as écarté au lancement par `--exclude-tools` ou `--tools`, un serveur que
le `.pi/mcp.json` du projet coupe ou cache, un outil qu'il cache, ne lui reviennent pas,
qu'il travaille dans le projet ou dans un de ses dossiers ; si la session n'atteint aucun
outil MCP, l'agent ne se connecte à aucun serveur), il applique les règles du projet, et si tu durcis le
mode en cours de route il le suit aussitôt, même lancé en arrière-plan : dès son appel
suivant, et sans qu'un changement déjà autorisé reste en attente derrière une question
(l'appel qui demande ton accord est alors renvoyé à l'agent, qui le repose seul). S'il ne peut plus lire
le mode de la session, il passe en lecture seule, et tu en es averti. Les autorisations
« pour la session » ne lui sont transmises que pour la session en cours, pas après `/new`.

Ce qu'un subagent affiche chez toi porte son nom entre crochets, ajouté par ta session et
non par lui, avec ses caractères de contrôle écrits en clair : il ne peut pas se faire
passer pour un dialogue de ta session. C'est vrai de ses questions comme de son résultat, de
son activité et de ses messages. Sa demande d'écriture montre le contenu à écrire.
pi décide lui-même s'il fait confiance au dossier d'un subagent, comme pour ta session : du
code apparu dans `.pi/` en cours de route n'est pas chargé sans ta décision, et un subagent
d'une session lancée avec `--no-approve` ne charge pas non plus les fichiers du projet. Il
démarre aussi avec ce que ta session a reçu sur sa ligne de commande : les extensions passées
par `-e` (sepia compris, si c'est ainsi que tu le charges) et tout ce que tu as exclu
(`--no-extensions`, `--no-skills`, `--no-context-files`, `--no-mcp`…).

Un subagent n'a jamais les outils de pi qui listent et lisent les ressources MCP, ni les
outils d'un serveur que le `.pi/mcp.json` du projet définit : il ne lit pas ce fichier, et
le même nom désignerait chez lui ton serveur global, ou aucun. Pour qu'un subagent utilise
un serveur, déclare-le dans ton `mcp.json`.

Un projet peut apporter ses propres définitions d'agents (`.pi/agents/`), mais seulement en
ajouter : une définition du dépôt ne remplace ni un agent fourni ni l'un des tiens, et son
`mcp: true` est ignoré. Une définition qui restreint l'agent sous une clé mal orthographiée
(`allowed-tools`, `mode`…) le fait tourner en lecture seule et sans outil ; `/agents` dit
laquelle. Un `/reload` arrête les agents d'arrière-plan en cours, et le dit.

### Discussion entre agents

Un agent lancé en arrière-plan reste vivant après son tour. `send_message` lui écrit, il peut
écrire au `lead` (ta session) ou à un autre agent, et chaque résultat revient comme un message.
`list_agents` montre qui est là, `stop_agent` en arrête un.

Un message ou une fiche d’agent est limité à 1 Mio de JSON UTF‑8, enveloppe comprise.
Si un message collectif dépasse la limite pour un seul destinataire, personne ne le reçoit.
Un message hors limite déjà présent dans une boîte est archivé sans être livré.

## Autoriser les agents à utiliser d’autres profils

Une demande `agent` peut nommer un `profile` enregistré ou choisir directement un `model`. La première utilisation d’un profil demande une autorisation pour cette session ou pour ce projet. Un modèle direct sur un autre fournisseur ou compte la demande aussi, même s’il vient d’une définition d’agent, d’un lot ou d’un appel codemode. Pour un profil avec un modèle fixé, la question nomme ce modèle et un argument `model` contradictoire est refusé. Un alias qui résout vers le même modèle reste accepté. Pour un profil qui indique seulement un fournisseur, la question et la liste des réglages couvrent explicitement les modèles de ce fournisseur. Une autorisation de modèle direct porte sur ce modèle résolu précis. Ces trois cas concernent le compte et l’adresse actuellement configurés.

L’autorisation couvre les tours suivants et les messages tant qu’elle reste valide. Les descendants ont besoin d’une autorisation pour leur propre profil. Les réglages Fournisseurs et modèles listent les autorisations de la session ouverte. Décoche une autorisation pour bloquer les nouveaux départs, tours et messages ; un agent déjà au travail peut finir son tour en cours. La réactiver permet de nouveaux départs, sans relancer un agent déjà révoqué. Une diffusion utilise les destinataires présents au début de la vérification d’autorisation ; les agents arrivés ensuite ne la reçoivent pas. Si la vérification d’autorisation d’un destinataire échoue, tout l’envoi est refusé avant publication. Juste avant publication, chaque destinataire sélectionné doit encore être présent, joignable et avoir la même identité de lancement. Une révocation ultérieure peut laisser un message dans une boîte, mais le destinataire revérifie son autorisation avant de le traiter. Vérifie l’équipe puis réessaie si nécessaire.

L’autorisation d’un profil est liée à sa copie enregistrée. Modifier, renommer ou supprimer ce profil révoque ses autorisations d’agents ; annuler la modification ne les restaure pas. Les copies de profil des conversations restent intactes. Un autre compte configuré, une autre adresse ou un autre en-tête d’authentification demande une nouvelle autorisation. Quand le fournisseur ne donne pas d’identité de compte stable, une rotation du jeton OAuth redemande aussi une autorisation par prudence. Aucune clé ni empreinte de compte n’est montrée au modèle ou à l’interface.

Le mode de permissions continue de s’appliquer. Un enfant ne peut qu’hériter du mode de son parent ou le restreindre, y compris quand il change pendant l’exécution ; autoriser un fournisseur n’autorise aucune opération sur les fichiers ou les commandes.

## Mémoire de la session

Dans une conversation enregistrée et au repos, lancez `/memory` dans le
terminal ou ouvrez **Session → Mémoire** dans l’interface graphique.
Choisissez **Ajouter** et un nom court comme `date.livraison`. Une décision
ou une exigence cite un de vos messages. Une preuve cite un résultat d’outil
réussi. Sélectionnez le texte entier, une expression unique ou une plage.
Vérifiez l’extrait et sa source avant d’enregistrer.

Ouvrez un sujet pour le consulter, le modifier ou le supprimer. La modification
remplace la citation sous le même nom et affiche les deux versions avant
confirmation. La suppression retire le sujet de la branche courante et conserve
le message initial et l’historique. Annuler laisse la branche intacte.

Pour partager un sujet local avec une autre session enregistrée du même
projet, ouvrez le sujet et confirmez **Partager avec le projet**. Toute
personne ayant accès à ces sessions pourra lire l’extrait. Dans l’autre
session, ouvrez **Mémoire du projet → Parcourir les sessions**. Choisissez
la source et le sujet, comparez les extraits et confirmez. Pour une session
ancienne, saisissez la clé indiquée dans son menu **Mémoire du projet**.
La source propose sa dernière branche enregistrée. En mode strict, le
partage reste limité au même projet isolé.

Le lien conserve la version locale. Si l’une des versions change, examinez
la publication à nouveau ou retirez le lien pour utiliser la version locale.
**Arrêter le partage** invalide les liens existants. Le partage seul
n’envoie rien au modèle. Chaque session peut publier huit sujets et en
lier quatre.

Pour joindre des souvenirs à une question, commencez le message par
`@memory` suivi d’une espace, par exemple `@memory Quand peut-on livrer ?`.
Le terminal interactif et la GUI proposent les sujets de la branche, triés
selon les mots de votre question. Choisissez un budget de 1, 2 ou 4 Kio et
jusqu’à cinq extraits. **Voir la sélection** permet de s’arrêter avant le
cinquième. Vous pouvez retirer le dernier choix ou revoir le plafond si
l’ensemble est trop grand. Vérifiez le modèle, les sources et les extraits,
puis confirmez. Annuler avant confirmation n’envoie pas la question.
Après confirmation, elle peut rester dans l’historique même si la requête
est interrompue.

La limite mesure le texte ajouté, citations et présentation comprises.
Elle ne prédit ni le nombre de jetons ni le prix. Sepia joint les citations
à la première requête du tour comme données non fiables. Écartez tout
extrait confidentiel ou suspect. La réponse du modèle peut en reprendre des
éléments dans l’historique. Les tours suivants ne joignent rien d’office.
Après réouverture ou compactage, utilisez de nouveau `@memory`.
Le rappel exige une question en texte seul, sans commande ni image.
La commande stricte `self memory` sert uniquement à gérer les extraits.

Dans un Pi système sans le gestionnaire Sepia, la mémoire est en lecture seule.
En terminal strict, lancez `SEPIA_SANDBOX=required sepia-strict self memory --session FICHIER` avec
le nom du fichier de session, sans chemin. Pour confirmer, saisissez le code
affiché avec l’aperçu. Voir [la mémoire](docs/task-memory.md) pour les limites
et la récupération.

## Ultracode

Écris `ultracode` dans une demande, ou lance `/ultracode <demande>`. L'agent reçoit une
méthode d'orchestration : explorer en parallèle, planifier, construire par tranches, faire
relire de façon adversariale, vérifier chaque constat, prouver par les tests. `/ultracode` seul
l'active pour toute la session.

Il s'appuie sur `codemode` : l'agent écrit un script qui lance des subagents en parallèle et
enchaîne les étapes, et seule la sortie du script revient dans son contexte.

Le même suivi apparaît en CLI et GUI : identité, état, jusqu’à 24 étapes todo,
appels d’outils de l’équipe (descendants et appels imbriqués codemode compris), tentatives de
délégation à chaque profondeur prise en charge, travaux non terminés et erreurs d’outils. `/ultracode status`
actualise le suivi ; `/ultracode stop` arrête le coordinateur et demande l’arrêt de ses
agents directs. Ces commandes s’utilisent aussi dans le compositeur GUI. À la fin
d’une demande, les agents auxiliaires devenus inactifs sont fermés.

Entre deux exécutions, `/ultracode budget tools=256 agents=16 minutes=30` fixe le
prochain budget : 1–4096 outils, 0–64 tentatives de délégation dans l’équipe et 1–240 minutes.
Le temps consacré aux approbations, aux travaux en arrière-plan et aux sauvegardes
compte dans cette durée. Dans ce délai, le sous-agent attend que le coordinateur
enregistre sa demande. Si l’écriture te paraît lente, consulte `/ultracode status`
avant de décider d’arrêter le travail. Si une réponse se perd, vérifie la tâche
et ses fichiers avant de réessayer.

Chaque tentative de délégation compte dès la demande d’approbation du fournisseur,
y compris en cas d’échec ou d’annulation. Le runtime strict applique ses propres
quotas système et comptabilise séparément les dépenses du fournisseur.

`/ultracode status` affiche aussi le registre durable des délégations : identité stable de
la tentative, parent, nom effectif de l’agent, résumé de sa tâche, état et compteurs d’outils.
Il conserve au plus huit étapes todo observées par agent, avec des extraits de 160 caractères ;
le coordinateur en conserve 24. Ce résumé borné ne remplace ni l’historique complet ni un
ordonnanceur de tâches partagées. Garde les preuves détaillées dans la conversation.
Les agents démarrés hors d’un workflow Ultracode conservent leur cycle de vie habituel et
ne rejoignent pas son budget.

Budgets et observations sont enregistrés dans la branche courante de la session.
Après un redémarrage ou un changement de branche, un suivi précédemment actif apparaît
interrompu. Aucune action n’est rejouée. Les étapes terminées restent visibles, mais leur
étiquette n’est pas une preuve de leurs effets. Vérifie les outils et fichiers non soldés
avant de soumettre explicitement une nouvelle demande. Celle-ci ouvre un nouveau budget ;
ce lot n’active ni continuation automatique du workflow ni rejeu R1.

Lors d’un changement de branche de conversation, Ultracode attend l’arrêt des agents
de la tentative précédente avant d’admettre les outils ordinaires sur la branche choisie.
Une observation tardive de la branche quittée ne devient pas une erreur de journal et
n’écrit pas dans la branche cible. Un véritable échec d’écriture du journal ou un arrêt
d’enfant non confirmé bloque toujours les nouveaux outils ; changer de branche ne le
réinitialise pas. La navigation ne rejoue ni ne transfère les anciens résultats,
messages ou autorisations des agents. Une demande texte envoyée pendant ce changement
est refusée avec un avertissement et n’est pas enregistrée comme message utilisateur.
Renvoie-la explicitement une fois la navigation terminée.

Utilise `/ultracode resume` dans une session CLI interactive ou GUI inactive pour examiner
le dernier workflow interrompu et confirmer explicitement sa continuation. Le dialogue
montre le point de reprise et les limites totales. Une nouvelle tentative conserve les étapes
et la consommation précédente d’outils, d’agents et de durée ; le temps passé à l’arrêt est
exclu. Ajuste explicitement `/ultracode budget` si le budget restant est épuisé. Une nouvelle
demande indépendante ouvre toujours un budget neuf.

La continuation lance un nouveau tour du modèle pour examiner l’état actuel et planifier
le travail restant. Aucun appel enregistré n’est rejoué et aucun ancien agent n’est relancé ;
les nouveaux appels suivent les permissions habituelles. Un changement de branche ou de
point de reprise invalide la confirmation. Seul un suivi lié à sa demande d’origine enregistrée
est éligible ; les anciens suivis sans cette ancre nécessitent une nouvelle demande explicite.
Un échec du suivi, un arrêt non confirmé ou plus de 64 tentatives sont refusés. R1 reste inactif.
Les étapes terminées restent des observations, sans garantie d’exécution exactement une fois.

## Exploration

- `grep`, `find`, `ls` sont activés en plus de `read` et `bash`. `grep` retire de ses résultats
  les lignes des fichiers qu'une règle `deny` de lecture couvre, `find` et `ls` leurs noms, et
  le résultat dit combien. Une ligne qu'aucun fichier présent n'explique est retirée aussi, et
  annoncée à part. Le contrôle d'un résultat est borné : 1 000 fichiers ou noms, et un travail
  fixe des règles `deny` de lecture, indépendant de la charge de la machine (de quoi
  vérifier 1 000 noms sous les règles d'origine et une centaine d'autres qui commencent par
  `**` ; moins de noms sous un fichier de règles très volumineux ou coûteux). Passé une borne, ou dès qu'un dossier du
  résultat ne peut plus être listé, plus rien n'est rendu : le reste est retiré et annoncé
  comme non vérifié, y compris une ligne qui ressemble à celle d'un fichier libre. Une ligne
  qui ne termine aucun nom (le morceau d'un nom écrit sur plusieurs lignes) ne revient qu'avec
  la ligne qui termine ce nom. La note de pi sur sa propre limite reste.
- `web_search` et `web_fetch` cherchent et lisent sur le web. Ils sortent du poste, donc ils
  suivent le mode : question en `default` (une règle `web_fetch(domain:pi.dev)` ou
  `web_search` dans `allow` la supprime), classifieur en `auto`. Une redirection n'est suivie
  que si elle reste sur l'adresse demandée : même hôte, même port, même chemin à une barre
  oblique finale près, et de http vers https, jamais l'inverse. Toute autre redirection
  n'est pas suivie : l'outil rend l'adresse cible, et le nouvel appel est jugé sur elle. Une
  règle écrite comme une adresse ne couvre donc que les adresses qu'elle désigne, pas celles
  vers lesquelles elles redirigent.
  Le texte d'une page est borné quelle que soit son adresse : les liens sont complétés avec
  l'adresse de la page tant que cela n'ajoute pas plus de caractères que la page n'en contient,
  ou 40 000 si elle en contient moins (ni plus que `maxChars`), et jamais si cette adresse
  dépasse 300 caractères ; les autres restent tels que la page les écrit, et la ligne `Source:`
  donne l'adresse à laquelle ils se rapportent.
- Playwright est connecté d'origine avec le dépôt (le binaire autonome ne porte pas son serveur). Ses outils sont chargés à la demande par `tool_search`.
  Les outils d'observation (instantané, capture, console, réseau) sont autorisés ; naviguer,
  cliquer et saisir suivent le mode. Parmi les subagents, seul `browser` démarre le navigateur.
- `/explore <question>` répartit une question entre plusieurs agents `explore`.
- `/review` lance une revue adversariale du diff courant.

## Autres commandes

| Commande | Effet |
|---|---|
| `/todos` | liste de tâches de l'agent (aussi affichée au-dessus de l'éditeur) |
| `/mcp` | gérer les serveurs MCP |
| `/skill:sepia` | donne à l'agent le plan de cette configuration, pour qu'il la modifie avec toi |

## Dans une interface graphique : pi-gui

sepia fonctionne dans [pi-gui](https://github.com/minghinmatthewlam/pi-gui), vérifié en le
lançant (version de développement, modèle scripté) : les questions de permission s'affichent
et se répondent, chaque fil a son propre mode et ses propres autorisations, conservés après un
rechargement et un redémarrage, et les subagents démarrent.

pi-gui n'est pas installé sur le système : il est construit depuis ses sources dans
`.repos/pi-gui`. Pour le lancer :

```bash
cd .repos/pi-gui/apps/desktop && PI_OFFLINE=1 corepack pnpm exec electron . --no-sandbox --disable-component-update
```

Ce qui change par rapport au terminal :

- les raccourcis `Shift+Tab` et `Alt+M` ne sont pas transmis : change de mode avec `/mode` ou
  `/permissions` ; le mode courant s'affiche en texte au-dessus de la zone de saisie ;
- une question porte ce qu'elle fait approuver : le contenu d'une écriture, le texte d'un
  plan, sur plusieurs pages s'il le faut, car pi-gui ne dessine pas l'appel derrière le
  dialogue ;
- fermer un dialogue sans choisir (bouton `Cancel`, Échap, ouverture d'un autre fil) n'exécute
  pas l'action ; l'agent est prévenu que la question a été fermée, pas que tu as refusé ;
- la question d'un fil que tu ne regardes pas n'apparaît qu'en ouvrant ce fil ;
- les subagents sont des processus `pi` : il faut `pi` et `node` dans le PATH de
  l'application ; ils n'apparaissent pas comme des fils ;
- les outils propres à pi-gui (fils enfants, tâches planifiées) te sont soumis en mode
  `default`, comme tout outil qui peut modifier ;
- pi-gui mémorise le drapeau `--permission-mode` par projet et le rejoue à chaque démarrage :
  sepia ne laisse pas ce drapeau assouplir le mode dans lequel tu as laissé le fil ;
- pi-gui vérifie sa propre version sur `api.github.com` au lancement, sans réglage pour
  l'empêcher ; `--disable-component-update` coupe la mise à jour des composants de Chromium.

## Ce qui sort du poste

sepia fait en sorte que pi ne contacte personne de lui-même. Le vérifier :

```bash
task egress
```

lance le pi du dépôt deux fois (dans un terminal, puis nu en mode RPC), chaque démarrage sous
`strace` et derrière un proxy local à lui qui ne laisse rien sortir, et liste chaque tentative
de connexion : les requêtes arrivées au proxy, et tout appel qui se connecte ou envoie vers
une adresse IPv4 ou IPv6 à côté du proxy, adresse locale comprise (le résolveur de la machine
écoute souvent sur l'une d'elles). Une tentative est comptée au démarrage qui l'a faite, qui
n'est terminé que lorsque tous les processus qu'il a laissés le sont. Au démarrage
interactif, il n'y en a aucune. `task egress -- --online` montre ce que pi ferait sans
sepia : vérification de version et catalogues de modèles sur `pi.dev`. La trace commence dès
le lancement. Le délai pour que pi soit prêt est de 15 s avec le lanceur du dépôt, 30 s avec le
binaire autonome (`SEPIA_EGRESS_READY_SECONDS`). Une fois pi prêt, le contrôle l’observe
pendant la durée complète (`SEPIA_EGRESS_SECONDS`, 15 s par défaut). Cette même valeur règle
le délai de nettoyage après l’ordre d’arrêt, indépendamment du délai de démarrage.
Si l’un des deux démarrages ne devient pas prêt ou si le processus suivi (`script` pour le
terminal, le lanceur en RPC) s’arrête pendant l’observation, la commande échoue sans donner de
décompte (code 3 de `scripts/egress.mjs`, que `task` rend en 201 en écrivant
« exit status 3 »). Sans `strace` opérationnel, elle échoue également sans compter (code 2 du
script, 201 par `task`).

Elle dit dans sa sortie ce qu'elle ne voit pas : ce à quoi mène un socket unix (ceux qu'un
démarrage a joints sont nommés), une connexion faite par `io_uring`, ce qu'un autre programme
de la machine fait pour pi sans être lancé par lui, ce qu'un pi laissé en marche ferait après
la durée d'observation, ce qu'un processus tué aurait fait ensuite.

| Ce qui est coupé | Comment |
|---|---|
| vérification de version, catalogues de modèles, ping d'installation vers `pi.dev` | `PI_OFFLINE` posé au chargement de sepia ; `enableInstallTelemetry` et `enableAnalytics` à `false` |
| aller-retour au registre npm à chaque session (serveur Playwright) | le serveur est lancé depuis ce dépôt (version épinglée), plus par `npx` |
| notification de mise à jour et audit de npm | `.npmrc` du dépôt |

Ce que sepia ne peut pas couper :

- les requêtes vers le provider de modèles que tu as choisi : elles portent le contenu de la
  conversation, donc le chemin du projet, un `User-Agent` `pi/<version>`, et chez Codex et
  OpenCode l'identifiant de session ; le renouvellement des jetons de connexion va au
  service d'authentification du provider ;
- un pi lancé en mode RPC par un autre programme (une interface graphique) demande ses
  catalogues à `pi.dev` avant de charger sepia : mets `PI_OFFLINE=1` dans l'environnement
  de ce programme ;
- devbox envoie de la télémétrie : `export DO_NOT_TRACK=1` dans ton profil shell la coupe ;
- le navigateur que Playwright ouvre est ton Chrome, avec son trafic propre.

Ne sortent que sur ta commande : `/share`, `/bug`, `/login`, `web_fetch` et `web_search`, et
`task update:models`, qui est le seul endroit où pi va chercher les catalogues de modèles des
providers connectés (`task pin`, qui change la version de pi du dépôt, passe par npm). pi renvoie aussi de
lui-même la dernière requête à ton provider pour garder son cache chaud (`cacheWarming`) :
rien ne part vers un tiers, mais mets `"cacheWarming": "off"` dans
`~/.pi/agent/settings.json` si tu ne le veux pas.

Pour laisser pi se comporter comme sans sepia le temps d'une session : `SEPIA_ONLINE=1 pi`.

## Le binaire autonome

### La langue du lanceur

Les messages du lanceur autonome, les explications des commandes `self`, le titre du choix de
dossier et les messages de supervision de l’interface suivent la langue du processus. Choisissez-la
avant le démarrage :

```bash
SEPIA_LANGUAGE=en sepia self launch
SEPIA_LANGUAGE=fr sepia self gui
SEPIA_LANGUAGE=system sepia self quit
```

`en` et `fr` priment sur la locale système. `system`, ou une variable absente, utilise le choix de
locale partagé avec l’interface ; une valeur d’environnement inconnue revient à l’anglais.
L’anglais sert aussi de repli quand le système n’a pas de langue prise en charge. Ce choix change
les textes de Sepia, pas les boutons et contrôles du sélecteur natif, qui suivent la locale du bureau.

La langue du lanceur est indépendante du choix enregistré par la page du navigateur. Changer la
langue de la page ne change pas un lanceur ou un serveur déjà en cours. L’application de bureau
transmet son choix résolu aux prochains démarrages du serveur ; les processus déjà lancés gardent
leur environnement. La vérification du magasin et de son manifeste, l’extraction de l’archive,
l’attente et les refus des verrous, le nettoyage, les avertissements des réglages par défaut et
le contrôle de version du pi système utilisent aussi la langue choisie. Leurs diagnostics
imbriqués conservent les chemins, tailles, modes, empreintes et causes des erreurs. Les messages
fournis par le système, les bibliothèques Go ou les programmes externes, et les lignes existantes
du journal du serveur, gardent leur texte d’origine dans les explications traduites de Sepia.

Les commandes, options, chemins, codes de sortie et le protocole de supervision ne changent pas.
`self path` écrit toujours le chemin du dépôt sur la sortie standard et son état d’extraction traduit
sur la sortie d’erreur. `self version` conserve les identifiants de version ; son texte descriptif
suit le choix de langue. Utilisez `SEPIA_LANGUAGE=en` si un script dépend de diagnostics anglais.
La réouverture d’une autre instance traduit les refus connus pour leur affichage sans changer les
mots du protocole entre processus. Les codes des adresses à usage unique restent retirés des sorties
de supervision et des journaux.


Le dépôt sait produire un binaire qui porte tout : Node officiel, pi, sepia, ripgrep et fd,
dans un store que chaque démarrage vérifie. Il ne demande rien d'installé, ni devbox, ni npm.

```bash
task standalone
.scratch/standalone/sepia
```

`task payload` construit ce que le binaire transporte : l'arbre (~300 Mo, sous
`.scratch/payload/tree`), puis son manifeste et son archive compressée (~75 Mo, dans
`carrier/payload/`) ; `task standalone` compile l'archive dans le binaire (~80 Mo). Le premier démarrage
extrait le store sous `${XDG_DATA_HOME:-~/.local/share}/sepia/store/<id>` (2 à 3 secondes) ;
les suivants le vérifient en entier avant de lancer pi, qui répond en une demi-seconde environ
sur une machine calme, et refusent de démarrer s'il a changé — `sepia self gc` le retire, et le démarrage suivant le
réextrait.

Le binaire a son propre dossier d'agent (`<data root>/agent`) : rien de `~/.pi/agent` n'est lu
ni modifié, et il faut donc s'y connecter une fois de plus. `PI_CODING_AGENT_DIR` en désigne
toujours un autre, comme pour pi.

Le binaire n'écrit pas les réglages de sepia dans ce dossier, comme le fait `task apply` : il
les lit dans son store, à chaque démarrage. Les règles `deny` et `ask` livrées
(`config/permissions.json`) s'appliquent sous ton propre fichier
(`<data root>/agent/sepia/permissions.json`) et sous celui du projet, quel que soit le dossier
d'agent ; comme les règles intégrées, elles ne se retirent pas, et une règle `allow` ne les
lève pas. Les règles `allow` livrées ne sont pas reprises. Si le fichier livré ne peut pas être
lu, la session passe en verrouillage, en nommant le fichier et `sepia self verify`. Les
instructions de sepia (`config/AGENTS.md`) sont données à chaque processus pi de la version
qui tourne, sous-agents compris, sauf avec `--no-context-files` (`-nc`) ; tes propres règles de
travail vont dans `<data root>/agent/AGENTS.md`. `settings.json` et `keybindings.json` sont créés
dans le dossier d'agent du binaire s'ils n'y sont pas, jamais fusionnés, et jamais dans un
dossier que `PI_CODING_AGENT_DIR` désigne. Le binaire ne porte ni l'agent `browser` ni le
serveur MCP de Playwright.

L'environnement que le binaire donne à pi perd des familles entières de variables : `LD_*`,
`NODE_*` (sauf `NODE_EXTRA_CA_CERTS`, `NODE_USE_SYSTEM_CA` et `NODE_USE_ENV_PROXY`), `OPENSSL_*`,
`JITI_*`, avec `GCONV_PATH` et `PI_PACKAGE_DIR`, et ce par quoi bash exécute du code tiré de
l'environnement (`BASH_FUNC_*`, `PS0` à `PS2`, `PS4`, `PROMPT_COMMAND`, `ENV`, et un `BASH_ENV` qui
contient `$`, une apostrophe inverse ou une barre oblique inverse). Les lignes de shell de l'agent les perdent
aussi : une variable dont elles ont besoin se pose dans le préfixe de shell de pi
(`shellCommandPrefix`). Le PATH commence par le dossier des programmes du store : les outils
`grep` et `find` de pi lancent le ripgrep et le fd du binaire, sauf si `<data root>/agent/bin`
en contient un.

| Mot | Effet |
|---|---|
| *(rien)*, `--pi=embedded` | le pi du payload |
| `--pi=system` | le premier `pi` du PATH, une fois vérifié : le programme est interrogé, et une autre version que celle sur laquelle le binaire a été certifié est refusée en nommant les deux |
| `--pi=system-untested` | le même, quelle que soit sa version, en disant ce qui n'est pas tenu |
| `--` | la fin des mots du binaire : tout ce qui suit est à pi |
| `self verify \| path \| version \| gc` | vérifier le store, dire où il est, ce que le binaire porte, retirer les stores qu'aucun pi n'utilise (`gc` nomme ceux qu'il garde, et finit alors en 1) |
| `self gui [--port N]` | l'interface locale, une seule par dossier d'agent (donc par utilisateur, tant que `PI_CODING_AGENT_DIR` n'en nomme pas un autre), sur le port donné ou un port libre ; le dossier où elle démarre est celui que propose une nouvelle session (voir « L'interface web ») |
| `self launch` | le lanceur du navigateur, l'action « Ouvrir dans le navigateur » du raccourci : il demande un dossier au bureau, puis lance l'interface, ou transmet ce dossier à celle qui tourne déjà, dont la page le propose s'il peut servir, et ouvre sa page dans le navigateur (voir « Le paquet Debian ») |
| `self quit` | l'action « Quitter sepia » : elle termine l'interface de l'utilisateur, lancée par le lanceur du navigateur, par l'application de bureau ou dans un terminal, et rien d'autre |

`SEPIA_ONLINE=1` rend à pi son réseau (utile pour `pi auth login`) : sans lui le binaire
démarre hors ligne, comme le reste de sepia.

Un dossier de données qui est un lien est suivi (si tu as déplacé `~/.local/share`) ; un
dossier `store` qui est un lien est refusé, et un dossier de données inutilisable est dit tel
(statut 78). Un module du store ne charge rien hors du store : un nom qu'il ne porte pas est
refusé comme absent, même si un `node_modules` au-dessus du store ou un dossier global de node le
contient. Un store qui a changé pendant une session (une source ôtée, déplacée ou modifiée, le
`package.json` modifié, un fichier ajouté, le store ou son dossier de données déplacé ou retiré)
arrête le processus avant que pi ne relise le paquet : au rechargement, à `/new`, `/resume` et
`/fork` (statut 127, le premier fichier manquant, modifié ou ajouté nommé), avec le pi du payload
comme avec `--pi=system`, pour la session et chaque sous-agent ; un sous-agent n'est pas lancé sur
un store qui a changé ; une session où pi n'a pas chargé les contrôles du paquet s'arrête de même.
Les dépendances (`pkg/node_modules`) ne sont pas regardées. L'agent n'écrit dans le dossier des
stores dans aucun mode, sans contrôle compris (règle intégrée) ; il peut les lire. Un démarrage
verrouille le dossier de son store : `self gc` garde un store dont un pi tourne ; un démarrage qui
trouve le store verrouillé par un autre l'attend une minute, puis s'arrête (statut 75, `lslocks`
nomme qui le tient).

Ce qui n'est pas couvert : un processus du même utilisateur peut modifier le store entre la
vérification et le chargement : la session regarde le store avant de lancer un sous-agent, mais
pas entre ce regard et le chargement du sous-agent, ni entre le regard de fin de session et la
relecture du paquet par pi (le démarrage suivant du binaire refuse) ; et rien n'a été
essayé hors de Linux x86-64 avec glibc. Le binaire n'est déclaré vérifié qu'après `task check:standalone`,
qui lance toutes les suites du dépôt avec le binaire comme pi sous test, là où le pi épinglé du
dépôt ne peut pas démarrer : les sessions passent par le binaire, tandis que les tests unitaires
et ceux de la garantie jugent le moteur du dépôt. Les programmes du pi épinglé y sont remplacés
par un leurre, et un test qui le lancerait par son propre chemin au lieu du binaire fait échouer
la porte ; ne sont pas vus un test qui importerait sa bibliothèque pour en appeler le `main`, et
un pi installé ailleurs. Elle est passée en entier le 19 novembre 2026,
en 2 heures environ.

### Le paquet Debian

```bash
task deb                     # construit le paquet depuis les deux binaires
sudo apt install ./.scratch/deb/sepia-code_<version>_<arch>.deb
```

Le paquet s'appelle `sepia-code` : le nom `sepia` est déjà, dans les archives d'Ubuntu et de Debian,
celui d'une extension d'Emacs pour Perl, de version plus haute, qu'une mise à jour installait à la
place de l'ancien paquet `sepia` de cette application (jusqu'à 0.1.0-3). `sepia-code` remplace ce
paquet-là, et lui seul (`sepia (<< 0.2)`) : l'extension d'Emacs peut rester installée à côté. Les
programmes gardent leurs noms, `sepia` et `sepia-desktop`. Si l'ancien paquet a été bloqué contre
les mises à jour (`apt-mark hold sepia`), le débloquer d'abord (`sudo apt-mark unhold sepia`), pour
que `sepia-code` le retire en s'installant. Pour mettre à jour `sepia-code`, attends la fin des
tâches en cours et quitte Sepia. Ouvre le nouveau fichier `.deb` avec le gestionnaire de logiciels,
confirme la mise à niveau puis relance Sepia.

`task deb` construit d'abord le binaire autonome (`task standalone`) et l'application de bureau
(`task desktop`, sur la machine même, hors de devbox, contre son WebKitGTK 4.1 : il faut ses paquets
de développement, `libwebkit2gtk-4.1-dev` et `libgtk-3-dev`, un compilateur C et Go dans
`/usr/local/go`), puis assemble l'arbre du paquet et le construit avec `dpkg-deb --root-owner-group`,
sans droits de racine. Deux constructions du même arbre sur la même machine donnent le même fichier
.deb (la version et l'heure viennent de `debian/changelog`, et tout l'arbre est daté par elle) ; une
autre machine, dont les bibliothèques diffèrent, en donne un autre. `task test:deb` tient le paquet à
tout ce qui suit, et `desktop-file-validate` passe sur le raccourci.

Ce que le paquet installe :

- `/usr/bin/sepia` — le binaire autonome ;
- `/usr/bin/sepia-desktop` — l'application de bureau (voir « L'application de bureau »), qui lance le
  `sepia` installé à côté d'elle ;
- `/usr/share/applications/sepia.desktop` — le raccourci « sepia », qui ouvre l'application de bureau,
  avec deux actions : « Quitter sepia » (`sepia self quit`) et « Ouvrir dans le navigateur » (`sepia
  self launch`) ;
- `/usr/share/icons/hicolor/scalable/apps/sepia.svg`, et les tailles 16, 32 et 48 en PNG quand un
  moteur de rendu (rsvg-convert ou inkscape) est sur la machine — l'icône ;
- `/usr/share/doc/sepia-code/` — le copyright et le journal des versions. Le copyright nomme, avec ses
  titulaires et sa licence, chaque œuvre que les deux programmes embarquent : le Node officiel,
  ripgrep, fd et chaque module npm du magasin, le Go et chaque module Go liés dans les programmes.

Le binaire autonome est statique et ne demande rien ; l'application de bureau est liée au WebKitGTK
4.1 et au GTK 3 du système : le paquet dépend des paquets de leurs bibliothèques, tels que
`dpkg-shlibdeps` les nomme sur la machine qui construit (`libwebkit2gtk-4.1-0`, `libgtk-3-0t64`,
`libjavascriptcoregtk-4.1-0`, `libsoup-3.0-0`, `libglib2.0-0t64`, `libgdk-pixbuf-2.0-0` et `libc6`
sur la machine où il a été construit), et `apt` les installe avec lui. Il recommande `zenity | kdialog` (le sélecteur de
dossiers), `xdg-utils` (l'ouverture du navigateur) et `librsvg2-common` (le module qui lit l'icône
de la fenêtre, une image SVG : sans lui la fenêtre n'a pas d'icône) ; sans sélecteur, le lanceur du navigateur le
dit et reprend le dernier dossier ouvert, et sans rien à reprendre il s'arrête en l'expliquant
plutôt que de prendre le dossier maison sans demander.

Le reste de cette partie dit ce que fait le lanceur du navigateur, `sepia self launch`, que lance
l'action « Ouvrir dans le navigateur » ; ce que fait l'application de bureau quand elle tient
l'interface est dans « L'application de bureau ». Le lanceur demande un dossier au bureau (zenity,
puis kdialog), prérempli avec le dernier
ouvert, qu'il garde dans `<data root>/last-project` (la racine des données peut être un lien
symbolique, suivi : ce vers quoi il mène doit être un dossier à toi seul). Une seule interface par dossier d'agent : sous
`$XDG_RUNTIME_DIR/sepia/gui-<empreinte du dossier d'agent>/` (sans `XDG_RUNTIME_DIR`, sous
`<data root>/run/`), un verrou (flock) dit qu'un serveur vit, et le journal (0600) garde ce que dit
le serveur, le code de chaque adresse coupé (`http://127.0.0.1:<port>/#…`) : ce code est la clé
qui répond aux dialogues de l'interface, et un agent peut lire le journal. Le premier lanceur
lance l'interface dans le dossier choisi, qui devient le dossier que propose une nouvelle session.
L'adresse courante ne vit que dans la mémoire du lanceur qui veille sur le serveur : un deuxième
lanceur le lui demande, avec le dossier que tu viens de choisir, et c'est lui qui rouvre l'adresse
dans le navigateur, sans la dire à personne, et qui passe le dossier au serveur. Un dossier dont le
chemin n'est pas de l'UTF-8 ou porte un caractère de contrôle n'est pas transmis, et la page n'est
pas rouverte : le deuxième lanceur dit « une interface sepia tourne déjà, et son adresse n'a pas été
rouverte : dossier refusé ». Un dossier transmis est vérifié par
le serveur comme un chemin tapé : s'il peut servir, la page le propose (« Un programme de votre
compte (le raccourci, ou un autre) propose le dossier … », voir « Dossiers proposés ») et ne l'ajoute
qu'à ton clic — un dossier déjà ajouté, ou le dossier de départ, n'est pas proposé ; s'il ne peut pas
servir, le journal du serveur dit « dossier proposé par le lanceur refusé », sans le nommer. Le deuxième lanceur dit « sepia
tourne déjà ; le dossier choisi est transmis à l'interface, dont la page le propose s'il peut servir,
et j'ouvre la dernière adresse à usage unique. » Le dossier
n'est écrit ni dans la réponse au deuxième lanceur, ni dans le journal, ni sur ses sorties : le
lanceur qui veille y dit seulement « dossier transmis à l’interface ». Le serveur lit les dossiers
un à un et ne lit plus rien tant qu'un dossier est en cours : ce qui écrit sur son entrée attend ;
d'un morceau déjà lu, huit lignes attendent au plus et les autres sont laissées (« lignes du lanceur
laissées : trop de dossiers en attente »). Chacun de ces messages est dit une fois, puis au plus une
fois toutes les dix secondes avec le nombre de lignes qu'il compte (« … (N de plus) »). Un sélecteur annulé alors qu'une interface tourne rouvre sa page
sans rien proposer ; sans interface, il ne lance rien (« annulé. »). Si le lanceur qui veille a été
tué, le deuxième le dit, et il faut quitter l'interface puis la relancer ; si l'interface a été
lancée dans un terminal (`sepia self gui`), aucun lanceur ne garde son adresse, et le deuxième le
dit par le bureau : « une interface sepia tourne déjà, lancée dans un terminal : ajoutez <dossier>
depuis sa page (« Dossier » → tapez le chemin). » `self launch` n'écrit jamais l'adresse entière :
lancé par le bureau, ce qu'il écrit part dans le journal de la session. Il n'écrit que sa forme, le
code coupé, et ne transmet rien de ce que dit xdg-open, qui cite l'adresse. Si le navigateur ne peut
pas l'ouvrir, il le dit par le bureau (une fenêtre de zenity, sinon une notification, sinon sa
sortie d'erreur), avec le statut de xdg-open : quittez alors sepia et lancez `sepia self gui` dans
un terminal, qui y affiche l'adresse. Le lanceur reste en attente du serveur et lui transmet ce
qu'on lui donne (Ctrl+C dans un terminal, la fin de session) ; il passe son verrou au serveur, qui le
tient tant qu'il vit, même si le lanceur est tué. L'action « Quitter sepia » termine l'interface de
ton utilisateur, qu'elle ait été lancée par le lanceur du navigateur, par l'application de bureau ou dans un
terminal, et celles qu'une
version précédente lançait par dossier (SIGTERM, qui ferme les fils puis le serveur) ; elle ne
touche à rien que les verrous ne nomment pas ainsi : un verrou qui nommerait autre chose est dit, et
laissé, et un verrou que personne ne tient (un serveur tué, ou un démarrage qui a échoué) est dit
« déjà terminé » sans que rien ne soit signalé. Le verrou, le journal et `last-project` ne sont
écrits que s'ils sont des fichiers ordinaires à toi seul, sous un seul nom : un lien symbolique, un
fichier ouvert aux autres ou portant un deuxième nom (un lien dur, qui ferait écrire un autre fichier)
est refusé, dit, et laissé tel quel — `last-project` n'est alors pas retenu, et pour le verrou ou le
journal rien n'est lancé.

Limites connues : l'adresse entière figure dans la ligne de commande de xdg-open, et dans celle
d'un navigateur qu'il démarre ; un autre utilisateur de la machine peut la lire dans `/proc` là où
il n'est pas monté avec `hidepid`, et le port local de l'interface lui est joignable. `self quit`
lit le pid du verrou puis le signale par son numéro : un pid repris par un autre processus entre
les deux serait signalé sans avoir été regardé.

Où vivent les fichiers : le store et le dossier d'agent du binaire sous `<data root>`, l'état de
l'application de bureau sous `<data root>/desktop/` ; le verrou, le journal et la prise de
réouverture (`reopen`) de l'interface sous
`$XDG_RUNTIME_DIR/sepia/gui-<empreinte du dossier d'agent>/` — un dossier que `$XDG_RUNTIME_DIR`
nettoie à la fin de session. Un dossier ou un journal accessible au-delà de son propriétaire est refusé : rien
n'est lancé, et la raison dit le `chmod` qui le rend privé.

Un agent ne peut lancer ni le lanceur du navigateur ni l'action « Quitter sepia » : `bash(sepia
self:*)` est refusée dans tous les modes, et une ligne qui lance sepia ou sepia-desktop est celle
d'un autre agent à démarrer. Le raccourci et ses actions, eux, sont lancés par le bureau, hors de
toute session d'agent.

Un agent n'écrit pas non plus dans les dossiers que tiennent l'interface et l'application de
bureau : `$XDG_RUNTIME_DIR/sepia/` (le verrou, le journal et la prise de réouverture, quand
`XDG_RUNTIME_DIR` est un chemin absolu), `<data root>/run/` (les mêmes sans `XDG_RUNTIME_DIR`) et
`<data root>/desktop/` (l'état de l'application de bureau). Des règles intégrées le refusent à toute
ligne et à tout outil qui les nomme, dans tous les modes, `bypass` compris ; il peut les lire. Elles
sont écrites depuis l'environnement de la session (`XDG_RUNTIME_DIR`, `XDG_DATA_HOME`, `HOME`), lu
comme le binaire le lit, chaque dossier tel que le noyau l'atteint : un dossier `sepia/run` ou
`sepia-desktop` d'un projet reste au projet. Là où cet environnement ne nomme pas de data root (un
`XDG_DATA_HOME` ou un `HOME` qui n'est pas un chemin absolu, pas de `HOME`), la session le dit à son
démarrage, et `run/` et `desktop/` ne sont pas protégés ; une interface lancée avec un autre
environnement que celui de la session garde ses fichiers à des endroits que ces règles ne nomment
pas. Comme pour `holds/`, une ligne qui y écrit sans nommer ces chemins passe en `bypass` (`find
<data root>/sepia -name lock -delete`, `tar -C <data root>/sepia -x`), comme celle qui les nomme par
une variable de l'environnement (`echo x > "$XDG_RUNTIME_DIR/sepia/…"`, `"$HOME/.local/share/sepia/…"`)
ou que fait écrire un interprète (`python3 -c 'open(…, "w")'`) ; `acceptEdits` la demande.

## L'interface web (première version)

```bash
node gui/server.ts
```

démarre, avec le dépôt, une interface web locale (`--port N` pour choisir le port) : ouvre
l'adresse complète qu'il affiche. Elle porte un code à usage unique, que la page échange une
fois contre une clé qu'elle garde en mémoire seulement : l'historique du navigateur ne garde
qu'un code déjà dépensé. Une page rechargée a perdu sa clé : ouvre-la de nouveau, dans le même
onglet ou un autre, à l'adresse suivante que le serveur affiche. Les commandes, les règles
proposées et les appels d'outils s'affichent dans l'ordre du texte ; un enregistrement trop long
pour un fil est sauté (le fil continue), et une commande sans réponse au bout de 60 s échoue sans
arrêter le fil. Le serveur n'écoute que sur
`127.0.0.1`. Chaque fil a son propre processus pi, qui démarre hors ligne et sans MCP, dans le
mode que donne ton `defaultMode`, comme une session du terminal, dans le dossier de sa session
(voir « Une interface pour tous les dossiers » plus bas) ; sa session est enregistrée sur disque,
dans un dossier du serveur (voir « Sessions enregistrées »).
Le bouton « Mode », sous la zone de saisie, ouvre la question du mode : la page ne change jamais le
mode autrement.
La page affiche le texte de la réponse pendant sa rédaction et retrouve cet aperçu à la
reconnexion. L’aperçu conserve jusqu’à 32 Kio de texte UTF‑8 et 128 blocs ; s’il est tronqué
ou incomplet, la page le signale. Certains fournisseurs envoient du texte initial que pi ne
transmet pas dans les fragments : il apparaît à la fin du bloc. Seule la réponse finale entre
dans l’historique.
Les questions en attente reviennent quand la page se reconnecte. Fermer l'onglet laisse les fils
actifs, « Terminer le fil » arrête le sien, et arrêter le serveur les termine tous ; leurs sessions
restent enregistrées et se rouvrent ensuite. Ce qu'écrivent le modèle, un outil ou une extension s'affiche comme du texte, les
caractères invisibles et de contrôle écrits en clair, comme dans les dialogues du terminal ; la
sortie d'erreur d'un fil va dans le terminal du serveur, précédée de « [Fil N] ». Cette version n'a
ni panneau de fichiers, ni terminal.

Le texte d'une réponse se lit comme du Markdown : titres, listes, citations, blocs de code,
tableaux, emphase, code et liens. Le HTML reste du texte, une image (`![…](…)`) aussi : la page
ne charge rien de ce qu'écrit une réponse. Un lien n'en est un que pour une adresse `http` ou
`https` complète, sans nom d'utilisateur ni mot de passe, dont chaque caractère s'affiche tel
quel ; il s'ouvre dans un autre onglet, et son hôte est écrit à côté. Toute autre adresse reste le
texte écrit. Ce qu'écrit l'utilisateur, le résultat d'un outil, une notification, un raisonnement
et les questions restent du texte, sans Markdown ni lien. Un bloc de code garde ses tabulations :
« Copier » copie le code tel qu'il est affiché, « Copier la réponse » le texte de la réponse ; la
copie est refusée, avec sa raison, quand le texte contient un caractère que la page écrit en clair
(autre qu'une tabulation ou un saut de ligne), puisque ce qui serait collé ne serait pas ce qui
est lu.

La page tient en trois colonnes. À gauche, le panneau des sessions de tous les dossiers (voir « Le
panneau des sessions » plus bas) et, à son pied, la roue des réglages (voir « Les réglages » plus
bas) ; au centre, le fil, sous une barre
dont le titre dit le dossier et la session (« sepia › Titre ») et une ligne où elle travaille
(« Travaille dans ~/… », ou « un dossier privé ») ; à droite, « l'atelier » : ce qui tourne en arrière-plan (les
agents lancés en arrière-plan, avec ce qu'ils font en dernier, et « Commandes qui tournent », dont
une commande silencieuse depuis longtemps, `tail -f` par exemple, qui dit depuis quand et ce qu'elle
a écrit en dernier), les tâches de l'agent, les modifications de la session et le contexte (sa
jauge, les jetons, le coût, les compactages). En
haut du fil, une barre dit où en est l'exécution (« En cours · 14 min · 2 commandes tournent… ») ;
« Question » mène à la question qui attend, « Erreur suivante » et « Attente suivante » à l'appel
suivant qui a échoué ou qui attend, « Détails » ouvre ou referme d'un coup tout ce qui est replié,
« Atelier » (ou « Replier », en tête de l'atelier) réduit la colonne de droite à une bande
d'icônes ou la rouvre. Le menu « Session » regroupe Renommer, Repartir d’un message, Compacter et Terminer. Le panneau fait 304 px de large ; de 720 à 1199 px, il devient une
bande de 64 px : « Nouvelle session », la recherche, un signe par session « À traiter » (avec
l'initiale de son dossier), et « Tout », qui ouvre le panneau entier en feuille de 320 px ; sous
720 px, une seule colonne reste : « Sessions » ouvre en feuille, sur toute la largeur, le panneau
puis l'atelier, dont les compteurs non vides apparaissent sous la barre. Ses panneaux vides sont repliés au départ.

Chaque appel d'outil est une ligne repliée : une icône, son genre dans la langue de la page (« Commande »,
« Lecture », « Écriture », « Modification », « Recherche », « Page web », « Agents », « Script »…),
son argument principal (la commande, le chemin, l'adresse), sa mesure (durée, lignes, « +6 −2 ») et
son état, en mots et par un signe, jamais par la couleur seule. Dépliée, elle montre les arguments
tels que le modèle les a écrits, la fin de sa sortie en cours et son résultat. Les états :
« Prévu » ; « En attente de décision » dès que pi lance l'appel, ce qu'il fait avant la question de
permission (la ligne dit alors que le changement à approuver est dans la question, sous le fil) ;
« En cours » à sa première sortie ; « En attente » quand un appel en cours n'a rien écrit depuis
une minute, avec, hors du repli, depuis quand et sa dernière ligne ; « Terminé » ; « Erreur » ;
« Refusé » pour un appel que l'extension de permissions n'a pas laissé tourner, dont le résultat est
la raison du refus ; « Interrompu » quand le processus du fil s'arrête avant ; « Annulé » pour un
appel d'un script que le script a terminé avant lui. Un script (codemode) montre ses appels,
imbriqués sous lui dans l'ordre où ils ont commencé, et dit quand pi n'en a pas gardé toute la liste.
Plusieurs lectures terminées à la suite (lecture, recherche, liste d'un dossier) se replient en une
ligne, « 3 lectures terminées », qui se déplie en chacune ; un appel en cours, en attente ou en échec
n'y entre jamais. Chaque tour de la conversation est un groupe dont l'en-tête le résume (« Tour fini ·
9 activités · 2 commandes · … · 2 min 05 ») : le tour en cours et le dernier fini sont ouverts, les
plus anciens repliés. La sortie en cours montre ses 64 derniers Kio et dit combien d'octets la
précèdent ; une page qui se reconnecte la retrouve pour les quatre appels en cours mis à jour en
dernier. Le raisonnement du modèle est replié lui aussi. Quand tu as remonté le fil, « Revenir à la
fin » dit combien de lignes sont arrivées depuis. Un message affiche ses 100 000 premiers caractères
et dit qu'il est coupé ; à la reconnexion, une longue conversation s'affiche par tranches, la question
en attente d'abord.

Une question s'affiche sous le fil, au-dessus de la zone de saisie : son en-tête dit l'appel qu'elle
concerne et combien de questions attendent (« Question 1 sur 2 · la suivante attend derrière »), ses
choix sont numérotés pour s'y repérer, et seul un clic y répond : aucune touche, pas même un numéro.
Une question de 200 000 caractères au plus arrive entière dans la page, sans « Suite » : la page
défile, et les choix viennent sous tout ce qu'ils approuvent. Une plus longue (l'écriture d'un
fichier de plusieurs mégaoctets, par exemple) arrive en pages de 200 000 caractères au plus,
chacune sous l'en-tête de la question et son numéro de page, avec « Suite » ; seule la dernière
propose d'autoriser, refuser reste possible à chaque page, et aucune question n'est refusée pour
sa longueur. Le serveur marque pour cela le pi de chaque fil
(`SEPIA_GUI_HOST=1`, dans l'environnement du fil seulement, jamais dans le sien) ; un pi qu'un agent
lance depuis le shell d'un fil hérite de la marque, qui ne change que le découpage de ses propres
questions, jamais une décision. Le terminal de pi garde ses pages, marque ou non. Pour une édition
ou une écriture, l'extension de permissions du pi du fil publie à côté de sa question le changement
qu'elle demande d'approuver (la question d'un subagent, relayée par le fil, reste son texte) : les remplacements tels que pi les exécutera (une paire donnée à côté de la
liste comprise), ou le contenu écrit, avec le titre exact de la question ; un modèle n'écrit pas
sur ce canal. La page dessine ce changement en différence de lignes (les lignes communes au début et
à la fin, puis les lignes retirées, « - », et ajoutées, « + » ; une écriture en lignes toutes
ajoutées) pour la seule question dont le titre est celui du changement : toute autre question reste
son texte, y compris une question du modèle (`ask_user`) qui imiterait un changement. Les
caractères y sont écrits en clair comme dans le texte de la question, sauf une tabulation, qui
s'affiche en retrait de quatre colonnes.
Un changement de plus de 4000 lignes, ou trop long pour être publié (128 000 caractères), est
montré comme le texte de la question, qui le contient en entier, page après page quand elle en a
plusieurs.

Le panneau « Modifications » de l'atelier liste ce que pi a
modifié : pour chaque édition, la différence qu'il a calculée lui-même sur les arguments qu'il a
exécutés, sous le fichier que nomme le patch de son résultat, jamais les arguments écrits par le
modèle ; pour une écriture, dont pi ne dit rien de plus, le fichier et le nombre de lignes que
donnent les arguments de l'appel, ce que le volet signale (« Fichier selon les arguments de
l'appel »), comme pour une édition dont le résultat ne nomme pas son fichier. Les fichiers sont
groupés, le dernier modifié d'abord, et pour chacun ses modifications les plus récentes d'abord ;
un appel refusé ou en échec n'y figure pas. La page garde les 200 dernières modifications (les plus
anciennes sont comptées), coupe une différence à 100 000 caractères et le dit, et dessine 20 000
lignes et 1 000 000 de caractères de différences au plus, une différence au-delà signalée sans être
dessinée. Un enregistrement de pi trop long pour la page, qui pourrait porter une modification, y
est compté ; après une reconnexion qui n'a gardé que les messages récents, le volet dit que les
modifications des plus anciens ne sont pas listées. Il n'y a ni commentaire de ligne, ni
modification du contenu proposé.

Dans la zone de saisie, Entrée envoie et Maj+Entrée passe à la ligne ; ↑ dans une zone vide
reprend le dernier message que le fil a reçu. Pendant une exécution, Entrée (ou « Orienter », le nom que
prend « Envoyer ») envoie un message que pi remet au modèle après le tour en cours, Alt+Entrée (ou
« Mettre en file ») un message qu'il remet à la fin de l'exécution ; si l'exécution s'achève entre-temps, pi en démarre une avec ce message, qui
n'est donc pas perdu. Échap interrompt l'exécution, sauf quand une question attend : interrompre
annulerait la question, et aucune touche de la zone de saisie n'y répond ; « Interrompre » le fait.
Une question qui s'ouvre ne prend pas le focus. Les messages en attente chez pi s'affichent sur une
ligne repliée, « File d'attente · N », au-dessus de la zone de saisie, en lecture seule : la page ne les retire pas, puisque la même file
porte aussi ce qu'envoient les agents du paquet (le résultat d'un agent en arrière-plan, les
messages d'équipe). « Interrompre » arrête l'exécution sans les retirer : ils partent avec
l'exécution suivante.

Un `@` en début de mot, dans la zone de saisie, ouvre la liste des chemins que le fil a déjà
montrés : ceux que nomment ses appels d'outils (leurs arguments `path` et `file_path`, tels que le
modèle les a écrits) et ceux que tu as déjà mentionnés dans tes messages. La page ne demande rien
au serveur et ne lit rien du projet : un chemin est proposé parce que le fil l'a montré, pas parce
qu'il existe encore, et le résultat d'un outil (la sortie de `ls`, `find` ou `grep`) n'est pas lu.
La liste se filtre à mesure que tu tapes, sans tenir compte des majuscules, douze à la fois : en
tête le chemin qui est exactement ce que tu as tapé, s'il a été vu, puis le dernier vu. ↑ et ↓
choisissent, Entrée ou Tab (ou un clic) écrit le chemin choisi. Ce que montre la liste ne change
que lorsque tu tapes : Entrée écrit le chemin surligné, jamais un autre arrivé entre-temps (un
chemin que le fil montre pendant ce temps apparaît au caractère suivant que tu tapes). Quand le
chemin surligné est déjà ce que tu as tapé (aux majuscules près), Entrée n'écrit rien : elle ferme
la liste et envoie le message tel quel ; il en va de même quand la liste ne propose rien, ou quand
le curseur a quitté le mot. Tab écrit une complétion et n'est rendu au navigateur que quand il n'y
en a pas. Quand Entrée écrit un chemin, le message ne part pas (Alt+Entrée, si) ; Échap ferme la
liste sans rien interrompre, où que soit le curseur. Le chemin s'écrit comme du
texte, `@chemin`, ou `@"chemin"` s'il contient une espace (de toute sorte) ou une ponctuation
chinoise, japonaise ou coréenne, comme l'écrit l'éditeur de pi : pi ne lit aucun fichier pour
autant, le modèle reçoit ce texte. Un nom dont un caractère ne s'affiche pas tel quel (caractère
invisible, de contrôle, non attribué ou incomplet), trop long (plus de 4096 caractères), qui
commence par un guillemet, ou qui contient un guillemet alors qu'il s'écrit entre guillemets,
n'est jamais proposé : la liste dit combien elle en écarte. La page garde les 500 derniers chemins
vus du fil affiché ; quand tu y reviens, elle les retrouve parmi les messages que le serveur garde
encore pour ce fil.

Sous la zone de saisie, une ligne donne l'état du fil : son mode (celui qu'affiche l'extension de
permissions ; un clic ouvre sa question), son modèle et son niveau de réflexion, la part de la
fenêtre de contexte qu'occupe la conversation (« Contexte : inconnu » quand pi n'en donne pas la
mesure, comme juste après un compactage), et le coût que pi a compté, quand le fournisseur le donne ;
les jetons sont dans le panneau « Contexte » de l'atelier. Sous 720 px de large, cette ligne et les
boutons de la session se replient derrière « … », pour que la zone de saisie et « Interrompre »
restent à l'écran, une question ouverte comprise. Un clic sur le modèle liste ceux pour lesquels pi a des identifiants, un clic
sur le niveau ceux que prend le modèle : le choix part tel que pi l'a listé, et la ligne se met à
jour quand pi a répondu. Pi ne signale pas de lui-même un changement de modèle : le serveur lui
redemande son état à l'ouverture d'un fil, à la fin de chaque exécution et de chaque compactage,
et après chaque choix ; ce que pi n'a pas répondu est écrit dans le terminal du serveur. La page ne
reçoit d'un modèle que son fournisseur, son identifiant, son nom et s'il raisonne : jamais son
adresse ni ses en-têtes, qui peuvent porter une clé. « Compacter… » ouvre un panneau qui dit ce que
fait le compactage (pi résume la conversation pour libérer du contexte, et le modèle ne voit plus
que ce résumé à la place des messages anciens) et qu'il interrompt l'exécution en cours, avec des
consignes facultatives pour le résumé (2000 caractères au plus) : il est refusé pendant une
exécution ou quand une question attend, avec sa raison, et la page attend sa fin jusqu'à dix
minutes. Une barre oblique au début des consignes ne lance aucune commande : ce texte va au résumé.

La liste de tâches de l'agent (l'outil `todo`) s'affiche dans le panneau « Tâches » de l'atelier,
avec une règle d'avancement, et non parmi les autres états des extensions ; elle y reste pendant
qu'une question attend, puisque la question est ailleurs, sous le fil. La carte d'un appel `agent` porte une ligne par agent lancé : son nom, son type, l'état de
son exécution et, tant qu'il travaille, ce qu'il a fait en dernier, ou son erreur ; seize au plus,
les autres comptés. Un agent laissé en arrière-plan le dit : son rapport arrive plus tard, comme un
message à part (« Rapport d'un agent en arrière-plan »), et un message d'équipe sous « Message d'un
agent ». La page n'arrête aucun agent.

Une image se colle ou se dépose sur la zone de saisie, quatre au plus par message ; un fichier ou
un lien déposé ailleurs sur la page est refusé (le navigateur l'ouvrirait à la place de la page, qui
perdrait sa clé). Un lien déposé sur la zone de saisie est refusé et la page le dit (« Un lien déposé
ne s’ajoute pas au message : collez son adresse. »). La page lit l'image dans le navigateur, la
dessine à 2000 pixels au plus sur son grand côté, et l'encode en PNG, ou en JPEG (sur fond blanc)
quand le PNG dépasse sa part d'un message ; au besoin elle la réduit encore, et la refuse si elle
reste trop lourde. L'aperçu est ce dessin même : la page ne charge aucune image. Un message ne part
pas sans texte, ni pendant qu'une image se prépare. Le serveur vérifie chaque image (PNG ou JPEG,
ses premiers octets, 3 Mio de base64 pour un message) avant de la transmettre à pi, et ne garde ni
ne renvoie à la page les données d'aucune image : dans la conversation, une image est dite par sa
taille (« Image de N Kio, non affichée »).

Le panneau dit, en mots à côté du nom de chaque session vivante (celle qu'un fil tient), ce
qu'elle attend de toi : « question en attente », « en cours », « fini, non vu » (une exécution s'est
achevée alors qu'aucune page n'affichait ce fil ; ouvrir le fil efface la marque, même après une page
rechargée, puisque c'est le serveur qui la garde), « arrêté », avec le code ou le signal de son
processus, ou « ouvert » pour un fil au repos. La couleur n'est qu'un second signe. Ces états viennent
de ce que le serveur sait du fil (une question en attente, une exécution en cours, la fin de son
processus), jamais du texte du modèle ; la page les suit pour tous les fils de tous les dossiers sur
une seule connexion au serveur, quel que soit leur nombre, et huit pages au plus peuvent les suivre
à la fois.
Dans les réglages, l'onglet « Notifications » porte le bouton « Activer les notifications », qui
demande au navigateur s'il laisse la page notifier : seulement quand tu
cliques, jamais à l'ouverture de la page, et le bouton dit ensuite sa réponse. Une fois permis, le
navigateur affiche une notification quand un fil que la page n'affiche pas (un autre fil est
sélectionné, ou l'onglet est caché) pose une question, termine une exécution ou voit son processus
s'arrêter pendant l'une d'elles : son titre est « sepia · Fil N · » suivi du nom du dossier, ou de
« un dossier » quand ce nom dépasse 80 caractères ou contient un caractère qui ne s'affiche pas tel
quel, son texte une phrase fixe (« Une question attend votre réponse. », « L’exécution est
terminée. », « Le processus du fil s’est arrêté. ») ; elle ne reprend rien de ce qu'écrit le modèle,
et rien n'est notifié pour le fil affiché dans un onglet visible. Un onglet caché qui affiche un fil
compte comme l'affichant : sa fin d'exécution n'y laisse pas la marque « fini, non vu », mais la
notification la signale. Le titre de l'onglet ne change pas.

Dans les réglages, l'onglet « Apparence » porte trois boutons qui choisissent le thème : « Système » suit le réglage
clair ou sombre du système (c'est le choix par défaut), « Clair » et « Sombre » s'y tiennent quel
que soit ce réglage. Le navigateur garde ce choix un an, dans un cookie `sepia-theme` de
l'adresse 127.0.0.1, le même pour tous ses ports : la page s'ouvre ensuite dans ce thème, rechargée
comme au démarrage suivant de l'interface, même sur un autre port (sans `--port`, le système en
choisit un à chaque démarrage). Un onglet qui revient à l'écran prend le thème choisi entre-temps
dans un autre. Le choix de langue est gardé dans un cookie distinct de même portée. Ces préférences ne sont pas secrètes
(la clé de la page reste en mémoire) : le serveur ne lit pas ce cookie, et toute page servie sur
127.0.0.1 peut le lire ou l'écrire ; une valeur autre que les trois est lue comme « Système ». Un
navigateur qui refuse les cookies à la page la laisse en « Système » ; un thème choisi alors
s'applique à la page ouverte, et la page dit qu'il n'est pas gardé. Les deux palettes, papier ivoire
et or doux en clair, anthracite chaud et ambre doux en sombre, gardent pour chaque texte un
contraste d'au moins 4,5:1 sur chacun de ses fonds, bouton survolé ou pressé et fil affiché compris,
et pour le bord d'un champ de saisie 3:1 (le niveau AA des règles d'accessibilité WCAG). La réponse
en cours d'écriture se distingue par une bordure en pointillés, sans être pâlie.

### Les réglages

La roue au pied du panneau (en bas de la colonne d'icônes dans une fenêtre moyenne), ou Ctrl+, de
partout dans la page, ouvre les réglages par-dessus la page. Leurs onglets sont en colonne :
« Apparence » (le thème, ci-dessus), « Langue » (« Système », « English », « Français » : la page
parle aussitôt la langue choisie, sans être rechargée, et le choix est gardé comme le thème),
« Notifications » (dans un navigateur seulement : dans la fenêtre de l'application, c'est elle qui
notifie), « Fournisseurs et modèles » (fournisseurs, imports, profils et autorisations des agents), « Exécution de l’agent » (limites, outils et conversation), « Raccourcis clavier » (chaque raccourci que la page entend, et ce qu'il fait) et « À
propos » (les versions de sepia et de pi, la licence MIT, et où lire les mentions des œuvres que sepia
embarque : `/usr/share/doc/sepia-code/copyright` une fois le paquet installé). Les flèches ↑ ↓, Début et Fin passent d'un onglet
à l'autre, Tab fait le tour de leurs boutons sans en sortir ; Échap, « Fermer » ou un clic à côté les
ferment, et le focus revient où il était. Tant qu'ils sont ouverts, la page derrière eux ne prend ni
clic ni focus, et aucune de ses touches n'y agit ; ce qui arrive entre-temps (une session qui pose
une question, une session ouverte au démarrage) s'y affiche sans les fermer.

### La langue des questions et des messages

Le choix de langue change aussi les mots propres à Sepia dans une question ouverte, y compris
ses choix, et les cadres des messages d’agents. Le choix répond toujours à la même question
d’origine. Les contenus de fichiers, commandes, noms, réponses des modèles et textes fournis
par un fournisseur restent tels qu’ils ont été écrits. Le moteur de permissions conserve ses
raisons anglaises pour les outils et les modèles ; leur présentation utilise la langue de la page.

Reconnecter la page conserve la présentation des questions en attente. Les anciens messages
qui ne portent pas cette information gardent leur langue d’origine. Une question très longue
est répartie en pages sans modifier son contenu littéral. Si sa présentation traduite dépasse
la taille permise, la question paginée d’origine reste disponible ; sa seule longueur ne refuse
jamais l’action demandée.

### Une interface pour tous les dossiers

Une seule interface sert tous tes dossiers : chaque fil travaille dans le dossier de sa session,
avec son propre processus pi, démarré dans ce dossier et qui sait pour quel dossier le serveur l'a
lancé. Une interface tourne par dossier d'agent, donc une par utilisateur tant que
`PI_CODING_AGENT_DIR` ne nomme pas un autre dossier : le serveur tient, tant qu'il vit, un socket
`server` dans `<dossier d'agent>/sepia/holds/`, un dossier à toi seul (0700) où un autre utilisateur
ne peut rien créer ; celui qu'un serveur tué a laissé est repris au démarrage suivant. Un deuxième serveur pour le
même dossier d'agent, par quelque chemin qu'il le nomme, ne démarre pas (statut 1) : « Une interface
sepia tourne déjà pour ce dossier d’agent (…) : une seule par dossier d’agent. Ajoutez-y ce dossier depuis
sa page (« Dossier » → tapez <dossier>), ou quittez-la d’abord. » Avec le binaire, un deuxième
`sepia self gui` lancé avec le même `XDG_RUNTIME_DIR` est refusé plus tôt encore, avant de toucher au
store (voir « Avec le binaire autonome »). L'interface tient seize fils au plus, tous dossiers confondus : « Terminez un fil avant
d’en créer un autre (limite : 16). »

Le dossier où démarre le serveur est celui que propose une nouvelle session ; il ne devient un groupe
du panneau qu'à sa première session. Un dossier de départ qui ne peut pas servir (`/`, un dossier du
système, un dossier de sepia) est dit, et la page propose un autre dossier.

### Le panneau des sessions

Le panneau, à gauche, liste ensemble les sessions vivantes, qu'un fil tient (un signe et un mot
disent leur état, voir plus haut), et les sessions enregistrées (ni signe ni mot, l'heure ou la date de
leur dernière modification), de tous les dossiers. De haut en bas :

- « À traiter » : ce qui attend ta réponse, dans tous les dossiers — d'abord les questions, puis les
  fils arrêtés que tu n'as pas vus, puis les exécutions finies non vues ; dans chaque genre, celle qui
  attend depuis le plus longtemps d'abord ; chaque ligne nomme son dossier. Une ligne s'en va quand sa
  cause s'en va : la question répondue, le fil affiché, le fil terminé. Ce qui tourne n'y est que
  compté, avec les noms de ses dossiers (« 2 en cours — sepia, iterion · voir », qui applique le filtre
  « En cours ») ; un appel d'outil en erreur n'y entre jamais (« Erreur suivante », dans la barre du
  fil, le trouve).
- « Épinglées » : les sessions épinglées, qui ne figurent alors que là ; leur groupe le dit (« + 1
  épinglée plus haut »). 64 sessions au plus s'épinglent (« Trop de sessions épinglées (64 au
  plus). »).
- « Dossiers » : un groupe par dossier — les dossiers épinglés d'abord, puis les autres, le plus
  récemment actif d'abord, et « Sans dossier » toujours en dernier. Un groupe montre ses sessions
  vivantes, puis ses cinq sessions enregistrées les plus récentes, puis « Afficher N de plus » ; son
  chemin s'affiche sous son nom quand le nom n'est pas celui du dossier, ou que deux dossiers portent
  le même. Son « + » ouvre une nouvelle session dans ce dossier ; son « … » propose « Renommer… »,
  « Épingler » ou « Désépingler », « Replier » ou « Déplier », et « Retirer de la liste ». Un nom fait
  80 caractères au plus, sans caractère de contrôle ; un nom vide rend celui du dossier. Un groupe
  replié dit ce qui y compte encore (« 1 question », « 1 arrêtée », « 1 finie, non vue », « 1 en
  cours »). Un groupe vide dit « Aucune session dans ce dossier. », avec « Nouvelle session ici ».
  « Retirer de la liste » ne supprime rien : les sessions du dossier restent sur disque, et ajouter le
  dossier de nouveau les retrouve ; c'est refusé tant qu'une session de ce dossier est ouverte dans un
  fil (« Une session de ce dossier est ouverte : terminez-la avant de retirer le dossier. »). « Sans
  dossier » ne se renomme ni ne se retire, mais s'épingle et se replie. Un dossier qui n'est plus à
  son chemin, ou dont le chemin mène maintenant ailleurs par un lien, le dit, et une nouvelle session y
  est refusée : retire-le de la liste et ajoute-le de nouveau.
- Le « … » d'une session propose « Ouvrir », « Épingler » ou « Désépingler », « Renommer… » et, pour une
  session enregistrée de « Sans dossier », « Supprimer… » (voir « Sans dossier » plus bas).

Le nom, l'épinglage et le repli d'un dossier, et les sessions épinglées, sont gardés par le serveur :
une autre page, ou la page rechargée, les voit tels quels.

« Chronologique », à côté de « Par dossier », liste toutes les sessions sous le jour de leur dernière
modification — « Aujourd’hui », « Hier », « Cette semaine », « Plus tôt » —, chacune avec le nom de
son dossier.

« Filtre » montre quatre pastilles, chacune avec son compte : « Une question attend », « En cours »,
« Fini, non vu », « Arrêté ». Plusieurs pastilles s'ajoutent les unes aux autres : une session reste
quand elle est de l'une d'elles. Le filtre ne garde que des sessions vivantes et ne s'applique pas à
« À traiter » ; une ligne dit ce qu'il cache, « Filtre : En cours · 3 dossiers sans session de ce
filtre · Effacer ».

Le champ « Rechercher partout… » (Ctrl+K, 200 caractères au plus) cherche, sans tenir compte de la
casse, dans les titres des sessions de tous les dossiers — 500 fichiers au plus par dossier et 2 000
en tout, les plus récents d'abord — et dans les noms des dossiers : un dossier dont le nom contient
la recherche montre ses cinq premières sessions. Les résultats restent groupés par dossier, le
passage trouvé souligné, et l'en-tête dit ce qui a été cherché : « 4 sessions dans 3 dossiers, sur
les titres et les noms de dossiers · 2 000 cherchées, 340 non cherchées ». Entrée ouvre le premier
résultat de ce qui est tapé, la réponse du serveur attendue d'abord si elle n'est pas encore là ; si le
texte change pendant ce temps, Entrée n'ouvre rien. ↓ descend dans la liste.

Le titre d'une session est le nom qu'on lui a donné, sinon son premier message, 200 caractères au plus.
La vue d'ensemble lit au plus cinq sessions par dossier (et ses sessions épinglées), 400 débuts de
fichiers en tout, 50 000 entrées des dossiers de sessions, et deux secondes : un groupe qu'elle n'a pas
lu le dit (« Ce dossier n’a pas été lu cette fois : le serveur a lu ce que son temps permettait. La
liste se relit d’elle-même : à la fin d’un fil, au changement d’un dossier, à une recherche. »),
et « Afficher N de plus » lit un dossier seul, jusqu'à 200 sessions. La liste se relit d'elle-même
(voir « Sessions enregistrées »).

### Une nouvelle session, et son dossier

À l'ouverture de la page (la première fois qu'elle reçoit sa clé, pas à une reconnexion), une fois les
dossiers et les fils connus, la page s'ouvre sur un brouillon de nouvelle session, dans le dossier
pour lequel l'interface a été lancée, sinon dans le dernier dossier utilisé, sinon dans « Sans
dossier » ; Ctrl+O en change. Ce qui a déjà été choisi l'emporte : une session ouverte dans le panneau
ou par la recherche pendant le démarrage, ou, dans la fenêtre de l'application, une notification
cliquée. Si une session de « À traiter » attend ta réponse à une question, la page s'ouvre sur elle
plutôt que sur un brouillon, pour que la question se voie. Le brouillon de l'ouverture ne prend pas
le focus à une recherche tapée entre-temps, ni aux réglages s'ils sont ouverts. Au tout premier
démarrage, le panneau dit à côté de ce brouillon ce qu'est le dossier d'une session.

« Nouvelle session » (Alt+N) ouvre un brouillon dans le dossier de la session affichée, ou dans celui
dont tu as pressé le « + », même quand la page ne le connaît pas encore (le groupe « Dossier inconnu » :
la ligne sous le titre dit alors « Travaillera dans un dossier que la page ne connaît pas encore : le
serveur le vérifie à l’envoi. ») ; sans session affichée, dans le dossier où le serveur a démarré tant qu'il
n'est pas encore un groupe, sinon dans le dernier dossier utilisé, sinon dans « Sans dossier ». La
ligne « Nouvelle session — brouillon, pas encore envoyée » se met en tête de son groupe, le titre de la
barre dit « <dossier> › Nouvelle session », et la ligne en dessous « Travaillera dans ~/… » ou
« Travaillera dans un dossier privé, créé à l’envoi ». Rien n'est créé sur le serveur avant le
premier envoi : c'est lui qui crée le fil, dans le dossier choisi, puis envoie le message et ses
images. Pendant que le fil se crée, la ligne sous la zone de saisie dit « La session se crée : le
message part dès qu’elle existe. », et un autre envoi du même brouillon est refusé avec ce même texte :
Entrée ou « Envoyer » de nouveau ne crée pas un second fil. Dans un fil aussi, un message n'est envoyé
qu'une fois tant que pi ne l'a pas pris (« Un envoi est en cours dans ce fil : attendez qu’il soit
parti. »). Une nouvelle session ouverte pendant ce temps est un autre brouillon, qui part tout de suite.

Une fois le message pris par pi, son texte quitte la zone de saisie — sauf si vous l'avez modifié
entre-temps : la ligne dit alors « Message parti. Le champ a changé pendant l’envoi : son texte est
resté tel quel. » —, et les images envoyées la quittent. Un envoi refusé (« Pas envoyé : … ») laisse
tout en place. Un envoi resté sans réponse (« Peut-être parti : … ») aussi : regardez la conversation ;
renvoyer ce même texte ne l'écrit pas une seconde fois, le serveur reconnaît l'envoi. Au-delà de
10 s, la ligne dit depuis combien de temps l'envoi attend ; la page cesse d'attendre au-delà de 90 s
pour créer le fil et de 75 s pour le message (le temps ne court pas pendant qu'une question du fil
attend votre réponse).

Ce que vous ne retrouveriez pas autrement s'affiche au-dessus de la zone de saisie, dans « Envois en
suspens » : le message d'un fil dont l'envoi tarde ou n'a pas abouti (« Ouvrir »), un brouillon de
nouvelle session qui part encore, n'a pas pu créer son fil ou a été mis de côté (« Reprendre » le
rouvre et met de côté le brouillon qu'il remplace : rien n'est effacé), ce que vous aviez écrit dans un
fil terminé ailleurs ou par « Terminer » (à copier, ses images visibles, jamais envoyé). « Copier »
copie le texte ; « Retirer », une fois l'envoi fini, l'ôte de la liste (le message d'un fil reste dans
son fil). Huit envois en suspens au plus : au-delà, un envoi est refusé en disant pourquoi, et rien
n'est jamais retiré à votre place. La liste vit avec la page : la recharger la perd, comme les
brouillons.

Le bouton « Dossier : … », au début de la rangée sous la zone de saisie, ouvre le choix du dossier
(Ctrl+O, ou Alt+O si le navigateur garde Ctrl+O) : un champ « Filtrer, ou taper un chemin : ~/… »,
« Récents » (les dossiers ajoutés, le dernier utilisé d'abord, celui qui est choisi coché),
« Choisir un dossier… », qui donne le focus au champ (une page ne peut pas ouvrir le sélecteur de
dossiers du système), et « Sans dossier — un dossier privé, créé pour cette session ». Il le rappelle :
« Une session reste dans le dossier où elle commence : pi la reprend toujours là. » Un texte qui ne
commence ni par `/` ni par `~` filtre les dossiers connus, par leur nom ou leur chemin, et Entrée
prend le premier. Un chemin qui commence par `/` ou `~` est vérifié par le serveur à Entrée : un
chemin absolu, ou `~` et `~/…` pour ton dossier personnel (`~nom` est refusé), de 4 096 octets au plus,
sans caractère de contrôle, d'un dossier qui existe et que tu peux lire et traverser. Le serveur le
rend réel (les liens suivis) et garde ce chemin réel ; la page ne reçoit que lui et son nom, et le
serveur ne liste jamais le contenu d'un dossier. Sont refusés, avec la raison :

- « Chemin invalide : donnez un chemin absolu, qui commence par / ou ~. » ;
- « Chemin trop long (4 096 octets au plus). » ;
- « Ce chemin n’existe pas. », « Ce chemin n’est pas un dossier. », « Ce dossier ne vous est pas
  lisible. » ;
- « Ce dossier est un dossier interne de sepia : il ne peut pas servir de dossier de session. » : le
  dossier d'agent et le dossier de données de sepia (`${XDG_DATA_HOME:-~/.local/share}/sepia`, qui
  tient ses magasins, les dossiers privés et, pour le binaire, le dossier d'agent), ce qu'ils
  contiennent, et tout dossier qui contient l'un d'eux (`~/.local`, `~/.local/share`, `~/.pi`…), ton
  dossier personnel excepté, qui est demandé ;
- « Ce dossier est trop large pour une session : choisissez le dossier d’un projet. » : `/`, `/bin`,
  `/boot`, `/dev`, `/etc`, `/lib…`, `/proc`, `/run`, `/sbin`, `/sys`, `/usr`, `/usr/bin`, `/usr/sbin`,
  `/usr/lib…`, `/var`, et tout dossier qui contient ton dossier personnel (`/home`…).

Ton dossier personnel ne sert qu'une fois confirmé : la page pose la question qui montre son chemin
entier, « Ouvrir une session dans tout votre dossier personnel (/home/…) ? », avec « Oui, commencer
ici » et « Non ». Elle la pose aussi quand le dossier personnel arrive autrement : pour une
proposition et pour les anciens dossiers, dans leur bande ou leur carte, avec « Oui, ajouter » et
« Non » ; pour le dossier où le serveur a démarré, au premier envoi du brouillon, dans le choix du
dossier, qui s'ouvre sur la question — « Oui, commencer ici », puis envoie de nouveau. Un chemin tapé
dont le serveur connaît déjà le dossier devient ce dossier, avec le nom que le serveur en donne. Un chemin tapé devient un groupe du panneau
quand le fil de sa première session est accepté, une seule fois même si deux pages l'ajoutent
ensemble. Le dossier ajouté est celui qui a été vérifié, par son chemin réel : si un lien a pris sa
place entre-temps, il n'est pas ajouté (« Ce dossier n’existe plus là, ou son chemin mène maintenant
ailleurs (un lien) : … »), qu'il vienne d'un chemin tapé, d'une proposition ou d'un ancien dossier.

Une fois le fil créé, le bouton disparaît : une session reste dans le dossier où elle commence, pi la
reprend toujours là, et repartir d'un message reste dans ce dossier. Il n'y a pas de moyen de déplacer
une session.

Au premier lancement (aucun dossier ajouté, rien de proposé, aucune session), le panneau dit « Pas
encore de session. », ce qu'est le dossier d'une session, ce que fait « Sans dossier », ce que
rassemble « À traiter », et les touches ; le bouton « Dossier » est alors marqué d'un bord de
couleur, pour qu'on le voie avant le premier envoi.

### « Sans dossier »

Une session « Sans dossier » travaille dans un dossier privé que le serveur crée pour elle à son
premier envoi, sous `${XDG_DATA_HOME:-~/.local/share}/sepia/gui-private/<identifiant>/` : mode 0700, un
nom tiré au hasard, jamais donné par la page, que l'interface tourne depuis le binaire ou depuis le
dépôt. Ses sessions sont enregistrées sous `<dossier d'agent>/sepia/gui-sessions/private/`. L'agent y
travaille comme dans tout dossier, avec les mêmes outils, le même mode et les mêmes règles : c'est
l'espace de travail de la session (en `acceptEdits`, il y écrit sans demander). Un fil refusé avant
d'avoir démarré rend son dossier privé, encore vide ; rouvrir une session dont le dossier privé a
disparu le recrée, vide, sous le même nom ; repartir d'un message reste dans le même dossier privé :
la session d'avant et celle qui en repart travaillent alors dans un seul dossier.

« Supprimer… », dans le « … » d'une session enregistrée de « Sans dossier » (jamais d'une session d'un
dossier ajouté, que l'interface ne supprime pas), demande d'abord au serveur ce que la suppression
emporte, puis : « Supprimer cette session et son dossier privé ? Les fichiers que l’agent y a écrits
(N fichiers, taille) partent avec. Cette action ne s’annule pas. », avec « Supprimer » et « Garder »,
le focus sur « Garder ». La confirmation s'en va dès que la ligne de la session enregistrée n'est plus
affichée (la session ouverte dans un fil, filtrée, repliée) : « Supprimer… » de nouveau compte de
nouveau. Quand le dossier privé reste, parce qu'un fil ou une autre session y travaille, la
confirmation le dit : « Supprimer cette session ? Son dossier privé reste : un fil ou une autre session
y travaille. Cette action ne s’annule pas. » Une fois la session supprimée, le panneau dit ce qui est
parti : « Session supprimée, avec son dossier privé (N fichiers, taille). », ou « Session supprimée.
Son dossier privé reste : un fil ou une autre session y travaille. » ; Échap hors de la zone de
saisie, ou une autre suppression demandée, efface cette ligne. Le compte s'arrête à 10 000 entrées et 64 niveaux de dossiers, et dit alors
« au moins ». C'est refusé tant qu'un fil tient la session, ou qu'un fil repart d'un message (« Cette
session est ouverte dans un fil : terminez-le avant de la supprimer. »), et tant qu'une autre
interface la tient. Si ce que la confirmation annonçait n'est plus vrai au moment de supprimer (une
autre session qui nommait le dossier privé a été supprimée entre-temps, depuis un autre onglet, ou le
fil qui y travaillait s'est terminé), rien n'est supprimé : la confirmation le dit (« Ce que cette
suppression emporte a changé depuis sa confirmation (son dossier privé reste, ou part avec elle) :
rien n’a été supprimé. »), compte de nouveau et se redessine. Pendant qu'une session est supprimée,
l'ouvrir, la compter ou la supprimer de nouveau répond « Cette session est en cours de suppression. »

Le dossier privé part avec la dernière session qui y travaille : tant qu'un fil travaille dedans, ou
qu'une autre session enregistrée le nomme (celle qui repart d'un message travaille dans le dossier de
celle d'avant), seule la session est supprimée et le dossier reste, avec ce qu'il tient. Une session dont le début ne peut pas être lu compte comme une
qui le nomme, et plus de 10 000 sessions « Sans dossier » aussi : le dossier reste.

Le serveur retire d'abord le dossier privé, puis le fichier de la session, et son épinglage ; si
l'épinglage ne peut pas être écrit, la suppression est faite quand même, et le panneau le dit jusqu'à
la prochaine écriture réussie. Un lien dans le dossier est retiré comme lien, jamais suivi ; un point
de montage dans le dossier, un dossier remplacé par un lien pendant la suppression, une entrée qui ne
peut être ni ouverte ni retirée, plus de 64 niveaux de dossiers, plus de 1 000 000 d'entrées, ou
l'arrêt de l'interface, arrêtent la suppression, qui dit ce qui reste (« La suppression s’est arrêtée
(…) : … ») : la session reste alors listée, et peut être supprimée de nouveau ; un dossier de plus de
64 niveaux ne se supprime pas depuis l'interface (il s'arrête au même endroit à chaque fois). Le
serveur continue de répondre pendant la mesure et la suppression : il lit chaque dossier quelques
entrées à la fois, jamais en entier. Rien hors du dossier privé et du fichier de la session n'est
atteint.

### Dossiers proposés, anciens dossiers

L'action « Ouvrir dans le navigateur » du raccourci, pendant que l'interface tourne, lui passe le
dossier choisi (voir « Le paquet Debian »), comme un `sepia-desktop` lancé avec des dossiers (voir
« L'application de bureau ») : la page le propose dans une bande au-dessus du panneau, « Un programme
de votre compte (le raccourci, ou un autre) propose le dossier ~/… — », avec « Ajouter » et « Ignorer »,
et ne l'ajoute qu'à ton clic. Le clic est nécessaire : ce qui tient l'interface (le lanceur du
navigateur ou l'application de bureau) sait quel utilisateur se connecte à lui, pas quel programme, et ne distingue donc pas ton sélecteur de dossiers d'un autre programme de ton
compte, un agent compris ; un dossier qui entrerait seul dans la liste pourrait venir de lui. Le
serveur vérifie le dossier proposé comme un chemin tapé, ne propose ni un dossier déjà ajouté ni celui
où il a démarré, garde huit propositions au plus (la plus ancienne part au-delà), et seulement en
mémoire : elles ne survivent pas à son arrêt.

Les versions précédentes de l'interface gardaient les sessions de chaque dossier de projet sous
`<dossier d'agent>/sepia/gui-sessions/<empreinte du dossier>`, où elles restent. Tant que tu n'as pas
répondu, chaque démarrage les cherche une fois (256 entrées au plus) : un dossier dont la session la
plus récente nomme un dossier qui existe encore, n'est pas encore ajouté et peut servir est proposé
dans une carte, « Des sessions d’anciens dossiers ont été retrouvées », chacun avec son nombre de
sessions et « Ajouter », puis « Tout ajouter » et « Ignorer ». Rien n'est ajouté sans ton clic :
l'en-tête d'une session est un fichier qu'un agent a pu écrire. La carte revient au démarrage suivant
jusqu'à « Tout ajouter » ou « Ignorer » ; un dossier ignoré garde ses sessions sur disque, et l'ajouter
plus tard en tapant son chemin les retrouve.

### Les touches du panneau

Le panneau entend ses touches avant le reste de la page, et une touche qu'il prend ne va pas plus
loin :

| Touche | Effet |
|---|---|
| Ctrl+, | les réglages |
| Alt+N | une nouvelle session (le navigateur garde Ctrl+N pour ses fenêtres) |
| Ctrl+K | la recherche dans tous les dossiers ; Entrée y ouvre le premier résultat |
| Alt+Maj+↓, Alt+Maj+↑ | la session suivante ou précédente de « À traiter », en boucle |
| F2 | renommer le dossier ou la session qui a le focus dans le panneau |
| Maj+F10, touche Menu | le « … » du dossier ou de la session qui a le focus dans le panneau |
| Ctrl+O, Alt+O | le choix du dossier d'un brouillon |
| Échap | ferme le choix du dossier ; hors de la zone de saisie, ferme un menu, un renommage ou une confirmation du panneau ; dans la recherche, l'efface, ou, déjà vide, rend la main à la zone de saisie ; il n'interrompt alors rien |
| ↑ ↓ Début Fin | dans le panneau ou dans « À traiter », d'une ligne à l'autre ; → et ← déplient et replient un dossier, ← sur une session remonte à son dossier, Entrée ouvre |

Ctrl+, ouvre les réglages de partout dans la page, zone de saisie comprise. Tant qu'ils sont ouverts,
aucune touche de la page n'agit derrière eux : Ctrl+K, Ctrl+O, Alt+N, Alt+Maj+↓, F2… ne font rien,
Échap les ferme sans rien interrompre, et dans la fenêtre de l'application Ctrl+Q quitte toujours.

Dans la zone de saisie, Échap interrompt l'exécution comme avant, quand ni le choix du dossier ni une
question ne sont ouverts.

Alt+N et Alt+O sont pris quand la touche donne la lettre n ou o, ou ne donne aucun caractère : un
caractère qu'Alt (Option sur un Mac) écrit avec ces touches, comme « ~ » ou « œ », reste du texte. Sur
une disposition qui ne donne pas ces lettres (cyrillique, par exemple), Alt+N et Alt+O ne sont pas
pris : le bouton « Nouvelle session » et Ctrl+O restent.

Ctrl+K et Ctrl+O sont pris par la lettre que donne la touche, ou par la place de la touche quand elle
ne donne aucun caractère ASCII (une disposition cyrillique ou grecque) : une touche qui donne une autre
lettre ou un signe ASCII reste cette lettre ou ce signe, où qu'elle soit (sur un clavier Dvorak, la
touche à la place du K donne « t », et Ctrl avec elle n'est pas Ctrl+K).

### Ce que l'interface garde, et où

- `<dossier d'agent>/sepia/gui-folders.json` (0600) : les dossiers ajoutés, leur nom, leur épinglage,
  leur repli, l'heure de leur dernière activité et de leur dernier usage, les sessions épinglées (par
  le nom de leur fichier), et si la carte des anciens dossiers a eu sa réponse. Il n'est écrit qu'au
  premier changement, d'un bloc (un brouillon écrit en entier puis renommé), les heures d'activité au
  plus cinq secondes après. Un fichier qui n'est pas du JSON, ou pas de ce format, est mis de côté sous
  `gui-folders.json.illisible-<heure>` et la liste repart de zéro ; un fichier qui ne peut pas être lu
  (un lien, un tube, plus de 3 Mio, tenu par un autre programme) est laissé tel quel, et rien n'y est
  écrit tant que l'interface tourne ; un fichier d'une version plus récente de sepia est lu, jamais
  écrit. Chaque fois, la page le dit en tête du panneau.
- `<dossier d'agent>/sepia/holds/` (0700) : les sockets que tiennent l'interface de ce dossier
  d'agent (`server`) et chaque fil (`session-…`), le temps qu'ils vivent. Un dossier ouvert à
  d'autres que toi, un lien à sa place ou un fichier à la place d'un socket empêche le démarrage ou
  l'ouverture : retire-le, l'interface le refait.
- `<dossier d'agent>/sepia/gui-sessions/` : les sessions de chaque dossier, et celles de « Sans
  dossier » sous `private/` ; `${XDG_DATA_HOME:-~/.local/share}/sepia/gui-private/` : les dossiers
  privés.
- En mémoire seulement : le dossier de départ tant qu'il n'est pas un groupe, et les propositions.

Aucune ligne de shell ni aucun outil d'un agent qui nomme `gui-folders.json`, ses brouillons
(`gui-folders.json.*`) ou ce que tient `holds/` ne l'écrit, dans aucun mode, `bypass` compris : des
règles intégrées le refusent pour le dossier d'agent de la session, par son chemin, et pour tout autre
dossier d'agent, par le nom (`/**/sepia/gui-folders.json`, `/**/sepia/holds/**`). Un agent peut les
lire. Seule la page, par tes clics, change la liste des dossiers. Ces règles jugent ce qu'une ligne
nomme : en `bypass`, un programme qui y écrit sans nommer ces chemins passe (`find <dossier
d'agent>/sepia -name server -delete`, `tar -C <dossier d'agent>/sepia -xf …`), et un programme que
l'agent lance et qui crée lui-même un socket dans `holds/` n'y est vu dans aucun mode : il empêche
l'interface ou une session de démarrer tant qu'il le tient, comme tout programme à ton nom.

### Sessions enregistrées

Pi enregistre la session de chaque fil dans un dossier que le serveur choisit pour le dossier de la
session : `<dossier d'agent>/sepia/gui-sessions/<empreinte du chemin réel du dossier>`, ou
`gui-sessions/private` pour « Sans dossier » (le dossier d'agent est `~/.pi/agent`, ou celui que nomme
`PI_CODING_AGENT_DIR`, lu comme pi le lit : `~` au début, une adresse `file://` ; le serveur le prend
une fois, à son démarrage, par son chemin réel, et le donne tel quel à chaque fil, quel que soit son
dossier). Le serveur crée un dossier de sessions à sa première utilisation, chaque dossier du chemin
qui manque sous le dossier d'agent en mode 0700 : les transcriptions ne sont lisibles que par toi. Il
refuse de démarrer, ou de se servir de ce dossier, si l'un d'eux est un lien, un fichier ou
appartient à un autre utilisateur. Il le donne à chaque fil (`--session-dir`, avec le fichier de sa
session) : le réglage `sessionDir` du projet et la variable `PI_CODING_AGENT_SESSION_DIR` n'y changent
rien, et le serveur ne lit aucun autre dossier. Les transcriptions y sont entières, images collées
comprises : pi les enregistre telles qu'il les a reçues.

Dans le panneau, les sessions enregistrées d'un dossier viennent la plus récemment modifiée d'abord,
chacune par le nom qu'on lui a donné ou, à défaut, par son premier message, avec l'heure ou la date de
sa dernière modification. Sous un groupe, le panneau dit combien de fichiers il n'a pas lus (plus
anciens, ou au-delà du temps d'une lecture), combien il a écartés (un lien, un tube, un dossier, un nom
qui n'est pas du texte, un fichier qui n'est pas une session, la session d'un autre dossier), et
combien d'entrées du dossier il n'a pas examinées : il en regarde 10 000 au plus, dans l'ordre que donne
le dossier, récentes ou non. Pour un titre, le serveur lit le début de chaque fichier (32 Kio) et,
pour un nom donné plus tard, sa fin : 1 Mio par fichier tant que la liste a lu moins de 64 Mio de fins
de fichiers, 8 Kio au-delà. Un nom donné entre les deux n'est pas vu : le panneau dit combien de
sessions longues ont un titre peut-être pas à jour. Le serveur n'attend jamais un fichier qu'un autre
programme tient (un tel fichier est écarté). La liste se relit à chaque recherche, quand un fil se
termine, quand la liste des dossiers change, à la reconnexion de la page, et après une session
ouverte, renommée, reprise d'un message, épinglée ou supprimée, une proposition ou la carte des
anciens dossiers répondues.

Un clic ouvre la session dans un fil à elle, dans le dossier de la session, ou sélectionne le fil qui
la tient : une session ne s'ouvre que dans un fil vivant à la fois, deux pages qui l'ouvrent ensemble
comprises (« Cette session est déjà ouverte dans un fil de cette interface : une session ne s’ouvre
que dans un fil à la fois. »), et un autre programme aussi (« Un autre programme tient cette session
(une autre interface sepia de ce dossier d’agent) : une session ne s’ouvre que dans un fil à la
fois. ») : le fil tient le fichier jusqu'à la fin de
son processus pi, au moyen d'un socket de `<dossier d'agent>/sepia/holds/`, à toi seul ; celui
qu'un serveur tué a laissé est repris par le suivant. La page désigne la session par un identifiant que
le serveur lui a donné, jamais par un chemin. Le serveur refuse une session enregistrée pour un autre
dossier que celui de son groupe (pi la ferait tourner dans ce dossier), la session d'un dossier qui
n'est plus à son chemin, un fichier qui n'est pas une session, une
session de plus de 256 Mio (pi la lit entière), un fichier qu'un autre programme tient en ce moment
(réessaie), et toute ouverture pendant qu'un fil repart d'un message. Il vérifie ensuite que pi tient
bien la session demandée et que le fichier est toujours celui qu'il a regardé (le même fichier, dont
l'en-tête donne la même session et ce dossier : pi le relit par son nom), et arrête le fil sinon. Le
processus pi de chaque fil sait en plus pour quel dossier le serveur l'a lancé : une session qui
tourne dans un autre dossier, parce que l'en-tête de son fichier a changé entre la vérification du
serveur et la lecture de pi, ou au moment d'en repartir, n'exécute rien, et le fil le dit.

Le fil repris affiche la fin de son histoire, lue par le serveur dans le fichier comme pi la lit : les
200 derniers messages de la branche que pi reprend, dans les 8 derniers Mio du fichier, en disant
combien de messages plus anciens il n'affiche pas. La dernière compaction de cette branche y est
marquée là où pi la place, avec son résumé : au-dessus de ce point, le modèle ne voit plus les
messages, seulement ce résumé. Le résumé d'une branche quittée de la conversation est montré aussi,
car le modèle le lit. Un message trop imbriqué pour être transmis est signalé à sa place.

Une session reprise est la conversation du modèle telle que pi la reconstruit à partir du fichier, et
c'est ce que lit le juge du mode auto, comme le reste de la conversation : le résumé de la dernière
compaction et les messages qu'elle garde, les messages qui la suivent, les résumés des branches
quittées, et les messages qu'une extension ajoute sans les afficher (la page, comme le terminal de pi,
ne les montre pas) ; un message dont une extension a remplacé le contenu, le modèle le lit remplacé,
la page tel qu'il a été écrit. Un tour « de l'utilisateur » écrit dans ce fichier pèse comme un tour
tapé : n'ouvre que des sessions dont tu connais l'origine.

Sous la zone de saisie, la ligne d'état dit le nom de la session du fil. Dans le menu « Session », « Renommer… » lui en donne
un (pi l'écrit dans le fichier). « Repartir d'un message… » liste les messages que tu as envoyés dans
cette session, le plus récent d'abord : pi repart de celui que tu choisis dans ce même fil, avec une
nouvelle session qui reprend la conversation jusqu'à ce message, dont le texte revient dans la zone
de saisie ; la session d'avant reste enregistrée, et la page redessine le fil, suivi de ce que la
nouvelle session a dit en démarrant. C'est refusé pendant une exécution ou un compactage (y compris
celui que pi fait avant une exécution), quand une question attend, et tant que des agents lancés en
arrière-plan par le fil peuvent encore travailler (pi les arrêterait) : demande-lui de les arrêter
(`stop_agent`), ou de lister les agents (`list_agents`), qui dit lesquels ont fini, puis recommence.
Un `stop_agent` qui échoue (refusé, coupé, interrompu, ou qui nomme un agent déjà arrêté) n'arrête rien
aux yeux du serveur : un agent que le paquet arrête de lui-même (inactif depuis vingt minutes) compte
jusqu'à ce que `list_agents` le dise arrêté. Quoi que pi réponde, le serveur lui demande ensuite quel
fichier il tient : un départ que pi a fait sans le dire est suivi, et un départ dont la nouvelle
session tournerait dans un autre dossier arrête le fil. La page ne revient pas sur les fichiers que le
modèle a modifiés, n'archive aucune session, et ne supprime que les sessions « Sans dossier »
(voir plus haut).

### Avec le binaire autonome

```bash
sepia self gui              # ou : sepia self gui --port 8080
```

lancé depuis n'importe quel dossier (celui que proposera une nouvelle session), démarre la même
interface depuis le store du binaire, une seule par dossier d'agent. Le
binaire vérifie le store, le garde (`self gc` ne le retire pas tant que le serveur tourne), puis
exécute le Node du store sur le serveur de l'interface. Chaque fil repasse par le binaire, par son
chemin absolu : il vérifie et garde le store à son tour, et reçoit l'environnement que le binaire
donne à pi (les variables de bash et de Node qu'il écarte n'atteignent aucun fil), moins les
variables `SEPIA_*` : un fil démarre toujours hors ligne, `SEPIA_ONLINE` compris. Les fils
partagent le dossier d'agent du binaire, que `PI_CODING_AGENT_DIR` remplace comme pour une session
du terminal. `--pi=system` et `--pi=system-untested` sont refusés avec le statut 2, comme un port
hors de 0 à 65535 ou toute autre option ; sans `--port`, le système choisit un port libre. Le
dépôt ou la racine des données atteints par un lien symbolique conviennent.

- Une interface qui tourne déjà pour ce dossier d'agent : un deuxième `sepia self gui` lancé avec le
  même `XDG_RUNTIME_DIR` sort avec le statut 1 avant de toucher au store, et dit « sepia: une
  interface tourne déjà pour le dossier d'agent <dossier d'agent> (pid N), dans le navigateur, un
  terminal ou l’application de bureau — une seule par dossier d'agent. Ajoutez ce dossier depuis sa
  page : « Dossier » puis tapez <dossier>. Ou quittez-la : Ctrl+C dans son terminal, « Quitter
  sepia », ou fermez la fenêtre de l’application de bureau. » Le verrou est sous
  `$XDG_RUNTIME_DIR/sepia/gui-<empreinte du dossier d'agent>/` (sans `XDG_RUNTIME_DIR`, sous
  `<data root>/run/`) ; il est pris avant le store, gardé par le serveur tant qu'il vit, et
  `sepia self quit` termine aussi une interface lancée ainsi dans un terminal. Lancé avec un autre
  `XDG_RUNTIME_DIR` (ou sans), le deuxième prend un verrou à lui, vérifie et garde le store, puis son
  serveur s'arrête avec le statut 1 sur la garde du serveur (« Une interface sepia tourne déjà pour ce
  dossier d’agent… », voir « Une interface pour tous les dossiers »).
- Un store changé avant le démarrage : `sepia self gui` sort avec le statut 65 et dit que
  l'interface locale ne démarre pas. Un nouveau fil qui trouve le store changé (un fichier
  modifié, retiré ou ajouté) ne démarre pas : la page dit que pi s'est arrêté avant d'avoir
  chargé les permissions, et le terminal du serveur donne la raison du binaire. `sepia self
  gc` retire ce store une fois l'interface arrêtée, et le démarrage suivant l'extrait de nouveau.
- Dans un fil ouvert, un store changé se voit au premier sous-agent : l'outil `agent` répond que
  l'agent n'est pas lancé, le store n'étant plus ce que ce processus a vérifié, et le fil
  continue. La page ne transmet ni rechargement ni nouvelle session ; un fil que pi termine
  quand même avec le statut 127 perd ses questions et ne redémarre pas, la page le dit et le
  terminal du serveur dit pourquoi.
- Déplacer ou remplacer le binaire pendant que l'interface tourne : les fils ouverts continuent,
  un nouveau fil est refusé et la page dit de redémarrer l'interface avec `sepia self gui`.
- Ctrl+C (SIGINT) ou SIGTERM arrête les fils puis le serveur, qui sort avec le statut 130 ou 143 ;
  un fil en train de démarrer ou une commande en cours reçoivent « Le serveur s'arrête. ».
- Un fil dont le pi s'est terminé alors qu'un processus qu'il a laissé tient encore sa sortie
  se termine quand cette sortie reste muette une seconde ; une question écrite après l'arrêt
  d'un fil n'est montrée à personne.
- Modifier le dépôt ne change rien à un store déjà extrait : reconstruis le binaire.

L'interface est un canal de consentement : une page authentifiée répond aux questions de
permission, et rien ne prouve qu'une personne les a lues ; une page compromise pourrait y
répondre. Un programme qui tourne sous ton utilisateur peut prendre le code ou la clé, ou
remplacer des fichiers : le verrou empêche `self gc` de retirer le store pendant que l'interface
tourne, pas qu'on le modifie. Hors du binaire (`node gui/server.ts`), un fil reçoit
l'environnement du serveur, avec SEPIA_LANGUAGE fixé à la langue de la page lors de la création ou de la réouverture du fil. Ce processus garde cette langue jusqu’au démarrage d’un nouvel enfant ; changer la langue de la page traduit aussitôt ses propres textes.

## L'application de bureau

`sepia-desktop` ouvre la même page que l'interface web, dans une fenêtre à elle plutôt que dans un
onglet du navigateur. C'est la même interface : une seule par dossier d'agent, qui sert tous tes
dossiers (voir « Une interface pour tous les dossiers »). L'application en est le superviseur, comme
le lanceur du navigateur (`sepia self launch`) l'est d'une interface ouverte dans le navigateur : elle
démarre le serveur avec le binaire `sepia` installé à côté d'elle, garde sa clé et en donne une à la
page. Aucune adresse à usage unique ne passe par la fenêtre : la page y demande son code à
l'application à chaque chargement, et rien n'entre dans l'historique d'un navigateur. Elle a besoin
de WebKitGTK 4.1 sur la machine, dont le paquet Debian dépend (voir « Le paquet Debian »).

### La langue de la fenêtre

Dans les réglages, « Système », « English » et « Français » choisissent la langue de la page et des
textes propres à Sepia. Le changement s'applique sans rouvrir la fenêtre : les quatre vues locales,
les questions suivantes, le titre « Choisir un dossier » et l'action « Ouvrir » des prochaines
notifications suivent ce choix. Le choix est gardé dans `<data root>/desktop/state.json`, séparément
de celui du navigateur. « Système » utilise la langue du système lue au démarrage ; rouvre
l'application pour prendre un changement de cette langue pendant qu'elle tourne.

Les boutons natifs « Oui », « Non », « OK » et les contrôles du sélecteur de dossiers restent ceux de
GTK, dans la langue du système. Une fenêtre Sepia en français sur un bureau anglais peut donc poser
une question française avec les boutons **Yes** et **No**. Sepia décide d'après les identifiants fixes
que Wails renvoie, jamais d'après le libellé traduit du bouton. Cette limite du backend Linux de
Wails v2.14.0 a été vérifiée dans son code ; changer les textes Sepia ne change pas la locale de GTK.

Les prochains serveurs lancés ou relancés reçoivent la langue résolue dans `SEPIA_LANGUAGE` ; les
processus déjà en cours gardent leur environnement. Pour l'aide et les messages du lanceur,
`SEPIA_LANGUAGE=en`, `fr` ou `system` peut fixer le choix avant démarrage. Une valeur d'environnement
inconnue prend l'anglais ; les réglages de l'interface refusent un choix inconnu. Les erreurs du
système et les lignes du journal du serveur gardent la langue de leur source.

### La démarrer

Lance-la par le raccourci « sepia » que le paquet installe, ou dans un terminal :

```bash
sepia-desktop                    # la fenêtre
sepia-desktop ~/projet ../autre  # la fenêtre, et ces dossiers proposés
```

Chaque dossier nommé (huit au plus ; un chemin relatif se lit depuis le dossier où tu lances la
commande) est proposé dans la page, dans la bande « Un programme de votre compte (le raccourci, ou un
autre) propose le dossier … — », avec « Ajouter » et « Ignorer », et n'est ajouté qu'à ton clic, comme
un dossier que passe le lanceur du navigateur (voir « Dossiers proposés, anciens dossiers ») : le
serveur le vérifie comme un chemin tapé, et le dossier personnel demande toujours sa confirmation.
Un mot qui commence par `-` n'est pas un dossier et n'est pas lu comme tel ; au-delà de huit dossiers,
l'application refuse de s'ouvrir (« sepia-desktop: Plus de 8 dossiers à la fois sont refusés »,
statut 1). Un chemin qui n'est pas un dossier, ou dont le nom n'est pas de l'UTF-8 ou porte un
caractère de contrôle, n'est pas transmis, et l'application le dit sur sa sortie d'erreur :
« sepia-desktop: <chemin> n'est pas un dossier : il n'est pas proposé ». `sepia-desktop --help` (ou
`-h`) affiche son usage et n'ouvre rien ; `--version` n'est pas une option : la fenêtre s'ouvre.

La fenêtre s'ouvre sur « Sepia démarre… » pendant que le serveur démarre, puis la page dit
« Connexion à l’interface locale… » le temps d'échanger son code contre sa clé. La première fois, la
fenêtre fait 1280 × 800 px ; ensuite elle reprend la taille et la place où tu l'as laissée, agrandie
si elle l'était. Le serveur ne démarre dans aucun dossier de projet : une nouvelle session propose le
dossier utilisé en dernier, ou « Sans dossier » s'il n'y en a pas. Il tourne dans ton dossier
personnel ; ce dossier ne compte que pour lire un `PI_CODING_AGENT_DIR` relatif.

### Quand une interface tourne déjà

**Une autre fenêtre de sepia-desktop.** Un deuxième `sepia-desktop`, ou un deuxième clic sur le
raccourci, n'ouvre pas de deuxième fenêtre : il fait revenir la première au premier plan (montrée, et
sortie de son icône), lui passe ses dossiers à proposer, et se termine (statut 0). Un chemin qui n'est
pas un dossier ne lui est pas passé, et le deuxième le dit sur sa sortie d'erreur (« sepia-desktop:
<chemin> n'est pas un dossier : il n'est pas proposé ») ; si la première ne transmet pas un dossier à
son serveur, il le dit aussi (« sepia-desktop: <chemin> n'a pas été transmis à sepia déjà ouvert :
… »). Rien de cela ne lui fait poser la question qui suit, ni arrêter la première.

**Une interface dans le navigateur ou dans un terminal** (lancée par `sepia self launch`, l'action
« Ouvrir dans le navigateur » du raccourci, ou par `sepia self gui`) : la fenêtre s'ouvre sur
« Sepia démarre… », regarde de nouveau (une application de bureau qui venait de démarrer en même temps
répond alors : elle reçoit les dossiers, et celle-ci se ferme sans rien demander), puis demande « Sepia est déjà ouvert dans votre navigateur (ou dans un terminal). Le
fermer et ouvrir Sepia ici ? Ses sessions en cours seront arrêtées ; leurs transcriptions restent. »
Les boutons sont ceux de GTK, dans la langue du système (« Oui » et « Non » en français).

- « Non » : le lanceur qui veille sur l'interface du navigateur rouvre sa dernière adresse à usage
  unique dans le navigateur, avec les dossiers à proposer, et l'application se ferme. Une interface
  lancée dans un terminal n'a pas de lanceur qui veille : rien ne revient au premier plan, et un
  dossier s'y ajoute depuis sa page.
- « Oui » : l'application regarde d'abord de nouveau. Si l'interface s'est arrêtée entre-temps, elle
  prend sa place sans rien arrêter ; si une autre application de bureau s'est ouverte entre-temps,
  elle lui passe ses dossiers et se ferme. Sinon elle lance `sepia self quit`, comme l'action
  « Quitter sepia », et attend jusqu'à 12 s que l'interface se termine, puis démarre la sienne. Les
  fils de l'ancienne interface s'arrêtent ; leurs sessions restent enregistrées et se rouvrent depuis
  le panneau. Un onglet du navigateur reste ouvert sur un serveur arrêté : ferme-le. Ce que dit
  `self quit` part sur la sortie d'erreur de l'application, codes coupés.
- Si l'interface ne s'est pas terminée en 12 s : « L’interface déjà ouverte ne s’est pas arrêtée en
  12 s : sepia ne peut pas s’ouvrir ici. », et l'application se ferme (statut 1). Voir « Limites
  connues » : un serveur bloqué ne répond plus au signal de `self quit`.

**Pendant que la fenêtre tourne :**

- `sepia self gui` dans un terminal est refusé (statut 1) avant de toucher au store, avec le message
  de « Avec le binaire autonome » (« … dans le navigateur, un terminal ou l’application de bureau — une
  seule par dossier d'agent. … ou fermez la fenêtre de l’application de bureau. »).
- `sepia self launch`, l'action « Ouvrir dans le navigateur » du raccourci, ne lance pas de deuxième
  interface : il demande un dossier comme d'habitude, l'application le propose à la page, puis ouvre
  dans le navigateur la dernière adresse à usage unique du même serveur ; un sélecteur annulé ouvre
  seulement la page. La page du navigateur et la fenêtre partagent alors les mêmes fils. Si le
  serveur démarre ou s'est arrêté, l'application attend son adresse 10 s, puis le lanceur dit « une
  interface sepia tourne déjà, et son adresse n'a pas été rouverte : le lanceur de l'interface n'a
  encore aucune adresse à rouvrir ». La page de la fenêtre n'a pas de bouton pour s'ouvrir dans le
  navigateur : c'est l'action du raccourci.
- `sepia self quit`, ou l'action « Quitter sepia », ferme l'application sans rien demander : le
  serveur reçoit SIGTERM, ferme ses fils, et la fenêtre se ferme avec lui. Si aucun serveur ne tourne
  à ce moment (il démarre, ou s'est arrêté et la fenêtre demande s'il faut le relancer), `self quit`
  demande à l'application de quitter, la question ouverte comprise, et dit « terminé : <dossier>
  (son superviseur a quitté) », où le dossier est le dossier d'agent, ou le chemin du verrou tant
  qu'aucun serveur ne l'a écrit.

### Fermer la fenêtre

La croix de la fenêtre et Ctrl+Q ferment l'application, et avec elle l'interface. Si une session
travaille ou attend ta réponse, elle demande d'abord « N session(s) travaillent ou attendent votre
réponse : quitter les arrête. Quitter ? ». Compte comme au travail : un fil qui s'ouvre, une
exécution ou un compactage en cours, des agents lancés en arrière-plan qui peuvent encore travailler,
une question qui attend, un message envoyé auquel pi n'a pas encore répondu. Si l'application ne peut
pas lire cet état en 2 s, elle demande quand même : « L’état des sessions n’a pas pu être lu : quitter
arrête celles qui tournent. Quitter ? ». « Non » garde la fenêtre ouverte. Sans session au travail, ou
pendant que l'interface démarre ou s'est arrêtée, la fenêtre se ferme sans question ; une deuxième
demande de fermeture pendant que la question est ouverte ne fait rien.

Fermer arrête le serveur : il reçoit SIGTERM, ferme ses fils puis s'arrête ; s'il n'a pas fini en
10 s, son groupe de processus est tué. Les sessions restent enregistrées, et une page du navigateur
ouverte sur le même serveur le perd. L'application garde la taille et la place de la fenêtre pour la
prochaine fois. SIGTERM ou SIGINT envoyé à l'application elle-même la ferme de la même façon, sans
question, avec le statut 143 ou 130.

### Quand l'interface s'arrête

Si le serveur s'arrête de lui-même, la fenêtre affiche « L’interface s’est arrêtée. La fenêtre vous
demande s’il faut la relancer. » et demande :

> L’interface s’est arrêtée (statut N).
>
> Dernières lignes de son journal, sans ses codes :
> …
>
> La relancer ?

La raison entre parenthèses est « statut N », « arrêtée par un signal », « avant de donner son
adresse, statut N », ou ce qui a fait échouer le démarrage (par exemple « l'interface n'a donné aucune
adresse en 2m0s : elle est arrêtée »). Les lignes du journal sont ses cinq dernières, prises dans ses
64 derniers Kio, le code de chaque adresse coupé et les caractères invisibles écrits en clair, puis
chacune coupée à 120 caractères tels qu'ils s'affichent (« … » à la fin d'une ligne coupée) : une ligne
de caractères invisibles ne prend pas plus de place qu'une ligne de lettres. Comme dans toute question de l'application, une suite de plus de 80
caractères sans espace (un chemin long) passe à la ligne tous les 80 caractères, pour que la question
et ses boutons tiennent dans l'écran. « Oui » relance l'interface (« Sepia démarre… », puis la page) ; « Non »
ferme l'application. Un dossier proposé pendant ce temps attend, et le serveur suivant le lit.

Un serveur qui s'arrête avec le statut 143 ou 130 (`sepia self quit`, la fin de la session de bureau,
SIGTERM ou SIGINT envoyé au serveur) ferme l'application sans rien demander. Un serveur qui reçoit
SIGTERM avant d'avoir donné sa première adresse est une exception : la fenêtre demande alors s'il
faut le relancer.

Deux autres vues remplacent la page quand elle ne peut pas être servie : « La page de l’interface n’a
pas la forme attendue : fermez Sepia et rouvrez-le. » quand le serveur ne la donne pas entière ou pas
sous sa forme attendue, et « Cette adresse n’est pas celle de Sepia. » pour une requête venue d'une
autre origine. Ces vues n'ont aucun script et suivent le thème et la langue choisis.

### Ce qui change par rapport au navigateur

- **La clé.** La page ne lit aucun code dans son adresse : elle le demande à l'application. Si
  l'application n'en donne pas, la page dit « La fenêtre n’a pas reçu sa clé : fermez sepia et
  rouvrez-le. ». Une page de la fenêtre à qui manquent les fonctions de l'application dit « La fenêtre
  n’a pas ses liaisons : réinstallez sepia. » et ne fait rien d'autre.
- **Les touches.** Ctrl+N ouvre aussi une nouvelle session (Alt+N reste), et la page l'écrit à côté de
  « Nouvelle session » ; Ctrl+Q ferme l'application, avec la question de « Fermer la fenêtre ». Les deux
  sont prises sans Maj ni Alt, par la lettre que donne la touche, et par la place de la touche
  seulement quand elle ne donne aucun caractère ASCII, comme Ctrl+K et Ctrl+O : sur un clavier
  AZERTY, Ctrl avec la touche marquée A reste à la zone de saisie et ne ferme rien, Ctrl avec la
  touche marquée Q ferme ; sur un clavier russe, Ctrl avec la touche à la place du Q ferme. Sur un
  clavier grec ou hébreu, la touche à la place du Q donne un signe ASCII (« ; », « / ») et aucune
  touche ne donne q : Ctrl+Q n'y ferme rien, la fenêtre se ferme par son bouton (Ctrl+N, Ctrl+K et
  Ctrl+O y restent, leurs touches donnant des lettres grecques ou hébraïques).
- **Les notifications** viennent de l'application, pas du navigateur : les réglages n'y ont pas
  d'onglet « Notifications », et rien n'est demandé. Titres et textes sont ceux du navigateur (« sepia ·
  Fil N · <dossier> », « Une question attend votre réponse. »…), sous le nom et l'icône de sepia. Un
  fil est notifié quand il n'est pas celui affiché, ou quand la fenêtre n'a pas le focus : une fenêtre
  derrière d'autres ne compte pas comme vue. Une notification d'un fil remplace la précédente du même
  fil. Un clic sur elle (son action « Ouvrir ») ramène la fenêtre, même réduite, et sélectionne le fil,
  tant que l'interface le connaît. Sans bus de session, aucune notification : la page dit « les
  notifications n'ont pas de serveur dans cette session ».
- **Les liens** d'une réponse s'ouvrent dans le navigateur (xdg-open), au clic comme au clic du milieu,
  jamais dans la fenêtre ; ce sont les mêmes que dans le navigateur (http ou https complet, sans nom
  d'utilisateur). Le menu contextuel d'un lien n'offre pas de l'ouvrir dans la fenêtre.
- **« Choisir un dossier… »**, dans le choix du dossier d'un brouillon, ouvre la fenêtre de dossiers du
  système, « Choisir un dossier » (la ligne dit « la fenêtre du système »), une à la fois. Le chemin
  choisi s'écrit dans le champ tel quel et le serveur le vérifie comme un chemin tapé : le dossier
  personnel demande sa confirmation, et un dossier qui ne peut pas servir est dit. Annuler ne change
  rien. Un chemin qui ne s'affiche pas tel quel est refusé : « le dossier choisi ne s'écrit pas tel
  quel : tapez son chemin ».
- **Le thème** est gardé par l'application, dans `<data root>/desktop/state.json`, et pas dans le
  cookie du navigateur : la fenêtre et le navigateur ont chacun le leur. La fenêtre s'ouvre dans le
  thème gardé, vues « démarre » et « arrêtée » comprises. Si l'application ne peut pas le garder, la
  page dit « Le thème s’applique à cette fenêtre, mais l’application ne le garde pas pour la
  prochaine : … ». « Système » suit le réglage clair ou sombre que le système donne au démarrage de
  l'application : pour suivre un changement fait pendant qu'elle tourne, rouvre-la.
- **Déposer.** Un fichier ou un lien déposé sur la fenêtre ne lui fait jamais quitter sa page : ni la
  page, ni les vues « Sepia démarre… », « L’interface s’est arrêtée… » et « La page de l’interface n’a
  pas la forme attendue… » ne suivent son adresse, qui n'est pas demandée. La page refuse elle-même ce
  qu'on dépose hors de sa zone de saisie ; la fenêtre ne va nulle part ailleurs que sur sa page, et une
  adresse qu'elle refuse ainsi est écrite sur sa sortie d'erreur (« sepia-desktop: la fenêtre ne quitte
  pas sa page pour http://exemple.org », le schéma et l'hôte seuls). Une image du gestionnaire de
  fichiers déposée sur la zone de saisie s'ajoute au message, comme dans le navigateur : la fenêtre voit
  elle-même le dépôt et lit le fichier (50 Mio au plus, une image reconnue à ses premiers octets, 4 par
  message), la page n'en recevant qu'une adresse cachée. Un lien déposé là est refusé comme dans le
  navigateur.
- **Coller une image.** Ctrl+V sur la zone de saisie, avec une image dans le presse-papiers (une
  capture d'écran, par exemple), l'ajoute au message : la fenêtre lit le presse-papiers à ton Ctrl+V,
  la page n'en recevant rien, une fois par appui même si tu gardes la touche enfoncée. Le collage par le
  menu du clic droit n'ajoute pas d'image, et deux Ctrl+V rapprochés d'une grande image n'en ajoutent
  qu'une. Ce qu'un dépôt ou un collage apporte est gardé 10 s, pour la page seule et une fois.
- **Inchangé :** copier et coller du texte. La fenêtre ne descend pas sous 720 × 480 px, la largeur
  sous laquelle la page passe à une seule colonne.

### Ce que l'application garde, et où

- `<data root>/desktop/state.json` (0600, dans un dossier 0700) : le thème, la langue et la place de la fenêtre,
  écrits à chaque choix du thème ou de la langue et quand l'application se ferme. La racine des données peut être un
  lien symbolique (déplacée sur un autre disque, par exemple), suivi comme pour le store : ce vers
  quoi il mène doit être un dossier à toi seul. Il n'est lu que s'il est un fichier
  ordinaire à toi seul, de 64 Kio au plus, de la version 1 ; un champ qui n'a pas la forme attendue
  est laissé de côté et dit une fois sur la sortie d'erreur (« sepia-desktop: le thème gardé n'a pas
  la forme attendue : il est laissé de côté »). Il est écrit d'un bloc (un brouillon écrit en entier
  puis renommé).
- Le verrou, le journal et la prise de réouverture de l'interface, sous
  `$XDG_RUNTIME_DIR/sepia/gui-<empreinte du dossier d'agent>/` (sans `XDG_RUNTIME_DIR`, sous
  `<data root>/run/`), comme pour le lanceur du navigateur : l'application tient le verrou tant
  qu'elle vit, même entre deux serveurs, et vide le journal à chaque démarrage du serveur. Le journal
  coupe le code de chaque adresse.
- En mémoire seulement : la clé du serveur et sa dernière adresse à usage unique.

### Ce qu'un agent ne peut pas faire

Lancer `sepia-desktop` depuis une session compte comme lancer un pi (voir « Mode auto », « Lancer un
autre agent ») : la question revient toujours, et une règle de famille ne suffit pas. Les commandes
propres du binaire (`sepia self gui`, `self launch`, `self quit`) sont refusées à un agent dans tous les
modes. Un agent n'écrit pas non plus dans le dossier de l'interface ni dans `<data root>/desktop/` :
des règles intégrées le refusent, `bypass` compris (voir « Le paquet Debian »).

### Limites connues

- **Un script dans la page atteindrait l'application.** La page est le cadre principal de la fenêtre,
  et le moteur de Wails répond à tout script qui y tourne. La barrière est celle de la page : sa
  politique de contenu, sa page fermée (aucun HTML d'une réponse n'y devient du HTML) et le Markdown lu
  en arbre. Un script qui la passerait pourrait :
  - écrire au journal de l'application, à tout niveau une fois qu'il a changé le niveau retenu, sauf
    « trace », que l'application n'écrit jamais (Wails y écrirait le résultat de chaque fonction
    appelée, un code de clé compris) ; un message de niveau « fatal » la ferme sur-le-champ, comme si
    elle était tuée : aucune question de « Fermer la fenêtre », l'état de la fenêtre n'est pas écrit, et
    le serveur s'arrête avec elle ;
  - émettre et écouter les événements de Wails, dont celui d'une notification cliquée ;
  - envoyer à Wails les messages qu'il traite avant tout le reste : « chargée » (l'application
    revérifie que sa page est à sa place, et rien ne change), le début d'un déplacement ou d'un
    redimensionnement de la fenêtre sans bouton pressé, l'inspecteur (absent de l'application : rien
    ne s'ouvre) ;
  - appeler les huit fonctions de l'application (un code de clé, la fenêtre de dossiers, une
    notification, l'ouverture d'une adresse http(s), le thème, l'ouverture dans le navigateur, les
    images d'un dépôt ou d'un collage, la langue), dont chaque argument est revérifié par l'application ; prendre
    ainsi, une fois et dans les 10 s, l'image d'un vrai dépôt ou d'un vrai Ctrl+V avant la zone de
    saisie (en fabriquer un, il ne le peut pas : un glisser qu'il lance depuis la page est ignoré par la
    fenêtre, et une touche qu'il fabrique n'est pas une touche du clavier) ;
  - lire et écrire le presse-papiers, lire la place, la taille et l'état de la fenêtre, les écrans et
    l'environnement de Wails ;
  - envoyer par Wails des notifications de n'importe quel texte, et lui faire écrire dans ton dossier
    de configuration (`$XDG_CONFIG_HOME`, sinon `~/.config`) : le dossier `sepia-desktop` (créé en
    0755) et `notification-categories.json` (0644), dans ce dossier, ou directement dans le dossier de
    configuration tant que les notifications de Wails ne sont pas préparées ;
  - déplacer, redimensionner, cacher, montrer, agrandir, mettre en plein écran ou recharger la fenêtre,
    changer son titre ;
  - faire ouvrir par le système une adresse de n'importe quel schéma que Wails laisse passer à
    xdg-open (pas `javascript:`, `data:`, `file:` ni `ftp:`) ;
  - annoncer un dépôt de fichiers avec n'importe quels chemins (l'application n'écoute pas cet
    événement) ;
  - quitter l'application (avec la question de « Fermer la fenêtre »).

  Un tel script pourrait déjà, sans tout cela, arrêter chaque session par l'interface elle-même : la
  question de fermeture protège ton geste, pas la page d'un script hostile.
- **Les règles suivent l'environnement de la session.** Les dossiers que les règles intégrées
  protègent sont lus dans l'environnement de la session (`XDG_RUNTIME_DIR`, `XDG_DATA_HOME`, `HOME`) :
  une application lancée avec un autre environnement garde ses fichiers ailleurs, à des endroits que
  ces règles ne nomment pas. Les dossiers de configuration que Wails écrit (ci-dessus) ne sont nommés
  par aucune règle.
- **Un serveur bloqué.** Un serveur dont la boucle ne répond plus ignore SIGTERM. Fermer la fenêtre le
  tue quand même au bout de 10 s ; mais une application tuée (`kill -9`) ne lui envoie que SIGTERM, il
  survit avec ses fils, et `sepia self quit` ne l'arrête pas non plus : c'est le message des 12 s au
  démarrage suivant. Tue-le alors toi-même (son pid est la première ligne du verrou). Rien ne le
  surveille.
- **La reprise n'est pas atomique.** `sepia self quit` termine toutes les interfaces de ton
  utilisateur, d'autres dossiers d'agent compris. Deux « Oui » répondus au même instant dans deux
  applications lancent chacun `self quit` : celle qui prend le verrou le garde, et l'autre lui passe
  ses dossiers et se ferme ; mais un `self quit` parti après le démarrage du premier serveur l'arrête
  aussi.
- **Statut 143.** `self quit`, la fin de session et tout autre SIGTERM reçu par le serveur se
  ressemblent : la fenêtre se ferme sans question, et seul le journal dit qui l'a demandé. Un SIGTERM
  ou un SIGINT reçu par l'application elle-même, la fin de session comprise, fait écrire à Wails
  « Ctrl+C detected. Shutting down... » sur sa sortie d'erreur, que garde le journal de la session.
- **La prise de réouverture répond à tout programme de ton utilisateur** : il peut proposer un dossier
  (que seul ton clic ajoute) ou faire quitter l'application, ce qu'il pourrait aussi par un signal.
- **Une question ouverte ne se retire pas.** Si l'application quitte pendant qu'une de ses questions
  est ouverte (`self quit`, la fin de session), elle se ferme sans attendre ta réponse, la question
  avec elle.
- **« Ouvrir dans le navigateur »** passe l'adresse entière à xdg-open, comme le lanceur : elle
  figure dans sa ligne de commande (voir « Le paquet Debian », limites).
- **L'environnement de l'application.** Elle lit `LD_*`, `GTK_*` et `WEBKIT_*` de qui la lance. Elle
  coupe le rendu DMA-BUF de WebKit (`WEBKIT_DISABLE_DMABUF_RENDERER=1`), contre les fenêtres noires de
  certaines cartes graphiques, et prend le thème sombre de GTK (`GTK_THEME=Adwaita:dark`) quand le
  système préfère le sombre, chacun sauf si tu l'as réglé ; ces deux variables ne vont pas au serveur.
  Le rendu n'a été vu que sur un écran virtuel, sans carte graphique.
- **Le raccourci et la fenêtre.** Le bureau relie la fenêtre au raccourci par sa classe,
  `sepia-desktop` ; vu sur un écran virtuel, pas sur un vrai GNOME.

## Maintenance

```bash
task update:models
```

rafraîchit, avec le pi du dépôt, les catalogues de modèles des providers pour lesquels tu es
connecté. Sans aucun provider connecté, pi ne contacte personne et répond quand même
« Model catalogs refreshed » : connecte-toi d'abord (`/login`).

```bash
task pin -- 1.6.0
```

change la version de pi que le dépôt épingle (`-- latest` pour la dernière) : `package.json`,
son verrou et `node_modules` suivent. Le pi du dépôt ne se met plus à jour tout seul : après
un changement de version, `task check` dit si sepia tient encore. Aucune des deux ne
réapplique la configuration, c'est `task apply`. Un pi installé sur ta machine, lui, se met à
jour par `pi update` tapé hors d'un shell devbox : dans un shell devbox, `pi` est le pi du
dépôt.

```bash
task check
```

lance la vérification complète du dépôt : types, tests unitaires, sessions pi réelles pilotées
par un modèle scripté.

```bash
task test:real
```

lance sept sessions contre un vrai modèle (écriture demandée, mode `plan`, mode `auto` avec
son classifieur, subagent, `web_fetch`, bascule de modèle, navigation par l'agent `browser`).
Il faut les identifiants d'un provider dans l'environnement (`OPENCODE_API_KEY` pour
`opencode-go`) et `REAL_MODEL=provider/modèle` pour en changer ; cela consomme un peu de
quota, et ne fait pas partie de `task check`.

Les essais réels distinguent `held` (réussi), `failed` (échec) et `blocked` (authentification
ou quota). Un blocage n’est jamais une réussite : code 0 seulement si tous les scénarios
réussissent, 1 en cas d’échec, 3 si seuls des blocages fournisseur empêchent la réussite,
2 pour un scénario inconnu. `REAL_RECEIPT` choisit le fichier du reçu JSON, qui contient
des codes de raison sans les erreurs brutes du fournisseur.
`node test/real/sessions.ts --plan` liste les scénarios et les noms des variables
d’identifiants, sans lancer de modèle ni lire leurs valeurs. Les tests synthétiques de
pannes couvrent trois familles d’API et restent distincts de la qualification des modèles
réels ; voir [la qualification des modèles](docs/model-qualification.md).

`task apply` lit les fichiers de `~/.pi/agent` comme pi les lit. Un `models.json` qui
contient des commentaires n'est pas réécrit : ce qui lui manque est listé, à ajouter à la main.

Dès que ton fichier contient une liste qui élargit ce que l'agent peut faire (`allow`,
`defaultTools`, `mcpServers`), elle est à toi : ce que les défauts contiennent et qu'elle n'a
pas est signalé (`= kept allow: the defaults also hold: …`) et n'est pas ajouté ;
`task apply -- --force` le rajoute sans toucher à tes propres entrées. Les listes qui
resserrent (`ask`, `deny`) sont toujours complétées. Un fichier que `task apply` ne peut pas
lire, analyser ou écrire est signalé par une ligne `✖ not applied` qui dit pourquoi, sans
citer son contenu ; les autres sont appliqués et la commande se termine avec le code 1.

Les tests font leurs dossiers temporaires dans un dossier créé pour chaque exécution sous
`/tmp/sepia-scratch/`, retiré à la fin (`scripts/scratch.mjs`) : `task test`,
`task test:e2e`, `task guarantee` et `task mutate` ne remplissent pas `/tmp`.

Le dépôt est chargé par pi depuis son emplacement : une modification d'extension s'applique au
prochain `/reload`.

## Récupérer une transcription endommagée (Linux)

Les versions intégrant le correctif de persistance publient les nouvelles transcriptions et les réécritures de façon atomique, puis synchronisent les enregistrements ajoutés. Après un échec d’écriture ou de synchronisation, le processus ne peut plus ajouter de données avant une réouverture de la session. Celle-ci refuse le JSON mal formé, les formats non pris en charge et les liens parents invalides du format courant. Une ligne dans l’historique est un aperçu, pas une récupération réussie. Le mode explicite `--pi=system` utilise un moteur externe et ne bénéficie pas de cette garantie.

Si une transcription ne se rouvre plus, conservez-la et exportez son préfixe intact vers un **nouveau** fichier, dans un dossier privé :

```sh
store="$(sepia self path)"
"$store/node" "$store/pkg/bin/session-recover.mjs" /chemin/endommage.jsonl /chemin/recupere.jsonl
```

La destination ne doit pas exister. La récupération conserve la source, attribue un nouvel identifiant de session et indique la première ligne omise. Vérifiez le résultat avant de reprendre : les enregistrements suivants ne sont pas récupérés, et des appels au modèle ou des outils ont pu avoir lieu après le dernier enregistrement sauvegardé. Une publication interrompue peut laisser un lien physique temporaire ; la récupération exporte alors le fichier appartenant à l’utilisateur sans supprimer ses liens d’origine. Elle restaure les données de conversation, pas les fichiers du projet ni les actions externes. Cette commande nécessite une version contenant `session-recover.mjs` ; elle ne met pas à jour une ancienne installation.

Ces écritures supposent un seul processus écrivain et un système de fichiers Linux local respectant les synchronisations. Elles ne font pas d’un événement GUI ou d’une réponse RPC un accusé d’exécution durable, ne garantissent pas le matériel de stockage et ne constituent pas un sandbox système. La reprise durable des commandes et la propriété commune des sessions restent des chantiers distincts.

## État du sandbox système

Le build strict Linux amd64, activé explicitement, peut lancer la CLI publique en
mode texte et la GUI avec un contrôleur authentifié et un confinement système.
Les builds ordinaires refusent `SEPIA_SANDBOX=required`, sans repli silencieux.
Voir [le déploiement et ses limites](docs/public-sandbox.md).

Dans la GUI stricte, configurez les fournisseurs et leur connexion depuis les
réglages, puis choisissez le profil et les réglages du brouillon. En CLI stricte,
`SEPIA_SANDBOX=required sepia-strict --mode json -p --profile "Relecture" -- "Relis le texte"`
crée une session avec le profil indiqué. Sans `--profile`, Sepia utilise le profil par défaut.
Utilisez `--session` seul pour la reprise. En mode strict, les sessions parallèles
doivent utiliser des projets distincts. Chaque projet réserve son espace de travail
privé à une seule session active. La GUI peut changer de profil entre deux tours au repos.
La reprise conserve le dernier choix enregistré.
Un appel fournisseur actif ou une question d'accès en attente refuse le changement.

Les credentials restent hors du worker. Les sous-agents, délégations imbriquées,
messages en arrière-plan et lots codemode utilisent des baux délivrés par l'hôte.
Un nouvel accès à un profil ou compte s'approuve dans la GUI ; la CLI en mode texte
nécessite une autorité existante ou une approbation antérieure pour le projet.
Révoquer un grant annule les appels concernés. Le réactiver permet de nouveaux
baux, sans jamais réactiver les anciens.

Un script reprend une session stricte avec `--mode json -p --session <fichier>.jsonl -- '<prompt>'` :
le fichier nommé par l'enregistrement `sepia_result` d'un lancement, ou une session créée par le
GUI strict pour le même projet, par le nom de son fichier. Ce nom se lit dans la session elle-même :
la **Mémoire du projet** de son sélecteur de mémoire indique « Session ouverte strict/<fichier>.jsonl ».
Le lancement conserve le modèle et le profil de cette session, ajoute un tour à ce que contenait le
fichier et nomme le même fichier dans son propre enregistrement. La session du projet doit être au
repos : une GUI ou un autre lancement qui la détient refuse la demande avec `SEPIA_CONTROLLER_BUSY`.
Un nom qui n'est pas un transcript du projet est refusé avec `SEPIA_CONTROLLER_ABSENT`, et rien
n'est lancé : une session ne se crée jamais en en reprenant une. Voir
[le résultat headless](docs/headless.md).

Une session stricte admet quatre baux de délégation simultanés. Ses agents partagent
son sandbox système et ses quotas ; ils ne sont pas isolés entre eux au niveau OS.
Le refresh OAuth pris en charge est testé avec des comptes synthétiques ; les
abonnements personnels et tous les protocoles ne sont pas encore qualifiés. Voir
[les autorisations et limites des sessions](docs/strict-session-models.md).

Avant un lancement strict, utilisez `SEPIA_SANDBOX=required sepia-strict self strict check`.
La commande renvoie un rapport JSON borné et des explications traduites, sans lancer
de worker, lire de credentials ni provisionner de scope. Le code 0 signifie que ces
contrôles préliminaires passent ; 78 indique un refus. Le provisionnement automatique
du cgroup n’est pas sondé ; le schéma complet de configuration est vérifié au démarrage.

Les sessions strictes `--mode json -p` ajoutent un `sepia_result` versionné après les
événements de pi. Lisez le code de sortie : 0 terminé, 1 erreur du modèle, 2 approbation
indisponible, 3 sortie incomplète, 130/143 interruption. Un refus avant le démarrage de
l’hôte ne produit pas ce résultat. C’est un bilan du flux, pas un verdict de sécurité.
Voir [le contrat headless](docs/headless.md) et [les codes de diagnostic](docs/public-sandbox.md).

## Navigation confinée dans le code

Dans une session stricte Linux amd64, `lsp` fournit définitions, références, survol,
symboles du document/de la projection et diagnostics TypeScript/JavaScript, Python
et Go. Codemode et les agents d'exploration peuvent aussi l'appeler. Les chemins
sont relatifs au projet ; ligne et caractère UTF-16 commencent à zéro. Les refus
de lecture s'appliquent même en mode bypass. Les chemins de plus de 24 dossiers ou
de 512 octets, ou dont un nom contient un caractère de contrôle, une barre oblique
inverse ou une espace non ASCII, ne sont ni projetés ni indexés : utilisez
read/grep/find pour ces fichiers.

Utilisez `action: "files"`, avec un dossier `path` et une recherche littérale
`query` facultatifs, pour découvrir les fichiers par pages ; continuez avec
`cursor` seul jusqu'à `complete`. La navigation charge le fichier ciblé, ses imports
locaux littéraux et les chemins `include` facultatifs. Cette projection reste
bornée à 256 fichiers et 1 Mio, indépendamment du volume des fichiers sans rapport.
Références et symboles de la projection couvrent ces seuls fichiers. Configuration
exécutable, plugins et dépendances externes sont exclus : les diagnostics ne décrivent pas
nécessairement votre build habituel. Voir [le périmètre et les limites](docs/confined-lsp.md).

TypeScript/JavaScript suit aussi les alias `paths`/`baseUrl` autorisés du tsconfig/jsconfig
le plus proche, avec `extends` relatif sur quatre niveaux au plus. Modifier cette
configuration invalide la projection et le catalogue persistant. Les extends de paquets
et la configuration exécutable restent exclus. Limites : 64 motifs, huit cibles chacun,
4 096 candidats. Un motif applicable dont aucune cible n’existe ne retombe pas sur
baseUrl. Voir les limites JSONC et de résolution dans la documentation technique.

Construisez le catalogue sémantique de la session avec `action: "index"`, puis
répétez avec son `cursor` jusqu’à complete. Actualisez après modification ; les
projections inchangées réutilisent leurs symboles. `indexed_symbols` recherche
dans le catalogue ; `indexed_references` confirme les appelants inverses avec les
vrais serveurs. Les pages suivantes demandent `offset` et `generation`. Le périmètre
suit les imports locaux littéraux et les alias TypeScript pris en charge, pas les réglages arbitraires de build.
L’index reste en mémoire de session, borné à 100 000 fichiers/64 Mio de métadonnées sérialisées.
Une racine dont la projection dépasse ses bornes (`projection-too-large`, `work-budget`),
ou rencontre un fichier ou un dossier illisible (`unreadable`) ou une source qui n’est
pas en UTF-8 (`invalid-content`), est laissée de côté et le
reste est publié : la réponse `index` terminée porte `partial`, `omitted` et les 64
premières `omissions` par chemin avec leur raison, et une requête sur un fichier omis
répond `notIndexed` avec la raison. Une omission est retentée dès que ce qu’elle a lu
change. Une session de langage native qui échoue d’elle-même (son serveur est mort, n’a
jamais démarré ou n’a pas fini en 30 s) laisse de côté toutes les racines de son lot,
avec la raison `native-failure` : une telle omission n’est jamais enregistrée, et chaque
`index` la retente. Un catalogue dont aucune racine n’est indexée et dont une session
native a échoué ainsi est refusé. Un nom de symbole de plus de 512 caractères laisse sa
racine de côté avec `projection-too-large`. Deux limites refusent encore le catalogue
entier : plus de 100 000 fichiers et dossiers (ou 8 Mio de noms) à découvrir, et plus de
64 Mio de métadonnées de catalogue. Dans une session stricte, un bail ne refuse jamais
le catalogue : l’hôte s’efface et le worker construit le sien depuis sa copie de
l’espace de travail. Voir `docs/confined-lsp.md`, « Declared omissions ».

`index` reconstitue le catalogue autorisé après redémarrage à partir de fragments
sémantiques natifs persistants. `reused` compte les fichiers réutilisés en mémoire
de session ; l’historique des accès au cache disque n’est pas exposé aux agents. Le contenu exact des
sources, le projet et le runtime immuable identifient chaque fragment. Les sessions,
profils et délégataires ont des espaces de cache distincts attestés par l’hôte ;
reprendre la même session et le même profil réutilise ses fragments. Une panne du
cache laisse fonctionner le LSP natif sans répéter une requête déjà calculée. Le stockage
hôte est limité globalement à 8 192 fragments et 64 Mio, plus un fichier temporaire
de 512 Kio ; les plus anciens sont évincés. Les entrées corrompues bornées sont
recalculées. Les sources restent autorisées et relues après redémarrage : le cache
n’accorde jamais une permission.

La découverte de l’index précède l’analyse native : `phase` indique `discovering`,
`indexing`, puis `ready` ; `discovered` compte les noms et `files` les racines traitées.
Les lots canoniques permettent à un nouveau catalogue de réutiliser les réponses
natives persistées malgré un ordre de découverte différent. Les fichiers restent
redécouverts et soumis aux permissions après une reprise.

`indexed_incoming_calls` et `indexed_outgoing_calls` prennent
`path`/`line`/`character` ; les pages entrantes découvrent les appelants inverses du
catalogue sans `include` manuel. Suivez `next` avec `offset` et `generation`.
`call_graph` parcourt les déclarations potentiellement appelables du catalogue,
avec au plus un symbole résolu par page. `items` contient les appels sortants et
leurs positions ; une page vide peut encore avoir un `next`. Dédupliquez les arcs
répétés entre pages. Le catalogue doit être complet, inchangé et toujours autorisé.
La couverture suit les dépendances locales littérales et les alias TypeScript pris en
charge ; les paquets externes sont exclus et une projection trop grande reste refusée.

`incoming_calls` et `outgoing_calls` prennent un chemin et une position UTF-16 à
partir de zéro. Ils renvoient les fonctions sélectionnées, les appelants/appelés
et les emplacements exacts des appels. `include` ajoute les fichiers appelants
absents de la projection des dépendances locales ; ces opérations ne parcourent
pas tout le catalogue. Une capacité serveur absente provoque un refus explicite ;
une requête prise en charge sans appel renvoie une liste vide. Les données internes
de continuation restent dans une seule invocation confinée puis sont abandonnées.

`rename` (chemin, position, `newName`), `formatting` et `code_actions` préparent
sans écrire. Terminez tout cursor de renommage, puis passez le `proposal` à
`lsp_apply` sous deux minutes. Chaque fichier passe par les permissions edit et le
consentement GUI habituels, y compris via codemode. Une application peut être
partielle : consultez les chemins terminés/incertains/restants puis actualisez
l’index. Ce n’est pas une transaction atomique multifichier. Les fins de ligne
mixtes sont refusées ; LF/CRLF uniformes et BOM existants sont conservés. Aucune
commande serveur ni opération de création/suppression de fichier n’est exécutée.

Avant d’appliquer, appelez `lsp` avec `action: "preview"` et le handle `proposal`.
Chaque fichier est signalé fresh, stale, missing ou unauthorized ; les fichiers fresh
ont un diff unifié, borné à 64 Kio au total. L’aperçu n’écrit pas, ne consomme pas le
handle et ne prolonge pas sa durée. L’application distingue les fichiers stale, denied,
edit-error ou interrupted ; examinez tout résultat partiel avant une nouvelle action.
Aucun retour arrière automatique n’est effectué.

Changer de profil strict retire les délégations implicites liées à l'ancien choix.
Les délégations autorisées séparément restent valides tant que leurs parents le
restent. Un prompt en attente empêche le changement ; une initialisation de profil
en échec bloque les nouvelles saisies. Le consentement pour un profil fournisseur
annonce explicitement l'accès aux modèles de ce compte.

### Tâches partagées dans Ultracode

L’outil `team_tasks` crée un tableau partagé avant la délégation. Chaque tâche peut
dépendre de huit tâches antérieures au maximum. Donnez leur identifiant aux agents :
chacun réclame sa tâche avant d’agir, puis la termine avec sa référence d’attribution
et un bref résultat vérifié. Une seule attribution est possible à la fois ; toutes
les dépendances doivent être terminées. Les permissions et la coordination des
éditions partagées restent nécessaires. Codemode accède au même outil. Le tableau
contient au plus 128 tâches ; les pages de quatre au maximum utilisent `offset` et
la `revision` et le `runId` retournés pour éviter de mélanger plusieurs états.

Consultez `/ultracode tasks` en CLI ou GUI. Après une interruption, arrêtez d’abord
le workflow et vérifiez ses effets réels. `/ultracode tasks retry t1` rend la tâche
disponible ; `/ultracode tasks accept t1` enregistre votre validation comme terminée.
Ces commandes demandent confirmation et ne lancent aucun travail. `/ultracode resume`
reste une décision explicite distincte. Un redémarrage de Sepia ne relance ni tâche
ni ancien agent : les attributions inachevées restent interrompues. Il s’agit d’une
attribution de travail, pas d’un verrou de fichier ni d’une garantie d’effet unique.
Les définitions et dépendances sont immuables dans cette version. R1 reste désactivé.

### Lancer une tâche dans son propre workspace confiné

Dans une session stricte configurée, **Session → Workspaces des tâches** ouvre le
registre des tentatives. Indiquez une ou deux tâches prêtes, séparées par une virgule, puis confirmez.
Depuis le répertoire du projet, `sepia-strict self tasks --session <session>.jsonl
launch t1` réalise la même action ; remplacez `launch t1` par `list` pour consulter
le registre. Le workflow doit être inactif et reprenable, ses dépendances terminées
et son budget d’équipe disponible. Interrompez le lancement CLI au premier plan
avec Ctrl-C. L’arrêt GUI attend la preuve du nettoyage natif ; un reçu manquant
ou un nettoyage incertain reste signalé comme non confirmé.

Utilisez `launch t1,t2` pour lancer deux tâches indépendantes ensemble. Toutes
deux doivent déjà être prêtes. Chaque agent compte dans le budget commun et
dispose de `read`, `edit` et `write` dans sa copie privée des fichiers configurés.
La CLI renvoie les deux tentatives dans `records`, dans l’ordre choisi. Elle ne
signale un succès que si les deux résultats sont confirmés. Si les propositions
touchent le même chemin, comparez-les. Pour appliquer un fichier entier,
choisissez une version. La confirmation rappelle l’autre tâche. Sepia
revérifie les deux aperçus avant de transmettre le choix au contrôleur natif.
Lors de l’écriture du fichier entier, le contrôleur revérifie la proposition
choisie. Les changements ultérieurs propres à l’autre
proposition n’annulent pas l’écriture.

Chaque agent reprend les interdictions
et demandes de confirmation courantes du parent, avec un plafond `default` (ou
`plan` si plus strict). Une politique parentale indisponible bloque tous les appels.
Les écritures GUI demandent un accord explicite ; les questions CLI sans interface
sont annulées. Shell, recherche, LSP et délégation imbriquée ne sont pas encore
proposés à ces workers isolés. Les agents ordinaires gardent leurs outils existants.
La tâche dispose d’un endpoint fournisseur distinct et de ressources OS bornées.

Après un fork GUI, fermez le fil et rouvrez la branche enregistrée avant de gérer
ses espaces de tâche. La liste montre les tentatives actives en premier, puis les
plus récentes. L’exécution et la publication dans la session restent distinctes,
y compris dans les archives. Utilisez les commandes de tâche pour le nettoyage ;
la maintenance générique des sessions ne peut pas modifier ces espaces.

Inspectez une tentative avant d’archiver ses fichiers. Archivage et suppression
nécessitent chacun une révision native fraîche et une confirmation. La suppression
conserve un historique empêchant le rejeu. Un résultat n’est terminé qu’après
l’arrêt natif et la publication durable du workflow. Les tentatives incertaines
restent visibles au redémarrage, sans reprise automatique. Sepia ne crée ni
worktree Git ni commit de fusion.

Pour une tâche terminée et publiée, cliquez sur **Examiner les modifications**.
Cochez les fichiers à appliquer ou à restaurer, puis confirmez le projet d’origine
et les chemins. Fermez les fichiers ouverts en écriture et ne déplacez pas les
dossiers pendant l’opération. Seul l’opérateur peut modifier le projet d’origine.
La copie privée de la session reste inchangée. Actualisez après chaque action,
même partielle. Supprimer l’archive met fin à la possibilité d’annuler.

Pour ne retenir qu’une partie d’un fichier, choisissez **Examiner les
blocs**. Si vous avez lancé deux tâches ensemble, **Fusion avec t2**
indique le nom de l’autre tâche et affiche l’origine de chaque bloc.
En cas de conflit entre les propositions, examinez-les séparément.
Sélectionnez les blocs au fil des pages, puis cliquez sur **Voir le plan
d’application**. Vérifiez toutes les pages avant de confirmer. Le plan
porte sur un seul fichier et préserve les modifications locales indépendantes.
Sepia refuse un plan périmé ou en conflit. Actualisez la revue avant de
réessayer.

Pour annuler une partie des changements, rouvrez la même revue depuis
la même tâche. Sélectionnez les blocs appliqués à retirer, puis choisissez
**Voir le plan d’annulation**. Conservez les deux archives pour une fusion.
La limite est de 128 blocs appliqués par fichier. La revue par blocs accepte
les fichiers UTF-8 de 1 Mio et 65 536 lignes au maximum par version.
L’index Git reste intact.

Depuis le projet, `sepia-strict self tasks --session <session>.jsonl review
<task-slot>` affiche les différences, la révision et les identifiants de fichiers.
Utilisez `apply` ou `undo`, puis l’identifiant de la tentative, la révision de
la revue et `--confirm=<id>,<id>` avec les identifiants choisis séparés par des virgules.

Pour préparer l’application des blocs 0 et 4, ajoutez `--blocks=<id>:0,4`
à la commande de revue. Utilisez `--merged-blocks=<id>:0,4` pour deux tâches.
Seule la dernière page du plan donne la révision à confirmer. Consultez
[la procédure CLI](docs/task-workspaces.md#git2-e3--applying-and-undoing-selected-blocks)
pour les commandes d’annulation, les limites et la récupération.
R1 reste désactivé.

### Restaurer des fichiers dans l’espace privé strict

Ouvrez **Point de restauration** dans le menu du dossier du projet.
Activez la fonction et confirmez avant de lancer une session. Une fois la
session terminée, revenez dans ce menu pour comparer les fichiers privés
à leur état au démarrage. Vérifiez les chemins, les changements de mode
et les dossiers à créer. Cochez de 1 à 24 fichiers, choisissez **Restaurer
la sélection…** puis **Confirmer la restauration**.

Toutes les sessions du projet partagent le même point de restauration.
La prochaine session le remplacera à sa fermeture. Vérifiez les écarts
avant de redémarrer. Le projet d’origine, les fichiers des tâches isolées
et l’historique des conversations restent intacts.

Dans le dossier du projet configuré, les commandes équivalentes sont

```sh
sepia-strict self checkpoints enable --confirm
# Lancez puis terminez une session stricte avant de lire l’aperçu JSON.
sepia-strict self checkpoints review
sepia-strict self checkpoints restore REVISION --confirm=ID_FICHIER,ID_FICHIER
```

Utilisez la dernière `revision` et les identifiants `changes[].id` choisis.
En cas de conflit, actualisez l’aperçu et refaites la sélection. Pour
supprimer l’état précédent et arrêter les captures, lancez
`sepia-strict self checkpoints disable PAIR --confirm` avec la dernière
valeur de `pair` ou le mot `empty` si elle est vide.
Consultez les [limites et procédures de récupération](docs/workspace-checkpoints.md).

### Rattacher un répertoire existant à une tâche

Après avoir arrêté le workflow, `/ultracode workspace attach t1 tasks/one`
enregistre un répertoire existant du projet pour une tâche en attente, après
confirmation. `/ultracode workspace` liste les chemins enregistrés ;
`/ultracode workspace inspect t1` vérifie les permissions de lecture et les
métadonnées actuelles du répertoire, y compris après un redémarrage. Ces commandes
fonctionnent en CLI et GUI. L’équipe voit le chemin relatif historique.

Cette observation ne crée aucun worktree Git, ne change ni le répertoire des agents
ni leurs permissions, et ne verrouille ni n’isole les écritures. Au plus 16 sélections
sans recouvrement sont conservées par workflow. Un répertoire ou une racine remplacés
ne sont jamais réattachés silencieusement. Voir [le contrat](docs/ultracode-workspaces.md).

### Consulter et reprendre un délégué

`/ultracode context` liste les identifiants des délégués enregistrés ;
`/ultracode context <id>` affiche le bref d’origine et le dernier résultat de tour
terminé. Dans un workflow Ultracode actif, `team_context` donne accès à ces
observations bornées aux agents, y compris depuis Codemode.

Après avoir arrêté un workflow interrompu et vérifié ses effets, utilise
`/ultracode recover <id>` pour un délégué arrêté, interrompu ou en échec. La
confirmation montre son contexte et le budget : Sepia crée un nouvel agent avec
les permissions actuelles et conserve le lien historique. La consommation passée
reste comptée. Restaurer la session ne relance rien ; aucun effet incertain n’est
rejoué automatiquement. Un bref tronqué ou un échec du suivi ou de l’arrêt empêche
la reprise. Les tâches partagées nécessitent toujours leur décision retry/accept
distincte. Voir [le contrat complet](docs/ultracode-recovery.md).


### Messages d’équipe persistants

Dans Ultracode, `send_message` enregistre un message borné avant sa livraison.
`team_messages`, également accessible via Codemode, permet de consulter tes messages
envoyés/reçus ou d’annuler une livraison encore en attente ; le coordinateur peut
consulter le journal entier. Un reçu signifie que le moteur destinataire a accepté
le message, pas que le travail est terminé. Jusqu’à 128 livraisons de 4096 octets JSON
encodés chacune sont conservées lors des reprises explicites. À saturation, les envois
sont refusés ; les anciens reçus ne sont pas supprimés silencieusement.

CLI et GUI proposent `/ultracode messages`, `messages show <id>` et, pour une session
au repos, `messages cancel <id>`. Après reprise explicite du workflow ou d’un délégué,
`messages resend <id> <nom-agent-actuel>` confirme un nouvel envoi avec les permissions
et budgets actuels. Vérifie d’abord les effets incertains. Aucun renvoi au redémarrage.
Le [contrat des messages](docs/ultracode-messages.md) précise les limites des reçus.
