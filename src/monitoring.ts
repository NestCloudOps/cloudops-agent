import { Injectable, Logger, Module } from "@nestjs/common";
import { ScheduleModule, Interval } from "@nestjs/schedule";
import { CollectorsModule, Collectors } from "./collectors";
import { ReporterModule, Reporter } from "./reporter";
import { isAxiosError } from "axios";
@Injectable()
export class Monitoring {
  private running?: Promise<void>;
  private stopping = false;
  private logger = new Logger(Monitoring.name);
  constructor(
    private collectors: Collectors,
    private reporter: Reporter,
  ) {}
  onApplicationBootstrap() {
    void this.tick();
  }
  async onModuleDestroy() {
    this.stopping = true;
    await this.running;
  }
  @Interval(60000)
  tick() {
    if (this.stopping || this.running) return;
    return (this.running = this.report().finally(() => {
      this.running = undefined;
    }));
  }
  private async report() {
    try {
      await this.reporter.send(await this.collectors.collect());
      this.logger.log("Report accepted");
    } catch (e) {
      this.logger.warn(
        isAxiosError(e)
          ? "Report failed: " + (e.response?.status ?? "network failure")
          : "Collection or configuration error",
      );
    }
  }
}
@Module({
  imports: [ScheduleModule.forRoot(), CollectorsModule, ReporterModule],
  providers: [Monitoring],
})
export class MonitoringModule {}
