// Props comuns das abas da tela "IA de autoatendimento". A página (src/app/(dashboard)/ia/page.tsx) guarda a
// configuração em edição e passa para cada aba; a aba devolve a configuração inteira alterada em onChange.
import type { AgentConfig } from '@/lib/ai-agent/config'

export interface TabProps {
  config: AgentConfig
  onChange: (next: AgentConfig) => void
  /** Dono ou administrador. Sem permissão, a aba mostra os campos desabilitados. */
  canEdit: boolean
  /** Etapas do funil padrão, em ordem. */
  stages: string[]
  /** Modelos de mensagem da conta e status na Meta. */
  templates: { name: string; status: string }[]
}

/** Liga/desliga geral (coluna enabled), editado na aba Status e modo. */
export interface StatusTabProps extends TabProps {
  enabled: boolean
  onEnabledChange: (v: boolean) => void
}
