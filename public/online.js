/* O2 Online: logins, saving to the server, live updates, trial and licence screens. */
const API = 'api.php';
let TOKEN = null, ME = null, LIC = null, STATS = null, REV = 0, BDAY = null, SNAP = {}, KEYS = [];
let pushing = false, online = true, pushTimer = null, dirtyView = false;
const WKEYS = { owner: null, cashier: ['menu','bills','kots','rcust','tables','areas','bookings','orders','ctr'], desk: ['members','fees','att','trainers','ctr'], kitchen: ['kots'] };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const slim = l => ({ code: l.code, name: l.name, cat: l.cat, price: l.price, qty: l.qty, ...(l.sent ? { sent: l.sent } : {}) });
const LS = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };

function ser(v) { return JSON.stringify(v, function (k, x) { const o = this[k]; return o instanceof Date ? { $d: o.toISOString() } : x; }); }
function revive(t) { return JSON.parse(t, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) && typeof x.$d === 'string' && Object.keys(x).length === 1) ? new Date(x.$d) : x); }

async function api(a, body, raw) {
  const r = await fetch(API + '?a=' + a + (raw || ''), { method: body != null ? 'POST' : 'GET', cache: 'no-store',
    headers: { 'X-Token': TOKEN || '', 'Content-Type': 'application/json' }, body: body != null ? (typeof body === 'string' ? body : ser(body)) : undefined });
  const txt = await r.text(); let p = {};
  try { p = revive(txt); } catch (e) { throw new Error('Server error'); }
  if (r.status === 401 && a !== 'login') { signedOut(); throw new Error('login'); }
  if (r.status === 402) { LIC = p.license; if (!ME && p.me) ME = p.me; showLock(); throw new Error('expired'); }
  if (!r.ok) { const e = new Error(p.error || 'Server error'); e.status = r.status; throw e; }
  return p;
}

