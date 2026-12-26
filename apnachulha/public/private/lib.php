<?php
// Shared server code for Apna Chulha Online. Plain PHP, JSON files, no database needed.
ini_set('serialize_precision', '-1');
ini_set('display_errors', '0');
$CFG = require __DIR__ . '/config.php';
date_default_timezone_set($CFG['timezone']);
define('DATA', getenv('AC_DATA') ?: __DIR__ . '/data');
define('JF', JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

// Which data each login can read and change.
const READ = [
  'owner'   => '*',
  'cashier' => ['menu','areas','orders','kots','bills','voids','dues','set','ctr'],
  'captain' => ['menu','areas','orders','kots','set','ctr'],
  'kitchen' => ['menu','kots','set'],
];
const WRITE = [
  'owner'   => '*',
  'cashier' => ['menu','orders','kots','bills','voids','dues','ctr'],
  'captain' => ['orders','kots','ctr'],
  'kitchen' => ['menu','kots'],
];
// Field that identifies one record in each list, so two screens can save at the same time.
const IDF = ['bills'=>'no','kots'=>'no','menu'=>'id','users'=>'id','orders'=>'table','voids'=>'id','dues'=>'id','exp'=>'id'];
// Lists that start fresh every business day. Old days go to history files.
const DAILY = ['bills','voids','exp'];

function enc($v) { return json_encode($v, JF); }
function real_ip() {
  // Railway's proxy sits in front, so REMOTE_ADDR is an internal address that changes. Use the address the proxy saw.
  $x = $_SERVER['HTTP_X_REAL_IP'] ?? ''; if (!$x && !empty($_SERVER['HTTP_X_FORWARDED_FOR'])) $x = trim(explode(',', $_SERVER['HTTP_X_FORWARDED_FOR'])[0]);
  return filter_var($x, FILTER_VALIDATE_IP) ? $x : ($_SERVER['REMOTE_ADDR'] ?? '');
}
function recent($arr, $secs) { $now = time(); return array_values(array_filter((array)$arr, fn($t) => $t > $now - $secs)); }
function out($code, $arr) { http_response_code($code); header('Content-Type: application/json; charset=utf-8'); header('Cache-Control: no-store'); echo enc($arr); exit; }

function ensure_dirs() {
  foreach ([DATA, DATA.'/history', DATA.'/backup'] as $d) if (!is_dir($d)) @mkdir($d, 0700, true);
  if (!file_exists(DATA.'/.htaccess')) @file_put_contents(DATA.'/.htaccess', "Require all denied\nDeny from all\n");
}
function jread($f, $def = null) { $p = DATA."/$f"; if (!file_exists($p)) return $def; $v = json_decode(file_get_contents($p)); return $v === null ? $def : $v; }
function jwrite($f, $v) { $p = DATA."/$f"; $t = $p.'.tmp'.getmypid(); file_put_contents($t, enc($v)); rename($t, $p); }

// One lock for every read-modify-write, so two screens never overwrite each other.
function with_lock($fn) {
  ensure_dirs();
  $h = fopen(DATA.'/.lock', 'c'); flock($h, LOCK_EX);
  try { return $fn(); } finally { flock($h, LOCK_UN); fclose($h); }
}

function business_day($ts = null) { global $CFG; $ts = $ts ?? time(); return date('Y-m-d', $ts - $CFG['day_start_hour']*3600); }

function load_state() {
  $s = jread('state.json');
  if (!$s) {
    $s = json_decode(file_get_contents(__DIR__.'/seed.json'));
    // starting PINs come from the START_PINS variable on the server (never from the code), else random
    $pins = json_decode(getenv('START_PINS') ?: '{}', true) ?: [];
    foreach ($s->users as $u) $u->pin = (string)($pins[$u->id] ?? str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT));
    $s->_rev = 1; $s->_day = business_day(); jwrite('state.json', $s);
  }
  return $s;
}

