'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Camera,
  Loader2,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslations } from '@/hooks/use-translations';

interface HealthPayload {
  connected: boolean;
  reason?: string;
  message?: string;
  config?: { page_id?: string; ig_business_account_id?: string };
  account?: { username?: string; name?: string };
}

export function InstagramConfig() {
  const { t } = useTranslations();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [connected, setConnected] = useState(false);
  const [username, setUsername] = useState('');
  const [pageId, setPageId] = useState('');
  const [instagramAccountId, setInstagramAccountId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [showSecrets, setShowSecrets] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const webhookUrl =
    typeof window === 'undefined'
      ? ''
      : `${window.location.origin}/api/instagram/webhook`;

  async function load() {
    setLoading(true);
    try {
      const response = await fetch('/api/instagram/config', {
        cache: 'no-store',
      });
      const payload = (await response.json()) as HealthPayload;
      if (!response.ok)
        throw new Error(payload.message || t('settings.ig.loadConfigError'));
      setConnected(payload.connected);
      setPageId(payload.config?.page_id || '');
      setInstagramAccountId(payload.config?.ig_business_account_id || '');
      setUsername(payload.account?.username || payload.account?.name || '');
      setErrorMessage(payload.connected ? '' : payload.message || '');
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('settings.ig.loadError')
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save() {
    if (
      !instagramAccountId.trim() ||
      !accessToken.trim() ||
      !verifyToken.trim()
    ) {
      toast.error(t('settings.ig.missingFields'));
      return;
    }
    setSaving(true);
    try {
      const response = await fetch('/api/instagram/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          page_id: pageId.trim(),
          ig_business_account_id: instagramAccountId.trim(),
          access_token: accessToken.trim(),
          verify_token: verifyToken.trim(),
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        toast.error(payload.error || t('settings.ig.saveError'));
        return;
      }
      if (payload.subscription_error) {
        setErrorMessage(payload.subscription_error);
        toast.warning(t('settings.ig.subscriptionFailed'));
      } else {
        toast.success(t('settings.ig.connectedToast'));
      }
      setAccessToken('');
      setVerifyToken('');
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function disconnect() {
    const response = await fetch('/api/instagram/config', { method: 'DELETE' });
    if (!response.ok) {
      toast.error(t('settings.ig.disconnectError'));
      return;
    }
    setConnected(false);
    setUsername('');
    setPageId('');
    setInstagramAccountId('');
    toast.success(t('settings.ig.disconnected'));
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="text-primary size-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-5">
      {connected && (
        <Alert className="border-emerald-500/40 bg-emerald-500/10 text-emerald-200">
          <CheckCircle2 className="size-4" />
          <AlertTitle>{t('settings.ig.connectedTitle')}</AlertTitle>
          <AlertDescription>
            {username ? `@${username}` : instagramAccountId} {t('settings.ig.connectedBody')}
          </AlertDescription>
        </Alert>
      )}
      {errorMessage && (
        <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-200">
          <AlertTitle>{t('settings.ig.needsAttention')}</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}

      <Card className="border-slate-700 bg-slate-900 ring-0">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-white">
            <Camera className="size-5 shrink-0" /> {t('settings.ig.title')}
          </CardTitle>
          {!connected && (
            <p className="text-sm text-slate-400">
              {t('settings.ig.intro')}{' '}
              <span className="text-slate-300">developers.facebook.com</span>.
            </p>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <Field
            label={t('settings.ig.accountIdLabel')}
            value={instagramAccountId}
            onChange={setInstagramAccountId}
            placeholder="1784…"
            hint={t('settings.ig.accountIdHint')}
          />
          <Field
            label={t('settings.ig.pageIdLabel')}
            value={pageId}
            onChange={setPageId}
            placeholder={t('settings.ig.pageIdPlaceholder')}
            hint={t('settings.ig.pageIdHint')}
          />
          <Field
            label="Access Token"
            value={accessToken}
            onChange={setAccessToken}
            secret={!showSecrets}
            placeholder={
              connected
                ? t('settings.ig.tokenPlaceholderConnected')
                : t('settings.ig.tokenPlaceholder')
            }
            hint={t('settings.ig.tokenHint')}
          />
          <Field
            label="Webhook Verify Token"
            value={verifyToken}
            onChange={setVerifyToken}
            secret={!showSecrets}
            placeholder={t('settings.ig.verifyPlaceholder')}
            hint={t('settings.ig.verifyHint')}
          />
          <button
            type="button"
            onClick={() => setShowSecrets((value) => !value)}
            className="flex items-center gap-2 text-xs text-slate-400 hover:text-white"
          >
            {showSecrets ? (
              <EyeOff className="size-3" />
            ) : (
              <Eye className="size-3" />
            )}
            {showSecrets ? t('settings.hideValues') : t('settings.showValues')}
          </button>
          <div className="space-y-2">
            <Label className="text-slate-300">{t('settings.ig.callbackLabel')}</Label>
            <Input
              readOnly
              value={webhookUrl}
              className="border-slate-700 bg-slate-800 font-mono text-xs text-white"
              onFocus={(event) => event.currentTarget.select()}
            />
            <p className="text-xs text-slate-500">
              {t('settings.ig.callbackHint')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={save}
              disabled={saving}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {saving && <Loader2 className="size-4 animate-spin" />} {t('settings.ig.saveSubscribe')}
            </Button>
            {connected && (
              <Button
                variant="outline"
                onClick={disconnect}
                className="border-red-500/40 text-red-300 hover:bg-red-500/10"
              >
                <Trash2 className="size-4" /> {t('settings.disconnect')}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  secret = false,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  secret?: boolean;
  hint?: string;
}) {
  return (
    <div className="space-y-2">
      <Label className="text-slate-300">{label}</Label>
      <Input
        type={secret ? 'password' : 'text'}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="border-slate-700 bg-slate-800 text-white placeholder:text-slate-500"
      />
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
