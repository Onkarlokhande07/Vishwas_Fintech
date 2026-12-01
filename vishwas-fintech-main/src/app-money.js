/* ===== PAY ===== */
const CONTACTS = [
  { id: 'ravi', n: { en: 'Ravi Kumar', hi: 'रवि कुमार', mr: 'रवी कुमार' } },
  { id: 'neha', n: { en: 'Neha Sharma', hi: 'नेहा शर्मा', mr: 'नेहा शर्मा' } },
  { id: 'anil', n: { en: 'Anil Joshi', hi: 'अनिल जोशी', mr: 'अनिल जोशी' } },
  { id: 'sunita', n: { en: 'Sunita Pawar', hi: 'सुनीता पवार', mr: 'सुनीता पवार' } }
];
const BILLS = [{ id: 'power', k: 'billPower', amt: 1240, due: '5 Dec' }, { id: 'mobile', k: 'billMobile', amt: 299, due: '8 Dec' }];
function viewPay() {
  setCtx('Pay', ['Payments on this screen are simulated with a sample balance of ' + money(S.balance) + '. No real money moves and no UPI PIN is asked.', 'Sample bills: electricity ₹1,240 due 5 Dec, mobile recharge ₹299 due 8 Dec.'].concat(APP_FACTS().slice(4)));
  const err = h('p', { class: 'err', role: 'alert' });
  const amt = h('input', { class: 'input num', id: 'payAmt', type: 'number', inputmode: 'numeric', min: '1', step: '1', placeholder: '500', oninput: () => { err.textContent = ''; } });
  const v = h('div', { class: 'stack' },
    h('div', null, h('h1', null, t('payTitle')), h('p', { class: 'muted' }, t('payNote'))),
    h('section', { class: 'card' },
      h('div', { class: 'spread' }, h('h3', null, t('qSend')), h('span', { class: 'pill plain num' }, t('balance') + ': ' + money(S.balance))),
      h('div', { class: 'field' }, h('span', { class: 'small muted' }, t('sendTo')),
        h('div', { class: 'chips', role: 'group', 'aria-label': t('sendTo') }, CONTACTS.map(c => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(S.payTo === c.id), onclick: () => { S.payTo = c.id; err.textContent = ''; render(); } }, L(c.n))))),
      h('div', { class: 'field' }, h('label', { for: 'payAmt' }, t('amount')), amt),
      err,
      h('div', null, h('button', { type: 'button', class: 'btn btn-primary', onclick: () => {
        const c = CONTACTS.find(x => x.id === S.payTo);
        const a = Math.round(Number(amt.value));
        if (!c) { err.textContent = t('pickContact'); return; }
        if (!(a >= 1) || a > S.balance) { err.textContent = t('badAmount'); return; }
        S.balance -= a;
        S.history.unshift({ k: 'hPaidTo', v: { name: c.n }, amt: -a, d: today() }); S.history = S.history.slice(0, 30);
        S.payTo = null; save();
        toast(t('sentOk', { amt: money(a), name: L(c.n) }));
        render();
      } }, icon('send'), t('sendBtn')))),
    h('section', { class: 'card' }, h('h3', null, t('billsTitle')),
      h('div', { class: 'list' }, BILLS.map(b => h('div', { class: 'list-row' },
        h('div', null, h('div', null, t(b.k)), h('div', { class: 'tiny muted' }, t('billDue', { d: b.due }))),
        h('div', { class: 'row' }, h('span', { class: 'num' }, money(b.amt)),
          S.paidBills[b.id] ? h('span', { class: 'pill ok' }, icon('check'), t('paid')) :
            h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => {
              if (b.amt > S.balance) { toast(t('badAmount')); return; }
              S.paidBills[b.id] = true; S.balance -= b.amt;
              S.history.unshift({ k: 'hBill', v: { bill: { key: b.k } }, amt: -b.amt, d: today() });
              save(); render();
            } }, t('payBill'))))))),
    historyCard());
  G.say(t('paySay'), { key: 'pay' });
  return v;
}

