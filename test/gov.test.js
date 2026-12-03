import test from 'node:test';
import assert from 'node:assert/strict';
import { samSearchUrl, usaFilters, winnersBody, rankFit, truckFit, filterBids, awardUrl, money, NAICS_CODES, CHECKLIST } from '../js/govlogic.js';

test('SAM.gov link opens active notices filtered by NAICS, state and set-aside', () => {
  const u = new URL(samSearchUrl({ naics: '484121', state: 'tx', setAside: 'small' }));
  assert.equal(u.origin + u.pathname, 'https://sam.gov/search/');
  assert.equal(u.searchParams.get('index'), 'opp');
  assert.equal(u.searchParams.get('sfm[status][is_active]'), 'true');
  assert.equal(u.searchParams.get('sfm[serviceClassificationWrapper][naics][0][key]'), '484121');
  assert.equal(u.searchParams.get('sfm[serviceClassificationWrapper][naics][1][key]'), null);
  assert.equal(u.searchParams.get('sfm[placeOfPerformance][state][0][key]'), 'TX');
  assert.deepEqual([u.searchParams.get('sfm[setAside][0][key]'), u.searchParams.get('sfm[setAside][1][key]')], ['SBA', 'SBP']);
});

test('no filters means every trucking and courier code, all states, any set-aside', () => {
  const u = new URL(samSearchUrl());
  NAICS_CODES.forEach((c, i) => assert.equal(u.searchParams.get(`sfm[serviceClassificationWrapper][naics][${i}][key]`), c));
  assert.equal([...u.searchParams.keys()].some(k => k.includes('placeOfPerformance') || k.includes('setAside')), false);
  assert.equal(samSearchUrl({ state: 'ZZ', naics: '999999' }), samSearchUrl());
});

test('USAspending query covers the last 12 months of contracts only', () => {
  const f = usaFilters({ state: 'NY', setAside: 'vet' }, new Date('2026-12-03T12:00:00Z'));
  assert.deepEqual(f.award_type_codes, ['A', 'B', 'C', 'D']);
  assert.deepEqual(f.time_period, [{ start_date: '2025-12-03', end_date: '2026-12-03' }]);
  assert.deepEqual(f.place_of_performance_locations, [{ country: 'USA', state: 'NY' }]);
  assert.ok(f.set_aside_type_codes.includes('SDVOSBC'));
  assert.equal(winnersBody({}).limit, 8);
  assert.equal(usaFilters({}).place_of_performance_locations, undefined);
});

test('fit ranking puts the right work first for each truck', () => {
  assert.equal(rankFit({ vehicle: 'semi', driverType: 'otr' })[0].code, '484121');
  assert.equal(rankFit({ vehicle: 'box', driverType: 'local' })[0].code, '484110');
  assert.equal(rankFit({ vehicle: 'van' })[0].code, '492110');
  assert.ok(truckFit('484121', { vehicle: 'car' }) === 0);
  const r = rankFit({ vehicle: 'semi' }, { '484110': 5e6, '484121': 1000 });
  const local = r.find(x => x.code === '484110');
  assert.ok(local.score > truckFit('484110', { vehicle: 'semi' }), 'spending adds to the score');
  assert.ok(r.every(x => x.score >= 0 && x.score <= 100 && x.label));
});

test('live bids drop closed, off-filter and non-SAM links', () => {
  const now = Date.parse('2026-12-03T12:00:00Z');
  const rows = [
    { title: 'Freight hauling', naics: '484121', state: 'TX', setAside: 'SBA', due: '2026-12-10T17:00:00Z', url: 'https://sam.gov/opp/a/view' },
    { title: 'Closed', naics: '484121', state: 'TX', due: '2026-11-01T17:00:00Z', url: 'https://sam.gov/opp/b/view' },
    { title: 'Bad link', naics: '484121', state: 'TX', url: 'javascript:alert(1)' },
    { title: 'Other state', naics: '484121', state: 'NY', url: 'https://sam.gov/opp/c/view' },
  ];
  const out = filterBids(rows, { state: 'TX', setAside: 'small' }, { vehicle: 'semi' }, now);
  assert.deepEqual(out.map(r => r.title), ['Freight hauling']);
  assert.equal(filterBids(null).length, 0);
});

test('award links and money are safe and short', () => {
  assert.equal(awardUrl('CONT_AWD_36C25726C0045_3600_-NONE-_-NONE-'), 'https://www.usaspending.gov/award/CONT_AWD_36C25726C0045_3600_-NONE-_-NONE-');
  assert.equal(awardUrl('x"><script>'), '');
  assert.equal(money(2514791.34), '$2.5M'); assert.equal(money(54957), '$55K');
});

test('checklist covers SAM/UEI, authority, insurance and set-asides, with real links', () => {
  const ids = CHECKLIST.map(c => c.id);
  for (const id of ['sam', 'authority', 'insurance', 'cert']) assert.ok(ids.includes(id));
  assert.ok(CHECKLIST.every(c => /^https:\/\//.test(c.u)));
  assert.match(CHECKLIST[0].d, /Free/);
});
