/* ===== RECEIPTS ===== */
let DL = null;
function rcptTitle(r) { return t({ kyc: 'rcptKyc', loan: 'rcptLoan', disc: 'rcptDisc', clock: 'rcptClock' }[r.type]); }
function rcptLines(r) {
  if (r.type === 'kyc') return kycRows().map(([a, b]) => [t(a), t(b)]).concat([[t('rOffersUse'), r.offers ? t('on') : t('off')]]);
  if (r.type === 'loan') {
    const nm = r.name && r.name.custom ? r.name.custom : L(r.name);
    return [[t('colLender'), nm], [t('inHand'), money(r.c.inHand)], [t('repayTotal'), money(r.c.totalRepay)], [t('costTotal'), money(r.c.totalCost)], [t('quoted'), pct(r.rate) + '%'], [t('apr'), pct(r.c.apr) + '%']].concat(r.check && r.check.n ? [[t('ucEyebrow'), t('ucRcptVal', { n: r.check.n, first: r.check.first || 0 })]] : []);
  }
  if (r.type === 'disc') return DISC_QS.map((Q, i) => { const a = r.answers[i] || { yn: 'no' }; return [L(Q.short), a.yn === 'yes' ? t('ansYes', { x: a.readBack || a.detail }) : t('ansNo')]; });
  if (r.type === 'clock') {
    const st = cl => (!cl ? t('rNotStarted') : cl.outcome === 'ok' ? t('onTime', { d: durText(cl.mins * 60000) }) : cl.outcome === 'late' ? t('rLate') : t('waiting'));
    return [[t('estBill'), money(r.est.total)], [t('insPays'), money(r.est.insurerPays)], [t('youPay'), money(r.est.youPay)], [t('roomPick'), r.room === 'within' ? t('rRoomWithin') : t('rRoomActual')], [t('rApproval'), st(r.c1)], [t('rDischarge'), st(r.c2)]];
  }
  return [];
}
function rcptText(r) {
  return t('appName') + ' · ' + rcptTitle(r) + '\n' + stamp(r.at) + ' · ' + t('rcptRef', { r: r.ref }) + '\n' + t('proto') + '\n\n' +
    rcptLines(r).map(([a, b]) => a + ': ' + b).join('\n');
}
function copyButton(getText) {
  return h('button', { type: 'button', class: 'btn btn-ghost', onclick: ev => {
    const btn = ev.currentTarget;
    try {
      navigator.clipboard.writeText(getText()).then(() => { btn.textContent = ''; btn.append(icon('check'), t('copied')); }, () => toast(t('copyFail')));
    } catch (e) { toast(t('copyFail')); }
  } }, icon('copy'), t('copy'));
}
let confirmClear = false;
function viewReceipts() {
  setCtx('My receipts', [t('rcptSay', null, 'en'), 'Receipts in this prototype stay in this browser tab only.'].concat(S.receipts.map(r => rcptTitle(r) + ' (' + r.ref + '): ' + rcptLines(r).map(([a, b]) => a + ' ' + b).join('; '))).slice(0, 12));
  const v = h('div', { class: 'stack' },
    h('div', { class: 'row' }, backBtn('profile')),
    h('div', { class: 'spread' }, h('h1', null, t('receipts')), h('span', { class: 'pill plain' }, String(S.receipts.length))),
    S.receipts.length ? null : h('section', { class: 'card soft' }, h('p', null, t('rcptEmpty')), h('div', null, h('button', { type: 'button', class: 'btn btn-primary', onclick: () => go('finance') }, t('tabFinance'), icon('chev')))),
    S.receipts.map(r => h('article', { class: 'card rcpt', 'data-type': r.type },
      h('div', { class: 'spread' }, h('h3', null, rcptTitle(r)), h('span', { class: 'pill plain num' }, stamp(r.at))),
      h('p', { class: 'tiny muted' }, t('rcptRef', { r: r.ref })),
      h('div', { class: 'rcpt-lines' }, rcptLines(r).map(([a, b]) => h('div', null, h('span', null, a), h('span', null, b)))),
      h('div', { class: 'row' }, copyButton(() => rcptText(r)),
        DL ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => {
          DL.save({ filename: 'vishwas-' + r.type + '-' + r.ref + '.txt', data: rcptText(r) }).catch(e => { if (e && e.code !== 'declined') toast(t('dlFail')); });
        } }, icon('download'), t('download')) : null))),
    S.receipts.length ? (confirmClear ?
      h('div', { class: 'row' }, h('span', null, t('clearAll') + '?'),
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { S.receipts = []; S.clock.saved = false; confirmClear = false; save(); updateNav(); render(); } }, icon('trash'), t('yes')),
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { confirmClear = false; render(); } }, t('no'))) :
      h('div', null, h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { confirmClear = true; render(); } }, icon('trash'), t('clearAll')))) : null);
  G.say(t('rcptSay'), { key: 'receipts' });
  return v;
}