/* ----- keeping screen data and server data in step ----- */
function writable(k) { const w = WKEYS[ME.role]; return KEYS.includes(k) && (w === null ? k !== 'week' : w.includes(k)); }
function collect() { if (KEYS.includes('ctr')) D.ctr = { bill: billNo, r: rNo, mem: memNo, kot: kotNo, bk: bkNo }; }
function pending() { if (!ME) return []; collect(); return KEYS.filter(k => writable(k) && ser(D[k]) !== SNAP[k]); }
function numOf(v) { const m = String(v ?? '').match(/(\d+)$/); return m ? +m[1] : 0; }
function bindGlobals() {
  if (D.plans && Object.keys(D.plans).length) PLANS = D.plans;
  TRAINERS = D.trainers || []; if (D.tpl && Object.keys(D.tpl).length) TPL = D.tpl;
  if (D.set) { SET = D.set; PT_PER_MONTH = SET.ptMonth ?? 2500; JOIN_FEE = SET.joinFee ?? 500; }
  const c = D.ctr || {}, mx = (a, f) => a.reduce((m, x) => Math.max(m, numOf(x[f])), 0);
  billNo = Math.max(billNo, c.bill || 0, mx(D.bills, 'no') + 1); rNo = Math.max(rNo, c.r || 0, mx(D.fees, 'rno') + 1);
  memNo = Math.max(memNo, c.mem || 0, mx(D.members, 'id') + 1); kotNo = Math.max(kotNo, c.kot || 0, mx(D.kots, 'no') + 1);
  bkNo = Math.max(bkNo, c.bk || 0, mx(D.bookings, 'id') + 1);
}
function setToday() {
  const [y, m, d] = BDAY.split('-').map(Number); TODAY = new Date(y, m - 1, d); TODAY.setHours(0, 0, 0, 0);
  D.week.labels = []; for (let i = 6; i >= 0; i--) D.week.labels.push(i ? addD(TODAY, -i).toLocaleDateString('en-IN', { weekday: 'short' }) : 'Today');
}
// sent: what this screen sent in the save that this answer belongs to
function applyPayload(p, sent) {
  let changed = false;
  REV = p.rev; if (p.license) LIC = p.license; if (p.stats) STATS = p.stats;
  if (p.week) { D.week.rest = p.week.rest; D.week.gym = p.week.gym; }
  if (p.day && p.day !== BDAY) { BDAY = p.day; setToday(); changed = true; }
  const ordersBefore = ser(D.orders);
  for (const k of Object.keys(p.data || {})) {
    const sv = ser(p.data[k]); if (!KEYS.includes(k)) KEYS.push(k);
    const local = ser(D[k]);
    if (sent && k in sent) { if (local === sent[k]) { if (local !== sv) changed = true; D[k] = p.data[k]; SNAP[k] = sv; } else SNAP[k] = sent[k]; }
    else if (SNAP[k] === undefined || local === SNAP[k]) { if (local !== sv) changed = true; D[k] = p.data[k]; SNAP[k] = sv; }
  }
  bindGlobals();
  if (ser(D.orders) !== ordersBefore) loadCart();
  saveLocal();
  return changed;
}
function saveLocal() { if (ME) LS.set('o2c', ser({ D, SNAP, KEYS, REV, BDAY, ME, LIC, STATS })); }
function schedulePush(ms) { clearTimeout(pushTimer); pushTimer = setTimeout(push, ms ?? 400); }
async function push() {
  if (pushing || !TOKEN || !ME || (LIC?.mode === 'expired' && !ME.super)) return;
  const ks = pending(); if (!ks.length) { setNet(); return; }
  pushing = true; setNet('saving'); const sent = {};
  ks.forEach(k => sent[k] = ser(D[k]));
  const body = '{"changes":{' + ks.map(k => JSON.stringify(k) + ':{"base":' + (SNAP[k] ?? 'null') + ',"cur":' + sent[k] + '}').join(',') + '}}';
  try {
    const p = await api('sync', body); online = true;
    if (applyPayload(p, sent)) safeRender();
    pushing = false; setNet();
    if (pending().length) schedulePush(200);
  } catch (e) { pushing = false; online = e.status ? online : false; setNet(); if (e.message !== 'login' && e.message !== 'expired') schedulePush(5000); }
}
async function poll() {
  if (!TOKEN || !ME || pushing || (LIC?.mode === 'expired' && !ME.super)) return;
  if (pending().length) { push(); return; }
  try {
    const r = await api('rev'); online = true;
    if (r.mode === 'expired' && !ME.super) { await api('state').catch(() => null); return; }
    if (r.rev !== REV || r.day !== BDAY || r.today !== BDAY) {
      const p = await api('state');
      if (applyPayload(p)) safeRender(); trialNote();
    } else if (dirtyView) safeRender();
    setNet();
  } catch (e) { if (!e.status) { online = false; setNet(); } }
}
function busyTyping() { const a = document.activeElement; return $('#mdl') || (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'button'); }
function safeRender() { if (!S.role) return; if (busyTyping()) { dirtyView = true; return; } dirtyView = false; render(); }
function setNet(state) {
  const el = $('#net'); if (!el || !ME) return; const n = pending().length;
  if (!online) { el.hidden = false; el.className = 'net off'; el.textContent = 'No internet. ' + (n ? 'Changes are kept on this screen and will save when internet is back.' : 'Showing the last saved data.'); return; }
  if (state === 'saving' || n) { el.hidden = false; el.className = 'net'; el.textContent = 'Saving…'; return; }
  el.hidden = false; el.className = 'net'; el.textContent = 'All changes saved'; clearTimeout(setNet.t); setNet.t = setTimeout(() => { if (!pending().length && online) el.hidden = true; }, 1500);
}
const _render = render;
render = function () { _render(); if (ME) schedulePush(); };

