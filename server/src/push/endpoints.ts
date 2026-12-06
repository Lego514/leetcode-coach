/**
 * 推播訂閱的網址只收各家瀏覽器的推播服務。
 * 伺服器每天會對訂閱的網址送一次 POST（帶 VAPID 簽章）；只檢查 https 的話，
 * 任何人註冊後都能填一個網址，讓伺服器去連內部服務或別人的網站（SSRF）。
 * 瀏覽器的 PushManager.subscribe() 給的網址一定是自己那家的推播服務，所以照這張表檢查不會擋到真的訂閱。
 */
const PUSH_HOSTS = [
  // Chrome、Android 上的 Edge、Opera、Samsung Internet：Google 的 FCM（android.googleapis.com 是舊的 GCM）
  'fcm.googleapis.com',
  'android.googleapis.com',
];
const PUSH_HOST_SUFFIXES = [
  // Firefox（updates.push.services.mozilla.com）
  '.push.services.mozilla.com',
  // Safari，macOS 和 iOS（web.push.apple.com）
  '.push.apple.com',
  // Windows 上的 Edge（Windows Push Notification Services，wns2-xxx.notify.windows.com）
  '.notify.windows.com',
];

export function isPushService(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  // 推播服務都用 https 的預設 port、網址裡不帶帳號密碼
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') return false;
  const host = url.hostname;
  return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}
