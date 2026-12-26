<?php
require __DIR__ . '/private/lib.php';
header('X-Content-Type-Options: nosniff');
$a = $_GET['a'] ?? '';
$in = json_decode(file_get_contents('php://input') ?: 'null');
$ip = real_ip();

function token_hash($t) { return hash('sha256', $t); }
function find_user($s, $id) { foreach ($s->users ?? [] as $u) if ($u->id === $id) return $u; return null; }
function session_user($s) {
  $t = $_SERVER['HTTP_X_TOKEN'] ?? '';
  if (!$t) out(401, ['error' => 'login']);
  $ss = jread('sessions.json', new stdClass); $h = token_hash($t);
  $x = $ss->$h ?? null;
  if (!$x || $x->exp < time()) out(401, ['error' => 'login']);
  if ($x->u === '__super') { if (($x->sh ?? '') !== hash('sha256', super_hash())) out(401, ['error' => 'login']); return super_user(); }
  $u = find_user($s, $x->u);
  // PIN changed, login switched off or role changed by the owner: sign out at once
  if (!$u || !($u->on ?? true) || $u->role !== $x->role || !hash_equals($x->pinh, hash('sha256', $u->pin))) out(401, ['error' => 'login']);
  return $u;
}
function payload($s, $u, $withStats = true) {
  $r = ['rev' => $s->_rev, 'day' => $s->_day, 'data' => filter_for($s, $u->role), 'license' => license_status(),
        'me' => ['id' => $u->id, 'name' => $u->name, 'role' => $u->role, 'super' => !empty($u->super)]];
  if ($u->role === 'owner' && $withStats) $r['stats'] = stats();
  if ($u->role === 'owner') { $sp = jread('shop.json'); $r['shop'] = ['seen' => $sp->seen ?? null]; }
  if (in_array($u->role, ['owner']) && $withStats) $r['week'] = week($s);
  return $r;
}
function week($s) {
  $st = stats()['days']; $sales = []; $days = [];
  for ($i = 6; $i >= 1; $i--) { $d = date('Y-m-d', strtotime($s->_day." -$i day")); $days[] = $d; $sales[] = $st[$d]['sales'] ?? 0; }
  return ['days' => $days, 'sales' => $sales];
}
function blocked_if_expired($u = null) { if ($u && !empty($u->super)) return; $l = license_status(); if ($l['mode'] === 'expired') out(402, ['error' => 'expired', 'license' => $l, 'me' => $u ? ['id' => $u->id, 'name' => $u->name, 'role' => $u->role] : null]); }

