# HauntSync global device manager — development contract v1
Status: development only. Firmware counterpart: sumkindafreak/new_showduino branch hauntsync/global-device-manager.

The browser uses the existing Supabase user authentication. The preview reads the owner-scoped devices inventory; it never treats inventory as physical pairing. Existing local inventory remains untouched. No live database change is included.

## Required architecture
Comms initiates outbound verified TLS; no inbound ports or service-role keys in firmware/browser. Per-device credentials are revocable and independent of human sessions. Physical pairing proof is single-use, high-entropy and expiring; separate account-owned system records from user-supplied inventory. Membership roles: owner, operator, designer, technician; server verifies every access. Telemetry is read-only, last received server-side, unknown/stale never clear/ready; P4 remains authoritative. Never expose secrets in status.

## Non-negotiable
No browser, cloud service or remote operator can activate, clear, confirm, cancel or reset emergency, including aliases or direct API requests. Normal show stop is distinct. Remote start/pause/resume/normal stop requires explicit expiring local grant, exact allowlist, unique request ID, expiry, no replay, and P4 validation and acknowledgement. Never send raw UART commands or auto-start on deployment/reconnect. Local operation remains available without internet.

## Release gates
Pairing and revocation, account and member isolation, credential rotation, stale telemetry, existing deployment hash and acknowledgement, local permission expiry and revocation, channel compatibility, repeated playback, physical emergency and Director clearance, embedded WebUI rebuild, direct command/timeline/deployment bypass audit. No production deployment or hardware flashing until these pass.
