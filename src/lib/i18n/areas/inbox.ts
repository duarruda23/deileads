// Textos da área "inbox". en = texto original (Deileads); ptBR = tradução (padrão na Velar).
// Chaves com o prefixo "inbox." para não colidir com outras áreas.
export const en = {
  // Página
  "inbox.pageTitle": "Inbox",
  "inbox.whatsappNotConnected":
    "WhatsApp® is not connected. Go to Settings to connect your account.",

  // Status da conversa
  "inbox.status.all": "All",
  "inbox.status.open": "Open",
  "inbox.status.pending": "Pending",
  "inbox.status.closed": "Closed",
  "inbox.status.label": "Status",

  // Lista de conversas
  "inbox.list.searchPlaceholder": "Search conversations...",
  "inbox.list.empty": "No conversations found",
  "inbox.unknownContact": "Unknown",
  "inbox.instagramContact": "Instagram contact",
  "inbox.customer": "Customer",
  "inbox.you": "You",
  "inbox.noMessagesYet": "No messages yet",

  // Conversa (thread)
  "inbox.selectConversation": "Select a conversation",
  "inbox.selectConversationHint":
    "Choose a conversation from the left to start messaging",
  "inbox.thread.sendTemplateToStart":
    "Send a template to start the conversation",
  "inbox.thread.back": "Back to conversations",
  "inbox.thread.refreshAria": "Refresh conversation",
  "inbox.thread.refresh": "Refresh",
  "inbox.thread.assigned": "Assigned",
  "inbox.thread.assign": "Assign",
  "inbox.thread.noTeammates": "No teammates available",
  "inbox.thread.me": " (me)",
  "inbox.thread.unassign": "Unassign",
  "inbox.session.noCustomerMessages": "No customer messages",
  "inbox.session.expired": "Expired",
  "inbox.session.hoursRemaining": "{n}h remaining",
  "inbox.session.minutesRemaining": "{n}m remaining",
  "inbox.toast.sendFailed": "Failed to send: {reason}",
  "inbox.toast.sendTemplateFailed": "Failed to send template: {reason}",
  "inbox.toast.networkError": "network error",
  "inbox.toast.waitForSend": "Wait for the message to finish sending",
  "inbox.toast.reactionFailed": "Reaction failed: {reason}",
  "inbox.toast.assignFailed": "Failed to update assignment",
  "inbox.toast.nothingToCopy": "Nothing to copy",
  "inbox.toast.copied": "Copied",
  "inbox.toast.copyFailed": "Copy failed",

  // Ações da mensagem
  "inbox.actions.react": "React",
  "inbox.actions.reactWith": "React with {emoji}",
  "inbox.actions.reply": "Reply",
  "inbox.actions.copy": "Copy",
  "inbox.reply.cancel": "Cancel reply",

  // Bolha de mensagem
  "inbox.media.unavailable": "{label} unavailable",
  "inbox.media.image": "Image",
  "inbox.media.video": "Video",
  "inbox.media.audio": "Audio",
  "inbox.media.document": "Document",
  "inbox.media.sharedImage": "Shared image",
  "inbox.bubble.template": "Template",
  "inbox.bubble.locationShared": "Location shared",
  "inbox.bubble.buttonReply": "Button reply",
  "inbox.bubble.interactiveReply": "[Interactive reply]",
  "inbox.bubble.unsupported": "[Unsupported message type]",
  "inbox.msgStatus.sending": "Sending",
  "inbox.msgStatus.sent": "Sent",
  "inbox.msgStatus.delivered": "Delivered",
  "inbox.msgStatus.read": "Read",
  "inbox.msgStatus.failed": "Failed",

  // Prévia da resposta (citação)
  "inbox.preview.image": "[Image]",
  "inbox.preview.video": "[Video]",
  "inbox.preview.audio": "[Audio]",
  "inbox.preview.document": "[Document]",
  "inbox.preview.location": "[Location]",
  "inbox.preview.template": "[Template]",
  "inbox.preview.message": "[Message]",

  // Caixa de mensagem
  "inbox.composer.sessionExpired":
    "24-hour session expired. Use a template to re-engage.",
  "inbox.composer.templates": "Templates",
  "inbox.composer.sendTemplate": "Send template",
  "inbox.composer.placeholderReadOnly":
    "Read-only — viewers can browse but not reply",
  "inbox.composer.placeholderExpired": "Session expired - use a template",
  "inbox.composer.placeholder": "Type a message... (Shift+Enter for new line)",
  "inbox.composer.readOnlyTitle": "Read-only — your role can't send messages",
  "inbox.composer.quickRepliesHint": "Type '/' for quick replies",
  "inbox.composer.gateReason": "send messages",

  // Barra lateral do contato
  "inbox.sidebar.tags": "Tags",
  "inbox.sidebar.noTags": "No tags",
  "inbox.sidebar.activeDeals": "Active Deals",
  "inbox.sidebar.noDeals": "No deals",
  "inbox.sidebar.notes": "Notes",
  "inbox.sidebar.addNote": "Add a note...",

  // Seletor de modelo de mensagem
  "inbox.template.send": "Send template",
  "inbox.template.fillDescription":
    "Fill in the placeholders to render this template. Meta requires every variable to be set.",
  "inbox.template.pickDescription":
    "Pick an approved WhatsApp template to send to this contact.",
  "inbox.template.noneApproved": "No approved templates",
  "inbox.template.noneApprovedHint":
    "Approve a template in Meta WhatsApp Manager, then sync it from Settings → Templates.",
  "inbox.template.preview": "Preview",
  "inbox.template.header": "Header",
  "inbox.template.body": "Body",
  "inbox.template.headerValuePlaceholder": "Value for the header variable",
  "inbox.template.valueFor": "Value for",
  "inbox.template.urlButtonLabel": "URL button \"{text}\" — value for",
  "inbox.template.urlSuffixPlaceholder": "URL suffix value",
  "inbox.template.finalUrl": "Final URL:",
  "inbox.template.back": "Back",
  "inbox.template.cancel": "Cancel",
  "inbox.template.category.MARKETING": "MARKETING",
  "inbox.template.category.UTILITY": "UTILITY",
  "inbox.template.category.AUTHENTICATION": "AUTHENTICATION",
} as const

