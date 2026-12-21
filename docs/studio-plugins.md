# Créer une extension Sepia

Une extension du Studio regroupe des widgets, des actions et, si tu le souhaites,
une disposition du composeur. Tu peux demander à l’IA de la créer depuis le fil
ou importer un manifeste local. Tout le parcours est disponible dans la GUI.

Pour situer ces possibilités par rapport à DeepSeek Harness, consulte les
[cinq parcours de personnalisation](studio-parity.md).

## Essayer l’atelier de rédaction

1. Copie le JSON ci-dessous. Ouvre **Créer → Gérer les extensions → Importer ou
   mettre à jour** et colle-le dans **Manifeste de l’extension**.
2. Choisis **Tester en isolation** puis **Examiner l’installation**. Ouvre
   **Examiner et tester**, lis les accès et choisis **Autoriser dans l’aperçu**.
3. Tape quelques mots. Dans la fenêtre flottante, choisis **Essayer le code**,
   change l’objectif et bascule entre le total et le pourcentage. Le composant
   reçoit le nombre de mots et la position du curseur d’objectif. Le texte du
   message reste dans l’éditeur. Le bouton de modèle ouvre un sélecteur.
4. Sélectionne un mot puis clique sur **Citer**. **Relire** ajoute une consigne
   en tête du brouillon. Relis le message avant de l’envoyer.
5. Pour le garder, clique sur **Installer en pause**, puis **Gérer les extensions
   → Autoriser et activer**. Clique sur **Activer** dans la fenêtre flottante
   pour le calcul JavaScript. Pour revenir à la disposition précédente, mets
   l’extension en pause.

```json
{
  "format": "sepia.plugin/1",
  "id": "atelier-redaction",
  "name": "Atelier de rédaction",
  "version": "1.0.0",
  "description": "Relire un texte, suivre sa longueur et ajuster son objectif.",
  "composer": {
    "rows": [
      [
        "model",
        "level",
        "context"
      ],
      [
        "editor"
      ],
      [
        "@redaction-actions",
        "create",
        "send",
        "abort"
      ]
    ]
  },
  "widgets": [
    {
      "id": "redaction-actions",
      "slot": "actions",
      "title": "Relecture",
      "chrome": "plain",
      "body": {
        "kind": "row",
        "children": [
          {
            "kind": "button",
            "label": "Relire",
            "action": "insert",
            "position": "prepend",
            "text": "Relis ce texte et signale les passages ambigus."
          },
          {
            "kind": "button",
            "label": "Citer",
            "action": "insert",
            "position": "wrap",
            "text": "« ",
            "suffix": " »"
          }
        ]
      }
    },
    {
      "id": "redaction-objectif",
      "title": "Objectif de rédaction",
      "slot": "floating",
      "frame": {
        "x": 94,
        "y": 8,
        "width": 330,
        "height": 326
      },
      "chrome": "quiet",
      "body": {
        "kind": "stack",
        "children": [
          {
            "kind": "slider",
            "key": "objectif",
            "label": "Objectif de mots",
            "min": 10,
            "max": 500,
            "initial": 120
          },
          {
            "kind": "component",
            "key": "compteur",
            "label": "Progression",
            "inputs": [
              "words",
              "local.objectif"
            ],
            "actions": [
              "model"
            ],
            "script": "const n = data.words ?? 0, goal = local.objectif ?? 120;\nif (event === 'unit') state.percent = !state.percent;\nreturn h('stack', null,\n  h('stat', {label: 'Brouillon'}, state.percent ? Math.round(100*n/goal)+' %' : n+' / '+goal),\n  h('row', null, h('button', {event:'unit'}, state.percent ? 'Mots' : 'Pourcentage'),\n    h('button', {action:'native',target:'model'}, 'Changer')));"
          }
        ]
      }
    }
  ]
}
```

## Format et limites

- Le format est `sepia.plugin/1`. Utilise un identifiant unique commençant par
  une lettre minuscule ASCII, puis des minuscules, chiffres, tirets ou traits
  de soulignement, jusqu’à 40 caractères. Renseigne un nom, une description
  et une version numérique à trois parties. Pour une mise à jour, conserve
  l’identifiant et augmente la version, par exemple de `1.0.0` à `1.1.0`.
- Chaque widget appartient à une seule extension. Les liens entre vues restent
  à l’intérieur de l’extension. Les données saisies, la mémoire d’exécution
  et les accords ne font pas partie du manifeste. Vérifie les libellés, les
  valeurs initiales et la source avant de les partager.
