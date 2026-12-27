import { afterEach, describe, expect, it, vi } from 'vitest';

import { requestDeviceNotifications } from '@/lib/live/device-notifications';

afterEach(() => {
  vi.unstubAllGlobals();
});

function fakeNotification(permission: NotificationPermission, requestPermission: () => Promise<NotificationPermission> | void): void {
  vi.stubGlobal('Notification', {
    permission,
    requestPermission,
  });
}

describe('requestDeviceNotifications', () => {
  it('does nothing when the browser has no Notification API', () => {
    vi.stubGlobal('Notification', undefined);
    expect(() => requestDeviceNotifications()).not.toThrow();
  });

  it('does not ask again when the grant is already decided', () => {
    const requestPermission = vi.fn();
    fakeNotification('granted', requestPermission);
    requestDeviceNotifications();
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('swallows a browser refusing the prompt outside a user gesture', () => {
    fakeNotification('default', () => {
      throw new Error('The Notification permission may only be requested from inside a user gesture');
    });
    expect(() => requestDeviceNotifications()).not.toThrow();
  });

  it('swallows a rejected prompt promise', async () => {
    const rejection = Promise.reject(new Error('not allowed'));
    fakeNotification('default', () => rejection);
    expect(() => requestDeviceNotifications()).not.toThrow();
    await Promise.resolve();
  });
});
