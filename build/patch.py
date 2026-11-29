#!/usr/bin/env python3
"""Turns the O2 demo page into the online app page (app/index.html).
Every replacement must match exactly once, so a changed demo fails loudly."""
import re, sys, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
src = (ROOT.parent / 'demo' / 'o2-owner-demo.html').read_text(encoding='utf-8')
h = src

def rep(old, new, count=1):
    global h
    n = h.count(old)
    if n != count:
        sys.exit(f'PATCH FAILED ({n} matches, wanted {count}): {old[:90]!r}')
    h = h.replace(old, new)

def rrep(pat, new):
    global h
    h2, n = re.subn(pat, lambda m: new, h, count=1, flags=re.S)
    if n != 1:
        sys.exit(f'REGEX PATCH FAILED: {pat[:90]!r}')
    h = h2

# --- basics ---
rep("const TODAY=new Date();TODAY.setHours(0,0,0,0);", "let TODAY=new Date();TODAY.setHours(0,0,0,0);")
rep("const inr=n=>'₹'+Math.round(n).toLocaleString('en-IN');", "const inr=n=>'₹'+Math.round(isFinite(n)?n:0).toLocaleString('en-IN');")

# --- sample data out; real data comes from the server ---
rrep(r"/\* ---------- sample data ---------- \*/.*?(?=const fill=)",
     "/* ---------- data (filled from the server after login) ---------- */\n"
     "let PLANS={},PT_PER_MONTH=2500,JOIN_FEE=500,TRAINERS=[];\n"
     "const D={members:[],menu:[],rcust:[],areas:['Hall'],users:[],kots:[],tables:[],bookings:[],bills:[],fees:[],att:[],exp:[],orders:[],trainers:[],plans:{},set:{gst:5,maxDiscCashier:10},tpl:{},ctr:{},ilog:[],week:{labels:[],rest:[0,0,0,0,0,0],gym:[0,0,0,0,0,0]}};\n"
     "let TPL={general:'Hello {name}, '};\n")
rep("const SET={gst:5,maxDiscCashier:10};", "let SET={gst:5,maxDiscCashier:10};")
rep("let billNo=2419,rNo=804,memNo=1015;", "let billNo=1,rNo=1,memNo=1001;")
rep("let bkNo=105;", "let bkNo=1;")
rep("let kotNo=306;", "let kotNo=1;")

# --- login screen ---
rep('<span class="pill">Runs offline on the shop PC</span>', '<span class="pill">O2 Online</span>')
rep('<input type="text" id="lUser" value="owner">', '<input type="text" id="lUser" autocomplete="username" autocapitalize="none" required>')
rep('<input type="password" id="lPin" value="1234" inputmode="numeric">', '<input type="password" id="lPin" inputmode="numeric" autocomplete="current-password" required>')
rrep(r'<h3 style="margin:6px 0 0">Demo logins, tap to try each role</h3>\s*<div class="quick">.*?</div>\s*(?=</form>)',
     '<p class="sub" id="lMsg" style="margin:0">Sign in with the user ID and PIN given by the owner.</p>\n  ')
rep('<div class="demo-note">Clickable demo with sample data. WhatsApp buttons open WhatsApp on the device in use and need internet to send. Everything else works offline.</div>',
    '<div class="demo-note" id="trialNote" hidden></div><div id="net" class="net" hidden></div>')
rep("$('#loginForm').onsubmit=e=>{e.preventDefault();const u=$('#lUser').value.trim().toLowerCase();const us=D.users.find(x=>x.id===u&&x.on);if(!us||us.pin!==$('#lPin').value){toast('Wrong user ID or PIN. Try owner, reception, gymdesk or kitchen.');return;}login(us.role,us.name);};", "")
rep("$('#logout').onclick=()=>{S.role=null;$('#app').hidden=true;$('#loginView').hidden=false;document.body.dataset.biz='home';};", "")
rep("<h1>Good ${hr<12?'morning':hr<17?'afternoon':'evening'}, Mahesh</h1>", "<h1>Good ${hr<12?'morning':hr<17?'afternoon':'evening'}, ${esc(((typeof ME!=='undefined'&&ME&&ME.name)||'').split(' ')[0])}</h1>")
rep('<div class="callout plain">If the gym and restaurant share one local network, this PC runs both and the numbers above are live. If they are in separate buildings, each runs its own copy and the owner copy merges them from a sync file on a pen drive.</div>',
    '<div class="callout plain">Live from O2 Online. Numbers update by themselves every few seconds from every counter. ${pastDays(\'home\')}</div>')

