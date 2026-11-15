# pi-claw — guide d'utilisation

pi-claw configure [pi](https://pi.dev) pour qu'il se comporte comme Claude Code : modes de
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

ripgrep et fd, que les outils `grep` et `find` de pi lancent, sont ceux de devbox tant que ton
dossier d'agent n'en contient pas : pi prend d'abord `~/.pi/agent/bin/rg` et
`~/.pi/agent/bin/fd` s'ils existent (pi les y télécharge quand il n'en trouve aucun dans le
`PATH`), et seulement ensuite ceux du `PATH`.

Quel pi répond quand tu tapes `pi` :

| Où | Ce que `pi` lance |
|---|---|
| dans un shell devbox du dépôt (`devbox shell`, `devbox run`) | `bin/pi` : le pi épinglé par le dépôt, celui avec lequel ses tests tournent, sur le node de devbox |
| partout ailleurs | le pi que ton `PATH` trouve, si tu en as installé un sur ta machine : par exemple l'installation gérée de pi (`~/.local/bin/pi`), à la version qu'elle se donne par `pi update`. Sans pi installé, la commande n'existe pas hors de devbox |

Les deux lisent le même dossier d'agent (`~/.pi/agent`) et chargent pi-claw depuis ce dépôt :
`task apply` vaut pour l'un comme pour l'autre. Une installation de pi sur ta machine reste
donc valable hors de devbox ; elle peut seulement être à une autre version que celle que le
dépôt a testée.

`pi update` suit la même règle. Dans un shell devbox, c'est le pi du dépôt qui répond : il
demande la dernière version à `pi.dev` et, s'il y en a une plus récente, dit qu'il ne peut pas
se mettre à jour lui-même ; sa version se change par `task pin`. Hors de devbox, c'est le pi
installé sur ta machine qui se met à jour.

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

Les identifiants sont stockés par pi dans `~/.pi/agent/auth.json`. pi-claw interdit à l'agent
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
`~/.pi/agent/claw/permissions.json`.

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

