/**
 * Cloudflare Worker（edge/proxy.ts）轉給伺服器時帶的兩個標頭。
 * 伺服器在 Render 上也直接連得到，X-Forwarded-For 的第一個可以由用戶端自己填（Render 只在後面加），
 * 所以 Worker 用一個只有它和伺服器知道的密碼（EDGE_PROXY_SECRET）證明請求是它轉的，伺服器才相信它給的使用者 IP。
 */
export const EDGE_SECRET_HEADER = 'x-edge-secret';
export const EDGE_CLIENT_IP_HEADER = 'x-edge-client-ip';
/** 密碼至少要這麼長，猜不到 */
export const EDGE_SECRET_MIN_LENGTH = 32;