/* ----- table orders that stay open until billed ----- */
function stashCart() {
  if (!ME || !S.table) return; const tb = D.tables.find(x => x.no === S.table); if (!tb) return;
  const i = D.orders.findIndex(o => o.table === S.table);
  if (S.cart.length) {
    const o = { table: S.table, cart: S.cart.map(slim), kNote: S.kNote || '', cphone: S.cphone || '', cname: S.cname || '', disc: { ...S.disc } };
    if (i < 0) D.orders.push(o); else if (ser(D.orders[i]) !== ser(o)) D.orders[i] = o;
    const amt = restTotals().total; if (tb.amt !== amt) tb.amt = amt; if (!tb.busy) { tb.busy = true; tb.since = tb.since || tnow(); }
  } else if (i >= 0) D.orders.splice(i, 1);
}
function loadCart() {
  if (!D.tables.find(x => x.no === S.table)) return;
  const o = D.orders.find(x => x.table === S.table);
  S.cart = o ? o.cart.map(l => ({ ...l })) : []; S.kNote = o ? o.kNote : ''; S.cphone = o ? o.cphone : ''; S.cname = o ? o.cname : '';
  S.disc = o && o.disc ? { ...o.disc } : { type: '%', val: 0, why: '' };
}
function openOrder(t) {
  stashCart(); S.table = t; S.gst = null; loadCart();
  const tb = D.tables.find(x => x.no === t); if (tb && !tb.busy) { tb.busy = true; tb.since = tnow(); }
  S.tab = 'billing'; render();
}

/* ----- photos ----- */
function shrinkPhoto(file, cb) {
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => { const s = Math.min(1, 480 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); cb(c.toDataURL('image/jpeg', 0.72)); };
  img.onerror = () => toast('Could not read that photo'); img.src = url;
}

