import { EnvConfigView } from '@/components/settings/EnvConfigView';
import { MonitorConfigSection } from '@/components/settings/MonitorConfigSection';
import { SettingsPage } from '@/components/patterns/SettingsPage';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';
import { getDictionary } from '@/i18n';

/**
 * System settings: the files this deployment runs from, and the monitor.
 *
 * Every group states where it writes. That is not decoration: `config.toml` and `.env` are read by
 * different processes and one of them needs a restart, so a reader who does not know which file a
 * field lands in cannot know whether saving will interrupt a contest.
 */
export default async function SystemSettingsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<React.JSX.Element> {
  await authorizeRoutePage('system.settings');
  const { locale } = await params;
  const dict = await getDictionary(locale);
  const copy = dict.systemSettings;

  return (
    <SettingsPage
      ownsHeader={false}
      groups={[
        {
          id: 'deployment',
          title: copy.deploymentTitle,
          scope: copy.deploymentScope,
          children: <EnvConfigView />,
        },
        {
          id: 'monitor',
          title: copy.monitorTitle,
          scope: copy.monitorScope,
          children: <MonitorConfigSection />,
        },
      ]}
    />
  );
}
