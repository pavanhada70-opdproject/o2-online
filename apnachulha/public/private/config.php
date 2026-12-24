<?php
// Apna Chulha Online settings. Edit these values only.
return [
  // Business day starts at this hour (India time). Bills after midnight count for the evening before.
  'day_start_hour' => 5,
  'timezone'       => 'Asia/Kolkata',
  // pawan 2026-12-24: free for now, plan decided later. Set to false to start the trial below.
  'free'           => true,
  'trial_days'     => 14,
  'price_text'     => '₹9,999 for 1 year',
  'support_name'   => 'SOM Digital',
  'support_phone'  => '8516844487',
  // Hidden login for OPD Manager (pawan), from Railway variables. Never shown in the staff list.
  'super_id'       => getenv('SUPER_ID') ?: '__SUPER_ID__',
  'super_hash'     => getenv('SUPER_HASH') ?: '__SUPER_HASH__',
];
