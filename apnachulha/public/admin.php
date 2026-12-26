<?php
// Admin page for OPD Manager (pawan): trial, paid year, help number, owner PIN reset, backup.
require __DIR__ . '/private/lib.php';
session_name('acadm'); session_set_cookie_params(['httponly' => true, 'samesite' => 'Strict', 'secure' => !empty($_SERVER['HTTPS'])]); session_start();
header('X-Frame-Options: DENY'); header('Cache-Control: no-store');
$msg = '';
if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(16));
$post = $_SERVER['REQUEST_METHOD'] === 'POST';
if ($post && !hash_equals($_SESSION['csrf'], $_POST['csrf'] ?? '')) { http_response_code(400); exit('Bad request'); }

if ($post && ($_POST['do'] ?? '') === 'login') {
  $ok = with_lock(function () {
    $att = jread('admin-attempts.json', new stdClass); $now = time(); $ip = real_ip();
    $mine = recent($att->$ip ?? [], 900); $all = recent($att->all ?? [], 86400);
    if (count($mine) >= 5 || count($all) >= 30) return null;
    if (is_super_login(strtolower(trim($_POST['id'] ?? '')), $_POST['pw'] ?? '')) { unset($att->$ip); jwrite('admin-attempts.json', $att); return true; }
    $mine[] = $now; $att->$ip = $mine; $all[] = $now; $att->all = $all; jwrite('admin-attempts.json', $att); sleep(1); return false;
  });
  if ($ok) { session_regenerate_id(true); $_SESSION['adm'] = 1; } else $msg = $ok === null ? 'Too many wrong tries. Wait 15 minutes.' : 'Wrong password.';
}
if ($post && ($_POST['do'] ?? '') === 'logout') { $_SESSION = []; session_destroy(); header('Location: admin.php'); exit; }

