import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import {
  API_SCOPES,
  API_TOKEN_DAYS,
  DEFAULT_API_TOKEN_DAYS,
  MAX_API_TOKENS,
  type ApiScope,
  type ApiTokenInfo,
} from '../../shared/personalApi';
import { useI18n } from '../i18n';
import { toDay } from '../lib/dates';
import { errorCode } from '../store/api';
import { createApiToken, listApiTokens, revokeApiToken } from '../store/apiTokens';
import { useToast } from './toast';
import { Dialog, Sheet } from './ui';

// 帳號頁的「個人 API 金鑰」：給自己寫的程式（例如桌面的 To-Do）讀刷題進度。只有登入時出現。
// 金鑰只在產生的當下顯示一次；之後列表只看得到開頭幾個字，忘了就作廢再產生一把。

const DOCS_URL = 'https://github.com/Lego514/leetcode-coach/blob/main/docs/api.md';
/** 預設勾的：桌面 To-Do 要的兩項；統計還沒開放 */
const DEFAULT_SCOPES: readonly ApiScope[] = ['today:read', 'attempts:read'];

function useApiTokens() {
  const [tokens, setTokens] = useState<ApiTokenInfo[] | null>(null);
  const [error, setError] = useState<ReturnType<typeof errorCode> | null>(null);
  const reload = useCallback(async () => {
    try {
      setTokens(await listApiTokens());
      setError(null);
    } catch (err) {
      setError(errorCode(err));
    }
  }, []);
  useEffect(() => {
    let active = true;
    listApiTokens().then(
      (list) => active && setTokens(list),
      (err: unknown) => active && setError(errorCode(err)),
    );
    return () => {
      active = false;
    };
  }, []);
  return { tokens, error, reload };
}

export function ApiKeysSection() {
  const { t } = useI18n();
  const a = t.apiKeys;
  const { tokens, error, reload } = useApiTokens();
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ApiTokenInfo | null>(null);
  const full = (tokens?.length ?? 0) >= MAX_API_TOKENS;

  return (
    <Sheet
      title={a.title}
      id="api-keys"
      count={tokens?.length || undefined}
      info={
        <>
          {a.info}{' '}
          <a href={DOCS_URL} target="_blank" rel="noreferrer">
            {a.docs}
          </a>
        </>
      }
      actions={
        !creating && !newKey ? (
          <button type="button" className="btn btn-small" disabled={tokens === null || full} onClick={() => setCreating(true)}>
            {a.create}
          </button>
        ) : undefined
      }
    >
      <div className="sheet-body stack" style={{ gap: 12 }}>
        {error && (
          <p className="form-error" role="alert">
            {t.errors.api[error]}
          </p>
        )}
        {newKey && <NewKey token={newKey} onDone={() => setNewKey(null)} />}
        {creating && (
          <CreateForm
            onCancel={() => setCreating(false)}
            onCreated={(token) => {
              setCreating(false);
              setNewKey(token);
              void reload();
            }}
          />
        )}
        {tokens && tokens.length === 0 && !creating && !newKey && <p className="sheet-empty">{a.empty}</p>}
        {tokens && tokens.length > 0 && (
          <ul className="api-keys">
            {tokens.map((token) => (
              <KeyRow key={token.id} token={token} onRevoke={() => setRevoking(token)} />
            ))}
          </ul>
        )}
      </div>
      <RevokeDialog
        token={revoking}
        onClose={() => setRevoking(null)}
        onRevoked={() => {
          setRevoking(null);
          void reload();
        }}
      />
    </Sheet>
  );
}

function KeyRow({ token, onRevoke }: { token: ApiTokenInfo; onRevoke: () => void }) {
  const { t, fmt } = useI18n();
  const a = t.apiKeys;
  return (
    <li className="api-key">
      <div className="api-key-main">
        <span className="api-key-name">{token.name}</span>
        <code className="api-key-prefix">{token.prefix}…</code>
      </div>
      <div className="api-key-meta">
        {token.scopes.map((scope) => (
          <span key={scope} className="chip">
            {a.scope[scope]}
          </span>
        ))}
        <span>{a.expiresOn(fmt.day(toDay(new Date(token.expiresAt)), false))}</span>
        <span>{token.lastUsedAt ? a.lastUsed(fmt.dateTime(token.lastUsedAt)) : a.neverUsed}</span>
      </div>
      <button type="button" className="btn btn-small btn-quiet" onClick={onRevoke} aria-label={`${a.revoke} ${token.name}`}>
        {a.revoke}
      </button>
    </li>
  );
}

function CreateForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (token: string) => void }) {
  const { t } = useI18n();
  const a = t.apiKeys;
  const id = useId();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<readonly ApiScope[]>(DEFAULT_SCOPES);
  const [days, setDays] = useState<(typeof API_TOKEN_DAYS)[number]>(DEFAULT_API_TOKEN_DAYS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = await createApiToken({ name: name.trim() || a.namePlaceholder, scopes: [...scopes], expiresInDays: days });
      onCreated(created.token);
    } catch (err) {
      setError(t.errors.api[errorCode(err)]);
    } finally {
      setBusy(false);
    }
  }

  const toggle = (scope: ApiScope) => setScopes((current) => (current.includes(scope) ? current.filter((s) => s !== scope) : [...current, scope]));

  return (
    <form className="stack api-key-form" style={{ gap: 12 }} onSubmit={submit}>
      <div className="form-grid">
        <label className="field">
          <span className="field-label">{a.name}</span>
          <input className="input" maxLength={60} placeholder={a.namePlaceholder} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">{a.expires}</span>
          <select className="input" value={days} onChange={(e) => setDays(Number(e.target.value) as (typeof API_TOKEN_DAYS)[number])}>
            {API_TOKEN_DAYS.map((n) => (
              <option key={n} value={n}>
                {a.days(n)}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="field span-2 api-key-scopes" aria-describedby={`${id}-scopes`}>
          <legend className="field-label" id={`${id}-scopes`}>
            {a.scopes}
          </legend>
          {API_SCOPES.map((scope) => (
            <label key={scope} className="check">
              <input type="checkbox" checked={scopes.includes(scope)} onChange={() => toggle(scope)} />
              {a.scope[scope]}
            </label>
          ))}
        </fieldset>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="btn-row">
        <button type="submit" className="btn btn-primary" disabled={busy || scopes.length === 0}>
          {a.submit}
        </button>
        <button type="button" className="btn btn-quiet" onClick={onCancel}>
          {t.common.cancel}
        </button>
      </div>
    </form>
  );
}

/** 剛產生的金鑰：只顯示這一次 */
function NewKey({ token, onDone }: { token: string; onDone: () => void }) {
  const { t } = useI18n();
  const a = t.apiKeys;
  const toast = useToast();
  const id = useId();

  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      toast(a.copied);
    } catch {
      // 瀏覽器不讓寫剪貼簿時，選起來讓使用者自己複製
      (document.getElementById(id) as HTMLInputElement | null)?.select();
    }
  }

  return (
    <div className="api-key-new stack" style={{ gap: 8 }}>
      <label className="field-label" htmlFor={id}>
        {a.newKey}
      </label>
      <div className="api-key-copy">
        <input id={id} className="input" readOnly value={token} spellCheck={false} onFocus={(e) => e.target.select()} />
        <button type="button" className="btn btn-primary" onClick={() => void copy()}>
          {a.copy}
        </button>
      </div>
      <p className="sheet-note" role="status">
        {a.shownOnce}
      </p>
      <div className="btn-row">
        <button type="button" className="btn btn-quiet" onClick={onDone}>
          {a.done}
        </button>
      </div>
    </div>
  );
}

function RevokeDialog({ token, onClose, onRevoked }: { token: ApiTokenInfo | null; onClose: () => void; onRevoked: () => void }) {
  const { t } = useI18n();
  const a = t.apiKeys;
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function revoke() {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      await revokeApiToken(token.id);
      toast(a.revoked);
      onRevoked();
    } catch (err) {
      setError(t.errors.api[errorCode(err)]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={token !== null}
      onClose={onClose}
      title={a.revokeTitle}
      footer={
        <>
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void revoke()}>
            {a.revoke}
          </button>
        </>
      }
    >
      <p>{token && a.revokeBody(token.name)}</p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
