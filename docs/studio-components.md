# Composants JavaScript pour le composeur Sepia

Dans un fil de la GUI, demande par exemple « Crée une roue des sujets dans
l’atelier. Je veux saisir une liste, avancer ou reculer d’un sujet et préparer
une question sur le sujet retenu ». L’agent peut demander le contrat et deux
exemples à `compose_ui` avec `action: "component_help"`, puis proposer le widget.
Dans **Composer l’interface → Galerie**, tu peux aussi ouvrir **Roue des sujets**,
lire son code et changer ses entrées. Le même éditeur est disponible sur chaque
bloc **Composant JavaScript**.

## Exemple prêt à importer

Colle ce JSON dans **Source** et choisis **Ajouter seulement les widgets**.
Ouvre **Aperçu**, puis **Essayer le code** au-dessus du message. Clique sur
**Démarrer** à mi-parcours pour compter uniquement les nouveaux mots.
Après **Appliquer**, le composant attend ton clic sur **Activer**.

```json
{
  "layout": {},
  "widgets": [
    {
      "id": "sprint",
      "title": "Session de rédaction",
      "slot": "composer",
      "body": {
        "kind": "component",
        "key": "session",
        "label": "Mots ajoutés",
        "inputs": ["words"],
        "script": "const words = data.words ?? 0;\nif (event === 'start') state.base = words;\nconst n = Math.max(0, words - (state.base ?? 0));\nreturn h('row', null, h('stat', {label:'Nouveaux mots'}, n), h('button', {event:'start'}, 'Démarrer'));"
      }
    }
  ]
}
```

## Écrire une fonction

`script` contient le corps d’une fonction JavaScript synchrone. Chaque rendu
démarre dans une nouvelle machine virtuelle QuickJS. Déclare dans `inputs`
uniquement ce dont la fonction a besoin. L’éditeur présente les entrées
disponibles, y compris les contrôles du même widget.

| Variable | Contenu |
| --- | --- |
| `data.words` | Nombre de mots si `words` est autorisé. Le texte du brouillon reste privé. |
| `local.topic` | Contenu du contrôle `topic` si `local.topic` est autorisé. Un contrôle peut être un champ, une liste à cocher, un curseur, etc. |
| `locale` | `fr` ou `en` |
| `theme` | `system`, `light` ou `dark` |
| `event` | Identifiant du bouton ou clé du contrôle utilisé, ou `null` lors d’un rendu automatique. |
| `value` | Nouvelle valeur d’un contrôle, ou `null` pour un bouton ou un rendu automatique. |
| `state` | Objet JSON propre au composant. Les modifications sont enregistrées lors d’une interaction locale, sauf pour la transformation d’une sélection. |
| `h(kind, props, ...children)` | Construit un bloc. Une fonction pure peut remplacer le nom du bloc. Elle reçoit les propriétés et le tableau `children`. |

Une entrée autorisée mais indisponible vaut `null`. Utilise `??` pour prévoir
une valeur de secours. Les entrées `local.*` désignent des contrôles du même
widget. Les calculs et la mémoire d’autres composants sont exclus.

Retourne un bloc ou un groupe de blocs Sepia. Les groupes sont `stack`, `row`,
`grid`, `fold` et `tabs`. Pour les contenus, utilise `text`, `heading`, `badge`,
`code`, `divider`, `stat`, `progress`, `chart`, `table`, `list` avec `items` et
`drawing` avec des coordonnées numériques. Les textes sont littéraux.
Les conditions et les calculs se font dans la fonction. Pour recueillir du texte
libre, ajoute un champ voisin dans l’éditeur et autorise son nom dans **Données
accessibles au code**.

```js
const Choice = ({ n }) => h("button", { event: "pick-" + n }, n);
if (event?.startsWith("pick-")) state.n = Number(event.slice(5));
const n = state.n ?? 3;
return h("stack", null,
  h("heading", { look: { size: "large", icon: "message" } }, "Nombre de pistes"),
  h("row", null, [2, 3, 5].map(n => h(Choice, { n }))),
  h("button", { insert: "Propose " + n + " pistes pour ", look: { emphasis: "primary" } },
    "Préparer " + n + " pistes")
);
```

### Contrôles dans le composant

