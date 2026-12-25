#!/usr/bin/env bash
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
fail(){ echo "$*" >&2; exit 1; }
[[ $EUID == 0 ]] || fail "Run with sudo."
[[ $(uname -sm) == "Linux x86_64" && -d /run/systemd/system ]] || fail "Requires AMD64 Linux with systemd."
libc=$(getconf GNU_LIBC_VERSION) || fail "Requires glibc."
[[ $libc == glibc* ]] && printf '%s\n' 2.28 "${libc#glibc }" | sort -VC || fail "Requires glibc >= 2.28."
base=$1 api=$2 server=$3 action=$4
[[ $base =~ ^https://[a-zA-Z0-9.:-]+/[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+/releases/download/v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Invalid release URL."
[[ $api =~ ^https?://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._-]+)*$ && $server =~ ^[a-f0-9-]{36}$ ]] || fail "Invalid server."
[[ $action == configure || $action == upgrade ]] || fail "Choose configure or upgrade."
if [[ $api == http://* ]]; then
 echo "Warning: HTTP sends the agent token and metrics unencrypted. Use only on trusted development networks." >&2
fi
root=/opt/cloudops-agent
etc=/etc/cloudops-agent
service=cloudops-agent.service
version=${base##*/}
archive=cloudops-agent-linux-amd64.tar.gz
exec 9>/run/cloudops-agent-install.lock
flock -n 9 || fail "Another installation is in progress."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
upgrade_for_http=no
old=$(readlink "$root/current" || true)
if [[ $action == upgrade && $old == "$root/releases/$version."* ]]; then
 echo "Already running $version."
 exit 0
fi
if [[ -n $old ]]; then
 grep -Fxq "CLOUDOPS_SERVER_ID=$server" "$etc/agent.env" || fail "This installation belongs to a different server."
 if ! grep -Fxq "CLOUDOPS_URL=$api" "$etc/agent.env"; then
  [[ $action == configure ]] || fail "API changed. Run the install command and supply a token for the new address."
  if [[ $api == http://* && $old == "$root/releases/v1.0.0."* ]]; then
   read -rp "HTTP requires a newer agent. Upgrade to $version and reconfigure? [y/N] " answer
   [[ $answer == [Yy] ]] || exit 0
   upgrade_for_http=yes
  fi
  echo "New API address: $api"
 fi
 if [[ $action == configure ]]; then
  read -rp 'Replace the current token? [y/N] ' answer
  [[ $answer == [Yy] ]] || exit 0
 fi
elif [[ $action == upgrade ]]; then
 fail "Install the agent first."
fi

if [[ -z $old || $action == upgrade || $upgrade_for_http == yes ]]; then
 fetch(){ curl --proto '=https' -fsSL --max-time 180 "$base/$1" -o "$work/$1"; }
 fetch SHA256SUMS
 fetch "$archive"
 (cd "$work"; grep -E '^[0-9a-f]{64}  cloudops-agent-linux-amd64\.tar\.gz$' SHA256SUMS | sha256sum -c -) || fail "Package checksum failed."
 mkdir "$work/app"
 tar --no-same-owner -xzf "$work/$archive" -C "$work/app"
 "$work/app/node/bin/node" -v
 [[ v$("$work/app/node/bin/node" -p "require('$work/app/package.json').version") == "$version" ]] || fail "Version mismatch."
fi
if [[ $action == configure ]]; then
 read -rsp 'CloudOps token: ' token
 echo
 [[ $token == "$server."* && $token =~ ^[a-f0-9-]{36}\.[a-zA-Z0-9_-]{43}$ ]] || fail "Check the server ID and paste the complete token."
fi

if ! id cloudops-agent &>/dev/null; then
 useradd --system --user-group --no-create-home --shell /usr/sbin/nologin cloudops-agent
fi
install -d -m 0755 "$root/releases"
install -d -m 0750 -g cloudops-agent "$etc"
if [[ $action == configure ]]; then
 install -m 0640 -g cloudops-agent /dev/null "$etc/token.new"
 printf '%s\n' "$token" > "$etc/token.new"
 unset token
 mv -f "$etc/token.new" "$etc/token"
 printf 'CLOUDOPS_SERVER_ID=%s\nCLOUDOPS_URL=%s\n' "$server" "$api" > "$etc/agent.env"
fi

activate(){
 ln -sfn "$1" "$root/next"
 mv -Tf "$root/next" "$root/current"
 install -m 0644 "$root/current/cloudops-agent.service" /etc/systemd/system/
 systemctl daemon-reload
 systemctl enable "$service"
 systemctl restart "$service"
}
if [[ -d $work/app ]];then
 target=$(mktemp -d "$root/releases/$version.XXXXXX")
 cp -a "$work/app/." "$target/"
 chmod 755 "$target"
 if [[ -n $old ]];then ln -sfn "$old" "$root/previous";fi
 activate "$target"
else
 systemctl restart "$service"
fi
for i in {1..25}; do
 sleep 1
 invocation=$(systemctl show -p InvocationID --value "$service")
 logs=$(journalctl "_SYSTEMD_INVOCATION_ID=$invocation" -o cat --no-pager -n 15)
 if [[ $logs == *"Report accepted"* ]];then echo "CloudOps received the first report."; exit 0;fi
 if [[ $logs == *"Report failed: 401"* || $logs == *"Report failed: 403"* ]];then
 fail "Authentication failed. Rerun setup with the latest token. Rotation invalidates the previous token."
 fi
 if [[ $logs == *"Report failed:"* ]];then fail "Report rejected or API unreachable. Check journalctl -u cloudops-agent.";fi
done
if [[ $action == upgrade ]] && { ! systemctl is-active --quiet "$service" || [[ $(systemctl show -p NRestarts --value "$service") -gt 0 ]]; }; then
 activate "$old"
 fail "Local startup failed. Restored previous version."
fi
fail "First report unconfirmed. Check journalctl -u cloudops-agent."
