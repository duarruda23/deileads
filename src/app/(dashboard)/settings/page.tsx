'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import {
  Settings,
  MessageSquare,
  Tag,
  User,
  Palette,
  UsersRound,
  Coins,
  SlidersHorizontal,
  KeyRound,
  Camera,
  ShoppingBag,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useCan } from '@/hooks/use-can';
import { WhatsAppConfig } from '@/components/settings/whatsapp-config';
import { TemplateManager } from '@/components/settings/template-manager';
import { TagManager } from '@/components/settings/tag-manager';
import { ProfileForm } from '@/components/settings/profile-form';
import { IS_VELAR } from '@/lib/brand';
import { LanguagePicker } from '@/components/settings/language-picker';
import { PasswordForm } from '@/components/settings/password-form';
import { SessionsCard } from '@/components/settings/sessions-card';
import { AppearancePanel } from '@/components/settings/appearance-panel';
import { MembersTab } from '@/components/settings/members-tab';
import { DealsSettings } from '@/components/settings/deals-settings';
import { CustomFieldsSettings } from '@/components/settings/custom-fields-settings';
import { LeadIntakeTokens } from '@/components/settings/lead-intake-tokens';
import { InstagramConfig } from '@/components/settings/instagram-config';
import { HotmartConfig } from '@/components/settings/hotmart-config';
import { HotmartProducts } from '@/components/settings/hotmart-products';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { useTranslations } from '@/hooks/use-translations';

const TAB_VALUES = [
  'profile',
  'whatsapp',
  'templates',
  'tags',
  'custom-fields',
  'deals',
  'appearance',
  'members',
  'site-intake',
  'instagram',
  'hotmart',
] as const;
type TabValue = (typeof TAB_VALUES)[number];

function isTabValue(v: string | null): v is TabValue {
  return !!v && (TAB_VALUES as readonly string[]).includes(v);
}

