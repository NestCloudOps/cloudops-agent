import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ConfigModule } from "@nestjs/config";
import { validate } from "./reporter";
import { MonitoringModule } from "./monitoring";
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true,
      skipProcessEnv: true,
      validate,
    }),
    MonitoringModule,
  ],
})
class AppModule {}
async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    abortOnError: false,
    logger: ["log", "warn"],
  });
  app.enableShutdownHooks();
}
bootstrap().catch(() => {
  console.error("CloudOps agent startup failed. Check configuration.");
  process.exitCode = 1;
});
