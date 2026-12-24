// Builds public/private/seed.json (starting data) from the Apna Chulha demo menu. PINs are NOT stored here.
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(process.argv[2], 'utf8');
const js = html.slice(html.indexOf('const CATS='), html.indexOf('const M=id=>'));
const { CATS, MENU } = new Function(js + '\nreturn {CATS, MENU};')();
const seed = {
  users: [
    { id: '9131363506', role: 'owner', name: 'Owner', on: true },
    { id: 'counter', role: 'cashier', name: 'Counter', on: true },
    { id: 'waiter1', role: 'captain', name: 'Waiter 1', on: true },
    { id: 'waiter2', role: 'captain', name: 'Waiter 2', on: true },
    { id: 'waiter3', role: 'captain', name: 'Waiter 3', on: true },
    { id: 'kitchen', role: 'kitchen', name: 'Kitchen', on: true },
  ],
  menu: MENU.map(m => ({ id: m.id, code: m.code, en: m.en, hi: m.hi, price: m.price, cat: m.cat, st: m.st, vars: m.vars, on: true })),
  areas: [['Hall', ['H1','H2','H3','H4','H5','H6','H7','H8']], ['Garden', ['G1','G2','G3','G4','G5','G6']], ['Family cabin', ['F1','F2','F3']]],
  orders: [], kots: [], bills: [], voids: [], dues: [], exp: [],
  set: { gst: 5, lateMin: 15, shop: 'Apna Chulha Family Restaurant', addr: 'Akodia, Shujalpur Road', ph: '9009009991', gstin: '' },
  ctr: { kot: 1, bill: 1, parcel: 1, menu: MENU.length + 1 },
};
fs.writeFileSync(path.join(__dirname, '../public/private/seed.json'), JSON.stringify(seed));
console.log('seed: menu', seed.menu.length, 'cats', CATS.length);
