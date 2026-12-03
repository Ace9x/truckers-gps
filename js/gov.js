// Gov Contracts screen (Me → Gov Contracts). Free for drivers. Never shown on the driving screens: panels hide while moving.
// Data: SAM.gov search links (no key), USAspending.gov awards (keyless public API), and data/gov-bids.json (live SAM.gov notices, filled once a free SAM.gov key is set in CI).
import { NAICS, SET_ASIDES, STATES, CHECKLIST, samSearchUrl, winnersBody, byNaicsBody, rankFit, filterBids, awardUrl, money, cleanState, cleanNaics } from './govlogic.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PREF = 'tn_gov', CHECKS = 'tn_govChecks', API = 'https://api.usaspending.gov/api/v2/search/';
const memo = new Map();
let bids = null, seq = 0;

const getPref = () => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } };
const q = () => ({ naics: cleanNaics($('#govNaics')?.value), state: cleanState($('#govState')?.value), setAside: $('#govSet')?.value || '' });
const truck = () => window.TruckNav?.truck || {};
const ext = (href, text, cls = '') => `<a ${cls ? `class="${cls}" ` : ''}href="${esc(href)}" target="_blank" rel="noopener">${text}</a>`;

async function post(path, body) {
  const key = path + JSON.stringify(body);
  if (memo.has(key)) return memo.get(key);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json(); memo.set(key, j); return j;
  } finally { clearTimeout(t); }
}

async function loadBids() {
  if (bids) return bids;
  try { const r = await fetch('data/gov-bids.json', { cache: 'no-cache' }); bids = r.ok ? await r.json() : { needsKey: true, rows: [] }; }
  catch { bids = { needsKey: true, rows: [] }; }
  return bids;
}

function renderLive(data, f) {
  const box = $('#govLive'); if (!box) return;
  const link = ext(samSearchUrl(f), 'Open matching bids on SAM.gov ↗', 'big govBtn');
  const rows = data && !data.needsKey ? filterBids(data.rows, f, truck()).slice(0, 25) : null;
  if (!rows) {
    box.innerHTML = `<p id="govNeedsKey" class="govNote">Live bids turn on once the free SAM.gov key is connected. Until then, this button opens SAM.gov's own search with your filters already set.</p>${link}`;
    return;
  }
  const when = data.fetched ? `<p class="small muted">Updated ${esc(new Date(data.fetched).toLocaleDateString())} from SAM.gov.</p>` : '';
  box.innerHTML = (rows.length ? `<ol class="govList" translate="no">${rows.map(r => `<li>${ext(r.url, esc(r.title))}<span class="small muted">${esc(r.agency || '')}${r.state ? ' · ' + esc(r.state) : ''}${r.setAsideLabel ? ' · ' + esc(r.setAsideLabel) : ''}${r.due ? ' · due ' + esc(new Date(r.due).toLocaleDateString()) : ''}</span></li>`).join('')}</ol>`
    : '<p class="govNote">No open bids match these filters right now.</p>') + when + link;
}

function renderFit(amounts, f, failed) {
  const box = $('#govFit'); if (!box) return;
  const rows = rankFit(truck(), amounts || {});
  box.innerHTML = `<p class="small muted">Ranked for your truck${f.state ? ' and for work in ' + esc(f.state) : ''}: how well the work fits your vehicle, plus how much the government spent on it in the last 12 months.${failed ? ' Spending data did not load, so this uses your truck only.' : ''}</p>` +
    `<ol class="govList govFitList">${rows.map(r => `<li><b>${esc(r.short)}</b> <span class="govTag ${r.score >= 70 ? 'hi' : r.score >= 45 ? 'mid' : 'lo'}">${r.score} · ${r.label}</span>` +
    `<span class="small muted">NAICS ${r.code} · ${esc(r.name)}${r.amount ? ' · ' + money(r.amount) + ' awarded' : ''}</span>${ext(samSearchUrl({ ...f, naics: r.code }), 'See open bids ↗', 'small')}</li>`).join('')}</ol>`;
}

function renderWinners(rows, failed) {
  const box = $('#govWin'); if (!box) return;
  if (failed) { box.innerHTML = '<p class="govNote">Could not reach USAspending.gov. The SAM.gov links above still work.</p>'; return; }
  if (!rows.length) { box.innerHTML = '<p class="govNote">No contracts like this in the last 12 months. Try All states or Any set-aside.</p>'; return; }
  box.innerHTML = `<ol class="govList" translate="no">${rows.map(r => { const u = awardUrl(r.generated_internal_id); const name = esc(r['Recipient Name'] || 'Unknown');
    return `<li><b>${u ? ext(u, name) : name}</b> <span class="govAmt">${money(r['Award Amount'])}</span><span class="small muted">${esc(r['Awarding Agency'] || '')}${r['Place of Performance State Code'] ? ' · ' + esc(r['Place of Performance State Code']) : ''}${r.NAICS?.code ? ' · NAICS ' + esc(r.NAICS.code) : ''}</span>${r.Description ? `<span class="small">${esc(String(r.Description).slice(0, 110).toLowerCase())}</span>` : ''}</li>`; }).join('')}</ol>`;
}