Une question trop haute pour tenir à l'écran est montrée sur plusieurs pages : « Suite »
jusqu'à la dernière, la seule qui propose d'autoriser ; refuser reste possible à chaque
page. C'est la session qui dessine le dialogue qui le découpe, pour l'écran qu'elle a :
la question d'un subagent arrive entière et est paginée comme les tiennes, de même qu'une
question de l'agent (`ask_user`) ou une confirmation, dont les pages proposent « Suite » ou
« Annuler ». Dans le terminal de pi, les pages sont mesurées comme il les dessine : lignes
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
caractères de contrôle sont écrits en clair (`\x1b[2K`) au lieu d'être envoyés au
terminal : ceux d'une commande, du contenu d'une écriture, et ceux d'un plan, que la
question reprend alors elle-même plutôt que de s'en remettre à l'affichage de pi (un plan
sans tels caractères reste, lui, dessiné par pi). Il en va de même de ce que
pi-claw affiche hors dialogue : ses notifications, la liste de tâches, l'appel et le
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
  laisse passer.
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
  `python3 -m a.b` désigne `a/b.py`, `${VARIABLE}` est remplacée comme pi la remplace. Une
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
  La question dit alors « Changes what the agent's configuration names ». À savoir :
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
  - ce qu'un programme charge de lui-même n'est pas suivi : un import dynamique, des
    greffons lus dans un dossier, et les modules qu'un langage nomme autrement que par un
    chemin relatif (les paquets Go ou Python du reste du projet). Si ton serveur charge du
    code depuis un dossier du projet, ajoute une règle `ask` sur ce dossier
    (`edit(greffons/**)`) ;
  - dans un dépôt à plusieurs projets, le dossier `.pi/` d'un sous-projet est protégé comme
    tout `.pi/`, mais ce que sa configuration nomme ne l'est que dans une session lancée
    depuis ce sous-projet : depuis la racine, pi ne lit pas cette configuration, et
    pi-claw non plus. Si tu lances pi tantôt à la racine, tantôt dans `paquets/api`,
    ajoute une règle `ask` sur le code que `paquets/api/.pi/` fait démarrer.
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
    ligne shell, qui nomme l'endroit sans dire si elle y écrit.
    Le dossier vaut par le chemin écrit dans le `PATH` et par celui que le noyau atteint,
    et une entrée qui commence par un tilde vaut pour le dossier que bash en fait comme
    pour celui de ce nom. Il reste protégé pour qui y travaille : une session lancée
    dedans, comme un sous-agent à qui on donne ce dossier (`cwd`), n'y écrit qu'avec ton
    accord. Déplacer ce dossier ou un dossier au-dessus de lui, mettre un
    lien à sa place, y déplacer ou y copier un lien ou un arbre qui en apporte un est
    demandé de même (« May put another folder in the place of one the session starts
    programs from ») : les mêmes noms lanceraient d'autres fichiers. Derrière une commande
    qui a pu retirer le dossier (`rm -rf outils && ln -s autre outils`), le lien, le
    déplacement ou la copie qui le remet est demandé aussi.
  - Une entrée vide ou `.` désigne le dossier de travail. À la racine du projet, elle ne
    rend pas demandée chaque écriture : ce sont les lignes qui lancent un nom qui s'y
    résout qui le sont. N'importe quel nom alors, pas seulement ceux que pi-claw connaît
    (`jq` qui mène à `./jq`) : la ligne est demandée en `default`, `acceptEdits` et `auto`,
    refusée en `plan`, et une règle `allow` de famille (`bash(jq:*)`) ne suffit pas,
    puisque l'agent a pu poser le fichier lui-même. Dans un dossier sous la racine, ce
    dossier est un dossier du `PATH` comme un autre.
  - Un nom que pi-claw tient pour un programme de la machine (ceux des commandes en lecture
    seule, `cat`, `ls`, `git`, `grep`, `rg`…, et `mkdir`, `touch`, `cp`, `mv`) et que le
    `PATH` résout vers un fichier du projet n'est pas ce programme. La ligne est demandée
    dans tous les modes hors `bypass` (« Starts a program of the workspace by its name
    (cat is …/bin/cat) ») et refusée en `plan` ; en `auto` elle te revient au lieu d'aller
    au classifieur, qui ne voit pas où mène le nom. Une règle `allow` de famille
    (`bash(cat:*)`) ne suffit pas : seule une règle pour la ligne exacte la laisse passer.
    Le nom est cherché comme bash le cherche (la première entrée qui contient un fichier
    exécutable de ce nom), y compris derrière `env`, `command`, `nice`, `xargs`, `time`, un
    shell ou `find -exec`, et depuis chaque dossier où la ligne se rend quand le `PATH` a
    une entrée relative. Ce qui se trouve dans un dossier du projet est au projet, lien
    compris : un lien `bin/cat` vers `/bin/sh` n'est pas `cat`, puisque celui qui écrit le
    dossier choisit où mène le lien. Seul un dossier que le projet ne contient que par un
    lien (le profil d'un gestionnaire de paquets, `.devbox/nix/profile/default/bin`) garde
    les programmes de la machine. `egrep` et `fgrep`, qui sont sur beaucoup de machines
    des scripts qui lancent `grep` par son nom, sont cherchés avec lui. Les commandes
    internes de bash (`echo`, `pwd`, `test`…) ne sont pas cherchées : bash ne regarde pas
    le `PATH` pour elles.
  - Là où pi-claw ne peut pas dire quels mots d'une ligne nomment ce qu'elle lance, tout mot
    qui est un de ces noms compte (« May start a program of the workspace by its name ») :
    derrière un programme qu'il ne connaît pas (`chronic cat f`), pour une commande interne
    que la ligne désactive (`enable -n echo; echo x`), pour un motif à la place d'une
    commande (`ca[t] f`). La ligne te revient en `auto`, et une règle de famille ne suffit
    pas. Une ligne faite seulement de commandes en lecture seule ou de commandes de
    fichiers n'est pas concernée : ses mots sont du texte pour elles (`grep cat notes.txt`).
  - `grep` et `find` de pi sont demandés dans tous les modes hors `bypass`, `plan` compris,
    quand le `rg` ou le `fd` que pi lancerait est un fichier du projet (« pi's grep tool
    starts …/bin/rg, a program inside the workspace »). Ce qui se trouve dans le dossier
    `bin/` de pi lui-même est à pi, où que soit son répertoire : y écrire est toujours
    demandé, et un programme qui s'y trouve n'est pas tenu pour un programme du projet.
  - Ce que bash ne fait que lire dans un tel dossier n'est pas une écriture, et ne change
    rien au mode : `source .venv/bin/activate`, `PATH=./node_modules/.bin:$PATH tsc`,
    `[ -x .venv/bin/python ]`, `[[ -x .venv/bin/python ]]`, ou lancer un programme par son
    chemin (`.venv/bin/pytest`). De même ce qu'une commande en lecture seule ne fait que
    lire : `du -sh *`, `wc -l bin/*`, `cat bin/outil | autre`. Un motif y vaut pour les
    noms qu'il désigne au moment du contrôle ; derrière une commande qui a pu créer un
    fichier (`make && du -sh *`), la ligne est demandée. Derrière un autre programme
    (`timeout 300 .venv/bin/pytest`, `env VAR=1 .venv/bin/python`), le chemin est un
    argument comme un autre : en `auto`, la ligne te revient au lieu d'aller au
    classifieur ; une boucle `for d in */` aussi, dont le motif nomme le dossier et dont le
    corps reçoit ce nom par une variable. Les programmes d'un environnement virtuel ou de
    `node_modules/.bin` lancés par leur nom (`pytest`, `pip`, `tsc`) se résolvent dans le
    projet par construction et ne sont pas des noms que pi-claw connaît : ce sont des
    commandes ordinaires, demandées en `default` et `acceptEdits`, jugées par le classifieur
    en `auto`, comme sans ce contrôle.
  - Une ligne qui pose elle-même un `PATH` (`PATH=outils:$PATH cat f`, `export PATH=…`) ne
    change pas celui de pi : elle est demandée comme toute commande que pi-claw ne lit pas,
    et en `auto` le classifieur la juge, puisqu'elle montre ce qu'elle fait.
  - Le pi qui fait tourner la session et ce qui le lance sont protégés où qu'ils soient,
    dans le projet comme hors de lui (« Changes the pi this session runs, or what starts
    it ») : le script avec lequel pi a démarré, par le chemin donné et par celui que le
    noyau atteint, le paquet où se trouve le code de pi, et le dossier `bin/` du dépôt qui
    contient ce paquet sous `node_modules` avec son lanceur `bin/pi`. Le `bin/` du paquet
    pi-claw que la session charge l'est avec le reste du paquet.
  - En `bypass`, rien de tout cela n'est demandé. À savoir aussi : ce que pi lance de
    lui-même hors de tout appel d'outil ne passe par aucun contrôle (`git` pour le pied de
    page, `fd` et `rg --version` au démarrage, `tmux`, le presse-papiers) ; un programme
    déjà présent sous un de ces noms dans un dossier du `PATH` situé dans le projet démarre
    avec pi, comme il démarrerait dans ton propre shell. Un programme qui écrit dans un tel
    dossier sans le nommer (`pip install`, `npm install`, `git checkout`, `tar -x`) n'est
    pas vu, comme toute écriture qu'une commande ne nomme pas. Un nom que pi-claw ne
    connaît pas (`npm`, `python`, `make`, `curl`, `rm`) et que le `PATH` résout dans un de
    ces dossiers protégés reste une commande ordinaire : en `auto`, le classifieur la juge
    sans savoir où mène le nom.
  - Le `PATH` lu est celui du processus de pi. Si ton réglage `shellCommandPrefix` en donne
    un autre aux lignes (`export PATH=…`, `source .venv/bin/activate`,
    `eval "$(direnv export bash)"`), pi-claw ne le lit pas : les dossiers qu'il ajoute ne
    sont pas protégés et les noms n'y sont pas cherchés. Plus largement, pi-claw juge la
    ligne et non ce préfixe : un préfixe qui change de dossier, ou qui définit un alias ou
    une fonction sous le nom d'un programme, change ce que fait une ligne sans que les
    contrôles le voient. Active plutôt l'environnement avant de lancer pi.
  - Avec une entrée vide ou `.` dans le `PATH`, tout fichier exécutable du dossier de travail
    est un programme. À la racine du projet, en poser un n'est pas demandé en `acceptEdits`
    ni en `auto` : c'est la ligne qui le lance par son nom qui l'est. Ce que pi lance de
    lui-même hors de tout appel d'outil (`git`, `fd`, `tmux`, l'éditeur) n'est pas
    contrôlé, et prendrait ce fichier. Retire cette entrée de ton `PATH`.
  - Un chemin qu'une variable cache (`"$PWD/bin/cat"`, `$(pwd)/bin/cat`) n'est pas lu, ici
    comme ailleurs : la ligne est demandée comme toute commande en `default` et
    `acceptEdits`, et jugée par le classifieur en `auto`.
  - Ce contrôle suit chaque entrée du `PATH` à chaque décision qui peut changer quelque
    chose : environ 0,2 ms pour 30 entrées, 1,3 ms pour 200.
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