- L’interface complète accepte jusqu’à 12 extensions, 24 widgets, 192 blocs,
  6 composants JavaScript et 48 Kio de composition JSON compacte. Un fichier
  d’import peut peser jusqu’à 256 Kio avant la validation.
- `composer.rows` accepte jusqu’à huit lignes de dix éléments. Chaque commande
  apparaît au plus une fois. Les commandes disponibles sont `editor`, `hints`,
  `create`, `queue`, `send`, `abort`, `model`, `level`, `usage`, `context`,
  `attachments`, `profile` et `classifier`. Par défaut les images accompagnent
  le champ de message. Ajoute `attachments` pour les placer séparément.
  Un identifiant précédé de `@` désigne un widget de l’extension dans la zone
  `composer` ou `actions`. Pour un formulaire, garde au moins un widget et
  retire `editor`, `queue` et `send`. Un bouton `insert` remplit le brouillon.
- Dans la zone `floating`, `frame.x` et `frame.y` sont des pourcentages entiers de
  la place libre. La largeur va de 200 à 960 pixels et la hauteur de 120 à 900.
  Sepia réduit la fenêtre si la conversation est plus étroite. Le placement
  et l’ancrage sont modifiables sans redemander les mêmes accès.
- Un bouton `native` peut ouvrir les sélecteurs `model`, `level`, `profile`,
  les espaces de tâches `workspaces`, ou agir sur la navigation avec `details`,
  `workshop`, `latest` et `question`. La dernière commande rejoint la question
  ouverte. Seul l’utilisateur peut y répondre. Un composant déclare les cibles
  dans `actions`. Un bouton autonome demande un accord pour chaque clic.

## Installer un Pomodoro flottant

Dans **Créer → Gérer les extensions → Exemples**, choisis **Concentration**.
Tu peux aussi donner cette consigne à l’IA dans le fil.

> Prépare un Pomodoro flottant avec quatre séances de 25 minutes et cinq
> minutes de pause entre elles. Demande-moi de l’installer, puis vérifie
> que le widget est monté.

Le bloc suivant suffit pour le minuteur.

```json
{ "kind": "timer", "key": "session", "label": "Séance", "minutes": 25, "rest": 5, "rounds": 4 }
```

Dans l’éditeur, active **Alterner travail et pauses** pour régler les durées.
`minutes` vaut de 1 à 1 440. Pour une série, renseigne à la fois `rest`
(1 à 240 minutes) et `rounds` (2 à 12 séances). La dernière séance clôt la
série. Le bouton de passage prépare la phase suivante sans démarrer le
compte à rebours. Une phase terminée reste à zéro jusqu’à ton prochain clic.

Un minuteur partagé conserve son échéance quand tu fermes la fenêtre.
Modifier les durées ou le nombre de séances réinitialise la série. Comme
pour les autres contrôles, un aperçu ne modifie pas les valeurs enregistrées.

## Essayer un bureau de rédaction complet

Dans **Créer → Gérer les extensions → Exemples**, choisis **Bureau
de rédaction**. Installe l’extension puis autorise-la. Si une autre
extension fournit déjà le composeur par défaut, Sepia te prévient.
Sélectionne une condition pour garder les deux extensions actives.

1. Clique sur **Cadrer le texte** ou choisis la vue **Bureau de rédaction**.
   Renseigne **Sujet**, **Pour qui écris-tu ?** et **Format**. Le second
   volet reprend ces trois indications à mesure que tu les saisis.
2. Inscris une note de travail dans **Notes personnelles**. Le widget de
   cadrage ne la publie pas. Elle reste dans ce fil et cette fenêtre.
3. Déplace la séparation entre les volets. **Relecture** ouvre une liste
   que tu peux compléter. **Consigne** revient à l’aperçu.
4. Clique sur **Préparer le plan** ou **Préparer le texte**. Le composeur
   contient la demande à relire et les trois indications. Tu décides de
   l’envoyer. Sur petit écran, retrouve ces actions dans la vue ou avec
   les raccourcis `//plan` et `//texte`.
5. Ouvre un autre fil. Le sujet, les notes et la liste sont indépendants.
   La largeur des volets et la préférence de progression sont partagées.

Le bureau est une extension ordinaire `sepia-desk`. Le widget
`desk-brief` publie trois champs que lisent `desk-preview` et
`desk-tools`. Le widget `desk-view` regroupe le cadrage et la consigne.
L’emplacement nommé `sepia-desk.extras` peut accueillir un autre widget.
Le minuteur, par exemple, peut être ajouté au-dessous des volets.

