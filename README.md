# O2 Online

Online version of the O2 Restro & Cafe + Oxygen Fitness software (owner, restaurant reception, gym desk, kitchen screens).

- `public/` is the website (PHP + JSON files, no database). Data lives in `/data` (Railway volume).
- Hidden OPD Manager login comes from Railway variables `SUPER_ID` and `SUPER_HASH` (password hash only).
- `public/admin.php`: trial, mark paid 1 year, backup, owner PIN reset.
- `build/patch.py` builds `public/index.html` from the demo page; `build/seed.js` makes the starting menu.