/* ----- reports from past days ----- */
const fmtDay = d => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }); };
function monthSeries(kind) {
  const ms = STATS ? STATS.months : {}; const cur = BDAY ? BDAY.slice(0, 7) : '';
  const keys = Object.keys(ms).sort(); if (!keys.includes(cur)) keys.push(cur);
  return keys.slice(-4).map(m => { const v = (ms[m] ? ms[m][kind === 'gym' ? 'gym' : 'rest'] : 0) + (m === cur ? (kind === 'gym' ? gymToday().fees : restToday().sales) : 0);
    const [y, mm] = m.split('-').map(Number); return [new Date(y, mm - 1, 1).toLocaleDateString('en-IN', { month: 'short' }), v]; });
}
function pastDays(kind) {
  if (!ME || ME.role !== 'owner' || !STATS) return '';
  if (kind === 'home') return '';
  const days = Object.entries(STATS.days).slice(0, 31);
  if (!days.length) return `<div class="panel"><h2>Past days</h2><p class="empty">Day-wise totals appear here from tomorrow. Each day closes at 5 AM.</p></div>`;
  const rest = kind === 'rest';
  return `<div class="panel flush tw"><div class="ph"><h2>Past days <button class="btn small" data-act="csv" data-ref="${kind}">Download CSV</button></h2></div><table><thead><tr><th>Day</th>${rest ? '<th class="n">Bills</th><th class="n">Sales</th><th class="n">Collected</th>' : '<th class="n">Fees</th><th class="n">Check-ins</th><th class="n">Joins</th>'}<th class="n">Expenses (all)</th><th></th></tr></thead><tbody>
  ${days.map(([d, t]) => `<tr><td>${fmtDay(d)}</td>${rest ? `<td class="n">${t.bills}</td><td class="n">${inr(t.sales)}</td><td class="n">${inr(t.coll)}</td>` : `<td class="n">${inr(t.gym)}</td><td class="n">${t.checkins}</td><td class="n">${t.joins}</td>`}<td class="n">${inr(t.exp)}</td><td class="act"><button class="btn small" data-act="dayview" data-ref="${d}" data-kind="${kind}">Open</button></td></tr>`).join('')}</tbody></table></div>`;
}
async function dayView(d, kind) {
  try {
    const { rec } = await api('history', null, '&day=' + encodeURIComponent(d)); if (!rec) { toast('Nothing saved for that day'); return; }
    const rows = kind === 'rest'
      ? (rec.bills || []).map(b => `<tr><td class="mono">${esc(b.no)}</td><td class="mono">${esc(b.time)}</td><td>${esc(b.table)}${b.cust ? ' · ' + esc(b.cust) : ''}</td><td>${esc(b.mode)}${b.total > b.paid ? ' <span class="pill warn">due ' + inr(b.total - b.paid) + '</span>' : ''}</td><td class="n">${inr(b.total)}</td></tr>`)
      : (rec.fees || []).map(f => `<tr><td class="mono">${esc(f.rno)}</td><td class="mono">${esc(f.time)}</td><td>${esc(f.name)} · ${esc(f.plan)}</td><td>${esc(f.mode)}${f.due ? ' <span class="pill warn">due ' + inr(f.due) + '</span>' : ''}</td><td class="n">${inr(f.paid)}</td></tr>`);
    const ex = (rec.exp || []).map(e => `<tr><td colspan="2" class="mono">${esc(e.time)}</td><td>${esc(e.cat)}${e.note ? ' · ' + esc(e.note) : ''}</td><td>${esc(e.biz)}</td><td class="n">${inr(e.amt)}</td></tr>`);
    modal(`<h2>${kind === 'rest' ? 'Bills' : 'Fee receipts'} on ${fmtDay(d)}</h2><div class="tw" style="max-height:55vh;overflow:auto"><table><tbody>${rows.join('') || '<tr><td class="empty">None</td></tr>'}</tbody></table>
     ${ex.length ? `<h3>Expenses</h3><table><tbody>${ex.join('')}</tbody></table>` : ''}</div><div class="head"><button class="btn" data-close>Close</button></div>`);
  } catch (e) { if (!e.status) toast('Needs internet to open past days'); }
}
function csv(kind) {
  const rest = kind === 'rest'; const L = [rest ? 'Day,Bills,Sales,Collected,Expenses' : 'Day,Fees,Check-ins,Joins,Expenses'];
  Object.entries(STATS.days).forEach(([d, t]) => L.push(rest ? [d, t.bills, t.sales, t.coll, t.exp].join(',') : [d, t.gym, t.checkins, t.joins, t.exp].join(',')));
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([L.join('\n')], { type: 'text/csv' })); a.download = 'o2-' + (rest ? 'restaurant' : 'gym') + '-days.csv'; a.click();
}

/* ----- trainers (owner keeps the list) ----- */
function trainersView() {
  const own = ME && ME.role === 'owner';
  return `<div class="head"><div><h1>Trainers</h1><p class="sub">Personal training is ${inr(PT_PER_MONTH)} a month on top of any plan. Change it in Settings.</p></div></div>
 ${own ? `<form class="panel form" id="trAdd"><label class="f">Name<input type="text" id="trName" required></label><label class="f">Phone<input type="tel" id="trPhone" required placeholder="10 digits"></label><label class="f">Speciality<input type="text" id="trSkill" placeholder="For example strength, yoga"></label><button class="btn primary" type="submit">Add trainer</button></form>` : ''}
 <div class="tcards">${TRAINERS.map(t => { const cl = D.members.filter(m => m.pt === t.name); return `<div class="tcard"><div class="who"><span class="av ${avc(t.name)}">${initials(t.name)}</span><div><div class="nm" style="font-weight:700">${esc(t.name)}</div><div class="sub" style="margin:0">${esc(t.skill || '')}</div></div></div>
 <div class="kv"><span>PT clients</span><span>${cl.length}</span><span>PT income a month</span><span>${inr(cl.length * PT_PER_MONTH)}</span><span>Phone</span><span>${esc(t.phone)}</span></div>
 <div class="chips">${cl.map(m => `<span class="pill g">${esc(m.name)}</span>`).join('') || '<span class="sub">No PT clients</span>'}</div>
 <div class="btns">${waBtn('trainer', t.phone, 'Message trainer')}${own ? `<button class="btn small" data-trdel="${esc(t.id)}">Remove</button>` : ''}</div></div>`; }).join('') || '<p class="empty">No trainers added yet.</p>'}</div>`;
}
AFTER.trainers = () => {
  const f = $('#trAdd'); if (f) f.onsubmit = e => { e.preventDefault(); const phone = $('#trPhone').value.replace(/\D/g, '').slice(-10); if (phone.length !== 10) { toast('Enter a 10 digit number'); return; }
    D.trainers.push({ id: uid(), name: $('#trName').value.trim(), phone, skill: $('#trSkill').value.trim() }); TRAINERS = D.trainers; toast('Trainer added'); render(); };
  document.querySelectorAll('[data-trdel]').forEach(b => b.onclick = () => { const t = D.trainers.find(x => x.id === b.dataset.trdel); if (!t) return;
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to remove'; return; }
    D.trainers = D.trainers.filter(x => x !== t); TRAINERS = D.trainers; toast(t.name + ' removed'); render(); });
};

