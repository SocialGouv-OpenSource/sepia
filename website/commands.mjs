// CLI command, reference section, French and English descriptions.
export const commands = [
  ['/login', 2, 'Connecter un fournisseur de modèles.', 'Sign in to a model provider.'],
  ['/model', 3, 'Chercher un modèle par son nom.', 'Find a model by name.'],
  ['/provider', 3, 'Changer de fournisseur en conservant la conversation.', 'Switch providers and keep your conversation.'],
  ['/provider list', 3, 'Voir les fournisseurs disponibles.', 'List available providers.'],
  ['/provider add', 3, 'Configurer un point de connexion personnalisé.', 'Configure a custom endpoint.'],
  ['/permissions', 8, 'Choisir quand pi doit demander ton accord.', 'Choose when pi needs your approval.'],
  ['/permissions rules', 8, 'Consulter les règles actives et leur origine.', 'See active rules and where they come from.'],
  ['/agents', 9, 'Voir les rôles disponibles et les agents en activité.', 'See available roles and active agents.'],
  ['/explore', 13, 'Ajouter une question à répartir entre plusieurs agents.', 'Append a question for multiple agents to explore.'],
  ['/review', 13, 'Faire relire les changements en cours.', 'Review the current diff.'],
  ['/ultracode', 12, 'Activer la coordination des agents pour la session.', 'Enable agent coordination for the session.'],
  ['/ultracode budget tools=40 agents=2 minutes=10', 12, 'Fixer les limites de la prochaine mission.', 'Set limits for the next run.'],
  ['/ultracode status', 12, 'Suivre les délégations et le budget consommé.', 'Track delegated tasks and budget usage.'],
  ['/ultracode stop', 12, 'Arrêter le coordinateur et demander l’arrêt de ses agents directs.', 'Stop the coordinator and ask its direct agents to stop.'],
  ['/todos', 14, 'Afficher la liste des tâches de l’agent.', 'List the agent’s tasks.'],
  ['/mcp', 14, 'Gérer les serveurs MCP.', 'Manage MCP servers.'],
  ['/skill:sepia', 14, 'Donner à pi le plan de la configuration de Sepia.', 'Give pi a map of your Sepia configuration.']
]
