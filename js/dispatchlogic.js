// Pure helpers for RigRoute Dispatch. No network and no DOM.
// GPS stays free. These rules describe the dispatch service only.

export const OFFER = 'Ace Apps Dispatch: we find loads, negotiate rates and handle paperwork. 5% of linehaul, no contract.';

export const EQUIPMENT = [
  ['dry van', 'Dry Van'],
  ['reefer', 'Reefer'],
  ['flatbed', 'Flatbed'],
  ['box truck', 'Box Truck'],
  ['hotshot', 'Hotshot'],
  ['step deck', 'Step Deck'],
  ['other', 'Other'],
];

export const LEGACY_EQUIPMENT = new Set(['dry van', 'reefer', 'flatbed', 'box truck', 'hotshot']);

export const PACKET_ITEMS = [
  ['authority', 'MC/DOT Authority'],
  ['coi', 'Certificate of Insurance'],
  ['w9', 'W-9'],
  ['noa', 'Notice of Assignment if you factor'],
];

export const STEPS = [
  ['Tell us your truck & lanes', 'Equipment, home base, and where you want to run.'],
  ['We find & negotiate loads', 'We work the freight and the rate.'],
  ['You approve, we book', 'Nothing is booked until you say yes.'],
  ['Deliver & we handle POD/invoicing', 'You run the load. We handle the paperwork.'],
];

