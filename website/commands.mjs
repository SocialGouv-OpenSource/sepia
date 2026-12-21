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

// Paths to comparable tasks in the desktop app. These are not slash-command aliases.
export function appPath(command,t) {
  const providers = t('Réglages → Profils → Fournisseurs et modèles','Settings → Profiles → Providers & models')
  const add = providers + t(' → Ajouter un fournisseur',' → Add a provider')
  switch (command) {
    case '/login': return add
    case '/provider list': return providers
    case '/provider add': return add + t(' → Adresse personnalisée / LiteLLM',' → Custom endpoint / LiteLLM')
    case '/model':
    case '/provider': return t('Modèle → Choisir le modèle, sous le message','Model → Choose the model, below the message')
    case '/permissions': return t('Mode, sous le message dans un fil actif','Mode below the message in an existing conversation')
    case '/agents': return t('Atelier → Arrière-plan → Agents pour suivre les agents lancés','Workshop → Background → Agents to track running agents')
    case '/todos': return t('Atelier → Tâches','Workshop → Tasks')
    case '/explore': return t('Demande dans le fil de répartir la recherche entre deux agents.','Ask in the conversation to split the research between two agents.')
    case '/review': return t('Demande une relecture dans le fil. Atelier → Modifications montre les changements de la session.','Ask for a review in the conversation. Workshop → Changes shows this session’s edits.')
    case '/ultracode': return t('Écris « ultracode » sans barre oblique dans ta demande pour cette mission.','Include “ultracode” without a slash in your request for this run.')
    default: return command.startsWith('/ultracode ')
      ? t('Tu peux aussi saisir cette commande dans le fil.','You can also enter this command in the conversation.')
      : ''
  }
}