/* ===== LOANS ===== */
function offerName(o) { return o.custom ? (o.lender ? t('yourOffer') + ': ' + o.lender.replace(/\s*\(sample\)\s*$/i, '') : t('yourOffer')) : L(o.lender); }
function calc(o) { return Logic.loanCard(Object.assign({}, o, { includeInsurance: !S.loan.noIns[o.id] })); }
function currentOffer() {
  if (S.loan.sel === 'custom' && S.loan.custom) return S.loan.custom;
  return OFFERS.find(o => o.id === S.loan.sel) || OFFERS[0];
}
function offerFacts(o, c) {
  return offerName(o) + ' (' + (o.custom ? 'read from the user’s own document' : 'sample') + '): loan ' + money(c.P) + ' for ' + c.n + ' months at ' + o.ratePct + '% a year. Processing fee ' + money(c.fee) + ' plus GST ' + money(c.gst) +
    (c.ins ? ', optional loan insurance ' + money(c.ins) : ', no insurance') + '. Money in hand ' + money(c.inHand) + '. EMI ' + money(c.emi) + '. Total paid back ' + money(c.totalRepay) + '. Total cost ' + money(c.totalCost) + '. APR ' + pct(c.apr) + '%. One missed EMI costs about ' + money(c.missOne) + ' extra.';
}
const LOAN_RULES = [
  'APR is the real yearly cost of the loan, counting interest and upfront fees, worked out on the money the borrower actually gets in hand.',
  'The processing fee and GST of 18% on it are cut from the loan amount upfront, so less money reaches the borrower.',
  'Loan insurance is optional; removing it lowers the total cost by its price.',
  'Under RBI digital lending rules there is a cooling-off period of at least 1 day, in which the borrower can exit by repaying the principal and the interest for the days used, without penalty.',
  'Compare loans by total cost, not by interest rate alone.'
];
function viewLoans() {
  setCtx('Loans', OFFERS.map(o => offerFacts(o, calc(o))).concat(LOAN_RULES));
  const v = h('div', { class: 'stack' },
    h('div', { class: 'row' }, backBtn('finance')),
    h('div', null, h('p', { class: 'eyebrow' }, t('m2Name')), h('h1', null, t('loansTitle')), h('p', { class: 'muted' }, t('loansSub', { amt: money(100000), n: 24 }))),
    S.kyc.done ? null : h('section', { class: 'card soft', style: 'padding:12px 16px' }, h('div', { class: 'spread' }, h('span', { class: 'small' }, t('kycNeededLoan')), h('button', { type: 'button', class: 'btn-link', onclick: () => go('kyc') }, t('doKyc')))),
    h('div', { class: 'grid2' }, OFFERS.map(o => {
      const c = calc(o);
      return h('article', { class: 'card offer' },
        h('div', { class: 'o-top' }, h('h3', null, offerName(o)), h('span', { class: 'pill plain' }, t('sampleTag'))),
        h('div', { class: 'o-rate' }, t('rateYear', { r: o.ratePct })),
        h('p', { class: 'num' }, t('emiLabel') + ' ' + t('perMonth', { amt: money(c.emi) })),
        h('p', { class: 'small muted' }, t('feeLine', { f: o.feePct }) + ' · ' + (o.insurance ? t('insLine', { amt: money(o.insurance) }) : t('noInsLine'))),
        h('div', null, h('button', { type: 'button', class: 'btn btn-primary', onclick: () => { S.loan.sel = o.id; go('truth'); } }, t('seeCost'), icon('chev'))));
    })),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => go('compare') }, t('compareAll'))),
    h('section', { class: 'card soft' }, h('h3', null, t('ownDocTitle')), h('p', null, t('ownDocBody')),
      h('div', null, h('button', { type: 'button', class: 'btn btn-primary', onclick: () => go('loan-doc') }, icon('doc'), t('ownDocBtn')))));
  G.say(t('loansSay'), { key: 'loans' });
  return v;
}
function big(label, value, sub, hl, id) { return h('div', { class: 'big' + (hl ? ' hl' : ''), id: id || null }, h('b', null, label), h('strong', { class: 'num' }, value), sub ? h('span', { class: 'sub' }, sub) : null); }
function viewTruth() {
  const o = currentOffer();
  const c = calc(o);
  S.loan.visited = true;
  const name = offerName(o);
  setCtx('Loan Truth Card', [offerFacts(o, c)].concat(LOAN_RULES, [
    'Quick check on this card: ' + checkQs(o, c).length + ' short questions about the money in hand, the total paid back and the cooling-off period. It checks whether the card was clear, not the user. A wrong answer gets that part explained again.',
    '"Continue with this offer" opens only after the quick check. It is a sample step: no loan is applied for.']));
  const insRow = c.ins || S.loan.noIns[o.id] ? h('tr', null,
    h('td', null, t('loanIns'), h('br'), h('button', { type: 'button', class: 'btn-link', onclick: () => { S.loan.noIns[o.id] = !S.loan.noIns[o.id]; save(); render(); } }, S.loan.noIns[o.id] ? t('addIns') : t('removeIns'))),
    h('td', { class: 'num' }, money(c.ins))) : null;
  const maxPct = Math.max(c.apr, o.ratePct) * 1.15 || 1;
  const savedAlready = !!findLoanReceipt(o, c);
  const v = h('div', { class: 'stack' },
    h('div', { class: 'row' }, backBtn('loans')),
    h('div', null, h('p', { class: 'eyebrow' }, t('m2Name')), h('h1', null, t('truthOf', { lender: name }))),
    h('section', { class: 'card raised' },
      h('div', { class: 'big3' },
        big(t('inHand'), money(c.inHand), t('notAmount', { amt: money(c.P) }), false, 'bigHand'),
        big(t('repayTotal'), money(c.totalRepay), t('emiRow', { emi: money(c.emi), n: c.n }), false, 'bigRepay'),
        big(t('costTotal'), money(c.totalCost), null, true)),
      h('h3', null, t('breakdown')),
      h('div', { class: 'table-wrap' }, h('table', null, h('tbody', null,
        h('tr', null, h('td', null, t('interest')), h('td', { class: 'num' }, money(c.interest))),
        h('tr', null, h('td', null, t('procFee') + (o.feePct ? ' (' + o.feePct + '%)' : '')), h('td', { class: 'num' }, money(c.fee))),
        h('tr', null, h('td', null, t('gstFee') + ' (' + (o.gstPct == null ? 18 : o.gstPct) + '%)'), h('td', { class: 'num' }, money(c.gst))),
        insRow,
        h('tr', null, h('td', null, h('b', null, t('costTotal'))), h('td', { class: 'num' }, h('b', null, money(c.totalCost))))))),
      h('div', { class: 'bars', role: 'img', 'aria-label': t('quoted') + ' ' + pct(o.ratePct) + '%, ' + t('apr') + ' ' + pct(c.apr) + '%' },
        h('div', { class: 'bar' }, h('span', null, t('quoted')), h('span', { class: 'track' }, h('i', { style: 'width:' + (o.ratePct / maxPct * 100).toFixed(1) + '%' })), h('b', { class: 'num' }, pct(o.ratePct) + '%')),
        h('div', { class: 'bar' }, h('span', null, t('apr')), h('span', { class: 'track hot' }, h('i', { style: 'width:' + (c.apr / maxPct * 100).toFixed(1) + '%' })), h('b', { class: 'num' }, pct(c.apr) + '%'))),
      h('p', { class: 'small muted' }, t('aprNote')),
      h('p', { class: 'tiny muted' }, t('truthSource'))),
    h('div', { class: 'grid2' },
      h('section', { class: 'card warn' }, h('h3', null, t('missTitle')), h('p', null, t('missBody', { amt: money(c.missOne), late: money(o.lateFee || 0), p: o.penalPctMonthly || 0 }))),
      h('section', { class: 'card okc', id: 'coolCard' }, h('h3', null, t('coolTitle')), h('p', null, t('coolBody')))),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { G.say(truthLine(o, c), { key: 'truth-read-' + Date.now(), speak: true }); } }, icon('speaker'), t('readAloud')),
      savedAlready ? h('span', { class: 'pill ok' }, icon('check'), t('saved')) :
        h('button', { type: 'button', class: 'btn btn-primary', onclick: () => {
          addReceipt(loanReceipt(o, c));
          render();
        } }, icon('receipt'), t('saveReceipt')),
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => go('compare') }, t('compareAll'))),
    checkCard(o, c));
  G.say(truthLine(o, c), { key: 'truth-' + o.id + '-' + c.totalCost, speak: true });
  return v;
}
function truthLine(o, c) {
  return t('truthSay', { lender: offerName(o), inHand: money(c.inHand), amt: money(c.P), repay: money(c.totalRepay), cost: money(c.totalCost), apr: pct(c.apr), rate: pct(o.ratePct) });
}

