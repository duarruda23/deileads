// Simulador da tela "IA de autoatendimento": a paciente conversa com a IA usando a configuração da tela (mesmo sem
// salvar). Nada é gravado e nada é enviado. Usa as mesmas regras do motor (src/lib/ai-agent/turn.ts).
// Só precisa da sessão do usuário; a resposta da IA precisa de ANTHROPIC_API_KEY (sem ela, recalcula sem a IA).
import { NextResponse } from 'next/server'
import { aiCallerUser } from '@/lib/ai-agent/access'
import { normalizeConfig } from '@/lib/ai-agent/config'
import { readConfig } from '@/lib/ai-agent/config-store'
import { buildConfigPrompt } from '@/lib/ai-agent/prompt'
import { generateReply } from '@/lib/ai-agent/model'
import { HANDOFF_LABELS } from '@/lib/ai-agent/rules'
import { gateInbound, planAfterReply, planNextFollowup } from '@/lib/ai-agent/turn'
import { forbiddenInReply } from '@/lib/ai-agent/automation'
import type { SimulateRequest, SimulateResponse } from '@/lib/ai-agent/api-types'
import type { LeadAnswers } from '@/lib/ai-agent/automation'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  const me = await aiCallerUser()
  if (!me) return NextResponse.json({ error: 'sem acesso' }, { status: 403 })
  let body: SimulateRequest
  try {
    body = (await request.json()) as SimulateRequest
  } catch {
    return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })
  }
  const cfg = normalizeConfig(body.config)
  const messages = (Array.isArray(body.messages) ? body.messages : []).slice(-40).filter((m) => m && typeof m.text === 'string' && m.text.trim())
  const answersBefore: LeadAnswers = body.answers && typeof body.answers === 'object' ? body.answers : {}
  const stageBefore = body.stage ?? 'Lead novo'
  const now = new Date()

  const { data: pipe } = await me.supabase.from('pipelines').select('id, name').eq('account_id', me.accountId).eq('is_default', true).maybeSingle()
  const { data: st } = pipe ? await me.supabase.from('pipeline_stages').select('name, position').eq('pipeline_id', pipe.id).order('position') : { data: [] }
  const stages = (st ?? []).map((s) => s.name as string)
  const { data: tpl } = await me.supabase.from('message_templates').select('name, status').eq('account_id', me.accountId)
  const approved = new Set((tpl ?? []).filter((t) => String(t.status).toUpperCase() === 'APPROVED').map((t) => t.name as string))
  const stored = await readConfig(me.supabase, me.accountId)

  const last = messages[messages.length - 1]
  const lastIsPatient = last?.role === 'paciente'
  const gate = body.callModel && lastIsPatient ? gateInbound(cfg, body.line, last.text, now, { scale: 1, stage: stageBefore, pipeline: (pipe?.name as string) ?? null }) : null

  let reply: SimulateResponse['reply'] = null
  let modelError: string | null = null
  let updates: LeadAnswers = {}
  const firstReply = !messages.some((m) => m.role === 'ia')

  if (body.callModel && lastIsPatient && !gate) {
    const system = buildConfigPrompt(cfg, body.line, { firstReply, answers: answersBefore })
    const turns: { role: 'user' | 'assistant'; content: string }[] = []
    for (const m of messages) {
      const role = m.role === 'paciente' ? 'user' : 'assistant'
      const prev = turns[turns.length - 1]
      if (prev && prev.role === role) prev.content += `\n${m.text}`
      else turns.push({ role, content: m.text })
    }
    while (turns.length && turns[0].role !== 'user') turns.shift()
    const r = await generateReply({ model: stored.model, system, turns, qualify: true })
    if (r.ok) {
      updates = r.updates
      reply = {
        text: r.text,
        handoff: r.handoff ? { reason: r.handoff.reason, label: HANDOFF_LABELS[r.handoff.reason], note: r.handoff.note } : null,
        updates: r.updates,
      }
    } else {
      modelError = r.error === 'ANTHROPIC_API_KEY não configurada' ? 'A chave da IA (ANTHROPIC_API_KEY) ainda não foi cadastrada. Preencha as respostas no painel e clique em Recalcular para testar pontuação, etapa e follow-up.' : `A IA não respondeu: ${r.error}`
    }
  } else if (gate?.kind === 'out_of_hours' && gate.reply) {
    reply = { text: gate.reply, handoff: null, updates: {} }
  }

  const aiAnswered = !!reply?.text && !gate
  const plan = planAfterReply(cfg, {
    stage: stageBefore,
    stagesInPipeline: stages,
    movedByHuman: false,
    // Recalcular sem a IA: as respostas do painel contam como ditas agora (disparam qualificado/agenda).
    answersBefore: body.callModel ? answersBefore : {},
    updates: body.callModel ? updates : answersBefore,
    firstReply: aiAnswered && firstReply,
    handoff: !!reply?.handoff,
  })
  const stopped = gate?.kind === 'opt_out' || gate?.kind === 'handoff_keyword' || gate?.kind === 'human_stage' || !!reply?.handoff
  const followup =
    stopped || !(aiAnswered || !body.callModel)
      ? null
      : planNextFollowup(cfg, {
          stage: plan.stage,
          klass: plan.score.klass,
          from: now,
          lastCustomerAt: now,
          step: 1,
          stepsSentToLead: 0,
          scale: 1,
          approvedTemplates: approved,
          vars: { nome: 'Maria', procedimento: plan.answers.procedimento ? String(plan.answers.procedimento) : '' },
        })

  const res: SimulateResponse = {
    reply,
    modelError,
    gate: gate ? { kind: gate.kind, message: gate.message } : null,
    forbidden: reply?.text ? forbiddenInReply(reply.text, cfg, body.line) : [],
    answers: plan.answers,
    score: plan.score,
    stage: { from: stageBefore, to: plan.stage, steps: plan.steps.map((s) => ({ event: s.event, moved: s.moved, to: s.to, reason: s.reason, task: s.task })) },
    followup: followup
      ? {
          cadence: followup.cadence,
          step: followup.step,
          dueAt: followup.dueAt.toISOString(),
          kind: followup.kind,
          text: followup.text,
          template: followup.template,
          note: followup.note,
          day: followup.day,
          marksStopped: followup.marksStopped,
        }
      : null,
  }
  return NextResponse.json(res)
}
