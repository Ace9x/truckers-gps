// RigRoute Dispatch section inside the GPS app. Opens from the dock, Me, Route, and the Me link.
// The sheet closes when navigation starts. The map stays free and does not ask for an account.
import { sb } from './cloud.js';
import { SUPPORT_EMAIL, DISPATCH_PHONE_TEL, DISPATCH_PHONE_LABEL } from './config.js';
import {
  OFFER, EQUIPMENT, PACKET_ITEMS, STEPS, TERMS, validateLead, legacyLead, packetStatus, packetSnapshot,
  leadMailto, dispatchBlocked,
} from './dispatchlogic.js';

const OUT = 'rr_dispatch_outbox';
const PK = 'rr_dispatch_packet';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function blocked() {
  const b = document.body.classList;
  const mph = ((window.TruckNav?.pos?.speed) || 0) * 2.23694;
  return dispatchBlocked({
    nav: b.contains('nav') || b.contains('st-nav'),
    driving: b.contains('driving'),
    arriving: b.contains('st-arriving'),
    mph: b.contains('moving') ? Math.max(mph, 6) : mph,
  });
}

function readJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || '') ?? fallback; } catch { return fallback; }
}
function readPacket() { return packetSnapshot(readJson(PK, {})); }
function savePacket(p) { try { localStorage.setItem(PK, JSON.stringify(packetSnapshot(p))); } catch { /* checklist still works for this visit */ } }
function readOut() { const v = readJson(OUT, []); return Array.isArray(v) ? v : []; }
function writeOut(rows) { try { localStorage.setItem(OUT, JSON.stringify(rows.slice(0, 20))); } catch { /* email handoff still works */ } }

function syncDrive() {
  const on = blocked();
  const panel = $('#dispatchPanel');
  const drivingScreen = document.body.classList.contains('nav') || document.body.classList.contains('st-nav') || document.body.classList.contains('driving') || document.body.classList.contains('st-arriving');
  if (on && drivingScreen && panel && !panel.classList.contains('hidden')) panel.classList.add('hidden');
  $('#dispatchParked')?.classList.toggle('hidden', !on);
  $('#dispatchBody')?.classList.toggle('hidden', on);
}

function paintPacket() {
  const el = $('#packetStatus');
  if (el) el.textContent = packetStatus(readPacket()).text;
}

function panelHtml() {
  const steps = STEPS.map((s, i) => `<li><span class="rrd-n">${i + 1}</span><span><b>${esc(s[0])}</b><span class="small muted">${esc(s[1])}</span></span></li>`).join('');
  const terms = TERMS.map(t => `<li>${esc(t)}</li>`).join('');
  const checks = PACKET_ITEMS.map(([id, label]) => `<label class="chk"><input type="checkbox" data-pkt="${id}"> ${esc(label)}</label>`).join('');
  const eqs = EQUIPMENT.map(([id, label]) => `<option value="${esc(id)}">${esc(label)}</option>`).join('');
  return `<section id="dispatchPanel" class="panel hidden" aria-labelledby="dispatchTitle">
    <div class="phead"><h2 id="dispatchTitle">RigRoute Dispatch</h2><button class="close" type="button" aria-label="Close">✕</button></div>
    <p id="dispatchParked" class="hidden">RigRoute Dispatch stays off the screen while you are driving. Open it when you are parked.</p>
    <div id="dispatchBody">
      <p id="dispatchOffer">${esc(OFFER)}</p>
      <p class="small">RigRoute stays free. GPS does not need an account. This is a dispatch service, not a charge for the map.</p>
      <ul class="rrd-terms">${terms}</ul>
      <ol class="rrd-steps">${steps}</ol>
      <fieldset class="rrd-pack">
        <legend>Carrier packet — roll same day</legend>
        <p class="small">Check what you already have. You can still send the form.</p>
        ${checks}
        <p id="packetStatus" class="small" role="status"></p>
      </fieldset>
      <h3>Get Dispatched</h3>
      <form id="dispatchForm">
        <label>Name<input id="dlName" required maxlength="80" autocomplete="name"></label>
        <label>Phone<input id="dlPhone" required maxlength="40" autocomplete="tel" inputmode="tel"></label>
        <label>Email<input id="dlEmail" required maxlength="120" autocomplete="email" inputmode="email"></label>
        <label>MC / DOT #<input id="dlMc" maxlength="40" autocomplete="off"></label>
        <label>Equipment type<select id="dlEq">${eqs}</select></label>
        <label id="dlEqNoteRow" class="hidden">If other, what do you run?<input id="dlEqNote" maxlength="80"></label>
        <label>Home base<input id="dlBase" maxlength="120" placeholder="City, state"></label>
        <label>Preferred lanes<input id="dlLanes" maxlength="400" placeholder="Example: NJ to the Southeast"></label>
        <label>Factoring (optional)<select id="dlFac"><option value="">Skip</option><option value="no">Not factoring</option><option value="yes">Yes, I factor</option></select></label>
        <label id="dlFacCoRow" class="hidden">Factoring company (optional)<input id="dlFacCo" maxlength="120"></label>
        <input id="dlHp" tabindex="-1" autocomplete="off" aria-hidden="true" hidden>
        <button class="big primary" type="submit">Get Dispatched</button>
        <p id="dlMsg" class="small" role="status"></p>
      </form>
    </div>
  </section>`;
}