## Ajuster les dimensions en direct

Ouvre **Créer → Ajuster les dimensions**. Sur un grand écran, fais glisser
les séparations des panneaux ouverts. Les touches gauche et droite les
déplacent d’un pixel, ou de dix avec **Maj**. **Entrée** rétablit leur largeur
de départ. Les poignées suivent la position des panneaux si tu as inversé
les colonnes.

Les curseurs règlent aussi la largeur du fil, la hauteur du composeur, les
arrondis et les tailles de texte. La prévisualisation garde les changements
provisoires. Vérifie le résultat avant **Appliquer**. **Dimensions par défaut**
ne change ni les polices ni les couleurs. L’éditeur **Disposition** propose
également une police et une taille distinctes pour le code des réponses.

L’IA peut proposer ces réglages avec `compose_ui`. Par exemple, cette
modification respecte les autres dimensions.

```json
{ "layout": { "sessionWidth": 270, "workshopWidth": 365, "codeFont": "mono", "codeSize": 16 } }
```

## Adapter le composeur au contexte

Dans **Créer → Composeur**, ajoute une disposition automatique. Choisis ses
commandes comme pour la disposition par défaut, puis règle sa priorité. La
première condition remplie l’emporte. Le bouton **Modifier le composeur**
ouvre directement la disposition visible.

```json
{
  "rows": [["editor"], ["create", "model", "send", "abort"]],
  "variants": [
    { "when": "attachments", "rows": [["attachments"], ["editor"], ["send", "abort"]] },
    { "when": "narrow", "rows": [["editor"], ["create", "send", "abort"]] },
    { "when": "running", "rows": [["editor"], ["queue", "abort"]] }
  ]
}
```

Le champ `when` accepte `narrow` (719 pixels ou moins), `attachments`
(pièce jointe), `questions` (question en attente), `running` (réponse en
cours) et `empty` (brouillon sans texte ni image). Chaque condition peut
apparaître une fois. Lorsque rien ne correspond, `rows` s’applique.

Un widget réservé à une variante apparaît avec elle et conserve sa saisie
quand elle disparaît. Pour le garder visible dans plusieurs dispositions,
ajoute son identifiant `@widget` à chacune. Si un formulaire devait masquer
le champ pendant ta saisie, Sepia garde le composeur d’origine jusqu’à ton
choix explicite. L’interruption reste accessible dans tous les cas.

### Faire cohabiter plusieurs composeurs

Dans **Créer → Gérer les extensions → Mes extensions**, le menu **Utiliser
le composeur de…** règle l’activation d’une extension sur cet appareil.

- **Par défaut** réserve la disposition de base à cette extension. Sepia
  annonce le nom de celle qui serait mise en pause.
- Une condition comme **Brouillon vide** active le composeur uniquement dans
  ce contexte. Les autres widgets de l’extension restent disponibles.
  Les contrôles réservés à ses lignes restent en mémoire, hors de la page
  et des raccourcis tant qu’ils ne sont pas utilisés.
- **Widgets seulement** laisse les widgets à leurs emplacements habituels.
  Choisis ce mode pour garder un tableau et utiliser un autre composeur.

Pour une extension déjà active, valide avec **Appliquer ce choix**. La liste
**Priorité des composeurs** montre l’ordre de sélection. La condition la plus
récemment validée passe en tête. **Donner la priorité à…** permet de choisir
la première sans toucher aux autres réglages. Sepia retient le premier
composeur compatible, puis applique ses variantes internes. Si aucun ne
correspond, tu retrouves le composeur par défaut ou ta propre disposition.

Par exemple, utilise **Préparer une demande** pour les brouillons vides et
**Bureau de rédaction** le reste du temps. Le formulaire te prépare un texte.
Quand le message contient du texte, les outils de rédaction prennent la
suite. Revenir volontairement au champ d’origine reste prioritaire.

Tu peux aussi demander « Active le formulaire uniquement quand mon
brouillon est vide ». L’IA peut proposer `mode: "empty"` dans une demande
`manage_plugin` d’installation ou d’activation. Les autres choix sont
`narrow`, `questions`, `running`, `attachments`, `widgets` et `default`.
La carte présente ce choix avant ta décision. Installer en pause n’active
aucune règle. La mise en pause, la mise à jour et la suppression retirent
la priorité locale. Le manifeste exporté ne la contient pas.

## Adapter un widget au contexte

