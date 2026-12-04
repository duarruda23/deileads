'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Loader2, ShoppingBag, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useTranslations } from '@/hooks/use-translations';
import type { DictKey } from '@/lib/i18n/dictionaries';

interface EventOption {
  value: string;
  label: DictKey;
  description: DictKey;
}

// Curated subset the UI offers — must match SUPPORTED_EVENTS in
// /api/account/hotmart-config/route.ts. Hotmart has more purchase
// events (canceled, refunded, chargeback…); these three are what was
// actually asked for. The backend RPC doesn't care if more values
// show up here later — no migration needed to add one.
const EVENT_OPTIONS: EventOption[] = [
  {
    value: 'PURCHASE_OUT_OF_SHOPPING_CART',
    label: 'settings.hotmart.event.cart',
    description: 'settings.hotmart.event.cartDesc',
  },
  {
    value: 'PURCHASE_BILLET_PRINTED',
    label: 'settings.hotmart.event.billet',
    description: 'settings.hotmart.event.billetDesc',
  },
  {
    value: 'PURCHASE_APPROVED',
    label: 'settings.hotmart.event.approved',
    description: 'settings.hotmart.event.approvedDesc',
  },
];

interface ConfigPayload {
  connected: boolean;
  enabledEvents: string[];
  updatedAt: string | null;
  clientId: string | null;
  apiCredentialsConnected: boolean;
  productsSyncedAt: string | null;
}

