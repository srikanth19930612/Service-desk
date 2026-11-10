# Local test mail

For development only: a mail server on your own machine, so you can raise requests by email,
reply to them and read what the desk sends, without a real mailbox. Nothing leaves the machine.

- **GreenMail** takes every mail sent to it and keeps a mailbox per address. Any address and any
  password signs in. Mail is kept in memory, so stopping it empties every mailbox.
- **Roundcube** is a webmail on top of it at http://localhost:8100. Sign in as any address (a
  requester's, a technician's) with any password to send and read mail as that person.

## Start and stop

```bash
docker compose -p servicedesk-mail -f docker-compose.mail.yml up -d
```

```bash
docker compose -p servicedesk-mail -f docker-compose.mail.yml down
```

## Settings

Either set the servers in Setup > Mail server settings (outgoing 127.0.0.1, port 3025, security
None, no user name, email address support@servicedesk.test; incoming 127.0.0.1, port 3143,
security None, user support@servicedesk.test, any password, folder INBOX), or in `.env` as
below; what is saved in Setup wins. Saving a password in Setup needs `SETTINGS_SECRET_KEY` in
`.env`.

### In `.env` (dev only)

```
SMTP_HOST="127.0.0.1"
SMTP_PORT="3025"
SMTP_USER=""
SMTP_PASSWORD=""
SMTP_FROM="Service Desk <support@servicedesk.test>"
IMAP_HOST="127.0.0.1"
IMAP_PORT="3143"
IMAP_SECURE="false"
IMAP_USER="support@servicedesk.test"
IMAP_PASSWORD="any value"
IMAP_MAILBOX="INBOX"
```

`IMAP_PASSWORD` must not be empty, but GreenMail accepts any value. To go back to logging mail
instead of sending it, empty `SMTP_HOST` and `IMAP_HOST`. Restart the dev server and the worker
after changing these. `docker-compose.prod.yml` reads `.env.deploy`, so production is not touched.

For a real Microsoft 365 mailbox instead, see docs/MICROSOFT-365.md.

## Raise a request by mail

1. Start the dev server and, in a second terminal, the worker: `npm run worker`. The worker
   reads the support mailbox every minute and sends queued mail every 15 seconds.
2. `npm run mail:check` signs in to both servers and reports; add `-- --send you@x.test` to send
   a test mail too.
3. Open http://localhost:8100, sign in as a requester's address, and write to
   `support@servicedesk.test`. Within a minute the request is raised and the requester gets
   "We received your request" in the same webmail. Reply to that mail to add to the request.
4. Mail to technicians (assignments, notes) lands in their own address's mailbox: sign in to
   Roundcube as them to read it.

Senders the desk does not know become requesters while Setup > Request settings accepts
unknown senders; email-to-request can be turned off on Setup > Mail server settings.

Links in the mails use `APP_URL`; set it to the address your dev server runs on (for example
http://localhost:3100) so they open the right page.
