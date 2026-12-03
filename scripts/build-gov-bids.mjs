// Live federal trucking/courier bids for Gov Contracts. Uses the official SAM.gov Get Opportunities API (free key: SAM.gov → Account Details → Public API Key).
// No key (secret SAM_API_KEY unset) → writes {needsKey:true} and the app shows the "connect the key" state with SAM.gov search links. Runs once a day in CI.
import { writeFileSync } from 'node:fs';
import { NAICS_CODES, SET_ASIDES } from '../js/govlogic.js';
const out = new URL('../data/gov-bids.json', import.meta.url);
const key = process.env.SAM_API_KEY;
if (!key) { writeFileSync(out, JSON.stringify({ needsKey: true, rows: [] }) + '\n'); console.log('SAM_API_KEY not set: wrote needsKey'); process.exit(0); }
const fmt = d => `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}/${d.getUTCFullYear()}`;
const to = new Date(), from = new Date(Date.now() - 45 * 864e5);
const SKIP = /award notice|justification|sale of surplus/i;
const known = new Set(SET_ASIDES.flatMap(s => s.codes));
const rows = new Map(); let calls = 0, fails = 0;
for (const ncode of NAICS_CODES) { // 8 calls a day: under the 10/day limit for a basic public key
  const u = new URL('https://api.sam.gov/opportunities/v2/search');
  Object.entries({ api_key: key, postedFrom: fmt(from), postedTo: fmt(to), ncode, limit: '1000', offset: '0' }).forEach(([k, v]) => u.searchParams.set(k, v));
  calls++;
  try {
    const r = await fetch(u, { headers: { 'User-Agent': 'RigRoute (github.com/Ace9x/truckers-gps)' } });
    if (!r.ok) { fails++; console.error(ncode, 'HTTP', r.status); continue; }
    const j = await r.json();
    for (const o of j.opportunitiesData || []) {
      if (!o || o.active === 'No' || SKIP.test(o.type || '') || !o.noticeId) continue;
      const url = /^https:\/\/sam\.gov\//.test(o.uiLink || '') ? o.uiLink : `https://sam.gov/opp/${encodeURIComponent(o.noticeId)}/view`;
      const sa = known.has(o.typeOfSetAside) ? o.typeOfSetAside : '';
      rows.set(o.noticeId, { id: o.noticeId, title: String(o.title || '').slice(0, 200), naics: String(o.naicsCode || ncode), agency: String(o.fullParentPathName || o.department || '').split('.').slice(0, 2).join(' · ').slice(0, 140),
        type: o.type || '', posted: o.postedDate || '', due: o.responseDeadLine || '', state: o.placeOfPerformance?.state?.code || '', setAside: sa, setAsideLabel: sa ? (o.typeOfSetAsideDescription || sa) : '', url });
    }
  } catch (e) { fails++; console.error(ncode, e.message); }
}
if (fails === calls) { console.error('Every SAM.gov call failed; keeping the existing file'); process.exit(0); }
writeFileSync(out, JSON.stringify({ needsKey: false, fetched: new Date().toISOString(), source: 'SAM.gov Get Opportunities API', rows: [...rows.values()] }) + '\n');
console.log('wrote', rows.size, 'notices');
