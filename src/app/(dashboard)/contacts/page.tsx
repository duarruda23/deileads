'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { toast } from 'sonner';
import type { Contact, Tag, ContactTag } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Search,
  Plus,
  Upload,
  MoreHorizontal,
  Pencil,
  Trash2,
  Loader2,
  Users,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  UserPlus,
} from 'lucide-react';
import { ContactForm } from '@/components/contacts/contact-form';
import { ContactDetailView } from '@/components/contacts/contact-detail-view';
import { ImportModal } from '@/components/contacts/import-modal';
import { CustomFieldsManager } from '@/components/contacts/custom-fields-manager';
import { useCan } from '@/hooks/use-can';
import { GatedButton } from '@/components/ui/gated-button';
import { useClaimPipelinePicker } from '@/components/pipelines/claim-pipeline-picker';
import { claimContactLead } from '@/lib/leads/claim-client';
import { useTranslations } from '@/hooks/use-translations';
import { formatDate, formatNumber, formatPhone } from '@/lib/format';
import { IS_VELAR } from '@/lib/brand';
import type { DictKey } from '@/lib/i18n/dictionaries';
import { LEAD_CLASSES, type LeadClass } from '@/lib/ai-agent/config';
import {
  LeadClassBadge,
  isLeadClass,
} from '@/components/ai-autoatendimento/tab5-lead-class-badge';

const PAGE_SIZE = 25;

interface ContactWithTags extends Contact {
  tags?: Tag[];
  /** Classificação da IA (migration 052; só existe no banco da Velar). */
  ai_class?: string | null;
  ai_score?: number | null;
}

/** Filtro de classificação da IA: '' = todas, 'none' = sem classificação. */
type AiClassFilter = '' | LeadClass | 'none';

const aiClassKey = (k: LeadClass) => `contacts.aiClass.${k}` as DictKey;

