import { createHash, timingSafeEqual } from "crypto";
import express, { ErrorRequestHandler, Router } from "express";

type EventInput = { eventType: string; payload?: unknown };

export function createIngestRouter(
  ingest: (event: EventInput) => Promise<unknown>,
  getToken: () => string | undefined = () => process.env.INGEST_TOKEN
): Router {
  const router = Router();

  router.all("/ingest", (req, res, next) => {
    if (req.method !== "POST") {
      res.set("Allow", "POST").status(405).end();
      return;
    }
    const expected = getToken();
    const match = /^Bearer ([^\s]+)$/i.exec(req.get("authorization") ?? "");
    const digest = (value: string) => createHash("sha256").update(value).digest();
    if (!expected || !match || !timingSafeEqual(digest(match[1]), digest(expected))) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    if (!req.is("application/json")) {
      res.status(415).json({ error: "Expected application/json" });
      return;
    }
    next();
  }, express.json({ limit: "64kb" }), async (req, res, next) => {
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        typeof body.eventType !== "string" || !body.eventType.trim() ||
        Object.keys(body).some((key) => key !== "eventType" && key !== "payload")) {
      res.status(400).json({ error: "Invalid event" });
      return;
    }
    try {
      const event = await ingest({ eventType: body.eventType, payload: body.payload });
      res.status(201).json(event);
    } catch (error) {
      next(error);
    }
  });

  const handleParseError: ErrorRequestHandler = (error, _req, res, next) => {
    if (error.type === "entity.parse.failed" || error.type === "entity.too.large") {
      res.status(error.type === "entity.too.large" ? 413 : 400).json({ error: "Invalid request body" });
      return;
    }
    next(error);
  };
  router.use(handleParseError);
  return router;
}