/* ===== understanding check: did the card explain the loan? =====
   The questions and their right answers come from the same numbers as the card.
   A wrong answer gets that part explained again; "Continue" opens only after every answer is right. */
function findLoanReceipt(o, c) { return S.receipts.find(r => r.type === 'loan' && r.oid === o.id && r.c.totalCost === c.totalCost); }
function loanReceipt(o, c) {
  const r = { type: 'loan', oid: o.id, name: o.custom ? { custom: offerName(o) } : o.lender, rate: o.ratePct, c: { inHand: c.inHand, totalRepay: c.totalRepay, totalCost: c.totalCost, apr: c.apr, emi: c.emi, n: c.n, P: c.P } };
  const ck = peekCheck(o, c);
  if (ck.phase === 'done') r.check = { n: checkQs(o, c).length, first: ck.first };
  return r;
}
function checkSig(o, c) { return [o.id, c.P, c.inHand, c.totalRepay].join(':'); }
function freshCheck() { return { phase: 'intro', i: 0, tries: 0, wrong: null, ok: false, res: {}, first: 0, cont: false, at: Date.now() }; }
function peekCheck(o, c) { const all = S.loan.checks; return (all && all[checkSig(o, c)]) || freshCheck(); }
function ownCheck(o, c) {
  if (!S.loan.checks || typeof S.loan.checks !== 'object' || Array.isArray(S.loan.checks)) S.loan.checks = {};
  const all = S.loan.checks, sig = checkSig(o, c);
  if (!all[sig]) {
    all[sig] = freshCheck();
    const keys = Object.keys(all).sort((a, b) => (all[a].at || 0) - (all[b].at || 0));
    keys.slice(0, Math.max(0, keys.length - 8)).forEach(k => { delete all[k]; });
  }
  return all[sig];
}
function checkQs(o, c) {
  const uniq = a => a.filter((x, i) => a.indexOf(x) === i);
  const v = { amt: money(c.P), hand: money(c.inHand), up: money(c.upfront), repay: money(c.totalRepay), emi: money(c.emi), n: c.n, int: money(c.interest) };
  const amounts = a => uniq(a).map(x => ({ v: x, label: money(x), num: true }));
  const qs = [];
  /* with no upfront charges the full amount arrives, so there is nothing to ask */
  if (c.inHand < c.P) qs.push({ id: 'hand', q: t('ucQ1', v), opts: amounts([c.inHand, c.P, c.totalRepay]), right: c.inHand, why: t('ucWhy1', v), ok: t('ucOk1', v), ask: t('ucAsk1', v), fact: t('inHand') + ': ' + v.hand, focus: 'bigHand' });
  qs.push({ id: 'repay', q: t('ucQ2', v), opts: amounts([c.P, c.totalRepay, c.totalCost]), right: c.totalRepay, why: t('ucWhy2', v), ok: t('ucOk2', v), ask: t('ucAsk2', v), fact: t('repayTotal') + ': ' + v.repay, focus: 'bigRepay' });
  qs.push({ id: 'cool', q: t('ucQ3'), opts: [{ v: 'no', label: t('ucC1') }, { v: 'penalty', label: t('ucC2') }, { v: 'yes', label: t('ucC3') }], right: 'yes', why: t('ucWhy3'), ok: t('ucOk3'), ask: t('ucAsk3'), fact: t('ucFact3'), focus: 'coolCard' });
  return qs;
}
function flashOn(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  try { el.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' }); } catch (e) { el.scrollIntoView(); }
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  setTimeout(() => { el.classList.remove('flash'); }, 2600);
}
function checkFocus(sel) {
  const el = $(sel);
  if (!el) return;
  try { el.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
  try { $('#ucCard').scrollIntoView({ block: 'nearest' }); } catch (e) { /* older browsers */ }
}
function checkSay(text) { G.say(text, { key: 'uc-' + Date.now(), speak: true, force: true, screen: false }); }
function checkCard(o, c) {
  const qs = checkQs(o, c), n = qs.length;
  const ck = peekCheck(o, c);
  const locked = () => h('div', { class: 'row uc-gate' },
    h('button', { type: 'button', class: 'btn btn-ghost', id: 'ucContinue', disabled: true }, icon('lock'), t('ucContinue')),
    h('span', { class: 'small muted' }, t('ucLocked')));
  const begin = () => {
    if (S.loan.checks) delete S.loan.checks[checkSig(o, c)];
    const k = ownCheck(o, c);
    k.phase = 'q';
    save(); render(); checkFocus('#ucQ'); checkSay(qs[0].q);
  };

  if (ck.phase === 'intro') {
    return h('section', { class: 'card soft uc', id: 'ucCard' },
      h('div', null, h('p', { class: 'eyebrow' }, t('ucEyebrow')), h('h2', null, t('ucTitle'))),
      h('p', null, t('ucIntro', { n, guide: gname() })),
      h('div', null, h('button', { type: 'button', class: 'btn btn-primary', id: 'ucStart', onclick: begin }, t('ucStart'), icon('chev'))),
      locked());
  }

  if (ck.phase === 'done') {
    return h('section', { class: 'card okc uc', id: 'ucCard' },
      h('div', { class: 'spread' },
        h('div', null, h('p', { class: 'eyebrow' }, t('ucEyebrow')), h('h2', { id: 'ucDone', tabindex: '-1' }, t('ucDoneTitle'))),
        h('span', { class: 'pill ok' }, icon('check'), t('ucScore', { n }))),
      h('p', null, t('ucDoneBody', { n, first: ck.first })),
      h('ul', { class: 'uc-facts' }, qs.map(q => h('li', null, icon('check'), h('span', null, q.fact)))),
      ck.cont ? result('info', t('ucContNote')) : null,
      h('div', { class: 'row' },
        ck.cont ? null : h('button', { type: 'button', class: 'btn btn-primary', id: 'ucContinue', onclick: () => {
          const k = ownCheck(o, c);
          k.cont = true;
          if (findLoanReceipt(o, c)) save(); else addReceipt(loanReceipt(o, c));
          render(); checkFocus('#ucDone'); checkSay(t('ucContNote'));
        } }, t('ucContinue'), icon('chev')),
        h('button', { type: 'button', class: 'btn-link', id: 'ucRedo', onclick: begin }, t('ucRedo'))));
  }

  const i = Math.min(ck.i, n - 1), q = qs[i];
  const pick = op => {
    const k = ownCheck(o, c);
    if (k.ok) return;
    k.tries += 1;
    if (op.v === q.right) { k.ok = true; k.wrong = null; k.res[q.id] = k.tries; } else k.wrong = op.v;
    save(); render();
    if (k.ok) { checkFocus('#ucNext'); checkSay(q.ok); }
    else { checkFocus('#ucCard .uc-opt.no'); checkSay(t('ucNo') + ' ' + q.why + ' ' + t('ucTry')); }
  };
  const next = () => {
    const k = ownCheck(o, c);
    k.i = i + 1; k.tries = 0; k.ok = false; k.wrong = null;
    if (k.i >= n) {
      k.phase = 'done';
      k.first = qs.filter(x => k.res[x.id] === 1).length;
      const r = findLoanReceipt(o, c);
      if (r) r.check = { n, first: k.first };
      save(); render(); checkFocus('#ucDone'); checkSay(t('ucDoneSay', { n }));
    } else { save(); render(); checkFocus('#ucQ'); checkSay(qs[k.i].q); }
  };
  const again = ck.wrong != null && !ck.ok ? h('div', { class: 'result soft', role: 'status', id: 'ucWhy' }, icon('info'),
    h('div', { class: 'uc-why' }, h('b', null, t('ucNo')), h('span', null, q.why),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn-link', id: 'ucShow', onclick: () => flashOn(q.focus) }, t('ucShow')),
        AI.state === 'on' ? h('button', { type: 'button', class: 'btn-link', id: 'ucAnother', onclick: () => ask(q.ask) }, t('ucAnother')) : null))) : null;
  return h('section', { class: 'card raised uc', id: 'ucCard' },
    h('div', { class: 'spread' }, h('p', { class: 'eyebrow' }, t('ucEyebrow')), h('span', { class: 'pill plain' }, t('ucStep', { i: i + 1, n }))),
    h('div', { class: 'uc-steps', 'aria-hidden': 'true' }, qs.map((x, j) => h('i', { class: j < i || (j === i && ck.ok) ? 'done' : j === i ? 'on' : null }))),
    h('h2', { class: 'uc-q', id: 'ucQ', tabindex: '-1' }, q.q),
    h('div', { class: 'uc-opts', role: 'group', 'aria-labelledby': 'ucQ' }, q.opts.map(op => {
      const state = ck.ok && op.v === q.right ? 'yes' : !ck.ok && ck.wrong === op.v ? 'no' : '';
      return h('button', { type: 'button', class: 'uc-opt' + (state ? ' ' + state : ''), disabled: ck.ok && state !== 'yes', 'aria-disabled': ck.ok && state === 'yes' ? 'true' : null, onclick: () => pick(op) },
        state ? icon(state === 'yes' ? 'check' : 'x') : null, h('span', { class: op.num ? 'num' : null }, op.label));
    })),
    again,
    ck.ok ? result('good', q.ok) : null,
    ck.ok ? h('div', null, h('button', { type: 'button', class: 'btn btn-primary', id: 'ucNext', onclick: next }, i + 1 < n ? t('ucNext') : t('ucFinish'), icon('chev'))) : null,
    locked());
}
function viewCompare() {
  const rows = OFFERS.map(o => ({ o, c: calc(o) }));
  const cheap = rows.reduce((a, b) => (b.c.totalCost < a.c.totalCost ? b : a));
  const low = rows.reduce((a, b) => (b.o.ratePct < a.o.ratePct ? b : a));
  const diff = low.c.totalCost - cheap.c.totalCost;
  const line = cheap !== low ? t('compareSay', { low: offerName(low.o), cheap: offerName(cheap.o), diff: money(diff) }) : t('compareSaySame', { cheap: offerName(cheap.o) });
  setCtx('Compare loan offers', rows.map(r => offerFacts(r.o, r.c)).concat([line], LOAN_RULES));
  const v = h('div', { class: 'stack' },
    h('div', { class: 'row' }, backBtn('loans')),
    h('div', null, h('p', { class: 'eyebrow' }, t('m2Name')), h('h1', null, t('compareTitle'))),
    h('div', { class: 'table-wrap' }, h('table', null,
      h('thead', null, h('tr', null, h('th', null, t('colLender')), h('th', { class: 'num' }, t('colRate')), h('th', { class: 'num' }, t('colUpfront')), h('th', { class: 'num' }, t('colHand')), h('th', { class: 'num' }, t('colCost')), h('th', { class: 'num' }, t('colApr')))),
      h('tbody', null, rows.map(r => h('tr', { class: r === cheap ? 'best' : null },
        h('td', null, h('b', null, offerName(r.o)), r === cheap ? [h('br'), h('span', { class: 'pill ok' }, icon('check'), t('cheapest'))] : null, r === low && r !== cheap ? [h('br'), h('span', { class: 'pill gold' }, t('lowestRate'))] : null),
        h('td', { class: 'num' }, pct(r.o.ratePct) + '%'),
        h('td', { class: 'num' }, money(r.c.upfront)),
        h('td', { class: 'num' }, money(r.c.inHand)),
        h('td', { class: 'num' }, h('b', null, money(r.c.totalCost))),
        h('td', { class: 'num' }, pct(r.c.apr) + '%')))))),
    cheap !== low ? h('section', { class: 'card gold' }, h('p', { style: 'font-size:19px' }, t('insight', { low: offerName(low.o), cheap: offerName(cheap.o), diff: money(diff) }))) : null,
    h('div', { class: 'row' }, rows.map(r => h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { S.loan.sel = r.o.id; go('truth'); } }, t('seeCost') + ' · ' + offerName(r.o)))));
  G.say(line, { key: 'compare-' + cheap.o.id + '-' + diff, speak: true });
  return v;
}

