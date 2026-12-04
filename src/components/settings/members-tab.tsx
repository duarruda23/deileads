'use client';

// ============================================================
// MembersTab — Settings → Members
//
// Two stacked sections:
//   1. Roster   — every member of the account. Admin+ can change a
//                 teammate's role inline and remove them. Owner row
//                 is non-editable everywhere (transfer is its own
//                 separate flow, deferred to a later PR).
//   2. Pending  — outstanding invite links. Admin+ can revoke. The
//                 plaintext URL is gone after the create dialog
//                 closes, so we surface a "revoke + new link" hint
//                 rather than pretending we can resurface it.
//
// Role-gating
//   The tab itself is reachable by any member, but mutation buttons
//   are wrapped in `<RequireRole min="admin">` / `useCan` so an
//   agent or viewer sees the roster read-only. The server-side
//   RPCs (set_member_role, remove_account_member) double-check
//   the role anyway.
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Crown,
  KeyRound,
  Loader2,
  Mail,
  MailX,
  Plus,
  Shield,
  Trash2,
  UserCog,
  UserIcon,
  UsersRound,
} from 'lucide-react';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RequireRole } from '@/components/auth/require-role';
import { PasswordResetDialog } from '@/components/auth/password-reset-dialog';
import { useAuth } from '@/hooks/use-auth';
import { useTranslations } from '@/hooks/use-translations';
import type { DictKey } from '@/lib/i18n/dictionaries';
import { formatDate } from '@/lib/format';
import type { AccountRole } from '@/lib/auth/roles';
import { InviteMemberDialog } from './invite-member-dialog';
import { LeadVisibilityGrantsPanel } from './lead-visibility-grants-panel';

interface Member {
  user_id: string;
  full_name: string;
  email: string | null;
  avatar_url: string | null;
  role: AccountRole;
  joined_at: string;
}

interface Invitation {
  id: string;
  role: 'admin' | 'agent' | 'viewer';
  label: string | null;
  created_at: string;
  expires_at: string;
}

// Editable roles in the inline dropdown. Owner is never an option —
// promotions go through the (deferred) Transfer Ownership flow.
// Rótulos são chaves do dicionário, traduzidas no render com t().
const EDITABLE_ROLES: { value: AccountRole; label: DictKey }[] = [
  { value: 'admin', label: 'settings.role.admin' },
  { value: 'agent', label: 'settings.role.agent' },
  { value: 'viewer', label: 'settings.role.viewer' },
];

// Per-role chip metadata. The colour scale runs amber (owner —
// scarce, immutable) → primary (admin — significant) → slate
// (agent — operational default) → muted slate (viewer — read-
// only). Mirrors the sidebar's ROLE_CHIP so the two surfaces
// don't drift; once the surface stabilises this should hoist
// into a shared module.
const ROLE_CHIP: Record<
  AccountRole,
  { icon: typeof Crown; label: DictKey; className: string }
> = {
  owner: {
    icon: Crown,
    label: 'settings.role.owner',
    className:
      'border-amber-500/40 bg-amber-500/10 text-amber-300',
  },
  admin: {
    icon: Shield,
    label: 'settings.role.admin',
    className: 'border-primary/40 bg-primary/10 text-primary',
  },
  agent: {
    icon: UserCog,
    label: 'settings.role.agent',
    className: 'border-slate-700 bg-slate-800 text-slate-300',
  },
  viewer: {
    icon: UserIcon,
    label: 'settings.role.viewer',
    className: 'border-slate-800 bg-slate-900 text-slate-500',
  },
};

type TFn = (key: DictKey, vars?: Record<string, string | number>) => string;

function fmtExpiresIn(iso: string, t: TFn): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return t('settings.members.expired');
  const days = Math.floor(ms / (24 * 60 * 60 * 1000));
  if (days >= 1)
    return t(days === 1 ? 'settings.members.expiresInDay' : 'settings.members.expiresInDays', { n: days });
  const hours = Math.max(1, Math.floor(ms / (60 * 60 * 1000)));
  return t(hours === 1 ? 'settings.members.expiresInHour' : 'settings.members.expiresInHours', { n: hours });
}