function remember(lead, status, id) {
  const rows = readOut().filter(r => r.id !== id);
  rows.unshift({ id, at: new Date().toISOString(), status, lead });
  writeOut(rows);
}

async function insertLead(row) {
  const c = await sb();
  if (!c) throw new Error('offline');
  const full = await c.from('rr_dispatch_leads').insert(row, { returning: 'minimal' });
  if (!full.error) return;
  const legacy = legacyLead(row);
  if (!legacy) throw full.error;
  const again = await c.from('rr_dispatch_leads').insert(legacy, { returning: 'minimal' });
  if (again.error) throw again.error;
}

function showSaved(lead, how) {
  const form = $('#dispatchForm');
  if (!form) return;
  const mail = leadMailto(SUPPORT_EMAIL, lead);
  const title = how === 'sent' ? "You're in. We'll call you." : 'Saved on this phone. Email or call so we get it now.';
  const mailBtn = mail ? `<a class="big btnlike" id="dlMail" href="${esc(mail)}">Email dispatch</a>` : '';
  form.innerHTML = `<p id="dlDone">${esc(title)}</p><p class="small">RigRoute stays free. Your GPS does not need an account.</p><div class="row">${mailBtn}<a class="big btnlike" id="dlCall" href="${esc('tel:' + DISPATCH_PHONE_TEL)}">Call ${esc(DISPATCH_PHONE_LABEL)}</a></div>`;
}

function bind(openPanel) {
  $('#dispatchPanel')?.querySelector('.close')?.addEventListener('click', () => {
    document.querySelectorAll('.panel').forEach(p => p.classList.add('hidden'));
  });
  const saved = readPacket();
  document.querySelectorAll('#dispatchPanel [data-pkt]').forEach(box => {
    box.checked = !!saved[box.dataset.pkt];
    box.addEventListener('change', () => {
      const next = readPacket();
      next[box.dataset.pkt] = box.checked;
      savePacket(next);
      paintPacket();
    });
  });
  paintPacket();
  $('#dlEq')?.addEventListener('change', () => $('#dlEqNoteRow')?.classList.toggle('hidden', $('#dlEq').value !== 'other'));
  $('#dlFac')?.addEventListener('change', () => $('#dlFacCoRow')?.classList.toggle('hidden', $('#dlFac').value !== 'yes'));
  $('#dispatchForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('#dlMsg');
    const btn = e.target.querySelector('button[type=submit]');
    if ($('#dlHp')?.value) { if (msg) msg.textContent = "We'll call you."; return; }
    const packet = {};
    document.querySelectorAll('#dispatchPanel [data-pkt]').forEach(box => { packet[box.dataset.pkt] = box.checked; });
    const checked = validateLead({
      name: $('#dlName')?.value, phone: $('#dlPhone')?.value, email: $('#dlEmail')?.value, mc_dot: $('#dlMc')?.value,
      equipment: $('#dlEq')?.value, equipment_note: $('#dlEqNote')?.value, home_base: $('#dlBase')?.value, lanes: $('#dlLanes')?.value,
      factoring: $('#dlFac')?.value, factoring_company: $('#dlFacCo')?.value, packet,
    });
    if (!checked.ok) { if (msg) msg.textContent = checked.error; return; }
    const id = crypto.randomUUID();
    remember(checked.row, 'saved', id);
    if (btn) btn.disabled = true;
    if (msg) msg.textContent = 'Sending…';
    try {
      await insertLead(checked.row);
      remember(checked.row, 'sent', id);
      showSaved(checked.row, 'sent');
    } catch {
      showSaved(checked.row, 'saved');
    }
  });
  new MutationObserver(syncDrive).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  syncDrive();
  const q = new URLSearchParams(location.search);
  if (q.get('dispatch') === '1' && !blocked()) {
    openPanel('dispatchPanel');
    q.delete('dispatch');
    const next = q.toString();
    history.replaceState(null, '', location.pathname + (next ? '?' + next : '') + location.hash);
  }
}

function bindDock(openPanel) {
  const btn = $('#dispatchDock');
  if (!btn) return;
  btn.dataset.panel = 'dispatchPanel';
  // app.js binds every dock button to openPanel(data-panel). Re-bind after that pass so an empty panel id cannot hide the sheet.
  btn.onclick = () => {
    const panel = $('#dispatchPanel');
    if (panel && !panel.classList.contains('hidden')) {
      document.querySelectorAll('.panel').forEach(p => p.classList.add('hidden'));
      return;
    }
    openPanel('dispatchPanel');
    syncDrive();
  };
}

export function mountDispatch({ openPanel }) {
  if ($('#dispatchPanel')) return;
  const dock = $('#dock');
  if (dock && !$('#dispatchDock')) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'dispatchDock';
    btn.dataset.panel = 'dispatchPanel';
    btn.innerHTML = '📋<span>Dispatch</span>';
    const me = $('#meBtn');
    if (me) me.before(btn); else dock.appendChild(btn);
  }
  document.body.insertAdjacentHTML('beforeend', panelHtml());
  bind(openPanel);
  bindDock(openPanel);
  queueMicrotask(() => bindDock(openPanel));
  setTimeout(() => bindDock(openPanel), 0);
  document.querySelectorAll('#routeDispatch, #meDispatch').forEach(b => {
    b.addEventListener('click', () => openPanel('dispatchPanel'));
  });
}

export { OFFER };
