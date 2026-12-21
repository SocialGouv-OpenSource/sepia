// CLI command, English chapter ID, French and English descriptions.
export const commands = [
  ['/login', 'connecting-subscriptions', 'Connecter un fournisseur de modèles.', 'Sign in to a model provider.'],
  ['/model', 'switching-model-or-provider-during-a-session', 'Chercher un modèle par son nom.', 'Find a model by name.'],
  ['/provider', 'switching-model-or-provider-during-a-session', 'Changer de fournisseur en conservant la conversation.', 'Switch providers and keep your conversation.'],
  ['/provider list', 'switching-model-or-provider-during-a-session', 'Voir les fournisseurs disponibles.', 'List available providers.'],
  ['/provider add', 'switching-model-or-provider-during-a-session', 'Configurer un point de connexion personnalisé.', 'Configure a custom endpoint.'],
  ['/permissions', 'permission-modes', 'Choisir quand pi doit demander ton accord.', 'Choose when pi needs your approval.'],
  ['/permissions rules', 'permission-modes', 'Consulter les règles actives et leur origine.', 'See active rules and where they come from.'],
  ['/agents', 'subagents', 'Voir les rôles disponibles et les agents en activité.', 'See available roles and active agents.'],
  ['/explore', 'exploration', 'Ajouter une question à répartir entre plusieurs agents.', 'Append a question for multiple agents to explore.'],
  ['/review', 'exploration', 'Faire relire les changements en cours.', 'Review the current diff.'],
  ['/ultracode', 'ultracode', 'Activer la coordination des agents pour la session.', 'Enable agent coordination for the session.'],
  ['/ultracode budget tools=40 agents=2 minutes=10', 'ultracode', 'Fixer les limites de la prochaine mission.', 'Set limits for the next run.'],
  ['/ultracode status', 'ultracode', 'Suivre les délégations et le budget consommé.', 'Track delegated tasks and budget usage.'],
  ['/ultracode stop', 'ultracode', 'Arrêter le coordinateur et demander l’arrêt de ses agents directs.', 'Stop the coordinator and ask its direct agents to stop.'],
  ['/todos', 'other-commands', 'Afficher la liste des tâches de l’agent.', 'List the agent’s tasks.'],
  ['/mcp', 'other-commands', 'Gérer les serveurs MCP.', 'Manage MCP servers.'],
  ['/skill:sepia', 'other-commands', 'Donner à pi le plan de la configuration de Sepia.', 'Give pi a map of your Sepia configuration.']
]
