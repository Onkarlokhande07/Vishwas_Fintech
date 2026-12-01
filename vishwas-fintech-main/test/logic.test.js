const L = require('../src/logic.js');
const assert = require('assert');
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

ok('EMI matches the standard formula', () => {
  // 1,00,000 at 14% for 24 months: hand value ~4801.29
  assert.ok(Math.abs(L.emi(100000, 14, 24) - 4801.29) < 0.5);
  assert.strictEqual(L.emi(120000, 0, 12), 10000);
  assert.strictEqual(L.emi(0, 12, 12), 0);
});

const offer = (ratePct, feePct, insurance) => L.loanCard({ amount: 100000, months: 24, ratePct, feePct, insurance, gstPct: 18, lateFee: 500, penalPctMonthly: 2 });
const A = offer(14, 2, 1499), B = offer(15.5, 0.5, 0), C = offer(12.5, 4, 2999);

ok('Offer A numbers add up', () => {
  assert.strictEqual(A.emi, 4801);
  assert.strictEqual(A.totalRepay, 4801 * 24);
  assert.strictEqual(A.fee, 2000);
  assert.strictEqual(A.gst, 360);
  assert.strictEqual(A.inHand, 100000 - 2000 - 360 - 1499);
  assert.strictEqual(A.totalCost, A.interest + A.fee + A.gst + A.ins);
  assert.strictEqual(A.totalRepay - A.inHand, A.totalCost);
});

ok('Lowest rate is not the lowest cost', () => {
  assert.ok(C.ratePct < A.ratePct && A.ratePct < B.ratePct);
  assert.ok(B.totalCost < A.totalCost && A.totalCost < C.totalCost);
});

ok('APR is above the quoted rate once fees are counted', () => {
  assert.ok(A.apr > 14 && A.apr < 25, 'A apr ' + A.apr);
  assert.ok(C.apr > 12.5 && C.apr > A.apr, 'C apr ' + C.apr);
  const plain = L.loanCard({ amount: 100000, months: 24, ratePct: 14, feePct: 0, insurance: 0 });
  assert.ok(Math.abs(plain.apr - 14) < 0.05, 'no-fee apr ' + plain.apr);
});

ok('Removing optional insurance lowers the cost by its price', () => {
  const noIns = L.loanCard({ amount: 100000, months: 24, ratePct: 14, feePct: 2, insurance: 1499, includeInsurance: false });
  assert.strictEqual(A.totalCost - noIns.totalCost, 1499);
});

const base = { sumInsured: 500000, roomLimit: 5000, copayPct: 10, roomRate: 8000, days: 4, otherCharges: 160000, consumables: 6000 };
ok('Claim estimate, simple room cap', () => {
  const e = L.claimEstimate({ ...base, proportionate: false });
  assert.strictEqual(e.total, 198000);
  assert.strictEqual(e.roomExcess, 12000);
  assert.strictEqual(e.copay, 18000);
  assert.strictEqual(e.insurerPays, 162000);
  assert.strictEqual(e.youPay, 36000);
  assert.strictEqual(e.youPay, e.roomExcess + e.otherCut + e.consumables + e.copay + e.overLimit);
});

ok('Claim estimate, proportionate deduction', () => {
  const e = L.claimEstimate({ ...base, proportionate: true });
  assert.strictEqual(e.otherCut, 60000);
  assert.strictEqual(e.copay, 12000);
  assert.strictEqual(e.insurerPays, 108000);
  assert.strictEqual(e.youPay, 90000);
});

ok('Claim estimate, bill above sum insured', () => {
  const e = L.claimEstimate({ ...base, sumInsured: 100000, proportionate: false });
  assert.strictEqual(e.insurerPays, 100000);
  assert.strictEqual(e.overLimit, 62000);
  assert.strictEqual(e.total - e.insurerPays, e.youPay);
});

ok('Room under the limit means no room excess', () => {
  const e = L.claimEstimate({ ...base, roomRate: 4000, proportionate: true });
  assert.strictEqual(e.roomExcess, 0);
  assert.strictEqual(e.otherCut, 0);
});

ok('Clock and elapsed', () => {
  assert.strictEqual(L.clock(59 * 60 * 1000 + 5000), '59:05');
  assert.strictEqual(L.clock(3 * 3600 * 1000), '3:00:00');
  assert.strictEqual(L.elapsed({ start: 1000, speed: 360 }, 11000), 3600000);
  assert.strictEqual(L.elapsed({ start: 1000, speed: 360, end: 6000 }, 99999), 1800000);
});

