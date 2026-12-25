import { Injectable, Module } from "@nestjs/common";
import { readFile, statfs, readdir, realpath } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { basename } from "node:path";
import { createHash } from "node:crypto";

export function cpu(line: string) {
  const ticks = line.trim().split(/\s+/).slice(1, 9).map(Number);
  return { total: ticks.reduce((a, b) => a + b, 0), idle: ticks[3] + ticks[4] };
}
export function memory(text: string) {
  const kb = (key: string) =>
    Number(text.match(new RegExp("^" + key + ":\\s+(\\d+)", "m"))?.[1]);
  return percent(kb("MemTotal") - kb("MemAvailable"), kb("MemTotal"));
}
function percent(n: number, total: number) {
  if (!(total > 0 && n >= 0 && n <= total))
    throw Error("Invalid host counters");
  return Math.round((n * 10000) / total) / 100;
}
const unescapePath = (s: string) =>
  s.replace(/\\([0-7]{3})/g, (_, oct: string) =>
    String.fromCharCode(parseInt(oct, 8)),
  );
export function mounts(info: string) {
  const unique = new Map<string, string>();
  for (const line of info.trim().split("\n")) {
    const [left, right] = line.split(" - ");
    if (!right) continue;
    const [fs, source] = right.split(" ");
    if (
      !source.startsWith("/dev/") ||
      /^(squashfs|iso9660|tmpfs|devtmpfs|overlay|autofs|nsfs|erofs)$/.test(
        fs,
      ) ||
      /^\/dev\/(loop|ram|zram)/.test(source)
    )
      continue;
    const path = unescapePath(left.split(" ")[4]);
    const prev = unique.get(source);
    if (!prev || path.length < prev.length) unique.set(source, path);
  }
  return unique;
}
async function identities() {
  const ids = new Map<string, string>();
  const dir = "/dev/disk/by-uuid/";
  for (const name of await readdir(dir).catch(() => [])) {
    const device = await realpath(dir + name).catch(() => null);
    if (device) ids.set(device, name);
  }
  return ids;
}
@Injectable()
export class Collectors {
  async collect() {
    const readCpu = async () =>
      cpu((await readFile("/proc/stat", "utf8")).split("\n")[0]);
    const before = await readCpu();
    await delay(500);
    const after = await readCpu();
    const total = after.total - before.total;
    const cpuUsage = percent(total - (after.idle - before.idle), total);
    const ramUsage = memory(await readFile("/proc/meminfo", "utf8"));
    const filesystems = [];
    const ids = await identities();
    let inventoryComplete = true;
    const seen = new Set<string>();
    for (const [source, mountPoint] of mounts(
      await readFile("/proc/self/mountinfo", "utf8"),
    )) {
      try {
        const device = await realpath(source).catch(() => source);
        const key = ids.get(device) ?? "device:" + basename(device);
        const id = createHash("sha256").update(key).digest("hex");
        if (seen.has(id)) continue;
        const s = await statfs(mountPoint, { bigint: true });
        const size = s.blocks * s.bsize,
          used = (s.blocks - s.bfree) * s.bsize;
        if (size <= 0n || used < 0n || used > size) throw Error();
        filesystems.push({
          id,
          mountPoint,
          usedBytes: String(used),
          totalBytes: String(size),
        });
        seen.add(id);
      } catch {
        inventoryComplete = false;
      }
    }
    if (!filesystems.length) throw Error("No readable local volumes");
    return {
      cpuUsage,
      ramUsage,
      inventoryComplete,
      filesystems,
      diskUsage: Math.max(
        ...filesystems.map((f) =>
          percent(Number(f.usedBytes), Number(f.totalBytes)),
        ),
      ),
      isUp: true,
    };
  }
}
@Module({ providers: [Collectors], exports: [Collectors] })
export class CollectorsModule {}