export const ptBR: Record<keyof typeof en, string> = {
  "inbox.pageTitle": "Conversas",
  "inbox.whatsappNotConnected":
    "O WhatsApp® não está conectado. Vá em Configurações para conectar sua conta.",

  "inbox.status.all": "Todas",
  "inbox.status.open": "Aberta",
  "inbox.status.pending": "Pendente",
  "inbox.status.closed": "Encerrada",
  "inbox.status.label": "Status",

  "inbox.list.searchPlaceholder": "Buscar conversas...",
  "inbox.list.empty": "Nenhuma conversa encontrada",
  "inbox.unknownContact": "Sem nome",
  "inbox.instagramContact": "Contato do Instagram",
  "inbox.customer": "Cliente",
  "inbox.you": "Você",
  "inbox.noMessagesYet": "Nenhuma mensagem ainda",

  "inbox.selectConversation": "Selecione uma conversa",
  "inbox.selectConversationHint":
    "Escolha uma conversa na lista para começar a responder",
  "inbox.thread.sendTemplateToStart":
    "Envie um modelo de mensagem para começar a conversa",
  "inbox.thread.back": "Voltar para as conversas",
  "inbox.thread.refreshAria": "Atualizar conversa",
  "inbox.thread.refresh": "Atualizar",
  "inbox.thread.assigned": "Com responsável",
  "inbox.thread.assign": "Responsável",
  "inbox.thread.noTeammates": "Ninguém da equipe disponível",
  "inbox.thread.me": " (eu)",
  "inbox.thread.unassign": "Remover responsável",
  "inbox.session.noCustomerMessages": "Nenhuma mensagem do cliente",
  "inbox.session.expired": "Janela encerrada",
  "inbox.session.hoursRemaining": "Faltam {n} h",
  "inbox.session.minutesRemaining": "Faltam {n} min",
  "inbox.toast.sendFailed": "Não foi possível enviar: {reason}",
  "inbox.toast.sendTemplateFailed":
    "Não foi possível enviar o modelo de mensagem: {reason}",
  "inbox.toast.networkError": "erro de conexão",
  "inbox.toast.waitForSend": "Espere a mensagem terminar de ser enviada",
  "inbox.toast.reactionFailed": "Não foi possível reagir: {reason}",
  "inbox.toast.assignFailed": "Não foi possível alterar o responsável",
  "inbox.toast.nothingToCopy": "Nada para copiar",
  "inbox.toast.copied": "Copiado",
  "inbox.toast.copyFailed": "Não foi possível copiar",

  "inbox.actions.react": "Reagir",
  "inbox.actions.reactWith": "Reagir com {emoji}",
  "inbox.actions.reply": "Responder",
  "inbox.actions.copy": "Copiar",
  "inbox.reply.cancel": "Cancelar resposta",

  "inbox.media.unavailable": "{label} indisponível",
  "inbox.media.image": "Imagem",
  "inbox.media.video": "Vídeo",
  "inbox.media.audio": "Áudio",
  "inbox.media.document": "Documento",
  "inbox.media.sharedImage": "Imagem enviada",
  "inbox.bubble.template": "Modelo de mensagem",
  "inbox.bubble.locationShared": "Localização enviada",
  "inbox.bubble.buttonReply": "Resposta por botão",
  "inbox.bubble.interactiveReply": "[Resposta por botão]",
  "inbox.bubble.unsupported": "[Tipo de mensagem não suportado]",
  "inbox.msgStatus.sending": "Enviando",
  "inbox.msgStatus.sent": "Enviada",
  "inbox.msgStatus.delivered": "Entregue",
  "inbox.msgStatus.read": "Lida",
  "inbox.msgStatus.failed": "Não enviada",

  "inbox.preview.image": "[Imagem]",
  "inbox.preview.video": "[Vídeo]",
  "inbox.preview.audio": "[Áudio]",
  "inbox.preview.document": "[Documento]",
  "inbox.preview.location": "[Localização]",
  "inbox.preview.template": "[Modelo de mensagem]",
  "inbox.preview.message": "[Mensagem]",

  "inbox.composer.sessionExpired":
    "Passaram 24 horas desde a última mensagem do cliente. Para voltar a falar com ele, envie um modelo de mensagem.",
  "inbox.composer.templates": "Modelos",
  "inbox.composer.sendTemplate": "Enviar modelo de mensagem",
  "inbox.composer.placeholderReadOnly":
    "Somente leitura: você pode ver, mas não responder",
  "inbox.composer.placeholderExpired": "Janela encerrada: use um modelo de mensagem",
  "inbox.composer.placeholder": "Digite uma mensagem... (Shift+Enter para pular linha)",
  "inbox.composer.readOnlyTitle": "Somente leitura: seu perfil não pode enviar mensagens",
  "inbox.composer.quickRepliesHint": "Digite / para respostas rápidas",
  "inbox.composer.gateReason": "enviar mensagens",

  "inbox.sidebar.tags": "Etiquetas",
  "inbox.sidebar.noTags": "Nenhuma etiqueta",
  "inbox.sidebar.activeDeals": "Leads ativos",
  "inbox.sidebar.noDeals": "Nenhum lead",
  "inbox.sidebar.notes": "Anotações",
  "inbox.sidebar.addNote": "Escreva uma anotação...",

  "inbox.template.send": "Enviar modelo de mensagem",
  "inbox.template.fillDescription":
    "Preencha os campos para montar a mensagem. A Meta exige que todas as variáveis estejam preenchidas.",
  "inbox.template.pickDescription":
    "Escolha um modelo de mensagem aprovado no WhatsApp para enviar a este contato.",
  "inbox.template.noneApproved": "Nenhum modelo de mensagem aprovado",
  "inbox.template.noneApprovedHint":
    "Aprove um modelo no Gerenciador do WhatsApp da Meta e depois sincronize em Configurações → Modelos de mensagem.",
  "inbox.template.preview": "Prévia",
  "inbox.template.header": "Cabeçalho",
  "inbox.template.body": "Texto",
  "inbox.template.headerValuePlaceholder": "Valor da variável do cabeçalho",
  "inbox.template.valueFor": "Valor para",
  "inbox.template.urlButtonLabel": "Botão de link \"{text}\": valor para",
  "inbox.template.urlSuffixPlaceholder": "Final do link",
  "inbox.template.finalUrl": "Link final:",
  "inbox.template.back": "Voltar",
  "inbox.template.cancel": "Cancelar",
  "inbox.template.category.MARKETING": "Marketing",
  "inbox.template.category.UTILITY": "Utilidade",
  "inbox.template.category.AUTHENTICATION": "Autenticação",
}
