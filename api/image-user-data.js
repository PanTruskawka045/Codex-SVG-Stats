const { neon } = require('@neondatabase/serverless');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CARD_WIDTH = 1000;
const CARD_HEIGHT = 610;
const GRID_COLS = 26;
const GRID_ROWS = 7;
const CELL = 28;
const GAP = 6;
const GRID_X = 64;
const GRID_Y = 192;

function getSql() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured');
  }

  return neon(process.env.DATABASE_URL);
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getQueryValue(value) {
  return Array.isArray(value) ? value[0] : value;
}

function normalizeDisplayName(displayName, user) {
  const trimmed = String(displayName || '').trim();
  if (trimmed) {
    return trimmed.replace(/^@+/, '');
  }

  return user ? `${user.slice(0, 8)}...${user.slice(-4)}` : 'codex-user';
}

function normalizeAvatarUrl(avatar) {
  const trimmed = String(avatar || '').trim();
  if (!trimmed) {
    return undefined;
  }

  if (trimmed.startsWith('data:image/')) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return undefined;
    }
    return url.toString();
  } catch {
    return undefined;
  }
}

async function fetchAvatarDataUri(avatarUrl) {
  const normalized = normalizeAvatarUrl(avatarUrl);
  if (!normalized || normalized.startsWith('data:image/')) {
    return normalized;
  }

  const response = await fetch(normalized, {
    headers: {
      Accept: 'image/png,image/*;q=0.8',
      'User-Agent': 'codex-github-status-svg/1.0',
    },
    signal: AbortSignal.timeout(5000),
  });

  if (!response.ok) {
    throw new Error(`Avatar request failed with ${response.status}`);
  }

  const contentLength = Number(response.headers.get('content-length')) || 0;
  if (contentLength > 1_000_000) {
    throw new Error('Avatar is too large');
  }

  const arrayBuffer = await response.arrayBuffer();
  if (arrayBuffer.byteLength > 1_000_000) {
    throw new Error('Avatar is too large');
  }

  const base64 = Buffer.from(arrayBuffer).toString('base64');
  return `data:image/png;base64,${base64}`;
}

function formatCompactNumber(value) {
  const number = Number(value) || 0;

  if (number >= 1_000_000_000) {
    return `${trimNumber(number / 1_000_000_000)}B`;
  }
  if (number >= 1_000_000) {
    return `${trimNumber(number / 1_000_000)}M`;
  }
  if (number >= 1_000) {
    return `${trimNumber(number / 1_000)}K`;
  }

  return String(Math.round(number));
}

function trimNumber(value) {
  const fixed = value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2);
  return fixed.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
}

