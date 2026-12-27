// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NotificationBell } from '@/components/layout/NotificationBell';
import { DictionaryProvider } from '@/components/providers/DictionaryProvider';
import en from '@/dictionaries/en.json';

const mocks = vi.hoisted(() => ({ requestDeviceNotifications: vi.fn() }));

vi.mock('@/lib/live/device-notifications', () => ({
  requestDeviceNotifications: mocks.requestDeviceNotifications,
}));
vi.mock('@/components/layout/NotificationPopup', () => ({
  NotificationPopup: () => null,
}));

afterEach(() => {
  cleanup();
  mocks.requestDeviceNotifications.mockReset();
});

describe('the notification bell grant', () => {
  it('asks for device notifications only when the bell is opened', () => {
    const { container } = render(
      <DictionaryProvider dict={en}>
        <NotificationBell events={[]} unread={0} onClear={() => undefined} onSeen={() => undefined} />
      </DictionaryProvider>,
    );
    expect(mocks.requestDeviceNotifications).not.toHaveBeenCalled();
    const bell = container.querySelector('button');
    if (bell === null) throw new Error('the notification bell button is missing');
    fireEvent.click(bell);
    expect(mocks.requestDeviceNotifications).toHaveBeenCalledTimes(1);
  });
});
