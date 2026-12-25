const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mounts, memory, cpu } = require("../dist/collectors");
const { Monitoring } = require("../dist/monitoring");
test("local inventory excludes virtual mounts, remote storage and aliases", () => {
  const result = mounts(
    "1 0 8:1 / / rw - ext4 /dev/a rw\n2 0 8:1 / /copy rw - ext4 /dev/a rw\n3 0 0:9 / /tmp rw - tmpfs tmpfs rw\n4 1 8:2 / /my\\040data rw - xfs /dev/b rw\n5 0 0:2 / /data rw - nfs host:/data rw",
  );
  assert.deepEqual([...result.values()], ["/", "/my data"]);
  assert.equal(memory("MemTotal: 100 kB\nMemAvailable: 23 kB"), 77);
  assert.deepEqual(cpu("cpu 1 2 3 4 5 6 7 8 9 10"), { idle: 9, total: 36 });
});
test("no concurrent collection or replay during shutdown", async () => {
  let sent = 0;
  const m = new Monitoring(
    { collect: async () => ({}) },
    {
      send: async () => {
        sent++;
      },
    },
  );
  await Promise.all([m.tick(), m.tick()]);
  await m.onModuleDestroy();
  await m.tick();
  assert.equal(sent, 1);
});

test("reporter sends unique reports and confines the token to its header", async () => {
  const { Reporter } = require("../dist/reporter");
  const calls = [];
  const reporter = new Reporter(
    { axiosRef: { post: async (...args) => calls.push(args) } },
    {
      getOrThrow: (key) =>
        ({
          "credentials.token": "dummy",
          endpoint: "https://example.test/api/metrics",
          serverId: "host",
          version: "1.0.0",
        })[key],
    },
  );
  await reporter.send({ cpuUsage: 5 });
  await reporter.send({ cpuUsage: 5 });
  const [url, payload, options] = calls[0];
  assert.equal(url, "https://example.test/api/metrics");
  assert.equal(options.headers["X-Metrics-Agent-Token"], "dummy");
  assert.equal(options.maxRedirects, 0);
  assert.equal(payload.agentVersion, "1.0.0");
  assert.notEqual(payload.reportId, calls[1][1].reportId);
  assert.equal(JSON.stringify(payload).includes("dummy"), false);
});