Le code peut renvoyer des contrôles avec une clé `key` unique, un libellé
`label` et une valeur courante `initial`. Quand l’utilisateur agit, la fonction
reçoit la clé dans `event` et la nouvelle valeur dans `value`. Une case `check`
renvoie un booléen. Un choix `choice` renvoie un texte parmi ses `items`.
Un compteur `counter` et un curseur `slider` renvoient un entier. Le curseur
exige deux bornes `min` et `max`. Relâche-le pour valider la valeur.

```js
if (event === "copies") state.copies = value;
if (event === "double") state.double = value;
const n = state.copies ?? 2;
return h("stack", null,
  h("slider", { key: "copies", label: "Exemplaires", min: 1, max: 20, initial: n }),
  h("check", { key: "double", label: "En double", initial: !!state.double }),
  h("stat", { label: "Total", look: { size: "display" } }, state.double ? 2 * n : n)
);
```

Le composant décide de ce qu’il conserve dans sa mémoire. Ces clés ne
sont pas accessibles aux autres blocs. Une interaction avec une commande
disparue lors d’un rendu n’est pas rejouée.

### Apparence

Les blocs renvoyés par le code acceptent les mêmes styles que l’éditeur.
La propriété `colors` règle le fond (`paper`) et l’accent (`accent`) avec
deux variantes facultatives `darkPaper` et `darkAccent`. Les couleurs sont
au format `#rrggbb`. Les enfants héritent des couleurs de leur groupe.

| Propriété de `look` | Valeurs |
| --- | --- |
| `surface` | `card`, `quiet`, `tinted`, `outline` |
| `size` | `small`, `body`, `large`, `display` |
| `align` | `left`, `center`, `right`, ou `spread` pour une rangée |
| `font` | `system`, `serif`, `mono`, `rounded` |
| `spacing` | `compact`, `normal`, `airy` |
| `corners` | `square`, `soft`, `round` |
| `width` | `grow` pour partager la place d’une rangée, `full` pour occuper une rangée ou une ligne de grille |
| `icon` | Une icône de la liste de l’éditeur, par exemple `clock` ou `write`, sur un titre, texte, badge, indicateur ou bouton |
| `emphasis` | `primary` ou `quiet` sur un bouton |

Un bouton `event` relance uniquement son composant. Le nom commence par une
lettre minuscule ASCII, puis accepte des lettres minuscules, chiffres, tirets
et traits de soulignement, pour 40 caractères maximum. Un bouton `insert`
place du texte dans le brouillon visible, au clic de l’utilisateur. Les positions
`append`, `prepend`, `caret` et `wrap` fonctionnent aussi. Ajoute `suffix` pour
`wrap`. La sélection reste dans le composeur.

### Actions intégrées à Sepia

Pour proposer un choix de modèle, ajoute `"actions":["model"]` à la déclaration
du composant et renvoie `h("button",{action:"native",target:"model"},"Choisir")`.
Le bouton ouvre le sélecteur au clic. L’utilisateur garde le choix du modèle.
Une action absente de la déclaration invalide ce rendu.

Les [extensions du Studio](studio-plugins.md) peuvent réunir ce composant,
un formulaire et des fenêtres flottantes. Dans **Examiner et tester**, le test
isolé simule le premier affichage et jusqu’à quatre interactions. Il emploie
des valeurs fictives, y compris pour une éventuelle sélection. Il ne lance
aucune commande de l’interface et ne touche pas à la mémoire enregistrée.

## Transformer une sélection

Pour entourer un mot, une insertion avec la position `wrap` suffit. Pour un
traitement qui dépend du texte lui-même, ajoute `selection` aux entrées du
composant. Seul un clic sur un bouton `transform` lui donne le passage
sélectionné, de 1 à 4 000 caractères. Aux autres appels, `selection` vaut
`null`. Les autres parties du brouillon et les pièces jointes restent dans
le composeur.

```js
if (selection !== null) {
  return selection.split("\n").sort((a, b) => a.localeCompare(b)).join("\n");
}
return h("button", { transform: "sort" }, "Trier les lignes");
```

Le composant retourne un texte de remplacement de 1 à 8 192 caractères.
Les modifications de mémoire sont ignorées pour ce clic. Sepia refuse un
brouillon qui commencerait par une commande. Les deux versions sont présentées
avant toute modification. L’opérateur peut conserver l’original ou appliquer et
annuler le remplacement. Une nouvelle saisie, un changement de conversation ou
la suspension du composant invalide la proposition.