`~/.pi/agent/claw/permissions.json` :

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
- Une règle `deny` sur un dossier précis (`read(deploy/secrets/**)`) interdit aussi de déplacer
  ou de copier un dossier qui le contient (`mv deploy ailleurs`) : le contenu sortirait de la
  règle. Pour une règle d'écriture, copier par-dessus un tel dossier est refusé de même.

Les secrets usuels sont en `deny` d'origine : `.env`, clés privées, kubeconfig, `~/.ssh`,
`~/.aws`, `~/.kube`, `~/.gnupg`, et les magasins d'identifiants courants
(`~/.git-credentials`, `~/.netrc`, `~/.npmrc`, `~/.pypirc`, `~/.config/gh`,
`~/.config/gcloud`, `~/.docker/config.json`, `~/.azure`). Ajoute les tiens : la liste ne
devine pas les noms de tes propres fichiers de secrets. Les identifiants de pi (`auth.json`, `pi auth …`) sont interdits à l'agent en dur,
quelle que soit la configuration.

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

Un projet peut ajouter des règles `deny` et `ask` dans `.pi/claw/permissions.json`. Il ne peut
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
que le dossier existe ou non (`mkdir -p gen/secret/sub` est refusé sous `edit(**/secret)`), au
prix de refuser aussi une ligne dont un mot ressemble seulement à un tel chemin (`perl -pi -e
's/secret/public/g' Makefile`). Et derrière une commande qui peut écrire sur la même ligne, ou
un autre appel du même message, un dossier compte qu'il existe ou non, puisqu'il a pu être créé
entre-temps, lui ou un lien vers lui : `ln -s deploy d && cat d/kubeconfigs/prod.yaml` est
refusé, `npm test && sed -n '/.env/p' Dockerfile` aussi. Un dossier dont le nom n'est pas du
texte valide compte toujours. Une règle `ask` sur un chemin vaut aussi pour les fichiers qu'une
ligne de shell nomme (`cp charge.js greffons/x.js` sous `edit(greffons/**)`).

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
fait demander chaque commande git, refusée en mode `plan`.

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

