import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFER, EQUIPMENT, STEPS, TERMS, validateLead, legacyLead, packetStatus, dispatchFee, dispatchFeeCents,
  dispatchBlocked, leadMailto, leadText, deskTotals, deskCsv, truckFromLead, validateTruck, validateLoad,
} from '../js/dispatchlogic.js';

test('the offer stays free of app charges and names the 5% linehaul terms', () => {
  assert.match(OFFER, /5% of linehaul, no contract/);
  assert.equal(/paywall|subscribe|pro tier|\$\d/i.test(OFFER), false);
  assert.equal(TERMS[0], '5% of linehaul only');
  assert.ok(TERMS.includes('No forced dispatch') && TERMS.includes('No upfront fees') && TERMS.includes('No lock-in contract'));
  assert.deepEqual(STEPS.map(s => s[0]), [
    'Tell us your truck & lanes',
    'We find & negotiate loads',
    'You approve, we book',
    'Deliver & we handle POD/invoicing',
  ]);
  assert.deepEqual(EQUIPMENT.map(e => e[1]), ['Dry Van', 'Reefer', 'Flatbed', 'Box Truck', 'Hotshot', 'Step Deck', 'Other']);
});

test('dispatch fee is 5% of linehaul, rounded to the cent, and cancelled loads are excluded', () => {
  assert.equal(dispatchFee(1850), 92.5);
  assert.equal(dispatchFee(100.01), 5);
  assert.equal(dispatchFee(0), 0);
  assert.equal(dispatchFeeCents(10), 1);
  assert.equal(dispatchFee(-1), null);
  const totals = deskTotals([
    { status: 'booked', linehaul: 1000 },
    { status: 'delivered', linehaul: 200, fee: 10 },
    { status: 'cancelled', linehaul: 9999 },
  ], [{ status: 'active' }, { status: 'idle' }]);
  assert.equal(totals.activeTrucks, 1);
  assert.equal(totals.booked, 1);
  assert.equal(totals.linehaul, 1200);
  assert.equal(totals.fees, 60);
});

test('carrier intake accepts the packet and factoring fields and rejects a short phone', () => {
  const bad = validateLead({ name: 'A', phone: '12', email: 'a@b.co', equipment: 'dry van' });
  assert.equal(bad.ok, false);
  const ok = validateLead({
    name: 'Ana Ruiz', phone: '(917) 555-0148', email: 'ana@example.com', mc_dot: 'MC 123456',
    equipment: 'step deck', home_base: 'Newark, NJ', lanes: 'NJ to GA', factoring: 'yes', factoring_company: 'Apex',
    packet: { authority: true, coi: true, w9: false, noa: true },
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.row.equipment, 'step deck');
  assert.equal(ok.row.factoring_company, 'Apex');
  assert.equal(ok.row.packet.w9, false);
  assert.equal(legacyLead(ok.row), null);
  const old = validateLead({ name: 'Ana', phone: '9175550148', email: 'ana@example.com', equipment: 'reefer', factoring: 'no', factoring_company: 'Skip me' });
  assert.equal(old.row.factoring_company, null);
  assert.deepEqual(Object.keys(legacyLead(old.row)).sort(), ['email', 'equipment', 'home_base', 'lanes', 'mc_dot', 'name', 'phone']);
});

test('packet checklist says what is still needed to roll same day', () => {
  const missing = packetStatus({ authority: true, coi: false, w9: true });
  assert.equal(missing.ready, false);
  assert.match(missing.text, /Certificate of Insurance/);
  const ready = packetStatus({ authority: true, coi: true, w9: true, noa: false });
  assert.equal(ready.ready, true);
  assert.match(ready.text, /notice of assignment only if you factor/);
});

test('the section stays off an active drive and the email handoff carries the lead', () => {
  assert.equal(dispatchBlocked({ nav: true, mph: 0 }), true);
  assert.equal(dispatchBlocked({ mph: 6 }), true);
  assert.equal(dispatchBlocked({ mph: 0 }), false);
  const lead = validateLead({ name: 'Ana', phone: '9175550148', email: 'ana@example.com', equipment: 'other', equipment_note: 'RGN', lanes: 'NJ, GA' }).row;
  const href = leadMailto('adjrodriguez94@gmail.com', lead);
  assert.match(href, /^mailto:adjrodriguez94@gmail\.com\?/);
  assert.match(decodeURIComponent(href), /RGN/);
  assert.match(leadText(lead), /Preferred lanes: NJ, GA/);
  assert.equal(leadMailto('not an email', lead), '');
});

test('desk rows validate, a lead can become a truck, and csv escapes commas', () => {
  const truck = validateTruck({ carrier: 'Ana Ruiz', phone: '9175550148', equipment: 'flatbed', status: 'active', note: 'nights' });
  assert.equal(truck.ok, true);
  const load = validateLoad({ carrier: 'Ana Ruiz', lane: 'NJ to GA', linehaul: '2500.00', status: 'booked', ref: 'PO-1' });
  assert.equal(load.ok, true);
  assert.equal(load.row.fee, 125);
  assert.equal(validateLoad({ linehaul: '-5', status: 'booked' }).ok, false);
  const fromLead = truckFromLead({ name: 'Ana', phone: '9175550148', equipment: 'box truck', mc_dot: 'MC1', home_base: 'Bronx', lanes: 'x'.repeat(500) });
  assert.equal(fromLead.carrier, 'Ana');
  assert.ok(fromLead.note.length <= 400);
  const csv = deskCsv({ leads: [{ name: '=Ana, Jr', phone: '1', email: 'a@b.co', lanes: 'NJ\nGA', equipment: 'reefer' }], trucks: [], loads: [] });
  assert.match(csv, /"'=Ana, Jr"/);
  assert.match(csv, /"NJ\nGA"/);
  assert.doesNotMatch(csv, /(^|\n)=/);
});
