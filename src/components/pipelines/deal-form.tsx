'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { CURRENCIES } from '@/lib/currency';
import { dispatchDealStageEvent } from '@/lib/automations/dispatch-client';
import { applyRecurrenceAfterMove } from '@/lib/pipelines/recurrence-client';
import { entryStageId } from '@/lib/pipelines/members';
import { normalizePhone } from '@/lib/whatsapp/phone-utils';
import { useClaimPipelinePicker } from '@/components/pipelines/claim-pipeline-picker';
import { DealTasksSection } from '@/components/tasks/deal-tasks-section';
import type {
  Contact,
  Conversation,
  Deal,
  DealStatus,
  PipelineStage,
  Pipeline,
  Profile,
  Tag,
} from '@/types';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { GatedButton } from '@/components/ui/gated-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Check,
  X,
  Trash2,
  MessageSquare,
  DollarSign,
  Loader2,
  Radar,
  Tags as TagsIcon,
  Phone,
  Copy,
  Mail,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from '@/hooks/use-translations';
import type { DictKey } from '@/lib/i18n/dictionaries';
import { formatPhone, parseDecimal } from '@/lib/format';
import { IS_VELAR } from '@/lib/brand';

// Rótulos das origens do lead. Função (e não constante) para traduzir no render.
function sourceLabels(t: (key: DictKey) => string): Record<string, string> {
  return {
    whatsapp: 'WhatsApp',
    instagram: 'Instagram',
    site_form: t('pipelines.source.site_form'),
    meta_leadgen: 'Meta Lead Ads',
    hotmart: 'Hotmart',
    manual: t('pipelines.source.manual'),
    import: t('pipelines.source.import'),
  };
}

// Valor vindo do banco (number) para o campo de texto, no formato do usuário
// (1490.5 → "1490,5" na Velar). Sem separador de milhar, para editar fácil.
function valueToInput(v: number | null | undefined): string {
  if (v === null || v === undefined) return '';
  return IS_VELAR ? String(v).replace('.', ',') : String(v);
}

// utm_ref's shape varies by source (Hotmart's {src, sck, xcod} vs. the
// site form's utm_source/utm_medium/utm_campaign) — render whatever
// keys are actually present rather than assuming one fixed shape.
function utmEntries(utm: Record<string, unknown> | null | undefined) {
  if (!utm) return [];
  return Object.entries(utm).filter(
    ([, v]) => v !== null && v !== undefined && v !== ''
  ) as [string, string | number][];
}

interface DealFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deal?: Deal | null;
  pipelineId: string;
  pipelines: Pipeline[];
  stages: PipelineStage[];
  defaultStageId?: string;
  onSaved: () => void;
}