`/permissions rules` liste les règles en vigueur.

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
`post-index-change`. Il en va de même de chaque dépôt extrait à l'intérieur (un
sous-module) et de chaque dépôt de sous-module gardé sous `.git/modules`, extrait ou non,
où que son nom mène (sous le dépôt d'un autre sous-module aussi) : git y regarde avec la
configuration et les hooks de ce dépôt-là. Un dépôt ne doit rien lire non plus qui ne soit
pas à lui : s'il emprunte ses objets à un autre dépôt (`objects/info/alternates`, ce que
laissent `git clone --shared` et `--reference`), ou si ses objets, ses refs, une branche,
son index sont un lien qui sort de son dossier git, `git log -p` afficherait l'historique
de cet autre dépôt. Les chemins qu'un dépôt nomme (un fichier `.git`, `commondir`,
`core.worktree`, `core.hooksPath`) sont suivis comme git les suit, liens compris, et lus
comme git les lit : un blanc que git garde fait partie du nom, `~` est ton dossier
personnel, `~autre` celui d'un autre compte, que pi-claw ne cherche pas. Un dossier `.git`
que git lui-même écarterait (sans `refs`, avec un `HEAD` qui ne nomme rien ou dont le nom de
branche commence au-delà de ce que git en lit, avec un `objects` ou un `refs` où l'on ne
peut pas entrer) n'est pas tenu pour le dépôt : git irait en chercher un autre autour. Une
option ou une clé qui fait regarder dans les sous-modules (`--submodule`, `diff.submodule`,
`--recurse-submodules`) n'est pas de la lecture seule. Sinon chaque
commande git te revient, dans tous les modes, `bypass` compris, et elle est refusée en mode
`plan` ; la raison affichée nomme ce qui gêne (« its configuration holds core.fsmonitor »).
C'est le cas d'un dépôt dont la configuration locale porte des filtres (git-lfs installé
avec `--local`), `core.fsmonitor`, un pager, un fichier à lire (`core.excludesFile`,
`blame.ignoreRevsFile`) ou une clé que pi-claw ne connaît pas ; d'un clone partiel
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
la commande touche : une règle `deny` de lecture qui le couvre refuse la commande. De
même `git commit`, `git tag` ou `git notes` ne prennent ce que la ligne leur donne en
entrée pour un message que si chaque mot de la ligne est connu pour n'ouvrir aucun
éditeur : le message donné (`-m`, `-F`, `-C` ; `--no-edit` pour `git commit`) et les
options courantes (`-a`, `-q`, `-s`, `--amend`, `--allow-empty`, `--author`…). Avec tout
autre mot (`-e` ou `--edit` même abrégé, `-p`, `--interactive`, `git tag --no-edit` sans
message) un éditeur peut s'ouvrir, et un éditeur exécute ce que les touches qu'on lui
envoie composent : la ligne te revient alors dès qu'une règle `deny` ou `ask` porte sur
une commande. Ta configuration globale, elle, est la tienne :
elle n'est pas examinée. `git remote show origin` interroge l'autre machine : il te
revient, `git remote show -n origin` non. De même, une variable ou une option qui envoie
git lire ailleurs (`GIT_DIR=…`, `HOME=…`, `--git-dir`, `-C` vers un autre dépôt) te revient
dans tous les modes, `bypass` compris, parce qu'un alias défini là-bas pourrait lancer une
commande qu'une règle `deny` interdit.