function formatDuration(seconds) {
  const totalSeconds = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${remainingSeconds}s`;
  }

  return `${remainingSeconds}s`;
}

function parseDay(date) {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function startOfWeek(date) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() - next.getUTCDay());
  return next;
}

function colorForTokens(tokens, peak) {
  if (!tokens || !peak) {
    return '#303030';
  }

  const ratio = Math.min(1, Math.max(0, tokens / peak));
  if (ratio >= 0.8) return '#39a3ff';
  if (ratio >= 0.55) return '#2d83ce';
  if (ratio >= 0.3) return '#23669e';
  return '#1b4d78';
}

function buildGrid(buckets, peak) {
  const entries = buckets
    .map((bucket) => ({ date: parseDay(bucket.startDate), tokens: Number(bucket.tokens) || 0 }))
    .filter((bucket) => bucket.date)
    .sort((a, b) => a.date - b.date);

  const tokenByDate = new Map(entries.map((entry) => [dateKey(entry.date), entry.tokens]));
  const latest = entries.length > 0 ? entries[entries.length - 1].date : new Date();
  const firstWeek = addDays(startOfWeek(latest), -(GRID_COLS - 1) * 7);

  const cells = [];
  for (let col = 0; col < GRID_COLS; col += 1) {
    for (let row = 0; row < GRID_ROWS; row += 1) {
      const day = addDays(firstWeek, col * 7 + row);
      const key = dateKey(day);
      const tokens = tokenByDate.get(key) || 0;
      const x = GRID_X + col * (CELL + GAP);
      const y = GRID_Y + row * (CELL + GAP);
      const delay = (0.18 + (col * GRID_ROWS + row) * 0.008).toFixed(3);
      const title = `${key}: ${tokens.toLocaleString('en-US')} tokens`;
      cells.push(
        `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="7" fill="${colorForTokens(tokens, peak)}" style="opacity:0;animation:cellIn .32s ease forwards ${delay}s"><title>${escapeXml(title)}</title></rect>`,
      );
    }
  }

  return cells.join('');
}

function metric(x, value, label, delay) {
  return `
    <g style="opacity:0;animation:fadeIn .45s ease forwards ${delay}s">
      <text x="${x}" y="501" text-anchor="middle" fill="#f5f5f5" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="36" font-weight="700">${escapeXml(value)}</text>
      <text x="${x}" y="546" text-anchor="middle" fill="#b9b9bd" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="23" font-weight="500">${escapeXml(label)}</text>
    </g>`;
}

function renderAvatar(avatarUrl) {
  if (!avatarUrl) {
    return `
    <circle cx="114" cy="118" r="51" fill="#242424"/>
    <circle cx="114" cy="118" r="47" fill="#0f1721"/>
    <path d="M98 139c4-26 24-37 45-50-8 18-2 25 9 34-15 1-24 9-28 25-7-8-15-9-26-9z" fill="#2d83ce" opacity=".9" style="animation:pulse 2.6s ease-in-out infinite"/>
    <path d="M81 136c8-13 19-19 33-18-7 8-10 18-7 30-11-1-19-5-26-12z" fill="#39a3ff" opacity=".72"/>`;
  }

  return `
    <circle cx="114" cy="118" r="51" fill="#242424"/>
    <image href="${escapeXml(avatarUrl)}" x="67" y="71" width="94" height="94" preserveAspectRatio="xMidYMid slice" clip-path="url(#avatarClip)"/>
    <circle cx="114" cy="118" r="49" fill="none" stroke="#242424" stroke-width="4"/>`;
}

function renderCodexLogo(x, y) {
  return `
    <g transform="translate(${x} ${y})" style="opacity:0;animation:fadeIn .45s ease forwards .16s">
      <path d="M31 3c8 0 12 5 15 10 7 1 13 7 13 15 0 3-1 6-3 9 2 3 3 6 3 10 0 9-8 16-17 16H22C12 63 4 56 4 46c0-4 1-7 3-10-2-3-3-6-3-10 0-8 6-14 14-15C21 6 25 3 31 3z" fill="none" stroke="url(#logoGradient)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M24 28l7 7-7 7" fill="none" stroke="#c9c9ce" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M37 43h10" fill="none" stroke="#c9c9ce" stroke-width="5" stroke-linecap="round"/>
      <text x="76" y="43" fill="#c9c9ce" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="38" font-weight="700">Codex</text>
    </g>`;
}

function renderSvg(data, options = {}) {
  const user = options.user;
  const displayName = normalizeDisplayName(options.displayName, user);
  const avatarUrl = normalizeAvatarUrl(options.avatarDataUri || options.avatarUrl || options.defaultAvatarUrl);
  const summary = data && data.summary ? data.summary : {};
  const buckets = Array.isArray(data && data.dailyUsageBuckets) ? data.dailyUsageBuckets : [];
  const lifetime = formatCompactNumber(summary.lifetimeTokens);
  const peak = Number(summary.peakDailyTokens) || Math.max(0, ...buckets.map((bucket) => Number(bucket.tokens) || 0));
  const peakLabel = formatCompactNumber(peak);
  const currentStreak = `${Number(summary.currentStreakDays) || 0} days`;
  const longestStreak = `${Number(summary.longestStreakDays) || 0} days`;
  const longestTask = formatDuration(summary.longestRunningTurnSec);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" role="img" aria-label="Codex usage stats">
  <style>
    @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
    @keyframes cellIn { from { opacity: 0; transform: scale(.72); } to { opacity: 1; transform: scale(1); } }
    @keyframes pulse { 0%, 100% { opacity: .62; } 50% { opacity: 1; } }
    text { letter-spacing: 0; }
  </style>
  <defs>
    <clipPath id="cardClip"><rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="64"/></clipPath>
    <clipPath id="avatarClip"><circle cx="114" cy="118" r="47"/></clipPath>
    <linearGradient id="logoGradient" x1="0" x2="1" y1="0" y2="1">
      <stop offset="0%" stop-color="#bdbdc2"/>
      <stop offset="100%" stop-color="#f4f4f6"/>
    </linearGradient>
  </defs>
  <g clip-path="url(#cardClip)">
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#181818"/>
    ${renderAvatar(avatarUrl)}

    <g style="opacity:0;animation:fadeIn .45s ease forwards .08s">
      <text x="232" y="112" fill="#f7f7f7" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="42" font-weight="500">Codex Usage</text>
      <text x="234" y="150" fill="#b8b8bd" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="28" font-weight="600">@${escapeXml(displayName)}</text>
    </g>
    ${renderCodexLogo(748, 69)}

    <g>
      ${buildGrid(buckets, peak)}
    </g>

    <line x1="236" y1="469" x2="236" y2="548" stroke="#2c2c2c" stroke-width="2"/>
    <line x1="408" y1="469" x2="408" y2="548" stroke="#2c2c2c" stroke-width="2"/>
    <line x1="580" y1="469" x2="580" y2="548" stroke="#2c2c2c" stroke-width="2"/>
    <line x1="752" y1="469" x2="752" y2="548" stroke="#2c2c2c" stroke-width="2"/>
    ${metric(150, lifetime, 'lifetime tokens', '.72')}
    ${metric(322, peakLabel, 'peak day', '.82')}
    ${metric(494, currentStreak, 'current streak', '.92')}
    ${metric(666, longestStreak, 'longest streak', '1.02')}
    ${metric(838, longestTask, 'longest task', '1.12')}
  </g>
</svg>`;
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

  const user = getQueryValue(req.query.user);
  const avatar = getQueryValue(req.query.avatar);
  if (!user || !UUID_RE.test(user)) {
    return res.status(400).json({ error: 'Missing or invalid user UUID' });
  }

  try {
    const sql = getSql();
    const rows = await sql`
      SELECT data, display_name, avatar_url
      FROM codex_user_data
      WHERE user_uuid = ${user}::uuid
      LIMIT 1
    `;

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Data not found' });
    }

    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
    const selectedAvatarUrl = avatar || rows[0].avatar_url;
    let avatarDataUri;
    if (selectedAvatarUrl) {
      try {
        avatarDataUri = await fetchAvatarDataUri(selectedAvatarUrl);
      } catch (error) {
        console.warn('Avatar fetch failed:', error.message);
      }
    }

    return res.status(200).send(renderSvg(rows[0].data, {
      user,
      displayName: rows[0].display_name,
      avatarDataUri,
    }));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Database error' });
  }
};

module.exports.renderSvg = renderSvg;
