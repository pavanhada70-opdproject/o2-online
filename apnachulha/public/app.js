/* Apna Chulha Online: order taker, kitchen, billing counter and owner screens.
   Data lives on the server (api.php). Each screen keeps a copy, so it keeps working without internet
   and saves its changes when the internet comes back. */
{
const API = 'api.php';
const CATS = [
 ['soup','Soups','सूप'],['chinese','Chinese','चाइनीज'],['main','Main course','मुख्य भोजन'],['royal','Royal specials','रॉयल स्पेशल'],
 ['dal','Dal','दाल'],['veg','Seasonal veg','सीजनल वेज'],['rice','Rice','चावल'],['thali','Thali','थाली'],['tandoor','Garam tandoor','गरम तंदूर'],['bev','Chai & beverages','चाय और पेय']];
const STN = { main: 'Main kitchen', chinese: 'Chinese & soups', tandoor: 'Tandoor', bev: 'Tea & drinks' };
const CAT_STN = { soup: 'chinese', chinese: 'chinese', tandoor: 'tandoor', bev: 'bev' };
const ROLE_NAME = { owner: 'Owner', cashier: 'Reception / billing', captain: 'Waiter', kitchen: 'Kitchen' };
const VIEWS_FOR = { owner: ['owner','billing','captain','kitchen'], cashier: ['billing','captain'], captain: ['captain'], kitchen: ['kitchen'] };
const VIEW_NAME = { captain: 'Take order', kitchen: 'Kitchen', billing: 'Billing & cash', owner: 'Owner' };
const WKEYS = { owner: null, cashier: ['menu','orders','kots','bills','voids','dues','ctr'], captain: ['orders','kots','ctr'], kitchen: ['menu','kots'] };
const MIN = 60000, now = () => Date.now();

/* ---------- state ---------- */
const D = { menu: [], areas: [], orders: [], kots: [], bills: [], voids: [], dues: [], users: [], exp: [], set: { gst: 5, lateMin: 15, shop: 'Apna Chulha Family Restaurant', addr: '', ph: '', gstin: '' }, ctr: {} };
let SHOP = null, TOKEN = null, ME = null, LIC = null, STATS = null, WEEK = null, REV = 0, BDAY = null, SNAP = {}, KEYS = [];
let pushing = false, online = true, pushTimer = null, dirtyView = false;
let kotNo = 1, billNo = 1, parcelNo = 1, menuNo = 200;
const S = { view: null, cap: { table: null, cat: 'all', q: '', draft: [] }, kit: { st: 'all' }, bil: { sel: null, disc: 0, dtype: '%', mode: 'Cash', paid: '', cust: '', ph: '', q: '' }, own: { tab: 'today', q: '' } };

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = n => '₹' + Math.round(isFinite(n) ? n : 0).toLocaleString('en-IN');
const rs2 = n => '₹' + (+n || 0).toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const hm = ts => new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const ago = ts => { const m = Math.floor((now() - ts) / MIN); return m < 1 ? 'just now' : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const digits = p => String(p || '').replace(/\D/g, '').slice(-10);
const LS = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
const ser = v => JSON.stringify(v);
function toast(m) { const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = m; document.body.appendChild(d); setTimeout(() => d.remove(), 2800); }
function modal(h) { $('#mroot').innerHTML = `<div class="modal" id="mdl"><div class="sheet" role="dialog" aria-modal="true">${h}</div></div>`; const f = $('#mdl input,#mdl textarea,#mdl button'); f && f.focus(); }
function close() { $('#mroot').innerHTML = ''; }
const vegDot = () => '<i class="veg" aria-label="veg"></i>';
const M = id => D.menu.find(m => m.id === id);
const can = v => ME && VIEWS_FOR[ME.role].includes(v);
const isOwner = () => ME && ME.role === 'owner';

/* items: {id, n (name shown), v (variant), qty, note} */
function lp(l) { const m = M(l.id); if (!m) return l.p || 0; if (l.v && m.vars) { const v = m.vars.find(x => x.n === l.v); if (v) return v.p; } return m.price; }
function lname(l) { const m = M(l.id); return (m ? m.en : l.n || 'Item') + (l.v ? ' (' + l.v + ')' : ''); }
function stationOf(m) { return m.st || CAT_STN[m.cat] || 'main'; }
const allTables = () => D.areas.flatMap(a => a[1]);
const order = t => D.orders.find(o => o.table === t);
function ensureOrder(t, who, parcel) { let o = order(t); if (!o) { o = { table: t, captain: who || ME.name, opened: now(), billReq: false, parcel: !!parcel }; D.orders.push(o); } return o; }
function openKots(t) { return D.kots.filter(k => k.table === t && !k.billed); }
function tableItems(t) { const out = []; openKots(t).forEach(k => k.items.forEach(i => { if (i.qty > 0) out.push(i); })); return out; }
function tableTotal(t) { return tableItems(t).reduce((s, l) => s + lp(l) * l.qty, 0); }
function readyKots() { return D.kots.filter(k => k.status === 'Ready' && now() - (k.readyAt || 0) < 90 * MIN); }
function tstate(t) { if (!tableItems(t).length) return 'free'; const o = order(t); if (o && o.billReq) return 'bill'; if (readyKots().some(k => k.table === t)) return 'ready'; return 'busy'; }
function runs() {
  const ts = new Set([...D.orders.map(o => o.table), ...D.kots.filter(k => !k.billed).map(k => k.table)]);
  return [...ts].filter(t => tableItems(t).length || t === S.bil.sel).map(t => order(t) || { table: t, captain: '', opened: now() })
    .sort((a, b) => ((b.billReq ? 1 : 0) - (a.billReq ? 1 : 0)) || (a.opened - b.opened));
}
function sendKot(t, lines, who, note) {
  const o = ensureOrder(t, who); o.captain = o.captain || who;
  const by = {}; lines.forEach(l => { const m = M(l.id); const st = m ? stationOf(m) : 'main'; (by[st] = by[st] || []).push(l); });
  const made = [];
  for (const st in by) {
    const k = { no: kotNo++, table: t, st, captain: who, ts: now(), status: 'New', parcel: !!o.parcel, note: note || '',
      items: by[st].map(l => ({ id: l.id, n: lname(l), v: l.v || null, qty: l.qty, note: l.note || '', done: false })) };
    D.kots.push(k); made.push(k.no);
  }
  return made;
}

/* ---------- WhatsApp ---------- */
const WA = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4a.4.4 0 0 0 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7a2.8 2.8 0 0 0 1.8-1.3 2.3 2.3 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3z"/></svg>';
const waLink = (ph, text) => 'https://wa.me/91' + digits(ph) + '?text=' + encodeURIComponent(text);
function waText(b) {
  const st = D.set, L = [`Namaste${b.cust ? ' ' + b.cust : ''}! Thank you for eating at *${st.shop}*.`, `Bill ${b.no} · ${b.table} · ${new Date(b.ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })}`, ''];
  b.items.forEach(l => L.push(`${l.qty} x ${l.n} - Rs ${l.p * l.qty}`));
  L.push('', `Subtotal Rs ${b.sub}`); if (b.disc) L.push(`Discount -Rs ${b.disc}`); if (b.gst) L.push(`GST ${b.gstPct}% Rs ${(+b.gst).toFixed(2)}`);
  L.push(`*Total Rs ${b.total}*`, `Paid (${b.mode}) Rs ${b.paid}`); if (b.paid < b.total) L.push(`*Balance due Rs ${b.total - b.paid}*`);
  L.push('', 'Desi Taste... Desi Style. Visit again!', [st.addr, st.ph].filter(Boolean).join(' · ')); return L.join('\n');
}
const dueText = d => `Namaste ${d.name}, a gentle reminder from ${D.set.shop}: Rs ${d.amt} is pending from bill ${d.bill}. You can pay at the counter or by UPI. Thank you!`;
function waBox(b) {
  const ph = digits(b.ph);
  return `<div class="wabox"><label class="f">Send this bill on WhatsApp<input id="waph" inputmode="tel" placeholder="Customer's 10 digit mobile" value="${esc(ph)}" data-bill="${b.no}"></label>
 <a id="wago" class="btn wa" ${ph.length === 10 ? `href="${esc(waLink(ph, waText(b)))}"` : 'aria-disabled="true"'} target="_blank" rel="noopener">${WA}Send bill on WhatsApp</a>${online ? '' : '<span class="hi">No internet here right now. Send from a phone with mobile data, or later.</span>'}</div>`;
}

/* ---------- nav and routing ---------- */
function nav() {
  const nk = D.kots.filter(k => k.status === 'New').length, br = D.orders.filter(o => o.billReq && tableItems(o.table).length).length, rd = readyKots().length;
  const bd = { captain: rd, kitchen: nk, billing: br };
  $('#nav').innerHTML = VIEWS_FOR[ME.role].map(k => `<a href="#${k}" ${S.view === k ? 'aria-current="page"' : ''}>${VIEW_NAME[k]}${bd[k] ? `<span class="bd" aria-label="${bd[k]} waiting">${bd[k]}</span>` : ''}</a>`).join('');
  $('#who').textContent = ME.name + (ME.super ? '' : ' · ' + ROLE_NAME[ME.role]);
}
function render() {
  if (!ME) return; nav(); setNet();
  const v = $('#view'); v.className = S.view === 'kitchen' ? 'kitchen' : '';
  v.innerHTML = { captain: capView, kitchen: kitView, billing: bilView, owner: ownView }[S.view]();
  schedulePush();
}
function route() {
  if (!ME) return; const h = location.hash.slice(1);
  S.view = can(h) ? h : VIEWS_FOR[ME.role][0]; close(); render(); window.scrollTo(0, 0);
}
function busyTyping() { const a = document.activeElement; return $('#mdl') || (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'button' && a.type !== 'number' ? true : (a && a.id === 'cq') || (a && a.id === 'bq' && a.value)); }
function safeRender() { if (!ME) return; if (busyTyping()) { dirtyView = true; nav(); setNet(); return; } dirtyView = false; render(); }

/* ---------- ORDER TAKER ---------- */
function capView() {
  const c = S.cap;
  return `<div class="wrap"><div class="phone"><div class="ph-top"><b>${c.table ? 'Table ' + esc(c.table) : 'Tables'}</b><span class="sp"></span><span class="hi">${esc(ME.name)}</span></div>
  <div class="ph-body">${c.table ? capOrder() : capTables()}</div></div></div>`;
}
function capTables() {
  const al = readyKots().map(k => `<div class="alert"><div class="sp"><b>Food ready · ${esc(k.table)}</b><div class="hi">KOT ${k.no} · ${esc(STN[k.st])} · ${esc(k.captain)} · ready ${ago(k.readyAt)} ago</div></div><button class="btn g s" data-act="served" data-no="${k.no}">Served</button></div>`).join('');
  const parcels = runs().filter(o => o.parcel);
  return `${al}
 <div class="legend"><span><i style="border-color:var(--line)"></i>Free</span><span><i style="border-color:var(--gold)"></i>Eating</span><span><i style="border-color:var(--good)"></i>Food ready</span><span><i style="border-color:var(--mar2)"></i>Bill asked</span></div>
 ${D.areas.map(([a, ts]) => `<div><div class="area">${esc(a)}</div><div class="tgrid">${ts.map(t => { const s = tstate(t);
   return `<button class="tbl ${s}" data-act="opent" data-t="${esc(t)}" aria-label="Table ${esc(t)}, ${s}">${esc(t)}<small>${s === 'free' ? 'free' : rs(tableTotal(t))}</small></button>`; }).join('')}</div></div>`).join('')}
 <div><div class="area">Parcel / takeaway</div><div class="tgrid">${parcels.map(o => `<button class="tbl ${tstate(o.table)}" data-act="opent" data-t="${esc(o.table)}">${esc(o.table)}<small>${rs(tableTotal(o.table))}</small></button>`).join('')}<button class="tbl" data-act="newparcel">+<small>New parcel</small></button></div></div>`;
}
function capMenu() { const c = S.cap, q = c.q.trim().toLowerCase(); return D.menu.filter(m => (c.cat === 'all' || m.cat === c.cat) && (!q || m.en.toLowerCase().includes(q) || (m.hi || '').includes(q) || String(m.code) === q)); }
const dq = id => S.cap.draft.filter(l => l.id === id).reduce((s, l) => s + l.qty, 0);
function capOrder() {
  const c = S.cap, its = tableItems(c.table), o = order(c.table);
  const sent = its.length ? `<details class="card" style="padding:10px 12px"><summary><b>Already sent to kitchen</b> · ${its.reduce((s, l) => s + l.qty, 0)} items · ${rs(tableTotal(c.table))}</summary>
  <div style="margin-top:6px">${its.map(l => `<div class="hi" style="padding:3px 0">${l.qty} × ${esc(lname(l))}${l.note ? ' · ' + esc(l.note) : ''}</div>`).join('')}</div></details>` : '';
  const n = c.draft.reduce((s, l) => s + l.qty, 0), amt = c.draft.reduce((s, l) => s + lp(l) * l.qty, 0);
  return `<div class="row"><button class="btn s" data-act="back">← All tables</button><span class="sp"></span>
  ${its.length ? (can('billing') ? `<button class="btn s p" data-act="gobill" data-t="${esc(c.table)}">Bill &amp; collect cash →</button>` : `<button class="btn s" data-act="askbill" ${o && o.billReq ? 'disabled' : ''}>${o && o.billReq ? 'Bill asked' : 'Ask for bill'}</button>`) : ''}</div>
 ${sent}
 <input id="cq" type="search" placeholder="Search dish, हिंदी नाम or number" value="${esc(c.q)}" aria-label="Search menu" autocomplete="off">
 <div class="chips" role="group" aria-label="Category"><button class="chip" aria-pressed="${c.cat === 'all'}" data-act="ccat" data-c="all">All</button>${CATS.filter(([k]) => D.menu.some(m => m.cat === k)).map(([k, nm]) => `<button class="chip" aria-pressed="${c.cat === k}" data-act="ccat" data-c="${k}">${nm}</button>`).join('')}</div>
 <div id="clist">${capList(capMenu())}</div>
 ${c.draft.length ? `<div class="cartbar"><div class="sp"><b>${n} item${n > 1 ? 's' : ''} · ${rs(amt)}</b><div style="font-size:13px;opacity:.85">Not sent yet</div></div><button class="btn s" data-act="review">Review &amp; send</button></div>` : ''}`;
}
function priceText(m) { return m.vars && m.vars.some(v => v.p !== m.vars[0].p) ? m.vars.map(v => esc(v.n) + ' ' + rs(v.p)).join(' / ') : rs(m.price); }
function capList(list) {
  return list.length ? list.map(m => { const q = dq(m.id);
    return `<div class="mi ${m.on ? '' : 'off'}"><div class="nm"><b>${vegDot()}${esc(m.en)}</b><span class="hi">${esc(m.hi || '')} · #${m.code} · ${priceText(m)}</span></div>
 ${!m.on ? '<span class="pill m">Finished</span>' : q ? `<div class="qty"><button data-act="cminus" data-id="${m.id}" aria-label="One less ${esc(m.en)}">−</button><span class="n">${q}</span><button data-act="cadd" data-id="${m.id}" aria-label="One more ${esc(m.en)}">+</button></div>` : `<button class="btn s" data-act="cadd" data-id="${m.id}">Add</button>`}</div>`; }).join('') : '<p class="hi">No dish matches.</p>';
}
const NOTES = ['Less spicy', 'Extra spicy', 'No onion, no garlic', 'Jain', 'Pack separately'];
function capReview() {
  const c = S.cap;
  modal(`<h2>Send to kitchen · ${esc(c.table)}</h2>
 ${c.draft.map((l, i) => { const m = M(l.id); return `<div class="card" style="padding:10px;display:grid;gap:8px"><div class="row"><b class="sp">${esc(lname(l))}</b>
   <div class="qty"><button data-act="rminus" data-i="${i}" aria-label="One less">−</button><span class="n">${l.qty}</span><button data-act="rplus" data-i="${i}" aria-label="One more">+</button></div></div>
   ${m && m.vars ? `<div class="chips">${m.vars.map(v => `<button class="chip" aria-pressed="${l.v === v.n}" data-act="rvar" data-i="${i}" data-v="${esc(v.n)}">${esc(v.n)}${m.vars.some(x => x.p !== v.p) ? ' ' + rs(v.p) : ''}</button>`).join('')}</div>` : ''}
   <div class="chips">${NOTES.map(t => `<button class="chip" aria-pressed="${(l.note || '').split(', ').includes(t)}" data-act="rnote" data-i="${i}" data-t="${t}">${t}</button>`).join('')}</div></div>`; }).join('')}
 <label class="f">Note for the kitchen (whole order)<input id="knote" placeholder="e.g. serve soup first"></label>
 <div class="row"><button class="btn" data-act="close">Keep adding</button><span class="sp"></span><button class="btn p" data-act="sendkot">Send to kitchen</button></div>`);
}

/* ---------- KITCHEN ---------- */
function kitView() {
  const st = S.kit.st;
  const live = D.kots.filter(k => (k.status === 'New' || k.status === 'Cooking' || (k.status === 'Ready' && now() - (k.readyAt || 0) < 90 * MIN)));
  const ks = live.filter(k => st === 'all' || k.st === st);
  const col = (s, title) => { const a = ks.filter(k => k.status === s).sort((x, y) => x.ts - y.ts);
    return `<section class="kcol"><h2>${title} <span class="pill m">${a.length}</span></h2>${a.map(kotCard).join('') || '<p class="hi">Nothing here.</p>'}</section>`; };
  const agg = {}; ks.filter(k => k.status !== 'Ready').forEach(k => k.items.filter(i => !i.done && i.qty > 0).forEach(i => { const n = lname(i); agg[n] = (agg[n] || 0) + i.qty; }));
  const stats = Object.entries(STN).map(([k, n]) => `<button class="chip" aria-pressed="${st === k}" data-act="kst" data-s="${k}">${n} (${live.filter(x => x.st === k && x.status !== 'Ready').length})</button>`).join('');
  return `<div class="wrap">
 <div class="row"><h2 style="font-family:var(--head);color:#f2d38f;font-size:28px">Kitchen orders</h2><span class="sp"></span><span class="hi">${hm(now())} · no prices shown here</span></div>
 <div class="chips" style="margin-top:10px" role="group" aria-label="Station"><button class="chip" aria-pressed="${st === 'all'}" data-act="kst" data-s="all">All stations</button>${stats}</div>
 ${Object.keys(agg).length ? `<div style="margin-top:12px"><div class="hi" style="margin-bottom:6px">To cook right now</div><div class="agg">${Object.entries(agg).sort((a, b) => b[1] - a[1]).map(([n, q]) => `<span><b>${q}</b> ${esc(n)}</span>`).join('')}</div></div>` : ''}
 <div class="kcols">${col('New', 'New')}${col('Cooking', 'Cooking')}${col('Ready', 'Ready to serve')}</div>
 <div class="card" style="margin-top:6px"><h3>Dish finished? Mark it so order takers can't add it</h3>
 <div class="row" style="margin-top:8px">${D.menu.filter(m => !m.on).map(m => `<button class="btn s" data-act="toggleon" data-id="${m.id}">${esc(m.en)} · back on</button>`).join('') || '<span class="hi">All dishes available.</span>'}
 <button class="btn s" data-act="mark86">Mark a dish finished…</button></div></div></div>`;
}
function kotCard(k) {
  const late = k.status !== 'Ready' && now() - k.ts > (D.set.lateMin || 15) * MIN;
  return `<article class="kot ${late ? 'late' : ''} ${k.status === 'Ready' ? 'rd' : ''}"><div class="row"><span class="t">${esc(k.table)}</span><span class="pill m">KOT ${k.no}</span><span class="sp"></span><span class="tm ${late ? 'late' : ''}">${k.status === 'Ready' ? 'Ready ' + ago(k.readyAt) : ago(k.ts)}</span></div>
 <div class="hi">${esc(STN[k.st] || '')} · ${esc(k.captain)} · ${hm(k.ts)}${k.parcel ? ' · <b style="color:#f3b25e">PARCEL</b>' : ''}</div>
 <ul>${k.items.map((i, j) => i.qty > 0 ? `<li class="${i.done ? 'dn' : ''}"><b>${i.qty}×</b><button data-act="kdone" data-no="${k.no}" data-j="${j}" aria-pressed="${!!i.done}">${esc(lname(i))}${i.note ? `<em>${esc(i.note)}</em>` : ''}</button></li>` : '').join('')}</ul>
 ${k.note ? `<div style="color:#f3b25e;font-weight:600">Note: ${esc(k.note)}</div>` : ''}
 ${k.status === 'New' ? `<button class="btn p" data-act="kstart" data-no="${k.no}">Start cooking</button>` : k.status === 'Cooking' ? `<button class="btn g" data-act="kready" data-no="${k.no}">Ready</button>` : `<span class="hi">Waiting for ${esc(k.captain)} to serve</span>`}</article>`;
}

/* ---------- BILLING ---------- */
function aggItems(t) { const ag = {}; tableItems(t).forEach(l => { const k = l.id + '|' + (l.v || ''); (ag[k] = ag[k] || { id: l.id, v: l.v, n: l.n, qty: 0 }).qty += l.qty; }); return Object.values(ag); }
function bilTotals(t) {
  const b = S.bil, sub = tableTotal(t); let disc = b.disc ? (b.dtype === '%' ? sub * b.disc / 100 : +b.disc) : 0; disc = Math.max(0, Math.min(sub, Math.round(disc)));
  const g = +D.set.gst || 0, gst = Math.round((sub - disc) * g) / 100; return { sub, disc, gst, g, total: Math.round(sub - disc + gst) };
}
function bilView() {
  const b = S.bil; if (b.sel && !runs().some(o => o.table === b.sel)) b.sel = null;
  const open = D.dues.filter(d => !d.paidTs);
  return `<div class="wrap">
 <div class="row" style="margin-top:14px"><h2 class="sp">Billing counter</h2>${can('captain') ? '<a class="btn" href="#captain">Take a table order</a>' : ''}<button class="btn p" data-act="newbill" title="Shortcut F2">+ New counter bill (F2)</button></div>
 <div class="bill-l">
 <section class="card"><h3 style="margin-bottom:10px">Open tables and parcels</h3><div class="runs">
 ${runs().map(o => { const pend = openKots(o.table).filter(k => k.status === 'New' || k.status === 'Cooking').length;
   return `<button class="run" aria-pressed="${b.sel === o.table}" data-act="bsel" data-t="${esc(o.table)}"><b>${esc(o.table)}</b><span class="sp"><span class="hi">${esc(o.captain)} · since ${hm(o.opened)}</span><br>${o.billReq ? '<span class="pill b">Bill asked</span> ' : ''}${pend ? `<span class="pill w">${pend} KOT cooking</span>` : tableItems(o.table).length ? '<span class="pill ok">All served</span>' : '<span class="pill m">Empty</span>'}</span><b class="n">${rs(tableTotal(o.table))}</b></button>`; }).join('') || '<p class="hi">No open tables.</p>'}
 </div>
 ${open.length ? `<h3 style="margin:18px 0 8px">Pending dues (udhaar)</h3>${open.map(d => `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><span class="sp"><b>${esc(d.name)}</b> <span class="hi">${esc(d.ph)} · bill ${esc(d.bill)}</span></span><b class="n">${rs(d.amt)}</b>${digits(d.ph).length === 10 ? `<a class="btn s wa" href="${esc(waLink(d.ph, dueText(d)))}" target="_blank" rel="noopener">${WA}Remind</a>` : ''}<button class="btn s" data-act="duepaid" data-id="${esc(d.id)}">Received</button></div>`).join('')}` : ''}
 </section>
 <section class="card">${b.sel ? bilBill(b.sel) : '<p class="hi">Pick a table on the left, or start a counter bill for a walk‑in or parcel.</p>'}</section>
 </div></div>`;
}
function bilBill(t) {
  const b = S.bil, tt = bilTotals(t), o = order(t) || {}, items = aggItems(t);
  const pend = openKots(t).filter(k => k.status === 'New' || k.status === 'Cooking').length;
  const paid = b.paid === '' ? tt.total : +b.paid;
  return `<div class="row"><h3 class="sp" style="font-size:20px">Bill · ${esc(t)}</h3><span class="hi">${esc(o.captain || '')}</span></div>
 ${pend ? `<p class="pill w" style="margin:8px 0">${pend} KOT still in the kitchen</p>` : ''}
 <div class="srch" style="margin:10px 0"><input id="bq" type="search" placeholder="Add item: type name or number, Enter to add" value="${esc(b.q)}" autocomplete="off" aria-label="Add item to bill"><div class="res" id="bres" hidden></div></div>
 ${items.length ? '' : '<p class="hi">Walk‑in or parcel. Type a dish name or menu number and press Enter; each item also goes to the kitchen.</p>'}
 <table><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th><th></th></tr></thead><tbody>
 ${items.map(l => `<tr><td>${esc(lname(l))}</td><td class="r n">${l.qty}</td><td class="r n">${rs(lp(l))}</td><td class="r n">${rs(lp(l) * l.qty)}</td><td class="r"><button class="btn s" data-act="bdel" data-k="${esc(l.id)}|${esc(l.v || '')}" aria-label="Remove one ${esc(lname(l))}">−1</button></td></tr>`).join('')}
 </tbody></table>
 <table style="margin-top:8px"><tbody class="tot">
 <tr><td>Subtotal</td><td class="r n">${rs2(tt.sub)}</td></tr>
 <tr><td><div class="row" style="gap:6px">Discount <input id="bdisc" type="number" min="0" value="${b.disc || ''}" placeholder="0" style="width:80px;min-height:36px;padding:4px 8px" aria-label="Discount"><select id="bdtype" style="width:70px;min-height:36px;padding:4px" aria-label="Discount type"><option ${b.dtype === '%' ? 'selected' : ''}>%</option><option ${b.dtype === '₹' ? 'selected' : ''}>₹</option></select></div></td><td class="r n">−${rs2(tt.disc)}</td></tr>
 ${tt.g ? `<tr><td>GST ${tt.g}% (CGST ${tt.g / 2}% + SGST ${tt.g / 2}%)</td><td class="r n">${rs2(tt.gst)}</td></tr>` : ''}
 <tr class="grand"><td>Total</td><td class="r n">${rs(tt.total)}</td></tr></tbody></table>
 <div class="paym" style="margin-top:12px" role="group" aria-label="Payment mode">${['Cash', 'UPI', 'Card', 'Split'].map(m => `<button class="chip" aria-pressed="${b.mode === m}" data-act="bmode" data-m="${m}">${m}</button>`).join('')}</div>
 <div class="row" style="margin-top:10px;align-items:end"><label class="f sp">Amount received<input id="bpaid" type="number" min="0" value="${b.paid === '' ? tt.total : esc(b.paid)}"></label>
 <label class="f sp">Customer WhatsApp no. (optional)<input id="bph" inputmode="tel" placeholder="10 digit mobile" value="${esc(b.ph)}"></label>
 ${paid < tt.total ? `<label class="f sp">Customer name (for dues)<input id="bcust" value="${esc(b.cust)}"></label>` : ''}</div>
 ${paid < tt.total ? `<p class="pill w">Balance ${rs(tt.total - paid)} goes to pending dues</p>` : paid > tt.total ? `<p class="pill ok">Return change ${rs(paid - tt.total)}</p>` : ''}
 <div class="row" style="margin-top:12px"><button class="btn" data-act="bsplitbill">Split bill</button><span class="sp"></span><button class="btn p" data-act="bsave" ${items.length ? '' : 'disabled'}>Save &amp; print</button></div>`;
}
function bilSearchRes() {
  const q = S.bil.q.trim().toLowerCase(), r = $('#bres'); if (!r) return; if (!q) { r.hidden = true; return; }
  const l = D.menu.filter(m => m.on && (m.en.toLowerCase().includes(q) || (m.hi || '').includes(q) || String(m.code) === q)).slice(0, 8);
  r.hidden = !l.length; r.innerHTML = l.map(m => `<button data-act="badd" data-id="${m.id}"><span class="hi n" style="min-width:2.5em">#${m.code}</span><span class="sp">${esc(m.en)}</span><b class="n">${rs(m.price)}</b></button>`).join('');
}
function receipt(b) {
  const W = 42, ln = '-'.repeat(W), c = s => ' '.repeat(Math.max(0, Math.floor((W - s.length) / 2))) + s, r = (a, x) => a.slice(0, W - String(x).length - 1).padEnd(W - String(x).length) + x, st = D.set;
  const L = [c(st.shop.toUpperCase()), c('Pure Veg'), st.addr && c(st.addr), st.ph && c('Ph ' + st.ph), st.gstin && c('GSTIN: ' + st.gstin), ln,
    r('Bill ' + b.no + '  ' + b.table, new Date(b.ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })), ln, r('Item              Qty   Rate', 'Amount'), ln].filter(Boolean);
  b.items.forEach(l => L.push(r(l.n.slice(0, 17).padEnd(18) + String(l.qty).padStart(3) + String(l.p).padStart(7), (l.p * l.qty).toFixed(2))));
  L.push(ln, r('Subtotal', b.sub.toFixed(2))); if (b.disc) L.push(r('Discount', '-' + b.disc.toFixed(2)));
  if (b.gst) L.push(r('CGST ' + b.gstPct / 2 + '%', (b.gst / 2).toFixed(2)), r('SGST ' + b.gstPct / 2 + '%', (b.gst / 2).toFixed(2)));
  L.push(ln, r('TOTAL', 'Rs ' + b.total.toFixed(2)), r('Paid (' + b.mode + ')', b.paid.toFixed(2))); if (b.paid < b.total) L.push(r('Balance due', (b.total - b.paid).toFixed(2)));
  L.push(ln, c('Thank you! Visit again'), c('Desi Taste... Desi Style')); return L.join('\n');
}
function ebModal() {
  const e = S.eb, sub = e.items.reduce((t, l) => t + l.p * l.qty, 0), disc = Math.max(0, Math.min(sub, Math.round(+e.disc || 0))), gst = Math.round((sub - disc) * e.g) / 100, total = Math.round(sub - disc + gst);
  const paid = e.paid === '' ? total : Math.max(0, Math.round(+e.paid || 0));
  modal(`<h2>Edit bill ${e.no} · ${esc(e.table)}</h2>
  <div style="display:grid;gap:6px">${e.items.map((l, i) => `<div class="row" style="align-items:center;gap:6px"><span class="sp">${esc(l.n)}</span>
   <button class="btn s" data-act="ebq" data-i="${i}" data-d="-1" aria-label="One less">−</button><b class="n" style="min-width:2ch;text-align:center">${l.qty}</b><button class="btn s" data-act="ebq" data-i="${i}" data-d="1" aria-label="One more">+</button>
   <label class="f" style="width:84px">Rate<input class="ebp" data-i="${i}" type="number" min="0" value="${l.p}"></label><button class="btn s" style="color:var(--bad)" data-act="ebrm" data-i="${i}">Remove</button></div>`).join('') || '<p class="hi">No items left. Use Delete bill instead.</p>'}</div>
  <div style="position:relative;margin-top:8px"><label class="f">Add a dish<input id="ebq" placeholder="Search dish or number" autocomplete="off"></label><div class="res" id="ebres" hidden></div></div>
  <div class="row" style="align-items:end;margin-top:8px"><label class="f sp">Discount ₹<input id="ebDisc" type="number" min="0" value="${e.disc || 0}"></label>
   <label class="f sp">Payment<select id="ebMode">${['Cash','UPI','Card','Cash+UPI'].map(m => `<option ${m === e.mode ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
   <label class="f sp">Received ₹<input id="ebPaid" type="number" min="0" value="${e.paid === '' ? total : e.paid}"></label></div>
  ${paid < total ? `<div class="row"><label class="f sp">Customer name (for the due)<input id="ebCust" value="${esc(e.cust)}"></label><label class="f sp">Phone<input id="ebPh" inputmode="tel" value="${esc(e.ph)}"></label></div>` : ''}
  <p style="margin:8px 0" id="ebsum">Subtotal ${rs2(sub)}${disc ? ' · Discount −' + rs(disc) : ''}${gst ? ' · GST ' + rs2(gst) : ''} · <b>Total ${rs(total)}</b>${paid < total ? ' · <span class="pill w">Due ' + rs(total - paid) + '</span>' : ''}</p>
  <div class="row"><button class="btn" data-act="ebback">Back</button><span class="sp"></span><button class="btn p" data-act="ebsave2" ${e.items.length ? '' : 'disabled'}>Save changes</button></div>`);
}
function ebRead() {
  const e = S.eb; if (!e || !$('#ebDisc')) return; document.querySelectorAll('.ebp').forEach(x => { const l = e.items[+x.dataset.i]; if (l) l.p = Math.max(0, +x.value || 0); });
  e.disc = +$('#ebDisc').value || 0; e.mode = $('#ebMode').value; const pv = $('#ebPaid').value; e.paid = pv === '' ? '' : +pv; if ($('#ebCust')) { e.cust = $('#ebCust').value; e.ph = $('#ebPh').value; }
}
function ebSave() {
  ebRead(); const e = S.eb, bl = D.bills.find(x => x.no === e.no); if (!bl) { toast('This bill is no longer in today\'s list'); close(); return; }
  const sub = e.items.reduce((t, l) => t + l.p * l.qty, 0), disc = Math.max(0, Math.min(sub, Math.round(+e.disc || 0))), gst = Math.round((sub - disc) * e.g) / 100, total = Math.round(sub - disc + gst);
  const paid = Math.min(total, e.paid === '' ? total : Math.max(0, Math.round(+e.paid || 0)));
  if (paid < total && !e.cust.trim()) { toast('Enter the customer name for the balance due'); $('#ebCust')?.focus(); return; }
  const fmt = it => it.map(l => `${l.qty}× ${l.n} @${l.p}`).join(', ');
  const before = `${fmt(bl.items)}; total ${rs(bl.total)}, ${bl.mode} ${rs(bl.paid)}`, after = `${fmt(e.items)}; total ${rs(total)}, ${e.mode} ${rs(paid)}`;
  if (before === after && disc === bl.disc) { toast('Nothing changed'); return; }
  D.voids.push({ id: uid(), ts: now(), t: `Bill ${bl.no} (${bl.table}) edited. Before: ${before}. After: ${after}`, by: ME.name, why: 'Owner edit' });
  Object.assign(bl, { items: e.items.map(l => ({ ...l })), sub, disc, gst, total, paid, mode: e.mode, cust: e.cust.trim(), ph: digits(e.ph), edited: now() });
  const du = D.dues.find(d => d.bill === bl.no && !d.paidTs);
  if (paid < total) { if (du) Object.assign(du, { amt: total - paid, name: bl.cust, ph: bl.ph }); else D.dues.push({ id: uid(), name: bl.cust, ph: bl.ph, amt: total - paid, bill: bl.no, ts: now() }); }
  else if (du) D.dues = D.dues.filter(d => d !== du);
  S.eb = null; render(); toast('Bill ' + bl.no + ' updated'); billModal(bl, 'Bill');
}
function billModal(bill, title) {
  modal(`<h2>${title}</h2><div class="receipt" id="rcpt">${esc(receipt(bill))}</div>${waBox(bill)}
  ${bill.cancelled ? `<p class="pill b">Cancelled: ${esc(bill.cancelled)}</p>` : ''}
  ${isOwner() && !bill.cancelled && title === 'Bill' && D.bills.some(x => x.no === bill.no) ? `<div class="card" style="padding:10px;display:grid;gap:8px"><b>Owner: change this bill</b>
   <div class="row"><button class="btn" data-act="ebopen" data-no="${bill.no}">Edit bill</button><span class="sp"></span></div>
   <div class="row" style="align-items:end"><label class="f sp">Reason to delete<input id="ebWhy" placeholder="e.g. entered twice"></label><button class="btn" style="color:var(--bad)" data-act="ebdel" data-no="${bill.no}">Delete bill</button></div>
   <p class="hi" style="margin:0">Every edit and delete is kept in the edits list with your name.</p></div>` : ''}
  <div class="row"><button class="btn" data-act="close">Close</button><button class="btn" data-act="print">Print</button><span class="sp"></span>${can('billing') && title !== 'Bill' ? '<button class="btn p" data-act="newbill">Next counter bill</button>' : ''}</div>`);
}
function saveBill() {
  const b = S.bil, t = b.sel, items = aggItems(t); if (!items.length) { toast('Add items first'); return; }
  const tt = bilTotals(t), paid = b.paid === '' ? tt.total : Math.max(0, +b.paid);
  if (paid < tt.total && !b.cust.trim()) { toast('Enter the customer name for the balance due'); $('#bcust')?.focus(); return; }
  const o = order(t) || {}, ks = openKots(t), km = ks.filter(k => k.readyAt).map(k => (k.readyAt - k.ts) / MIN);
  const no = billNo++;
  const bill = { no, table: o.parcel ? 'Parcel ' + t.slice(1) : t, captain: o.captain || '', by: ME.name, ts: now(),
    items: items.map(l => ({ id: l.id, n: lname(l), qty: l.qty, p: lp(l) })), sub: tt.sub, disc: tt.disc, gst: tt.gst, gstPct: tt.g, total: tt.total,
    paid: Math.min(paid, tt.total), mode: b.mode === 'Split' ? 'Cash+UPI' : b.mode, cust: b.cust.trim(), ph: digits(b.ph),
    kitMin: km.length ? Math.round(km.reduce((s, x) => s + x, 0) / km.length) : null };
  D.bills.push(bill);
  if (tt.disc) D.voids.push({ id: uid(), ts: now(), t: `Discount ${rs(tt.disc)} on bill ${no} (${bill.table})`, by: ME.name, why: 'Given at billing' });
  if (bill.paid < tt.total) D.dues.push({ id: uid(), name: bill.cust, ph: bill.ph, amt: tt.total - bill.paid, bill: no, ts: now() });
  ks.forEach(k => { k.billed = no; if (k.status === 'Ready') k.status = 'Served'; });
  D.orders = D.orders.filter(x => x.table !== t);
  Object.assign(b, { sel: null, disc: 0, paid: '', cust: '', ph: '', q: '', mode: 'Cash' });
  render(); billModal(bill, `Bill ${no} saved`);
}
function newCounterBill() {
  if (!can('billing')) return; close();
  D.orders = D.orders.filter(o => !(o.parcel && !tableItems(o.table).length && o.table !== S.cap.table));
  const t = 'P' + (parcelNo++); D.orders.push({ table: t, captain: ME.name, opened: now(), billReq: false, parcel: true });
  Object.assign(S.bil, { sel: t, q: '', disc: 0, paid: '', cust: '', ph: '', mode: 'Cash' });
  if (S.view !== 'billing') { location.hash = 'billing'; return; } render(); setTimeout(() => $('#bq')?.focus(), 0);
}
function splitModal() {
  const tt = bilTotals(S.bil.sel);
  modal(`<h2>Split bill · ${esc(S.bil.sel)}</h2><p>Total ${rs(tt.total)}</p>
 <label class="f">Split equally between<select id="spn">${[2, 3, 4, 5, 6].map(n => `<option>${n}</option>`).join('')}</select></label>
 <div id="spo" class="card" style="padding:10px"></div><button class="btn" data-act="close">Close</button>`);
  const up = () => { const n = +$('#spn').value, each = Math.floor(tt.total / n), last = tt.total - each * (n - 1); $('#spo').innerHTML = Array.from({ length: n }, (_, i) => `<div class="row"><span class="sp">Person ${i + 1}</span><b class="n">${rs(i === n - 1 ? last : each)}</b></div>`).join(''); };
  $('#spn').onchange = up; up();
}

/* ---------- OWNER ---------- */
const LB = () => D.bills.filter(b => !b.cancelled);
function isToday(ts) { const d = new Date(ts); const b = BDAY ? new Date(BDAY + 'T05:00:00') : new Date(); return ts >= b.getTime(); }
function ownView() {
  const o = S.own, sales = LB().reduce((s, b) => s + b.total, 0), coll = LB().reduce((s, b) => s + b.paid, 0) + D.dues.filter(d => d.paidTs && isToday(d.paidTs)).reduce((s, d) => s + d.amt, 0), n = LB().length;
  const open = runs().filter(x => tableItems(x.table).length), openAmt = open.reduce((s, x) => s + tableTotal(x.table), 0);
  const kit = LB().map(b => b.kitMin).filter(x => x != null), avgKit = kit.length ? Math.round(kit.reduce((s, x) => s + x, 0) / kit.length) : 0;
  const tabs = [['today', 'Today'], ['days', 'Past days'], ['menu', 'Menu & prices'], ['staff', 'Staff & logins']];
  return `<section class="hero"><div class="wrap">
 <div class="row"><h1 class="sp">${rs(sales)} sales today</h1><span style="opacity:.85">${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>
 <div style="opacity:.9">${n} bill${n === 1 ? '' : 's'} closed, ${open.length} table${open.length === 1 ? '' : 's'} still eating worth ${rs(openAmt)} more. Collected ${rs(coll)}.</div>
 <div class="kpis">${[[rs(n ? sales / n : 0), 'Average bill'], [open.length + ' / ' + allTables().length, 'Tables in use'], [avgKit ? avgKit + ' min' : '–', 'Average kitchen time'], [D.voids.length, 'Edits & discounts to check']].map(([v, k]) => `<div class="kpi"><div class="v n">${v}</div><div class="k">${k}</div></div>`).join('')}</div>
 </div></section>
 <div class="wrap"><div class="quick" style="margin-top:14px">
  <a class="qbtn" href="#captain"><b>Take order</b><span>Pick a table, send to kitchen</span></a>
  <a class="qbtn" href="#billing"><b>Billing &amp; cash</b><span>Bill tables and parcels</span></a>
  <a class="qbtn" href="#kitchen"><b>Kitchen screen</b><span>See what is cooking</span></a>
  <button class="qbtn" data-act="gotab" data-t="staff"><b>Staff &amp; logins</b><span>Give IDs and PINs to your people</span></button></div>
 <div class="chips" style="margin-top:14px" role="tablist">${tabs.map(([k, t]) => `<button class="chip" role="tab" aria-selected="${o.tab === k}" aria-pressed="${o.tab === k}" data-act="otab" data-t="${k}">${t}</button>`).join('')}</div>
 ${o.tab === 'today' ? ownToday() : o.tab === 'days' ? ownDays() : o.tab === 'menu' ? ownMenu() : ownStaff()}</div>`;
}
function bars(rows, cls) { const mx = Math.max(1, ...rows.map(r => r[1])); return rows.length ? `<div class="bars">${rows.map(([k, v, lab]) => `<div class="bar"><span>${esc(k)}</span><span class="tr"><span class="fl ${cls || ''}" style="width:${(v / mx * 100).toFixed(1)}%;display:block"></span></span><b class="n">${lab ?? v}</b></div>`).join('')}</div>` : '<p class="hi">No bills yet today.</p>'; }
function ownToday() {
  const pay = {}; LB().forEach(b => { pay[b.mode] = (pay[b.mode] || 0) + b.paid; });
  const items = {}; LB().forEach(b => b.items.forEach(l => { items[l.n] = (items[l.n] || 0) + l.qty; }));
  const cap = {}; LB().forEach(b => { const k = b.captain || b.by; cap[k] = (cap[k] || 0) + b.total; });
  const hrs = {}; LB().forEach(b => { const h = new Date(b.ts).getHours(); hrs[h] = (hrs[h] || 0) + b.total; });
  const h0 = new Date().getHours(), H = []; for (let h = h0 - 7; h <= h0; h++) H.push([(h + 24) % 24, hrs[(h + 24) % 24] || 0]); const hmx = Math.max(1, ...H.map(x => x[1]));
  const wk = (WEEK ? WEEK.days.map((d, i) => [new Date(d + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short' }), WEEK.sales[i]]) : []).concat([['Today', LB().reduce((s, b) => s + b.total, 0)]]);
  const wm = Math.max(1, ...wk.map(x => x[1]));
  const late = D.kots.filter(k => (k.status === 'New' || k.status === 'Cooking') && now() - k.ts > (D.set.lateMin || 15) * MIN);
  const dues = D.dues.filter(d => !d.paidTs);
  return `<div class="grid2">
 <section class="card"><h2>Sales by hour</h2><div class="vbars">${H.map(([h, v], i) => `<div class="${i === H.length - 1 ? 'now' : ''}"><span class="n">${v ? rs(v) : ''}</span><i style="height:${(v / hmx * 100).toFixed(0)}%"></i><span>${(h % 12 || 12) + (h < 12 ? 'am' : 'pm')}</span></div>`).join('')}</div></section>
 <section class="card"><h2>Last 7 days</h2><div class="vbars">${wk.map(([d, v], i) => `<div class="${i === wk.length - 1 ? 'now' : ''}"><span class="n">${v ? '₹' + (v / 1000).toFixed(1) + 'k' : ''}</span><i style="height:${(v / wm * 100).toFixed(0)}%"></i><span>${d}</span></div>`).join('')}</div></section>
 <section class="card"><h2>Money received</h2>${bars(Object.entries(pay).map(([k, v]) => [k, v, rs(v)]), 'gd')}
  <p style="margin:12px 0 0">Pending dues: <b>${rs(dues.reduce((s, d) => s + d.amt, 0))}</b> from ${dues.length} customer${dues.length === 1 ? '' : 's'}</p></section>
 <section class="card"><h2>Best‑selling dishes</h2>${bars(Object.entries(items).sort((a, b) => b[1] - a[1]).slice(0, 6))}</section>
 <section class="card"><h2>Live tables</h2><div class="log">${runs().filter(x => tableItems(x.table).length).map(x => `<div><b style="min-width:44px">${esc(x.table)}</b><span class="sp">${esc(x.captain)} · ${ago(x.opened)}${x.billReq ? ' · <span class="pill b">bill asked</span>' : ''}</span><b class="n">${rs(tableTotal(x.table))}</b></div>`).join('') || '<p class="hi">No tables open.</p>'}</div>
  ${late.length ? `<p class="pill b" style="margin-top:10px">${late.length} KOT late in kitchen (over ${D.set.lateMin || 15} min): ${late.map(k => esc(k.table)).join(', ')}</p>` : ''}</section>
 <section class="card"><h2>Sales by order taker</h2>${bars(Object.entries(cap).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v, rs(v)]))}</section>
 <section class="card" style="grid-column:1/-1"><h2>Edits, removed items and discounts</h2><p class="hi" style="margin:4px 0 8px">Anything taken off after it went to the kitchen, every discount and every price change shows here with who did it.</p>
 <div class="log">${D.voids.slice().sort((a, b) => b.ts - a.ts).map(v => `<div><time>${hm(v.ts)}</time><span class="sp">${esc(v.t)} <span class="hi">· ${esc(v.by)} · “${esc(v.why)}”</span></span></div>`).join('') || '<p class="hi">Nothing today.</p>'}</div></section>
 <section class="card" style="grid-column:1/-1"><h2>Bills today</h2><div class="scroll"><table><thead><tr><th>No</th><th>Time</th><th>Table</th><th>By</th><th>Mode</th><th class="r">Total</th><th></th></tr></thead><tbody>
 ${D.bills.slice().reverse().map(b => `<tr><td class="n">${b.no}</td><td>${hm(b.ts)}</td><td>${esc(b.table)}</td><td>${esc(b.captain || b.by)}</td><td>${b.cancelled ? '<span class="pill b">Cancelled</span>' : esc(b.mode) + (b.paid < b.total ? ' <span class="pill w">due</span>' : '')}</td><td class="r n">${rs(b.total)}</td><td class="r"><button class="btn s" data-act="showbill" data-no="${b.no}">View</button></td></tr>`).join('') || '<tr><td colspan="7" class="hi">No bills yet today.</td></tr>'}</tbody></table></div></section>
 </div>`;
}
function ownDays() {
  const days = STATS ? Object.entries(STATS.days) : [];
  const months = STATS ? Object.entries(STATS.months).filter(([, m]) => m.sales).sort() : [];
  return `<div class="grid2"><section class="card" style="grid-column:1/-1"><h2>Past days</h2><p class="hi">Each day closes at 5 AM and is kept on the server.</p>
 ${days.length ? `<div class="scroll"><table><thead><tr><th>Day</th><th class="r">Bills</th><th class="r">Sales</th><th class="r">Collected</th><th></th></tr></thead><tbody>
 ${days.map(([d, t]) => `<tr><td>${new Date(d + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</td><td class="r n">${t.bills}</td><td class="r n">${rs(t.sales)}</td><td class="r n">${rs(t.coll)}</td><td class="r"><button class="btn s" data-act="dayview" data-d="${esc(d)}">Open</button></td></tr>`).join('')}</tbody></table></div>` : '<p>Day totals appear here from tomorrow.</p>'}
 ${months.length ? `<h3 style="margin-top:14px">Months</h3>${bars(months.map(([m, t]) => [new Date(m + '-01T12:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }), t.sales, rs(t.sales)]), 'gd')}` : ''}
 <div class="row" style="margin-top:12px"><button class="btn" data-act="backup">Download full backup</button></div></section></div>`;
}
async function dayView(d) {
  try {
    const { rec } = await api('history', null, '&day=' + encodeURIComponent(d)); if (!rec) { toast('Nothing saved for that day'); return; }
    modal(`<h2>Bills on ${new Date(d + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</h2><div class="scroll" style="max-height:55vh;overflow:auto"><table><tbody>
    ${(rec.bills || []).map(b => `<tr><td class="n">${esc(b.no)}</td><td>${hm(b.ts)}</td><td>${esc(b.table)}</td><td>${esc(b.mode)}</td><td class="r n">${rs(b.total)}</td></tr>`).join('') || '<tr><td>None</td></tr>'}</tbody></table></div><button class="btn" data-act="close">Close</button>`);
  } catch (e) { if (!e.status) toast('Needs internet to open past days'); }
}
function ownMenu() {
  const q = S.own.q.toLowerCase();
  return `<section class="card" style="margin-top:16px"><div class="row"><h2 class="sp">Menu & prices</h2><input id="oq" type="search" placeholder="Search" value="${esc(S.own.q)}" style="max-width:260px" aria-label="Search menu"></div>
 <p class="hi">Change a price and it applies to new orders at once. Switch a dish off when it is finished for the day.</p>
 <form id="addDish" class="row" style="margin:10px 0;align-items:end"><label class="f sp">New dish (English)<input id="adEn" required></label><label class="f sp">हिंदी नाम<input id="adHi"></label>
 <label class="f">Section<select id="adCat">${CATS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label><label class="f">Price ₹<input id="adPr" type="number" min="0" required style="width:100px"></label><button class="btn p" type="submit">Add dish</button></form>
 <div class="scroll"><table class="mtab stack"><thead><tr><th>#</th><th>Dish</th><th>Section</th><th>Price ₹</th><th>On menu</th><th></th></tr></thead><tbody>
 ${D.menu.filter(m => !q || m.en.toLowerCase().includes(q) || (m.hi || '').includes(q)).map(m => `<tr><td class="n">${m.code}</td><td>${esc(m.en)}<div class="hi">${esc(m.hi || '')}${m.vars ? ' · ' + m.vars.map(v => esc(v.n) + ' ' + v.p).join(' / ') : ''}</div></td><td>${(CATS.find(c => c[0] === m.cat) || ['', ''])[1]}</td>
  <td><input type="number" min="0" value="${m.price}" data-act="price" data-id="${m.id}" aria-label="Price of ${esc(m.en)}"></td><td><input type="checkbox" class="sw" ${m.on ? 'checked' : ''} data-act="onoff" data-id="${m.id}" aria-label="${esc(m.en)} available"></td><td><button class="btn s" data-act="dedit" data-id="${m.id}">Edit</button></td></tr>`).join('')}
 </tbody></table></div></section>`;
}
function dishModal(m) {
  modal(`<h2>Edit dish #${m.code}</h2><label class="f">Name<input id="deEn" value="${esc(m.en)}"></label><label class="f">हिंदी नाम<input id="deHi" value="${esc(m.hi || '')}"></label>
  <div class="row"><label class="f sp">Section<select id="deCat">${CATS.map(([k, n]) => `<option value="${k}" ${k === m.cat ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
  <label class="f sp">Kitchen station<select id="deSt">${Object.entries(STN).map(([k, n]) => `<option value="${k}" ${k === stationOf(m) ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
  <label class="f">Price ₹<input id="dePr" type="number" min="0" value="${m.price}"></label>
  <label class="f">Choices with price (optional)<input id="deVars" value="${esc(m.vars ? m.vars.map(v => v.n + ':' + v.p).join(', ') : '')}" placeholder="e.g. Plain:10, Butter:15"></label>
  <div class="row"><button class="btn" data-act="ddel" data-id="${m.id}" style="color:var(--bad)">Remove dish</button><span class="sp"></span><button class="btn" data-act="close">Cancel</button><button class="btn p" data-act="dsave" data-id="${m.id}">Save</button></div>`);
}
function shopText() {
  if (SHOP && SHOP.local) return `<p>You are on the shop PC program. Waiters and the kitchen open this address on the shop Wi‑Fi:</p>${(SHOP.addrs || []).map(a => `<p style="font-size:20px;font-weight:700;margin:4px 0">${esc(a)}</p>`).join('') || '<p class="hi">No Wi‑Fi address found. Check the PC is connected to the shop Wi‑Fi.</p>'}
   <p>Online copy: ${!SHOP.cloud ? 'not set up' : SHOP.ok ? 'up to date, last ' + hm(SHOP.last) : 'waiting for internet' + (SHOP.last ? ', last saved ' + new Date(SHOP.last).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '')}. Everything keeps working without internet.</p>`;
  const seen = SHOP && SHOP.seen;
  return `<p>The shop PC program keeps the restaurant working on Wi‑Fi without internet and copies everything here when the internet is on.</p><p>${seen ? 'Shop PC last copied its data: <b>' + new Date(seen * 1000).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + '</b>' : 'The shop PC program has not connected yet.'}</p>`;
}
function ownStaff() {
  const st = D.set;
  return `<div class="grid2">
 <section class="card" style="grid-column:1/-1"><h2>Who can log in</h2><p class="hi">Only the logins below can open the system. You can add, rename, move to another screen, change the PIN of, switch off or remove any login. Each person has their own PIN, so every order, edit and discount shows who did it. A new PIN or switching a login off signs that person out at once.</p>
 <div class="scroll"><table class="stack utab"><thead><tr><th>Name</th><th>Login ID</th><th>Screen</th><th>On</th><th></th></tr></thead><tbody>
 ${D.users.map((u, i) => `<tr><td><input value="${esc(u.name)}" data-act="uname" data-i="${i}" aria-label="Name" style="min-height:38px;padding:4px 8px"></td><td class="n">${esc(u.id)}</td><td>${u.role === 'owner' ? 'Owner' : `<select data-act="urole" data-i="${i}" aria-label="Screen" style="min-height:38px;padding:4px 8px">${['captain','cashier','kitchen'].map(r => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${ROLE_NAME[r]}</option>`).join('')}</select>`}</td>
  <td>${u.role === 'owner' ? '<span class="pill ok">Always</span>' : `<input type="checkbox" class="sw" ${u.on !== false ? 'checked' : ''} data-act="uon" data-i="${i}" aria-label="${esc(u.name)} can log in">`}</td>
  <td class="r"><div class="row" style="justify-content:flex-end;gap:6px"><button class="btn s" data-act="upin" data-i="${i}">Change PIN</button>${u.role === 'owner' ? '' : `<button class="btn s" data-act="udel" data-i="${i}">Remove</button>`}</div></td></tr>`).join('')}</tbody></table></div>
 <form id="addUser" class="row" style="margin-top:12px;align-items:end"><label class="f sp">Name<input id="auName" required placeholder="e.g. Ramesh"></label><label class="f sp">Login ID<input id="auId" required placeholder="e.g. ramesh or mobile no." autocapitalize="none"></label>
 <label class="f sp">PIN (6 to 8 digits)<input id="auPin" inputmode="numeric" placeholder="leave empty for a random PIN"></label>
 <label class="f">Job<select id="auRole"><option value="cashier">Reception / billing (takes orders and cash)</option><option value="captain">Waiter (takes orders)</option><option value="kitchen">Kitchen</option></select></label><button class="btn p" type="submit">Add login</button></form></section>
 <section class="card"><h2>Bill details</h2><form id="setForm" style="display:grid;gap:10px;margin-top:8px">
 <label class="f">Restaurant name<input id="sShop" value="${esc(st.shop)}"></label><label class="f">Address<input id="sAddr" value="${esc(st.addr)}"></label>
 <label class="f">Phone on bill<input id="sPh" value="${esc(st.ph)}"></label><label class="f">GSTIN<input id="sGstin" value="${esc(st.gstin)}" placeholder="Leave empty if none"></label>
 <label class="f">GST on bill (%)<select id="sGst">${[0, 5, 12, 18].map(g => `<option ${g === +st.gst ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
 <label class="f">Mark a KOT late after (minutes)<input id="sLate" type="number" min="5" value="${st.lateMin || 15}"></label><button class="btn p" type="submit">Save</button></form></section>
 <section class="card"><h2>Tables</h2><p class="hi">One line per area: area name, colon, then table names.</p><form id="tblForm" style="display:grid;gap:10px">
 <textarea id="tblTxt" rows="5" style="font-size:16px">${esc(D.areas.map(([a, t]) => a + ': ' + t.join(' ')).join('\n'))}</textarea><button class="btn p" type="submit">Save tables</button></form>
 <h2 style="margin-top:18px">Shop PC and internet</h2>${shopText()}</section>
 </div>`;
}

/* ---------- actions ---------- */
function addDraft(id) { const m = M(id); if (!m || !m.on) return; const c = S.cap, v = m.vars ? m.vars[0].n : null; const ex = c.draft.find(l => l.id === id && l.v === v && !l.note); ex ? ex.qty++ : c.draft.push({ id, qty: 1, v, note: '' }); }
function refreshCapList() {
  const c = S.cap, el = $('#clist'); if (!el) return render(); el.innerHTML = capList(capMenu());
  const bar = $('.cartbar'), n = c.draft.reduce((s, l) => s + l.qty, 0), amt = c.draft.reduce((s, l) => s + lp(l) * l.qty, 0);
  if (!!bar !== !!c.draft.length) return keepFocus(render);
  if (bar) bar.querySelector('b').textContent = `${n} item${n > 1 ? 's' : ''} · ${rs(amt)}`;
}
function keepFocus(fn) { const a = document.activeElement, id = a && a.id, pos = a && a.selectionStart; fn(); if (id) { const e = document.getElementById(id); if (e) { e.focus(); try { e.setSelectionRange(pos, pos); } catch (_) {} } } }
function newPin() { return String(Math.floor(Math.random() * 1e6)).padStart(6, '0'); }
function list86() { const q = ($('#q86')?.value || '').toLowerCase(); $('#l86').innerHTML = D.menu.filter(m => m.on && (!q || m.en.toLowerCase().includes(q) || (m.hi || '').includes(q))).slice(0, 30).map(m => `<button class="btn" style="justify-content:flex-start" data-act="set86" data-id="${m.id}">${esc(m.en)} <span class="hi">${esc(m.hi || '')}</span></button>`).join(''); }
const K = no => D.kots.find(x => x.no === +no);

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el || !ME) return; const a = el.dataset.act, c = S.cap, b = S.bil;
  if (el.tagName === 'INPUT') return;
  switch (a) {
    case 'opent': c.table = el.dataset.t; c.draft = []; c.q = ''; c.cat = 'all'; render(); break;
    case 'newparcel': { const t = 'P' + (parcelNo++); D.orders.push({ table: t, captain: ME.name, opened: now(), billReq: false, parcel: true }); c.table = t; c.draft = []; render(); break; }
    case 'back': if (c.draft.length) { modal(`<h2>Leave without sending?</h2><p>${c.draft.reduce((s, l) => s + l.qty, 0)} items are not sent to the kitchen yet.</p><div class="row"><button class="btn" data-act="close">Stay</button><span class="sp"></span><button class="btn p" data-act="discard">Throw away</button></div>`); break; }
    // fall through
    case 'discard': close(); c.draft = []; { const o = order(c.table); if (o && !tableItems(c.table).length) D.orders = D.orders.filter(x => x !== o); } c.table = null; render(); break;
    case 'ccat': c.cat = el.dataset.c; render(); break;
    case 'cadd': addDraft(el.dataset.id); refreshCapList(); break;
    case 'cminus': { const i = c.draft.map(l => l.id).lastIndexOf(el.dataset.id); if (i > -1) { c.draft[i].qty--; if (!c.draft[i].qty) c.draft.splice(i, 1); } refreshCapList(); break; }
    case 'review': capReview(); break;
    case 'rplus': c.draft[+el.dataset.i].qty++; capReview(); break;
    case 'rminus': { const i = +el.dataset.i; c.draft[i].qty--; if (!c.draft[i].qty) c.draft.splice(i, 1); if (c.draft.length) capReview(); else { close(); render(); } break; }
    case 'rvar': c.draft[+el.dataset.i].v = el.dataset.v; capReview(); break;
    case 'rnote': { const l = c.draft[+el.dataset.i], t = el.dataset.t, p = l.note ? l.note.split(', ') : []; l.note = (p.includes(t) ? p.filter(x => x !== t) : [...p, t]).join(', '); capReview(); break; }
    case 'sendkot': { const nos = sendKot(c.table, c.draft, ME.name, $('#knote').value.trim()); close(); toast(`Sent to kitchen: KOT ${nos.join(', ')}`); c.draft = []; c.table = null; render(); break; }
    case 'gobill': { if (c.draft.length) { toast('Send the new items to the kitchen first'); break; } const t = el.dataset.t; c.table = null; Object.assign(b, { sel: t, disc: 0, paid: '', cust: '', ph: '', q: '', mode: 'Cash' }); location.hash === '#billing' ? render() : (location.hash = 'billing'); break; }
    case 'gotab': S.own.tab = el.dataset.t; location.hash === '#owner' ? render() : (location.hash = 'owner'); break;
    case 'askbill': ensureOrder(c.table).billReq = true; toast('Billing counter told: ' + c.table + ' wants the bill'); c.table = null; render(); break;
    case 'served': { const k = K(el.dataset.no); if (k) k.status = 'Served'; render(); break; }
    case 'close': close(); if (dirtyView) safeRender(); break;
    case 'print': window.print(); break;
    case 'kst': S.kit.st = el.dataset.s; render(); break;
    case 'kdone': { const k = K(el.dataset.no), i = k.items[+el.dataset.j]; i.done = !i.done; if (k.status === 'New') { k.status = 'Cooking'; k.started = now(); } render(); break; }
    case 'kstart': { const k = K(el.dataset.no); k.status = 'Cooking'; k.started = now(); render(); break; }
    case 'kready': { const k = K(el.dataset.no); k.status = 'Ready'; k.readyAt = now(); k.items.forEach(i => i.done = true); toast(`${k.captain} told: ${k.table} is ready`); render(); break; }
    case 'mark86': modal(`<h2>Mark a dish finished</h2><input id="q86" type="search" placeholder="Search dish"><div id="l86" style="display:grid;gap:4px;max-height:50vh;overflow:auto"></div><button class="btn" data-act="close">Done</button>`); list86(); break;
    case 'set86': M(el.dataset.id).on = false; close(); toast(M(el.dataset.id).en + ' marked finished'); render(); break;
    case 'toggleon': M(el.dataset.id).on = true; render(); break;
    case 'bsel': b.sel = el.dataset.t; Object.assign(b, { disc: 0, paid: '', cust: '', ph: '', q: '', mode: 'Cash' }); render(); break;
    case 'newbill': newCounterBill(); break;
    case 'badd': { const m = M(el.dataset.id); sendKot(b.sel, [{ id: m.id, qty: 1, v: m.vars ? m.vars[0].n : null, note: '' }], ME.name); b.q = ''; b.paid = ''; render(); toast(m.en + ' added and sent to kitchen'); setTimeout(() => $('#bq')?.focus(), 0); break; }
    case 'bdel': { const [id, v] = el.dataset.k.split('|');
      modal(`<h2>Remove 1 × ${esc(lname({ id, v: v || null }))}?</h2><p class="hi">This item already went to the kitchen. The owner will see who removed it and why.</p>
      <div class="chips">${['Customer changed order', 'Wrong item entered', 'Quality complaint', 'Not served'].map(r => `<button class="chip" data-act="bdelok" data-k="${esc(el.dataset.k)}" data-r="${r}">${r}</button>`).join('')}</div><button class="btn" data-act="close">Cancel</button>`); break; }
    case 'bdelok': { const [id, v] = el.dataset.k.split('|'); const ks = openKots(b.sel).slice().reverse();
      for (const k of ks) { const it = k.items.find(x => x.id === id && (x.v || '') === v && x.qty > 0); if (it) { it.qty--; break; } }
      D.voids.push({ id: uid(), ts: now(), t: `Removed 1 × ${lname({ id, v: v || null })} from ${b.sel} after it went to the kitchen`, by: ME.name, why: el.dataset.r }); b.paid = ''; close(); render(); break; }
    case 'bmode': b.mode = el.dataset.m; render(); break;
    case 'bsplitbill': splitModal(); break;
    case 'bsave': saveBill(); break;
    case 'duepaid': { const d = D.dues.find(x => x.id === el.dataset.id); if (d) { d.paidTs = now(); toast(rs(d.amt) + ' received from ' + d.name); } render(); break; }
    case 'showbill': { const bl = D.bills.find(x => x.no === +el.dataset.no); if (bl) billModal(bl, 'Bill'); break; }
    case 'ebopen': { const bl = D.bills.find(x => x.no === +el.dataset.no); if (!bl) break;
      S.eb = { no: bl.no, table: bl.table, items: bl.items.map(l => ({ ...l })), disc: bl.disc || 0, g: bl.gstPct || 0, mode: bl.mode, paid: bl.paid, cust: bl.cust || '', ph: bl.ph || '' }; ebModal(); break; }
    case 'ebq': { ebRead(); const l = S.eb.items[+el.dataset.i]; l.qty = Math.max(1, l.qty + +el.dataset.d); S.eb.paid = ''; ebModal(); break; }
    case 'ebrm': ebRead(); S.eb.items.splice(+el.dataset.i, 1); S.eb.paid = ''; ebModal(); break;
    case 'ebadd': { ebRead(); const m = M(el.dataset.id); if (!m) break; const l = S.eb.items.find(x => x.id === m.id && x.p === m.price); if (l) l.qty++; else S.eb.items.push({ id: m.id, n: m.en, qty: 1, p: m.price }); S.eb.paid = ''; ebModal(); break; }
    case 'ebsave2': ebSave(); break;
    case 'ebback': { const bl = D.bills.find(x => x.no === S.eb.no); S.eb = null; bl ? billModal(bl, 'Bill') : close(); break; }
    case 'ebdel': { const bl = D.bills.find(x => x.no === +el.dataset.no), why = $('#ebWhy').value.trim(); if (!bl) break; if (!why) { toast('Write the reason first'); $('#ebWhy').focus(); break; }
      if (!confirm(`Delete bill ${bl.no} (${bl.table}, ${rs(bl.total)})? It will leave today's sales.`)) break;
      D.bills = D.bills.filter(x => x !== bl); D.dues = D.dues.filter(d => !(d.bill === bl.no && !d.paidTs));
      D.voids.push({ id: uid(), ts: now(), t: `Bill ${bl.no} (${bl.table}, ${rs(bl.total)}, ${bl.mode}) deleted. It had: ${bl.items.map(l => `${l.qty}× ${l.n} @${l.p}`).join(', ')}`, by: ME.name, why });
      close(); toast('Bill ' + bl.no + ' deleted'); render(); break; }
    case 'dedit': dishModal(M(el.dataset.id)); break;
    case 'dsave': { const m = M(el.dataset.id), en = $('#deEn').value.trim(); if (!en) { toast('Name is needed'); break; }
      const vars = $('#deVars').value.split(',').map(x => x.split(':')).filter(p => p[0].trim()).map(([n, pr]) => ({ n: n.trim(), p: Math.max(0, Math.round(+pr || +$('#dePr').value || 0)) }));
      const old = m.en + ' ' + rs(m.price); Object.assign(m, { en, hi: $('#deHi').value.trim(), cat: $('#deCat').value, st: $('#deSt').value, price: Math.max(0, Math.round(+$('#dePr').value || 0)), vars: vars.length ? vars : null });
      D.voids.push({ id: uid(), ts: now(), t: `Dish changed: ${old} → ${m.en} ${rs(m.price)}`, by: ME.name, why: 'Menu update' }); close(); toast('Saved'); render(); break; }
    case 'ddel': { const m = M(el.dataset.id); if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'Tap again to remove'; break; }
      D.menu = D.menu.filter(x => x !== m); D.voids.push({ id: uid(), ts: now(), t: `Dish removed from menu: ${m.en}`, by: ME.name, why: 'Menu update' }); close(); toast(m.en + ' removed'); render(); break; }
    case 'udel': { const u = D.users[+el.dataset.i]; if (u.role === 'owner') break; if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'Tap again'; break; }
      D.users.splice(+el.dataset.i, 1); toast(u.name + ' removed'); render(); break; }
    case 'upinset': { const u = D.users[+el.dataset.i], p = $('#upIn').value.trim(); if (!/^\d{6,8}$/.test(p)) { toast('PIN must be 6 to 8 digits'); break; }
      if (D.users.some(x => x !== u && x.pin === p)) { toast('Choose a different PIN'); break; } u.pin = p; close(); toast('PIN changed for ' + u.name); render(); break; }
    case 'otab': S.own.tab = el.dataset.t; render(); break;
    case 'dayview': dayView(el.dataset.d); break;
    case 'backup': backup(); break;
    case 'upin': { const u = D.users[+el.dataset.i]; modal(`<h2>New PIN for ${esc(u.name)}</h2><p>Login ID <b>${esc(u.id)}</b></p><label class="f">PIN (6 to 8 digits)<input id="upIn" inputmode="numeric" value="${newPin()}" style="font-size:24px;letter-spacing:.1em"></label><p class="hi">Note it down before saving. The old PIN stops working at once and the person is signed out.</p><div class="row"><button class="btn" data-act="close">Cancel</button><span class="sp"></span><button class="btn p" data-act="upinset" data-i="${el.dataset.i}">Save PIN</button></div>`); break; }
    case 'logout': logout(); break;
  }
});
document.addEventListener('input', e => {
  const t = e.target; if (!ME) return;
  if (t.id === 'cq') { S.cap.q = t.value; refreshCapList(); }
  else if (t.id === 'bq') { S.bil.q = t.value; bilSearchRes(); }
  else if (t.id === 'ebq') { const q = t.value.trim().toLowerCase(), r = $('#ebres'); const l = q ? D.menu.filter(m => m.en.toLowerCase().includes(q) || (m.hi || '').includes(q) || String(m.code) === q).slice(0, 6) : [];
    r.hidden = !l.length; r.innerHTML = l.map(m => `<button data-act="ebadd" data-id="${m.id}"><span class="hi n" style="min-width:2.5em">#${m.code}</span><span class="sp">${esc(m.en)}</span><b class="n">${rs(m.price)}</b></button>`).join(''); }
  else if (t.id === 'ebDisc' || t.id === 'ebPaid' || t.classList.contains('ebp')) { ebRead(); const e = S.eb, sub = e.items.reduce((x, l) => x + l.p * l.qty, 0), disc = Math.max(0, Math.min(sub, Math.round(+e.disc || 0))), gst = Math.round((sub - disc) * e.g) / 100, total = Math.round(sub - disc + gst), paid = e.paid === '' ? total : Math.round(+e.paid || 0);
    $('#ebsum').innerHTML = `Subtotal ${rs2(sub)}${disc ? ' · Discount −' + rs(disc) : ''}${gst ? ' · GST ' + rs2(gst) : ''} · <b>Total ${rs(total)}</b>${paid < total ? ' · <span class="pill w">Due ' + rs(total - paid) + '</span> (tap + or − to add the customer name)' : ''}`; }
  else if (t.id === 'bdisc') { S.bil.disc = +t.value || 0; S.bil.paid = ''; keepFocus(render); }
  else if (t.id === 'bpaid') { S.bil.paid = t.value; keepFocus(render); }
  else if (t.id === 'bcust') S.bil.cust = t.value;
  else if (t.id === 'bph') S.bil.ph = t.value;
  else if (t.id === 'oq') { S.own.q = t.value; keepFocus(render); }
  else if (t.id === 'q86') list86();
  else if (t.id === 'waph') { const bl = D.bills.find(x => x.no === +t.dataset.bill), a = $('#wago'), ph = digits(t.value); if (!bl) return; if (bl.ph !== ph && ph.length === 10) { bl.ph = ph; schedulePush(); }
    if (ph.length === 10) { a.href = waLink(ph, waText(bl)); a.removeAttribute('aria-disabled'); } else { a.removeAttribute('href'); a.setAttribute('aria-disabled', 'true'); } }
});
document.addEventListener('change', e => {
  const t = e.target; if (!ME) return;
  if (t.id === 'bdtype') { S.bil.dtype = t.value; render(); }
  else if (t.dataset.act === 'price') { const m = M(t.dataset.id), p = Math.max(0, Math.round(+t.value || 0)); if (p === m.price) return;
    D.voids.push({ id: uid(), ts: now(), t: `Price of ${m.en} changed ${rs(m.price)} → ${rs(p)}`, by: ME.name, why: 'Menu update' });
    if (m.vars && m.vars.every(v => v.p === m.price)) m.vars.forEach(v => v.p = p); else if (m.vars) m.vars[0].p = p; m.price = p; toast(m.en + ' now ' + rs(p)); schedulePush(); }
  else if (t.dataset.act === 'onoff') { M(t.dataset.id).on = t.checked; toast(M(t.dataset.id).en + (t.checked ? ' back on the menu' : ' marked finished')); schedulePush(); }
  else if (t.dataset.act === 'uname') { const u = D.users[+t.dataset.i]; if (t.value.trim()) { u.name = t.value.trim(); schedulePush(); } }
  else if (t.dataset.act === 'urole') { const u = D.users[+t.dataset.i]; u.role = t.value; toast(u.name + ' now uses ' + ROLE_NAME[t.value]); schedulePush(); }
  else if (t.dataset.act === 'uon') { D.users[+t.dataset.i].on = t.checked; toast(D.users[+t.dataset.i].name + (t.checked ? ' can log in' : ' can no longer log in')); schedulePush(); }
});
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target; if (!ME && f.id !== 'loginForm') return;
  if (f.id === 'loginForm') doLogin(f);
  else if (f.id === 'addDish') { const m = { id: 'm' + uid(), code: menuNo++, en: $('#adEn').value.trim(), hi: $('#adHi').value.trim(), price: Math.max(0, Math.round(+$('#adPr').value || 0)), cat: $('#adCat').value, vars: null, on: true }; m.st = CAT_STN[m.cat] || 'main';
    D.menu.push(m); D.voids.push({ id: uid(), ts: now(), t: `New dish ${m.en} at ${rs(m.price)}`, by: ME.name, why: 'Menu update' }); toast(m.en + ' added as #' + m.code); render(); }
  else if (f.id === 'addUser') { const id = $('#auId').value.trim().toLowerCase().replace(/\s+/g, ''); if (!/^[a-z0-9._-]{3,30}$/.test(id)) { toast('Login ID: 3 to 30 letters or numbers, no spaces'); return; }
    if (D.users.some(u => u.id === id)) { toast('That login ID is already used'); return; }
    const pp = $('#auPin').value.trim(); if (pp && !/^\d{6,8}$/.test(pp)) { toast('PIN must be 6 to 8 digits'); return; } if (pp && D.users.some(x => x.pin === pp)) { toast('Choose a different PIN'); return; }
    const p = pp || newPin(), u = { id, name: $('#auName').value.trim(), role: $('#auRole').value, on: true, pin: p }; D.users.push(u); render();
    modal(`<h2>Login added</h2><p>${esc(u.name)}: login ID <b>${esc(id)}</b>, PIN <b style="font-size:26px;letter-spacing:.1em">${p}</b></p><p class="hi">Note it down now. It is not shown again.</p><button class="btn p" data-act="close">Done</button>`); }
  else if (f.id === 'setForm') { Object.assign(D.set, { shop: $('#sShop').value.trim() || D.set.shop, addr: $('#sAddr').value.trim(), ph: $('#sPh').value.trim(), gstin: $('#sGstin').value.trim().toUpperCase(), gst: +$('#sGst').value, lateMin: Math.max(5, +$('#sLate').value || 15) }); toast('Saved'); render(); }
  else if (f.id === 'tblForm') { const areas = $('#tblTxt').value.split('\n').map(l => l.split(':')).filter(p => p.length > 1 && p[0].trim()).map(([a, ...r]) => [a.trim(), r.join(':').split(/[\s,]+/).map(x => x.trim().toUpperCase()).filter(Boolean)]).filter(a => a[1].length);
    if (!areas.length) { toast('Add at least one area with tables'); return; } D.areas = areas; toast('Tables saved'); render(); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'F2' && ME && can('billing')) { e.preventDefault(); newCounterBill(); }
  if (e.key === 'Escape' && $('#mdl')) close();
  if (e.key === 'Enter' && e.target.id === 'bq') { const f = $('#bres button'); if (f) { e.preventDefault(); f.click(); } }
});
addEventListener('hashchange', route);
setInterval(() => { if (ME && (S.view === 'kitchen' || S.view === 'captain') && !busyTyping()) render(); }, 30000);

/* ---------- server, saving and working without internet ---------- */
async function api(a, body, raw) {
  const r = await fetch(API + '?a=' + a + (raw || ''), { method: body != null ? 'POST' : 'GET', cache: 'no-store',
    headers: { 'X-Token': TOKEN || '', 'Content-Type': 'application/json' }, body: body != null ? (typeof body === 'string' ? body : ser(body)) : undefined });
  const txt = await r.text(); let p = {};
  try { p = JSON.parse(txt); } catch (e) { const er = new Error('Server error'); er.status = r.status || 500; throw er; }
  if (r.status === 401 && a !== 'login') { signedOut(); throw new Error('login'); }
  if (!r.ok) { const e = new Error(p.error || 'Server error'); e.status = r.status; throw e; }
  return p;
}
function writable(k) { const w = WKEYS[ME.role]; return KEYS.includes(k) && (w === null ? true : w.includes(k)); }
function collect() { if (KEYS.includes('ctr')) { const c = { kot: kotNo, bill: billNo, parcel: parcelNo, menu: menuNo }, o = D.ctr || {}; if (Object.keys(c).some(k => +o[k] !== c[k])) D.ctr = { ...o, ...c }; } }
function pending() { if (!ME) return []; collect(); return KEYS.filter(k => writable(k) && ser(D[k]) !== SNAP[k]); }
function bindGlobals() {
  const c = D.ctr || {}, mx = (a, f) => (a || []).reduce((m, x) => Math.max(m, +x[f] || 0), 0);
  kotNo = Math.max(kotNo, c.kot || 0, mx(D.kots, 'no') + 1); billNo = Math.max(billNo, c.bill || 0, mx(D.bills, 'no') + 1);
  parcelNo = Math.max(parcelNo, c.parcel || 0); menuNo = Math.max(menuNo, c.menu || 0, mx(D.menu, 'code') + 1);
}
function applyPayload(p, sent) {
  let changed = false; REV = p.rev; if (p.shop) SHOP = p.shop; if (p.license) LIC = p.license; if (p.stats) STATS = p.stats; if (p.week) WEEK = p.week;
  if (p.day && p.day !== BDAY) { BDAY = p.day; changed = true; }
  for (const k of Object.keys(p.data || {})) {
    const sv = ser(p.data[k]); if (!KEYS.includes(k)) KEYS.push(k); const local = ser(D[k]);
    if (sent && k in sent) { if (local === sent[k]) { if (local !== sv) changed = true; D[k] = p.data[k]; SNAP[k] = sv; } else SNAP[k] = sent[k]; }
    else if (SNAP[k] === undefined || local === SNAP[k]) { if (local !== sv) changed = true; D[k] = p.data[k]; SNAP[k] = sv; }
  }
  bindGlobals(); saveLocal(); return changed;
}
function saveLocal() { if (ME) LS.set('acc', ser({ D, SNAP, KEYS, REV, BDAY, ME, LIC, STATS, WEEK, ctr: { kotNo, billNo, parcelNo, menuNo } })); }
function schedulePush(ms) { if (!ME) return; saveLocal(); clearTimeout(pushTimer); pushTimer = setTimeout(push, ms ?? 300); }
async function push() {
  if (pushing || !TOKEN || !ME) return;
  const ks = pending(); if (!ks.length) { setNet(); return; }
  pushing = true; setNet('saving'); const sent = {}; ks.forEach(k => sent[k] = ser(D[k]));
  const body = '{"changes":{' + ks.map(k => JSON.stringify(k) + ':{"base":' + (SNAP[k] ?? 'null') + ',"cur":' + sent[k] + '}').join(',') + '}}';
  try { const p = await api('sync', body); online = true; if (applyPayload(p, sent)) safeRender(); pushing = false; setNet(); if (pending().length) schedulePush(200); }
  catch (e) { pushing = false; online = e.status ? online : false; setNet(); if (e.message !== 'login') schedulePush(5000); }
}
async function poll() {
  if (!TOKEN || !ME || pushing) return; if (pending().length) { push(); return; }
  try { const r = await api('rev'); online = true; if (r.shop) SHOP = r.shop;
    if (r.rev !== REV || r.day !== BDAY || r.today !== BDAY) { const p = await api('state'); if (applyPayload(p)) safeRender(); }
    else if (dirtyView) safeRender(); setNet();
  } catch (e) { if (!e.status) { online = false; setNet(); } }
}
function setNet(state) {
  const el = $('#net'); if (!el || !ME) return; const n = pending().length;
  el.className = 'net' + (online ? '' : ' offl');
  const local = SHOP && SHOP.local;
  if (local && online && !SHOP.ok && SHOP.cloud) el.className = 'net offl';
  el.innerHTML = '<i></i>' + (!online ? (local ? 'Shop PC not reachable · ' : 'No internet · ') + (n ? 'changes kept here' : 'last saved copy') : state === 'saving' || n ? 'Saving…'
    : local ? 'Shop Wi‑Fi · ' + (!SHOP.cloud ? 'saved' : SHOP.ok ? 'online copy up to date' : 'internet off, online copy later') : 'Online · saved');
}
async function backup() {
  try { const r = await fetch(API + '?a=backup', { headers: { 'X-Token': TOKEN }, cache: 'no-store' }); if (!r.ok) throw new Error();
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'apnachulha-backup-' + BDAY + '.json'; a.click(); }
  catch (e) { toast('Needs internet to download the backup'); }
}

/* ---------- sign in and out ---------- */
function startSession(p) {
  ME = p.me; LIC = p.license || LIC; if (p.data) applyPayload(p);
  $('#loginView').hidden = true; $('#app').hidden = false; document.body.dataset.in = '1'; route();
}
function signedOut() { delete document.body.dataset.in; TOKEN = null; ME = null; LS.del('act'); LS.del('acc'); $('#app').hidden = true; $('#loginView').hidden = false; close(); }
async function logout() {
  if (ME && pending().length) { if (!online) { toast('Not saved yet: there is no internet. Stay signed in until it is back.'); return; } await push(); if (pending().length) { toast('Still saving. Try again in a moment.'); return; } }
  try { await api('logout', {}); } catch (e) {}
  signedOut(); location.hash = ''; location.reload();
}
async function doLogin(f) {
  const b = f.querySelector('button[type=submit]'); b.disabled = true;
  try { const p = await api('login', { user: $('#lUser').value.trim().toLowerCase(), pin: $('#lPin').value, dev: LS.get('dev') || '' });
    if (p.dev) LS.set('dev', p.dev); TOKEN = p.token; LS.set('act', TOKEN); $('#lPin').value = ''; SNAP = {}; KEYS = []; startSession(p); }
  catch (err) { toast(err.status ? err.message : 'No internet. Check the connection and try again.'); }
  b.disabled = false;
}
window.addEventListener('online', () => { online = true; poll(); });
window.addEventListener('beforeunload', e => { if (ME && pending().length) { saveLocal(); e.preventDefault(); e.returnValue = ''; } });
setInterval(poll, 3000);

(async function boot() {
  TOKEN = LS.get('act'); if (!TOKEN) return;
  const restore = () => { const c = LS.get('acc'); if (!c) return false; try { const x = JSON.parse(c); Object.assign(D, x.D); SNAP = x.SNAP; KEYS = x.KEYS; REV = x.REV; BDAY = x.BDAY; ME = x.ME; LIC = x.LIC; STATS = x.STATS; WEEK = x.WEEK;
    if (x.ctr) { kotNo = x.ctr.kotNo; billNo = x.ctr.billNo; parcelNo = x.ctr.parcelNo; menuNo = x.ctr.menuNo; } bindGlobals(); return true; } catch (e) { return false; } };
  // open at once with this screen's own copy (it may hold changes not saved yet), then catch up with the server
  if (restore()) { $('#loginView').hidden = true; $('#app').hidden = false; document.body.dataset.in = '1'; route(); }
  try { const p = await api('state'); online = true; if (!ME) { ME = p.me; startSession(p); } else { ME = p.me; if (applyPayload(p)) safeRender(); push(); } }
  catch (e) { if (e.message === 'login') return; online = false; setNet(); }
})();
}
