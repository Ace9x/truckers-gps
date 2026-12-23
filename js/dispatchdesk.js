// Owner desk for RigRoute Dispatch. Drivers never see this page.
// Admin sign-in is the same private gate as the other admin pages. If the server is down, the desk stays on this browser.
import { adminGate } from './adminlogin.js';
import { sb } from './cloud.js';
import {
  EQUIPMENT, validateTruck, validateLoad, truckFromLead, deskTotals, deskCsv, dispatchFee, packetSnapshot, PACKET_ITEMS,
} from './dispatchlogic.js';

const KEY = 'rr_dispatch_desk';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eqLabel = id => EQUIPMENT.find(([v]) => v === id)?.[1] || id || '';
const money = n => {
  const x = Number(n);
  if (!Number.isFinite(x)) return '—';
  const cents = Math.round(x * 100);
  const a = Math.abs(cents);
  return (cents < 0 ? '-' : '') + '$' + Math.floor(a / 100).toLocaleString('en-US') + '.' + String(a % 100).padStart(2, '0');
};
const when = s => { const t = Date.parse(s || ''); return Number.isFinite(t) ? new Date(t).toLocaleString() : ''; };

let state = { leads: [], trucks: [], loads: [], source: 'browser' };
let client = null;

function readLocal() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { leads: v.leads || [], trucks: v.trucks || [], loads: v.loads || [], source: 'browser' };
  } catch { return { leads: [], trucks: [], loads: [], source: 'browser' }; }
}
function saveLocal() {
  try { localStorage.setItem(KEY, JSON.stringify({ leads: state.leads, trucks: state.trucks, loads: state.loads })); } catch { /* export still works from the screen */ }
}
function banner(text) { const el = $('#deskBanner'); if (el) el.textContent = text || ''; }

