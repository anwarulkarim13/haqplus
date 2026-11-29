# Bridge Protocol v2.5 — as implemented in this store

Compatible with the v2.4 Android app. Only the PC recorder needs the v2.5 update.

## Authentication (unchanged)

Headers `X-API-KEY`, `X-TIMESTAMP` (epoch ms, ±5 min), `X-SIGNATURE` =
hex HMAC-SHA256(secret, `{timestamp}:{METHOD}:{path+query}:{signBody}`).
`signBody` is `""` for GET, the raw JSON for JSON POSTs, and the `commandId` field for the recording upload.
Credentials live in D1 (`store_settings`, group `call_sms_bridge`), set from the admin settings page.
If the bridge is switched off every endpoint answers 403.

## Device endpoints

| Endpoint | Notes |
| --- | --- |
| `POST /api/bridge/connect` | Handshake. Also marks the app as online. |
| `GET /api/bridge/poll` | Returns at most one CALL (only while no other call is live) and up to 10 SMS, oldest first. Claiming is atomic, so two overlapping polls never get the same command. Queued commands older than 30 min expire instead of being sent late. Marks the app online. |
| `POST /api/bridge/status` | Status reports may arrive out of order: a status never moves backwards and finished commands (ENDED, DELIVERED, FAILED) are never reopened. Unknown ids return `200 {found:false}`. |
| `GET /api/bridge/active-call` | Latest `IN_CALL` call (ignored after 2 h). Marks the recorder online. |
| `POST /api/bridge/recording` | multipart: `audio` (ogg/wav/mp3/m4a/webm/flac, ≤ 80 MB), `commandId`, `durationSec`, `voicePreset`. **Must send an `Origin` header equal to the website URL** (SvelteKit CSRF rule for multipart POSTs). Stored in R2 under an unguessable private key; responds `201 {recordingUrl:"/api/admin/bridge/recordings/<id>"}`. |

## Admin endpoints (admin session; menus `orders` or `settings`)

| Endpoint | Purpose |
| --- | --- |
| `GET /api/admin/bridge/commands?orderId=&type=&phone=&limit=&stats=1` | Feed: `enabled`, `defaults`, `health`, `stats`, `commands`. |
| `POST /api/admin/bridge/commands` | `{type, phone, message?, simSlot?, voicePreset?, orderId?}` queues a command. Phones are normalised to `01XXXXXXXXX`. |
| `PATCH /api/admin/bridge/commands/:id` | `{action:"cancel"}` cancels a queued command or closes a stuck one; `{action:"retry"}` queues a copy. |
| `GET /api/admin/bridge/recordings/:id[?download=1]` | Streams the recording with Range support. |

## Automatic clean-up

- PENDING for 30 min → FAILED (app was offline).
- DISPATCHED / DIALING / RINGING with no report for 15 min → FAILED.
- IN_CALL for 2 h with no ENDED → ENDED.

## Database

`bridge_commands` (migration 0009) plus `recording_key`, `created_by` and a `(type, status, updated_at)`
index (migration 0010). `recording_url` is kept only for recordings uploaded before 0010.