Dans l’éditeur d’un bloc ou d’un emplacement, sélectionne **Afficher sous
condition**, puis **Contexte d’affichage**. Tu peux te baser sur la largeur
d’écran, le brouillon, une réponse en cours, une question ou une pièce jointe.
Sur un écran de 719 pixels CSS ou moins, cet emplacement affiche le résumé.
Au-delà, il affiche le tableau s’il est disponible.

```json
{
  "kind": "outlet",
  "label": "Suivi",
  "first": true,
  "entries": [
    { "widget": "resume", "when": { "key": "{{narrow}}", "equals": true } },
    { "widget": "tableau" }
  ]
}
```

Les valeurs `{{narrow}}`, `{{running}}` et `{{empty}}` sont des booléens.
Une image jointe suffit à rendre le brouillon non vide. Les programmes
déclarent les noms utiles dans `inputs` pour les lire dans `data`. Un
changement de contexte masque les autres branches tout en gardant les
saisies. Pour arrêter un composant, suspends son widget.

## Relier deux widgets

Demande à Sepia « Mets un champ Sujet dans une fenêtre flottante. Ajoute au
composeur un bouton qui rédige une demande à partir de ce champ. Garde des
sujets distincts pour chaque fil. » Tu peux aussi partir de deux widgets dans
**Créer → Widgets**. Ouvre celui qui doit lire la valeur et déplie **Lier des
widgets**. Choisis le **Champ source**, puis **Partager et relier le champ**.
Le sélecteur de données du texte, des calculs et des conditions propose ce
champ avec le nom local choisi. Essaie la liaison dans l’aperçu.

Le widget source annonce par exemple `"publish":["sujet"]`. Le destinataire
déclare `"links":[{"from":"notes","field":"sujet","key":"theme"}]`, puis
insère `{{local.theme}}` dans son texte. Un composant qui déclare
`"inputs":["local.theme"]` peut aussi le lire. Rediriger la liaison vers un
autre champ demande une nouvelle activation du composant.

Chaque widget accepte jusqu’à douze champs publiés et douze liaisons entrantes.
Seules les commandes de saisie peuvent être publiées. Un lien est en lecture
seule par défaut et ne peut pas être republié. Les deux widgets appartiennent à la même
extension ou sont tous deux personnels. Leur mode de conservation doit
coïncider. Une source désactivée ne fournit aucune valeur. Copier le widget
destinataire emporte la structure de ses sources. Les saisies restent privées.

### Un bouton du composeur coche une étape du tableau

Relie la case du tableau au widget du composeur, puis active **Autoriser les
boutons de ce widget à modifier…**. Dans le bloc **Bouton**, choisis l’action
qui inverse une case et sélectionne le champ lié. Dans l’aperçu, le bouton
porte le nom de sa cible. Vérifie que le tableau réagit, puis applique la
proposition. Suspendre le tableau désactive le bouton lié.

Dans le manifeste, les deux extrémités précisent leur accord. Le widget
`board` indique `"publish":["done"],"adjustable":["done"]`. Le destinataire
porte `"links":[{"from":"board","field":"done","key":"ready","adjust":true}]`.
Son bouton déclare `"action":"toggle","target":"ready"`. Avec un compteur ou
un curseur, utilise `"action":"step","target":"ready","value":5`. La valeur
reste dans les limites du champ. Seul un clic sur un bouton déclaré peut
déclencher la modification. Les textes, réglages et actions de remise à zéro
sont exclus. Les scripts lisent uniquement les entrées autorisées.

## Intégrer un widget dans un autre

Depuis l’éditeur du parent, ajoute le bloc **Emplacement de widgets** et
sélectionne **Intégrer le widget**. Place plusieurs enfants dans l’ordre
voulu. Chaque condition utilise les données du parent. Avec **Afficher
seulement le premier résultat**, une dernière entrée sans condition sert
de solution de repli.

```json
{
  "kind": "outlet",
  "label": "Outils de rédaction",
  "first": true,
  "entries": [
    { "widget": "photos", "when": { "key": "{{attachments}}", "atLeast": 1 } },
    { "widget": "conseils" }
  ]
}
```

Ici, le widget `photos` apparaît dès qu’une pièce jointe est présente.
L’enfant garde sa saisie quand la condition change. Un composant déjà
autorisé reste actif pendant ce changement. Les raccourcis des branches
masquées deviennent indisponibles. Désactiver le parent suspend tout le
groupe. **Rétablir l’emplacement initial** rend au widget sa place d’origine.