ok('Yes/no reading in three languages', () => {
  assert.strictEqual(L.guessYesNo('Yes, a BP tablet daily'), 'yes');
  assert.strictEqual(L.guessYesNo('No'), 'no');
  assert.strictEqual(L.guessYesNo('नहीं'), 'no');
  assert.strictEqual(L.guessYesNo('हाँ, शुगर की दवा'), 'yes');
  assert.strictEqual(L.guessYesNo('होय, रोज एक गोळी'), 'yes');
  assert.strictEqual(L.guessYesNo('नाही'), 'no');
  assert.strictEqual(L.guessYesNo('thyroid tablet since 2020'), 'unclear');
});

const { DOCS } = require('../src/i18n.js');
ok('Reads the built-in sample policy and estimate', () => {
  const p = L.parsePolicy(DOCS.policy), e = L.parseEstimate(DOCS.estimate);
  assert.strictEqual(p.sumInsured, 500000); assert.strictEqual(p.roomLimit, 5000); assert.strictEqual(p.copayPct, 10);
  assert.strictEqual(p.proportionate, true); assert.strictEqual(p.consumablesCovered, false); assert.strictEqual(p.policyNo, 'FH-5L-0042871');
  assert.strictEqual(e.roomRate, 8000); assert.strictEqual(e.days, 4); assert.strictEqual(e.consumables, 6000);
  assert.strictEqual(e.estTotal, 198000); assert.strictEqual(e.otherCharges, 160000); assert.strictEqual(e.patient, 'Ramesh Patil');
  assert.ok(/city care hospital/i.test(e.hospital), e.hospital);
});
ok('Reads a differently worded policy and bill', () => {
  const p = L.parsePolicy('ARogya Suraksha Policy\nInsurer: Sample General Insurance Co. Ltd.\nPolicy Number: ASP/2026/778812\nSum Insured: Rs 3 lakh\nRoom Rent: up to 1% of Sum Insured per day\nCo-pay of 20% applies to every claim\nIf a higher room is taken, proportionate deduction applies to associated expenses.\nConsumables and non-medical items are excluded.');
  assert.strictEqual(p.sumInsured, 300000); assert.strictEqual(p.roomLimitPct, 1); assert.strictEqual(p.roomLimit, 0);
  assert.strictEqual(p.copayPct, 20); assert.strictEqual(p.proportionate, true); assert.strictEqual(p.consumablesCovered, false);
  assert.strictEqual(p.policyNo, 'ASP/2026/778812'); assert.ok(/Sample General Insurance/.test(p.insurer));
  const e = L.parseEstimate('Sunrise Multispeciality Hospital, Nashik - Cost Estimate\nPatient Name: Sunita Deshmukh\nDeluxe room Rs 4,500 per day x 3 days Rs 13,500\nSurgeon fee Rs 40,000\nOT charges Rs 20,000\nMedicines Rs 18,000\nLab tests Rs 12,000\nConsumables Rs 3,500\nGrand Total Rs 1,07,000');
  assert.strictEqual(e.roomRate, 4500); assert.strictEqual(e.days, 3); assert.strictEqual(e.consumables, 3500);
  assert.strictEqual(e.estTotal, 107000); assert.strictEqual(e.otherCharges, 90000); assert.strictEqual(e.patient, 'Sunita Deshmukh');
  assert.strictEqual(e.items.length, 4);
  const c = L.claimEstimate({ sumInsured: 300000, roomLimit: 3000, copayPct: 20, proportionate: true, roomRate: 4500, days: 3, otherCharges: 90000, consumables: 3500 });
  assert.strictEqual(c.insurerPays, 55200); assert.strictEqual(c.youPay, 51800);
});
ok('No room limit and no total line', () => {
  const p = L.parsePolicy('Sum insured 10,00,000\nRoom rent: no limit, any room\nCo-payment: Nil');
  assert.strictEqual(p.sumInsured, 1000000); assert.strictEqual(p.roomLimit, 0); assert.strictEqual(p.copayPct, 0); assert.strictEqual(p.consumablesCovered, true);
  const e = L.parseEstimate('Patient: A B\nRoom Rs 3,000 per day x 2 days\nSurgery Rs 50,000\nMedicines Rs 5,000');
  assert.strictEqual(e.otherCharges, 55000); assert.strictEqual(e.days, 2);
});

console.log('\n' + n + ' checks passed');
console.log('A', JSON.stringify(A));
console.log('B', JSON.stringify(B));
console.log('C', JSON.stringify(C));