## Tester une suite de gestes

Dans l’éditeur d’un bloc **Composant JavaScript**, **Tester ce composant en
isolation** exécute la source sur des données fictives. Le test standard
essaie jusqu’à quatre interactions indépendantes. Pour vérifier ce qui se
passe au deuxième clic, ajoute des étapes dans **Scénario de test**.
Chaque étape cible un événement disponible dans le résultat précédent.
Le scénario remplace les essais indépendants pour ce composant.

Le compteur ci-dessous doit afficher exactement `1` puis `2`. Essaie de
changer la deuxième attente pour vérifier que l’erreur signale l’étape 2.

```json
{
  "kind": "component",
  "key": "count",
  "label": "Compteur",
  "script": "if(event==='next') state.n=(state.n??0)+1; return h('row',null,h('button',{event:'next'},'Ajouter'),h('text',null,String(state.n??0)))",
  "scenario": [
    { "event": "next", "expect": "1" },
    { "event": "next", "expect": "2" }
  ]
}
```

- Pour un bouton, saisis l’identifiant d’événement. Une transformation
  reçoit toujours la sélection fictive `abc`.
- Pour un contrôle, indique sa clé et une nouvelle valeur `value` compatible.
  Un compteur se déplace d’une unité. Un curseur reste dans ses limites.
- `expect` vérifie le texte complet d’un bloc de texte, de code, d’un titre,
  d’un badge, d’une statistique ou de la sélection transformée. Tu peux
  l’omettre pour vérifier uniquement l’exécution.
- Un scénario contient une à quatre étapes. Le test conserve la mémoire
  entre ces étapes et la détruit à la fin. Il n’insère rien dans le
  brouillon et n’appelle aucun bouton natif de Sepia.

Le scénario accompagne le code dans l’export. N’y mets que des données
fictives. Au cours d’un essai demandé par l’IA, Sepia renvoie la catégorie
`event` si le geste est indisponible ou `expectation` si le résultat diffère.
Les sorties du composant restent locales.

## Vérification et cycle de vie

- **Code JS** présente la source et les entrées. **Essayer le code** utilise une
  mémoire temporaire. Changer d’interface interrompt les rendus en cours.
- **Activer**, **Suspendre** et **Effacer la mémoire du composant** restent
  disponibles sur le widget installé. Renommer un champ autorisé ou changer
  son type demande une nouvelle activation. Modifier la source ou la liste des
  entrées demande une nouvelle activation. Les copies et les exports
  contiennent le code et les valeurs initiales. L’activation et les données
  personnelles sont conservées sur l’hôte séparément.
- L’agent reçoit une structure lors de `inspect`. Pour lui faire modifier le
  code existant, utilise **Joindre le code au brouillon**. Relis le code avant
  d’envoyer. Garde les secrets hors des widgets et des exports.
- Les erreurs de syntaxe ou d’exécution indiquent une ligne quand elle est
  disponible. Les exceptions peuvent contenir des saisies privées, leur texte
  reste dans la machine virtuelle. **Joindre le code pour correction** prépare
  un brouillon avec le code et le diagnostic affiché, sans les données de
  l’exécution. Relis le brouillon avant l’envoi.

## Limites techniques

Le moteur s’exécute dans un worker de la GUI. Chaque appel reçoit des données
sérialisées et renvoie une chaîne JSON validée par la page. La politique de la
page reste inchangée. Seule la réponse du worker autorise la compilation
WebAssembly. La page fournit les octets du moteur livré avec Pi. Le composant
n’a ni fonctions hôtes, ni accès au DOM, aux fichiers, au réseau ou à l’API Sepia.
Les modules npm, JSX, les nœuds React DOM et les plugins natifs DeepSeek ne sont
pas des formats importables.

Une composition accepte six composants au maximum. Chaque programme accepte
12 entrées et 12 000 caractères de source. L’état reste sous 4 Kio, 256 valeurs et
cinq niveaux. Le résultat doit tenir en 24 576 caractères de JSON et 64 blocs sur
six niveaux. Un plafond de mémoire de 4 Mio s’applique au moteur invité. Un
compteur d’instructions et une échéance limitent les calculs. La page arrête
le worker s’il ne répond plus. Les autres widgets restent disponibles.