export function HotmartConfig() {
  const { t } = useTranslations();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [hottok, setHottok] = useState('');
  const [enabledEvents, setEnabledEvents] = useState<string[]>(
    EVENT_OPTIONS.map((e) => e.value),
  );
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [existingClientId, setExistingClientId] = useState<string | null>(null);
  const [apiCredentialsConnected, setApiCredentialsConnected] = useState(false);

  const webhookUrl =
    typeof window === 'undefined'
      ? ''
      : `${window.location.origin}/api/public/hotmart`;

  async function load() {
    setLoading(true);
    try {
      const response = await fetch('/api/account/hotmart-config', {
        cache: 'no-store',
      });
      const payload = (await response.json()) as ConfigPayload;
      if (!response.ok) throw new Error('Failed to load Hotmart config');
      setConnected(payload.connected);
      setEnabledEvents(payload.enabledEvents);
      setExistingClientId(payload.clientId);
      setApiCredentialsConnected(payload.apiCredentialsConnected);
    } catch {
      toast.error(t('settings.hotmart.loadError'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleEvent(value: string) {
    setEnabledEvents((current) =>
      current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value],
    );
  }

  async function save() {
    if (!connected && !hottok.trim()) {
      toast.error(t('settings.hotmart.hottokPlaceholder'));
      return;
    }
    if (enabledEvents.length === 0) {
      toast.error(t('settings.hotmart.selectEvent'));
      return;
    }
    setSaving(true);
    try {
      const response = await fetch('/api/account/hotmart-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // Omit hottok on a pure "change which events are enabled"
          // save when already connected and the field was left blank
          // — but the backend still requires SOME hottok on first
          // connect, and re-sending the same one is harmless (it's
          // what "reconnect after Hotmart rotates it" looks like).
          hottok: hottok.trim() || undefined,
          enabledEvents,
          clientId: clientId.trim() || undefined,
          clientSecret: clientSecret.trim() || undefined,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        toast.error(payload.error || t('settings.hotmart.saveError'));
        return;
      }
      toast.success(t('settings.hotmart.connected'));
      setHottok('');
      setClientId('');
      setClientSecret('');
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function disconnect() {
    setDisconnecting(true);
    try {
      const response = await fetch('/api/account/hotmart-config', {
        method: 'DELETE',
      });
      if (!response.ok) {
        toast.error(t('settings.hotmart.disconnectError'));
        return;
      }
      setConnected(false);
      toast.success(t('settings.hotmart.disconnected'));
    } finally {
      setDisconnecting(false);
    }
  }

  async function copyWebhookUrl() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      toast.success(t('settings.urlCopied'));
    } catch {
      toast.error(t('settings.clipboardBlocked'));
    }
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
          <AlertTitle>{t('settings.hotmart.connected')}</AlertTitle>
          <AlertDescription>
            {t('settings.hotmart.connectedBody')}
          </AlertDescription>
        </Alert>
      )}

      <Card className="border-slate-700 bg-slate-900 ring-0">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-white">
            <ShoppingBag className="size-5 shrink-0" /> {t('settings.hotmart.title')}
          </CardTitle>
          {!connected && (
            <p className="text-sm text-slate-400">
              {t('settings.hotmart.intro')}
            </p>
          )}
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label className="text-slate-300">Hottok</Label>
            <Input
              type="password"
              value={hottok}
              onChange={(e) => setHottok(e.target.value)}
              placeholder={
                connected
                  ? t('settings.hotmart.hottokPlaceholderConnected')
                  : t('settings.hotmart.hottokPlaceholder')
              }
              className="border-slate-700 bg-slate-800 text-white placeholder:text-slate-500"
            />
            <p className="text-xs text-slate-500">
              {t('settings.hotmart.hottokHint')}
            </p>
          </div>

          <div className="space-y-3">
            <Label className="text-slate-300">{t('settings.hotmart.eventsLabel')}</Label>
            {EVENT_OPTIONS.map((opt) => (
              <div
                key={opt.value}
                className="flex items-start justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/40 p-3"
              >
                <div>
                  <p className="text-sm font-medium text-white">{t(opt.label)}</p>
                  <p className="text-xs text-slate-500">{t(opt.description)}</p>
                </div>
                <Switch
                  checked={enabledEvents.includes(opt.value)}
                  onCheckedChange={() => toggleEvent(opt.value)}
                  aria-label={t(opt.label)}
                />
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <Label className="text-slate-300">{t('settings.webhookUrl')}</Label>
            <div className="flex gap-2">
              <Input
                readOnly
                value={webhookUrl}
                className="min-w-0 border-slate-700 bg-slate-800 font-mono text-xs text-white"
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button
                type="button"
                variant="outline"
                onClick={copyWebhookUrl}
                aria-label={t('settings.copy')}
                className="shrink-0 border-slate-700 text-slate-300 hover:bg-slate-800"
              >
                <Copy className="size-4" />
              </Button>
            </div>
            <p className="text-xs text-slate-500">
              {t('settings.hotmart.webhookHint')}
            </p>
          </div>

          {connected && (
            <div className="space-y-4 rounded-lg border border-slate-800 bg-slate-950/40 p-4">
              <div>
                <p className="text-sm font-medium text-white">
                  {t('settings.hotmart.apiTitle')}
                </p>
                <p className="text-xs text-slate-500">
                  {t('settings.hotmart.apiBody')}
                </p>
              </div>

              <div className="space-y-2">
                <Label className="text-slate-300">Client ID</Label>
                <Input
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder={
                    existingClientId
                      ? t('settings.hotmart.current', { value: existingClientId })
                      : t('settings.hotmart.clientIdPlaceholder')
                  }
                  className="border-slate-700 bg-slate-800 text-white placeholder:text-slate-500"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-slate-300">Client Secret</Label>
                <Input
                  type="password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  placeholder={
                    apiCredentialsConnected
                      ? t('settings.hotmart.secretPlaceholderConnected')
                      : t('settings.hotmart.secretPlaceholder')
                  }
                  className="border-slate-700 bg-slate-800 text-white placeholder:text-slate-500"
                />
              </div>

              {apiCredentialsConnected && (
                <p className="text-xs text-emerald-400">
                  {t('settings.hotmart.apiSaved')}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              onClick={save}
              disabled={saving}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {saving && <Loader2 className="size-4 animate-spin" />}
              {connected ? t('settings.saveChanges') : t('settings.connect')}
            </Button>
            {connected && (
              <Button
                variant="outline"
                onClick={disconnect}
                disabled={disconnecting}
                className="border-red-500/40 text-red-300 hover:bg-red-500/10"
              >
                {disconnecting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Trash2 className="size-4" />
                )}
                {t('settings.disconnect')}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