Un emplacement contient jusqu’à douze enfants du même groupe. Un widget
n’a qu’un parent, avec quatre niveaux au maximum. Les pages, les vues et
les widgets déjà utilisés dans une ligne du composeur gardent leur place.
Copier un parent inclut ses enfants et leurs liaisons.

## Faire coopérer deux extensions

Dans **Extensions → Exemples**, installe et active **Cap de la séance**.
Note un objectif dans l’atelier. Active ensuite **Concentration**.
Ton objectif rejoint le minuteur flottant. Mets Concentration en pause
pour le retrouver dans l’atelier, avec la même valeur dans le fil courant.

Pour construire cet assemblage, ajoute un bloc **Emplacement de widgets**
dans l’extension d’accueil. Donne-lui un **Nom public** unique, par
exemple `notes`. Dans l’éditeur d’un autre widget, ouvre **Rejoindre une
extension** et choisis l’emplacement. Tu peux aussi saisir les deux noms
avant d’installer l’hôte. Choisis l’emplacement de repli qui servira si
l’hôte est absent, suspendu ou désactivé.

```json
{ "kind": "outlet", "label": "Notes", "port": "notes", "entries": [] }
```

Le widget invité conserve sa propriété `slot`. Ajoute la propriété
`"mount": { "plugin": "sepia-focus", "port": "notes" }` au widget.
Une modification par `compose_ui` avec `"mount": null` le détache.
Le nom doit commencer par une lettre minuscule et contenir au plus
40 caractères parmi `a-z`, `0-9`, `_` et `-`.

Chaque extension garde son activation, ses données et ses autorisations.
Partager un emplacement ne permet pas de lire les champs de l’autre
extension. Les invités actifs sont triés par `order` avant les entrées
internes. Avec `first: true`, la première entrée interne peut donc servir
de contenu par défaut. Le plafond de douze enfants inclut les invités.
Les cycles, les doubles placements et les dépassements de profondeur
sont refusés avant application.

## Donner des préférences à une extension

Dans **Gérer les extensions → Mes extensions**, déplie **Préférences**.
Le minuteur **Concentration** permet par exemple de masquer le nombre de
mots du brouillon. Une extension en pause accepte ses réglages et reste
en pause. Pour un widget personnel, ouvre sa carte dans **Widgets**.

Dans l’éditeur d’un widget partagé, choisis **Où régler ce contrôle**
pour chaque case, choix ou curseur. L’option **Widget et préférences**
(`preference: "both"`) conserve le contrôle directement dans le widget.
**Préférences seulement** (`preference: "panel"`) réserve sa modification
au formulaire. Les préférences sont toujours visibles dans le formulaire,
même si le bloc appartient à une section repliée ou conditionnelle.

```json
{
  "kind": "stack",
  "children": [
    { "kind": "choice", "key": "tone", "label": "Ton", "preference": "panel",
      "items": ["Concis", "Détaillé"] },
    { "kind": "slider", "key": "pages", "label": "Pages", "preference": "both",
      "min": 1, "max": 8, "initial": 2 },
    { "kind": "button", "label": "Préparer", "action": "insert",
      "text": "Prépare le rapport. Ton {{local.tone}}, limite de {{local.pages}} pages." }
  ]
}
```

**Enregistrer mes préférences** applique toutes les modifications du
formulaire ensemble. Si un autre écran a modifié un même contrôle entre-temps,
recharge avant de recommencer. **Reprendre les valeurs par défaut** prépare
la réinitialisation. Enregistre pour la confirmer. Les choix sont conservés
sur cet appareil pour tous les fils. Le manifeste ne contient que les valeurs
par défaut. Les programmes autorisés qui déclarent ces champs en entrée
peuvent en lire la valeur comme celle de tout autre contrôle local.

Pour demander la modification dans le fil, ouvre **Mes extensions →
Widgets et réglages → Préférences → Régler avec l’IA**. Complète le
brouillon, par exemple « Masque le nombre de mots sous le minuteur ». Lis
la carte avec les nouveaux réglages. **Appliquer ces préférences et répondre**
les enregistre ensemble. Si un autre écran a modifié un de ces champs,
recommence sur les nouvelles valeurs. Un refus ne change rien.

Pour l’exemple **Concentration**, la demande de l’outil ressemble à ceci.

```json
{
  "action": "manage_plugin",
  "changes": {
    "operation": "configure", "id": "sepia-focus", "version": "1.1.0",
    "settings": [{ "key": "focus-timer.show-words", "value": false }]
  }
}
```

