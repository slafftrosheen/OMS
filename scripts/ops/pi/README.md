# OMS on Raspberry Pi

The application lives in /opt/reclame-oms. The services use Node.js, the local Supabase stack and a private environment file. Keep credentials, tunnel addresses, database dumps and compiled builds outside Git.

## Files installed on the Pi

| File | Destination |
| --- | --- |
| reclame-oms.service | /etc/systemd/system/reclame-oms.service |
| 30-sandbox.conf | /etc/systemd/system/reclame-oms.service.d/30-sandbox.conf |
| oms-preview.service | /etc/systemd/system/oms-preview.service |
| oms-quick-tunnel.service | /etc/systemd/system/oms-quick-tunnel.service |
| oms-preview | /usr/local/sbin/oms-preview (root-owned, executable) |
| listener.mjs | /opt/oms-preview/listener.mjs |

The private unit is a template. Set ORIGIN to the actual private OMS origin before installing it. Use the existing service account or adapt the sandbox drop-in. Keep /opt/reclame-oms/.env readable only by the service account and root. Reload systemd after any unit change.

## Release checks

Build with npm ci and npm run build in a separate checkout at the target revision. Keep a database backup and both prior builds. Verify pending migrations before switching releases. The chat drawings migration adds three MIME types to the existing private chat bucket. EPS uses Ghostscript and CorelDRAW conversion uses LibreOffice Draw with the Debian python3-uno package. Verify the bridge with `/usr/bin/python3 -I -c "import uno"`. Check that gs and soffice are available to the service.

The private service runs build/index.js on port 3000. The optional HTTPS listener uses its own copy of build, node_modules, packages and package.json in /opt/oms-preview. Keep those files root-owned and readable by the dynamic service user. Refresh both builds together. Keep the environment file out of that directory.

Check /api/build-info and /api/health privately after a release. The application build reports the commit used for compilation. Changes limited to these operational files and CI do not require recompiling the app.

## Temporary test access

The public listener uses the live database. Anyone with the URL can reach the login screen. Registration and scheduled jobs are disabled on this listener. Signed-in edits affect live data.

With cloudflared installed at /usr/local/bin/cloudflared, run sudo oms-preview start to open a temporary link. Run sudo oms-preview status to retrieve it and sudo oms-preview stop to close it. Leave both temporary services disabled at boot. Restarting the tunnel changes the address.

Run these checks from the repository root while the tunnel is active. The browser check needs Playwright Chromium installed or OMS_QA_CHROMIUM_EXECUTABLE set to its executable.

    python3 scripts/ops/pi/verify-preview.py
    python3 scripts/ops/pi/verify-preview.py public
    node scripts/ops/pi/public-test.cjs

The checks verify the login screen, blocked registration and signed-out access restrictions without creating an account or an order.