Cette liste n'est pas tenue de mémoire : `task guarantee` lance pour de bon, sous `strace`
et sans réseau, chaque ligne que le moteur laisse passer sans question (toutes les options de
chaque programme, des milliers d'écritures d'un même chemin, des globs, des opérateurs) dans
un projet piégé, et vérifie ce qu'elle a réellement ouvert, écrit et exécuté. Pour git, il
règle chaque clé tenue pour inoffensive sur des valeurs qui se verraient si git en tenait
compte, plante tous les hooks, un sous-module, un clone partiel, et relance les commandes
git de la liste. Il compare aussi, sur 2 432 états d'un dossier `.git`, le dépôt que pi-claw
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
pi renvoie tout ce qu'il a écrit sur sa sortie d'erreur : pi-claw n'en garde que ce qui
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
- en mode `bypass`, une commande déguisée par ce que le texte ne montre pas (variables,
  `eval`, substitution de commande) échappe aux règles `deny` sur bash, qui lisent le texte
  de la commande ; de même une recherche récursive (`grep -r motif ~`) ou une copie par un
  autre outil que `mv` et `cp` (`rsync`, `tar`) atteignent des fichiers interdits sans les
  nommer ;
- lancer un autre agent te revient toujours quand son programme ou son paquet est reconnu
  (`pi`, `claude`, `codex`, `npx @anthropic-ai/claude-code`…) : c'est une liste de noms, un
  agent inconnu d'elle passe pour une commande ordinaire ;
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
  à rien ne nomme aucun fichier (`ls *.pem` dans un projet sans `.pem`), sauf si une
  commande d'avant sur la ligne a pu en créer un ; le dossier que bash parcourt pour
  chercher reste lu. Pour les autres programmes le texte du glob est jugé comme un chemin,
  parce qu'ils peuvent le faire correspondre eux-mêmes : `rm -f *.pem`, `git diff -- '*.pem'`
  et `--exclude=*.pem` d'un programme inconnu sont refusés là où une règle couvre ce texte.
  Un script confié à un shell est lu comme la ligne elle-même, de quelque façon qu'il lui
  arrive : `bash -c '…'`, un here-document ou une here-string, `eval`, `trap`, `source
  /dev/stdin`, la chaîne de `env -S` ; ce qu'un `echo` ou un `printf` de la ligne lui envoie
  par un tube (`echo 'cat .env' | bash`, que le shell soit juste derrière le tube, dans un
  groupe, une boucle, ou derrière un saut de ligne) ou par une substitution de processus (`bash
  <(echo …)`, `{ bash; } < <(echo …)`) ; ce qu'une substitution de commande met parmi ses mots
  (`bash -c "$(echo …)"`, `eval "$(…)"`) ; la valeur d'une variable ou d'un réglage de git
  qu'un programme peut exécuter (`GIT_SSH_COMMAND='…'`, `EDITOR='…'`, `git -c
  core.sshCommand='…'`, un alias qui commence par `!`) dès qu'elle contient une ligne de
  commande ; la ligne que `tmux`, `screen`, `rsync -e`, `watch`, `su -c`, `flock -c` donnent à
  un shell ; les recettes données à `make -f -` ; la valeur d'une variable que la ligne lance
  elle-même (`cmd='…'; $cmd`, `eval "$x"`). Un programme dont le nom finit par `sh` (`rbash`,
  `busybox sh`) ou nommé par un lien que pi-claw ne peut pas suivre (`/proc/self/exe`) est tenu
  pour un shell ; un script du projet nommé avec une extension (`./scripts/release.sh "…"`)
  n'en est pas un, ses arguments sont les siens, et plus loin sur la ligne un mot qui finit par
  `sh` n'est un shell que s'il reçoit une ligne par `-c` ou lit son entrée (`timeout 5 rbash -c
  '…'`, pas `npx vsce publish -m "…"`). Les mots qu'`echo` ou `printf` envoient à `xargs` ou
  `parallel` sont des fichiers de la ligne (`echo .env | xargs cat`). Les commandes d'une
  substitution sont lues qu'elle soit entre guillemets ou non (`echo "$(cat .env)"`), dans un
  here-document dont le délimiteur n'est pas entre guillemets, entre accents graves. Les
  fichiers qu'un script nomme, où il va et ce qu'il déplace sont ceux de la ligne.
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
  qu'il a là) ; un arbre de plus de 2000 entrées est demandé. Cela vaut pour `mv` et `cp`
  écrits avec les options que pi-claw connaît. `mv -t dossier source`, `cp -t`,
  `--target-directory` : le dossier nommé est la destination. Avec une option qu'il ne connaît
  pas (`--backup`), ou lancés par un autre programme (`env cp -r`), chaque opérande est à la
  fois une source et une destination, et les fichiers de l'arbre ne sont pas regardés un par un
  : seuls comptent les opérandes, et un dossier situé au-dessus de fichiers qu'une règle ancrée
  couvre. `cp -L`, `-H`, `--dereference` : les liens de l'arbre copié sont suivis, ce vers quoi
  chacun mène est un fichier de la ligne, et ses autres fichiers ne sont pas regardés non plus
  ; un arbre illisible ou de plus de 2000 entrées (pour toutes les copies de la ligne) te vaut
  une question. En mode `bypass`, `cp -rL sauvegarde/agent copie` sort donc un fichier du nom
  sous lequel une règle le couvre. La cible d'un `ln -s` relatif est lue depuis le dossier du
  lien, et un lien vers un dossier situé au-dessus de fichiers qu'une règle ancrée couvre (`ln
  -s ~ h`, `ln -s deploy d` sous `read(deploy/secrets/**)`) est refusé comme le déplacement de
  ce dossier : ses fichiers seraient lus sous un autre nom.
  Un mot dont pi-claw ne sait pas dire où il mène te vaut une question dès qu'une règle
  `deny` porte sur un chemin, dans tous les modes : un tilde qu'il ne sait pas nommer
  (`~autre/…`, `~2/…`), des accolades en partie entre guillemets ou qui donnent plus de 512
  mots, un tilde ou un `cd` sans dossier sur une ligne qui change `HOME`, un `cd -` ou un
  `~-` sur une ligne qui change `OLDPWD`, un glob sur une ligne qui change la façon dont
  bash lit les globs (`shopt`, `BASHOPTS`). Quand le dossier ne
  peut vraiment pas être établi (plus de seize dossiers sur une ligne, un `CDPATH` tenu
  dans une variable), un chemin relatif te vaut une question dès qu'il pourrait tomber sous
  une règle `deny`, dans tous les modes ; un glob relatif aussi, puisque les noms qu'il
  désigne là-bas ne sont pas connus. De même un glob dont pi-claw ne peut pas dresser la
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
| `browser` | pilote le navigateur Playwright pour vérifier une page ou un parcours |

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
par `-e` (pi-claw compris, si c'est ainsi que tu le charges) et tout ce que tu as exclu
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

## Ultracode

Écris `ultracode` dans une demande, ou lance `/ultracode <demande>`. L'agent reçoit une
méthode d'orchestration : explorer en parallèle, planifier, construire par tranches, faire
relire de façon adversariale, vérifier chaque constat, prouver par les tests. `/ultracode` seul
l'active pour toute la session.

Il s'appuie sur `codemode` : l'agent écrit un script qui lance des subagents en parallèle et
enchaîne les étapes, et seule la sortie du script revient dans son contexte.

## Exploration

- `grep`, `find`, `ls` sont activés en plus de `read` et `bash`. `grep` retire de ses résultats
  les lignes des fichiers qu'une règle `deny` de lecture couvre, `find` et `ls` leurs noms, et
  le résultat dit combien. Une ligne qu'aucun fichier présent n'explique est retirée aussi, et
  annoncée à part. Le contrôle d'un résultat est borné : 1 000 fichiers ou noms, et un travail
  fixe des règles `deny` de lecture (un tiers de seconde sur une machine au repos : de quoi
  vérifier 1 000 noms sous les règles d'origine et une centaine d'autres qui commencent par
  `**`, ou une trentaine écrites depuis un dossier, comme `read(deploy/secrets/**)` ; quelques
  noms seulement sous un fichier de règles énorme). Passé une borne, ou dès qu'un dossier du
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
- Playwright est connecté d'origine. Ses outils sont chargés à la demande par `tool_search`.
  Les outils d'observation (instantané, capture, console, réseau) sont autorisés ; naviguer,
  cliquer et saisir suivent le mode. Parmi les subagents, seul `browser` démarre le navigateur.
- `/explore <question>` répartit une question entre plusieurs agents `explore`.
- `/review` lance une revue adversariale du diff courant.

## Autres commandes

| Commande | Effet |
|---|---|
| `/todos` | liste de tâches de l'agent (aussi affichée au-dessus de l'éditeur) |
| `/mcp` | gérer les serveurs MCP |
| `/skill:pi-claw` | donne à l'agent le plan de cette configuration, pour qu'il la modifie avec toi |

## Dans une interface graphique : pi-gui

pi-claw fonctionne dans [pi-gui](https://github.com/minghinmatthewlam/pi-gui), vérifié en le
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
  pi-claw ne laisse pas ce drapeau assouplir le mode dans lequel tu as laissé le fil ;
- pi-gui vérifie sa propre version sur `api.github.com` au lancement, sans réglage pour
  l'empêcher ; `--disable-component-update` coupe la mise à jour des composants de Chromium.

## Ce qui sort du poste

pi-claw fait en sorte que pi ne contacte personne de lui-même. Le vérifier :

```bash
task egress
```

lance le pi du dépôt derrière un proxy local qui ne laisse rien sortir et liste chaque
tentative de connexion. Au démarrage interactif, il n'y en a aucune. `task egress -- --online`
montre ce que pi ferait sans pi-claw : vérification de version et catalogues de modèles sur
`pi.dev`. Si pi ne démarre pas (rien d'installé, un lanceur qui échoue, rien d'affiché sur son
terminal), la commande échoue en le disant au lieu de compter zéro.

| Ce qui est coupé | Comment |
|---|---|
| vérification de version, catalogues de modèles, ping d'installation vers `pi.dev` | `PI_OFFLINE` posé au chargement de pi-claw ; `enableInstallTelemetry` et `enableAnalytics` à `false` |
| aller-retour au registre npm à chaque session (serveur Playwright) | le serveur est lancé depuis ce dépôt (version épinglée), plus par `npx` |
| notification de mise à jour et audit de npm | `.npmrc` du dépôt |

Ce que pi-claw ne peut pas couper :

- les requêtes vers le provider de modèles que tu as choisi : elles portent le contenu de la
  conversation, donc le chemin du projet, un `User-Agent` `pi/<version>`, et chez Codex et
  OpenCode l'identifiant de session ; le renouvellement des jetons de connexion va au
  service d'authentification du provider ;
- un pi lancé en mode RPC par un autre programme (une interface graphique) demande ses
  catalogues à `pi.dev` avant de charger pi-claw : mets `PI_OFFLINE=1` dans l'environnement
  de ce programme ;
- devbox envoie de la télémétrie : `export DO_NOT_TRACK=1` dans ton profil shell la coupe ;
- le navigateur que Playwright ouvre est ton Chrome, avec son trafic propre.

Ne sortent que sur ta commande : `/share`, `/bug`, `/login`, `web_fetch` et `web_search`, et
`task update:models`, qui est le seul endroit où pi va chercher les catalogues de modèles des
providers connectés (`task pin`, qui change la version de pi du dépôt, passe par npm). pi renvoie aussi de
lui-même la dernière requête à ton provider pour garder son cache chaud (`cacheWarming`) :
rien ne part vers un tiers, mais mets `"cacheWarming": "off"` dans
`~/.pi/agent/settings.json` si tu ne le veux pas.

Pour laisser pi se comporter comme sans pi-claw le temps d'une session : `PI_CLAW_ONLINE=1 pi`.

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
un changement de version, `task check` dit si pi-claw tient encore. Aucune des deux ne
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
`/tmp/pi-claw-scratch/`, retiré à la fin (`scripts/scratch.mjs`) : `task test`,
`task test:e2e`, `task guarantee` et `task mutate` ne remplissent pas `/tmp`.

Le dépôt est chargé par pi depuis son emplacement : une modification d'extension s'applique au
prochain `/reload`.
