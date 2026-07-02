const { neon } = require('@neondatabase/serverless');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getSql() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured');
  }

  return neon(process.env.DATABASE_URL);
}

function getApiKey(req) {
  const headerKey = req.headers['x-api-key'];
  if (Array.isArray(headerKey)) {
    return headerKey[0];
  }
  if (headerKey) {
    return headerKey;
  }

  const authorization = req.headers.authorization || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (match) {
    return match[1];
  }

  return undefined;
}

async function readBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      return JSON.parse(req.body);
    }
    return req.body;
  }

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = getApiKey(req);
  if (!apiKey) {
    return res.status(401).json({ error: 'Missing API key' });
  }

  let body;
  try {
    body = await readBody(req);
  } catch {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }

  try {
    const sql = getSql();
    const users = await sql`
      SELECT user_uuid
      FROM user_api_keys
      WHERE api_key = ${apiKey}
      LIMIT 1
    `;

    if (users.length === 0) {
      return res.status(403).json({ error: 'Invalid API key' });
    }

    const userUuid = users[0].user_uuid;
    if (!UUID_RE.test(userUuid)) {
      return res.status(500).json({ error: 'Stored user UUID is invalid' });
    }

    const saved = await sql`
      INSERT INTO codex_user_data (user_uuid, data)
      VALUES (${userUuid}::uuid, ${JSON.stringify(body)}::jsonb)
      ON CONFLICT (user_uuid)
      DO UPDATE SET data = EXCLUDED.data, updated_at = now()
      RETURNING user_uuid, updated_at
    `;

    return res.status(200).json({
      ok: true,
      user: saved[0].user_uuid,
      updatedAt: saved[0].updated_at,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Database error' });
  }
};
