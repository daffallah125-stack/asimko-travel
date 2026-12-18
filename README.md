# ASIMKO Travel & Tourism Website

A no-third-party-dependency Node.js website for ASIMKO Travel & Tourism Agency. Includes Arabic-first responsive public pages, English toggle, Umrah packages, booking form, SQLite storage, and a password-protected admin dashboard.

## Requirements
- Node.js 22.13.0 or newer (uses the built-in `node:sqlite` module).

## Run locally
1. Copy `.env.example` to `.env` and set a strong `ADMIN_PASSWORD` and a random `SESSION_SECRET` (at least 32 characters).
2. Run `npm start` (the `.env` file is loaded automatically; no `npm install` required).
4. Open `http://localhost:3000`.

Example (Linux/macOS):
```sh
export ADMIN_PASSWORD='use-a-long-unique-password'
export SESSION_SECRET='replace-this-with-a-long-random-secret-value'
npm start
```

Admin page: `/admin.html`.

## Deployment notes
- Use a Node.js host that supports Node 22.13+ and persistent disk storage.
- Set `ADMIN_PASSWORD`, `SESSION_SECRET`, `PORT` (if required), and `DB_PATH` in the host environment.
- Mount persistent storage and set `DB_PATH` to a file on that persistent volume, e.g. `/var/data/asimko.sqlite`.
- Use HTTPS in production. The server sets the Secure cookie flag when `NODE_ENV=production`.
- Back up the SQLite database regularly.

## Important
- The package prices are stored in the database and seeded on first startup: 700, 3200, and 2600 SAR.
- All three listed Umrah packages are described as including accommodation, ticket, and transportation.
- No street addresses, social links, WhatsApp number, or extra business claims have been invented.
- The admin password is intentionally not preconfigured. Set it securely in the hosting environment before making the admin page public.
- The public Google Fonts import is optional; if offline, the site falls back to system Arabic fonts.
