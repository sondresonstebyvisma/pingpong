# Putting the ladder online for free

Three free accounts: GitHub (code), Turso (database), Render (web host).

## 1. Turso (database)
1. Sign up at turso.tech, create a database called `pingpong`.
2. Copy its URL (starts with `libsql://`).
3. Create a database token and copy it.

## 2. GitHub (code)
1. Create a new **private** repository called `pingpong`.
2. Push this folder to it (Claude can run the commands once you are signed in to GitHub).

## 3. Render (web host)
1. Sign up at render.com with GitHub. New > Web Service > pick the `pingpong` repo.
2. Build command: `npm install`   Start command: `node server.js`   Instance type: Free
3. Environment variables:
   - `DATABASE_URL`     = the libsql:// URL from Turso
   - `TURSO_AUTH_TOKEN` = the Turso token
   - `APP_PASSWORD`     = the office password you choose
4. Deploy, then share the onrender.com link plus the password.

The free instance sleeps after ~15 minutes idle; the first visit then takes about a minute to wake.

## Keep it protected and awake
- **Set `APP_PASSWORD`** on Render (Environment tab). Without it the app is open to anyone with the link: they can add players, record matches and undo the last match. The server prints a warning at startup when it is missing. After 10 wrong passwords an IP is locked out for 15 minutes.
- **Cold starts:** to avoid the ~1 minute wake-up, point a free uptime monitor (e.g. UptimeRobot) at the site URL every 5 minutes. The app shows a "waking up" banner if a request takes more than 3 seconds.