La demande peut porter sur 1 à 12 réglages distincts de cette extension.
Utilise un booléen pour une case, un entier dans la plage du curseur ou
la position d’un choix à partir de 1. La valeur `null` rétablit la valeur
par défaut. L’outil connaît le nombre de choix. Les intitulés des options
et les valeurs en cours restent dans la GUI. La réponse après acceptation
indique la version, l’identifiant et le nombre de réglages appliqués.
Cette opération laisse le manifeste et les autorisations intacts.

## Réorganiser des widgets sans modifier le fil

Ouvre **Créer → Organiser les widgets**. Ce choix apparaît dès qu’un
widget personnel est libre. Les onze emplacements sont représentés par
leur nom. Les groupes simples ont leur propre zone. Les widgets réservés
au composeur, les placements conditionnels, les emplacements nommés et
les extensions gardent leurs propres règles. Pour partir d’une extension,
utilise **Dupliquer**.

- Clique sur un widget et sur le nom d’un emplacement pour l’y placer à
  la fin. Tu peux aussi faire glisser le widget sur le nom.
- Pour le placer avant un autre, glisse-le sur cet autre widget.
  Au clavier, utilise les flèches haut et bas pour changer l’ordre.
- Pour les réunir, sélectionne un widget, choisis **Réunir · Onglets**
  ou une autre disposition, puis clique sur le second widget. Le groupe
  apparaît à la place du second. Les vues et les pages restent autonomes.
- Dans une zone de groupe, utilise les flèches pour réordonner les onglets.
  Glisse un widget vers le titre d’un autre groupe pour l’y ajouter. Tu peux
  aussi le sélectionner puis cliquer sur ce titre au clavier. Une rangée
  de deux volets garde sa largeur quand tu en sors un widget. Dépose un
  autre widget sur le titre pour occuper le volet libre. Un groupe peut
  contenir jusqu’à huit onglets ou deux volets.
- **Dissocier** retire un groupe simple de premier niveau et rend ses
  emplacements d’origine aux widgets. Un groupe imbriqué peut d’abord
  être déplacé sur un emplacement de premier niveau.
- **Annuler** et **Rétablir** parcourent les modifications locales.
  **Fermer** les abandonne. **Aperçu** te laisse essayer le résultat avant
  **Appliquer**. Tu peux encore comparer avec la disposition d’origine.

Si tu démarres depuis un aperçu, les gestes ne modifient que cet aperçu.
La suppression ultérieure d’un groupe dans **Widgets** libère ses enfants
à leurs emplacements précédents.

## Composer une vue avec deux widgets

Ouvre **Widgets → Réunir deux widgets** dans les réglages de l’interface.
Choisis deux widgets personnels, la disposition et la destination. Essaie
**Volets ajustables** dans une **Vue centrale**, puis **Créer le groupe**.
Après l’aperçu et l’application, les deux originaux n’apparaissent qu’à cet
endroit. **Retirer** sur le groupe libère les deux widgets, chacun avec ses
propres données et son emplacement d’origine.

La poignée se déplace à la souris ou avec les flèches gauche et droite.
Avec **Maj**, le déplacement se fait par pas de dix points. **Entrée**
rétablit le réglage initial. **Échap** annule un déplacement en cours.
Sous 511 pixels de largeur disponible, les volets s’affichent en colonne
et retrouvent leur proportion si l’espace s’agrandit.

L’IA peut assembler la même vue avec un bloc `split`. Sa clé mémorise le
pourcentage de largeur du premier volet. Il accepte exactement deux blocs
enfants. Avec deux widgets existants du même ensemble, le corps du groupe
peut prendre cette forme.

```json
{
  "kind": "split", "key": "width", "label": "Notes et tâches", "initial": 55,
  "children": [
    { "kind": "outlet", "label": "Notes", "entries": [{ "widget": "notes" }] },
    { "kind": "outlet", "label": "Tâches", "entries": [{ "widget": "tasks" }] }
  ]
}
```

## Préparer une demande depuis le composeur

Ouvre **Créer → Création guidée**. Choisis une idée de départ, son
emplacement et le résultat attendu. Avec **Atelier d’écriture**, essaie
une page à deux panneaux, puis saisis « Garde les notes à gauche et
ajoute une liste à cocher à droite ». Choisis une extension réutilisable
si tu veux pouvoir la partager.

