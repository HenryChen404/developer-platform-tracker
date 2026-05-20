/**
 * Vercel serverless function: fetch open feature requests from the CSC Bitable
 * (nicebuild.feishu.cn / base MhkrbYjLGaeshcsLTtDcVCaDnsd / table tblDq0gv8ckrM4TN),
 * filtered to Problem Type = "feature request", returned as a lightweight JSON
 * shape for insights.html to render.
 *
 * Env vars required: FEISHU_APP_ID, FEISHU_APP_SECRET (custom app added as a
 * collaborator on the base with bitable:app:readonly scope).
 */

const APP_TOKEN = 'MhkrbYjLGaeshcsLTtDcVCaDnsd';
const TABLE_ID = 'tblDq0gv8ckrM4TN';
const FEISHU_BASE = 'https://open.feishu.cn/open-apis';

const FIELDS = [
  'Problem Title',
  'Problem Description',
  'Status',
  'Product Line',
  'Severity',
  'Create Time',
  'Source Link',
  'Problem Type',
];

function asText(v) {
  if (v == null) return null;
  if (Array.isArray(v)) return v.map(x => (x && typeof x === 'object' ? x.text ?? '' : x)).join('');
  if (typeof v === 'object') return v.text ?? null;
  return v;
}

function asSelect(v) {
  if (v == null) return null;
  if (Array.isArray(v)) {
    const first = v[0];
    return first && typeof first === 'object' ? first.text ?? null : first ?? null;
  }
  if (typeof v === 'object') return v.text ?? null;
  return v;
}

async function getTenantToken(appId, appSecret) {
  const r = await fetch(`${FEISHU_BASE}/auth/v3/tenant_access_token/internal`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
  });
  const j = await r.json();
  if (j.code !== 0) throw new Error(`feishu auth failed: ${j.msg || j.code}`);
  return j.tenant_access_token;
}

async function searchFeatureRequests(token) {
  const url = `${FEISHU_BASE}/bitable/v1/apps/${APP_TOKEN}/tables/${TABLE_ID}/records/search?page_size=100`;
  const body = {
    field_names: FIELDS,
    filter: {
      conjunction: 'and',
      conditions: [
        { field_name: 'Problem Type', operator: 'is', value: ['feature request'] },
      ],
    },
    sort: [{ field_name: 'Create Time', desc: true }],
  };
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json; charset=utf-8',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (j.code !== 0) throw new Error(`feishu search failed: ${j.msg || j.code}`);
  return j.data?.items || [];
}

function flatten(records) {
  return records
    .map(r => {
      const f = r.fields || {};
      return {
        id: r.record_id,
        title: asText(f['Problem Title']),
        description: asText(f['Problem Description']),
        status: asSelect(f['Status']),
        productLine: asSelect(f['Product Line']),
        severity: asSelect(f['Severity']),
        createdAt: f['Create Time'] || null,
        sourceLink: asText(f['Source Link']),
      };
    })
    .filter(x => x.title);
}

module.exports = async function handler(req, res) {
  try {
    const { FEISHU_APP_ID, FEISHU_APP_SECRET } = process.env;
    if (!FEISHU_APP_ID || !FEISHU_APP_SECRET) {
      return res.status(500).json({ error: 'feishu credentials not configured' });
    }
    const token = await getTenantToken(FEISHU_APP_ID, FEISHU_APP_SECRET);
    const records = await searchFeatureRequests(token);
    const items = flatten(records);
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json({ asOf: new Date().toISOString(), items });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
};