/* ----- settings: plans, fees, licence, backup ----- */
function settingsExtra() {
  const L = LIC || {}; const defPins = D.users.filter(u => ({ owner: '1234', reception: '1111', gymdesk: '2222', kitchen: '3333' })[u.id] === u.pin);
  return `<form class="panel" id="planForm" style="display:grid;gap:12px"><h2>Gym plans and fees <button class="btn primary small" type="submit">Save plans</button></h2>
  <div class="tw"><table><thead><tr><th>Plan</th><th class="n">Days</th><th class="n">Price (₹)</th></tr></thead><tbody>
  ${Object.entries(PLANS).map(([k, p]) => `<tr><td>${esc(k)}</td><td class="n"><input type="number" min="1" class="plD" data-k="${esc(k)}" value="${p.days}" style="width:80px;text-align:right"></td><td class="n"><input type="number" min="0" class="plP" data-k="${esc(k)}" value="${p.price}" style="width:100px;text-align:right"></td></tr>`).join('')}</tbody></table></div>
  <div class="form"><label class="f">Personal training per month (₹)<input type="number" min="0" id="plPT" value="${PT_PER_MONTH}"></label><label class="f">Joining fee (₹)<input type="number" min="0" id="plJoin" value="${JOIN_FEE}"></label></div></form>
 <div class="panel"><h2>Plan and backup</h2>
  <div class="kv" style="margin-bottom:12px"><span>Status</span><span style="font-family:var(--ui)">${licText()}</span><span>After trial</span><span style="font-family:var(--ui)">${esc(L.price || '')}</span>${L.support_phone ? `<span>Help</span><span>${esc(L.support_name)} · ${esc(L.support_phone)}</span>` : ''}</div>
  ${defPins.length ? `<div class="callout plain" style="border-color:var(--warn)">Change the starting PIN for: ${defPins.map(u => esc(u.id)).join(', ')}. Anyone who knows the starting PINs could sign in.</div>` : ''}
  <p class="sub">Everything is saved on the O2 Online server. A copy of each day is kept for 45 days. You can also keep your own copy:</p>
  <div class="btns"><button class="btn" data-act="backup">Download full backup</button></div></div>`;
}
function afterSettingsExtra() {
  const f = $('#planForm'); if (!f) return;
  f.onsubmit = e => { e.preventDefault();
    document.querySelectorAll('.plD').forEach(el => { const v = Math.round(+el.value); if (v > 0) PLANS[el.dataset.k].days = v; });
    document.querySelectorAll('.plP').forEach(el => { const v = Math.round(+el.value); if (v >= 0) PLANS[el.dataset.k].price = v; });
    SET.ptMonth = PT_PER_MONTH = Math.max(0, Math.round(+$('#plPT').value || 0)); SET.joinFee = JOIN_FEE = Math.max(0, Math.round(+$('#plJoin').value || 0));
    toast('Gym plans saved'); render(); };
}
async function backup() {
  try { const r = await fetch(API + '?a=backup', { headers: { 'X-Token': TOKEN }, cache: 'no-store' }); if (!r.ok) throw new Error();
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'o2-backup-' + BDAY + '.json'; a.click(); }
  catch (e) { toast('Needs internet to download the backup'); }
}