export function DealForm({
  open,
  onOpenChange,
  deal,
  pipelineId,
  pipelines,
  stages,
  defaultStageId,
  onSaved,
}: DealFormProps) {
  const supabase = createClient();
  const { accountId, defaultCurrency, profile } = useAuth();
  // Defense in depth: the two entry points into this sheet (top-bar
  // and per-column "Add Deal") are already gated, but gate the submit
  // itself too so a viewer who reaches this form some other way (e.g.
  // a future entry point) gets a disabled button + tooltip instead of
  // a write that RLS silently drops.
  const canEdit = useCan('send-messages');
  const { t } = useTranslations();

  const [title, setTitle] = useState('');
  const [value, setValue] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [contactId, setContactId] = useState('');
  const [contactSearch, setContactSearch] = useState('');
  const [selectedPipelineId, setSelectedPipelineId] = useState(pipelineId);
  const [availableStages, setAvailableStages] =
    useState<PipelineStage[]>(stages);
  const [stageId, setStageId] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [expectedCloseDate, setExpectedCloseDate] = useState('');
  const [notes, setNotes] = useState('');

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [phoneCopied, setPhoneCopied] = useState(false);
  // Telefone/e-mail no card aberto, pra não precisar ir em Contatos.
  const selectedContact = contacts.find((c) => c.id === contactId);

  async function handleCopyPhone() {
    if (!selectedContact?.phone) return;
    await navigator.clipboard.writeText(selectedContact.phone);
    setPhoneCopied(true);
    setTimeout(() => setPhoneCopied(false), 2000);
  }
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [linkedConversation, setLinkedConversation] =
    useState<Conversation | null>(null);

  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [contactTagIds, setContactTagIds] = useState<string[]>([]);
  const [savingTags, setSavingTags] = useState(false);

  const [saving, setSaving] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const claimPicker = useClaimPipelinePicker();
  const [statusAction, setStatusAction] = useState<DealStatus | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Reset the form fields every time the sheet opens or its input
  // props change. This is a legitimate prop-driven sync; the rule is
  // over-cautious here, hence the block-level disable.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    setSelectedPipelineId(deal?.pipeline_id ?? pipelineId);
    setAvailableStages(stages);
    setContactSearch('');
    if (deal) {
      setTitle(deal.title);
      setValue(valueToInput(deal.value));
      setCurrency(deal.currency || defaultCurrency);
      // contact_id is nullable when the contact has been deleted
      // (migration 004: ON DELETE SET NULL). "" means "no selection".
      setContactId(deal.contact_id ?? '');
      setStageId(deal.stage_id);
      setAssignedTo(deal.assigned_to ?? '');
      setExpectedCloseDate(deal.expected_close_date ?? '');
      setNotes(deal.notes ?? '');
    } else {
      setTitle('');
      setValue('');
      setCurrency(defaultCurrency);
      setContactId('');
      setStageId(defaultStageId || stages[0]?.id || '');
      // 034: default a new deal's owner to whoever's creating it —
      // matches contact-form.tsx's owner_id default. Still a plain
      // dropdown, so anyone with edit rights can reassign it.
      setAssignedTo(profile?.id ?? '');
      setExpectedCloseDate('');
      setNotes('');
    }
  }, [
    open,
    deal,
    pipelineId,
    defaultStageId,
    stages,
    defaultCurrency,
    profile?.id,
  ]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Load supporting data once the sheet is open
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const p = await supabase.from('profiles').select('*').order('full_name');
      if (cancelled) return;
      setProfiles((p.data ?? []) as Profile[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, supabase]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const term = contactSearch.trim();
      const query = supabase
        .from('contacts')
        .select('id, name, phone, email')
        .order('name')
        .limit(30);
      const safeTerm = term.replace(/[%,()]/g, '');
      const { data, error } = await (safeTerm
        ? query.or(`name.ilike.%${safeTerm}%,phone.ilike.%${safeTerm}%`)
        : query);
      if (cancelled) return;
      if (error) {
        toast.error(t('pipelines.deal.toastSearchContactsFailed'));
        return;
      }
      setContacts((data ?? []) as Contact[]);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, contactSearch, supabase, t]);

  useEffect(() => {
    if (
      !open ||
      !contactId ||
      contacts.some((contact) => contact.id === contactId)
    )
      return;
    let cancelled = false;
    supabase
      .from('contacts')
      .select('id, name, phone, email')
      .eq('id', contactId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled && data)
          setContacts((current) => [data as Contact, ...current]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, contactId, contacts, supabase]);

  useEffect(() => {
    if (!open || selectedPipelineId === pipelineId) return;
    let cancelled = false;
    supabase
      .from('pipeline_stages')
      .select('*')
      .eq('pipeline_id', selectedPipelineId)
      .order('position')
      .then(({ data }) => {
        if (!cancelled) {
          setAvailableStages((data ?? []) as PipelineStage[]);
          setStageId(data?.[0]?.id ?? '');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedPipelineId, pipelineId, supabase]);

  // Fetch linked conversation for the selected contact (newest open one).
  // Clearing on no-selection is sync with prop state; the populated
  // case runs setLinkedConversation inside the async fetch callback.
  useEffect(() => {
    if (!open || !contactId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLinkedConversation(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('conversations')
        .select('*')
        .eq('contact_id', contactId)
        .order('last_message_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cancelled) return;
      setLinkedConversation((data as Conversation | null) ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, contactId, supabase]);

  // Tags belong to the contact, not the deal — only relevant once
  // there's an existing deal linked to a real contact to tag.
  useEffect(() => {
    if (!open || !deal || !contactId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setContactTagIds([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const [tagsRes, contactTagsRes] = await Promise.all([
        supabase.from('tags').select('*').order('name'),
        supabase
          .from('contact_tags')
          .select('tag_id')
          .eq('contact_id', contactId),
      ]);
      if (cancelled) return;
      setAllTags((tagsRes.data ?? []) as Tag[]);
      setContactTagIds(
        (contactTagsRes.data ?? []).map((ct) => ct.tag_id as string)
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [open, deal, contactId, supabase]);

  async function toggleTag(tagId: string) {
    if (!contactId) return;
    setSavingTags(true);
    const isSelected = contactTagIds.includes(tagId);

    if (isSelected) {
      const { error } = await supabase
        .from('contact_tags')
        .delete()
        .eq('contact_id', contactId)
        .eq('tag_id', tagId);
      if (!error) setContactTagIds((prev) => prev.filter((id) => id !== tagId));
      else toast.error(t('pipelines.deal.toastRemoveTagFailed'));
    } else {
      const { error } = await supabase
        .from('contact_tags')
        .insert({ contact_id: contactId, tag_id: tagId });
      if (!error) setContactTagIds((prev) => [...prev, tagId]);
      else toast.error(t('pipelines.deal.toastAddTagFailed'));
    }
    setSavingTags(false);
  }

  async function handleSave() {
    if (
      !title.trim() ||
      !contactId ||
      !stageId ||
      !availableStages.some((stage) => stage.id === stageId)
    ) {
      toast.error(t('pipelines.deal.toastRequired'));
      return;
    }
    setSaving(true);

    const payload = {
      title: title.trim(),
      value: parseDecimal(value) ?? 0,
      currency,
      contact_id: contactId,
      pipeline_id: selectedPipelineId,
      stage_id: stageId,
      assigned_to: assignedTo || null,
      notes: notes.trim() || null,
      expected_close_date: expectedCloseDate || null,
    };

    if (deal) {
      const { data: updated, error } = await supabase
        .from('deals')
        .update(payload)
        .eq('id', deal.id)
        .select('id');
      // A blocked-by-RLS write returns `error: null` with zero rows —
      // without this check a viewer/agent editing a deal they can't
      // actually write to would see a false "Deal updated" toast.
      if (error || !updated || updated.length === 0) {
        toast.error(
          error
            ? t('pipelines.deal.toastSaveFailed')
            : t('pipelines.deal.toastNoEditPermission')
        );
        setSaving(false);
        return;
      }
      if (
        deal.stage_id !== stageId ||
        deal.pipeline_id !== selectedPipelineId
      ) {
        void dispatchDealStageEvent({
          contactId: contactId,
          dealId: deal.id,
          pipelineId: selectedPipelineId,
          stageId,
          event: 'moved',
        });
        void applyRecurrenceAfterMove(deal.id, title.trim());
      }
    } else {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) {
        toast.error(t('pipelines.deal.toastNotSignedIn'));
        setSaving(false);
        return;
      }
      if (!accountId) {
        toast.error(t('pipelines.deal.toastNoAccount'));
        setSaving(false);
        return;
      }
      const { data: created, error } = await supabase
        .from('deals')
        .insert({
          ...payload,
          user_id: user.id,
          account_id: accountId,
          status: 'open',
        })
        .select('id')
        .single();
      if (error || !created) {
        toast.error(t('pipelines.deal.toastCreateFailed'));
        setSaving(false);
        return;
      }
      void dispatchDealStageEvent({
        contactId,
        dealId: created.id,
        pipelineId: selectedPipelineId,
        stageId,
        event: 'created',
      });
    }

    setSaving(false);
    toast.success(
      deal ? t('pipelines.deal.toastUpdated') : t('pipelines.deal.toastCreated')
    );
    onOpenChange(false);
    onSaved();
  }

  async function handleStatusChange(status: DealStatus) {
    if (!deal) return;
    setStatusAction(status);
    const { data: updated, error } = await supabase
      .from('deals')
      .update({ status })
      .eq('id', deal.id)
      .select('id');
    setStatusAction(null);
    if (error || !updated || updated.length === 0) {
      toast.error(
        error
          ? t('pipelines.deal.toastStatusFailed')
          : t('pipelines.deal.toastNoStatusPermission')
      );
      return;
    }
    toast.success(
      status === 'won'
        ? t('pipelines.deal.toastMarkedWon')
        : status === 'lost'
          ? t('pipelines.deal.toastMarkedLost')
          : t('pipelines.deal.toastReopened')
    );
    onOpenChange(false);
    onSaved();
  }

  async function handleClaim() {
    if (!deal || !profile?.id || !canEdit) return;
    const choice = await claimPicker.pickPipeline(deal.pipeline_id);
    if (choice.cancelled) return;
    setClaiming(true);

    // Claiming into one of the claimer's own pipelines moves the deal
    // to that pipeline's entry stage in the same write, so it can't end
    // up "theirs" but still sitting in the general pipeline.
    const targetPipelineId = choice.pipelineId;
    const targetStageId = targetPipelineId
      ? await entryStageId(supabase, targetPipelineId)
      : null;
    if (targetPipelineId && !targetStageId) {
      setClaiming(false);
      toast.error(t('pipelines.deal.toastNoStages'));
      return;
    }
    const { data, error } = await supabase
      .from('deals')
      .update(
        targetPipelineId
          ? {
              assigned_to: profile.id,
              pipeline_id: targetPipelineId,
              stage_id: targetStageId,
            }
          : { assigned_to: profile.id }
      )
      .eq('id', deal.id)
      .select('id');
    setClaiming(false);
    if (error || !data?.length) {
      toast.error(t('pipelines.deal.toastClaimFailed'));
      return;
    }
    if (targetPipelineId && targetStageId) {
      void dispatchDealStageEvent({
        contactId: deal.contact_id,
        dealId: deal.id,
        pipelineId: targetPipelineId,
        stageId: targetStageId,
        event: 'moved',
      });
      toast.success(t('pipelines.deal.toastClaimedMoved'));
      onOpenChange(false);
      onSaved();
      return;
    }
    setAssignedTo(profile.id);
    toast.success(t('pipelines.deal.toastClaimed'));
    onSaved();
  }

  async function handleDelete() {
    if (!deal) return;
    setDeleting(true);
    const { error } = await supabase.from('deals').delete().eq('id', deal.id);
    setDeleting(false);
    if (error) {
      toast.error(t('pipelines.deal.toastDeleteFailed'));
      return;
    }
    toast.success(t('pipelines.deal.toastDeleted'));
    setConfirmDelete(false);
    onOpenChange(false);
    onSaved();
  }

  return (
    <>
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full border-slate-700 bg-slate-900 p-0 text-slate-200 sm:max-w-lg"
      >
        <div className="flex h-full flex-col">
          <SheetHeader className="border-b border-slate-700/50 p-4">
            <SheetTitle className="text-white">
              {deal ? t('pipelines.deal.editTitle') : t('pipelines.deal.newTitle')}
            </SheetTitle>
          </SheetHeader>

          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            <div className="grid gap-2">
              <Label className="text-slate-300">{t('pipelines.deal.title')}</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('pipelines.deal.titlePlaceholder')}
                className="border-slate-700 bg-slate-800 text-white"
              />
            </div>

            <div className="grid gap-2">
              <Label className="text-slate-300">{t('pipelines.deal.contact')}</Label>
              <Input
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                placeholder={t('pipelines.deal.contactSearchPlaceholder')}
                className="border-slate-700 bg-slate-800 text-white"
              />
              <select
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
                className="focus:border-primary focus:ring-primary h-9 w-full rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-sm text-white outline-none focus:ring-1"
              >
                <option value="">{t('pipelines.deal.selectContact')}</option>
                {contactId && !contacts.some((c) => c.id === contactId) && (
                  <option value={contactId}>
                    {t('pipelines.deal.selectedContact')}
                  </option>
                )}
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name || formatPhone(c.phone)}
                  </option>
                ))}
              </select>

              {selectedContact?.phone && (
                <div className="flex items-center gap-1 rounded-lg border border-slate-700/60 bg-slate-800/50 px-2 py-1.5">
                  <Phone className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  <span className="flex-1 truncate text-sm text-white select-all">
                    {formatPhone(selectedContact.phone)}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyPhone}
                    title={t('pipelines.deal.copyPhone')}
                    className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-white"
                  >
                    {phoneCopied ? (
                      <Check className="text-primary h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <a
                    href={`https://wa.me/${normalizePhone(selectedContact.phone)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={t('pipelines.deal.openWhatsApp')}
                    className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-green-400"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}
              {selectedContact?.email && (
                <div className="flex items-center gap-1 px-2 text-xs text-slate-400">
                  <Mail className="h-3 w-3 shrink-0" />
                  <span className="truncate select-all">{selectedContact.email}</span>
                </div>
              )}

              {linkedConversation && (
                <Link
                  href="/inbox"
                  className="bg-primary/10 text-primary hover:bg-primary/20 mt-1 inline-flex items-center gap-1.5 self-start rounded-md px-2 py-1 text-xs"
                >
                  <MessageSquare className="h-3 w-3" />
                  {t('pipelines.deal.linkToConversation')}
                </Link>
              )}
            </div>

            {deal && contactId && (
              <div className="grid gap-2">
                <Label className="flex items-center gap-1.5 text-slate-300">
                  <TagsIcon className="h-3.5 w-3.5" />
                  {t('pipelines.deal.tags')}
                </Label>
                {allTags.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {t('pipelines.deal.noTagsYet')}{' '}
                    <Link
                      href="/settings?tab=tags"
                      className="text-primary hover:underline"
                    >
                      {t('pipelines.deal.createTagsInSettings')}
                    </Link>
                    .
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {allTags.map((tag) => {
                      const selected = contactTagIds.includes(tag.id);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => toggleTag(tag.id)}
                          disabled={savingTags}
                          className={`inline-flex cursor-pointer items-center rounded-full px-3 py-1 text-xs font-medium transition-all disabled:cursor-default ${
                            selected
                              ? 'ring-primary ring-2 ring-offset-1 ring-offset-slate-900'
                              : 'opacity-50 hover:opacity-80'
                          }`}
                          style={{
                            backgroundColor: tag.color + '20',
                            color: tag.color,
                          }}
                        >
                          {selected && <Check className="mr-1 size-3" />}
                          {tag.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-[1fr_110px] gap-3">
              <div className="grid gap-2">
                <Label className="text-slate-300">{t('pipelines.deal.value')}</Label>
                <div className="relative">
                  {IS_VELAR ? (
                    <span className="absolute top-1/2 left-2 -translate-y-1/2 text-xs text-slate-500">
                      {CURRENCIES.find((c) => c.code === currency)?.symbol ??
                        currency}
                    </span>
                  ) : (
                    <DollarSign className="absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  )}
                  <Input
                    type="text"
                    inputMode="decimal"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder={IS_VELAR ? '0,00' : '0'}
                    className={`border-slate-700 bg-slate-800 text-white ${IS_VELAR ? 'pl-9' : 'pl-7'}`}
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <Label className="text-slate-300">{t('pipelines.deal.currency')}</Label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="focus:border-primary h-9 w-full rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-sm text-white outline-none"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-2">
              <Label className="text-slate-300">
                {t('pipelines.deal.expectedCloseDate')}
              </Label>
              <Input
                type="date"
                value={expectedCloseDate}
                onChange={(e) => setExpectedCloseDate(e.target.value)}
                className="border-slate-700 bg-slate-800 text-white"
              />
            </div>

            <div className="grid gap-2">
              <Label className="text-slate-300">{t('pipelines.deal.pipeline')}</Label>
              <select
                value={selectedPipelineId}
                onChange={(e) => {
                  setSelectedPipelineId(e.target.value);
                  setAvailableStages(
                    e.target.value === pipelineId ? stages : []
                  );
                  setStageId(
                    e.target.value === pipelineId ? (stages[0]?.id ?? '') : ''
                  );
                }}
                className="h-9 w-full rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-sm text-white"
              >
                {pipelines.map((pipeline) => (
                  <option key={pipeline.id} value={pipeline.id}>
                    {pipeline.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-2">
              <Label className="text-slate-300">{t('pipelines.deal.stage')}</Label>
              <select
                value={stageId}
                onChange={(e) => setStageId(e.target.value)}
                className="focus:border-primary h-9 w-full rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-sm text-white outline-none"
              >
                {availableStages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-2">
              <Label className="text-slate-300">{t('pipelines.deal.assignedTo')}</Label>
              {deal && canEdit && profile?.id && assignedTo !== profile.id && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleClaim}
                  disabled={claiming}
                  className="border-primary/50 text-primary"
                >
                  {claiming ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    t('pipelines.deal.claim')
                  )}
                </Button>
              )}
              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="focus:border-primary h-9 w-full rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-sm text-white outline-none"
              >
                <option value="">{t('pipelines.deal.unassigned')}</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name || p.email}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-2">
              <Label className="text-slate-300">{t('pipelines.deal.notes')}</Label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('pipelines.deal.notesPlaceholder')}
                className="min-h-[100px] border-slate-700 bg-slate-800 text-white"
              />
            </div>

            {deal && deal.contact_id && (
              <DealTasksSection
                contactId={deal.contact_id}
                contactLabel={
                  deal.contact?.name ||
                  (deal.contact?.phone ? formatPhone(deal.contact.phone) : '') ||
                  deal.title
                }
                dealId={deal.id}
                assignedTo={deal.assigned_to}
                canEdit={canEdit}
                onChanged={onSaved}
              />
            )}

            {deal && (
              <div className="space-y-2 rounded-lg border border-slate-700 bg-slate-900/50 p-3">
                <p className="text-xs font-medium tracking-wider text-slate-400 uppercase">
                  {t('pipelines.deal.status')}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    onClick={() => handleStatusChange('won')}
                    disabled={!!statusAction || deal.status === 'won'}
                    className="bg-primary text-primary-foreground hover:bg-primary/90 flex-1 disabled:opacity-50"
                  >
                    {statusAction === 'won' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <Check className="mr-1 h-4 w-4" />
                        {t('pipelines.deal.markWon')}
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    onClick={() => handleStatusChange('lost')}
                    disabled={!!statusAction || deal.status === 'lost'}
                    className="flex-1 bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    {statusAction === 'lost' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <X className="mr-1 h-4 w-4" />
                        {t('pipelines.deal.markLost')}
                      </>
                    )}
                  </Button>
                </div>
                {deal.status && deal.status !== 'open' && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => handleStatusChange('open')}
                    disabled={!!statusAction}
                    className="w-full text-slate-400 hover:text-white"
                  >
                    {t('pipelines.deal.reopen')}
                  </Button>
                )}
              </div>
            )}

            {deal &&
              (deal.source ||
                deal.external_ref ||
                utmEntries(deal.utm_ref).length > 0) && (
                <div className="space-y-2 rounded-lg border border-slate-700 bg-slate-900/50 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-medium tracking-wider text-slate-400 uppercase">
                    <Radar className="h-3.5 w-3.5" />
                    {t('pipelines.deal.tracking')}
                  </p>
                  <dl className="space-y-1.5 text-sm">
                    {deal.source && (
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-slate-500">{t('pipelines.deal.source')}</dt>
                        <dd className="bg-primary/10 text-primary rounded-full px-2 py-0.5 text-xs font-medium">
                          {sourceLabels(t)[deal.source] ?? deal.source}
                        </dd>
                      </div>
                    )}
                    {deal.external_ref && (
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-slate-500">
                          {t('pipelines.deal.referenceId')}
                        </dt>
                        <dd className="font-mono text-xs break-all text-slate-300">
                          {deal.external_ref}
                        </dd>
                      </div>
                    )}
                    {utmEntries(deal.utm_ref).map(([key, val]) => (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2"
                      >
                        <dt className="text-slate-500">{key}</dt>
                        <dd className="text-right text-xs break-all text-slate-300">
                          {String(val)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
          </div>

          <div className="border-t border-slate-700/50 bg-slate-900/80 p-4">
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="flex-1 border-slate-700 bg-transparent text-slate-300 hover:bg-slate-800"
              >
                {t('pipelines.deal.cancel')}
              </Button>
              <GatedButton
                canAct={canEdit}
                gateReason={
                  deal
                    ? t('pipelines.gateEditDeals')
                    : t('pipelines.gateCreateDeals')
                }
                onClick={handleSave}
                disabled={saving || !title.trim() || !contactId || !stageId}
                wrapperClassName="flex-1"
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {saving
                  ? t('pipelines.deal.saving')
                  : deal
                    ? t('pipelines.deal.saveChanges')
                    : t('pipelines.deal.create')}
              </GatedButton>
            </div>

            {deal &&
              (confirmDelete ? (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs">
                  <span className="text-red-300">{t('pipelines.deal.confirmDelete')}</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      disabled={deleting}
                      className="rounded px-2 py-1 text-slate-300 hover:bg-slate-800"
                    >
                      {t('pipelines.deal.cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={handleDelete}
                      disabled={deleting}
                      className="rounded bg-red-600 px-2 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      {deleting
                        ? t('pipelines.deal.deleting')
                        : t('pipelines.deal.confirm')}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="mt-3 flex w-full items-center justify-center gap-1 text-xs text-red-400 hover:text-red-300"
                >
                  <Trash2 className="h-3 w-3" />
                  {t('pipelines.deal.delete')}
                </button>
              ))}
          </div>
        </div>
      </SheetContent>
    </Sheet>
    {claimPicker.dialog}
    </>
  );
}
