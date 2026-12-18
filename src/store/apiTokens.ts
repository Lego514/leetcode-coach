import type { ApiTokenInfo, ApiTokenListResponse, CreateApiTokenRequest, CreateApiTokenResponse } from '../../shared/personalApi';
import { apiRequest, type FetchLike } from './api';

// 帳號頁管理個人 API 金鑰（server/src/personalApi/routes.ts 的 /api/tokens）。
// 金鑰本身只在產生時拿到一次，不存在瀏覽器裡：刻意不經過 actions.ts、也不同步。

const fetchImpl: FetchLike = (input, init) => fetch(input, init);

export async function listApiTokens(): Promise<ApiTokenInfo[]> {
  return (await apiRequest<ApiTokenListResponse>(fetchImpl, '/api/tokens')).tokens;
}

export function createApiToken(request: CreateApiTokenRequest): Promise<CreateApiTokenResponse> {
  return apiRequest<CreateApiTokenResponse>(fetchImpl, '/api/tokens', { method: 'POST', body: request });
}

export async function revokeApiToken(id: string): Promise<void> {
  await apiRequest<void>(fetchImpl, `/api/tokens/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
}
