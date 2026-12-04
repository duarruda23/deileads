'use client';

import { useEffect, useState, useCallback } from 'react';
import { toast } from 'sonner';
import {
  Eye,
  EyeOff,
  Copy,
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
  Zap,
  AlertTriangle,
  RotateCcw,
  ArrowLeft,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useTranslations } from '@/hooks/use-translations';
import { formatDateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/accordion';
import type { WhatsAppConfig as WhatsAppConfigType } from '@/types';
import { WhatsAppEmbeddedSignup } from './whatsapp-embedded-signup';

const MASKED_TOKEN = '••••••••••••••••';

type ConnectionStatus = 'connected' | 'disconnected' | 'unknown';
type ResetReason = 'token_corrupted' | 'meta_api_error' | null;

interface WhatsAppConfigFormProps {
  /** auth.users.id of the vendor this connection belongs to. Defaults
   *  to the signed-in user — pass a teammate's id (admin+ only, the
   *  API enforces this server-side) to manage their connection. */
  targetUserId?: string;
  /** Display name shown in the header when managing someone else's
   *  connection (omitted when managing your own). */
  targetLabel?: string;
  /** Shown when this form is opened from the multi-vendor list
   *  (whatsapp-config.tsx) — lets the admin go back to the roster. */
  onBack?: () => void;
  /** Called after a successful save/reset so the parent list can
   *  refresh its rows. No-op when rendered standalone (agent's own
   *  connection, no list wrapping it). */
  onChanged?: () => void;
}

/**
 * 034: one vendor's WhatsApp connection. Extracted from the original
 * single-account-wide form (whatsapp-config.tsx) so the same UI can
 * be reused both standalone (an agent managing their own number) and
 * per-row inside the admin's multi-vendor list.
 */
export function WhatsAppConfigForm({
  targetUserId,
  targetLabel,
  onBack,
  onChanged,
}: WhatsAppConfigFormProps) {
  const supabase = createClient();
  const { t } = useTranslations();
  const { user, accountId, loading: authLoading, profileLoading } = useAuth();
  const effectiveUserId = targetUserId ?? user?.id ?? null;
  const isSelf = !targetUserId || targetUserId === user?.id;
  const userIdQuery = isSelf ? '' : `?userId=${encodeURIComponent(effectiveUserId ?? '')}`;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [config, setConfig] = useState<WhatsAppConfigType | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('unknown');
  const [resetReason, setResetReason] = useState<ResetReason>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');

  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [wabaId, setWabaId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [pin, setPin] = useState('');
  const [tokenEdited, setTokenEdited] = useState(false);

  // True once /register has succeeded on Meta's side (timestamp set
  // in the row). When false, the saved config is metadata-only and
  // Meta will silently drop every inbound event — that's the
  // multi-number bug that prompted this work.
  const isRegistered = Boolean(config?.registered_at);
  const lastRegistrationError = config?.last_registration_error ?? null;

  const [verifyingRegistration, setVerifyingRegistration] = useState(false);
  type RegistrationProbe = {
    live: boolean;
    checks: Record<string, boolean | null>;
    errors?: string[];
    last_registration_error?: string | null;
    registered_at?: string | null;
    subscribed_apps_at?: string | null;
  };
  const [registrationProbe, setRegistrationProbe] =
    useState<RegistrationProbe | null>(null);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/whatsapp/webhook`
      : '';

  const fetchConfig = useCallback(async (acctId: string, forUserId: string) => {
    setLoading(true);
    try {
      // 034: whatsapp_config is one-row-per-vendor — scope by both
      // account_id and this specific vendor's user_id.
      const { data, error } = await supabase
        .from('whatsapp_config')
        .select('*')
        .eq('account_id', acctId)
        .eq('user_id', forUserId)
        .maybeSingle();

      if (error) {
        console.error('Failed to load config row:', error);
      }

      if (data) {
        setConfig(data);
        setPhoneNumberId(data.phone_number_id || '');
        setWabaId(data.waba_id || '');
        setAccessToken(MASKED_TOKEN);
        setVerifyToken('');
        setPin('');
        setTokenEdited(false);
      } else {
        setConfig(null);
        setPhoneNumberId('');
        setWabaId('');
        setAccessToken('');
        setVerifyToken('');
        setPin('');
        setTokenEdited(false);
      }
      // Clear any stale probe result when reloading the row.
      setRegistrationProbe(null);

      // Then verify health via the API (decrypts token + pings Meta)
      if (data) {
        try {
          const res = await fetch(`/api/whatsapp/config${userIdQuery}`, { method: 'GET' });
          const payload = await res.json();

          if (payload.connected) {
            setConnectionStatus('connected');
            setResetReason(null);
            setStatusMessage('');
          } else {
            setConnectionStatus('disconnected');
            setResetReason(payload.needs_reset ? 'token_corrupted' : payload.reason === 'meta_api_error' ? 'meta_api_error' : null);
            setStatusMessage(payload.message || '');
          }
        } catch (err) {
          console.error('Health check failed:', err);
          setConnectionStatus('disconnected');
        }
      } else {
        setConnectionStatus('disconnected');
        setResetReason(null);
        setStatusMessage('');
      }
    } catch (err) {
      console.error('fetchConfig error:', err);
      toast.error(t('settings.wa.loadError'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, userIdQuery]);

  useEffect(() => {
    // Need both the auth session (`!authLoading`) AND the profile
    // (`!profileLoading`, which carries `accountId`). Without the
    // second guard, the effect would fire with `accountId === null`
    // for the first render window and bail without ever retrying
    // once the profile arrives.
    if (authLoading || profileLoading) return;
    if (!user || !accountId || !effectiveUserId) {
      setLoading(false);
      return;
    }
    fetchConfig(accountId, effectiveUserId);
  }, [authLoading, profileLoading, user, accountId, effectiveUserId, fetchConfig]);

  async function handleSave() {
    if (!phoneNumberId.trim()) {
      toast.error(t('settings.wa.phoneIdRequired'));
      return;
    }
    if (!config && (!accessToken.trim() || !tokenEdited)) {
      toast.error(t('settings.wa.tokenRequired'));
      return;
    }

    try {
      setSaving(true);

      // Always POST through the API — it verifies with Meta and encrypts
      // the access_token server-side with ENCRYPTION_KEY. Skipping this
      // and writing direct to Supabase stores the token in plaintext,
      // which then fails decryption on every subsequent health check.
      const payload: Record<string, unknown> = {
        phone_number_id: phoneNumberId.trim(),
        waba_id: wabaId.trim() || null,
        verify_token: verifyToken.trim() || null,
        // Optional — only sent when the user filled it in. The server
        // requires it on first save or when changing numbers; for a
        // simple token rotation, leaving it blank skips re-register.
        pin: pin.trim() || null,
        // 034: only meaningful for an admin managing a teammate's row
        // — the API defaults to the caller's own id otherwise.
        user_id: effectiveUserId,
      };

      if (tokenEdited && accessToken !== MASKED_TOKEN && accessToken.trim()) {
        payload.access_token = accessToken.trim();
      } else if (config) {
        // Existing config — reuse stored encrypted token by decrypting on the
        // server. But our POST handler requires an access_token to verify
        // with Meta. If the user didn't change the token, we need to signal
        // that. Simplest: require token re-entry if they're updating.
        toast.error(t('settings.wa.tokenReenter'));
        setSaving(false);
        return;
      }

      const res = await fetch('/api/whatsapp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || t('settings.wa.saveError'));
        setSaving(false);
        return;
      }

      // The route now returns a structured outcome:
      //   * registered=true   → number is live, events will flow
      //   * registered=false  → credentials saved but /register
      //                         failed; UI shows the specific error
      //                         and a retry path. registration_error
      //                         is human-readable from Meta.
      if (data.registered === false && data.registration_error) {
        toast.error(
          t('settings.wa.savedNotRegistered', { error: data.registration_error }),
          { duration: 12000 },
        );
      } else if (data.registration_skipped) {
        // Credentials saved + verified, but /register was skipped
        // because no PIN was supplied (e.g. a Meta test number).
        // Don't claim the number is "Live" — point at the
        // Registration status banner instead.
        toast.success(
          t('settings.wa.savedSkipped'),
          { duration: 10000 },
        );
        setPin('');
      } else {
        toast.success(
          data.phone_info?.verified_name
            ? t('settings.wa.savedActive', { name: data.phone_info.verified_name })
            : t('settings.wa.savedConnected'),
        );
        // Clear the PIN so subsequent saves don't accidentally
        // re-register (which would void the active subscription if
        // the PIN became stale).
        setPin('');
      }

      if (accountId && effectiveUserId) await fetchConfig(accountId, effectiveUserId);
      onChanged?.();
    } catch (err) {
      console.error('Save error:', err);
      toast.error(t('settings.wa.saveError'));
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    try {
      setTesting(true);
      const res = await fetch(`/api/whatsapp/config${userIdQuery}`, { method: 'GET' });
      const payload = await res.json();

      if (payload.connected) {
        setConnectionStatus('connected');
        setResetReason(null);
        setStatusMessage('');
        toast.success(
          payload.phone_info?.verified_name
            ? t('settings.wa.testConnectedTo', { name: payload.phone_info.verified_name })
            : t('settings.wa.testOk')
        );
      } else {
        setConnectionStatus('disconnected');
        setResetReason(payload.needs_reset ? 'token_corrupted' : payload.reason === 'meta_api_error' ? 'meta_api_error' : null);
        setStatusMessage(payload.message || '');
        toast.error(payload.message || t('settings.wa.testFailed'));
      }
    } catch (err) {
      console.error('Test connection error:', err);
      setConnectionStatus('disconnected');
      toast.error(t('settings.wa.testNetwork'));
    } finally {
      setTesting(false);
    }
  }

  async function handleVerifyRegistration() {
    setVerifyingRegistration(true);
    setRegistrationProbe(null);
    try {
      const res = await fetch(`/api/whatsapp/config/verify-registration${userIdQuery}`, {
        method: 'GET',
      });
      const data = (await res.json()) as RegistrationProbe;
      setRegistrationProbe(data);
      if (data.live) {
        toast.success(t('settings.wa.probeLive'));
      } else {
        toast.error(
          t('settings.wa.probeNotLive'),
          { duration: 8000 },
        );
      }
      if (accountId && effectiveUserId) await fetchConfig(accountId, effectiveUserId);
    } catch (err) {
      console.error('verify-registration failed:', err);
      toast.error(t('settings.wa.probeError'));
    } finally {
      setVerifyingRegistration(false);
    }
  }

  async function handleReset() {
    if (!confirm(t('settings.wa.resetConfirm'))) {
      return;
    }

    try {
      setResetting(true);
      const res = await fetch(`/api/whatsapp/config${userIdQuery}`, { method: 'DELETE' });
      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || t('settings.wa.resetError'));
        return;
      }

      toast.success(t('settings.wa.resetDone'));
      setConfig(null);
      setPhoneNumberId('');
      setWabaId('');
      setAccessToken('');
      setVerifyToken('');
      setTokenEdited(false);
      setConnectionStatus('disconnected');
      setResetReason(null);
      setStatusMessage('');
      onChanged?.();
    } catch (err) {
      console.error('Reset error:', err);
      toast.error(t('settings.wa.resetError'));
    } finally {
      setResetting(false);
    }
  }

  function handleCopyWebhookUrl() {
    navigator.clipboard.writeText(webhookUrl);
    toast.success(t('settings.wa.webhookCopied'));
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }

  const showResetBanner = resetReason === 'token_corrupted';

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px] mt-4">
      {/* Main config form */}
      <div className="min-w-0 space-y-6">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            {t('settings.wa.back')}
          </button>
        )}
        {targetLabel && (
          <p className="text-sm text-slate-400">
            {t('settings.wa.managing')} <span className="text-white font-medium">{targetLabel}</span>.
          </p>
        )}

        {/* Corrupted-token reset banner */}
        {showResetBanner && (
          <Alert className="bg-amber-950/40 border-amber-600/40">
            <div className="flex items-start gap-3">
              <AlertTriangle className="size-5 text-amber-400 mt-0.5 shrink-0" />
              <div className="flex-1">
                <AlertTitle className="text-amber-200 mb-1">
                  {t('settings.wa.tokenCorrupted')}
                </AlertTitle>
                <AlertDescription className="text-amber-100/80 text-sm">
                  {statusMessage}
                </AlertDescription>
                <Button
                  onClick={handleReset}
                  disabled={resetting}
                  size="sm"
                  className="mt-3 bg-amber-600 hover:bg-amber-700 text-white"
                >
                  {resetting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      {t('settings.wa.resetting')}
                    </>
                  ) : (
                    <>
                      <RotateCcw className="size-4" />
                      {t('settings.wa.reset')}
                    </>
                  )}
                </Button>
              </div>
            </div>
          </Alert>
        )}

        {/* Connection Status */}
        <Alert className="bg-slate-900 border-slate-700">
          <div className="flex items-center gap-2">
            {connectionStatus === 'connected' ? (
              <CheckCircle2 className="size-4 text-primary" />
            ) : (
              <XCircle className="size-4 text-red-500" />
            )}
            <AlertTitle className="text-white mb-0">
              {connectionStatus === 'connected' ? t('settings.wa.credsValid') : t('settings.waRoster.notConnected')}
            </AlertTitle>
          </div>
          <AlertDescription className="text-slate-400">
            {connectionStatus === 'connected'
              ? t('settings.wa.credsValidBody')
              : statusMessage || t('settings.wa.notConnectedBody')}
          </AlertDescription>
        </Alert>

        {/* 046: Embedded Signup with coexistence — the number keeps
            working in the WhatsApp Business app. The manual form
            below stays for numbers that live only on the Cloud API. */}
        <WhatsAppEmbeddedSignup
          targetUserId={effectiveUserId}
          onConnected={() => {
            if (accountId && effectiveUserId) void fetchConfig(accountId, effectiveUserId);
            onChanged?.();
          }}
        />

        {config?.onboarding_type === 'coexistence' && (
          <Alert
            className={
              config.smb_sync_error
                ? 'bg-amber-950/30 border-amber-700/50'
                : 'bg-slate-900 border-slate-700'
            }
          >
            <AlertTitle className="text-white mb-1">
              {t('settings.wa.coexTitle')}
            </AlertTitle>
            <AlertDescription className="text-slate-400 text-sm space-y-1">
              <p>
                {t('settings.wa.coexContacts')}{' '}
                {config.smb_contacts_sync_at ? t('settings.wa.importRequested') : t('settings.wa.importNotRequested')} ·{' '}
                {t('settings.wa.coexHistory')}{' '}
                {config.smb_history_sync_at ? t('settings.wa.importRequested') : t('settings.wa.importNotRequested')}
              </p>
              <p>
                {t('settings.wa.coexBody')}
              </p>
              {config.smb_sync_error && (
                <p className="text-amber-200">{t('settings.wa.coexError', { error: config.smb_sync_error })}</p>
              )}
            </AlertDescription>
          </Alert>
        )}

        {/* Registration Status — the "is it actually live?" check.
            Credentials being valid is necessary but not sufficient;
            without a successful /register call the number won't
            receive inbound events. Surface this dimension separately
            so users don't trust a misleading green banner. */}
        {config && (
          <Alert
            className={
              isRegistered
                ? 'bg-emerald-950/30 border-emerald-700/50'
                : 'bg-amber-950/30 border-amber-700/50'
            }
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                {isRegistered ? (
                  <CheckCircle2 className="size-4 text-emerald-400" />
                ) : (
                  <AlertTriangle className="size-4 text-amber-400" />
                )}
                <AlertTitle
                  className={
                    'mb-0 ' + (isRegistered ? 'text-emerald-200' : 'text-amber-200')
                  }
                >
                  {isRegistered
                    ? t('settings.wa.registered')
                    : t('settings.wa.notRegistered')}
                </AlertTitle>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleVerifyRegistration}
                disabled={verifyingRegistration}
                className="border-slate-700 bg-transparent text-slate-200 hover:bg-slate-800 h-7"
              >
                {verifyingRegistration ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Zap className="size-3.5" />
                )}
                {t('settings.wa.verify')}
              </Button>
            </div>
            <AlertDescription className="text-slate-400 mt-2 text-xs leading-relaxed">
              {isRegistered ? (
                <>
                  {t('settings.wa.subscribedSince')}{' '}
                  {config.registered_at
                    ? formatDateTime(config.registered_at)
                    : t('settings.wa.unknownDate')}
                  . {t('settings.wa.clickVerifyBefore')} <strong>{t('settings.wa.verify')}</strong>{' '}
                  {t('settings.wa.clickVerifyAfter')}
                </>
              ) : lastRegistrationError ? (
                <>
                  {t('settings.wa.lastAttemptFailed')}{' '}
                  <span className="text-red-300">
                    &quot;{lastRegistrationError}&quot;
                  </span>
                  . {t('settings.wa.fixPin')}
                </>
              ) : (
                <>
                  {t('settings.wa.legacyNumber')}
                </>
              )}
            </AlertDescription>

            {registrationProbe && (
              <div className="mt-3 rounded border border-slate-700 bg-slate-900/60 px-3 py-2 space-y-1.5 text-[11px]">
                <p className="font-medium text-slate-200">
                  {t('settings.wa.diagnosis')}{' '}
                  <span className={registrationProbe.live ? 'text-emerald-400' : 'text-amber-400'}>
                    {registrationProbe.live ? t('settings.wa.live') : t('settings.wa.notLive')}
                  </span>
                </p>
                <ul className="space-y-0.5 text-slate-400">
                  {Object.entries(registrationProbe.checks).map(([k, v]) => (
                    <li key={k} className="flex items-center gap-1.5">
                      {v === true ? (
                        <CheckCircle2 className="size-3 text-emerald-400 shrink-0" />
                      ) : v === false ? (
                        <XCircle className="size-3 text-red-400 shrink-0" />
                      ) : (
                        <span className="size-3 rounded-full border border-slate-600 shrink-0" />
                      )}
                      <code className="text-slate-300">{k}</code>
                    </li>
                  ))}
                </ul>
                {(registrationProbe.errors ?? []).length > 0 && (
                  <ul className="pt-1 space-y-0.5 text-red-300">
                    {registrationProbe.errors?.map((e, i) => (
                      <li key={i}>• {e}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Alert>
        )}

        {/* API Credentials */}
        <Card className="bg-slate-900 border-slate-700 ring-0 ring-transparent">
          <CardHeader>
            <CardTitle className="text-white">{t('settings.wa.apiCreds')}</CardTitle>
            <CardDescription className="text-slate-400">
              {t('settings.wa.apiCredsBody')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label className="text-slate-300">Phone Number ID</Label>
              <Input
                placeholder={t('settings.wa.example', { value: '100234567890123' })}
                value={phoneNumberId}
                onChange={(e) => setPhoneNumberId(e.target.value)}
                autoComplete="off"
                className="bg-slate-800 border-slate-700 text-white placeholder:text-slate-500"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-slate-300">WhatsApp Business Account ID</Label>
              <Input
                placeholder={t('settings.wa.example', { value: '100234567890456' })}
                value={wabaId}
                onChange={(e) => setWabaId(e.target.value)}
                autoComplete="off"
                className="bg-slate-800 border-slate-700 text-white placeholder:text-slate-500"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-slate-300">{t('settings.wa.permanentToken')}</Label>
              <div className="relative">
                <Input
                  type={showToken ? 'text' : 'password'}
                  placeholder={t('settings.wa.tokenPlaceholder')}
                  value={accessToken}
                  onChange={(e) => {
                    setAccessToken(e.target.value);
                    setTokenEdited(true);
                  }}
                  onFocus={() => {
                    if (accessToken === MASKED_TOKEN) {
                      setAccessToken('');
                      setTokenEdited(true);
                    }
                  }}
                  // `off` alone is unreliable for password-type
                  // fields in Chrome — it still offered to fill the
                  // account's own login password here. `new-password`
                  // is the value Chrome actually honors to mean
                  // "this isn't a login field."
                  autoComplete="new-password"
                  className="bg-slate-800 border-slate-700 text-white placeholder:text-slate-500 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowToken(!showToken)}
                  aria-label={showToken ? t('settings.hideValues') : t('settings.showValues')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors"
                >
                  {showToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {config && !tokenEdited && (
                <p className="text-xs text-slate-500">
                  {t('settings.wa.tokenHidden')}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label className="text-slate-300">Webhook Verify Token</Label>
              <Input
                placeholder={t('settings.wa.verifyPlaceholder')}
                value={verifyToken}
                onChange={(e) => setVerifyToken(e.target.value)}
                autoComplete="off"
                className="bg-slate-800 border-slate-700 text-white placeholder:text-slate-500"
              />
              <p className="text-xs text-slate-500">
                {t('settings.wa.verifyHint')}
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-slate-300">
                {t('settings.wa.pin')}
                <span className="ml-1 text-slate-500">{t('settings.optional')}</span>
              </Label>
              <Input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder={t('settings.wa.pinPlaceholder')}
                value={pin}
                onChange={(e) =>
                  setPin(e.target.value.replace(/\D/g, '').slice(0, 6))
                }
                autoComplete="off"
                className="bg-slate-800 border-slate-700 text-white placeholder:text-slate-500 tracking-widest"
              />
              <p className="text-xs text-slate-500 leading-relaxed">
                {t('settings.wa.pinHint1')}{' '}
                <strong className="text-slate-300">
                  {t('settings.wa.pinHintPath')}
                </strong>
                {t('settings.wa.pinHint2')}{' '}
                <strong className="text-slate-300">{t('settings.wa.pinHintTest')}</strong>{' '}
                {t('settings.wa.pinHint3')}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Webhook URL */}
        <Card className="bg-slate-900 border-slate-700 ring-0 ring-transparent">
          <CardHeader>
            <CardTitle className="text-white">{t('settings.wa.webhookTitle')}</CardTitle>
            <CardDescription className="text-slate-400">
              {t('settings.wa.webhookBody')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <Label className="text-slate-300">{t('settings.ig.callbackLabel')}</Label>
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={webhookUrl}
                  className="min-w-0 bg-slate-800 border-slate-700 text-slate-300 font-mono text-sm"
                />
                <Button
                  variant="outline"
                  size="icon"
                  onClick={handleCopyWebhookUrl}
                  aria-label={t('settings.copy')}
                  className="shrink-0 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800"
                >
                  <Copy className="size-4" />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Action Buttons */}
        <div className="flex flex-wrap gap-3">
          <Button
            onClick={handleSave}
            disabled={saving}
            className="bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            {saving ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {t('settings.saving')}
              </>
            ) : (
              t('settings.wa.save')
            )}
          </Button>
          <Button
            variant="outline"
            onClick={handleTestConnection}
            disabled={testing || !config}
            className="border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800"
          >
            {testing ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {t('settings.wa.testing')}
              </>
            ) : (
              <>
                <Zap className="size-4" />
                {t('settings.wa.test')}
              </>
            )}
          </Button>
          {config && (
            <Button
              variant="outline"
              onClick={handleReset}
              disabled={resetting}
              className="border-red-900 text-red-400 hover:text-red-300 hover:bg-red-950/40"
            >
              {resetting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t('settings.wa.resetting')}
                </>
              ) : (
                <>
                  <RotateCcw className="size-4" />
                  {t('settings.wa.reset')}
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {/* Setup Instructions Sidebar */}
      <div className="min-w-0">
        <Card className="bg-slate-900 border-slate-700 ring-0 ring-transparent">
          <CardHeader>
            <CardTitle className="text-white text-base">{t('settings.wa.setupTitle')}</CardTitle>
            <CardDescription className="text-slate-400">
              {t('settings.wa.setupBody')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Accordion>
              <AccordionItem className="border-slate-700">
                <AccordionTrigger className="text-slate-300 hover:text-white hover:no-underline">
                  <span className="flex items-center gap-2">
                    <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">1</span>
                    {t('settings.wa.step1')}
                  </span>
                </AccordionTrigger>
                <AccordionContent className="text-slate-400">
                  <ol className="list-decimal list-inside space-y-1 text-sm">
                    <li>{t('settings.wa.step1a')} <span className="text-primary">developers.facebook.com</span></li>
                    <li>{t('settings.wa.step1b')}</li>
                    <li>{t('settings.wa.step1c')}</li>
                    <li>{t('settings.wa.step1d')}</li>
                  </ol>
                </AccordionContent>
              </AccordionItem>

              <AccordionItem className="border-slate-700">
                <AccordionTrigger className="text-slate-300 hover:text-white hover:no-underline">
                  <span className="flex items-center gap-2">
                    <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">2</span>
                    {t('settings.wa.step2')}
                  </span>
                </AccordionTrigger>
                <AccordionContent className="text-slate-400">
                  <ol className="list-decimal list-inside space-y-1 text-sm">
                    <li>{t('settings.wa.step2a')}</li>
                    <li>{t('settings.wa.step2b')}</li>
                    <li>{t('settings.wa.step2c')}</li>
                  </ol>
                </AccordionContent>
              </AccordionItem>

              <AccordionItem className="border-slate-700">
                <AccordionTrigger className="text-slate-300 hover:text-white hover:no-underline">
                  <span className="flex items-center gap-2">
                    <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">3</span>
                    {t('settings.wa.step3')}
                  </span>
                </AccordionTrigger>
                <AccordionContent className="text-slate-400">
                  <ol className="list-decimal list-inside space-y-1 text-sm">
                    <li>{t('settings.wa.step3a')}</li>
                    <li>{t('settings.wa.step3copy')} <strong className="text-slate-200">Phone Number ID</strong></li>
                    <li>{t('settings.wa.step3copy')} <strong className="text-slate-200">WhatsApp Business Account ID</strong></li>
                    <li>{t('settings.wa.step3d1')} <strong className="text-slate-200">{t('settings.wa.permanentToken')}</strong> {t('settings.wa.step3d2')}</li>
                  </ol>
                </AccordionContent>
              </AccordionItem>

              <AccordionItem className="border-slate-700">
                <AccordionTrigger className="text-slate-300 hover:text-white hover:no-underline">
                  <span className="flex items-center gap-2">
                    <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">4</span>
                    {t('settings.wa.step4')}
                  </span>
                </AccordionTrigger>
                <AccordionContent className="text-slate-400">
                  <ol className="list-decimal list-inside space-y-1 text-sm">
                    <li>{t('settings.wa.step4a')}</li>
                    <li>{t('settings.wa.step4b')}</li>
                    <li>{t('settings.wa.step4c1')} <strong className="text-slate-200">{t('settings.ig.callbackLabel')}</strong> {t('settings.wa.step4c2')}</li>
                    <li>{t('settings.wa.step4d1')} <strong className="text-slate-200">Verify Token</strong> {t('settings.wa.step4d2')}</li>
                    <li>{t('settings.wa.step4e')}</li>
                  </ol>
                </AccordionContent>
              </AccordionItem>
            </Accordion>

            <div className="mt-4 pt-4 border-t border-slate-700">
              <a
                href="https://developers.facebook.com/docs/whatsapp/cloud-api/get-started"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm text-primary hover:text-primary/80 transition-colors"
              >
                <ExternalLink className="size-3.5" />
                {t('settings.wa.docs')}
              </a>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
