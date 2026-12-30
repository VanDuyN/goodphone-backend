# Troubleshooting

## The server does not start

| Message | Cause and cure |
|---|---|
| `JWT_SECRET: Missing` | There is no `.env`, or the value in it is empty. `npm run setup` writes one and keeps the rest of the file. |
| `JWT_SECRET: Too easy to guess` | The value repeats a few characters. Empty it and run `npm run setup`. |
| `EADDRINUSE` | Another program uses the port. Set another `PORT` in `.env`, or look for it with `lsof -i :4000`. |
| `SQLITE_CANTOPEN` | The user that runs the server cannot write to the folder of `DATABASE_PATH`. SQLite writes two more files next to the database. |
| `Could not locate the bindings file` | `node_modules` comes from another system or another Node version. Run `npm ci` again. |

## The app does not reach the server

| Where the app runs | Address | If it fails |
|---|---|---|
| Emulator | `http://10.0.2.2:4000/` | `localhost` inside the emulator is the emulator itself. |
| Phone on USB | `http://localhost:4000/` | Run `adb reverse tcp:4000 tcp:4000` again after unplugging the phone. |

Open `/health` in the browser of the phone or emulator first. When that answers and the app does not, the address in the app is wrong. Release builds only accept `https`.

## An answer is not what you expect

- **401 `TOKEN_EXPIRED`** is normal after an hour: use the refresh token once and repeat the request.
- **429** means too many tries from one client; `Retry-After` says how many seconds to wait. When everybody gets it behind a reverse proxy, `TRUST_PROXY` is 0 and all clients look like one.
- **500** writes the reason to the log. Every answer has an `X-Request-Id`; look for that id:

  ```bash
  npm start | grep the-id-from-the-answer
  ```

- **503 `MAIL_UNAVAILABLE`**: a production server needs `SMTP_URL` and `MAIL_FROM`. When it answers 204 but no mail arrives, look for `password reset mail not sent` in the log, then in the spam folder. Mails about orders wait in the table `mails` and are tried again for a day: look for `mail not sent, will be tried again` and `mail given up`.
- **Chat messages arrive late or all at once** behind a reverse proxy: it collects the answer of the `events` routes before passing it on. The server asks nginx not to with `X-Accel-Buffering: no`; other proxies have a setting for it. The proxy also has to allow 30 seconds without data.
- For everything else, `error.code` is explained in [API.md](API.md).

## Start again with demo data

`npm run seed` adds the demo products to a database without products. To begin from nothing, stop the server and delete the `data/` and `uploads/` folders. This removes every account and order.

## Back up and restore

`npm run build` once, then `npm run backup` as often as you like, also while the server runs. It makes a folder such as `backups/goodphone-2026-12-30T02-00-00-000Z` with the database and the photos. Another place is `npm run backup -- /mnt/other-disk`. Keep a copy on another computer: a backup on the same disk is lost with it.

In Docker:

```bash
docker compose exec api node dist/backup.js /data/backups
docker compose cp api:/data/backups ./backups
```

To restore:

1. Stop the server.
2. Move the old database away, together with the files beside it that end in `-wal` and `-shm`. Left behind, they would be applied to the restored file.
3. Copy `goodphone.db` to `DATABASE_PATH` and `uploads/` to `UPLOAD_DIR`.
4. Start the server. A backup from an older version gets the missing migrations.
