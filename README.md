# CloudOps agent

A standalone NestJS process for AMD64 Linux hosts running systemd. It opens no inbound port. The release carries Node.js 24.24.0, the compiled agent and production dependencies. The installer checks for glibc 2.28 or newer. Hosts need Bash, curl, gzip, tar, coreutils, util-linux, useradd and sudo.

## Install or replace a token

1. Open the server in CloudOps as an administrator. Issue the server token and keep the one-time dialog open.
2. Copy the install command and run it on the target host. Paste the token only at the hidden prompt. Check that the host receives a successful first report.
3. Run `systemctl status cloudops-agent` and `journalctl -u cloudops-agent -n 30` to diagnose problems. A 401 or 403 calls for checking the server ID and active token. Rotate only if needed. Issuing a token invalidates the old one immediately.
4. To replace a token, rerun the install command and confirm replacement. The installed version stays in place unless switching an HTTPS-only v1.0.0 installation to HTTP. In that case, confirm the upgrade first. Changing the API address requires the configuration command and a fresh token prompt.

The service runs as cloudops-agent. Configuration lives under /etc/cloudops-agent. The protected token file is separate from agent.env. The install command never contains the credential.

## Reporting

The first sample is immediate. A 60-second interval skips overlapping runs. The reporter sends a new UUID with each sample to POST /api/metrics, authenticating with X-Metrics-Agent-Token using the configured HTTP or HTTPS URL. Use HTTPS in production. HTTP sends credentials and metrics unencrypted and is intended for trusted local testing. It never queues stale readings. The API uses receipt time for heartbeat detection.

CPU comes from a half-second delta in /proc/stat. RAM uses MemAvailable and MemTotal. Mounted local block filesystems come from /proc/self/mountinfo and statfs. Used bytes exclude free blocks. Multiple paths to a volume share one reading. Filesystem UUIDs are preferred. Without readable UUIDs the agent hashes the device name, which can change after a reboot. A partial scan marks the inventory incomplete. If no local filesystem can be read, the cycle fails and logs an error. Container-only overlay mounts are unsupported.

## Upgrade, rollback and removal

Use the dashboard upgrade command to install a newer stable release. No background update runs. The installer retains the previous version and verifies startup. For manual rollback, confirm that /opt/cloudops-agent/previous points to the expected version, then run the following as root.

```sh
cd /opt/cloudops-agent
test -x previous/node/bin/node || exit 1
ln -sfn "$(readlink previous)" next
mv -Tf next current
install -m 0644 current/cloudops-agent.service /etc/systemd/system/
systemctl daemon-reload
systemctl restart cloudops-agent
journalctl -u cloudops-agent -n 20
```

To retire the agent, revoke its CloudOps token, disable and stop cloudops-agent.service, then remove its service unit, dedicated configuration and version directories. Reload systemd. Confirm the dedicated user has no other role before removing it. Review old release directories periodically.

## Build and release

Use the pinned pnpm version from package.json and Node 24.24.0 on Linux AMD64. Run `pnpm install --frozen-lockfile --ignore-scripts`, `pnpm lint`, `pnpm test` and `bash packaging/build.sh`. The packaging script expects a Node distribution with its LICENSE alongside the bin directory.

A tag matching the package version, such as v1.0.0, builds a draft GitHub release. Test the installer on an isolated host before publishing. Publish install.sh, SHA256SUMS and cloudops-agent-linux-amd64.tar.gz together. SHA-256 catches corruption. A party able to replace both a file and the published checksum could bypass this check.

Deploy the compatible backend first. Configure AGENT_PUBLIC_API_URL to the backend HTTP or HTTPS base including /api and AGENT_RELEASE_REPO to the public owner/repository. Confirm that the dashboard shows the new version. Test network interruption, rotation and recovery on a pilot host before expanding.
