# Call & SMS Bridge — website side (Protocol v2.5)

This store already has the whole website side of the Bridge built in. This folder holds the
pieces that run elsewhere and the notes for setting them up.

- `pc-bluetooth-recorder/` — Windows recorder (v2.5). Replace the v2.4 copy you have with this one.
- `WEBSITE_API_DOCUMENTATION.md` — the API contract as implemented here.

## One-time setup

1. Deploy the site and apply the database migrations:
   `npx wrangler d1 migrations apply haqplus --remote`
   (adds `0009_bridge_commands` if it is not there yet and `0010_bridge_recordings_private`).
2. Admin → Settings → **Call & SMS Bridge**: turn it on, set the API Key and Secret (Auto Generate
   or paste the ones from the Android app), then save. Both sides must hold the same values.
3. Android app → Add Site → website URL + the same Key/Secret → **Test Ping** must show ✓.
4. PC: `pip install -r pc-bluetooth-recorder/requirements.txt`, copy the three `set …` lines from the
   settings page into a Command Prompt, then run `python pc_bluetooth_call_recorder.py`.
5. The live console on the settings page shows whether the app and recorder are online. Send a test
   call to your own number.

## Where it shows up in the admin panel

- **Order details page** → "SIM কল ও SMS" card: one-click call through the Bridge phone, SMS with
  ready templates, and the call/SMS history of that order with recordings.
- **Settings → Call & SMS Bridge** → live console: health, today's counts, test call/SMS, full log,
  cancel / retry, recording player and download.
