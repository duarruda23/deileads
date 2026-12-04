// Textos da área "tasks". en = texto original (Deileads); ptBR = tradução (padrão na Velar).
// Chaves com o prefixo "tasks." para não colidir com outras áreas.
// As telas de tarefas nasceram em português; o en é o equivalente em inglês.
export const en = {
  // Tipos de tarefa
  "tasks.type.follow_up": "Follow-up",
  "tasks.type.call": "Ligar",
  "tasks.type.whatsapp": "WhatsApp",
  "tasks.type.meeting": "Reunião",
  "tasks.type.proposal": "Enviar proposta",
  "tasks.type.other": "Outro",

  // Vencimento
  "tasks.due.overdue": "Atrasada · {date}",
  "tasks.due.today": "Hoje",
  "tasks.due.tomorrow": "Amanhã",

  // Página /tasks
  "tasks.title": "Tarefas",
  "tasks.group.overdue": "Atrasadas",
  "tasks.group.today": "Hoje",
  "tasks.group.upcoming": "Próximas",
  "tasks.group.none": "Sem data",
  "tasks.group.done": "Concluídas",
  "tasks.scope.mine": "Minhas",
  "tasks.scope.all": "Todas",
  "tasks.hideCompleted": "Esconder concluídas",
  "tasks.showCompleted": "Mostrar concluídas",
  "tasks.typeAll": "Tipo: todos",
  "tasks.new": "Nova tarefa",
  "tasks.gateReason": "create tasks",
  "tasks.empty": "Nenhuma tarefa por aqui.",
  "tasks.emptyHint": "Schedule tasks from the pipeline card, from the contact or with \"New task\".",
  "tasks.reopen": "Reabrir",
  "tasks.complete": "Concluir",
  "tasks.delete": "Delete",
  "tasks.updateFailed": "Não foi possível atualizar a tarefa",
  "tasks.deleteFailed": "Couldn't delete the task",
  "tasks.deleted": "Task deleted",

  // Seção de tarefas do lead
  "tasks.section.title": "Tarefas",
  "tasks.section.empty": "Nenhuma tarefa aberta. Agende o próximo passo desse lead.",
  "tasks.completeFailed": "Não foi possível concluir a tarefa",
  "tasks.completed": "Tarefa concluída",

  // Marcador do card
  "tasks.marker.none": "Sem tarefa",
  "tasks.marker.noDate": "Sem data",
  "tasks.marker.openCount": "{n} open tasks",

  // Formulário
  "tasks.form.noAccount": "Seu perfil não está ligado a uma conta",
  "tasks.form.pickLead": "Escolha o lead da tarefa",
  "tasks.form.createFailed": "Não foi possível criar a tarefa",
  "tasks.form.scheduled": "Tarefa agendada",
  "tasks.form.title": "Nova tarefa",
  "tasks.form.lead": "Lead",
  "tasks.form.change": "trocar",
  "tasks.form.searchPlaceholder": "Buscar por nome ou telefone",
  "tasks.form.type": "Tipo",
  "tasks.form.description": "Descrição (opcional)",
  "tasks.form.date": "Data",
  "tasks.form.time": "Hora (opcional)",
  "tasks.form.assignee": "Responsável",
  "tasks.form.nobody": "Ninguém",
  "tasks.form.noName": "Sem nome",
  "tasks.form.cancel": "Cancelar",
  "tasks.form.schedule": "Agendar",

  // Contador do menu
  "tasks.badgeTitle": "{overdue} overdue, {today} due today",
  "tasks.badgeAria": "{overdue} overdue tasks and {today} due today",
} as const

export const ptBR: Record<keyof typeof en, string> = {
  "tasks.type.follow_up": "Follow-up",
  "tasks.type.call": "Ligar",
  "tasks.type.whatsapp": "WhatsApp",
  "tasks.type.meeting": "Reunião",
  "tasks.type.proposal": "Enviar proposta",
  "tasks.type.other": "Outro",

  "tasks.due.overdue": "Atrasada · {date}",
  "tasks.due.today": "Hoje",
  "tasks.due.tomorrow": "Amanhã",

  "tasks.title": "Tarefas",
  "tasks.group.overdue": "Atrasadas",
  "tasks.group.today": "Hoje",
  "tasks.group.upcoming": "Próximas",
  "tasks.group.none": "Sem data",
  "tasks.group.done": "Concluídas",
  "tasks.scope.mine": "Minhas",
  "tasks.scope.all": "Todas",
  "tasks.hideCompleted": "Esconder concluídas",
  "tasks.showCompleted": "Mostrar concluídas",
  "tasks.typeAll": "Tipo: todos",
  "tasks.new": "Nova tarefa",
  "tasks.gateReason": "criar tarefas",
  "tasks.empty": "Nenhuma tarefa por aqui.",
  "tasks.emptyHint": "Agende tarefas pelo card do funil, pelo contato ou em \"Nova tarefa\".",
  "tasks.reopen": "Reabrir",
  "tasks.complete": "Concluir",
  "tasks.delete": "Excluir",
  "tasks.updateFailed": "Não foi possível atualizar a tarefa",
  "tasks.deleteFailed": "Não foi possível excluir a tarefa",
  "tasks.deleted": "Tarefa excluída",

  "tasks.section.title": "Tarefas",
  "tasks.section.empty": "Nenhuma tarefa aberta. Agende o próximo passo desse lead.",
  "tasks.completeFailed": "Não foi possível concluir a tarefa",
  "tasks.completed": "Tarefa concluída",

  "tasks.marker.none": "Sem tarefa",
  "tasks.marker.noDate": "Sem data",
  "tasks.marker.openCount": "{n} tarefas abertas",

  "tasks.form.noAccount": "Seu perfil não está ligado a uma conta",
  "tasks.form.pickLead": "Escolha o lead da tarefa",
  "tasks.form.createFailed": "Não foi possível criar a tarefa",
  "tasks.form.scheduled": "Tarefa agendada",
  "tasks.form.title": "Nova tarefa",
  "tasks.form.lead": "Lead",
  "tasks.form.change": "trocar",
  "tasks.form.searchPlaceholder": "Buscar por nome ou telefone",
  "tasks.form.type": "Tipo",
  "tasks.form.description": "Descrição (opcional)",
  "tasks.form.date": "Data",
  "tasks.form.time": "Hora (opcional)",
  "tasks.form.assignee": "Responsável",
  "tasks.form.nobody": "Ninguém",
  "tasks.form.noName": "Sem nome",
  "tasks.form.cancel": "Cancelar",
  "tasks.form.schedule": "Agendar",

  "tasks.badgeTitle": "{overdue} atrasada(s), {today} para hoje",
  "tasks.badgeAria": "{overdue} tarefas atrasadas e {today} para hoje",
}