function opts(list, selected) {
  return list.map(([id, label]) => `<option value="${esc(id)}"${id === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');
}

function render() {
  const box = $('#deskApp');
  if (!box) return;
  box.hidden = false;
  const t = deskTotals(state.loads, state.trucks);
  $('#kLeads').textContent = String(state.leads.length);
  $('#kTrucks').textContent = String(t.activeTrucks);
  $('#kLoads').textContent = String(t.booked);
  $('#kLinehaul').textContent = money(t.linehaul);
  $('#kFees').textContent = money(t.fees);
  $('#srcNote').textContent = state.source === 'server' ? 'Saved on the server.' : 'Saved in this browser.';
  const truckChoices = '<option value="">No truck linked</option>' + state.trucks.map(tr => `<option value="${esc(tr.id)}">${esc(tr.carrier)}</option>`).join('');
  $('#dkTruck').innerHTML = truckChoices;
  $('#leadRows').innerHTML = state.leads.length ? state.leads.map(l => {
    const packet = packetSnapshot(l.packet);
    const have = PACKET_ITEMS.filter(([k]) => packet[k]).map(([, label]) => label).join(', ') || 'none checked';
    return `<tr><td>${esc(when(l.created_at || l.at))}</td><td>${esc(l.name)}</td><td><a href="tel:${esc(String(l.phone || '').replace(/[^\d+]/g, ''))}">${esc(l.phone)}</a></td><td>${esc(l.email)}</td><td>${esc(l.mc_dot || '')}</td><td>${esc(eqLabel(l.equipment))}${l.equipment_note ? ' · ' + esc(l.equipment_note) : ''}</td><td>${esc(l.home_base || '')}</td><td>${esc(l.lanes || '')}</td><td>${l.factoring === 'yes' ? 'Yes' : l.factoring === 'no' ? 'No' : ''}${l.factoring_company ? ' · ' + esc(l.factoring_company) : ''}</td><td>${esc(have)}</td><td><button type="button" data-track="${esc(l.id)}">Track truck</button></td></tr>`;
  }).join('') : '<tr><td colspan="11">No carrier leads yet.</td></tr>';
  $('#truckRows').innerHTML = state.trucks.length ? state.trucks.map(tr => `<tr><td>${esc(tr.carrier)}</td><td>${esc(tr.phone || '')}</td><td>${esc(eqLabel(tr.equipment))}</td><td><select data-truck-status="${esc(tr.id)}" aria-label="Status for ${esc(tr.carrier)}">${opts([['active', 'Active'], ['idle', 'Idle']], tr.status)}</select></td><td>${esc(tr.note || '')}</td><td><button type="button" data-drop="truck" data-id="${esc(tr.id)}">Remove</button></td></tr>`) : '<tr><td colspan="6">No dispatched trucks yet.</td></tr>';
  $('#loadRows').innerHTML = state.loads.length ? state.loads.map(l => {
    const fee = l.fee != null ? l.fee : dispatchFee(l.linehaul);
    return `<tr><td>${esc(l.carrier || '')}</td><td>${esc(l.ref || '')}</td><td>${esc(l.lane || '')}</td><td>${esc(money(l.linehaul))}</td><td>${esc(money(fee))}</td><td><select data-load-status="${esc(l.id)}" aria-label="Status for ${esc(l.ref || l.lane || 'load')}">${opts([['booked', 'Booked'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled']], l.status)}</select></td><td><button type="button" data-drop="load" data-id="${esc(l.id)}">Remove</button></td></tr>`;
  }).join('') : '<tr><td colspan="7">No booked loads yet.</td></tr>';
}

async function pull() {
  if (!client) { state = readLocal(); render(); return; }
  const cached = state.trucks.length || state.loads.length ? state : readLocal();
  const pendingT = (cached.trucks || []).filter(t => t.pending);
  const pendingL = (cached.loads || []).filter(l => l.pending);
  for (const t of pendingT) await client.rpc('rr_dispatch_upsert_truck', { p: t });
  for (const l of pendingL) await client.rpc('rr_dispatch_upsert_load', { p: l });
  const { data, error } = await client.rpc('rr_dispatch_desk');
  if (error || !data) {
    state = readLocal();
    banner('Could not read the server. Showing the copy saved in this browser.');
    render();
    return;
  }
  const trucks = data.trucks || [];
  const loads = data.loads || [];
  const idsT = new Set(trucks.map(t => t.id));
  const idsL = new Set(loads.map(l => l.id));
  const stillT = pendingT.filter(t => !idsT.has(t.id));
  const stillL = pendingL.filter(l => !idsL.has(l.id));
  state = { leads: data.leads || [], trucks: [...stillT, ...trucks], loads: [...stillL, ...loads], source: 'server' };
  saveLocal();
  banner(stillT.length || stillL.length ? 'Some rows are still only in this browser.' : '');
  render();
}

async function saveTruck(row) {
  const checked = validateTruck(row);
  if (!checked.ok) { banner(checked.error); return; }
  const payload = { ...checked.row, id: checked.row.id || crypto.randomUUID() };
  if (client) {
    const { error } = await client.rpc('rr_dispatch_upsert_truck', { p: payload });
    if (!error) { await pull(); return; }
  }
  payload.pending = true;
  const i = state.trucks.findIndex(t => t.id === payload.id);
  if (i >= 0) state.trucks[i] = { ...state.trucks[i], ...payload }; else state.trucks.unshift(payload);
  state.source = 'browser';
  saveLocal();
  banner('Saved in this browser. It will stay here until the server accepts it.');
  render();
}

async function saveLoad(row) {
  const checked = validateLoad(row);
  if (!checked.ok) { banner(checked.error); return; }
  const payload = { ...checked.row, id: checked.row.id || crypto.randomUUID() };
  if (client) {
    const { error } = await client.rpc('rr_dispatch_upsert_load', { p: payload });
    if (!error) { await pull(); return; }
  }
  payload.pending = true;
  const i = state.loads.findIndex(l => l.id === payload.id);
  const next = { ...payload, fee: payload.fee };
  if (i >= 0) state.loads[i] = { ...state.loads[i], ...next }; else state.loads.unshift(next);
  state.source = 'browser';
  saveLocal();
  banner('Saved in this browser. It will stay here until the server accepts it.');
  render();
}

async function remove(kind, id) {
  if (client) {
    const { error } = await client.rpc('rr_dispatch_remove', { p_kind: kind, p_id: id });
    if (!error) { await pull(); return; }
  }
  if (kind === 'truck') state.trucks = state.trucks.filter(t => t.id !== id);
  if (kind === 'load') state.loads = state.loads.filter(l => l.id !== id);
  saveLocal();
  banner('Removed in this browser.');
  render();
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function wire() {
  $('#eqNew').innerHTML = opts(EQUIPMENT, 'dry van');
  $('#truckForm').onsubmit = e => {
    e.preventDefault();
    const row = { carrier: $('#tkName').value, phone: $('#tkPhone').value, equipment: $('#eqNew').value, status: $('#tkStatus').value, note: $('#tkNote').value };
    const checked = validateTruck(row);
    if (!checked.ok) { banner(checked.error); return; }
    e.target.reset();
    $('#eqNew').value = 'dry van';
    $('#tkStatus').value = 'active';
    saveTruck(row);
  };
  $('#loadForm').onsubmit = e => {
    e.preventDefault();
    const truck = state.trucks.find(t => t.id === $('#dkTruck').value);
    const row = {
      truck_id: $('#dkTruck').value, carrier: truck?.carrier || $('#ldCarrier').value, ref: $('#ldRef').value,
      lane: $('#ldLane').value, linehaul: $('#ldHaul').value, status: 'booked', note: $('#ldNote').value,
    };
    const checked = validateLoad(row);
    if (!checked.ok) { banner(checked.error); return; }
    e.target.reset();
    saveLoad(row);
  };
  $('#deskApp').addEventListener('change', e => {
    const ts = e.target.closest('[data-truck-status]');
    if (ts) {
      const row = state.trucks.find(t => t.id === ts.dataset.truckStatus);
      if (row) saveTruck({ ...row, status: ts.value });
      return;
    }
    const ls = e.target.closest('[data-load-status]');
    if (ls) {
      const row = state.loads.find(l => l.id === ls.dataset.loadStatus);
      if (row) saveLoad({ ...row, status: ls.value });
    }
  });
  $('#deskApp').addEventListener('click', e => {
    const drop = e.target.closest('[data-drop]');
    if (drop) {
      if (confirm('Remove this from the desk?')) remove(drop.dataset.drop, drop.dataset.id);
      return;
    }
    const track = e.target.closest('[data-track]');
    if (!track) return;
    const lead = state.leads.find(l => String(l.id) === track.dataset.track);
    const row = lead && truckFromLead(lead);
    if (row) saveTruck(row);
  });
  $('#exJson').onclick = () => download('rigroute-dispatch.json', JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2), 'application/json');
  $('#exCsv').onclick = () => download('rigroute-dispatch.csv', deskCsv(state), 'text/csv');
}

const who = $('#who');
const c = await adminGate(who);
wire();
if (!c) {
  const reachable = await sb();
  if (!reachable) {
    state = readLocal();
    banner('Server unreachable. This desk is saved only in this browser.');
    render();
  }
} else {
  const { data: admin, error } = await c.rpc('is_rr_admin');
  if (error || !admin) who.textContent = 'Not an admin account.';
  else {
    who.textContent = 'Signed in as admin.';
    client = c;
    await pull();
  }
}