Ouvre **Voir la demande complète** avant **Ajouter au brouillon**. Le
Studio ajoute le texte après ton message, sans l’envoyer. Tu peux encore
le modifier. Si tu changes de fil avant de l’ajouter, rouvre le guide sur
le premier fil pour la retrouver. **Effacer la demande** vide uniquement
le guide du brouillon courant. Les saisies par fil restent dans la fenêtre jusqu’au
rechargement. Les saisies communes sont enregistrées localement. Pour
demander plusieurs possibilités sans installer d’extension, choisis
**Trois variantes à comparer**.

Si tu veux juste une idée, demande « Suggère un widget pour suivre mes
séances. Attends que je choisisse où le mettre. » Une suggestion peut
apparaître sous la réponse. Choisis l’emplacement, puis **Personnaliser
cette idée**. Tu peux modifier le texte avant de l’ajouter au brouillon.
Ta demande commencée dans **Création guidée** reste séparée.

L’IA peut aussi recommander un exemple fourni avec Sepia. **Ouvrir dans
le Studio** ouvre un aperçu, ou le gestionnaire si l’extension est déjà
installée. **Adapter avec l’IA** prépare une demande à partir de l’exemple.
**Ignorer cette suggestion** masque la carte dans cette fenêtre.

Pour proposer cette carte, `compose_ui` accepte `action: "suggest_ui"` et
`changes` avec `idea` (une ligne de 320 caractères maximum) et `slot`, ou
`example` et `version` repris de `plugin_examples`. Seule la dernière
suggestion valide est retenue pour une réponse. Il faut une réponse
textuelle terminée pour afficher la carte. Ouvrir la carte ne lance
aucune génération ou installation en arrière-plan.

## Créer et corriger avec l’IA

**Créer → Créer une extension avec l’IA** prépare une demande. L’outil
`compose_ui` expose `plugin_help`, `inspect`, `check_plugin`, `test_plugin` et
`propose_plugin`.
La vérification contrôle les versions, les identifiants, les liens, le composeur
et les accès. Elle laisse intactes les propositions en cours.

Avec `test_plugin`, l’IA peut demander l’essai d’un manifeste avant de
proposer l’installation. La demande apparaît dans **À traiter**. Tu peux
retrouver le fil en attente après une reconnexion. Dans le fil, choisis **Vérifier le code et les accès
prévus**. **Tester et répondre à l’IA** lance cet essai sur données fictives.
L’IA reçoit le statut et, en cas d’échec, la catégorie de l’erreur, le numéro
du composant et du geste, et la ligne si elle est connue. Le geste 0 désigne
le premier affichage. Chaque nouvelle demande nécessite un accord. **Refuser le
test** termine la demande. Elle expire après 90 secondes sans réponse.