// Close the old business day: move its bills, fees, check-ins and expenses into the month's history file.
function rollover($s) {
  $today = business_day();
  if (($s->_day ?? $today) === $today) return $s;
  $old = $s->_day; $m = substr($old, 0, 7);
  jwrite('backup/state-'.$old.'.json', $s);
  $h = jread("history/$m.json", new stdClass);
  $rec = $h->$old ?? new stdClass;
  foreach (DAILY as $k) { $rec->$k = array_merge($rec->$k ?? [], $s->$k ?? []); $s->$k = []; }
  // KOTs already on a bill go to history; KOTs of tables still eating stay
  $done = fn($k) => !empty($k->billed);
  $rec->kots = array_merge($rec->kots ?? [], array_values(array_filter($s->kots ?? [], $done)));
  $s->kots = array_values(array_filter($s->kots ?? [], fn($k) => !$done($k)));
  // paid dues older than 30 days are moved out too
  $s->dues = array_values(array_filter($s->dues ?? [], fn($d) => empty($d->paidTs) || $d->paidTs/1000 > time() - 30*86400));
  $h->$old = $rec; jwrite("history/$m.json", $h);
  $s->_day = $today; $s->_rev++;
  // keep 45 days of daily backups
  foreach (glob(DATA.'/backup/state-*.json') as $f) if (filemtime($f) < time() - 45*86400) @unlink($f);
  return $s;
}

function day_totals($rec) {
  $t = ['bills'=>0,'sales'=>0,'coll'=>0,'exp'=>0];
  foreach ($rec->bills ?? [] as $b) { if (!empty($b->cancelled)) continue; $t['bills']++; $t['sales'] += $b->total ?? 0; $t['coll'] += $b->paid ?? 0; }
  foreach ($rec->exp ?? [] as $e) $t['exp'] += $e->amt ?? 0;
  return $t;
}

// Past days and months for the owner's charts and reports.
function stats() {
  $days = []; $months = [];
  for ($i = 0; $i < 4; $i++) {
    $m = date('Y-m', strtotime(date('Y-m-01', strtotime(business_day())).' -'.$i.' month'));
    $h = jread("history/$m.json", new stdClass); $mt = ['sales'=>0,'bills'=>0,'exp'=>0];
    foreach ($h as $day => $rec) { $t = day_totals($rec); $days[$day] = $t; $mt['sales'] += $t['sales']; $mt['bills'] += $t['bills']; $mt['exp'] += $t['exp']; }
    $months[$m] = $mt;
  }
  krsort($days);
  return ['days' => array_slice($days, 0, 62, true), 'months' => $months];
}

function filter_for($s, $role) {
  $o = new stdClass; $r = READ[$role];
  foreach ($s as $k => $v) { if ($k[0] === '_') continue; if ($r === '*' || in_array($k, $r)) $o->$k = $v; }
  if ($role !== 'owner') unset($o->users);
  return $o;
}

