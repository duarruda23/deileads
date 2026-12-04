// Varre a fila de follow-up (a cada minuto, vercel.json). Protegido por CRON_SECRET: a Vercel manda
// "Authorization: Bearer <CRON_SECRET>". Sem a variável, não roda. Contas sem IA ligada não têm jobs.
import { NextResponse } from 'next/server'
import { processFollowupQueue } from '@/lib/ai-agent/engine'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const results = await processFollowupQueue()
  const resumo = results.reduce<Record<string, number>>((acc, r) => ((acc[r.state] = (acc[r.state] ?? 0) + 1), acc), {})
  return NextResponse.json({ processed: results.length, ...resumo })
}
