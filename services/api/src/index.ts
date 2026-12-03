/**
 * NOX Guard backend entry point.
 * Fastify server with CORS, rate limiting, JSON parsing, and all API routes.
 */

import fastify, { FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import { config } from "@/config/env";
import authRoutes from "@/routes/auth";
import adminRoutes from "@/routes/admin";
import salespersonRoutes from "@/routes/registrations";
import activationRoutes from "@/routes/activation";
import customerRoutes from "@/routes/customer";
import emailRoutes from "@/routes/email";
import securityEventRoutes from "@/routes/security-events";
import evidenceRoutes from "@/routes/evidence";
import smsWebhookRoutes from "@/routes/sms-webhook";
import { ActivationFlowError } from "@/services/activationFlow";
import { startActivationWorkers } from "@/services/activationWorker";

export async function buildApp(): Promise<FastifyInstance> {
  const app = fastify({ logger: config.nodeEnv !== "test" });

  await app.register(cors, {
    origin: (origin, cb) => {
      // Allow the configured app base URL and mobile origins
      const allowed = [config.appBaseUrl, "*"];
      cb(null, allowed.includes(origin ?? "*") || !origin);
    },
    credentials: true,
  });

  await app.register(multipart, { limits: { fields: 10, fileSize: 50 * 1024 * 1024 } });
  await app.register(rateLimit, {
    max: config.rateLimitMax,
    timeWindow: config.rateLimitTimeWindow,
  });

  // Health check
  app.get("/health", async () => ({ status: "ok", service: "nox-guard-api" }));

  // API routes (prefix /api)
  app.register(authRoutes, { prefix: "/api/auth" });
  app.register(adminRoutes, { prefix: "/api/admin" });
  app.register(salespersonRoutes, { prefix: "/api/salesperson" });
  app.register(activationRoutes, { prefix: "/api/activation" });
  app.register(customerRoutes, { prefix: "/api/customer" });
  app.register(emailRoutes, { prefix: "/api/email" });
  app.register(securityEventRoutes, { prefix: "/api/security-events" });
  app.register(evidenceRoutes, { prefix: "/api/evidence" });
  app.register(smsWebhookRoutes, { prefix: "/api/webhooks/sms" });

  // Global error handler
  app.setErrorHandler((error, request, reply) => {
    // Expected workflow errors are safe, structured responses — not crashes.
    if (error instanceof ActivationFlowError) {
      return reply.status(error.statusCode).send({
        error: error.message,
        code: error.code,
        ...(error.meta ? { details: error.meta } : {}),
      });
    }

    app.log.error(error);
    const statusCode = error.statusCode || 500;
    return reply.status(statusCode).send({
      error: statusCode === 500 ? "Internal server error" : error.message,
    });
  });

  return app;
}

const start = async () => {
  try {
    const server = await buildApp();
    await server.listen({ port: config.port, host: "0.0.0.0" });
    server.log.info(`NOX Guard API listening on :${config.port}`);
    startActivationWorkers();
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
};

// Only start the server when this file is executed directly (not when imported
// by tests).
if (require.main === module) {
  start();
}
