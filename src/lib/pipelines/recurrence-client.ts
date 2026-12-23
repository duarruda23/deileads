// Chamado no navegador depois que um card muda de etapa (quadro e formulário do card). Só faz algo na instalação
// da Velar: avisa se o paciente ganhou um card na Base de recorrência ou se algo impediu. Nunca lança erro.
import { toast } from 'sonner'
import { IS_VELAR } from '@/lib/brand'

export async function applyRecurrenceAfterMove(dealId: string, name?: string): Promise<void> {
  if (!IS_VELAR) return
  try {
    const res = await fetch('/api/pipelines/recurrence', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ deal_id: dealId }),
    })
    if (!res.ok) return
    const data = (await res.json()) as { created: boolean; message: string | null; pipeline?: string; stage?: string }
    if (data.created) toast.success(`${name ? `${name} ganhou` : 'O paciente ganhou'} um card em ${data.pipeline} (${data.stage}). A IA não atende mais este paciente.`)
    else if (data.message) toast.warning(data.message)
  } catch {
    // sem conexão: a equipe pode criar o card à mão
  }
}
