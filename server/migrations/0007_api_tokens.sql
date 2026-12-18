-- 個人 API 的金鑰：讓自己的程式（例如桌面的 To-Do）用金鑰讀刷題紀錄。
-- 只存金鑰的 SHA-256；prefix 是金鑰的開頭幾個字，設定畫面用來分辨是哪一把。
-- 作廢的不刪掉、記下 revoked_at，查金鑰時一律排除。
CREATE TABLE api_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  prefix text NOT NULL,
  scopes text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz
);

CREATE INDEX api_tokens_user_idx ON api_tokens (user_id);