export const TERMS = [
  '5% of linehaul only',
  'No forced dispatch',
  'No upfront fees',
  'No lock-in contract',
  'You approve every load before we book it',
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const digits = s => String(s ?? '').replace(/\D/g, '');

export function moneyToCents(n) {
  if (typeof n === 'string') n = n.trim();
  if (n === '' || n == null) return null;
  const x = Number(n);
  if (!Number.isFinite(x)) return null;
  return Math.round(x * 100);
}

export function centsToNumber(cents) {
  if (!Number.isInteger(cents)) return null;
  return cents / 100;
}

export function dispatchFeeCents(cents) {
  if (!Number.isInteger(cents) || cents < 0 || cents > 100000000) return null;
  return Math.round(cents * 5 / 100);
}

export function dispatchFee(linehaul) {
  const cents = moneyToCents(linehaul);
  const fee = dispatchFeeCents(cents);
  return fee == null ? null : centsToNumber(fee);
}

export function packetSnapshot(p) {
  const src = p && typeof p === 'object' ? p : {};
  return { authority: !!src.authority, coi: !!src.coi, w9: !!src.w9, noa: !!src.noa };
}

export function packetStatus(p) {
  const s = packetSnapshot(p);
  const missing = PACKET_ITEMS.filter(([k]) => k !== 'noa' && !s[k]).map(([, label]) => label);
  if (!missing.length) {
    return {
      ready: true,
      text: s.noa
        ? 'Packet looks ready to roll same day, including a notice of assignment.'
        : 'MC/DOT Authority, Certificate of Insurance, and W-9 are checked. Add a notice of assignment only if you factor.',
    };
  }
  return { ready: false, text: 'Still needed to roll same day: ' + missing.join(', ') + '.' };
}

export function dispatchBlocked({ nav = false, driving = false, arriving = false, mph = 0 } = {}) {
  return !!(nav || driving || arriving || mph > 5);
}

function equipmentOk(v) { return EQUIPMENT.some(([id]) => id === v); }

export function validateLead(input) {
  const name = String(input?.name ?? '').trim();
  const phone = String(input?.phone ?? '').trim();
  const email = String(input?.email ?? '').trim();
  const mc = String(input?.mc_dot ?? '').trim();
  const equipment = String(input?.equipment ?? '');
  const home = String(input?.home_base ?? '').trim();
  const lanes = String(input?.lanes ?? '').trim();
  const factoring = String(input?.factoring ?? '').trim();
  const company = String(input?.factoring_company ?? '').trim();
  const note = String(input?.equipment_note ?? '').trim();
  if (name.length < 1 || name.length > 80) return { ok: false, error: 'Add your name.' };
  if (digits(phone).length < 7 || phone.length > 40) return { ok: false, error: 'Add a phone number.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return { ok: false, error: 'Add an email.' };
  if (!equipmentOk(equipment)) return { ok: false, error: 'Pick an equipment type.' };
  if (mc.length > 40) return { ok: false, error: 'MC / DOT number is too long.' };
  if (home.length > 120) return { ok: false, error: 'Home base is too long.' };
  if (lanes.length > 400) return { ok: false, error: 'Preferred lanes are too long.' };
  if (factoring && factoring !== 'no' && factoring !== 'yes') return { ok: false, error: 'Pick a factoring status.' };
  if (company.length > 120) return { ok: false, error: 'Factoring company is too long.' };
  if (note.length > 80) return { ok: false, error: 'Equipment note is too long.' };
  return {
    ok: true,
    row: {
      name, phone, email,
      mc_dot: mc || null,
      equipment,
      home_base: home || null,
      lanes: lanes || null,
      factoring: factoring || null,
      factoring_company: factoring === 'yes' ? (company || null) : null,
      equipment_note: equipment === 'other' ? (note || null) : null,
      packet: packetSnapshot(input?.packet),
    },
  };
}

export function legacyLead(row) {
  if (!row || !LEGACY_EQUIPMENT.has(row.equipment)) return null;
  return {
    name: row.name, phone: row.phone, email: row.email,
    mc_dot: row.mc_dot, equipment: row.equipment, home_base: row.home_base, lanes: row.lanes,
  };
}

export function leadText(lead) {
  const eq = EQUIPMENT.find(([id]) => id === lead.equipment)?.[1] || lead.equipment;
  const packet = packetSnapshot(lead.packet);
  const have = PACKET_ITEMS.filter(([k]) => packet[k]).map(([, label]) => label);
  return [
    'RigRoute Dispatch carrier',
    'Name: ' + lead.name,
    'Phone: ' + lead.phone,
    'Email: ' + lead.email,
    'MC/DOT: ' + (lead.mc_dot || ''),
    'Equipment: ' + eq + (lead.equipment_note ? ' (' + lead.equipment_note + ')' : ''),
    'Home base: ' + (lead.home_base || ''),
    'Preferred lanes: ' + (lead.lanes || ''),
    'Factoring: ' + (lead.factoring === 'yes' ? 'Yes' : lead.factoring === 'no' ? 'No' : ''),
    'Factoring company: ' + (lead.factoring_company || ''),
    'Packet ready: ' + (have.join(', ') || 'none checked'),
  ].join('\n');
}

export function leadMailto(to, lead) {
  const email = String(to || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return '';
  return 'mailto:' + email + '?subject=' + encodeURIComponent('RigRoute Dispatch carrier') + '&body=' + encodeURIComponent(leadText(lead));
}

export function validateTruck(input) {
  const carrier = String(input?.carrier ?? '').trim();
  const phone = String(input?.phone ?? '').trim();
  const equipment = String(input?.equipment ?? '');
  const status = String(input?.status ?? 'active');
  const note = String(input?.note ?? '').trim();
  if (carrier.length < 1 || carrier.length > 80) return { ok: false, error: 'Add the carrier name.' };
  if (phone && (digits(phone).length < 7 || phone.length > 40)) return { ok: false, error: 'Check the phone number.' };
  if (!equipmentOk(equipment)) return { ok: false, error: 'Pick equipment.' };
  if (status !== 'active' && status !== 'idle') return { ok: false, error: 'Pick a status.' };
  if (note.length > 400) return { ok: false, error: 'Note is too long.' };
  const id = String(input?.id ?? '').trim();
  if (id && !UUID.test(id)) return { ok: false, error: 'That truck id is not valid.' };
  return { ok: true, row: { id: id || null, carrier, phone: phone || null, equipment, status, note: note || null } };
}

export function validateLoad(input) {
  const cents = moneyToCents(input?.linehaul);
  if (cents == null || cents < 0 || cents > 100000000) return { ok: false, error: 'Enter a linehaul amount.' };
  const status = String(input?.status ?? 'booked');
  if (!['booked', 'delivered', 'cancelled'].includes(status)) return { ok: false, error: 'Pick a load status.' };
  const ref = String(input?.ref ?? '').trim();
  const lane = String(input?.lane ?? '').trim();
  const carrier = String(input?.carrier ?? '').trim();
  const note = String(input?.note ?? '').trim();
  const truck = String(input?.truck_id ?? '').trim();
  const idRaw = String(input?.id ?? '').trim();
  if (ref.length > 80) return { ok: false, error: 'Ref is too long.' };
  if (lane.length > 160) return { ok: false, error: 'Lane is too long.' };
  if (carrier.length > 80) return { ok: false, error: 'Carrier name is too long.' };
  if (note.length > 400) return { ok: false, error: 'Note is too long.' };
  if (truck && !UUID.test(truck)) return { ok: false, error: 'Pick a truck from the list.' };
  if (idRaw && !UUID.test(idRaw)) return { ok: false, error: 'That load id is not valid.' };
  const fee = dispatchFeeCents(cents);
  return {
    ok: true,
    row: {
      id: idRaw || null,
      truck_id: truck || null,
      carrier: carrier || null,
      ref: ref || null,
      lane: lane || null,
      linehaul: centsToNumber(cents),
      fee: centsToNumber(fee),
      status,
      note: note || null,
    },
  };
}

export function truckFromLead(lead) {
  const note = [lead?.mc_dot ? 'MC/DOT ' + lead.mc_dot : '', lead?.home_base || '', lead?.lanes || ''].filter(Boolean).join(' · ').slice(0, 400);
  const row = validateTruck({
    carrier: lead?.name, phone: lead?.phone, equipment: lead?.equipment || 'dry van', status: 'active', note,
  });
  return row.ok ? row.row : null;
}

export function deskTotals(loads = [], trucks = []) {
  const list = Array.isArray(loads) ? loads : [];
  const rigs = Array.isArray(trucks) ? trucks : [];
  let linehaulCents = 0, feeCents = 0;
  for (const l of list) {
    if (l?.status === 'cancelled') continue;
    const c = moneyToCents(l?.linehaul);
    if (c == null || c < 0) continue;
    linehaulCents += c;
    const stored = l?.fee == null ? null : moneyToCents(l.fee);
    feeCents += stored == null ? (dispatchFeeCents(c) || 0) : stored;
  }
  return {
    activeTrucks: rigs.filter(t => t && t.status === 'active').length,
    booked: list.filter(l => l && l.status === 'booked').length,
    linehaul: centsToNumber(linehaulCents),
    fees: centsToNumber(feeCents),
  };
}

function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function deskCsv({ leads = [], trucks = [], loads = [] } = {}) {
  const cols = ['kind', 'when', 'name', 'phone', 'email', 'equipment', 'status', 'lane', 'linehaul', 'fee', 'note'];
  const rows = [cols.join(',')];
  const push = obj => rows.push(cols.map(c => csvCell(obj[c])).join(','));
  for (const l of leads) push({ kind: 'lead', when: l.created_at || l.at || '', name: l.name, phone: l.phone, email: l.email, equipment: l.equipment, status: l.factoring === 'yes' ? 'factoring' : '', lane: l.lanes, note: l.mc_dot });
  for (const t of trucks) push({ kind: 'truck', when: t.created_at || '', name: t.carrier, phone: t.phone, equipment: t.equipment, status: t.status, note: t.note });
  for (const l of loads) push({ kind: 'load', when: l.created_at || '', name: l.carrier, status: l.status, lane: l.lane, linehaul: l.linehaul, fee: l.fee != null ? l.fee : dispatchFee(l.linehaul), note: l.ref });
  return rows.join('\n');
}
