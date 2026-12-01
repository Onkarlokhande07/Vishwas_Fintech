/* ---------- Pure maths: loans, claims, clocks. No DOM here. ---------- */
const Logic = (() => {
  const num = v => {
    const n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(/,/g, ''));
    return Number.isFinite(n) ? n : 0;
  };

  function emi(P, annualPct, n) {
    const r = annualPct / 1200;
    if (!(n > 0) || !(P > 0)) return 0;
    if (r === 0) return P / n;
    const f = Math.pow(1 + r, n);
    return P * r * f / (f - 1);
  }

  /* Monthly rate i that makes: net = pay * (1 - (1+i)^-n) / i */
  function irrMonthly(net, pay, n) {
    if (!(net > 0) || !(pay > 0) || !(n > 0)) return 0;
    if (pay * n <= net) return 0;
    let lo = 0, hi = 1;
    for (let k = 0; k < 80; k++) {
      const mid = (lo + hi) / 2;
      const pv = pay * (1 - Math.pow(1 + mid, -n)) / mid;
      if (pv > net) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  function loanCard(o) {
    const P = Math.round(num(o.amount));
    const n = Math.round(num(o.months));
    const emiR = Math.round(emi(P, num(o.ratePct), n));
    const totalRepay = emiR * n;
    const interest = Math.max(0, totalRepay - P);
    const fee = Math.round(P * num(o.feePct) / 100 + num(o.feeFlat));
    const gst = Math.round(fee * num(o.gstPct == null ? 18 : o.gstPct) / 100);
    const ins = o.includeInsurance === false ? 0 : Math.round(num(o.insurance));
    const upfront = fee + gst + ins;
    const inHand = P - upfront;
    const totalCost = interest + upfront;
    const apr = irrMonthly(inHand, emiR, n) * 12 * 100;
    const missOne = Math.round(num(o.lateFee) + emiR * num(o.penalPctMonthly) / 100);
    return { P, n, ratePct: num(o.ratePct), emi: emiR, totalRepay, interest, fee, gst, ins, upfront, inHand, totalCost, apr, missOne };
  }

  function claimEstimate(c) {
    const days = Math.max(0, Math.round(num(c.days)));
    const rate = Math.max(0, num(c.roomRate));
    const limit = Math.max(0, num(c.roomLimit));
    const roomBill = rate * days;
    const roomPayable = (limit > 0 ? Math.min(rate, limit) : rate) * days;
    const roomExcess = roomBill - roomPayable;
    const ratio = (c.proportionate && limit > 0 && rate > limit) ? limit / rate : 1;
    const other = Math.max(0, num(c.otherCharges));
    const otherPayable = Math.round(other * ratio);
    const otherCut = other - otherPayable;
    const consumables = Math.max(0, num(c.consumables));
    const admissible = roomPayable + otherPayable;
    const copay = Math.round(admissible * Math.min(100, Math.max(0, num(c.copayPct))) / 100);
    const afterCopay = admissible - copay;
    const sum = Math.max(0, num(c.sumInsured));
    const overLimit = Math.max(0, afterCopay - sum);
    const insurerPays = afterCopay - overLimit;
    const total = roomBill + other + consumables;
    const youPay = total - insurerPays;
    return { total, roomBill, roomExcess, otherCut, consumables, copay, overLimit, insurerPays, youPay, ratio };
  }

  /* Clock: simulated elapsed ms for a timer {start, speed, end} at time `now`. */
  function elapsed(timer, now) {
    if (!timer || !timer.start) return 0;
    const stop = timer.end || now;
    return Math.max(0, (stop - timer.start) * (timer.speed || 1));
  }

  function clock(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    const p = x => String(x).padStart(2, '0');
    return hh > 0 ? hh + ':' + p(mm) + ':' + p(ss) : p(mm) + ':' + p(ss);
  }

  /* Rough yes/no reading of a free answer in English, Hindi or Marathi. */
  function guessYesNo(text) {
    const s = ' ' + String(text || '').toLowerCase().replace(/[.,!?।]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    if (s.trim() === '') return 'unclear';
    const no = [' no ', ' nope ', ' not ', ' never ', ' none ', ' nahi ', ' nahin ', ' nahee ', ' नहीं ', ' नही ', ' नाही ', ' ना ', ' कभी नहीं ', ' कधीच नाही '];
    const yes = [' yes ', ' yeah ', ' yep ', ' haan ', ' han ', ' ha ', ' ho ', ' hoy ', ' ji ', ' हाँ ', ' हां ', ' जी ', ' होय ', ' हो '];
    const hasNo = no.some(w => s.includes(w));
    const hasYes = yes.some(w => s.includes(w));
    if (hasNo && !hasYes) return 'no';
    if (hasYes && !hasNo) return 'yes';
    return 'unclear';
  }

  /* ---------- Reading a policy and a hospital estimate from plain text (no AI) ---------- */
  const AMT = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d+)?)/gi;
  function lastAmount(line) {
    let m, last = null; AMT.lastIndex = 0;
    while ((m = AMT.exec(line))) last = m[1];
    if (last == null) { const t = line.match(/([\d,]{3,}(?:\.\d+)?)\s*(?:\/-)?\s*$/); if (t) last = t[1]; }
    return last == null ? 0 : num(last);
  }
  const lines = text => String(text || '').replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
  const cut = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n || 200);

  function parsePolicy(text) {
    const L = lines(text), all = L.join('\n');
    const out = { insurer: '', policyNo: '', sumInsured: 0, roomLimit: 0, roomLimitPct: 0, copayPct: 0, proportionate: false, consumablesCovered: true, quotes: {} };
    const si = all.match(/sum\s+(?:insured|assured)[^0-9\n]{0,30}([\d,]+(?:\.\d+)?)\s*(lakhs?|lacs?|crores?)?/i);
    if (si) {
      let v = num(si[1]); const u = (si[2] || '').toLowerCase();
      if (/^la/.test(u)) v *= 100000; else if (/^cr/.test(u)) v *= 10000000;
      out.sumInsured = Math.round(v);
      out.quotes.sumInsured = cut(L.find(l => /sum\s+(?:insured|assured)/i.test(l)));
    }
    const room = L.find(l => /room\s*rent|room\s*(?:charges|limit|category)|room,?\s*boarding/i.test(l));
    if (room) {
      out.quotes.room = cut(room);
      if (!/no\s+(?:limit|capping|sub-?limit|cap)\b/i.test(room)) {
        const pc = room.match(/(\d+(?:\.\d+)?)\s*%/);
        if (pc) out.roomLimitPct = num(pc[1]); else out.roomLimit = lastAmount(room);
      }
    }
    const cp = all.match(/co-?pay(?:ment)?[^0-9\n%]{0,60}(\d+(?:\.\d+)?)\s*%/i) || all.match(/(\d+(?:\.\d+)?)\s*%[^\n]{0,30}co-?pay/i);
    if (cp) { out.copayPct = num(cp[1]); out.quotes.copay = cut(L.find(l => /co-?pay/i.test(l))); }
    const pr = L.find(l => /proportionate/i.test(l));
    if (pr) { out.proportionate = true; out.quotes.proportionate = cut(pr); }
    const cons = L.find(l => /consumables?[^\n]{0,90}(?:not\s+payable|not\s+covered|excluded|non[- ]payable)|non[- ]payable\s+items/i.test(l));
    if (cons) { out.consumablesCovered = false; out.quotes.consumables = cut(cons); }
    const ins = all.match(/(?:insurer|insurance company|company)\s*[:\-]\s*([^\n]+)/i);
    if (ins) out.insurer = cut(ins[1], 60);
    else { const l = L.find(x => /insurance\s+(?:co\b|company|ltd|limited)/i.test(x)); if (l) out.insurer = cut(l, 60); }
    const pn = all.match(/policy\s*(?:no|number|#)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-\/]{3,})/i);
    if (pn) out.policyNo = cut(pn[1], 40);
    return out;
  }

  function parseEstimate(text) {
    const L = lines(text), all = L.join('\n');
    const out = { patient: '', hospital: '', roomRate: 0, days: 0, consumables: 0, estTotal: 0, otherCharges: 0, items: [] };
    const pt = all.match(/patient(?:'s)?(?:\s*name)?\s*[:\-]\s*([^\n,]+)/i);
    if (pt) out.patient = cut(pt[1], 60);
    const hp = L.find(l => /hospital|nursing home|medical cent(?:re|er)|clinic/i.test(l) && !/estimate\s*total/i.test(l));
    if (hp) out.hospital = cut(hp.replace(/[:\-]?\s*(?:sample\s+)?(?:cost\s+)?estimate.*$/i, '').replace(/^hospital\s*[:\-]\s*/i, ''), 70);
    const isTotal = l => /\b(?:grand\s+|net\s+|estimate\s+|estimated\s+)?total\b/i.test(l);
    const isRoom = l => /\b(?:room|ward|bed)\b/i.test(l) && !isTotal(l);
    const isCons = l => /consumable/i.test(l);
    let roomBill = 0;
    const roomL = L.find(l => isRoom(l) && /(per\s*day|\/\s*day|a\s*day|x\s*\d+)/i.test(l)) || L.find(isRoom);
    if (roomL) {
      const r = roomL.match(/(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)\s*(?:\/-)?\s*(?:per\s*day|\/\s*day|a\s*day)/i);
      const d = roomL.match(/x\s*(\d+)\s*(?:days?|nights?)?/i) || roomL.match(/(\d+)\s*(?:days?|nights?)/i);
      if (d) out.days = num(d[1]);
      if (r) out.roomRate = num(r[1]);
      const tot = lastAmount(roomL);
      if (!out.roomRate && tot && out.days) out.roomRate = Math.round(tot / out.days);
      if (!out.roomRate && tot) { out.roomRate = tot; }
      roomBill = out.roomRate * (out.days || 1);
    }
    if (!out.days) { const d = all.match(/(?:no\.?\s*of\s*days|length\s*of\s*stay|days?\s*of\s*stay|duration)[^0-9\n]{0,15}(\d+)/i); if (d) out.days = num(d[1]); }
    if (!out.days && out.roomRate) out.days = 1;
    roomBill = out.roomRate * out.days;
    const consL = L.find(isCons);
    if (consL) out.consumables = lastAmount(consL);
    const totals = L.filter(isTotal);
    if (totals.length) out.estTotal = lastAmount(totals[totals.length - 1]);
    let sum = 0;
    for (const l of L) {
      if (isTotal(l) || l === roomL || isCons(l)) continue;
      if (/patient|policy|date|phone|mobile|address|uhid|ipd|bill\s*no|admission/i.test(l) && !/(?:rs\.?|inr|₹)/i.test(l)) continue;
      const a = lastAmount(l);
      const label = cut(l.replace(/(?:rs\.?|inr|₹)\s*[\d,]+(?:\.\d+)?/gi, '').replace(/[\d,]{3,}\s*$/, '').replace(/[:=\-\s]+$/, ''), 60);
      if (a > 0 && label && /[a-z]/i.test(label)) { out.items.push({ label, amount: a }); sum += a; }
    }
    out.items = out.items.slice(0, 14);
    out.otherCharges = out.estTotal > 0 ? Math.max(0, out.estTotal - roomBill - out.consumables) : sum;
    return out;
  }

  return { num, emi, irrMonthly, loanCard, claimEstimate, elapsed, clock, guessYesNo, parsePolicy, parseEstimate };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Logic;
