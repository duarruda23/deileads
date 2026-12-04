// Textos da área "common". en = texto original (Deileads); ptBR = tradução (padrão na Velar).
// Chaves com o prefixo "common." para não colidir com outras áreas.
export const en = {
  // Genéricos
  "common.loading": "Loading...",
  "common.close": "Close",
  "common.tryAgain": "Tentar de novo",
  "common.reloadPage": "Recarregar página",
  "common.user": "User",
  "common.readOnlyReason": "Read-only — your role can't {reason}",

  // Layout (menu lateral e cabeçalho)
  "common.openMenu": "Open menu",
  "common.closeMenu": "Close menu",
  "common.openAccountMenu": "Open account menu",
  "common.primaryNav": "Primary",
  "common.betaFeature": "Beta feature",
  "common.unreadOne": "1 unread conversation",
  "common.unreadMany": "{n} unread conversations",
  "common.role.owner": "Owner",
  "common.role.admin": "Admin",
  "common.role.agent": "Agent",
  "common.role.viewer": "Viewer",

  // Erro de tela (error boundary do painel). Texto nasceu em português.
  "common.error.title": "Algo deu errado ao exibir esta tela",
  "common.error.body": "What you already saved is still saved. If the browser's automatic translator is on for this page, turn it off and try again.",
  "common.error.code": "code: {code}",

  // Tempo relativo e durações
  "common.time.secondsAgo": "{n}s ago",
  "common.time.minutesAgo": "{n}m ago",
  "common.time.minutesShort": "{n}m",
  "common.time.hoursShort": "{n}h",

  // Gráficos do painel
  "common.chart.conversationsPerDay": "Conversations per day",
  "common.chart.pipelineByStage": "Pipeline value by stage",
  "common.chart.avgMinutes": "Avg minutes",

  // Envio de disparos (hook use-broadcast-sending)
  "common.broadcastErr.fetchContacts": "Failed to fetch contacts: {msg}",
  "common.broadcastErr.fetchTags": "Failed to fetch contact tags: {msg}",
  "common.broadcastErr.notSignedIn": "You are not signed in.",
  "common.broadcastErr.noAccount": "Your profile is not linked to an account.",
  "common.broadcastErr.csvLookup": "Failed to look up CSV contacts: {msg}",
  "common.broadcastErr.csvCreate": "Failed to create CSV contacts: {msg}",
  "common.broadcastErr.customField": "Custom-field filter failed: {msg}",
  "common.broadcastErr.recipientBatch": "Failed to insert recipient batch {n}: {msg}",
  "common.broadcastErr.fetchRecipients": "Failed to fetch broadcast recipients",
  "common.broadcastErr.apiFailed": "Broadcast API request failed",
  "common.broadcastErr.noPhone": "No phone number on contact",
  "common.broadcastErr.unknown": "Unknown error",
  "common.broadcastErr.noContacts": "No contacts found for this audience.",
  "common.broadcastErr.create": "Failed to create broadcast: {msg}",
  "common.broadcastErr.notFound": "Broadcast not found.",
  "common.broadcastErr.onlyDraft": "Only a draft broadcast can be sent this way.",
  "common.broadcastErr.startSend": "Failed to start send: {msg}",
} as const

export const ptBR: Record<keyof typeof en, string> = {
  "common.loading": "Carregando…",
  "common.close": "Fechar",
  "common.tryAgain": "Tentar de novo",
  "common.reloadPage": "Recarregar página",
  "common.user": "Usuário",
  "common.readOnlyReason": "Somente leitura: seu perfil não tem permissão para isso",

  "common.openMenu": "Abrir menu",
  "common.closeMenu": "Fechar menu",
  "common.openAccountMenu": "Abrir menu da conta",
  "common.primaryNav": "Menu principal",
  "common.betaFeature": "Recurso em teste (beta)",
  "common.unreadOne": "1 conversa não lida",
  "common.unreadMany": "{n} conversas não lidas",
  "common.role.owner": "Proprietário",
  "common.role.admin": "Administrador",
  "common.role.agent": "Atendente",
  "common.role.viewer": "Somente leitura",

  "common.error.title": "Algo deu errado ao exibir esta tela",
  "common.error.body": "O que você já salvou continua salvo. Se o tradutor automático do navegador estiver ligado nesta página, desative e tente de novo.",
  "common.error.code": "código: {code}",

  "common.time.secondsAgo": "há {n} s",
  "common.time.minutesAgo": "há {n} min",
  "common.time.minutesShort": "{n} min",
  "common.time.hoursShort": "{n} h",

  "common.chart.conversationsPerDay": "Conversas por dia",
  "common.chart.pipelineByStage": "Valor do funil por etapa",
  "common.chart.avgMinutes": "Média em minutos",

  "common.broadcastErr.fetchContacts": "Não foi possível buscar os contatos: {msg}",
  "common.broadcastErr.fetchTags": "Não foi possível buscar as etiquetas dos contatos: {msg}",
  "common.broadcastErr.notSignedIn": "Você não está conectado.",
  "common.broadcastErr.noAccount": "Seu perfil não está ligado a uma conta.",
  "common.broadcastErr.csvLookup": "Não foi possível conferir os contatos da planilha: {msg}",
  "common.broadcastErr.csvCreate": "Não foi possível criar os contatos da planilha: {msg}",
  "common.broadcastErr.customField": "O filtro por campo personalizado falhou: {msg}",
  "common.broadcastErr.recipientBatch": "Não foi possível salvar o lote {n} de destinatários: {msg}",
  "common.broadcastErr.fetchRecipients": "Não foi possível buscar os destinatários do disparo",
  "common.broadcastErr.apiFailed": "O envio do disparo falhou",
  "common.broadcastErr.noPhone": "Contato sem telefone",
  "common.broadcastErr.unknown": "Erro desconhecido",
  "common.broadcastErr.noContacts": "Nenhum contato encontrado para esse público.",
  "common.broadcastErr.create": "Não foi possível criar o disparo: {msg}",
  "common.broadcastErr.notFound": "Disparo não encontrado.",
  "common.broadcastErr.onlyDraft": "Só um disparo em rascunho pode ser enviado assim.",
  "common.broadcastErr.startSend": "Não foi possível iniciar o envio: {msg}",
}
