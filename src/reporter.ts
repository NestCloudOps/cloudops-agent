import { randomUUID } from "node:crypto";
import { HttpModule, HttpService } from "@nestjs/axios";
import { Injectable, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
export function validate(env: Record<string, unknown>) {
  const endpoint = new URL(String(env.CLOUDOPS_URL));
  if (
    !["http:", "https:"].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  )
    throw Error("Expected HTTP or HTTPS API base");
  const token = readFileSync(String(env.CLOUDOPS_TOKEN_FILE), "utf8").trim();
  if (
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.[\w-]{43}$/.test(token) ||
    token.split(".")[0] !== env.CLOUDOPS_SERVER_ID
  )
    throw Error("Invalid server configuration");
  return {
    endpoint: endpoint.href.replace(/\/$/, "") + "/metrics",
    serverId: env.CLOUDOPS_SERVER_ID,
    credentials: { token },
    version: JSON.parse(
      readFileSync(join(__dirname, "../package.json"), "utf8"),
    ).version,
  };
}
@Injectable()
export class Reporter {
  constructor(
    private http: HttpService,
    private config: ConfigService,
  ) {}
  async send(sample: object) {
    const get = (key: string) => this.config.getOrThrow<string>(key);
    await this.http.axiosRef.post(
      get("endpoint"),
      {
        ...sample,
        reportId: randomUUID(),
        serverId: get("serverId"),
        agentVersion: get("version"),
      },
      {
        headers: { "X-Metrics-Agent-Token": get("credentials.token") },
        timeout: 10000,
        maxRedirects: 0,
        proxy: false,
        signal: AbortSignal.timeout(15000),
      },
    );
  }
}
@Module({ imports: [HttpModule], providers: [Reporter], exports: [Reporter] })
export class ReporterModule {}