// ----- merging changes from a screen with what is already saved -----
function ikey($x, $idf) { return (is_object($x) && $idf && isset($x->$idf)) ? 'k:'.$x->$idf : 'j:'.enc($x); }
function renum($x, $idf, &$taken) {
  $v = (string)$x->$idf;
  if (!preg_match('/^(.*?)(\d+)$/', $v, $mm)) return $x;
  $n = (int)$mm[2]; do { $n++; $nv = $mm[1].$n; } while (isset($taken['k:'.$nv]));
  $x->$idf = is_int($x->$idf) ? $n : $nv; $taken['k:'.$nv] = 1; return $x;
}
// Staff can add bills and log entries; only the owner can change or delete them.
// Built from the server's own copy, so a screen cannot get round it by sending a doctored base.
function only_add($k, $srv, $base, $cur) {
  $srv = is_array($srv) ? $srv : []; if (!is_array($cur)) return $srv;
  $idf = IDF[$k] ?? null; $S = []; $taken = []; foreach ($srv as $x) { $S[ikey($x, $idf)] = enc($x); $taken[ikey($x, $idf)] = true; }
  $B = []; foreach ((is_array($base) ? $base : []) as $x) $B[ikey($x, $idf)] = 1;
  $out = $srv;
  foreach ($cur as $c) { $key = ikey($c, $idf);
    if (isset($S[$key])) { if ($S[$key] !== enc($c) && !isset($B[$key])) $out[] = renum($c, $idf, $taken); }  // same number used by two screens
    elseif (!isset($B[$key])) { $out[] = $c; $taken[$key] = true; }                                            // new
  }
  return $out;
}
function merge_key($k, $srv, $base, $cur) {
  if ($k === 'ctr') { $o = is_object($srv) ? clone $srv : new stdClass; foreach ((array)$cur as $f => $v) $o->$f = max((int)($o->$f ?? 0), (int)$v); return $o; }
  if (enc($base) === enc($srv)) return $cur;
  if (!is_array($cur) || !is_array($srv) || !is_array($base)) return $cur;
  $idf = IDF[$k] ?? null;
  $B = []; foreach ($base as $x) $B[ikey($x, $idf)] = enc($x);
  $S = []; foreach ($srv as $x) $S[ikey($x, $idf)] = $x;
  $out = []; $seen = []; $taken = $S;
  foreach ($cur as $c) {
    $key = ikey($c, $idf); $seen[$key] = 1;
    $inB = isset($B[$key]); $inS = isset($S[$key]);
    if ($inB && enc($c) === $B[$key]) { if ($inS) $out[] = $S[$key]; continue; }      // this screen did not touch it
    if (!$inB && $inS && enc($c) !== enc($S[$key]) && in_array($k, ['bills','kots'])) {
      $out[] = $S[$key]; $out[] = renum($c, $idf, $taken); continue;                     // two screens used the same number
    }
    $out[] = $c;                                                                         // new or changed here
  }
  $extra = [];
  foreach ($srv as $x) { $key = ikey($x, $idf); if (!isset($seen[$key]) && !isset($B[$key])) $extra[] = $x; }
  return array_merge($out, $extra);
}

// ----- hidden OPD Manager login -----
function super_hash() { global $CFG; return jread('admin.json')->hash ?? $CFG['super_hash']; }
function is_super_login($id, $pw) { global $CFG; return $id !== '' && hash_equals(strtolower($CFG['super_id']), $id) && password_verify((string)$pw, super_hash()); }
function super_user() { return (object)['id' => '__super', 'name' => 'OPD Manager', 'role' => 'owner', 'pin' => '', 'super' => true]; }

// ----- licence: 14-day trial from owner's first login, then paid years -----
function license() { return jread('license.json', (object)['trial_start'=>null,'paid_until'=>null,'log'=>[]]); }
function license_status($L = null) {
  global $CFG; $L = $L ?? license(); $now = time();
  if (!empty($CFG['free']) && !$L->paid_until) return ['mode'=>'free','until'=>null,'days_left'=>null,'price'=>'','support_name'=>$CFG['support_name'],'support_phone'=>$L->support_phone ?? $CFG['support_phone']];
  $trialEnd = $L->trial_start ? $L->trial_start + ($CFG['trial_days'] + ($L->extra_days ?? 0))*86400 : null;
  $base = ['price'=>$CFG['price_text'],'support_name'=>$CFG['support_name'],'support_phone'=>$L->support_phone ?? $CFG['support_phone'],'trial_days'=>$CFG['trial_days']];
  if ($L->paid_until && $L->paid_until > $now) return $base + ['mode'=>'paid','until'=>$L->paid_until,'days_left'=>(int)ceil(($L->paid_until-$now)/86400)];
  if (!$L->trial_start) return $base + ['mode'=>'trial','until'=>null,'days_left'=>$CFG['trial_days'],'not_started'=>true];
  if ($trialEnd > $now) return $base + ['mode'=>'trial','until'=>$trialEnd,'days_left'=>(int)ceil(($trialEnd-$now)/86400)];
  return $base + ['mode'=>'expired','until'=>$L->paid_until ?: $trialEnd,'days_left'=>0,'was'=>$L->paid_until ? 'paid' : 'trial'];
}
