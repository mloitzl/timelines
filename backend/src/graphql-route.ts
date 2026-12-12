import { RequestHandler, Router } from "express";
import cors from "cors";

export function createGraphqlRouter(
  corsOptions: cors.CorsOptions,
  middleware: RequestHandler
): Router {
  const router = Router();
  router.all("/graphql", cors<cors.CorsRequest>(corsOptions), middleware);
  return router;
}