$in = !empty($_SESSION['adm']);
if ($in && $post && ($_POST['do'] ?? '') === 'backup') {
  $s = load_state(); $h = []; foreach (glob(DATA.'/history/*.json') as $f) $h[basename($f, '.json')] = json_decode(file_get_contents($f));
  header('Content-Type: application/json'); header('Content-Disposition: attachment; filename="apnachulha-backup-'.date('Y-m-d').'.json"');
  echo enc(['made' => date('c'), 'state' => $s, 'history' => $h, 'license' => license()]); exit;
}
if ($in && $post) {
  $do = $_POST['do'] ?? '';
  $msg = with_lock(function () use ($do) {
    $L = license(); $now = time(); $L->log = $L->log ?? [];
    switch ($do) {
      case 'paid':
        $amt = (int)($_POST['amount'] ?? 0); $from = max($now, (int)($L->paid_until ?? 0));
        $L->paid_until = strtotime('+1 year', $from); $L->log[] = ['t' => $now, 'what' => "Paid Rs $amt, valid till ".date('d M Y', $L->paid_until)];
        jwrite('license.json', $L); return 'Activated. Valid till '.date('d M Y', $L->paid_until).'.';
      case 'extend':
        $d = max(1, min(60, (int)($_POST['days'] ?? 0))); if (!$L->trial_start) $L->trial_start = $now;
        $L->extra_days = ($L->extra_days ?? 0) + $d; $L->log[] = ['t' => $now, 'what' => "Trial extended by $d days"];
        jwrite('license.json', $L); return "Trial extended by $d days.";
      case 'phone':
        $L->support_phone = preg_replace('/[^0-9 +]/', '', $_POST['phone'] ?? ''); jwrite('license.json', $L); return 'Help number saved.';
      case 'userpin':
        $s = load_state(); $id = $_POST['uid'] ?? ''; $pin = str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT); $hit = false;
        foreach ($s->users as $u) if ($u->id === $id) { $u->pin = $pin; $hit = true; }
        if (!$hit) return 'No such login.';
        $s->_rev++; jwrite('state.json', $s); $L->log[] = ['t' => $now, 'what' => "New PIN made for $id"]; jwrite('license.json', $L);
        return "New PIN for $id: $pin (shown once, note it down).";
      case 'ownerpin':
        $s = load_state(); foreach ($s->users as $u) if ($u->role === 'owner') $u->pin = '123456';
        $s->_rev++; jwrite('state.json', $s); $L->log[] = ['t' => $now, 'what' => 'Owner PIN reset to 123456']; jwrite('license.json', $L);
        return 'Owner PIN is now 123456. Ask the owner to change it in Settings.';
      case 'pw':
        $p = $_POST['newpw'] ?? ''; if (strlen($p) < 10) return 'Use at least 10 characters.';
        if (!password_verify($_POST['oldpw'] ?? '', super_hash())) return 'Current password is wrong.';
        jwrite('admin.json', ['hash' => password_hash($p, PASSWORD_DEFAULT)]); return 'Password changed. Use the new one next time.';
    }
    return '';
  });
}
$csrf = htmlspecialchars($_SESSION['csrf']);
function f($do, $inner, $btn) { global $csrf; return "<form method=post><input type=hidden name=csrf value=\"$csrf\"><input type=hidden name=do value=\"$do\">$inner<button>$btn</button></form>"; }
?><!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Apna Chulha Online admin</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;background:#f4f6f8;color:#14202b}main{max-width:640px;margin:24px auto;padding:0 16px;display:grid;gap:14px}
.c{background:#fff;border:1px solid #dde3e8;border-radius:12px;padding:16px}h1{font-size:20px;margin:0}h2{font-size:16px;margin:0 0 8px}form{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0}
input{font:inherit;padding:8px 10px;border:1px solid #c5cdd4;border-radius:8px}button{font:inherit;padding:8px 14px;border-radius:8px;border:0;background:#0d9488;color:#fff;cursor:pointer}
.msg{background:#ecfdf5;border:1px solid #10b981;padding:10px;border-radius:8px}.big{font-size:22px;font-weight:700}small{color:#5b6b78}</style></head><body><main>
<h1>Apna Chulha Online admin</h1>
<?php if ($msg) echo '<div class="msg">'.htmlspecialchars($msg).'</div>'; ?>
<?php if (!$in): ?>
<div class="c"><?= f('login', '<input name=id placeholder="Login ID" required autofocus autocomplete=username><input type=password name=pw placeholder="Password" required autocomplete=current-password>', 'Sign in') ?></div>
<?php else: $L = license(); $st = license_status($L); $s = load_state(); ?>
<div class="c"><h2>Licence</h2>
 <div class="big"><?= $st['mode'] === 'free' ? 'Free for now (no trial running)' : ($st['mode'] === 'paid' ? 'Paid, valid till '.date('d M Y', $st['until']) : ($st['mode'] === 'trial' ? (!empty($st['not_started']) ? 'Trial not started yet (starts at owner\'s first login)' : 'Free trial, '.$st['days_left'].' days left (ends '.date('d M Y', $st['until']).')') : 'Ended on '.date('d M Y', $st['until']))) ?></div>
 <small>Trial started: <?= $L->trial_start ? date('d M Y, h:i A', $L->trial_start) : 'not yet' ?></small>
 <?= f('paid', '<input type=number name=amount value=9999 style="width:110px"> ', 'Mark paid: 1 year') ?>
 <?= f('extend', '<input type=number name=days value=7 min=1 max=60 style="width:80px"> days ', 'Extend trial') ?>
</div>
<div class="c"><h2>Help number shown to the owner</h2><?= f('phone', '<input name=phone value="'.htmlspecialchars($st['support_phone']).'" placeholder="Your WhatsApp number">', 'Save') ?></div>
<div class="c"><h2>Shop data</h2><small>Bills today <?= count($s->bills ?? []) ?> · tables open <?= count($s->orders ?? []) ?> · menu items <?= count($s->menu ?? []) ?> · business day <?= htmlspecialchars($s->_day) ?></small>
 <?= f('backup', '', 'Download full backup') ?>
 </div>
<div class="c"><h2>Logins</h2><small>Make a new random PIN for one login (the old PIN stops working at once).</small>
<?php foreach ($s->users ?? [] as $u) echo f('userpin', '<input type=hidden name=uid value="'.htmlspecialchars($u->id).'"><span style="min-width:200px">'.htmlspecialchars($u->name.' ('.$u->id.', '.$u->role.')').(($u->on ?? true) ? '' : ' · off').'</span>', 'New PIN'); ?></div>
<div class="c"><h2>History</h2><small><?php foreach (array_reverse($L->log ?? []) as $x) echo date('d M Y H:i', $x->t ?? $x['t']).' · '.htmlspecialchars($x->what ?? $x['what']).'<br>'; ?></small></div>
<div class="c"><h2>Your hidden login password</h2><small>Used for this page and for the hidden owner login in the app.</small><?= f('pw', '<input type=password name=oldpw placeholder="Current password" required><input type=password name=newpw placeholder="New password, 10+ characters" required>', 'Change') ?></div>
<?= f('logout', '', 'Sign out') ?>
<?php endif; ?>
</main></body></html>