/* own loan document */
let docFile = null;
const num0 = s => (s ? parseFloat(String(s).replace(/,/g, '')) || 0 : 0);
function parseLoanText(text) {
  const s = String(text).replace(/₹/g, 'Rs ');
  const m = re => { const x = s.match(re); return x ? x[1] : null; };
  const line = re => (s.match(re) || [''])[0];
  const amount = num0(m(/loan amount[^0-9\n]{0,25}([\d,]+(?:\.\d+)?)/i) || m(/amount[^0-9\n]{0,25}([\d,]{4,})/i));
  const ratePct = num0(m(/(?:rate of interest|interest rate|interest)[^0-9\n]{0,25}(\d+(?:\.\d+)?)\s*%/i));
  let months = num0(m(/(\d+)\s*months/i));
  if (!months) { const y = num0(m(/(\d+(?:\.\d+)?)\s*years?/i)); if (y) months = Math.round(y * 12); }
  const feeL = line(/processing fee[^\n]*/i);
  const feePct = num0((feeL.match(/(\d+(?:\.\d+)?)\s*%/) || [])[1]);
  const feeFlat = feePct ? 0 : num0((feeL.match(/rs\.?\s*([\d,]+)/i) || [])[1]);
  const insurance = num0((line(/[^\n]*insurance[^\n]*/i).match(/rs\.?\s*([\d,]+)/i) || [])[1]);
  const lateFee = num0((line(/[^\n]*\blate\b[^\n]*/i).match(/rs\.?\s*([\d,]+)/i) || [])[1]);
  const penalPctMonthly = num0((line(/penal[^\n]*/i).match(/(\d+(?:\.\d+)?)\s*%/) || [])[1]);
  const lender = ((s.match(/lender\s*:\s*([^\n]+)/i) || [])[1] || '').trim().slice(0, 40);
  return { lender, amount, ratePct, months, feePct, feeFlat, insurance, lateFee, penalPctMonthly };
}
function loanPrompt(text) {
  return 'Read this loan offer' + (text ? '' : ' in the attached photo') + ' and pull out its numbers. Reply with only a JSON object with these keys:\n' +
    '{"lender": string, "amount": number, "ratePct": number, "months": number, "feePct": number, "feeFlat": number, "insurance": number, "lateFee": number, "penalPctMonthly": number}\n' +
    'amount is the loan amount in rupees. ratePct is the yearly interest rate in percent. months is the tenure in months (convert years to months). feePct is the processing fee as a percent of the loan, or 0 if the fee is a fixed amount. feeFlat is a fixed processing fee in rupees, or 0. insurance is any insurance or other upfront charge in rupees. lateFee is the fee for one missed instalment in rupees. penalPctMonthly is the penal charge in percent per month. Use 0 for anything the document does not state, and "" for an unknown lender. Do not work out the EMI or any totals.' +
    (text ? '\n\nDocument:\n"""\n' + text.slice(0, 6000) + '\n"""' : '');
}
function cleanLoan(r) {
  if (!r || typeof r !== 'object') return null;
  const f = {};
  ['amount', 'ratePct', 'months', 'feePct', 'feeFlat', 'insurance', 'lateFee', 'penalPctMonthly'].forEach(k => { const n = Number(r[k]); f[k] = Number.isFinite(n) && n >= 0 ? n : 0; });
  f.lender = typeof r.lender === 'string' ? r.lender.slice(0, 40) : '';
  return f.amount > 0 && f.ratePct > 0 && f.months > 0 ? f : null;
}
const LOAN_FIELDS = [['amount', 'fAmount'], ['ratePct', 'fRate'], ['months', 'fMonths'], ['feePct', 'fFeePct'], ['feeFlat', 'fFeeFlat'], ['insurance', 'fIns'], ['lateFee', 'fLate'], ['penalPctMonthly', 'fPenal']];
function viewLoanDoc() {
  const d = S.loan.doc;
  setCtx('Read my own loan offer', ['The user pastes the text of a loan offer or uploads a photo of it.', 'The AI reads the numbers (amount, rate, months, fees, insurance, late fee, penal charge); the user checks and corrects them; code then works out the EMI, total cost and APR.', 'In this prototype, use the sample offer letter or a document without personal ID numbers.'].concat(LOAN_RULES));
  const ta = h('textarea', { class: 'input', id: 'docText', placeholder: t('docPh'), 'aria-label': t('docPh'), value: d.text || '' });
  const err = h('p', { class: 'err', role: 'alert' });
  const fileName = h('span', { class: 'pill plain', hidden: !docFile }, docFile ? t('photoPicked', { name: docFile.name.slice(0, 30) }) : '');
  const fileIn = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'sr-only', id: 'docPhoto', onchange: e => { docFile = e.target.files && e.target.files[0] ? e.target.files[0] : null; render(); } });
  const readB = h('button', { type: 'button', class: 'btn btn-primary', onclick: async () => {
    err.textContent = '';
    const text = ta.value.trim(); d.text = text;
    if (!text && !docFile) { err.textContent = t('docEmpty'); return; }
    if (!text && docFile && AI.state !== 'on') { err.textContent = t('photoNeedsAi'); return; }
    readB.disabled = true; readB.textContent = t('reading');
    let fields = null, by = null;
    if (AI.state === 'on') {
      try {
        const res = docFile && !text ? await AI.json(loanPrompt(null), { images: [docFile] }) : await AI.json(loanPrompt(text), { modelTier: 'quick' });
        fields = cleanLoan(res); if (fields) by = 'ai';
      } catch (e) { fields = null; }
    }
    if (!fields && text) { const r = parseLoanText(text); fields = r; by = r.amount && r.ratePct && r.months ? 'rules' : 'fail'; }
    if (!fields) { fields = { lender: '', amount: 0, ratePct: 0, months: 0, feePct: 0, feeFlat: 0, insurance: 0, lateFee: 0, penalPctMonthly: 0 }; by = 'fail'; }
    d.fields = fields; d.by = by; save(); render();
  } }, icon('eye'), t('readAi'));
  const fieldsCard = d.fields ? (() => {
    const ferr = h('p', { class: 'err', role: 'alert' });
    const inputs = {};
    const grid = h('div', { class: 'grid2' }, LOAN_FIELDS.map(([k, lk]) => {
      inputs[k] = h('input', { class: 'input num', id: 'lf-' + k, type: 'number', inputmode: 'decimal', min: '0', step: 'any', value: String(d.fields[k] || 0) });
      return h('div', { class: 'field' }, h('label', { for: 'lf-' + k }, t(lk)), inputs[k]);
    }));
    return h('section', { class: 'card raised' },
      result(d.by === 'ai' ? 'info' : d.by === 'rules' ? 'info' : 'bad', d.by === 'ai' ? t('readByAi') : d.by === 'rules' ? t('readByRules') : t('readFailed')),
      grid, ferr,
      h('div', null, h('button', { type: 'button', class: 'btn btn-primary', id: 'makeCard', onclick: () => {
        const f = {}; LOAN_FIELDS.forEach(([k]) => { f[k] = Math.max(0, Number(inputs[k].value) || 0); });
        if (!(f.amount > 0 && f.ratePct > 0 && f.months > 0)) { ferr.textContent = t('needFields'); return; }
        S.loan.custom = Object.assign({ id: 'custom', custom: true, lender: (d.fields.lender || '').slice(0, 40), gstPct: 18 }, f);
        S.loan.noIns.custom = false;
        S.loan.sel = 'custom'; save(); go('truth');
      } }, t('makeCard'), icon('chev'))),
      h('p', { class: 'tiny muted' }, t('codeNote')));
  })() : null;
  const v = h('div', { class: 'stack' },
    h('div', { class: 'row' }, backBtn('loans')),
    h('div', null, h('p', { class: 'eyebrow' }, t('m2Name')), h('h1', null, t('docTitle')), h('p', { class: 'muted' }, t('docBody'))),
    h('section', { class: 'card' }, ta,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { ta.value = DOCS.loanA; d.text = DOCS.loanA; err.textContent = ''; } }, icon('doc'), t('useSampleDoc')),
        h('label', { class: 'btn btn-ghost', for: 'docPhoto' }, icon('upload'), t('uploadPhoto')), fileIn, fileName),
      err,
      h('div', null, readB)),
    fieldsCard);
  G.say(t('docSay'), { key: 'loan-doc' });
  return v;
}

