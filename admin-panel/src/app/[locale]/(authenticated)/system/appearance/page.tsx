import { AppearanceClient } from '@/components/appearance/AppearanceClient';
import { SettingsPage } from '@/components/patterns/SettingsPage';
import { authorizeRoutePage } from '@/lib/navigation/page-authorization';

/**
 * Appearance: the scoreboard's branding and a read-only view of the service configuration.
 *
 * The client owns this surface — it draws the tabs, the sections and the scope of each — so the
 * page declares a settings archetype and hands it the body unmoved rather than framing a second set
 * of groups around groups that already exist.
 */
export default async function SystemAppearancePage(): Promise<React.JSX.Element> {
  await authorizeRoutePage('system.appearance');
  return (
    <SettingsPage ownsHeader={false} bodyOwnsSurface>
      <AppearanceClient />
    </SettingsPage>
  );
}
