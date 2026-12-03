// Gov Contracts: pure helpers. No network and no DOM. RigRoute stays free; this only links to public government data.
export const NAICS = [
  { code: '484110', name: 'General freight, local', short: 'Local freight' },
  { code: '484121', name: 'General freight, long-distance truckload', short: 'Long-haul TL' },
  { code: '484122', name: 'General freight, long-distance LTL', short: 'Long-haul LTL' },
  { code: '484220', name: 'Specialized freight, local', short: 'Specialized local' },
  { code: '484230', name: 'Specialized freight, long-distance', short: 'Specialized long-haul' },
  { code: '492110', name: 'Couriers and express delivery', short: 'Courier' },
  { code: '492210', name: 'Local messengers and delivery', short: 'Local delivery' },
  { code: '488510', name: 'Freight transportation arrangement', short: 'Freight brokering' },
];
export const NAICS_CODES = NAICS.map(n => n.code);

// SAM.gov and USAspending use the same set-aside codes.
export const SET_ASIDES = [
  { id: '', label: 'Any (open to all)', codes: [] },
  { id: 'small', label: 'Small business', codes: ['SBA', 'SBP'] },
  { id: '8a', label: '8(a)', codes: ['8A', '8AN'] },
  { id: 'hubzone', label: 'HUBZone', codes: ['HZC', 'HZS'] },
  { id: 'vet', label: 'Veteran-owned (SDVOSB / VOSB)', codes: ['SDVOSBC', 'SDVOSBS', 'VSA', 'VSS'] },
  { id: 'wosb', label: 'Women-owned (WOSB / EDWOSB)', codes: ['WOSB', 'WOSBSS', 'EDWOSB', 'EDWOSBSS'] },
];

export const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');

export function setAsideCodes(id) { return SET_ASIDES.find(s => s.id === id)?.codes || []; }
export function cleanState(s) { const v = String(s || '').toUpperCase(); return STATES.includes(v) ? v : ''; }
export function cleanNaics(c) { return NAICS_CODES.includes(String(c)) ? String(c) : ''; }

// Opens SAM.gov's own Contract Opportunities search, active notices only, pre-filtered. Checked against sam.gov Dec 3, 2026.
export function samSearchUrl({ naics = '', state = '', setAside = '' } = {}) {
  const p = new URLSearchParams({ index: 'opp', page: '1', pageSize: '25', sort: '-modifiedDate' });
  p.set('sfm[status][is_active]', 'true');
  const codes = cleanNaics(naics) ? [naics] : NAICS_CODES;
  codes.forEach((c, i) => { p.set(`sfm[serviceClassificationWrapper][naics][${i}][key]`, c); p.set(`sfm[serviceClassificationWrapper][naics][${i}][value]`, c); });
  const st = cleanState(state);
  if (st) { p.set('sfm[placeOfPerformance][state][0][key]', st); p.set('sfm[placeOfPerformance][state][0][value]', st); }
  setAsideCodes(setAside).forEach((c, i) => { p.set(`sfm[setAside][${i}][key]`, c); p.set(`sfm[setAside][${i}][value]`, c); });
  return 'https://sam.gov/search/?' + p.toString();
}

function isoDay(d) { return d.toISOString().slice(0, 10); }
export function lastYear(now = new Date()) { const end = new Date(now); const start = new Date(now); start.setUTCFullYear(start.getUTCFullYear() - 1); return [{ start_date: isoDay(start), end_date: isoDay(end) }]; }