/* ===== KYC: Trust Guide ===== */
function viewKyc() {
  if (S.kyc.done) return kycDone();
  const k = S.kyc, i = Math.min(k.step, KYC_STEPS.length - 1), st = KYC_STEPS[i], n = KYC_STEPS.length;
  setCtx('Trust Guide KYC, step ' + (i + 1) + ' of ' + n + ': ' + L(st.title, null, 'en'),
    ['What we ask: ' + L(st.ask, null, 'en'), 'Why we ask: ' + L(st.why, null, 'en'), 'Who sees it: ' + L(st.who, null, 'en'), 'What happens next: ' + L(st.next, null, 'en'), L(st.helpQ, null, 'en') + ' ' + L(st.helpA, null, 'en'),
      'Mutual fund KYC statuses: Validated means all good; Registered means current investments continue but a new fund house needs KYC again with Aadhaar; On Hold stops all mutual fund transactions, often because the mobile or email could not be verified.',
      t('neverShare', null, 'en')],
    { why: () => L(st.why), who: () => L(st.who) });
  const err = h('p', { class: 'err', role: 'alert' });
  const done = { mobile: k.otpSent, pan: true, aadhaar: k.aadhaarOk, photo: k.photo === 'good', bank: k.bankOk }[st.id];
  const v = h('div', { class: 'stack' },
    h('div', { class: 'row' }, backBtn('profile')),
    h('div', null, h('p', { class: 'eyebrow' }, t('kycTitle')), h('h1', null, L(st.title))),
    h('div', { class: 'spread' },
      h('span', { class: 'small muted' }, t('stepOf', { i: i + 1, n }) + ' · ' + t('minsLeft', { m: st.mins })),
      h('span', { class: 'nomoney' }, icon('check'), t('noMoneyStep'))),
    h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(n), 'aria-valuenow': String(i), 'aria-label': t('stepOf', { i: i + 1, n }) }, h('i', { style: 'width:' + ((i + 0.5) / n * 100).toFixed(0) + '%' })),
    h('section', { class: 'card raised' },
      h('div', { class: 'facts' },
        fact('doc', t('whatAsk'), L(st.ask)),
        fact('info', t('whyAsk'), L(st.why)),
        fact('eye', t('whoSees'), L(st.who)),
        fact('arrow', t('whatNext'), L(st.next))),
      kycAction(st, k),
      h('details', { class: 'helpbox' }, h('summary', null, L(st.helpQ)), h('p', null, L(st.helpA)))),
    err,
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn btn-primary', id: 'kycNext', 'aria-disabled': String(!done), onclick: () => {
        if (!done) { err.textContent = t('stepNotDone'); return; }
        k.step += 1;
        if (k.step >= n) {
          k.done = true;
          addReceipt({ type: 'kyc', offers: k.offers });
        }
        save(); render();
      } }, t('cont'), icon('chev')),
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { save(); toast(t('pausedNote')); go('profile'); } }, t('pauseLater'))));
  G.say(L(st.say), { key: 'kyc-' + i, speak: true });
  return v;
}
function roField(label, value) { return h('div', { class: 'field' }, h('span', { class: 'small muted' }, label), h('div', { class: 'input num', style: 'display:flex;align-items:center' }, value)); }
function kycAction(st, k) {
  if (st.id === 'mobile') {
    return h('div', { class: 'stack', style: 'gap:10px' },
      roField(t('rMobile'), maskedMobile()),
      k.otpSent ? [roField('OTP', '4 8 2 9 1 6'), result('good', t('otpFilled'))] :
        h('div', null, h('button', { type: 'button', class: 'btn btn-gold', onclick: () => { k.otpSent = true; save(); render(); } }, icon('phone'), t('sendOtp'))));
  }
  if (st.id === 'pan') {
    return h('div', { class: 'grid2' }, roField('PAN', 'ABCDE1234F (' + t('sampleTag') + ')'), roField(t('dName'), upperName()));
  }
  if (st.id === 'aadhaar') {
    const li = (ok, txt) => h('li', null, icon(ok ? 'check' : 'x', ok ? 'yes-i' : 'no-i'), txt);
    return h('div', { class: 'stack', style: 'gap:10px' },
      roField('Aadhaar', 'XXXX XXXX 4821 (' + t('sampleTag') + ')'),
      h('div', { class: 'share-grid' },
        h('div', { class: 'card okc', style: 'padding:12px' }, h('b', null, t('sharedList')), h('ul', null, li(true, t('dName')), li(true, t('dDob')), li(true, t('dAddr')), li(true, t('dPhoto')))),
        h('div', { class: 'card', style: 'padding:12px;background:var(--bad-tint);border-color:transparent' }, h('b', null, t('notShared')), h('ul', null, li(false, t('dFullNo')), li(false, t('dBio'))))),
      k.aadhaarOk ? result('good', t('digiOk')) :
        h('div', null, h('button', { type: 'button', class: 'btn btn-gold', onclick: () => { k.aadhaarOk = true; save(); render(); } }, icon('lock'), t('allowDigi'))));
  }
  if (st.id === 'photo') {
    const cv = h('canvas', { width: '96', height: '96', 'aria-hidden': 'true' });
    setTimeout(() => paintPreview(cv), 0);
    const fileIn = h('input', { type: 'file', accept: 'image/*', capture: 'user', class: 'sr-only', id: 'selfieIn', onchange: e => { const f = e.target.files && e.target.files[0]; if (f) checkOwnPhoto(f); } });
    const msg = k.photo === 'good' ? result('good', t('phGood')) : k.photo === 'dark' ? result('bad', t('phDark')) : k.photo === 'bright' ? result('bad', t('phBright')) : k.photo === 'blur' ? result('bad', t('phBlur')) : k.photo === 'badfile' ? result('bad', t('phBad')) : null;
    return h('div', { class: 'stack', style: 'gap:10px' },
      h('div', { class: 'photo-row' }, cv,
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn btn-gold', onclick: () => { k.photoTries = (k.photoTries || 0) + 1; lastPhoto = sampleFace(k.photoTries === 1 ? 'dark' : 'good'); k.photo = verdict(analyze(lastPhoto)); save(); render(); } }, icon('camera'), t('trySample')),
          h('label', { class: 'btn btn-ghost', for: 'selfieIn' }, icon('upload'), t('useOwn')), fileIn)),
      msg,
      h('p', { class: 'tiny muted' }, t('phLocal')));
  }
  if (st.id === 'bank') {
    const state = k.bankOk ? 'ok' : k.bankBusy ? 'busy' : 'idle';
    return h('div', { class: 'stack', style: 'gap:10px' },
      h('div', { class: 'grid2' }, roField(t('rBank'), 'XXXXXX7310 (' + t('sampleTag') + ')'), roField('IFSC', 'SAMP0001234')),
      h('div', { class: 'nomoney' }, icon('check'), L(st.noMoney)),
      state === 'ok' ? result('good', t('bankOk', { name: upperName() })) : state === 'busy' ? result('info', t('bankSending')) :
        h('div', null, h('button', { type: 'button', class: 'btn btn-gold', onclick: () => {
          k.bankBusy = true; render();
          setTimeout(() => { k.bankBusy = false; k.bankOk = true; save(); if (route() === 'kyc') render(); }, 1300);
        } }, icon('bank'), t('bankCheck'))));
  }
  return null;
}
/* photo check: light and sharpness only, on the device */
let lastPhoto = null;
function sampleFace(kind) {
  const W = 96, cv = document.createElement('canvas'); cv.width = W; cv.height = W;
  const x = cv.getContext('2d');
  x.fillStyle = '#C9D6CF'; x.fillRect(0, 0, W, W);
  for (let i = 0; i < 140; i++) { x.fillStyle = i % 2 ? '#B7C6BE' : '#DCE5E0'; x.fillRect((i * 37) % W, (i * 53) % W, 2, 2); }
  x.fillStyle = '#1C1714'; x.beginPath(); x.ellipse(48, 44, 28, 32, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#0D6B56'; x.beginPath(); x.ellipse(48, 104, 40, 26, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#C98A5B'; x.beginPath(); x.ellipse(48, 50, 22, 26, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#1C1714'; x.fillRect(26, 28, 44, 9);
  x.fillStyle = '#21160F'; x.fillRect(38, 47, 5, 5); x.fillRect(53, 47, 5, 5);
  x.strokeStyle = '#7B3A2C'; x.lineWidth = 2; x.beginPath(); x.moveTo(41, 63); x.quadraticCurveTo(48, 68, 55, 63); x.stroke();
  if (kind === 'dark') { x.fillStyle = 'rgba(0,0,0,0.8)'; x.fillRect(0, 0, W, W); }
  if (kind === 'blur') {
    const s = document.createElement('canvas'); s.width = 10; s.height = 10;
    s.getContext('2d').drawImage(cv, 0, 0, 10, 10);
    x.imageSmoothingEnabled = true; x.clearRect(0, 0, W, W); x.drawImage(s, 0, 0, W, W);
  }
  return cv;
}
function analyze(src) {
  const W = 96, cv = document.createElement('canvas'); cv.width = W; cv.height = W;
  const x = cv.getContext('2d', { willReadFrequently: true });
  const sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
  const side = Math.min(sw, sh);
  x.drawImage(src, (sw - side) / 2, (sh - side) / 2, side, side, 0, 0, W, W);
  const d = x.getImageData(0, 0, W, W).data;
  const g = new Float32Array(W * W); let sum = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) { const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; g[p] = y; sum += y; }
  const mean = sum / (W * W);
  let ls = 0, lq = 0, c = 0;
  for (let yy = 1; yy < W - 1; yy++) for (let xx = 1; xx < W - 1; xx++) {
    const p = yy * W + xx; const lap = 4 * g[p] - g[p - 1] - g[p + 1] - g[p - W] - g[p + W];
    ls += lap; lq += lap * lap; c++;
  }
  const lm = ls / c;
  return { mean, sharp: lq / c - lm * lm };
}
function verdict(a) { if (a.mean < 55) return 'dark'; if (a.mean > 215) return 'bright'; if (a.sharp < 30) return 'blur'; return 'good'; }
function paintPreview(cv) {
  const x = cv.getContext('2d'); x.clearRect(0, 0, 96, 96);
  if (lastPhoto) {
    const sw = lastPhoto.width || lastPhoto.naturalWidth, sh = lastPhoto.height || lastPhoto.naturalHeight, side = Math.min(sw, sh);
    x.drawImage(lastPhoto, (sw - side) / 2, (sh - side) / 2, side, side, 0, 0, 96, 96);
  }
}
function checkOwnPhoto(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => { lastPhoto = img; S.kyc.photo = verdict(analyze(img)); save(); render(); setTimeout(() => URL.revokeObjectURL(url), 2000); };
  img.onerror = () => { S.kyc.photo = 'badfile'; URL.revokeObjectURL(url); save(); render(); };
  img.src = url;
}
function kycRows() {
  return [['rMobile', 'wVishwas', 'yLogin'], ['rPan', 'wLenderBureau', 'yKyc'], ['rAadhaar', 'wCompany', 'yId'], ['rPhoto', 'wCompany', 'yProof'], ['rBank', 'wBank', 'yMoney']];
}
function kycDone() {
  const k = S.kyc;
  setCtx('Trust Guide KYC receipt', ['KYC is complete. Shared: mobile number with Vishwas (login and alerts); PAN with the lender or fund house and a credit bureau (KYC and credit check); Aadhaar details with the number hidden, and the photo, with the company opening the account (identity, address and proof); bank account with the bank and that company (sending money).', 'KYC records are kept for as long as the law requires.', 'The user can turn off the use of their data for offers at any time with the switch on this screen.', 'Mutual fund KYC statuses: Validated means all good; Registered means current investments continue but a new fund house needs KYC again with Aadhaar; On Hold stops all mutual fund transactions, often because the mobile or email could not be verified.', t('neverShare', null, 'en')]);
  const v = h('div', { class: 'stack' },
    h('div', { class: 'row' }, backBtn('profile')),
    h('div', null, h('p', { class: 'eyebrow' }, t('kycTitle')), h('h1', null, t('kycDoneTitle'))),
    h('section', { class: 'card raised' },
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, t('colWhat')), h('th', null, t('colWho')), h('th', null, t('colWhy')))),
        h('tbody', null, kycRows().map(([a, b, c]) => h('tr', null, h('td', null, h('b', null, t(a))), h('td', null, t(b)), h('td', null, t(c))))))),
      h('p', { class: 'small muted' }, t('keptNote')),
      h('label', { class: 'toggle' }, h('input', { type: 'checkbox', checked: k.offers, onchange: e => {
        k.offers = e.target.checked;
        const r = S.receipts.find(x => x.type === 'kyc'); if (r) r.offers = k.offers;
        save(); render();
      } }), t('offersToggle')),
      result(k.offers ? 'info' : 'good', k.offers ? t('offersOn') : t('offersOff'))),
    h('section', { class: 'card' }, h('h3', null, t('statusTitle')),
      h('div', { class: 'status-list' },
        h('div', null, h('span', { class: 'pill ok' }, t('stValidated')), h('span', null, t('stValidatedBody'))),
        h('div', null, h('span', { class: 'pill gold' }, t('stRegistered')), h('span', null, t('stRegisteredBody'))),
        h('div', null, h('span', { class: 'pill bad' }, t('stHold')), h('span', null, t('stHoldBody'))))),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn btn-primary', onclick: () => go('profile') }, t('kycToProfile')),
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => go('receipts') }, icon('receipt'), t('receipts'))));
  G.say(t('kycDoneSay'), { key: 'kyc-done', speak: true });
  return v;
}

