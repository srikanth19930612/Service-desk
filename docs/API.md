# The service desk API (version 1)

For another system that needs to read or raise requests, or to report alarms, without a person
signing in: a monitoring tool, a website form, a script.

The API is closed until an administrator makes a key in **Setup > Users & permissions > API keys**.

## Keys

- A key looks like `sdk_AbCdEfGh_` followed by 40 more characters. It is shown **once**, when it is
  made. The desk keeps only a hash of it and its first 12 characters, so nobody, the desk included,
  can show it again. If it is lost, revoke it and make another.
- Each key **acts as one technician**. It sees the requests they may see and does what they may do,
  no more. Use a technician account made for the purpose, with only the rights the other system
  needs; its own sign-in can be turned off.
- Each key holds one or more of: **Read requests**, **Create requests and add notes**,
  **Report alarms that open requests**.
- A key can be given an end date, and can be revoked at any time. A revoked or ended key stops
  working at once. Setup shows when and from which address each key was last used.
- Treat a key like a password. Send it only over HTTPS. Never put it in a web page, a URL or a
  mail.

Send the key with every call:

```
Authorization: Bearer sdk_AbCdEfGh_...
```

A sign-in cookie is never accepted by the API, so a page open in someone's browser cannot use it.

## Answers

Every answer is JSON. A call that worked answers `{ "data": ... }`. One that did not answers:

```json
{ "error": { "code": "invalid", "message": "Check the fields.", "fields": { "subject": ["Give a subject."] } } }
```

| Status | Code | Meaning |
|---|---|---|
| 400 | `bad_json` | The body is not one JSON object. |
| 401 | `unauthorized` | No key, or a key that is wrong, revoked or ended. |
| 403 | `forbidden` | The key, or the technician it acts as, may not do this. |
| 404 | `not_found` | No such request, or one the technician may not see. |
| 413 | `too_large` | The body is over 100,000 bytes. |
| 415 | `unsupported_media_type` | The body was not sent as `application/json`. |
| 422 | `invalid` | A field is missing, wrong or not known. `fields` says which. |
| 429 | `rate_limited`, `too_many_attempts`, `alarm_limit` | Too many calls; see Limits. |

A field the API does not know is refused, not ignored.

## Limits

| Limit | Default | Setting (server environment) |
|---|---|---|
| Calls with one key | 120 a minute | `API_RATE_PER_MINUTE` (0 turns it off) |
| Calls without a valid key, from one address | 20 a minute | fixed |
| New requests opened by one key's alarms | 30 an hour | `API_ALARM_REQUESTS_PER_HOUR` |

A refused call says how long to wait in the `Retry-After` header, where it applies. The desk's
general ceiling on calls from one address applies as well.

## Calls

### `GET /api/v1/me`

Checks a key. Needs any valid key.

```json
{ "data": { "key": "Monitoring", "starts_with": "sdk_AbCdEfGh", "scopes": ["alarms"], "acts_as": "Monitoring Integration" } }
```

### `GET /api/v1/requests`

The requests the technician may see, by number, oldest first. Needs **Read requests**.

| Query | Meaning |
|---|---|
| `status` | `open`, `closed` or `all` (default). |
| `updated_since` | Only requests changed at or after this time, such as `2027-01-15T09:00:00Z`. |
| `limit` | 1 to 100 (default 50). |
| `after` | Continue after this request number: the `next` of the page before. |

```json
{ "data": [ { "number": 1042, "ref": "INC-1042", "kind": "incident", "subject": "...", "status": "Open",
    "open": true, "priority": "High", "category": null, "group": null, "site": "Head Office",
    "customer": null, "requester": { "name": "...", "email": "..." }, "technician": null,
    "created_at": "...", "updated_at": "...", "response_due_at": null, "due_at": "...",
    "overdue": false, "resolved_at": null, "closed_at": null, "url": "https://desk/requests/1042" } ],
  "next": 1042 }
```

`next` is `null` on the last page.

### `GET /api/v1/requests/{number}`

One request, with its `description` as plain text. Needs **Read requests**.

### `POST /api/v1/requests`

Raises a request. Needs **Create requests and add notes**, and the technician must be allowed to
create requests. Business rules, SLAs and notifications apply as they do to a request made on the
console. Answers 201 with the request.

| Field | |
|---|---|
| `subject` | Required, up to 250 characters. |
| `description` | Plain text, up to 50,000 characters. |
| `kind` | `incident` (default) or `service_request`. |
| `requester_email` | Someone the desk already knows and who is active. Left out, the request is raised for the technician the key acts as. A key does not create people. |
| `priority`, `category`, `site`, `group` | By name, as Setup shows them. A name that does not exist is refused. |

### `POST /api/v1/requests/{number}/notes`

Adds a note. Needs **Create requests and add notes**, and the technician must be allowed to edit
the request. Answers 201.

| Field | |
|---|---|
| `text` | Required, up to 20,000 characters. |
| `public` | `true` shows the note to the requester. Default `false`. |

### `POST /api/v1/alarms`

A monitoring system reports that something is wrong, or that it has cleared. Needs **Report alarms
that open requests**, and the technician must be allowed to create requests.

| Field | |
|---|---|
| `source` | The system reporting, such as `zabbix`. Up to 60 letters, digits, spaces or `. : @ / - _`. |
| `key` | What the alarm is about. It must be the same on every report of the same problem, such as `nas-01/disk` or the monitoring system's own alert id. Up to 200 characters. |
| `state` | `problem` or `resolved`. |
| `title` | Up to 200 characters. Becomes the request's subject, after the source in brackets. |
| `detail` | Up to 5,000 characters. Goes into the request's description. |
| `severity` | `critical`, `warning` or `info`. |

What the desk does:

- **A first `problem`** opens an incident with the subject `[source] title`, raised for the
  technician the key acts as. Answers 201. Use a business rule on the subject to send alarms to a
  group or set their priority.
- **The same `problem` again**, while that request is open, opens nothing: it is counted. Answers
  200 with the same request. A monitoring system may repeat a report as often as it likes.
- **`resolved`** adds a private note to the request, "The alarm cleared". It does **not** close the
  request: whether the cause is dealt with is a technician's decision.
- **`problem` after `resolved`**, with the request still open, adds a note, "The alarm is back".
- **`problem` after the request was completed** opens a new request.
- Two reports of a new alarm arriving at the same moment open one request; the other is answered
  202.
- When one key's alarms have opened 30 requests within an hour, further new alarms are refused
  with 429 `alarm_limit` until the hour has passed, so a monitoring system that goes wrong cannot
  fill the desk. Repeats of alarms that already have a request are still answered.

```json
{ "data": { "opened": true, "state": "problem", "count": 1,
    "request": { "number": 1043, "ref": "INC-1043", "url": "https://desk/requests/1043" } } }
```

## Examples

```
curl -H "Authorization: Bearer $KEY" https://desk.example.com/api/v1/me

curl -X POST https://desk.example.com/api/v1/alarms \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"source":"zabbix","key":"nas-01/disk","state":"problem","title":"Disk almost full","severity":"warning"}'
```

## What is recorded

Every request raised, note added and alarm request opened through the API is in the audit log
under the technician the key acts as, with how the key starts and the address the call came from.
Making and revoking a key is in the audit log under the administrator who did it. The key itself
is in no log.
