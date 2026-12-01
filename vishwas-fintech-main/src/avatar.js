/* ---------- The two guides, drawn as original flat characters. Static, trusted SVG. ---------- */
const Avatars = (() => {
  const mouth = (y, lip) =>
    '<path class="av-mouth-c" d="M71.5 ' + y + 'q8.5 5.5 17 0" fill="none" stroke="' + lip + '" stroke-width="2.6" stroke-linecap="round"/>' +
    '<ellipse class="av-mouth-o" cx="80" cy="' + (y + 1.5) + '" rx="6.5" ry="4.6" fill="#5B2219"/>';
  const eyes = (y) =>
    '<g class="av-eyes" fill="#21160F"><ellipse cx="68.5" cy="' + y + '" rx="3.4" ry="4"/><ellipse cx="91.5" cy="' + y + '" rx="3.4" ry="4"/></g>' +
    '<g fill="#FFFFFF" opacity=".85"><circle cx="69.6" cy="' + (y - 1.4) + '" r="1"/><circle cx="92.6" cy="' + (y - 1.4) + '" r="1"/></g>';
  const badge = '<rect x="95" y="131" width="28" height="16" rx="4" fill="#FCFDFB"/>' +
    '<text x="109" y="143" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0B2E70" font-family="system-ui,-apple-system,Segoe UI,sans-serif">AI</text>';

  const asha =
    '<svg viewBox="0 0 160 160" class="av" aria-hidden="true" focusable="false">' +
    '<circle cx="80" cy="80" r="80" class="av-bg"/>' +
    '<path d="M41 78c-3-31 15-52 39-52s42 21 39 52l3 38c-13 9-71 9-84 0z" fill="#1C1714"/>' +
    '<path d="M18 160c3-32 26-46 62-46s59 14 62 46z" fill="#0B2E70"/>' +
    '<path d="M66 113h28l-14 19z" fill="#B7774B"/>' +
    '<path d="M63 113l17 23 17-23" fill="none" stroke="#F0A21A" stroke-width="3" stroke-linejoin="round"/>' +
    '<path d="M69 95h22v20c0 6-22 6-22 0z" fill="#B7774B"/>' +
    '<ellipse cx="49" cy="76" rx="6" ry="9" fill="#C08052"/><ellipse cx="111" cy="76" rx="6" ry="9" fill="#C08052"/>' +
    '<circle cx="49" cy="88" r="3.3" fill="#F0A21A"/><circle cx="111" cy="88" r="3.3" fill="#F0A21A"/>' +
    '<ellipse cx="80" cy="74" rx="31" ry="36" fill="#C98A5B"/>' +
    '<path d="M48.5 71c0-25 14-39 31.5-39s31.5 14 31.5 39c-5-14-15-23-29-23h-5c-14 0-24 9-29 23z" fill="#1C1714"/>' +
    '<path d="M62 63q7-4.5 13 0M85 63q6-4.5 13 0" fill="none" stroke="#1C1714" stroke-width="2.6" stroke-linecap="round"/>' +
    eyes(72) +
    '<path d="M80 75c-1.6 5-3 8-1 9.6 1.2.8 2.7.6 3.9 0" fill="none" stroke="#9C6340" stroke-width="2" stroke-linecap="round"/>' +
    '<circle cx="63" cy="85" r="5" fill="#E0876A" opacity=".33"/><circle cx="97" cy="85" r="5" fill="#E0876A" opacity=".33"/>' +
    mouth(93, '#7B3A2C') + badge + '</svg>';

  const arjun =
    '<svg viewBox="0 0 160 160" class="av" aria-hidden="true" focusable="false">' +
    '<circle cx="80" cy="80" r="80" class="av-bg"/>' +
    '<path d="M18 160c3-32 26-46 62-46s59 14 62 46z" fill="#0B2E70"/>' +
    '<path d="M69 94h22v20c0 7-22 7-22 0z" fill="#A8693F"/>' +
    '<path d="M65 111l15 15-9 9-10-17zM95 111l-15 15 9 9 10-17z" fill="#061C47"/>' +
    '<ellipse cx="49" cy="74" rx="6" ry="9" fill="#B07043"/><ellipse cx="111" cy="74" rx="6" ry="9" fill="#B07043"/>' +
    '<ellipse cx="80" cy="72" rx="31" ry="36" fill="#B9784A"/>' +
    '<path d="M48 67c-1.5-23 13-38 32.5-38 18.5 0 32 13 31.5 34-4-7-9-11-15-13-11 4-25 6-37 4-6 2-9.5 6-12 13z" fill="#1A1512"/>' +
    '<path d="M49.5 64v13M110.5 64v13" stroke="#1A1512" stroke-width="5" stroke-linecap="round"/>' +
    '<path d="M50 74c0 25 13 36 30 36s30-11 30-36c-3 13-10 22-18 25-4-2-8-2.6-12-2.6s-8 .6-12 2.6c-8-3-15-12-18-25z" fill="#1A1512" opacity=".9"/>' +
    '<path d="M68.5 88.5c4-4 9-3.6 11.5-1.4 2.5-2.2 7.5-2.6 11.5 1.4-4 2.2-8 2-11.5.6-3.5 1.4-7.5 1.6-11.5-.6z" fill="#1A1512"/>' +
    '<path d="M61 61q7-4.5 14-1.2M85 59.8q7-3.3 14 1.2" fill="none" stroke="#1A1512" stroke-width="3.2" stroke-linecap="round"/>' +
    eyes(70) +
    '<path d="M80 73c-1.6 5-3 8-1 9.4 1.2.8 2.7.6 3.9 0" fill="none" stroke="#8E5532" stroke-width="2" stroke-linecap="round"/>' +
    mouth(93, '#E2B49A') + badge + '</svg>';

  return { asha, arjun };
})();