// USAspending.gov (keyless, open CORS): contracts in these NAICS codes with activity in the last 12 months.
export function usaFilters({ naics = '', state = '', setAside = '' } = {}, now = new Date()) {
  const f = { award_type_codes: ['A', 'B', 'C', 'D'], naics_codes: cleanNaics(naics) ? [naics] : NAICS_CODES.slice(), time_period: lastYear(now) };
  const st = cleanState(state); if (st) f.place_of_performance_locations = [{ country: 'USA', state: st }];
  const sa = setAsideCodes(setAside); if (sa.length) f.set_aside_type_codes = sa;
  return f;
}
export function winnersBody(q, now) {
  return { filters: usaFilters(q, now), fields: ['Award ID', 'Recipient Name', 'Award Amount', 'Awarding Agency', 'Start Date', 'Description', 'NAICS', 'Place of Performance State Code', 'generated_internal_id'], limit: 8, page: 1, sort: 'Award Amount', order: 'desc' };
}
export function byNaicsBody(q, now) { const f = usaFilters({ ...q, naics: '' }, now); return { filters: f, limit: 20, page: 1 }; }
export function awardUrl(id) { return /^[A-Za-z0-9_.\-]+$/.test(String(id || '')) ? 'https://www.usaspending.gov/award/' + id : ''; }
export function money(n) { const v = +n || 0; if (v >= 1e9) return '$' + (v / 1e9).toFixed(1) + 'B'; if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M'; if (v >= 1e3) return '$' + Math.round(v / 1e3) + 'K'; return '$' + Math.round(v); }

// How well each kind of work matches the driver's own truck (0-60).
const TRUCK_FIT = {
  car: { 492210: 60, 492110: 50, 488510: 30 },
  van: { 492110: 60, 492210: 55, 484110: 35, 484220: 25, 488510: 30 },
  reefervan: { 492110: 55, 492210: 50, 484220: 45, 484110: 35, 488510: 30 },
  box: { 484110: 60, 492110: 45, 484220: 40, 492210: 35, 484122: 20, 488510: 30 },
  semi: { 484121: 60, 484230: 50, 484122: 45, 484110: 40, 484220: 30, 488510: 30, 492110: 5 },
};
const LOCAL = ['484110', '484220', '492210', '492110'], LONG = ['484121', '484122', '484230'];
export function truckFit(code, truck = {}) {
  const veh = TRUCK_FIT[truck.vehicle] ? truck.vehicle : 'semi';
  let s = TRUCK_FIT[veh][code] || 0;
  if (truck.driverType === 'local' && LOCAL.includes(code)) s += 10;
  if ((truck.driverType === 'otr' || truck.driverType === 'owner') && LONG.includes(code) && (veh === 'semi' || veh === 'box')) s += 10;
  return Math.min(60, s);
}
// Fit = truck match (0-60) + how much the government actually spent on that work here in the last year (0-40, log scale).
export function rankFit(truck = {}, amounts = {}) {
  const max = Math.max(0, ...Object.values(amounts).map(v => +v || 0));
  return NAICS.map(n => {
    const amt = +amounts[n.code] || 0;
    const act = max > 0 && amt > 0 ? Math.round(40 * Math.log10(1 + amt) / Math.log10(1 + max)) : 0;
    const score = Math.min(100, truckFit(n.code, truck) + act);
    return { ...n, amount: amt, score, label: score >= 70 ? 'Strong fit' : score >= 45 ? 'Good fit' : 'Long shot' };
  }).sort((a, b) => b.score - a.score || b.amount - a.amount);
}

// Live notices from data/gov-bids.json (built daily in CI once a SAM.gov key is set). Filter, then rank by fit and deadline.
export function filterBids(rows, { naics = '', state = '', setAside = '' } = {}, truck = {}, now = Date.now()) {
  const sa = setAsideCodes(setAside), st = cleanState(state);
  return (rows || []).filter(r => r && r.title && (!naics || r.naics === naics) && (!st || r.state === st) && (!sa.length || sa.includes(r.setAside))
      && (!r.due || Date.parse(r.due) > now) && /^https:\/\/sam\.gov\//.test(r.url || ''))
    .map(r => ({ ...r, score: truckFit(r.naics, truck) + (r.due && Date.parse(r.due) - now < 14 * 864e5 ? 10 : 0) + (r.setAside ? 5 : 0) }))
    .sort((a, b) => b.score - a.score || (Date.parse(a.due || 0) || 9e15) - (Date.parse(b.due || 0) || 9e15));
}

export const CHECKLIST = [
  { id: 'sam', t: 'Register in SAM.gov and get your UEI', d: 'Free. Renew every year. Never pay a site that charges to register you.', u: 'https://sam.gov/entity-registration' },
  { id: 'naics', t: 'List your NAICS codes in your SAM profile', d: 'Add every code above that fits your truck so contracting officers can find you.', u: 'https://www.census.gov/naics/' },
  { id: 'authority', t: 'Active USDOT number and MC operating authority', d: 'For-hire interstate freight needs active FMCSA authority. Check yours is active.', u: 'https://www.fmcsa.dot.gov/registration' },
  { id: 'insurance', t: 'Insurance on file that meets the notice', d: 'For-hire freight trucks over 10,000 lb need at least $750K liability on file with FMCSA ($300K under 10,000 lb). Many notices ask for more, plus cargo coverage.', u: 'https://www.fmcsa.dot.gov/registration/insurance-filing-requirements' },
  { id: 'size', t: 'Check you count as a small business', d: 'SBA sets a size limit for each NAICS code. Most owner-operators qualify.', u: 'https://www.sba.gov/federal-contracting/contracting-guide/size-standards' },
  { id: 'cert', t: 'Set-aside certification, if you qualify', d: '8(a), HUBZone, women-owned and veteran-owned are free through SBA and open the set-aside bids.', u: 'https://certify.sba.gov/' },
];