export function MembersTab() {
  const { user, canManageMembers, accountRole } = useAuth();
  const { t } = useTranslations();

  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [removingMember, setRemovingMember] = useState<Member | null>(null);
  const [resettingMember, setResettingMember] = useState<Member | null>(null);
  const [pendingMemberAction, setPendingMemberAction] = useState<string | null>(
    null,
  );

  const loadEverything = useCallback(async () => {
    try {
      const [mres, ires] = await Promise.all([
        fetch('/api/account/members', { cache: 'no-store' }),
        canManageMembers
          ? fetch('/api/account/invitations', { cache: 'no-store' })
          : Promise.resolve(null),
      ]);

      if (!mres.ok) {
        const payload = await mres.json().catch(() => ({}));
        toast.error(payload.error || t('settings.members.loadError'));
        return;
      }
      const mdata = (await mres.json()) as { members: Member[] };
      setMembers(mdata.members);

      if (ires) {
        if (!ires.ok) {
          const payload = await ires.json().catch(() => ({}));
          toast.error(payload.error || t('settings.members.loadInvitesError'));
          return;
        }
        const idata = (await ires.json()) as { invitations: Invitation[] };
        setInvitations(idata.invitations);
      } else {
        setInvitations([]);
      }
    } catch (err) {
      console.error('[MembersTab] load error:', err);
      toast.error(t('settings.serverUnreachable'));
    } finally {
      setLoading(false);
    }
  }, [canManageMembers, t]);

  useEffect(() => {
    void loadEverything();
  }, [loadEverything]);

  async function handleRoleChange(member: Member, nextRole: AccountRole) {
    if (member.role === nextRole) return;
    // Optimistic update — flip the dropdown immediately so the UI
    // feels snappy. If the server PATCH fails we revert below so
    // the dropdown doesn't lie about the persisted state.
    const previousRole = member.role;
    setPendingMemberAction(member.user_id);
    setMembers((prev) =>
      prev.map((m) =>
        m.user_id === member.user_id ? { ...m, role: nextRole } : m,
      ),
    );
    try {
      const res = await fetch(`/api/account/members/${member.user_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole }),
      });
      if (!res.ok) {
        // Revert the optimistic flip. The toast on its own wasn't
        // enough — the dropdown was left showing the new role
        // forever, so the next interaction operated on a wrong
        // baseline (re-trying the same change would no-op via the
        // `member.role === nextRole` guard at the top).
        setMembers((prev) =>
          prev.map((m) =>
            m.user_id === member.user_id ? { ...m, role: previousRole } : m,
          ),
        );
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('settings.members.roleError'));
        return;
      }
      toast.success(
        t('settings.members.roleUpdated', {
          name: member.full_name || t('settings.members.memberFallback'),
          role: t(ROLE_CHIP[nextRole].label),
        }),
      );
    } catch (err) {
      // Same revert on network failure.
      setMembers((prev) =>
        prev.map((m) =>
          m.user_id === member.user_id ? { ...m, role: previousRole } : m,
        ),
      );
      console.error('[MembersTab] role change error:', err);
      toast.error(t('settings.serverUnreachable'));
    } finally {
      setPendingMemberAction(null);
    }
  }

  async function handleRemove() {
    if (!removingMember) return;
    setPendingMemberAction(removingMember.user_id);
    try {
      const res = await fetch(
        `/api/account/members/${removingMember.user_id}`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('settings.members.removeError'));
        return;
      }
      toast.success(
        t('settings.members.removed', {
          name: removingMember.full_name || t('settings.members.memberFallback'),
        }),
      );
      setMembers((prev) =>
        prev.filter((m) => m.user_id !== removingMember.user_id),
      );
      setRemovingMember(null);
    } catch (err) {
      console.error('[MembersTab] remove error:', err);
      toast.error(t('settings.serverUnreachable'));
    } finally {
      setPendingMemberAction(null);
    }
  }

  async function handleRevoke(invite: Invitation) {
    try {
      const res = await fetch(`/api/account/invitations/${invite.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('settings.members.revokeError'));
        return;
      }
      toast.success(t('settings.members.revoked'));
      setInvitations((prev) => prev.filter((i) => i.id !== invite.id));
    } catch (err) {
      console.error('[MembersTab] revoke error:', err);
      toast.error(t('settings.serverUnreachable'));
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6 mt-4">
      {/* Header + invite button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">{t('settings.members.title')}</h2>
          <p className="text-sm text-slate-400">
            {t('settings.members.subtitle')}
          </p>
        </div>
        <RequireRole min="admin">
          <Button
            onClick={() => setInviteOpen(true)}
            className="bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            <Plus className="size-4" />
            {t('settings.members.invite')}
          </Button>
        </RequireRole>
      </div>

      {/* Roster */}
      <Card className="bg-slate-900 border-slate-700 ring-0 ring-transparent">
        <CardContent className="p-0">
          <ul className="divide-y divide-slate-800">
            {members.map((member) => {
              const roleMeta = ROLE_CHIP[member.role];
              const RoleIcon = roleMeta.icon;
              const isSelf = member.user_id === user?.id;
              const isOwnerRow = member.role === 'owner';
              const isBusy = pendingMemberAction === member.user_id;

              return (
                <li
                  key={member.user_id}
                  // Mobile: stack identity (avatar+name+email) above the
                  // role/remove actions so the role dropdown's fixed
                  // 128px width doesn't force the name into a 50-pixel
                  // truncation. Desktop (sm+): everything inline as
                  // before.
                  className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:gap-4"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-4">
                    <Avatar className="size-9 shrink-0">
                      {member.avatar_url ? (
                        <AvatarImage
                          src={member.avatar_url}
                          alt={member.full_name || t('settings.members.memberFallback')}
                        />
                      ) : null}
                      <AvatarFallback className="bg-primary/10 text-sm font-medium text-primary">
                        {(member.full_name || member.email || 'U')
                          .charAt(0)
                          .toUpperCase()}
                      </AvatarFallback>
                    </Avatar>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-white">
                          {member.full_name || t('settings.members.unnamed')}
                        </span>
                        {isSelf && (
                          <Badge className="bg-slate-800 text-slate-300 border-slate-700 text-[10px] uppercase tracking-wide">
                            {t('settings.members.you')}
                          </Badge>
                        )}
                      </div>
                      {member.email && (
                        <p className="truncate text-xs text-slate-500">
                          {member.email}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Joined date stays desktop-only. The mobile row's
                      vertical density makes the joined date noise. */}
                  <div className="hidden sm:block text-right text-xs text-slate-500">
                    {t('settings.members.joined', { date: formatDate(member.joined_at) })}
                  </div>

                  {/* Actions cluster. On mobile this is its own row
                      below the identity block; on desktop it sits
                      inline. Items align to the start on mobile so the
                      role dropdown lines up under the avatar. */}
                  <div className="flex items-center gap-2 sm:gap-3">
                    {/* Role display / editor. Inline Select is admin+
                        only AND not allowed on the owner row (owner
                        changes go through transfer, which lands later). */}
                    {canManageMembers && !isOwnerRow && !isSelf ? (
                      <Select
                        value={member.role}
                        onValueChange={(v) =>
                          // Base UI Select can emit null on clear. We
                          // don't expose a clear affordance, so the
                          // guard is defensive — but the typed
                          // signature requires it.
                          v && handleRoleChange(member, v as AccountRole)
                        }
                      >
                        <SelectTrigger
                          className="w-32 bg-slate-800 border-slate-700 text-slate-200"
                          disabled={isBusy}
                        >
                          <SelectValue>
                            {(v: AccountRole) => (v ? t(ROLE_CHIP[v].label) : null)}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {EDITABLE_ROLES.map((r) => (
                            <SelectItem key={r.value} value={r.value}>
                              {t(r.label)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${roleMeta.className}`}
                      >
                        <RoleIcon className="size-3.5" />
                        {t(roleMeta.label)}
                      </span>
                    )}

                    {/* Remove. Admin+ only; never on the owner row;
                        never on yourself. Pre-polish styling was
                        neutral-default + red-on-hover — the
                        destructive intent was invisible until the
                        user moused over. Now red is the default
                        state with a darker shade on hover so the
                        affordance reads at-a-glance. */}
                    {/* Reset password. Only for someone below the
                        caller (owner → anyone; admin → agent/viewer),
                        same rule the API enforces. */}
                    {canManageMembers &&
                      !isOwnerRow &&
                      !isSelf &&
                      (accountRole === 'owner' ||
                        (member.role !== 'admin' && member.role !== 'owner')) && (
                        <Button
                          variant="outline"
                          size="sm"
                          title={t('settings.members.resetPassword')}
                          aria-label={t('settings.members.resetPassword')}
                          onClick={() => setResettingMember(member)}
                          disabled={isBusy}
                          className="border-slate-700 text-slate-300 hover:bg-slate-800"
                        >
                          <KeyRound className="size-4" />
                        </Button>
                      )}
                    {canManageMembers && !isOwnerRow && !isSelf && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setRemovingMember(member)}
                        title={t('settings.members.removeTitle')}
                        aria-label={t('settings.members.removeTitle')}
                        disabled={isBusy}
                        className="border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20 hover:border-red-500/60 hover:text-red-200"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      {/* Pending invitations — admin+ only */}
      <RequireRole min="admin">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <UsersRound className="size-4 text-slate-400" />
            <h3 className="text-sm font-semibold text-white">
              {t('settings.members.pending')}
            </h3>
            <Badge className="bg-slate-800 text-slate-400 border-slate-700">
              {invitations.length}
            </Badge>
          </div>
          {/* P10 — make the no-resend design explicit. Admins were
              confused why the pending list shows roles + expiry but
              no "copy link again" button. Stating the constraint up
              front (rather than letting the user discover it by
              looking for a button) keeps it from feeling like a bug. */}
          {invitations.length > 0 ? (
            <p className="mb-3 text-xs text-slate-500">
              {t('settings.members.pendingHint')}
            </p>
          ) : null}

          {invitations.length === 0 ? (
            <Card className="bg-slate-900 border-slate-700 ring-0 ring-transparent">
              <CardContent className="flex flex-col items-center justify-center py-8 text-center">
                <Mail className="size-6 text-slate-600" />
                <p className="mt-2 text-sm text-slate-400">
                  {t('settings.members.noPending')}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {t('settings.members.noPendingHint', { button: t('settings.members.invite') })}
                </p>
              </CardContent>
            </Card>
          ) : (
            <Card className="bg-slate-900 border-slate-700 ring-0 ring-transparent">
              <CardContent className="p-0">
                <ul className="divide-y divide-slate-800">
                  {invitations.map((inv) => {
                    const inviteRoleMeta = ROLE_CHIP[inv.role];
                    const InviteRoleIcon = inviteRoleMeta.icon;
                    return (
                    <li
                      key={inv.id}
                      className="flex flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap sm:gap-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="break-words text-sm font-medium text-white">
                            {inv.label || t('settings.members.untitledInvite')}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${inviteRoleMeta.className}`}
                          >
                            <InviteRoleIcon className="size-3" />
                            {t(inviteRoleMeta.label)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {t('settings.members.createdOn', { date: formatDate(inv.created_at) })} · {fmtExpiresIn(inv.expires_at, t)}
                        </p>
                      </div>

                      {/* Revoke: red default state, mirrors the
                          members-tab Remove button. Pre-polish version
                          read as a neutral secondary button until
                          hover. */}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleRevoke(inv)}
                        className="border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20 hover:border-red-500/60 hover:text-red-200"
                      >
                        <MailX className="size-4" />
                        {t('settings.members.revoke')}
                      </Button>
                    </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </RequireRole>

      {/* 034/035: who can see whose leads — admin-only, lives next
          to the roster rather than as its own settings tab since
          it's conceptually "member permissions," same bucket as
          roles above. */}
      <RequireRole min="admin">
        <LeadVisibilityGrantsPanel
          members={members.map((m) => ({ user_id: m.user_id, full_name: m.full_name }))}
        />
      </RequireRole>

      <InviteMemberDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        onCreated={loadEverything}
      />

      <PasswordResetDialog
        open={!!resettingMember}
        onOpenChange={(o) => {
          if (!o) setResettingMember(null);
        }}
        endpoint={`/api/account/members/${resettingMember?.user_id ?? ''}/password-reset`}
        targetName={resettingMember?.full_name || resettingMember?.email || t('settings.members.memberFallback')}
      />

      <Dialog
        open={removingMember !== null}
        onOpenChange={(open) => {
          if (!open) setRemovingMember(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto bg-slate-900 border-slate-700 sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <AlertTriangle className="size-4 text-amber-400" />
              {t('settings.members.removeTitle')}
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              {t('settings.members.removeBodyStart')}{' '}
              <span className="font-medium text-slate-300">
                {removingMember?.full_name || t('settings.members.thisTeammate')}
              </span>{' '}
              {t('settings.members.removeBodyEnd')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="bg-slate-900 border-slate-700">
            <Button
              variant="outline"
              onClick={() => setRemovingMember(null)}
              className="border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              {t('settings.cancel')}
            </Button>
            <Button
              onClick={handleRemove}
              disabled={!!pendingMemberAction}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {pendingMemberAction ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t('settings.members.removing')}
                </>
              ) : (
                t('settings.members.removeTitle')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
