'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Broadcast, BroadcastRecipient, RecipientStatus } from '@/types';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  ArrowLeft,
  Loader2,
  Users,
  Send,
  CheckCheck,
  Eye,
  AlertCircle,
  MessageCircle,
  Filter,
  Download,
  ChevronDown,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  getBroadcastStatus,
  getRecipientStatus,
} from '@/lib/broadcast-status';
import { useBroadcastSending } from '@/hooks/use-broadcast-sending';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useTranslations } from '@/hooks/use-translations';
import { formatDate, formatDateTime, formatNumber, formatPercent, formatPhone } from '@/lib/format';
import { broadcastStatusKey, recipientStatusKey } from '@/components/broadcasts/status-labels';

interface StatCardProps {
  label: string;
  value: number;
  total: number;
  icon: React.ReactNode;
  color: string;
}

function StatCard({ label, value, total, icon, color }: StatCardProps) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
      <div className="flex items-center justify-between">
        <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${color}`}>
          {icon}
        </div>
        <span className="text-xs text-slate-500">{formatPercent(pct)}</span>
      </div>
      <p className="mt-3 text-2xl font-bold text-white">{formatNumber(value)}</p>
      <p className="text-xs text-slate-400">{label}</p>
    </div>
  );
}

interface FunnelStep {
  label: string;
  value: number;
  color: string;
}

/**
 * Pure-CSS funnel chart: decreasing-width rounded bars.
 * Width is relative to the largest step (typically Sent) so we
 * always render a full bar at the top and proportional tails.
 */
function FunnelChart({ steps, title }: { steps: FunnelStep[]; title: string }) {
  const max = Math.max(...steps.map((s) => s.value), 1);
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
      <h3 className="mb-4 text-sm font-medium text-white">{title}</h3>
      <div className="space-y-2">
        {steps.map((step) => {
          const pctOfMax = Math.max(5, Math.round((step.value / max) * 100));
          const pctOfSent =
            steps[0].value > 0
              ? Math.round((step.value / steps[0].value) * 100)
              : 0;
          return (
            <div key={step.label} className="flex items-center gap-3">
              <span className="w-16 shrink-0 truncate text-xs text-slate-400 sm:w-20">
                {step.label}
              </span>
              <div className="relative h-7 flex-1 rounded-full bg-slate-800">
                <div
                  className={`h-7 rounded-full ${step.color} transition-[width] duration-500`}
                  style={{ width: `${pctOfMax}%` }}
                />
                <span className="absolute inset-0 flex items-center px-3 text-xs font-medium text-white">
                  {formatNumber(step.value)}
                  <span className="ml-2 text-slate-300/80">
                    ({formatPercent(pctOfSent)})
                  </span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const RECIPIENT_STATUSES: readonly RecipientStatus[] = [
  'pending',
  'sent',
  'delivered',
  'read',
  'replied',
  'failed',
];

/**
 * CSV export helper — RFC 4180 quoting. Quote every field so
 * commas/newlines/quotes round-trip cleanly.
 */
function toCsv(rows: string[][]): string {
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return rows.map((r) => r.map(escape).join(',')).join('\n');
}

function downloadBlob(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function BroadcastDetailPage() {
  const params = useParams();
  const router = useRouter();
  const broadcastId = params.id as string;
  const { t } = useTranslations();

  const [broadcast, setBroadcast] = useState<Broadcast | null>(null);
  const [recipients, setRecipients] = useState<BroadcastRecipient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<RecipientStatus | 'all'>(
    'all',
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const { sendDraftBroadcast, isProcessing, progress } = useBroadcastSending();
  useDocumentTitle(broadcast?.name ?? t('broadcasts.title'));

  const fetchData = useCallback(async () => {
    try {
      const supabase = createClient();

      const { data: bc, error: bcError } = await supabase
        .from('broadcasts')
        .select('*')
        .eq('id', broadcastId)
        .single();

      if (bcError) throw bcError;
      setBroadcast(bc);

      const { data: recs, error: recsError } = await supabase
        .from('broadcast_recipients')
        .select('*, contact:contacts(*)')
        .eq('broadcast_id', broadcastId)
        .order('created_at', { ascending: false });

      if (recsError) throw recsError;
      setRecipients(recs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('broadcasts.detail.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [broadcastId, t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  async function handleSend() {
    setConfirmSend(false);
    try {
      await sendDraftBroadcast(broadcastId);
      toast.success(t('broadcasts.detail.sentToast'));
      await fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('broadcasts.detail.sendFailed'));
    }
  }

  const filteredRecipients = useMemo(
    () =>
      statusFilter === 'all'
        ? recipients
        : recipients.filter((r) => r.status === statusFilter),
    [recipients, statusFilter],
  );

  function handleExport() {
    if (!broadcast) return;
    const header = [
      t('broadcasts.csv.contact'),
      t('broadcasts.csv.phone'),
      t('broadcasts.csv.status'),
      t('broadcasts.csv.sentAt'),
      t('broadcasts.csv.deliveredAt'),
      t('broadcasts.csv.readAt'),
      t('broadcasts.csv.repliedAt'),
      t('broadcasts.csv.error'),
    ];
    const rows = recipients.map((r) => [
      r.contact?.name ?? '',
      r.contact?.phone ? formatPhone(r.contact.phone) : '',
      t(recipientStatusKey(r.status)),
      r.sent_at ? formatDateTime(r.sent_at) : '',
      r.delivered_at ? formatDateTime(r.delivered_at) : '',
      r.read_at ? formatDateTime(r.read_at) : '',
      r.replied_at ? formatDateTime(r.replied_at) : '',
      r.error_message ?? '',
    ]);
    const csv = toCsv([header, ...rows]);
    const safeName = broadcast.name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
    downloadBlob(`broadcast-${safeName}-${broadcastId.slice(0, 8)}.csv`, csv);
  }

  async function handleDelete() {
    setDeleting(true);
    const supabase = createClient();
    // broadcast_recipients cascades on broadcasts.id (migration 001), so a
    // single delete is sufficient — the aggregate trigger in migration 003
    // is defined on broadcast_recipients but fires only on its own row
    // changes, not on a cascaded drop of the parent row.
    const { error: delErr } = await supabase
      .from('broadcasts')
      .delete()
      .eq('id', broadcastId);
    setDeleting(false);
    if (delErr) {
      toast.error(t('broadcasts.detail.deleteFailed', { error: delErr.message }));
      return;
    }
    toast.success(t('broadcasts.detail.deleted'));
    router.push('/broadcasts');
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !broadcast) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2">
        <p className="text-sm text-red-400">{error ?? t('broadcasts.detail.notFound')}</p>
        <Button variant="outline" onClick={() => router.push('/broadcasts')}>
          {t('broadcasts.detail.back')}
        </Button>
      </div>
    );
  }

  const status = getBroadcastStatus(broadcast.status);

  const funnelSteps: FunnelStep[] = [
    { label: t('broadcasts.recipientStatus.sent'), value: broadcast.sent_count, color: 'bg-primary' },
    { label: t('broadcasts.recipientStatus.delivered'), value: broadcast.delivered_count, color: 'bg-teal-500' },
    { label: t('broadcasts.recipientStatus.read'), value: broadcast.read_count, color: 'bg-blue-500' },
    { label: t('broadcasts.recipientStatus.replied'), value: broadcast.replied_count, color: 'bg-indigo-500' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-4">
          <Button
            variant="outline"
            size="icon"
            onClick={() => router.push('/broadcasts')}
            className="shrink-0 border-slate-700"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="break-words text-2xl font-bold text-white">{broadcast.name}</h1>
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${status.classes}`}
              >
                {t(broadcastStatusKey(broadcast.status))}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-slate-400">
              <span className="break-all">{t('broadcasts.detail.templateLabel', { name: broadcast.template_name })}</span>
              <span>-</span>
              <span>
                {t('broadcasts.detail.createdOn', { date: formatDate(broadcast.created_at) })}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Send Now — the wizard's "Save Draft" step wrote the row but
              gave no way to ever actually send it afterwards. Only shown
              for status === 'draft'; a resumed draft re-resolves its
              audience_filter fresh (it may have grown/shrunk since the
              draft was saved) and reuses the same send loop as a fresh
              broadcast. */}
          {broadcast.status === 'draft' &&
            (confirmSend ? (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/10 px-3 py-1.5 text-sm">
                <span className="text-primary">{t('broadcasts.detail.confirmSend')}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmSend(false)}
                  disabled={isProcessing}
                  className="h-7 border-slate-700 bg-transparent text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleSend}
                  disabled={isProcessing}
                  className="h-7 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {isProcessing ? t('broadcasts.detail.sendingProgress', { n: progress }) : t('broadcasts.detail.confirm')}
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                onClick={() => setConfirmSend(true)}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                <Send className="h-3.5 w-3.5" />
                {t('broadcasts.detail.sendNow')}
              </Button>
            ))}

          {/* Delete — inline-confirm pattern matches the pipeline-settings
              "Delete Pipeline" flow. Mid-send broadcasts can't be deleted
              because orphaning in-flight Meta messages would leave the
              funnel inconsistent. */}
          {confirmDelete ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-sm">
              <span className="text-red-300">{t('broadcasts.detail.confirmDelete')}</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConfirmDelete(false)}
                disabled={deleting}
                className="h-7 border-slate-700 bg-transparent text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleDelete}
                disabled={deleting}
                className="h-7 bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? t('broadcasts.detail.deleting') : t('broadcasts.detail.confirm')}
              </Button>
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={broadcast.status === 'sending'}
              onClick={() => setConfirmDelete(true)}
              title={
                broadcast.status === 'sending'
                  ? t('broadcasts.detail.cannotDelete')
                  : t('broadcasts.detail.deleteTitle')
              }
              className="border-red-500/30 bg-transparent text-red-400 hover:bg-red-500/10 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t('broadcasts.detail.delete')}
            </Button>
          )}
        </div>
      </div>

      {/* Stats — 6 cards: Total / Sent / Delivered / Read / Replied / Failed */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard
          label={t('broadcasts.detail.totalRecipients')}
          value={broadcast.total_recipients}
          total={broadcast.total_recipients}
          icon={<Users className="h-4 w-4" />}
          color="bg-slate-800 text-slate-300"
        />
        <StatCard
          label={t('broadcasts.recipientStatus.sent')}
          value={broadcast.sent_count}
          total={broadcast.total_recipients}
          icon={<Send className="h-4 w-4" />}
          color="bg-primary/10 text-primary"
        />
        <StatCard
          label={t('broadcasts.recipientStatus.delivered')}
          value={broadcast.delivered_count}
          total={broadcast.total_recipients}
          icon={<CheckCheck className="h-4 w-4" />}
          color="bg-teal-500/10 text-teal-400"
        />
        <StatCard
          label={t('broadcasts.recipientStatus.read')}
          value={broadcast.read_count}
          total={broadcast.total_recipients}
          icon={<Eye className="h-4 w-4" />}
          color="bg-blue-500/10 text-blue-400"
        />
        <StatCard
          label={t('broadcasts.recipientStatus.replied')}
          value={broadcast.replied_count}
          total={broadcast.total_recipients}
          icon={<MessageCircle className="h-4 w-4" />}
          color="bg-indigo-500/10 text-indigo-400"
        />
        <StatCard
          label={t('broadcasts.recipientStatus.failed')}
          value={broadcast.failed_count}
          total={broadcast.total_recipients}
          icon={<AlertCircle className="h-4 w-4" />}
          color="bg-red-500/10 text-red-400"
        />
      </div>

      <FunnelChart steps={funnelSteps} title={t('broadcasts.detail.funnel')} />

      {/* Recipients Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
          <h2 className="text-sm font-medium text-white">
            {statusFilter !== 'all'
              ? t('broadcasts.detail.recipientsOf', {
                  n: formatNumber(filteredRecipients.length),
                  total: formatNumber(recipients.length),
                })
              : t('broadcasts.detail.recipients', { n: formatNumber(filteredRecipients.length) })}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-slate-700 text-slate-300 hover:bg-slate-800"
                  />
                }
              >
                <Filter className="h-3.5 w-3.5" />
                {statusFilter === 'all'
                  ? t('broadcasts.detail.allStatuses')
                  : t(recipientStatusKey(statusFilter))}
                <ChevronDown className="h-3 w-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="border-slate-700 bg-slate-900">
                <DropdownMenuItem
                  onClick={() => setStatusFilter('all')}
                  className={
                    statusFilter === 'all' ? 'text-primary' : 'text-slate-300'
                  }
                >
                  {t('broadcasts.detail.allStatuses')}
                </DropdownMenuItem>
                {RECIPIENT_STATUSES.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    onClick={() => setStatusFilter(s)}
                    className={
                      statusFilter === s
                        ? 'text-primary'
                        : 'text-slate-300'
                    }
                  >
                    {t(recipientStatusKey(s))}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              variant="outline"
              size="sm"
              onClick={handleExport}
              disabled={recipients.length === 0}
              className="border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              {t('broadcasts.detail.exportCsv')}
            </Button>
          </div>
        </div>

        {filteredRecipients.length === 0 ? (
          <div className="flex h-32 items-center justify-center">
            <p className="text-sm text-slate-400">
              {recipients.length === 0
                ? t('broadcasts.detail.noRecipients')
                : t('broadcasts.detail.noMatch')}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-slate-800 hover:bg-transparent">
                  <TableHead className="text-slate-400">{t('broadcasts.detail.col.contact')}</TableHead>
                  <TableHead className="text-slate-400">{t('broadcasts.detail.col.phone')}</TableHead>
                  <TableHead className="text-slate-400">{t('broadcasts.detail.col.status')}</TableHead>
                  <TableHead className="text-slate-400">{t('broadcasts.detail.col.sent')}</TableHead>
                  <TableHead className="text-slate-400">{t('broadcasts.detail.col.delivered')}</TableHead>
                  <TableHead className="text-slate-400">{t('broadcasts.detail.col.read')}</TableHead>
                  <TableHead className="text-slate-400">{t('broadcasts.detail.col.error')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRecipients.map((recipient) => {
                  const rStatus = getRecipientStatus(recipient.status);
                  return (
                    <TableRow key={recipient.id} className="border-slate-800">
                      <TableCell className="font-medium text-white">
                        {recipient.contact?.name ?? t('broadcasts.detail.unknown')}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-slate-300">
                        {recipient.contact?.phone ? formatPhone(recipient.contact.phone) : '-'}
                      </TableCell>
                      <TableCell>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${rStatus.classes}`}
                        >
                          {t(recipientStatusKey(recipient.status))}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-slate-400">
                        {recipient.sent_at
                          ? formatDateTime(recipient.sent_at)
                          : '-'}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-slate-400">
                        {recipient.delivered_at
                          ? formatDateTime(recipient.delivered_at)
                          : '-'}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-slate-400">
                        {recipient.read_at
                          ? formatDateTime(recipient.read_at)
                          : '-'}
                      </TableCell>
                      <TableCell className="max-w-xs truncate text-xs text-red-400">
                        {recipient.error_message ?? '-'}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
