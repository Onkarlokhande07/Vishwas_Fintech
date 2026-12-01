/* ===== HONEST DISCLOSURE ===== */
function discPrompt(qEn, answer, mode) {
  return 'A customer is answering a health insurance proposal form by voice in a fintech app prototype that uses sample data. Form question (English): "' + qEn + '"\n' +
    'Customer answer (it may be in Hindi, Marathi or English): """' + String(answer).slice(0, 500) + '"""\n' +
    (mode === 'detail' ? 'The customer has already said YES to this question; the answer above gives the details.\n' : '') +
    'Reply with only a JSON object: {"answer": "yes" or "no" or "unclear", "hasDetail": true or false, "entry": "short English form entry, at most 20 words, using only facts the customer said", "readBack": "the same facts in ' + LANGNAME[P.lang] + (P.lang === 'en' ? '' : ' (Devanagari script)') + ' as a short phrase of at most 15 words"}\n' +
    'Never add a diagnosis, a guess or anything the customer did not say. If the answer is no, entry is "No" and readBack is empty.';
}
function viewDisclose() {
  const d = S.disc, n = DISC_QS.length;
  const baseFacts = [t('discIntro', null, 'en'), t('discWhy', null, 'en'), t('discCost', null, 'en'), t('moratorium', null, 'en'), 'Each answer is read back to the customer to confirm, and all answers are saved in a disclosure receipt.', 'In this prototype, use sample answers rather than real health details.'];
  const head = h('div', null, h('p', { class: 'eyebrow' }, t('m3Name')), h('h1', null, t('discTitle')));
  if (d.phase === 'done') return discDone(head);
  if (d.phase === 'intro') {
    setCtx('Health Questions: before buying health insurance', baseFacts);
    const v = h('div', { class: 'stack' }, h('div', { class: 'row' }, backBtn('insurance')), head,
      h('section', { class: 'card raised' },
        h('div', { class: 'spread' }, h('h2', null, t('planName')), h('span', { class: 'pill plain num' }, t('premium', { amt: money(14200) }))),
        h('p', { style: 'font-size:19px' }, t('discIntro')),
        fact('info', t('whyAsk'), t('discWhy')),
        fact('shield', t('whatNext'), t('discCost')),
        h('p', { class: 'tiny muted' }, t('discProto')),
        h('div', null, h('button', { type: 'button', class: 'btn btn-primary', id: 'discStart', onclick: () => { d.phase = 'q'; d.i = 0; d.answers = []; d.pending = null; save(); render(); } }, icon('play'), t('discStart')))));
    G.say(t('discIntro'), { key: 'disc-intro', speak: true });
    return v;
  }
  const i = Math.min(d.i, n - 1), Q = DISC_QS[i];
  setCtx('Health Questions, question ' + (i + 1) + ' of ' + n, ['Current question: ' + L(Q.q, null, 'en'), 'Why it is asked: ' + L(Q.why, null, 'en')].concat(baseFacts), { why: () => L(Q.why) });
  const err = h('p', { class: 'err', role: 'alert', id: 'discErr' });
  const live = h('p', { class: 'muted', id: 'discLive', 'aria-live': 'polite' });
  const progress = h('div', { class: 'spread' }, h('span', { class: 'small muted' }, t('qOf', { i: i + 1, n })),
    h('div', { class: 'progress', style: 'flex:1;max-width:260px' }, h('i', { style: 'width:' + (i / n * 100).toFixed(0) + '%' })));
  let body, line, key;
  if (d.phase === 'q') {
    body = h('section', { class: 'card raised qcard' },
      h('h2', null, L(Q.q)),
      fact('info', t('whyQ'), L(Q.why)),
      h('div', { class: 'yn' },
        h('button', { type: 'button', class: 'btn btn-primary', id: 'ansYes', onclick: () => { d.pending = { yn: 'yes', detail: '', entry: '', readBack: '' }; d.phase = 'detail'; save(); render(); } }, icon('check'), t('yes')),
        h('button', { type: 'button', class: 'btn btn-ghost', id: 'ansNo', onclick: () => { d.pending = { yn: 'no', detail: '', entry: 'No', readBack: '' }; d.phase = 'confirm'; save(); render(); } }, icon('x'), t('no'))),
      Dict.d ? h('div', null, micButton('disc', t('sayAnswer'), live, err, text => handleSpoken(Q, text, err, live))) : null,
      live, err);
    line = L(Q.q); key = 'disc-q-' + i;
  } else if (d.phase === 'detail') {
    const inp = h('textarea', { class: 'input', id: 'discDetail', style: 'min-height:90px', placeholder: t('detailPh'), 'aria-label': t('detailPh'), value: (d.pending && d.pending.detail) || '' });
    body = h('section', { class: 'card raised qcard' },
      h('p', { class: 'muted' }, L(Q.q)),
      h('h2', null, t('followUp')),
      inp,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'chip', onclick: () => { inp.value = L(Q.sample); err.textContent = ''; } }, t('useSampleAns')),
        Dict.d ? micButton('disc-detail', t('sayAnswer'), live, err, text => { inp.value = (inp.value ? inp.value + ' ' : '') + text; }, inp) : null),
      live, err,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-primary', id: 'saveAns', onclick: async e => {
          const detail = inp.value.trim();
          if (!detail) { err.textContent = t('needDetail'); return; }
          const btn = e.currentTarget; btn.disabled = true;
          live.textContent = t('understanding');
          const p = { yn: 'yes', detail, entry: detail, readBack: detail, by: 'raw' };
          if (AI.state === 'on') {
            try {
              const r = await AI.json(discPrompt(L(Q.q, null, 'en'), detail, 'detail'), { modelTier: 'quick' });
              if (r && typeof r.entry === 'string' && r.entry.trim()) { p.entry = r.entry.trim().slice(0, 160); p.by = 'ai'; }
              if (r && typeof r.readBack === 'string' && r.readBack.trim()) p.readBack = r.readBack.trim().slice(0, 140);
            } catch (er) { /* keep the customer's own words */ }
          }
          d.pending = p; d.phase = 'confirm'; save(); render();
        } }, t('saveAns')),
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { d.phase = 'q'; d.pending = null; save(); render(); } }, t('back'))));
    line = t('followUp'); key = 'disc-d-' + i;
  } else {
    const p = d.pending || { yn: 'no', entry: 'No', readBack: '' };
    const said = p.yn === 'yes' ? t('ansYes', { x: p.readBack || p.detail }) : t('ansNo');
    line = t('readBack', { x: said });
    body = h('section', { class: 'card raised qcard' },
      h('p', { class: 'muted' }, L(Q.q)),
      h('p', { class: 'readback' }, line),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-primary', id: 'confirmAns', onclick: () => {
          d.answers[i] = p; d.pending = null; d.i = i + 1;
          if (d.i >= n) {
            d.phase = 'done'; d.done = true;
            addReceipt({ type: 'disc', answers: d.answers.map(a => ({ yn: a.yn, detail: a.detail || '', entry: a.entry || '', readBack: a.readBack || '', by: a.by || 'raw' })) });
          } else d.phase = 'q';
          save(); render();
        } }, icon('check'), t('confirmBtn')),
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { d.phase = p.yn === 'yes' ? 'detail' : 'q'; save(); render(); } }, t('editBtn'))));
    key = 'disc-c-' + i + '-' + p.yn + '-' + (p.readBack || '').length;
  }
  const v = h('div', { class: 'stack' }, h('div', { class: 'row' }, backBtn('insurance')), head, progress, body, h('p', { class: 'tiny muted' }, t('discProto')));
  G.say(line, { key, speak: true });
  return v;
}
function micButton(owner, label, live, err, onText, inputEl) {
  const active = Dict.active() && Dict.owner === owner;
  return h('button', { type: 'button', class: 'btn btn-ghost mic-btn', 'aria-pressed': String(active), onclick: () => {
    err.textContent = '';
    if (Dict.active()) { Dict.stop(); return; }
    if (!Dict.d || Dict.denied) { err.textContent = Dict.denied ? t('micDenied') : t('noMic'); return; }
    Voice.stop();
    Dict.owner = owner;
    Dict.start(P.lang, {
      partial: txt => { live.textContent = (Dict.buf + txt).trim(); },
      final: () => { live.textContent = Dict.buf.trim(); },
      end: (reason, text) => { Dict.owner = null; live.textContent = ''; if (text) onText(text); else render(); },
      error: code => { Dict.owner = null; err.textContent = code === 'lang' ? t('micLang') : code === 'not_granted' ? t('micDenied') : t('micErr'); }
    });
    live.textContent = t('listening');
  } }, icon('mic'), active ? t('stopListen') : label);
}
async function handleSpoken(Q, text, err, live) {
  const d = S.disc;
  live.textContent = t('understanding');
  let yn = 'unclear', entry = text, readBack = text, hasDetail = text.trim().split(/\s+/).length > 2, by = 'raw';
  if (AI.state === 'on') {
    try {
      const r = await AI.json(discPrompt(L(Q.q, null, 'en'), text, 'free'), { modelTier: 'quick' });
      if (r && ['yes', 'no', 'unclear'].includes(r.answer)) yn = r.answer;
      if (r && typeof r.hasDetail === 'boolean') hasDetail = r.hasDetail;
      if (r && typeof r.entry === 'string' && r.entry.trim()) { entry = r.entry.trim().slice(0, 160); by = 'ai'; }
      if (r && typeof r.readBack === 'string' && r.readBack.trim()) readBack = r.readBack.trim().slice(0, 140);
    } catch (e) { yn = Logic.guessYesNo(text); }
  } else yn = Logic.guessYesNo(text);
  live.textContent = '';
  if (yn === 'unclear') { err.textContent = t('unclear'); return; }
  if (yn === 'no') { d.pending = { yn: 'no', detail: text, entry: 'No', readBack: '', by }; d.phase = 'confirm'; }
  else if (!hasDetail) { d.pending = { yn: 'yes', detail: '', entry: '', readBack: '' }; d.phase = 'detail'; }
  else { d.pending = { yn: 'yes', detail: text, entry, readBack, by }; d.phase = 'confirm'; }
  save(); render();
}
function discDone(head) {
  const d = S.disc;
  const rc = S.receipts.find(r => r.type === 'disc');
  const anyAi = d.answers.some(a => a && a.by === 'ai');
  setCtx('Health Questions receipt', ['The customer answered all 6 questions; each answer was read back and confirmed.', 'Answers: ' + DISC_QS.map((Q, i) => L(Q.short, null, 'en') + ': ' + ((d.answers[i] || {}).yn === 'yes' ? 'yes, ' + ((d.answers[i] || {}).entry || '') : 'no')).join('; ') + '.', t('moratorium', null, 'en'), t('discCost', null, 'en'), 'If a claim is ever questioned, the customer can show this receipt.']);
  const v = h('div', { class: 'stack' }, h('div', { class: 'row' }, backBtn('insurance')), head,
    h('section', { class: 'card raised' },
      h('div', { class: 'spread' }, h('h2', null, t('discDoneTitle')), rc ? h('span', { class: 'pill plain' }, t('rcptRef', { r: rc.ref })) : null),
      h('p', null, t('discDoneBody')),
      h('div', { class: 'qa-list' }, DISC_QS.map((Q, i) => {
        const a = d.answers[i] || { yn: 'no' };
        return h('div', { class: 'qa-item' }, h('span', { class: 'q' }, L(Q.short)), a.yn === 'yes' ? h('span', { class: 'pill gold' }, t('yes')) : h('span', { class: 'pill plain' }, t('no')),
          a.yn === 'yes' ? h('span', { class: 'a' }, a.readBack || a.detail) : null);
      }))),
    h('section', { class: 'card' }, h('h3', null, t('formTitle')), h('p', { class: 'tiny muted' }, anyAi || P.lang === 'en' ? t('formNote') : t('formNoteRaw')),
      h('div', { class: 'qa-list' }, DISC_QS.map((Q, i) => { const a = d.answers[i] || { yn: 'no' }; return h('div', { class: 'qa-item' }, h('span', { class: 'q', lang: 'en' }, L(Q.short, null, 'en')), h('span', { class: 'num', lang: 'en' }, a.yn === 'yes' ? 'Yes' : 'No'), a.yn === 'yes' ? h('span', { class: 'a' }, a.entry || a.detail) : null); }))),
    h('section', { class: 'card okc' }, h('p', null, t('moratorium'))),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn btn-primary', onclick: () => go('insurance') }, t('toInsurance')),
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => go('receipts') }, icon('receipt'), t('receipts')),
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { Object.assign(S.disc, { phase: 'q', i: 0, answers: [], pending: null, done: false }); save(); render(); } }, t('restartQs'))));
  G.say(t('discDoneSay'), { key: 'disc-done', speak: true });
  return v;
}

