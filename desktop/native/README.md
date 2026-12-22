# Sepia sur macOS et Windows

Ces paquets de qualification sont réservés aux essais sur des comptes jetables. Ne pas les proposer au téléchargement public. L’application embarque Node, Pi, les extensions Sepia et trois programmes Go. L’utilisateur final n’a besoin ni de Node ni de Go ni de Devbox. Les outils de compilation ci-dessous sont réservés au constructeur.

## Qualification manuelle dans GitHub Actions

Les paquets produits avant le passage de `fork` à `spawn`, notamment ceux du commit `00e0167`, sont à écarter. Les tests précédents du moteur sous Node ne prouvaient pas que la fenêtre Electron pouvait le démarrer. Dans [Electron 45.8.2](https://raw.githubusercontent.com/electron/electron/v45.8.2/lib/node/init.ts), la protection `RunAsNode` désactivée interdit `child_process.fork()`. La fenêtre lance désormais le Node embarqué par son chemin absolu avec un canal IPC. La protection reste désactivée.

Le point d’entrée [desktop-qualification.yml](../../.github/workflows/desktop-qualification.yml) accepte uniquement une demande manuelle sur `main` de `SocialGouv-OpenSource/sepia`. Le premier job vérifie ces deux conditions sans lire le code. Il appelle [desktop-native.yml](../../.github/workflows/desktop-native.yml) du même commit. Aucun démarrage sur push, demande de fusion, étiquette ou publication. Aucun champ de saisie, jeton fournisseur ou secret de distribution à configurer.

[Exécutions de qualification sur main](https://github.com/SocialGouv-OpenSource/sepia/actions/workflows/desktop-qualification.yml?query=branch%3Amain). Vérifier que les trois jobs réussissent pour **le même SHA**. Les noms ci-dessous sont réservés au chantier Pages. Il n’existe aucun lien de téléchargement créé par ce workflow.

| Machine hébergée par GitHub | Cible vérifiée | Fichier construit et installé dans le job | Job |
| --- | --- | --- | --- |
| `macos-26` | Mac Apple Silicon, Node arm64 | `Sepia-macOS-arm64.dmg` | `qualify / darwin-arm64` |
| `macos-26-intel` | Mac Intel, Node x64 | `Sepia-macOS-x64.dmg` | `qualify / darwin-x64` |
| `windows-2025` | Windows x64, volume NTFS | `Sepia-Windows-x64.exe` | `qualify / win32-x64` |

La [documentation GitHub](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) exige que le point d’entrée existe sur la branche par défaut du dépôt distant. Avant de déclencher, comparer la tête distante au commit relu, contrôler les deux workflows et les scripts qu’ils appellent. Ouvrir **Actions → Qualify Sepia desktop packages → Run workflow**, sélectionner **main** et vérifier le SHA effectif. La commande équivalente est `gh workflow run desktop-qualification.yml --repo SocialGouv-OpenSource/sepia --ref main`.

Chaque job dispose de 50 minutes sur une machine hébergée par GitHub et poursuit ses contrôles si une autre cible échoue. Il reconstruit le paquet pour le commit demandé et le teste dans la même machine jetable. Une réussite ne qualifie pas les octets d’une autre construction. Pour un fichier déjà construit, utiliser `qualify.mjs` sur un hôte natif comme indiqué plus bas.

- Le contrôle compare les architectures du matériel, du runner, de Node, de la fenêtre installée, du Node embarqué et des trois exécutables Go. Un processus x64 sous Rosetta ne remplace pas un Mac Intel. Les scripts vérifient les sommes avant installation et comparent les modules de fenêtre et les routes installés aux sources.
- Chaque étape obligatoire doit réussir. Les tests portent sur les permissions, le stockage, le refus des liens, les sessions parallèles avec deux modèles locaux simulés, la reprise, deux lancements de la fenêtre et la fermeture des processus enfants. Un bureau indisponible ou un lien de test impossible à créer fait échouer le contrôle. Sous Windows, la désinstallation doit garder le profil et un fichier témoin adjacent.
- Consigner le SHA de la demande, le lien vers l’exécution, les machines, les noms stables et les résultats des jobs. Le contrôle de chaque somme SHA-384 s’effectue sur la machine de construction. Une signature ad hoc est contrôlée par `codesign` sur Mac. Developer ID, notarisation, Authenticode, protections au téléchargement et interactions manuelles avec le sélecteur restent des vérifications séparées.
- Les seules actions tierces sont celles de GitHub, fixées par SHA, avec `contents: read`, sans conservation des identifiants Git ni cache de dépendances Actions. Les sources sont celles du SHA demandé. Les paquets npm sont installés avec leurs verrous, scripts désactivés. Le script [ci.mjs](ci.mjs) fournit [Go 1.26.0](https://go.dev/dl/) à partir de l’archive vérifiée sans afficher l’environnement Go. Le build récupère ses dépendances Go via `proxy.golang.org` et `sum.golang.org`, Node sur `nodejs.org` et Electron sur GitHub.
- Sous Windows, le bootstrap contrôle l’archive NSIS 3.09 de SourceForge et le paquet `nsis-common` d’Ubuntu. Il en extrait uniquement le composant `zlib-amd64-unicode` manquant et vérifie aussi son empreinte. Les tests utilisent un dossier temporaire court sur NTFS, car [le disque de travail peut utiliser ReFS](https://github.com/actions/runner-images/blob/main/images/windows/Windows2025-Readme.md).
- Les annotations d’échec `Sepia` utilisent des noms de phases prédéfinis. Commencer le diagnostic par les statuts des étapes et ces annotations. Aucune somme de paquet à distribuer n’est produite en dehors des machines jetables. Les scripts de qualification ne transmettent ni profils, ni captures, ni transcriptions, ni sorties brutes du moteur. Aucun upload d’artefact, aucune release, aucun déploiement, aucune écriture sur le dépôt distant. Les paquets disparaissent avec leurs machines.

Contrôles légers hors GitHub, dans un checkout isolé après les installations npm décrites plus bas.

```sh
actionlint .github/workflows/desktop-qualification.yml .github/workflows/desktop-native.yml
node --test --test-concurrency=1 desktop/native/workflow.test.mjs
```

## Historique de la qualification initiale sur Linux

Résultats du 21 décembre 2026 pour la branche `codex/desktop-cross-platform`, base `4786ebb`. Les constructions ici ont été faites sur Linux x86-64. Les tests de la fenêtre sur OS natif sont encore nécessaires.

| Cible | Fichier stable pour Pages | Construction et contenu vérifiés | Installation et exécution | Signature |
| --- | --- | --- | --- | --- |
| macOS Apple Silicon | `Sepia-macOS-arm64.dmg` | HFS+ UDZO, Mach-O arm64, manifeste du moteur extrait conforme | Montage, installation et fenêtre sur Mac à tester | Exécutables ad hoc, aucun Developer ID, aucune notarisation |
| macOS Intel | `Sepia-macOS-x64.dmg` | HFS+ UDZO, Mach-O x86_64, manifeste du moteur extrait conforme | Montage, installation et fenêtre sur Mac à tester | Exécutables ad hoc, aucun Developer ID, aucune notarisation |
| Windows x64 | `Sepia-Windows-x64.exe` | NSIS Unicode x64 et PE32+ x64, manifeste installé conforme | Installation dans `C:\Applis été\Sepia` et désinstallation sous Wine 9. Dossier privé refusé sous Wine. Windows réel à tester | Installeur sans signature Authenticode de Sepia |
| Linux x64 | Paquet Wails existant, géré séparément | Tests ciblés Go et Node, contrôle TypeScript | Deux sessions Pi réelles, lecture dans le projet, deux modèles simulés, reprise et fermeture réussies sur le moteur de contrôle. Fenêtre Wails complète hors de cette série | Inchangé |

Chaque fichier a un compagnon `.sha384`. Les noms sont réservés, sans URL de publication. Les sommes contrôlent une copie par rapport à une référence de confiance. Elles ne prouvent pas l’identité de l’éditeur. Aucun workflow ne démarre ici, aucun téléversement, aucun secret de signature et aucun déploiement.

Les images DMG ont passé `7z t`. Les fichiers des moteurs extraits ont été comparés au manifeste SHA-384. L’entrée des applications, Node et les trois exécutables Go de chaque image portent le marqueur ad hoc. Le contrôle `rcodesign verify` sur l’entrée arm64 a signalé une erreur CMS. Le relevé du type de signature indique l’absence de CMS. La validation Apple par `codesign`, Gatekeeper et la notarisation restent ouvertes. Ne pas désactiver les protections du système pour accepter un paquet.

L’installeur initial a passé `7z t`. Le moteur installé sous Wine correspond aux 17 210 fichiers attendus. La désinstallation silencieuse a gardé le dossier témoin voisin. Le contrôle d’un projet local a fonctionné. Dans ce même environnement, le nouveau dossier de données n’a pas satisfait la condition d’une liste d’accès avec une seule entrée. Le programme s’est arrêté avant d’y écrire des données privées. Conserver ce refus et vérifier `TestPrivateDirectoryContract` sur NTFS avant de conclure sur Windows.

Les tests Go Windows de création, lecture, modification, liste, refus des chemins ambigus et des liens physiques passent sous Wine. Dans les deux tests de liens symboliques, Wine annonce une création réussie sans fournir le lien attendu au contrôle suivant. Ces deux cas restent en échec. La qualification exige un runner capable de créer de vrais liens symboliques dans le répertoire temporaire, indépendamment des droits de l’utilisateur final.

## Installer et utiliser après qualification

- Sur Mac, ouvrir le DMG de l’architecture correspondante, copier `Sepia.app` dans Applications puis lancer Sepia.
- Sous Windows, lancer l’EXE depuis le compte cible. Le chemin par défaut est `%LOCALAPPDATA%\Programs\Sepia`. Un raccourci est créé dans le menu Démarrer. Désinstaller une version existante avant réinstallation. La désinstallation conserve le profil.
- Choisir un projet local avec le sélecteur. Dans les réglages, configurer un fournisseur et choisir un modèle pour une nouvelle session. Les variables de clés du terminal ne sont pas reprises par le lanceur. Pour les essais automatisés, utiliser le fournisseur local synthétique.
- Ouvrir un autre fil, revenir à la première conversation, quitter puis la rouvrir dans l’historique. Une confirmation est demandée si des agents travaillent.

## Construction sur runners jetables

Préparer un checkout propre du même commit avec les fins de ligne du dépôt, un compte graphique neuf, Git, curl, Node **24.24.0**, Go **1.26.0**, et les outils de la ligne correspondante. Ne pas exécuter `npm ci` dans un répertoire partagé. Les dépendances de chaque constructeur lui appartiennent.

| Runner | Architecture effective du processus Node | Outils supplémentaires |
| --- | --- | --- |
| macOS Apple Silicon | `darwin-arm64` | Xcode et ses outils en ligne de commande, unzip, tar |
| macOS Intel | `darwin-x64` sur Mac Intel | mêmes outils |
| Windows x64 | `win32-x64` | PowerShell, tar.exe, NSIS 3.09 avec cible amd64-unicode. Si nécessaire, renseigner `MAKENSIS` avec le chemin absolu de makensis.exe |

Les étiquettes des [images des runners](https://github.com/actions/runner-images) peuvent évoluer. Conserver dans le compte rendu l’image et sa révision, l’architecture physique, la version de l’OS et le commit. Tester l’architecture Intel sur matériel Intel. Un agent d’exécution sans session graphique ne peut valider la fenêtre.

Depuis la racine du checkout propre, sur chaque machine, utiliser les mêmes commandes.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm ci --prefix desktop/native --ignore-scripts --no-audit --no-fund
node desktop/native/runner.mjs --disposable-host
```

Le runner construit le paquet, exécute les tests Go, vérifie les chemins, les permissions et la passerelle, puis lance la qualification du paquet produit. Il s’arrête à la première erreur. Il n’installe aucun outil sur l’hôte. Pour produire uniquement un paquet, utiliser `node desktop/native/build.mjs` après les deux installations npm. Pour qualifier une copie précise déjà construite, placer le paquet et sa somme dans le même dossier et utiliser la commande suivante sur l’OS cible avec un compte neuf.

```sh
node desktop/native/qualify.mjs --disposable-host "/chemin/vers/les paquets"
```

Le compte et le checkout sont jetables. La qualification refuse un profil Sepia existant. Les modules installés de la fenêtre, les routes et le point d’entrée du moteur doivent correspondre à ce checkout. Le scénario crée des projets et des données fictives dans un dossier temporaire. Les deux ouvertures de la fenêtre créent aussi le profil normal du compte de test. L’installation macOS est copiée via `ditto` sur disque après montage en lecture seule et contrôlée avec `codesign --verify --deep --strict`. L’installation Windows utilise le mode silencieux de NSIS et vérifie aussi la désinstallation.

Le test de moteur utilise la copie installée. Il lance deux sessions Pi, deux modèles servis sur la boucle locale, fait lire `démo.txt` par un agent, vérifie l’exclusion d’une seconde ouverture du même historique, redémarre, refuse l’ancien identifiant d’ouverture et reprend les messages avec le modèle choisi. Le test de fenêtre est distinct. Il exige l’apparition d’une fenêtre après le chargement des dossiers par l’interface authentifiée, puis sa fermeture, la fin des processus enfants et une deuxième ouverture. Le scénario automatisé ne clique pas dans le sélecteur du système. Vérifier également à la main ce sélecteur, le choix du modèle, la confirmation en cours d’activité, le retour au fil et le comportement de la version téléchargée avec les protections normales de l’OS.

## Construction croisée sous Linux x64

Les deux installations npm ci-dessus restent nécessaires. Le constructeur nécessite Python 3, 7z, unzip, tar et NSIS 3.09 pour l’EXE. Avec NSIS extrait dans une arborescence privée, définir aussi `NSISDIR` vers son dossier de ressources. Les versions de Node, Electron **45.8.2**, rcodesign **0.29.0** et zapp **1.7.1** ainsi que les sommes des distributions sont fixées dans `build.mjs`. Les téléchargements sont limités aux archives des éditeurs explicitement nommées dans ce fichier et aux dépendances des verrous npm et Go. Le répertoire de travail est `.scratch/desktop/`. Les composants vérifiés sont réutilisés depuis `.scratch/native-cache/`.

```sh
node desktop/native/build.mjs win32-x64
node desktop/native/build.mjs darwin-arm64 --cross-dmg
node desktop/native/build.mjs darwin-x64 --cross-dmg
(cd .scratch/desktop && sha384sum -c Sepia-{macOS-*.dmg,Windows-x64.exe}.sha384)
```

Sans `--cross-dmg`, une construction macOS sur Linux produit uniquement une archive du moteur. Les outils de disque et les installateurs peuvent intégrer des horodatages et des identifiants de volume. La procédure fixe les entrées et les étapes sans garantir des octets identiques entre deux constructions. Les chemins macOS natif et croisé utilisent des outils de création d’image distincts. Qualifier les fichiers exacts destinés à une diffusion. Une signature de distribution changerait leurs sommes et imposerait de les qualifier à nouveau.

## Contrôles Linux

Les suites de fournisseurs supposent un espace réseau privé où seule la boucle locale est active. Ici, le premier essai hors de cet espace a expiré sur la destination de test. La série rejouée avec le réseau isolé a réussi. Le dossier `resources` pour le dernier test se trouve dans le répertoire de préparation que la commande de construction affiche.

```sh
(cd carrier/cmd/desktop-project && go test -mod=readonly -count=1 .)
(cd carrier/cmd/desktop-store && go test -mod=readonly -count=1 .)
(cd desktop && go test -mod=readonly -p=1 ./internal/proxy ./internal/loopback ./internal/state)
node_modules/.bin/tsc --noEmit --pretty false
node --test --test-concurrency=1 test/desktop-{agent-permissions,folders,routes}.test.ts test/gui-{desktop,security,profiles,providers,sessions}.test.ts desktop/native/proxy.test.mjs
node --test --test-concurrency=1 test/session-durability.test.ts
node desktop/native/build.mjs linux-x64 --engine
resources=.scratch/desktop/linux-x64-XXXXXX/Sepia/resources
"$resources/engine/node" carrier/cmd/desktop-project/smoke.mjs "$resources/engine/pkg"
node carrier/cmd/desktop-store/smoke.mjs "$resources/engine/pkg/bin"
node desktop/native/guardian-smoke.mjs "$resources"
node desktop/native/smoke.mjs "$resources" --startup
```

Remplacer `XXXXXX` par le suffixe affiché. Les 119 tests d’interface, de chemins et de permissions, les 25 tests de durabilité et 4 tests ciblés du contenu embarqué et de lecture des fichiers ont réussi. Les deux modules Go du moteur et les trois modules Go Linux ci-dessus ont réussi. Le contrôle direct des quatre outils avec la version de Node et les fichiers assemblés a réussi sur un projet temporaire (chemins accentués, cible liée à l’autorisation, refus des liens multiples et des sorties de projet).

Le test de perte brutale du superviseur a aussi réussi sur Linux. Un processus témoin conserve le côté écriture d’un tube anonyme. Après arrêt forcé du superviseur isolé, le test exige la fin du tube en moins de cinq secondes. Le même test est inclus dans la qualification native.

Le mode `--startup` vérifie le moteur, le projet, les origines, le code à usage unique et les réglages sans démarrer d’agent. Le contrôle complet sans cette option a réussi le 21 décembre vers 17 h 39 à Paris, sur un cœur, sous le verrou de qualification et dans un espace réseau limité à la boucle locale. Il utilise le moteur assemblé avec les adaptateurs du système hôte Linux et le proxy de bureau, sans lancer de fenêtre. La commande portable du scénario reste la même dans les runners.

```sh
node desktop/native/smoke.mjs "$resources"
```

Les deux processus Pi ont utilisé des modèles synthétiques distincts du même fournisseur local. L’agent a lu le fichier accentué du projet avec l’outil de lecture. L’essai a vérifié le refus d’ouverture en double, le rejet des anciens identifiants après redémarrage, la restauration du modèle et des messages et la fermeture du moteur. Il ne valide pas les adaptateurs de stockage macOS et Windows ni la fenêtre Electron.

Les trois paquets initiaux contenaient les sources applicatives du commit local `b0cbeae`. Les commits suivants précisent les tests et la documentation. Ces résultats ne couvrent pas les versions ultérieures. Toute reconstruction impose de vérifier à nouveau ses propres sommes.

## Limites et frontières de confiance

- Linux conserve Wails, GTK, WebKitGTK, D-Bus et ses contrôles de descripteurs. macOS et Windows utilisent une fenêtre Electron sur la même interface et le même inventaire `desktop/internal/proxy/routes.json`. Le processus de rendu isolé reçoit des fonctions précises par le préchargement. La passerelle limite les destinations, les méthodes et les corps, et échange un code à usage unique contre une clé distincte de celle du moteur. Le moteur écoute uniquement sur la boucle locale. Il n’y a pas de serveur de commande exposé au réseau.
- La fenêtre démarre le Node embarqué par chemin absolu et contrôle le manifeste à chaque lancement. Le manifeste ne protège pas contre un remplacement de l’application entière. La confiance dans une distribution nécessite encore une signature d’éditeur. Le gardien est armé avant les travailleurs. Il maintient le groupe de processus dédié sur Mac et un [Job Object Windows](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects) avec fermeture des descendants à la perte de son dernier handle.
- Les données sont sous `~/Library/Application Support/Sepia` ou `%LOCALAPPDATA%\Sepia`. La configuration du fournisseur conserve le modèle de stockage privé existant de Pi. Aucun stockage dans le trousseau ou chiffrement supplémentaire n’est revendiqué. Les accès natifs exigent des volumes locaux, une identité contrôlée, des permissions privées et des fichiers ordinaires. Les sessions ont des verrous indépendants et les écritures périmées sont refusées. Les liens, jonctions, partages UNC, flux alternatifs, disques réseau et chemins ambigus ne sont pas pris en charge.
- Pour les agents, les opérations de projet disponibles sont `read`, `ls`, `write` et `edit` dans le projet courant, avec les règles de permission Sepia. Les lectures de texte sont limitées à 16 Mio et les listes à 10 000 entrées. Le shell, PowerShell, grep, find, LSP, l’application de modifications LSP et codemode restent désactivés. Les agents nécessitant ces outils sont limités. Les exigences d’isolation Linux et le stockage par broker sont refusés explicitement. Les fonctions de mesure et suppression privées qui dépendent du parcours Linux répondent par une erreur 501. L’ouverture de la session dans un navigateur externe est indisponible.
- Avant intégration, conserver les routes supplémentaires de Studio et réexaminer les différences avec la branche cible, les déclencheurs et les destinations des workflows. Les scripts de ce répertoire n’enregistrent aucun artefact à distance. Les profils, historiques, journaux de fournisseurs et magasins d’identifiants ne sont pas des artefacts de livraison.
