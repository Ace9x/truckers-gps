// Driver Deals, listing inquiries, and the door into RigRoute Dispatch. RigRoute stays free. Nothing here charges a driver.
import { sb } from './cloud.js';
import { DEAL_CATS, PARTNERS, promosAllowed, withUtm } from './dealslogic.js';
import { OFFER } from './dispatchlogic.js';
import { mountDispatch } from './dispatchui.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SEEN = 'tn_dispatchSeen';

function openPanel(id) {
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('hidden', p.id !== id));
}

async function loadLists() {
  const S = window.TruckNav;
  const c = await sb();
  if (!c) { if (S) { S.partners = []; S.featured = []; } return; }
  const [partners, featured] = await Promise.all([
    c.from('rr_partners').select('name,category,blurb,url,logo_url,active,sort').order('sort'),
    c.from('rr_featured_listings').select('name,type,lat,lng,phone,url,active,expires_at'),
  ]);
  if (S) {
    S.partners = partners.error ? [] : (partners.data || []);
    S.featured = featured.error ? [] : (featured.data || []);
  }
}

function partnerRows() {
  const remote = (window.TruckNav?.partners || []).filter(r => r && r.active !== false);
  const byId = new Map(PARTNERS.filter(r => r.active !== false).map(r => [r.id, r]));
  for (const r of remote) byId.set(r.id || r.url || r.name, r);
  return [...byId.values()];
}
function driving() {
  const mph = ((window.TruckNav?.pos?.speed) || 0) * 2.23694;
  return !promosAllowed({ nav: document.body.classList.contains('nav') || document.body.classList.contains('driving'), mph: document.body.classList.contains('moving') ? Math.max(mph, 6) : mph });
}
function renderDeals() {
  const box = $('#dealsBody'); if (!box) return;
  if (driving()) { box.innerHTML = '<p id="dealsParked">Deals stay hidden while you are driving. Open them when you are parked.</p>'; return; }
  const rows = partnerRows();
  if (!rows.length) { box.innerHTML = '<p id="dealsEmpty">Deals coming soon</p>'; return; }
  const tr = s => globalThis.RRI18N?.t?.(s) || s;
  box.innerHTML = DEAL_CATS.map(cat => {
    const list = rows.filter(r => r.category === cat.id);
    if (!list.length) return '';
    return `<h3>${esc(tr(cat.label))}</h3>` + list.map(r => {
      const href = withUtm(r.url);
      const name = href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(r.name)}</a>` : esc(r.name);
      const disc = r.disclosure || 'We may earn a commission';
      return `<div class="deal"><span class="disc">${esc(tr(disc))}</span><b>${name}</b>${r.blurb ? `<p class="small">${esc(tr(r.blurb))}</p>` : ''}</div>`;
    }).join('');
  }).join('') || '<p id="dealsEmpty">Deals coming soon</p>';
}

function showCard() {
  if (localStorage.getItem(SEEN)) return;
  if (window.TruckNav?.nav || document.body.classList.contains('nav')) return;
  localStorage.setItem(SEEN, '1');
  let el = $('#dispatchAsk');
  if (!el) {
    el = document.createElement('aside');
    el.id = 'dispatchAsk';
    el.setAttribute('role', 'note');
    document.body.appendChild(el);
  }
  el.classList.remove('hidden');
  el.innerHTML = `<b>Get dispatched</b><p>${esc(OFFER)}</p><button type="button" id="dispatchAskGo">Tell us about your truck</button>`;
  $('#dispatchAskGo').onclick = () => { el.classList.add('hidden'); openPanel('dispatchPanel'); };
}

async function sendLead(row, table) {
  const c = await sb();
  if (!c) throw new Error('Can\'t reach the server right now. Try again in a minute.');
  const { error } = await c.from(table).insert(row, { returning: 'minimal' });
  if (error) throw new Error('Could not send that. Try again in a minute.');
}

function mount() {
  const me = $('#mePanel'); if (!me || $('#openDispatch')) return;
  const head = me.querySelector('.phead');
  head?.insertAdjacentHTML('afterend', `<div id="revEntry"><button type="button" id="openDispatch" class="big">RigRoute Dispatch</button><button type="button" id="openDeals" class="big">Driver Deals</button></div>`);
  mountDispatch({ openPanel });
  $('#openDispatch').onclick = () => openPanel('dispatchPanel');
  $('#openDeals').onclick = () => { openPanel('dealsPanel'); renderDeals(); };
  new MutationObserver(() => { if ($('#dealsPanel') && !$('#dealsPanel').classList.contains('hidden')) renderDeals(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  if (!$('#dealsPanel')) {
    document.body.insertAdjacentHTML('beforeend', `<section id="dealsPanel" class="panel hidden"><div class="phead"><h2>Driver Deals</h2><button class="close" type="button">✕</button></div>
        <p class="small" id="dealsDisc">We may earn a commission.</p><div id="dealsBody"></div>
        <button type="button" id="listBiz" class="big">List your business</button></section>
      <section id="listPanel" class="panel hidden"><div class="phead"><h2>List your business</h2><button class="close" type="button">✕</button></div>
        <p class="small">Tell us about a truck stop, shop, or other place drivers use. This does not put a pin on the navigation map.</p>
        <form id="listForm">
          <label>Your name<input id="lsName" required maxlength="80" autocomplete="name"></label>
          <label>Business<input id="lsBiz" required maxlength="120"></label>
          <label>Phone<input id="lsPhone" maxlength="40" inputmode="tel"></label>
          <label>Email<input id="lsEmail" required type="email" maxlength="120" autocomplete="email"></label>
          <label>What you offer<input id="lsKind" maxlength="80" placeholder="Truck stop, repair, parking"></label>
          <label>City<input id="lsCity" maxlength="80"></label>
          <label>Note<textarea id="lsNote" maxlength="500" rows="3"></textarea></label>
          <input id="lsHp" tabindex="-1" autocomplete="off" aria-hidden="true" hidden>
          <button class="big" type="submit">Send</button><p id="lsMsg" class="small" role="status"></p>
        </form></section>`);
    document.querySelectorAll('#dealsPanel .close, #listPanel .close').forEach(b => b.onclick = () => document.querySelectorAll('.panel').forEach(p => p.classList.add('hidden')));
    $('#listBiz').onclick = () => openPanel('listPanel');
    $('#listForm').onsubmit = async e => { e.preventDefault(); const msg = $('#lsMsg'); if ($('#lsHp').value) { msg.textContent = 'Thanks. We got it.'; return; }
      const row = { name: $('#lsName').value.trim(), business: $('#lsBiz').value.trim(), phone: $('#lsPhone').value.trim() || null, email: $('#lsEmail').value.trim(), kind: $('#lsKind').value.trim() || null, city: $('#lsCity').value.trim() || null, note: $('#lsNote').value.trim() || null };
      if (row.name.length < 1 || row.business.length < 1 || !row.email.includes('@')) { msg.textContent = 'Add your name, the business, and an email.'; return; }
      msg.textContent = 'Sending…';
      try { await sendLead(row, 'rr_listing_inquiries'); $('#listForm').innerHTML = '<p id="lsDone">Thanks. We got it.</p>'; } catch (err) { msg.textContent = err.message; } };
  }
  const S = window.TruckNav; if (!S || S.endNav?.__deals) return;
  const prev = S.endNav; if (typeof prev !== 'function') return;
  const wrapped = (...a) => { const arrived = !!S.arrived; const r = prev(...a); if (arrived && !S.nav) showCard(); return r; };
  wrapped.__deals = true; S.endNav = wrapped;
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { mount(); loadLists(); });
else { mount(); loadLists(); }
