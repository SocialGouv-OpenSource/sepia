# Personnaliser Sepia depuis la conversation

## Ce qu’on peut comparer

La [démonstration de DeepSeek Harness](https://deepseek.com/en/harness/)
part d’une demande de Pomodoro flottant. L’agent choisit un emplacement,
écrit le plugin, l’installe, l’ajuste et vérifie son état. C’est le fil
conducteur de cette comparaison. La référence technique est la
[révision publique du 17 décembre 2026](https://github.com/deepseek-ai/deepseek-harness/tree/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b).
Les liens ci-dessous conservent cette révision.

La comparaison porte sur les tâches qu’une personne peut réaliser dans
l’interface graphique. Les documents et les contrats de DeepSeek servent
de référence. Les essais de Sepia emploient un fournisseur de test qui
reproduit les appels d’outil. Ils vérifient les opérations du produit.
La capacité d’un modèle donné à inventer le bon widget du premier coup
reste à évaluer avec ce modèle.

## Cinq parcours à reproduire

| Parcours | Dans Sepia | Différence à connaître |
| --- | --- | --- |
| [Remplacer le composeur selon le contexte](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-conversation/README.md#temporary-composer-entries) | Dans **Créer → Gérer les extensions → Exemples**, essaie **Préparer une demande**. Le formulaire prend la place du champ. **Revenir au message** retrouve le brouillon. Dans **Composeur**, déplace les commandes et les widgets, puis ajoute des variantes. | Treize éléments natifs sont disponibles. Cinq conditions permettent de choisir une extension puis sa variante interne. L’utilisateur peut régler leur priorité ou n’activer que les widgets. Un formulaire prépare un brouillon. L’envoi et l’interruption restent sous contrôle de l’utilisateur. |
| [Déplacer et regrouper des panneaux](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-dockkit/README.md) | Détache un widget, redimensionne sa fenêtre, garde sa position ou ancre-le. **Créer → Organiser les widgets** permet de réunir des widgets personnels en onglets ou volets, de les déplacer entre groupes et de les dissocier. **Annuler** et **Rétablir** restent disponibles avant l’aperçu. | Onze emplacements et des groupes imbriqués. Le cadre de déplacement est la conversation. Les actions de secours et les questions restent accessibles. |
| [Composer des emplacements](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-slots/README.md) et [relier les réglages](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-settings/README.md) | Active **Cap de la séance** puis **Concentration**. L’objectif rejoint le minuteur. Suspends **Concentration** dans **Mes extensions** et retrouve l’objectif dans l’atelier. Dans **Bureau de rédaction**, trois valeurs alimentent deux widgets. | Une extension peut accueillir le widget d’une autre sans obtenir ses saisies. Les liaisons de données restent dans le même ensemble et la même portée. Avec l’accord des deux widgets, un bouton peut aussi cocher une case ou faire varier un compteur ou un curseur. Huit actions natives et les entrées des programmes ont des autorisations explicites. |
| [Créer, installer et contrôler depuis le fil](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/docs/tool-catalog.md#plugin_manager) | Demande un minuteur inédit. L’IA peut examiner la structure, proposer le code, demander un essai, le corriger, demander l’installation puis un bilan de la fenêtre. Chaque décision est indépendante. | Les programmes passent par QuickJS et des gestes simulés. Le bilan partagé indique aussi si le composeur de l’extension est utilisé. Les notes et le texte du message restent hors du bilan. |
| [Gérer des extensions](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-plugin-manager/README.md) et [retrouver une version](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-plugin-market/README.md) | Dans **Extensions**, charge un manifeste, compare les accès, active une extension ou un seul widget, conserve une version puis rétablis-la. Partage une extension ou plusieurs versions dans un catalogue. | Les échanges passent par des fichiers et du texte vérifiés localement. Les formats `sepia.plugin/1` et `sepia.catalog/1` sont propres à Sepia. Une mise à jour révoque les autorisations de l’ancienne version. |

## Quatre essais pour juger le résultat

1. **Partir d’une idée.** Demande « Suggère un outil pour suivre quatre
   séances de rédaction. Je veux encore choisir où il ira. » Sous la
   réponse, déplace l’idée vers une fenêtre flottante. Personnalise la
   demande, puis compare le brouillon à ce que tu voulais envoyer.
   [DeepSeek propose aussi la création après une réponse](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-creation-recommendations/README.md).
   Dans Sepia, la carte attend un envoi manuel.
2. **Demander une vraie modification.** Essaie « Crée mon Pomodoro avec
   quatre séances de 25 minutes, trois pauses de 5 minutes, une préférence pour
   afficher le nombre de mots et un bouton de bilan. Fais-moi examiner l’installation puis vérifie
   l’affichage. » Demande ensuite de masquer le nombre de mots. La carte
   de préférences doit laisser le manifeste intact.
3. **Vérifier la séparation des données.** Dans **Bureau de rédaction**,
   donne un sujet au brouillon et une note personnelle au widget. Prépare
   le plan. Vérifie que le sujet figure dans la consigne et que la note
   reste dans le widget. Change de fil puis reviens. Réduis la largeur
   de la fenêtre sous 720 pixels pour essayer le composeur compact.
4. **Récupérer après une erreur.** Demande un compteur programmable avec
   deux incréments et un résultat attendu à chaque geste. Refuse un essai
   puis vérifie qu’il n’y a pas d’installation. Demande un nouvel essai,
   autorise-le et fais corriger le premier geste qui échoue. Conserve une version dans le
   catalogue, puis retrouve-la sans restaurer toute l’interface.

## Où s’arrête l’équivalence

Le Studio sait combiner 28 types de blocs, 29 données et indicateurs
d’affichage, des composants programmables et des emplacements nommés.
Il permet de comparer jusqu’à quatre propositions, de tester une suite de
gestes et de reprendre une version sans effacer les autres extensions.
Ces possibilités se vérifient dans Sepia. Elles ne constituent pas une
mesure de supériorité sur un autre logiciel.

Le système de [composants de DeepSeek](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-slots/README.md) expose aussi
des fabriques, des chaînes et des enveloppes de composants. Ses
[index de plugins](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/docs/user/guide/plugin-market.md) permettent
de retrouver des paquets distants. Sepia n’exécute pas un plugin Cordis,
un module npm ou un arbre React fourni par une extension. Le programme
d’un widget n’a pas d’accès direct au DOM, au terminal, aux identifiants
ou au réseau. Une extension qui dépend d’un service externe demande une
intégration distincte. La création en tâche de fond et les raccourcis
système des deux applications ont également des comportements différents.

## Comment contrôler les parcours

Les essais ci-dessous utilisent des données fictives. Ils ne nécessitent
aucune clé de fournisseur.

| Niveau | Points vérifiés |
| --- | --- |
| [Contrat et persistance](../test/studio.test.ts) | Références entre widgets, collisions, limites, versions, changement concurrent d’une préférence, refus et autorisations. |
| [Interface et événements](../test/gui-studio.test.ts) | Interactions au clavier et au pointeur, brouillons, composants isolés, liaison des champs, consentement et changement de fil. |
| [Dialogue avec le moteur](../test/e2e/gui.e2e.ts) | Appels `compose_ui`, reprise après reconnexion, contrôle des réponses et décision unique. |
| [Navigateur Chromium](../test/e2e/gui-browser.e2e.ts) | Les cas dont le titre commence par « Studio » couvrent le Pomodoro, le bureau de rédaction, la modification du composeur, le changement de largeur et la restauration d’une version. |

Les [extensions du Studio](studio-plugins.md) et les
[composants JavaScript](studio-components.md) décrivent les formats, les
limites et les données de chaque opération.