export default function ContactsPage() {
  const { t } = useTranslations();
  useDocumentTitle(t('contacts.pageTitle'));
  const supabase = createClient();
  const canEdit = useCan('send-messages');
  const canEditSettings = useCan('edit-settings');
  const searchParams = useSearchParams();

  const [contacts, setContacts] = useState<ContactWithTags[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  // Deep-link from the pipelines page's "N leads disponíveis" badge
  // (?pool=1) lands here with the pool filter already on.
  const [poolOnly, setPoolOnly] = useState(
    () => searchParams.get('pool') === '1'
  );
  const [selectedTagId, setSelectedTagId] = useState('');
  const [aiClassFilter, setAiClassFilter] = useState<AiClassFilter>('');
  const [poolCount, setPoolCount] = useState(0);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [ownersMap, setOwnersMap] = useState<Record<string, string>>({});
  const claimPicker = useClaimPipelinePicker();

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editContact, setEditContact] = useState<Contact | null>(null);
  const [editContactTags, setEditContactTags] = useState<ContactTag[]>([]);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailContactId, setDetailContactId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [customFieldsOpen, setCustomFieldsOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);
  const [deleting, setDeleting] = useState(false);

  // All tags for display
  const [tagsMap, setTagsMap] = useState<Record<string, Tag>>({});

  const fetchTags = useCallback(async () => {
    const { data } = await supabase.from('tags').select('*');
    if (data) {
      const map: Record<string, Tag> = {};
      data.forEach((tag) => (map[tag.id] = tag));
      setTagsMap(map);
    }
  }, [supabase]);

  // 034: contacts.owner_id is a profiles.id — resolve names for
  // display. Any account member can read other profiles (RLS,
  // 023_platform_layer.sql).
  const fetchOwners = useCallback(async () => {
    const { data } = await supabase.from('profiles').select('id, full_name');
    if (data) {
      const map: Record<string, string> = {};
      data.forEach((p) => (map[p.id] = p.full_name || t('contacts.unnamed')));
      setOwnersMap(map);
    }
  }, [supabase, t]);

  // Caça-leads: count of unowned contacts, shown as a badge on the
  // pool filter toggle regardless of whether it's currently active.
  const fetchPoolCount = useCallback(async () => {
    const { count } = await supabase
      .from('contacts')
      .select('id', { count: 'exact', head: true })
      .is('owner_id', null);
    setPoolCount(count ?? 0);
  }, [supabase]);

  const fetchContacts = useCallback(async () => {
    setLoading(true);

    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = supabase
      .from('contacts')
      .select(selectedTagId ? '*, contact_tags!inner(tag_id)' : '*', {
        count: 'exact',
      })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (selectedTagId) query = query.eq('contact_tags.tag_id', selectedTagId);

    if (search.trim()) {
      const term = `%${search.trim()}%`;
      query = query.or(
        `name.ilike.${term},phone.ilike.${term},email.ilike.${term}`
      );
    }

    if (poolOnly) {
      query = query.is('owner_id', null);
    }

    // Só na Velar: no Deileads a coluna ai_class pode não existir.
    if (IS_VELAR && aiClassFilter) {
      query =
        aiClassFilter === 'none'
          ? query.is('ai_class', null)
          : query.eq('ai_class', aiClassFilter);
    }

    const { data, count, error } = await query;

    if (error) {
      toast.error(t('contacts.toastLoadFailed'));
      setLoading(false);
      return;
    }

    setTotalCount(count ?? 0);
    const rows = (data ?? []) as unknown as Contact[];

    if (rows.length === 0) {
      setContacts([]);
      setLoading(false);
      return;
    }

    // Fetch tags for these contacts
    const contactIds = rows.map((c) => c.id);
    const { data: contactTags } = await supabase
      .from('contact_tags')
      .select('contact_id, tag_id')
      .in('contact_id', contactIds);

    const tagsByContact: Record<string, string[]> = {};
    contactTags?.forEach((ct) => {
      if (!tagsByContact[ct.contact_id]) tagsByContact[ct.contact_id] = [];
      tagsByContact[ct.contact_id].push(ct.tag_id);
    });

    const enriched: ContactWithTags[] = rows.map((c) => ({
      ...c,
      tags: (tagsByContact[c.id] ?? [])
        .map((tid) => tagsMap[tid])
        .filter(Boolean),
    }));

    setContacts(enriched);
    setLoading(false);
  }, [supabase, page, search, poolOnly, selectedTagId, aiClassFilter, tagsMap, t]);

  // Load-once-on-mount-ish data fetches. Each setter inside runs
  // inside an async promise completion (Supabase await), not
  // synchronously in the effect body, so the cascade the lint rule
  // warns about doesn't apply here.
  useEffect(() => {
    fetchTags();
    fetchOwners();
    fetchPoolCount();
  }, [fetchTags, fetchOwners, fetchPoolCount]);

  useEffect(() => {
    fetchContacts();
  }, [fetchContacts]);

  async function claimContact(contactId: string, e?: React.MouseEvent) {
    e?.stopPropagation();
    const choice = await claimPicker.pickPipeline(null);
    if (choice.cancelled) return;
    setClaimingId(contactId);
    try {
      const res = await claimContactLead(contactId, choice.pipelineId);
      if (!res.ok) {
        toast.error(res.error || t('contacts.toastClaimFailed'));
        if (res.status === 409) {
          fetchContacts();
          fetchPoolCount();
        }
        return;
      }
      if (res.warning) toast.warning(res.warning);
      else toast.success(t('contacts.toastClaimed'));
      fetchContacts();
      fetchPoolCount();
    } catch {
      toast.error(t('contacts.toastServerUnreachable'));
    } finally {
      setClaimingId(null);
    }
  }

  function openAddForm() {
    setEditContact(null);
    setEditContactTags([]);
    setFormOpen(true);
  }

  async function openEditForm(contact: Contact) {
    const { data } = await supabase
      .from('contact_tags')
      .select('*')
      .eq('contact_id', contact.id);
    setEditContact(contact);
    setEditContactTags(data ?? []);
    setFormOpen(true);
  }

  function openDetail(contactId: string) {
    setDetailContactId(contactId);
    setDetailOpen(true);
  }

  function confirmDelete(contact: Contact) {
    setDeleteTarget(contact);
    setDeleteConfirmOpen(true);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);

    const { error } = await supabase
      .from('contacts')
      .delete()
      .eq('id', deleteTarget.id);

    if (error) {
      toast.error(t('contacts.toastDeleteFailed'));
    } else {
      toast.success(t('contacts.toastDeleted'));
      fetchContacts();
    }

    setDeleting(false);
    setDeleteConfirmOpen(false);
    setDeleteTarget(null);
  }

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);
  const hasNext = page < totalPages - 1;
  const hasPrev = page > 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">
            {t('contacts.pageTitle')}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {t('contacts.subtitle')}{' '}
            {totalCount > 0 &&
              t('contacts.totalCount', { n: formatNumber(totalCount) })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEditSettings && (
            <Button
              variant="outline"
              onClick={() => setCustomFieldsOpen(true)}
              className="border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              <SlidersHorizontal className="size-4" />
              {t('contacts.customFields')}
            </Button>
          )}
          <Button
            variant={poolOnly ? 'default' : 'outline'}
            onClick={() => {
              setPoolOnly((v) => !v);
              setPage(0);
            }}
            className={
              poolOnly
                ? 'bg-amber-500 text-slate-900 hover:bg-amber-500/90'
                : 'border-slate-700 text-slate-300 hover:bg-slate-800'
            }
          >
            <Users className="size-4" />
            {t('contacts.leadPool')}
            {poolCount > 0 ? ` (${formatNumber(poolCount)})` : ''}
          </Button>
          <GatedButton
            variant="outline"
            canAct={canEdit}
            gateReason={t('contacts.gateAddImport')}
            onClick={() => setImportOpen(true)}
            className="border-slate-700 text-slate-300 hover:bg-slate-800"
          >
            <Upload className="size-4" />
            {t('contacts.import')}
          </GatedButton>
          <GatedButton
            canAct={canEdit}
            gateReason={t('contacts.gateAddImport')}
            onClick={openAddForm}
            className="bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            <Plus className="size-4" />
            {t('contacts.addContact')}
          </GatedButton>
        </div>
      </div>

      {/* Search */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm flex-1 sm:min-w-56">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-500" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              // Reset pagination when the query changes — the result
              // set shrinks/grows, page N may no longer be valid.
              setPage(0);
            }}
            placeholder={t('contacts.searchPlaceholder')}
            className="border-slate-700 bg-slate-900 pl-8 text-white placeholder:text-slate-500"
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger className="max-w-full truncate rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200">
            {t('contacts.tagFilter')}
            {selectedTagId ? `: ${tagsMap[selectedTagId]?.name ?? ''}` : ''}
          </DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-72 overflow-y-auto border-slate-700 bg-slate-900 text-slate-200">
            <DropdownMenuCheckboxItem
              checked={!selectedTagId}
              onCheckedChange={() => {
                setSelectedTagId('');
                setPage(0);
              }}
            >
              {t('contacts.tagFilterAll')}
            </DropdownMenuCheckboxItem>
            {Object.values(tagsMap)
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((tag) => (
                <DropdownMenuCheckboxItem
                  key={tag.id}
                  checked={selectedTagId === tag.id}
                  onCheckedChange={() => {
                    setSelectedTagId(tag.id);
                    setPage(0);
                  }}
                >
                  {tag.name}
                </DropdownMenuCheckboxItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {IS_VELAR && (
          <select
            value={aiClassFilter}
            onChange={(e) => {
              setAiClassFilter(e.target.value as AiClassFilter);
              setPage(0);
            }}
            aria-label={t('contacts.aiClassFilter')}
            className="max-w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200"
          >
            <option value="">
              {t('contacts.aiClassFilter')}: {t('contacts.aiClassAll')}
            </option>
            {LEAD_CLASSES.map((k) => (
              <option key={k} value={k}>
                {t('contacts.aiClassFilter')}: {t(aiClassKey(k))}
              </option>
            ))}
            <option value="none">
              {t('contacts.aiClassFilter')}: {t('contacts.aiClassNone')}
            </option>
          </select>
        )}
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-lg border border-slate-800">
        <Table>
          <TableHeader>
            <TableRow className="border-slate-800 hover:bg-transparent">
              <TableHead className="text-slate-400">
                {t('contacts.col.name')}
              </TableHead>
              <TableHead className="text-slate-400">
                {t('contacts.col.phone')}
              </TableHead>
              {IS_VELAR && (
                <TableHead className="hidden text-slate-400 sm:table-cell">
                  {t('contacts.col.aiClass')}
                </TableHead>
              )}
              <TableHead className="hidden text-slate-400 md:table-cell">
                {t('contacts.col.email')}
              </TableHead>
              <TableHead className="hidden text-slate-400 lg:table-cell">
                {t('contacts.col.company')}
              </TableHead>
              <TableHead className="hidden text-slate-400 md:table-cell">
                {t('contacts.col.tags')}
              </TableHead>
              <TableHead className="hidden text-slate-400 lg:table-cell">
                {t('contacts.col.owner')}
              </TableHead>
              <TableHead className="hidden text-slate-400 lg:table-cell">
                {t('contacts.col.created')}
              </TableHead>
              <TableHead className="w-12 text-slate-400">
                <span className="sr-only">{t('contacts.actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow className="border-slate-800">
                <TableCell colSpan={IS_VELAR ? 9 : 8} className="py-12 text-center">
                  <div className="flex flex-col items-center gap-2">
                    <Loader2 className="text-primary size-6 animate-spin" />
                    <p className="text-sm text-slate-500">
                      {t('contacts.loading')}
                    </p>
                  </div>
                </TableCell>
              </TableRow>
            ) : contacts.length === 0 ? (
              <TableRow className="border-slate-800">
                <TableCell colSpan={IS_VELAR ? 9 : 8} className="py-12 text-center">
                  <div className="flex flex-col items-center gap-2">
                    <Users className="size-8 text-slate-600" />
                    <p className="text-sm text-slate-500">
                      {search ? t('contacts.noMatch') : t('contacts.empty')}
                    </p>
                    {!search && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={openAddForm}
                        className="mt-2 border-slate-700 text-slate-300 hover:bg-slate-800"
                      >
                        <Plus className="size-3.5" />
                        {t('contacts.addFirst')}
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              contacts.map((contact) => (
                <TableRow
                  key={contact.id}
                  className="cursor-pointer border-slate-800 hover:bg-slate-900/50"
                  onClick={() => openDetail(contact.id)}
                >
                  <TableCell className="max-w-[10rem] truncate font-medium text-white sm:max-w-none">
                    {contact.name || (
                      <span className="text-slate-500 italic">
                        {t('contacts.unnamed')}
                      </span>
                    )}
                    {!contact.owner_id && (
                      <span className="mt-0.5 block text-[11px] font-normal text-amber-400 lg:hidden">
                        {t('contacts.unclaimed')}
                      </span>
                    )}
                    {/* No celular a coluna Classificação fica escondida: o selo vai embaixo do nome. */}
                    {IS_VELAR && isLeadClass(contact.ai_class) && (
                      <span className="mt-1 block sm:hidden">
                        <LeadClassBadge
                          klass={contact.ai_class}
                          score={contact.ai_score}
                          label={t(aiClassKey(contact.ai_class))}
                          pointsLabel={t('contacts.aiClassPoints')}
                        />
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs whitespace-nowrap text-slate-300">
                    {formatPhone(contact.phone)}
                  </TableCell>
                  {IS_VELAR && (
                    <TableCell className="hidden sm:table-cell">
                      {isLeadClass(contact.ai_class) ? (
                        <LeadClassBadge
                          klass={contact.ai_class}
                          score={contact.ai_score}
                          label={t(aiClassKey(contact.ai_class))}
                          pointsLabel={t('contacts.aiClassPoints')}
                        />
                      ) : (
                        <span className="text-xs text-slate-600">-</span>
                      )}
                    </TableCell>
                  )}
                  <TableCell className="hidden text-sm text-slate-400 md:table-cell">
                    {contact.email || <span className="text-slate-600">-</span>}
                  </TableCell>
                  <TableCell className="hidden text-sm text-slate-400 lg:table-cell">
                    {contact.company || (
                      <span className="text-slate-600">-</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <div className="flex flex-wrap gap-1">
                      {contact.tags && contact.tags.length > 0 ? (
                        contact.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag.id}
                            className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium"
                            style={{
                              backgroundColor: tag.color + '20',
                              color: tag.color,
                            }}
                          >
                            {tag.name}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-slate-600">-</span>
                      )}
                      {contact.tags && contact.tags.length > 3 && (
                        <span className="text-[10px] text-slate-500">
                          +{contact.tags.length - 3}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-sm lg:table-cell">
                    {contact.owner_id ? (
                      <span className="text-slate-300">
                        {ownersMap[contact.owner_id] || t('contacts.unknown')}
                      </span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-amber-400">
                          {t('contacts.unclaimed')}
                        </span>
                        {canEdit && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={(e) => claimContact(contact.id, e)}
                            disabled={claimingId === contact.id}
                            className="border-primary/40 text-primary hover:bg-primary/10 h-6 px-2 text-[11px]"
                          >
                            {claimingId === contact.id ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              t('contacts.claim')
                            )}
                          </Button>
                        )}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-xs whitespace-nowrap text-slate-500 lg:table-cell">
                    {formatDate(contact.created_at)}
                  </TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="text-slate-400 hover:text-white"
                            onClick={(e) => e.stopPropagation()}
                          />
                        }
                      >
                        <MoreHorizontal className="size-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="end"
                        className="border-slate-700 bg-slate-900"
                      >
                        <DropdownMenuItem
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditForm(contact);
                          }}
                          className="text-slate-300 focus:bg-slate-800 focus:text-white"
                        >
                          <Pencil className="size-4" />
                          {t('contacts.edit')}
                        </DropdownMenuItem>
                        {/* No celular a coluna Responsável fica escondida:
                            o "Assumir" aparece aqui no menu da linha. */}
                        {!contact.owner_id && canEdit && (
                          <DropdownMenuItem
                            disabled={claimingId === contact.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              claimContact(contact.id);
                            }}
                            className="text-primary focus:bg-slate-800 lg:hidden"
                          >
                            <UserPlus className="size-4" />
                            {t('contacts.claim')}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator className="bg-slate-700" />
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={(e) => {
                            e.stopPropagation();
                            confirmDelete(contact);
                          }}
                        >
                          <Trash2 className="size-4" />
                          {t('contacts.delete')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            {t('contacts.showing', {
              from: formatNumber(page * PAGE_SIZE + 1),
              to: formatNumber(Math.min((page + 1) * PAGE_SIZE, totalCount)),
              total: formatNumber(totalCount),
            })}
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              disabled={!hasPrev}
              onClick={() => setPage((p) => p - 1)}
              aria-label={t('contacts.previousPage')}
              className="border-slate-700 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-30"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="px-2 text-xs text-slate-400">
              {t('contacts.pageOf', {
                page: formatNumber(page + 1),
                total: formatNumber(totalPages),
              })}
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              disabled={!hasNext}
              onClick={() => setPage((p) => p + 1)}
              aria-label={t('contacts.nextPage')}
              className="border-slate-700 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-30"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Contact Form Dialog */}
      <ContactForm
        open={formOpen}
        onOpenChange={setFormOpen}
        contact={editContact}
        contactTags={editContactTags}
        onSaved={() => {
          fetchContacts();
          fetchTags();
        }}
        onViewExisting={(id) => {
          setFormOpen(false);
          openDetail(id);
        }}
      />

      {/* Contact Detail Sheet */}
      <ContactDetailView
        open={detailOpen}
        onOpenChange={setDetailOpen}
        contactId={detailContactId}
        onUpdated={fetchContacts}
      />

      {/* Import Modal */}
      <ImportModal
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={fetchContacts}
      />

      {/* Custom Fields Manager (admin+) */}
      {canEditSettings && (
        <CustomFieldsManager
          open={customFieldsOpen}
          onOpenChange={setCustomFieldsOpen}
        />
      )}

      {/* Delete Confirmation */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="border-slate-700 bg-slate-900 text-slate-200 sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-white">
              {t('contacts.deleteTitle')}
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              {t('contacts.deleteConfirmBefore')}{' '}
              <span className="font-medium break-words text-slate-200">
                {deleteTarget?.name || formatPhone(deleteTarget?.phone)}
              </span>
              {t('contacts.deleteConfirmAfter')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="border-slate-700 bg-slate-900">
            <Button
              variant="outline"
              onClick={() => setDeleteConfirmOpen(false)}
              className="border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              {t('contacts.cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting && <Loader2 className="size-4 animate-spin" />}
              {t('contacts.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {claimPicker.dialog}
    </div>
  );
}