switch ($a) {
case 'login':
  with_lock(function () use ($in, $ip) {
    // Limits: per internet address; per login ID and per day for phones that never signed in to that ID;
    // and a cap on all wrong tries from such phones. A phone that signed in before only has its own limit,
    // so a stranger typing the owner's number cannot lock the owner's own phone out.
    $att = jread('attempts.json', new stdClass); $now = time();
    $s = rollover(load_state());
    $id = strtolower(trim(is_string($in->user ?? null) ? $in->user : ''));
    $devs = jread('devices.json', new stdClass);
    $dk = is_string($in->dev ?? null) && strlen($in->dev) >= 32 ? hash('sha256', $in->dev) : '';
    $known = $dk !== '' && isset($devs->$dk) && $devs->$dk->u === $id;
    $kIp = 'ip:'.$ip; $kId = 'id:'.$id; $kDay = 'day:'.$id; $kDev = 'dev:'.$dk; $kAll = 'all';
    foreach ($att as $k => $v) { $v = recent($v, 86400); if ($v) $att->$k = $v; else unset($att->$k); }
    $n = fn($k, $secs) => count(recent($att->$k ?? [], $secs));
    if ($known) {
      if ($n($kDev, 1800) >= 10) out(429, ['error' => 'Too many wrong PINs on this phone. Wait 30 minutes.']);
    } else {
      if ($n($kIp, 900) >= 8) out(429, ['error' => 'Too many wrong tries. Wait 15 minutes and try again.']);
      if ($id !== '' && $n($kId, 1800) >= 5) out(429, ['error' => 'This login is locked on new phones for 30 minutes after wrong PINs. A phone that signed in before still works.']);
      if ($id !== '' && $n($kDay, 86400) >= 15) out(429, ['error' => 'This login is locked on new phones until tomorrow after many wrong PINs. A phone that signed in before still works.']);
      if ($n($kAll, 86400) >= 60) out(429, ['error' => 'New phones cannot sign in today after too many wrong tries. A phone that signed in before still works.']);
    }
    $fail = function () use ($att, $known, $kDev, $kIp, $kId, $kDay, $kAll, $id, $now) {
      if ($known) $att->$kDev = array_merge($att->$kDev ?? [], [$now]);
      else { foreach ([$kIp, $kAll] as $k) $att->$k = array_merge($att->$k ?? [], [$now]); if ($id !== '') foreach ([$kId, $kDay] as $k) $att->$k = array_merge($att->$k ?? [], [$now]); }
      jwrite('attempts.json', $att); usleep(400000);
      out(403, ['error' => 'Wrong user ID or PIN.']);
    };
    $pin = is_string($in->pin ?? null) ? $in->pin : '';
    if (is_super_login($id, $pin)) {
      unset($att->$kIp); jwrite('attempts.json', $att); jwrite('state.json', $s);
      $t = bin2hex(random_bytes(24)); $ss = jread('sessions.json', new stdClass);
      $ss->{token_hash($t)} = ['u' => '__super', 'role' => 'owner', 'pinh' => '', 'sh' => hash('sha256', super_hash()), 'exp' => $now + 7*86400];
      jwrite('sessions.json', $ss);
      out(200, ['token' => $t] + payload($s, super_user()));
    }
    $u = find_user($s, $id);
    if (!$u || !($u->on ?? true) || !hash_equals((string)$u->pin, $pin)) $fail();
    unset($att->$kIp, $att->$kId, $att->$kDev); jwrite('attempts.json', $att);
    $dev = null;
    if (!$known) { $dev = bin2hex(random_bytes(24)); $devs->{hash('sha256', $dev)} = ['u' => $u->id, 't' => $now];
      $arr = (array)$devs; if (count($arr) > 300) { uasort($arr, fn($x, $y) => $x->t <=> $y->t); $arr = array_slice($arr, -300, null, true); $devs = (object)$arr; }
      jwrite('devices.json', $devs); }
    if ($u->role === 'owner' && empty($GLOBALS['CFG']['free'])) { $L = license(); if (!$L->trial_start) { $L->trial_start = $now; $L->log[] = ['t' => $now, 'what' => 'Trial started at first owner login']; jwrite('license.json', $L); } }
    $t = bin2hex(random_bytes(24));
    $ss = jread('sessions.json', new stdClass);
    foreach ($ss as $k => $x) if ($x->exp < $now) unset($ss->$k);
    $ss->{token_hash($t)} = ['u' => $u->id, 'role' => $u->role, 'pinh' => hash('sha256', $u->pin), 'exp' => $now + 30*86400];
    jwrite('sessions.json', $ss); jwrite('state.json', $s);
    $l = license_status();
    if ($l['mode'] === 'expired') out(200, ['token' => $t, 'dev' => $dev, 'license' => $l, 'me' => ['id' => $u->id, 'name' => $u->name, 'role' => $u->role]]);
    out(200, ['token' => $t, 'dev' => $dev] + payload($s, $u));
  });
case 'logout':
  with_lock(function () { $ss = jread('sessions.json', new stdClass); $h = token_hash($_SERVER['HTTP_X_TOKEN'] ?? ''); unset($ss->$h); jwrite('sessions.json', $ss); out(200, ['ok' => true]); });
case 'state':
  with_lock(function () { $s = load_state(); $u = session_user($s); blocked_if_expired($u); $r = $s->_rev; $s = rollover($s); if ($s->_rev !== $r) jwrite('state.json', $s); out(200, payload($s, $u)); });
case 'rev':
  $s = load_state(); $u = session_user($s); $l = license_status();
  out(200, ['rev' => $s->_rev, 'day' => $s->_day, 'today' => business_day(), 'mode' => $l['mode']]);
case 'sync':
  with_lock(function () use ($in) {
    $s = load_state(); $u = session_user($s); blocked_if_expired($u); $s = rollover($s);
    $w = WRITE[$u->role]; $changed = false;
    foreach (($in->changes ?? new stdClass) as $k => $ch) {
      if ($k === '' || $k[0] === '_' || !($w === '*' || in_array($k, $w))) continue;
      if (!is_object($ch) || !property_exists($ch, 'cur')) continue;
      $new = ($u->role !== 'owner' && in_array($k, ['bills', 'voids'])) ? only_add($k, $s->$k ?? null, $ch->base ?? null, $ch->cur) : merge_key($k, $s->$k ?? null, $ch->base ?? null, $ch->cur);
      if ($k === 'users') { // owner login can never be removed or switched off
        $hasOwner = false; foreach ($new as $x) if (($x->role ?? '') === 'owner') { $x->on = true; $hasOwner = true; }
        if (!$hasOwner) continue;
        foreach ($new as $x) if ($x->id === $u->id && $x->pin !== $u->pin) { // owner changed own PIN: keep this screen signed in
          $ss = jread('sessions.json', new stdClass); $h = token_hash($_SERVER['HTTP_X_TOKEN'] ?? '');
          if (isset($ss->$h)) { $ss->$h->pinh = hash('sha256', $x->pin); jwrite('sessions.json', $ss); }
        }
      }
      if (enc($new) !== enc($s->$k ?? null)) { $s->$k = $new; $changed = true; }
    }
    if ($changed) { $s->_rev++; }
    jwrite('state.json', $s);
    out(200, payload($s, $u, false));
  });
case 'shopsync':
  // The shop PC program (Wi-Fi server) keeps its copy in step with this server. It sends what changed
  // since the last sync and any closed days it kept while offline; it gets back the full data.
  $key = getenv('SHOP_KEY') ?: '';
  if (strlen($key) < 24 || !hash_equals($key, $_SERVER['HTTP_X_SHOP_KEY'] ?? '')) { sleep(1); out(403, ['error' => 'shop key']); }
  with_lock(function () use ($in) {
    $s = rollover(load_state());
    // closed days from the shop: add their records to the history files (same record numbers are not doubled)
    foreach (($in->hist ?? new stdClass) as $day => $rec) {
      if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $day)) continue;
      $m = substr($day, 0, 7); $h = jread("history/$m.json", new stdClass); $old = $h->$day ?? new stdClass;
      foreach ($rec as $k => $list) { if (!is_array($list)) continue; $idf = IDF[$k] ?? null; $have = [];
        foreach ($old->$k ?? [] as $x) $have[ikey($x, $idf)] = 1;
        $add = array_values(array_filter($list, fn($x) => !isset($have[ikey($x, $idf)])));
        $old->$k = array_merge($old->$k ?? [], $add); }
      $h->$day = $old; jwrite("history/$m.json", $h);
    }
    if (($in->day ?? '') !== $s->_day) { jwrite('state.json', $s); out(409, ['error' => 'day', 'day' => $s->_day]); }
    $changed = false;
    foreach (($in->changes ?? new stdClass) as $k => $ch) {
      if ($k === '' || $k[0] === '_' || !is_object($ch) || !property_exists($ch, 'cur')) continue;
      $new = merge_key($k, $s->$k ?? null, $ch->base ?? null, $ch->cur);
      if ($k === 'users') { $hasOwner = false; foreach ($new as $x) if (($x->role ?? '') === 'owner') { $x->on = true; $hasOwner = true; } if (!$hasOwner) continue; }
      if (enc($new) !== enc($s->$k ?? null)) { $s->$k = $new; $changed = true; }
    }
    if ($changed) $s->_rev++;
    jwrite('state.json', $s); jwrite('shop.json', ['seen' => time()]);
    $d = new stdClass; foreach ($s as $k => $v) if ($k[0] !== '_') $d->$k = $v;
    out(200, ['rev' => $s->_rev, 'day' => $s->_day, 'data' => $d]);
  });
case 'history':
  $s = load_state(); $u = session_user($s); if ($u->role !== 'owner') out(403, ['error' => 'owner only']);
  $d = preg_replace('/[^0-9-]/', '', $_GET['day'] ?? '');
  $h = jread('history/'.substr($d, 0, 7).'.json', new stdClass);
  out(200, ['day' => $d, 'rec' => $h->$d ?? null]);
case 'backup':
  $s = load_state(); $u = session_user($s); if ($u->role !== 'owner') out(403, ['error' => 'owner only']);
  $h = []; foreach (glob(DATA.'/history/*.json') as $f) $h[basename($f, '.json')] = json_decode(file_get_contents($f));
  header('Content-Disposition: attachment; filename="apnachulha-backup-'.date('Y-m-d').'.json"');
  out(200, ['made' => date('c'), 'state' => $s, 'history' => $h]);
default:
  out(404, ['error' => 'unknown']);
}