**Tester en isolation** exécute les [composants JavaScript](studio-components.md)
avec des valeurs fictives, dans le moteur du Studio. Le test vérifie le premier
rendu et jusqu’à quatre interactions par composant, y compris les transformations
d’une sélection fictive. Un [scénario de test](studio-components.md#tester-une-suite-de-gestes)
permet de vérifier une séquence précise avec mémoire entre les étapes.
Pour essayer les autres branches, ouvre l’aperçu.
Une erreur permet de joindre le manifeste et un diagnostic au brouillon.
La demande reste modifiable avant envoi. Un correctif peut garder la version
d’une proposition encore à l’essai. Une version déjà installée doit augmenter.

### Partir d’un exemple intégré

Dans **Extensions → Exemples**, clique sur **Adapter avec l’IA**.
Le texte ajouté au brouillon indique l’identifiant, la version et la langue
de l’exemple. Essaie « Garde les séances de 25 minutes, remplace le bilan
par une liste de trois objectifs et donne-moi un aperçu. »

Avec `plugin_examples`, le modèle peut consulter la liste des exemples
livrés avec Sepia. `changes` peut contenir `language` (`fr` ou `en`) et
`id` pour lire le manifeste public correspondant. Même si tu as modifié
une extension du même identifiant, la réponse utilise toujours l’exemple
fourni avec Sepia. Pour proposer directement l’original, `propose_example`
attend `id`, `version` et `language`. La prévisualisation et la décision
d’installation sont les mêmes que pour une création sur mesure.

## Conserver, partager et rétablir des versions

Dans **Mes extensions**, ouvre **Versions, partage et suppression** puis
choisis **Conserver cette version**. Le **Catalogue
local** accepte aussi un manifeste à conserver depuis l’onglet d’import, ou
un fichier contenant plusieurs extensions. Cherche un nom, un identifiant
ou un numéro de version. **Examiner la version** montre les accès, les
changements par rapport à la version installée et le code à tester.

Le bouton **Copier le catalogue** exporte les manifestes conservés. Le format
`sepia.catalog/1` contient un tableau `packages` de 1 à 24 manifestes
`sepia.plugin/1`, dans la limite de 192 Kio en JSON compact. Chaque couple
identifiant et version est unique. Une version différente doit recevoir un
nouveau numéro. L’import se fait en deux temps. Examine la liste, puis
choisis de conserver les versions. Ce choix n’installe aucune extension.

Le catalogue montre aussi les versions disponibles dans les douze dernières
modifications de l’interface. **Examiner le retour à cette version** ouvre
un aperçu de l’extension choisie dans l’interface actuelle. **Rétablir en
pause** conserve les autres widgets ainsi que les saisies encore compatibles.
La version rétablie demande de nouvelles autorisations. Seules les versions
que tu conserves explicitement restent disponibles une fois sorties de
l’historique.

Pour obtenir le même résultat par le fil, demande « Quelles versions de mon
extension restent disponibles ? Prépare un retour à la version 1.0.0. »
`plugin_versions` fournit à l’IA les identifiants et les numéros disponibles.
`propose_version` sélectionne une entrée par `source` (`history` ou `catalog`),
`id` et `version`. Le code archivé, les libellés et les saisies restent locaux.

## Activer quelques widgets seulement

Dans **Gérer les extensions → Mes extensions**, déplie **Widgets et réglages**.
Tu peux suspendre un widget ou ouvrir son éditeur. Une modification de
l’interrupteur reste propre à cette installation. Elle ne modifie ni le
manifeste ni les choix des autres utilisateurs. Changer de version rétablit
les réglages prévus par le paquet.

Tu peux aussi demander à l’IA de suspendre ou d’activer un widget précis.
L’opération `pause_widget` ou `enable_widget` de `manage_plugin` attend un
accord qui nomme le widget et la version de l’extension. L’activation d’un
widget laisse son parent et son extension dans leur état précédent. Si l’un
d’eux est suspendu, le widget reste inactif. Pour les composants JavaScript,
une reprise nécessite à nouveau **Activer**.

## Vérifier l’affichage dans cette fenêtre

Dans **Mes extensions**, choisis **Bilan local** pour voir où chaque widget
est monté et quels composants ont répondu. Une page fermée peut rester
hors de la page actuelle. Une condition ou un onglet peut masquer un
widget encore monté. Ouvre la vue attendue, puis refais le relevé pour
comparer. Ce contrôle ne démarre pas de programme et reste dans la fenêtre.

## Installer et vérifier depuis le fil

Essaie « Propose un compteur de progression. Après mon accord, installe-le et
vérifie son affichage. » Après `propose_plugin`, `manage_plugin` peut présenter
une carte pour cette seule extension. Lis le manifeste et les accès, puis
choisis de l’installer en pause ou de l’autoriser en même temps. Le JavaScript
reste à activer dans le widget. Une modification concurrente rend la carte
caduque. Les essais, le refus et l’expiration ne modifient pas l’installation.

Pour vérifier l’interface, ouvre la vue de l’extension et choisis **Relever
l’état**. Un widget monté est présent dans l’interface. Un onglet fermé
ou une condition peuvent le masquer. **Affichés** compte ceux qui occupent
une place dans la mise en page, même s’il faut faire défiler pour les voir.
Une page fermée peut contenir des widgets démontés. Le bilan distingue
aussi les programmes qui ont produit un rendu de ceux qui ont signalé une
erreur. Un programme en pause ne compte ni comme succès ni comme échec.

**Partager ce bilan** envoie ces compteurs, l’état d’activation, l’identifiant
et la version. Si l’extension fournit un composeur, le bilan dit aussi s’il
est utilisé. Si les compteurs ou ce choix ont changé, Sepia te demande de
relire un nouveau relevé. Tu peux refuser.

Les opérations de `manage_plugin` sont `install`, `enable`, `pause`, `remove`,
`verify`, `enable_widget`, `pause_widget` et `configure`. Chacune précise
`id` et `version` dans `changes` et attend une nouvelle décision dans la GUI. Pour les quatre premières, l’IA reçoit le
résultat de la demande, l’identité de l’extension et son état d’activation.
Un refus renvoie uniquement le statut du refus.

Les extensions restent locales. Elles ne chargent ni paquets npm, ni code
distant. Elles ne reçoivent aucun accès direct au DOM, au réseau, aux
identifiants ou au terminal. Un envoi exige une action de l’utilisateur.
