<?php
// O2 Online settings. Edit these values only.
return [
  // Business day starts at this hour (India time). Bills after midnight count for the evening before.
  'day_start_hour' => 5,
  'timezone'       => 'Asia/Kolkata',
  'trial_days'     => 14,
  'price_text'     => '₹9,999 for 1 year',
  'support_name'   => 'SOM Digital',
  'support_phone'  => '8516844487',          // pawan's WhatsApp number, 10 digits, shown on the trial screen
  // Hidden login for OPD Manager (pawan). Works on the normal sign-in screen and on admin.php.
  // It never appears in the shop's staff list. Password stored only as a hash; change it from admin.php.
  'super_id'       => getenv('SUPER_ID') ?: '__SUPER_ID__',
  'super_hash'     => getenv('SUPER_HASH') ?: '__SUPER_HASH__',
];