# --- charts and reports with real numbers ---
rep("const top=Math.ceil(max/10000)*10000;", "const top=Math.ceil(max/10000)*10000||10000;")
rep("const base=[['Masala Dosa',34],['Cold Coffee',41],['Butter Naan',52],['Paneer Butter Masala',23],['Pav Bhaji',19]];const tl=top.length?top.slice(0,5):base;const mx=Math.max(...tl.map(x=>x[1]));",
    "const tl=top.slice(0,5);const mx=Math.max(1,...tl.map(x=>x[1]));")
rep("<h2>Top items${top.length?' today':' (sample)'}</h2><div class=\"bars\">${tl.map(", "<h2>Top items today</h2><div class=\"bars\">${tl.length?'':'<p class=\"empty\">No bills yet today</p>'}${tl.map(")
rep("</tbody></table></div></div>`;};\n\n/* gym */", "</tbody></table></div></div>${pastDays('rest')}`;};\n\n/* gym */")
rep("const month=[48200,52600,49900,61400][3]+gymToday().fees;", "const MS=monthSeries('gym');const month=MS[MS.length-1][1];")
rep("${9+D.members.filter(m=>+memNo>1015&&m.id>='O2G-1015').length}", "${D.members.filter(m=>m.joined&&m.joined.getMonth()===TODAY.getMonth()&&m.joined.getFullYear()===TODAY.getFullYear()).length}")
rep("${[['Aug',48200],['Sep',52600],['Oct',49900],['Nov',month]].map(([k,v])=>", "${MS.map(([k,v])=>")
rep("width:${v/70000*100}%", "width:${v/(Math.max(1,...MS.map(x=>x[1])))*100}%")
m = re.search(r"V\.greports=.*?`;};\n\n/\* ---------- events ---------- \*/", h, re.S)
if not m: sys.exit('greports end not found')
seg = m.group(0).replace("`;};\n\n/* ---------- events", "${pastDays('gym')}`;};\n\n/* ---------- events")
h = h[:m.start()] + seg + h[m.end():]
rep("${D.kots.filter(k=>k.status==='Served').length+38}", "${D.kots.filter(k=>k.status==='Served').length}")

# --- gym plans, joining fee and trainers come from settings ---
rep("return p.price+pt+500;}", "return p.price+pt+JOIN_FEE;}")
rep("(plan + PT + ₹500 joining fee)", "(plan + PT + '+inr(JOIN_FEE)+' joining fee)")
rep("if($('#fPT').checked&&!c.m.pt)c.m.pt=TRAINERS[0].name;", "if($('#fPT').checked&&!c.m.pt)c.m.pt=(TRAINERS[0]||{name:'Trainer'}).name;")
rep("pt:$('#nPT').value||null,last:TODAY};", "pt:$('#nPT').value||null,last:TODAY,joined:TODAY};")
rrep(r"V\.trainers=\(\)=>.*?(?=\nV\.greports=)", "V.trainers=()=>trainersView();\n")

# --- records get ids so two screens can save at once; bills keep slim items ---
rep("D.exp.push({biz:$('#eBiz')", "D.exp.push({id:uid(),biz:$('#eBiz')")
rep("items:S.cart.map(l=>({...l})),t};", "items:S.cart.map(slim),t};")
rep("const tb=D.tables.find(x=>x.no===S.table);if(tb){tb.busy=false;tb.amt=0;}", "const tb=D.tables.find(x=>x.no===S.table);if(tb){tb.busy=false;tb.amt=0;}D.orders=D.orders.filter(o=>o.table!==b.table);")
rep("function iLog(t){S.iLog.unshift({t,time:tnow()});}", "function iLog(t){D.ilog.unshift({id:uid(),t,time:tnow(),day:fmtDs(TODAY)});if(D.ilog.length>300)D.ilog.length=300;}")
h = h.replace("S.iLog", "D.ilog")
rep('<span class="mono ph">${l.time}</span>', '<span class="mono ph">${l.day?l.day+\' \':\'\'}${l.time}</span>')
rep("const who=ROLES[S.role].name;", "const who=ME.name;")