/* ----- trial and licence ----- */
const fmtTs = t => new Date(t * 1000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
function licText() {
  const L = LIC || {}; if (L.mode === 'paid') return 'Paid plan, valid till ' + fmtTs(L.until) + ' (' + L.days_left + ' days left)';
  if (L.mode === 'trial') return L.not_started ? 'Free trial, ' + L.trial_days + ' days' : 'Free trial, ' + L.days_left + ' day' + (L.days_left === 1 ? '' : 's') + ' left (ends ' + fmtTs(L.until) + ')';
  return 'Ended';
}
function trialNote() {
  const el = $('#trialNote'); if (!el || !LIC || !ME) return; const L = LIC, own = ME.role === 'owner';
  let t = '', warn = false;
  if (L.mode === 'trial' && (own || L.days_left <= 3)) { t = 'Free trial: ' + L.days_left + ' day' + (L.days_left === 1 ? '' : 's') + ' left. ' + (own ? 'After that ' + L.price + ' to continue.' : ''); warn = L.days_left <= 3; }
  if (L.mode === 'paid' && L.days_left <= 30 && own) { t = 'Your O2 Online plan ends on ' + fmtTs(L.until) + '. Renew for ' + L.price + '.'; warn = true; }
  el.hidden = !t; el.textContent = t; el.className = 'demo-note' + (warn ? ' warn' : '');
  // once a day, a reminder box for the owner near the end
  const due = own && ((L.mode === 'trial' && L.days_left <= 3) || (L.mode === 'paid' && L.days_left <= 30));
  if (due && LS.get('o2rem') !== BDAY && !$('#mdl')) {
    LS.set('o2rem', BDAY);
    modal(`<h2>${L.mode === 'trial' ? 'Your free trial ends in ' + L.days_left + ' day' + (L.days_left === 1 ? '' : 's') : 'Time to renew O2 Online'}</h2>
     <p>${L.mode === 'trial' ? 'Your 14-day free trial of O2 Online ends on <b>' + fmtTs(L.until) + '</b>.' : 'Your plan ends on <b>' + fmtTs(L.until) + '</b>.'} To keep billing, the gym desk and the kitchen screen running, continue for <b>${esc(L.price)}</b>.</p>
     <p class="sub">All your bills, members and settings stay safe.</p>${contactBtn()}
     <div class="head"><button class="btn" data-close>Remind me tomorrow</button></div>`);
  }
}
function contactBtn() {
  const L = LIC || {}; if (!L.support_phone) return `<p>Contact ${esc(L.support_name || 'OPD Manager')} to continue.</p>`;
  const txt = 'Hello, I want to continue O2 Online for ' + L.price + '.';
  return `<p><a class="btn primary" href="https://wa.me/91${esc(L.support_phone.replace(/\D/g, '').slice(-10))}?text=${encodeURIComponent(txt)}" target="_blank" rel="noopener">${WA_ICON}Message ${esc(L.support_name)} on WhatsApp</a> <span class="sub">or call ${esc(L.support_phone)}</span></p>`;
}
function showLock() {
  const L = LIC || {}; const own = ME && ME.role === 'owner';
  $('#app').hidden = true; $('#loginView').hidden = true; closeModal();
  let el = $('#lockView'); if (!el) { el = document.createElement('div'); el.id = 'lockView'; document.body.appendChild(el); }
  el.innerHTML = `<div class="lock"><div class="panel" style="display:grid;gap:12px"><div class="logo"><div class="mark">O<sub>2</sub></div><h1 style="margin:0">${L.was === 'paid' ? 'Your O2 Online plan has ended' : 'Your 14-day free trial has ended'}</h1></div>
   <p>${own ? 'Thank you for trying O2 Online. To keep using it, continue for <b>' + esc(L.price || '') + '</b>.' : 'Please ask the owner to renew O2 Online.'}</p>
   <p class="sub">Nothing is deleted. All bills, members, menu and settings are kept and come back as soon as the plan is active.</p>
   ${own ? contactBtn() : ''}<div class="btns"><button class="btn" id="lockRetry">I have paid, check again</button><button class="btn" id="lockOut">Log out</button></div></div></div>`;
  $('#lockRetry').onclick = async () => { try { const p = await api('state'); LIC = p.license; el.remove(); startSession(p); } catch (e) { if (e.message !== 'expired') toast('No internet'); } };
  $('#lockOut').onclick = logout;
}

/* ----- sign in and out ----- */
function startSession(p) {
  ME = p.me; LIC = p.license || LIC;
  if (LIC && LIC.mode === 'expired' && !ME.super) { showLock(); return; }
  if (p.data) applyPayload(p);
  const lv = $('#lockView'); if (lv) lv.remove();
  login(ME.role, ME.name); trialNote(); setNet();
}
function signedOut() { TOKEN = null; ME = null; LS.del('o2t'); LS.del('o2c'); S.role = null; $('#app').hidden = true; $('#loginView').hidden = false; const lv = $('#lockView'); if (lv) lv.remove(); document.body.dataset.biz = 'home'; }
async function logout() {
  if (ME && pending().length) { if (!online) { toast('Not saved yet: there is no internet. Stay signed in until internet is back.'); return; } await push(); if (pending().length) { toast('Still saving. Try again in a moment.'); return; } }
  try { await api('logout', {}); } catch (e) {}
  signedOut(); location.reload();
}
$('#logout').onclick = logout;
$('#loginForm').onsubmit = async e => {
  e.preventDefault(); const b = e.target.querySelector('button[type=submit]'); b.disabled = true;
  try {
    const p = await api('login', { user: $('#lUser').value.trim().toLowerCase(), pin: $('#lPin').value });
    TOKEN = p.token; LS.set('o2t', TOKEN); $('#lPin').value = ''; SNAP = {}; KEYS = []; startSession(p);
  } catch (err) { toast(err.status ? err.message : 'No internet. Check the connection and try again.'); }
  b.disabled = false;
};
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t) return; const a = t.dataset.act;
  if (a === 'print') window.print();
  else if (a === 'backup') backup();
  else if (a === 'dayview') dayView(t.dataset.ref, t.dataset.kind);
  else if (a === 'csv') csv(t.dataset.ref);
});
window.addEventListener('online', () => { online = true; poll(); });
window.addEventListener('beforeunload', e => { if (ME && pending().length) { e.preventDefault(); e.returnValue = ''; } });
setInterval(poll, 3000);

(async function boot() {
  TOKEN = LS.get('o2t'); if (!TOKEN) return;
  try { const p = await api('state'); ME = p.me; startSession(p); }
  catch (e) {
    if (e.message === 'login' || e.message === 'expired') return;
    // no internet: open with the copy kept on this screen
    const c = LS.get('o2c'); if (!c) return;
    try { const x = revive(c); Object.assign(D, x.D); SNAP = x.SNAP; KEYS = x.KEYS; REV = x.REV; BDAY = x.BDAY; ME = x.ME; LIC = x.LIC; STATS = x.STATS; setToday(); bindGlobals(); online = false; login(ME.role, ME.name); trialNote(); setNet(); } catch (e2) {}
  }
})();