export default function SettingsPage() {
  const { t } = useTranslations();
  useDocumentTitle(t('header.settings'));
  const router = useRouter();
  const searchParams = useSearchParams();

  // Custom-field definitions are account-wide config, so editing them is
  // admin+ only — mirror the gate on the Contacts page. The `custom_fields`
  // RLS rejects non-admin writes regardless.
  const canEditSettings = useCan('edit-settings');

  // The URL is the single source of truth for the active tab — no
  // local state, no sync effect. A previous revision duplicated this
  // into `useState` + a sync effect, which tripped React 19's
  // set-state-in-effect rule and was also redundant.
  const queryTab = searchParams.get('tab');
  // Deep-linking to the admin-only tab as a non-admin falls back to profile
  // rather than landing on a tab with no trigger or content.
  const resolved: TabValue = isTabValue(queryTab) ? queryTab : 'profile';
  const tab: TabValue =
    (resolved === 'custom-fields' ||
      resolved === 'site-intake' ||
      resolved === 'instagram' ||
      resolved === 'hotmart' ||
      resolved === 'whatsapp' ||
      resolved === 'templates' ||
      resolved === 'tags' ||
      resolved === 'deals') &&
    !canEditSettings
      ? 'profile'
      : resolved;

  const onChange = (next: TabValue) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', next);
    router.replace(`/settings?${params.toString()}`, { scroll: false });
  };

  return (
    <div className="min-w-0 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">{t('settings.title')}</h1>
        <p className="mt-1 text-sm text-slate-400">
          {t('settings.subtitle')}
        </p>
      </div>

      <Tabs value={tab} onValueChange={(v) => onChange(v as TabValue)} className="min-w-0">
        {/* No celular a barra de abas rola na horizontal em vez de estourar a página. */}
        <div className="-mx-1 max-w-full overflow-x-auto px-1 pb-1">
        <TabsList className="w-max border border-slate-700 bg-slate-900">
          <TabsTrigger
            value="profile"
            className="data-active:text-primary text-slate-400 data-active:bg-slate-800"
          >
            <User className="size-4" />
            {t('settings.tab.profile')}
          </TabsTrigger>
          {canEditSettings && (
            <TabsTrigger
              value="whatsapp"
              className="data-active:text-primary text-slate-400 data-active:bg-slate-800"
            >
              <Settings className="size-4" />
              {t('settings.tab.whatsapp')}
            </TabsTrigger>
          )}
          {canEditSettings && (
            <TabsTrigger
              value="instagram"
              className="data-active:text-primary text-slate-400 data-active:bg-slate-800"
            >
              <Camera className="size-4" />
              Instagram
            </TabsTrigger>
          )}
          {canEditSettings && (
            <TabsTrigger
              value="templates"
              className="data-active:text-primary text-slate-400 data-active:bg-slate-800"
            >
              <MessageSquare className="size-4" />
              {t('settings.tab.templates')}
            </TabsTrigger>
          )}
          {canEditSettings && (
            <TabsTrigger
              value="tags"
              className="data-active:text-primary text-slate-400 data-active:bg-slate-800"
            >
              <Tag className="size-4" />
              {t('settings.tab.tags')}
            </TabsTrigger>
          )}
          {canEditSettings && (
            <TabsTrigger
              value="site-intake"
              className="data-active:text-primary text-slate-400 data-active:bg-slate-800"
            >
              <KeyRound className="size-4" />
              {t('settings.tab.siteIntake')}
            </TabsTrigger>
          )}
          {canEditSettings && (
            <TabsTrigger
              value="hotmart"
              className="data-active:text-primary text-slate-400 data-active:bg-slate-800"
            >
              <ShoppingBag className="size-4" />
              Hotmart
            </TabsTrigger>
          )}
          {canEditSettings && (
            <TabsTrigger
              value="custom-fields"
              className="data-active:text-primary text-slate-400 data-active:bg-slate-800"
            >
              <SlidersHorizontal className="size-4" />
              {t('settings.tab.customFields')}
            </TabsTrigger>
          )}
          {canEditSettings && (
            <TabsTrigger
              value="deals"
              className="data-active:text-primary text-slate-400 data-active:bg-slate-800"
            >
              <Coins className="size-4" />
              {t('settings.tab.deals')}
            </TabsTrigger>
          )}
          <TabsTrigger
            value="appearance"
            className="data-active:text-primary text-slate-400 data-active:bg-slate-800"
          >
            <Palette className="size-4" />
            {t('settings.tab.appearance')}
          </TabsTrigger>
          <TabsTrigger
            value="members"
            className="data-active:text-primary text-slate-400 data-active:bg-slate-800"
          >
            <UsersRound className="size-4" />
            {t('settings.tab.members')}
          </TabsTrigger>
        </TabsList>
        </div>

        <TabsContent value="profile" className="space-y-6">
          <ProfileForm />
          {!IS_VELAR && <LanguagePicker />}
          <PasswordForm />
          <SessionsCard />
        </TabsContent>

        {canEditSettings && (
          <TabsContent value="whatsapp">
            <WhatsAppConfig />
          </TabsContent>
        )}

        {canEditSettings && (
          <TabsContent value="instagram">
            <InstagramConfig />
          </TabsContent>
        )}

        {canEditSettings && (
          <TabsContent value="templates">
            <TemplateManager />
          </TabsContent>
        )}

        {canEditSettings && (
          <TabsContent value="tags">
            <TagManager />
          </TabsContent>
        )}

        {canEditSettings && (
          <TabsContent value="site-intake">
            <LeadIntakeTokens />
          </TabsContent>
        )}

        {canEditSettings && (
          <TabsContent value="hotmart" className="space-y-5">
            <HotmartConfig />
            <HotmartProducts />
          </TabsContent>
        )}

        {canEditSettings && (
          <TabsContent value="custom-fields">
            <CustomFieldsSettings />
          </TabsContent>
        )}

        {canEditSettings && (
          <TabsContent value="deals">
            <DealsSettings />
          </TabsContent>
        )}

        <TabsContent value="appearance">
          <AppearancePanel />
        </TabsContent>

        <TabsContent value="members">
          <MembersTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
