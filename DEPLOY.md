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
