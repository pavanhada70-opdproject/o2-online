# Apna Chulha Online

Online billing for Apna Chulha Family Restaurant (Akodia, Shujalpur Road): order taker (waiter phone), kitchen screen, billing counter and owner screens.

- `public/` is the website (PHP + JSON files, no database). Data lives in `/data` (Railway volume). Runs on its own Railway service with root directory `apnachulha`.
- Logins: only users the owner adds. Starting PINs come from the Railway variable `START_PINS` (JSON, never in this repo); after that the owner changes them in the app.
- Hidden OPD Manager login comes from Railway variables `SUPER_ID` and `SUPER_HASH` (password hash only).
- `public/admin.php`: licence (free for now, see `private/config.php`), new PIN for any login, backup.
- Each screen keeps a copy in the browser, so it keeps working without internet and saves when the internet is back.
- `build/seed.js <demo.html>` makes `public/private/seed.json` (starting menu, tables, logins without PINs).