async function refresh() {
  const f = q(), my = ++seq;
  localStorage.setItem(PREF, JSON.stringify(f));
  $('#govWin').innerHTML = '<p class="small muted">Loading who won these contracts…</p>';
  renderFit({}, f, false);
  renderLive(await loadBids(), f);
  const [cat, win] = await Promise.allSettled([post('spending_by_category/naics/', byNaicsBody(f)), post('spending_by_award/', winnersBody(f))]);
  if (my !== seq) return;
  const amounts = {}; if (cat.status === 'fulfilled') for (const r of cat.value.results || []) amounts[r.code] = r.amount;
  renderFit(amounts, f, cat.status !== 'fulfilled');
  renderWinners(win.status === 'fulfilled' ? (win.value.results || []) : [], win.status !== 'fulfilled');
}

function renderChecks() {
  let done = {}; try { done = JSON.parse(localStorage.getItem(CHECKS)) || {}; } catch {}
  $('#govChecks').innerHTML = CHECKLIST.map(c => `<li><label class="chk"><input type="checkbox" data-gc="${c.id}"${done[c.id] ? ' checked' : ''}> <span><b>${esc(c.t)}</b><span class="small muted">${esc(c.d)} ${ext(c.u, 'Open ↗')}</span></span></label></li>`).join('');
  const count = () => { const n = Object.values(done).filter(Boolean).length; $('#govReady').textContent = n === CHECKLIST.length ? 'Ready to bid on open-to-all and small-business notices.' : `${n} of ${CHECKLIST.length} done.`; };
  $('#govChecks').onchange = e => { const id = e.target?.dataset?.gc; if (!id) return; done[id] = e.target.checked; localStorage.setItem(CHECKS, JSON.stringify(done)); count(); };
  count();
}

function open() {
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('hidden', p.id !== 'govPanel'));
  renderChecks(); refresh();
}

function mount() {
  const me = $('#mePanel'); if (!me || $('#openGov')) return;
  let entry = $('#revEntry');
  if (!entry) { me.querySelector('.phead')?.insertAdjacentHTML('afterend', '<div id="revEntry"></div>'); entry = $('#revEntry'); }
  entry.insertAdjacentHTML('beforeend', '<button type="button" id="openGov" class="big">Gov Contracts</button>');
  $('#openGov').onclick = open;
  const p = getPref();
  document.body.insertAdjacentHTML('beforeend', `<section id="govPanel" class="panel hidden" aria-labelledby="govTitle"><div class="phead"><h2 id="govTitle">Gov Contracts</h2><button class="close" type="button" aria-label="Close">✕</button></div>
    <p class="small">Federal freight, trucking and courier work. Free for drivers. Bids come from SAM.gov and past winners from USAspending.gov.</p>
    <div class="govFilters">
      <label>Work type<select id="govNaics"><option value="">All trucking and courier</option>${NAICS.map(n => `<option value="${n.code}">${esc(n.short)} (${n.code})</option>`).join('')}</select></label>
      <label>State<select id="govState"><option value="">All states</option>${STATES.map(s => `<option translate="no">${s}</option>`).join('')}</select></label>
      <label>Set-aside<select id="govSet">${SET_ASIDES.map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join('')}</select></label>
    </div>
    <h3>Open bids</h3><div id="govLive"></div>
    <h3>Best fit for your truck</h3><div id="govFit"></div>
    <h3>Who's winning</h3><p class="small muted">Biggest trucking and courier contracts active in the last 12 months.</p><div id="govWin"></div>
    <h3>Can I bid? Checklist</h3><ul id="govChecks" class="govChecks"></ul><p id="govReady" class="small" role="status"></p>
    <p class="small muted">Sources: SAM.gov Contract Opportunities and USAspending.gov, both public U.S. government data. RigRoute is not a government site and does not file bids for you.</p>
  </section>`);
  $('#govNaics').value = cleanNaics(p.naics); $('#govState').value = cleanState(p.state); $('#govSet').value = SET_ASIDES.some(s => s.id === p.setAside) ? p.setAside : '';
  ['#govNaics', '#govState', '#govSet'].forEach(s => $(s).onchange = refresh);
  $('#govPanel .close').onclick = () => $('#govPanel').classList.add('hidden');
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