# --- running table orders are saved, so any counter can continue them ---
rep("if(d.table){S.table=d.table;const tb=D.tables.find(x=>x.no===d.table);if(tb&&!tb.busy){tb.busy=true;tb.since=tnow();}S.tab='billing';render();return;}", "if(d.table){openOrder(d.table);return;}")
rep("function cartHtml(){const t=restTotals();", "function cartHtml(){stashCart();const t=restTotals();")
rep("F2'&&S.biz==='rest'){e.preventDefault();S.cart=[];S.tab='billing';render();}", "F2'&&S.biz==='rest'&&S.role!=='kitchen'){e.preventDefault();stashCart();S.cart=[];S.table='Counter';S.cphone='';S.cname='';S.kNote='';S.disc={type:'%',val:0,why:''};S.gst=null;S.tab='billing';render();}")
rep("case 'newbill':S.disc=", "case 'newbill':stashCart();S.kNote='';S.disc=")

# --- photos are shrunk before saving ---
rep("const r=new FileReader();r.onload=()=>{const m=D.menu.find(x=>x.code===S.photoFor);m.photo=r.result;render();toast('Photo added for '+m.name);};r.readAsDataURL(f);",
    "shrinkPhoto(f,url=>{const m=D.menu.find(x=>x.code===S.photoFor);m.photo=url;render();toast('Photo added for '+m.name);});pi.value='';")
rep("Tap any item to choose its photo from this PC or phone. In the real software the photo is saved with the menu.", "Tap any item to choose its photo from this PC or phone. The photo is saved with the menu for every counter.")
rep("toast('KOT '+k.no+' sent to kitchen. In the real software it also prints on the kitchen printer.');", "toast('KOT '+k.no+' sent to kitchen');")

# --- printing ---
rep('<h2>Bill saved and printed</h2>', '<h2>Bill saved</h2>')
rep('<h2>Fee saved and receipt printed</h2>', '<h2>Fee saved</h2>')
rep('<h2>Booking saved, slip printed</h2>', '<h2>Booking saved</h2>')
rep('data-close>Close</button><div class="btns">', 'data-close>Close</button><div class="btns"><button class="btn primary" data-act="print">Print</button>', count=3)

# --- settings: plans, licence, backup ---
rep("\n </form>`;\nAFTER.settings=()=>{const U=i=>D.users[+i];", "\n </form>${settingsExtra()}`;\nAFTER.settings=()=>{afterSettingsExtra();const U=i=>D.users[+i];")

# --- page title and the online script ---
if 'online.js' not in h:
    i = h.rfind('</script>')
    h = h[:i+9] + '\n<script src="online.js?v=__VER__"></script>' + h[i+9:]
h = re.sub(r'<title>.*?</title>', '<title>O2 Online</title>', h, count=1, flags=re.S)
h = h.replace('</style>', '''.net{position:fixed;left:12px;bottom:12px;z-index:60;font-size:12px;padding:5px 10px;border-radius:99px;background:var(--surface);border:1px solid var(--line);box-shadow:0 2px 10px rgba(0,0,0,.08)}
.net.off{background:#FEF3C7;color:#92400E;border-color:#F59E0B}
.demo-note.warn{background:#FEF3C7;color:#92400E;font-weight:600}
.lock{max-width:520px;margin:60px auto;padding:0 16px}
@media print{body *{visibility:hidden!important}.receipt,.receipt *{visibility:visible!important}.receipt{position:absolute;left:0;top:0;width:72mm;margin:0;border:0;font-size:11px;box-shadow:none;background:#fff;color:#000}}
</style>''', 1)

out = ROOT / 'app' / 'index.html'
out.write_text(h, encoding='utf-8')
print('wrote', out, len(h))
