import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MismatchBanner } from '@/components/deployments/MismatchBanner';
import { ActiveContestCard } from '@/components/deployments/ActiveContestCard';

/**
 * The active contest is set in the database: the deploy writes contests.is_active and restarts the
 * contest stack. Copy that named config.toml, or the generated .env, as the place the value lives
 * sent operators to edit a file that does not decide it, and made the mismatch banner report a
 * source the panel never compared.
 *
 * Why static markup: the values on screen are strings these components render, and a reader of the
 * banner is what the copy has to be true for. The confirm dialog is not covered here because Radix
 * renders its content into a portal, which server rendering does not produce.
 */
const CONTESTS = [
  { id: 10, name: 'Spring', is_active: false },
  { id: 12, name: 'Autumn', is_active: true },
];

describe('deploy copy names where the active contest is set', () => {
  const cardHtml = renderToStaticMarkup(
    <ActiveContestCard
      activeContestId={12}
      activeContestName="Autumn"
      availableContests={CONTESTS}
      selectedContestId={12}
      deployPhase="idle"
      hasChangedContest={false}
      onSelectContest={() => undefined}
      onActivate={() => undefined}
      onCancel={() => undefined}
    />,
  );

  it('describes the activation as a database write and a stack restart', () => {
    expect(cardHtml).toContain('active in the database');
    expect(cardHtml).toContain('restart the contest stack');
  });

  it('does not name config.toml or the generated .env', () => {
    expect(cardHtml).not.toContain('config.toml');
    expect(cardHtml).not.toContain('env file');
    expect(cardHtml).not.toContain('.env');
  });
});

describe('mismatch banner names the sources it actually compares', () => {
  const bannerHtml = renderToStaticMarkup(
    <MismatchBanner activeContestId={12} activeContestName="Autumn" dbActiveContestId={10} containerContestId={10} />,
  );

  it('reports the database row against the running container', () => {
    expect(bannerHtml).toContain('database');
    expect(bannerHtml).toContain('running container');
    expect(bannerHtml).not.toContain('config.toml');
  });

  it('does not name the generated .env as a source', () => {
    expect(bannerHtml).not.toContain('.env');
    expect(bannerHtml).not.toContain('env file');
  });
});
