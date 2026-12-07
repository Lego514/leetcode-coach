import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useI18n } from '../i18n';
import { rich } from '../i18n/rich';
import { useAiStatus } from '../store/ai';
import { useCloud } from '../store/cloud';

/**
 * AI（回饋、追問、行為面試回饋）現在能不能用：不能用時 gate 是說明為什麼的那一行（沒登入、還在讀、伺服器沒開、帳號不在名單），
 * 能用時 gate 是 null、status 一定有值。幾個面板共用，講解檢討頁不能用時只寫一次
 */
export function useAiGate() {
  const { t } = useI18n();
  const signedIn = useCloud().account.kind === 'signed-in';
  const status = useAiStatus(signedIn);
  let gate: ReactNode = null;
  if (!signedIn && !status) gate = rich(t.mock.aiSignIn, { link: (s) => <Link to="/account">{s}</Link> });
  else if (!status) gate = t.common.loading;
  else if (!status.available) gate = status.reason === 'not_allowed' ? t.mock.aiNotAllowed : t.mock.aiOff;
  return { status, gate };
}
