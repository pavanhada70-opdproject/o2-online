// Builds private/seed.json (the starting data on the server) from the demo's real menu, tables and templates.
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '../../demo/o2-owner-demo.html'), 'utf8');
const js = html.slice(html.indexOf('const $=s=>'), html.indexOf('const fill='));
const D0 = new Function('document', js + '\nreturn {D, TPL, PLANS, PT_PER_MONTH};')({});
const { D, TPL, PLANS, PT_PER_MONTH } = D0;
const seed = {
  users: [
    { id: 'owner', pin: '1234', role: 'owner', name: 'Owner', on: true },
    { id: 'reception', pin: '1111', role: 'cashier', name: 'Reception', on: true },
    { id: 'gymdesk', pin: '2222', role: 'desk', name: 'Gym desk', on: true },
    { id: 'kitchen', pin: '3333', role: 'kitchen', name: 'Kitchen screen', on: true },
  ],
  menu: D.menu.map(({ code, name, cat, price }) => ({ code, name, cat, price })),
  areas: D.areas,
  tables: D.tables.map(t => ({ ...t, busy: false, amt: 0, since: '' })),
  members: [], rcust: [], bookings: [], bills: [], fees: [], att: [], exp: [], kots: [], orders: [], trainers: [], ilog: [],
  plans: PLANS,
  set: { gst: 5, maxDiscCashier: 10, ptMonth: PT_PER_MONTH, joinFee: 500 },
  tpl: TPL,
  ctr: { bill: 1, r: 1, mem: 1001, kot: 1, bk: 1 },
};
fs.writeFileSync(path.join(__dirname, '../app/private/seed.json'), JSON.stringify(seed));
console.log('seed: menu', seed.menu.length, 'tables', seed.tables.length, 'plans', Object.keys(seed.plans).join(','));
