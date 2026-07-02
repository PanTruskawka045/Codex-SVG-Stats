CREATE TABLE IF NOT EXISTS user_api_keys (
  user_uuid uuid PRIMARY KEY,
  api_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS codex_user_data (
  user_uuid uuid PRIMARY KEY REFERENCES user_api_keys(user_uuid) ON DELETE CASCADE,
  display_name text,
  avatar_url text,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
