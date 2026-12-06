import { describe, expect, it } from 'vitest';
import { isPushService } from '../src/push/endpoints';

describe('push endpoints', () => {
  it('accepts the push services browsers actually use', () => {
    // Chrome、Edge（Android）、Opera、Samsung：Google 的 FCM
    expect(isPushService('https://fcm.googleapis.com/fcm/send/abc:def')).toBe(true);
    expect(isPushService('https://android.googleapis.com/gcm/send/abc')).toBe(true);
    // Firefox
    expect(isPushService('https://updates.push.services.mozilla.com/wpush/v2/gAAAA')).toBe(true);
    // Safari（macOS、iOS）
    expect(isPushService('https://web.push.apple.com/QGuQ')).toBe(true);
    // Edge（Windows）
    expect(isPushService('https://wns2-par02p.notify.windows.com/w/?token=abc')).toBe(true);
  });

  it('rejects anything else, so the server can’t be pointed at other hosts', () => {
    expect(isPushService('https://internal.example/hook')).toBe(false);
    expect(isPushService('https://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isPushService('https://localhost/x')).toBe(false);
    // 長得像但不是：後綴要對在點上、網域要整個對
    expect(isPushService('https://evilpush.apple.com.attacker.test/x')).toBe(false);
    expect(isPushService('https://notpush.apple.com/x')).toBe(false);
    expect(isPushService('https://fcm.googleapis.com.attacker.test/x')).toBe(false);
    expect(isPushService('https://xfcm.googleapis.com/x')).toBe(false);
  });

  it('rejects non-https, custom ports, credentials and junk', () => {
    expect(isPushService('http://fcm.googleapis.com/fcm/send/abc')).toBe(false);
    expect(isPushService('https://fcm.googleapis.com:8443/fcm/send/abc')).toBe(false);
    expect(isPushService('https://user:pass@fcm.googleapis.com/fcm/send/abc')).toBe(false);
    expect(isPushService('not a url')).toBe(false);
    expect(isPushService('')).toBe(false);
  });
});
