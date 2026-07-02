const { neon } = require('@neondatabase/serverless');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getSql() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured');
  }

  return neon(process.env.DATABASE_URL);
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, OPTIONS');
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = Array.isArray(req.query.user) ? req.query.user[0] : req.query.user;
  if (!user || !UUID_RE.test(user)) {
    return res.status(400).json({ error: 'Missing or invalid user UUID' });
  }

  try {
    const sql = getSql();
    const rows = await sql`
      SELECT data, updated_at
      FROM codex_user_data
      WHERE user_uuid = ${user}::uuid
      LIMIT 1
    `;

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Data not found' });
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(rows[0].data);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Database error' });
  }
};
