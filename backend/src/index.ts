if (process.env.BETTERSTACK_SOURCE_TOKEN) {
  require("./instrumentation");
}
import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@apollo/server/express4";
import { ApolloServerPluginDrainHttpServer } from "@apollo/server/plugin/drainHttpServer";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import { createServer } from "http";
import { WebSocketServer } from "ws";
import { useServer } from "graphql-ws/use/ws";
import { makeExecutableSchema } from "@graphql-tools/schema";
import { ingestEvent, resolvers } from "./resolvers";
import { createIngestRouter } from "./ingest";
import { createGraphqlRouter } from "./graphql-route";
import GraphQLJSON from "graphql-type-json";
import { startDeviceStateWatcher } from "./deviceStateWatcher";
import { startDehumidifierRunWatcher } from "./dehumidifierRunWatcher";
import { readFileSync } from "fs";
import { join } from "path";

// Load GraphQL schema from file
const typeDefs = readFileSync(join(__dirname, "../schema.graphql"), "utf8");

async function startServer() {
  const redacted = Object.fromEntries(
    Object.entries(process.env).map(([k, v]) =>
      /pass|secret|key|token|pat/i.test(k) ? [k, '***'] : [k, v]
    )
  );
  console.log('[ENV]', JSON.stringify(redacted, null, 2));

  // Connect to MongoDB
  try {
    const mongoUri =
      process.env.MONGODB_URI ||
      "mongodb://localhost:27017/timelines?authSource=admin";
    const mongoUser = process.env.MONGODB_USER;
    const mongoPass = process.env.MONGODB_PASS;
    const mongooseOptions: any = {};
    if (mongoUser && mongoPass) {
      mongooseOptions.user = mongoUser;
      mongooseOptions.pass = mongoPass;
    }
    await mongoose.connect(mongoUri, mongooseOptions);
    console.log("Connected to MongoDB at", mongoUri);
  } catch (error) {
    console.error("Error connecting to MongoDB:", error);
    process.exit(1);
  }

  const app = express();
  const httpServer = createServer(app);
  const allowedOrigins = (process.env.FRONTEND_URL ?? 'http://localhost:5173,http://localhost:3000')
    .split(',')
    .map(s => s.trim());

  // Create the schema
  const schema = makeExecutableSchema({
    typeDefs,
    resolvers: {
      JSON: GraphQLJSON,
      ...resolvers,
    },
  });

  // Create WebSocket server for subscriptions
  const wsServer = new WebSocketServer({
    server: httpServer,
    path: "/graphql",
    verifyClient: ({ origin }: { origin: string }) => allowedOrigins.includes(origin),
  });

  const serverCleanup = useServer({ schema }, wsServer);

  const server = new ApolloServer({
    schema,
    plugins: [
      ApolloServerPluginDrainHttpServer({ httpServer }),
      {
        async serverWillStart() {
          return {
            async drainServer() {
              await serverCleanup.dispose();
            },
          };
        },
      },
    ],
  });

  await server.start();

  console.log('[CORS] Allowed origins:', allowedOrigins);

  const corsOptions: cors.CorsOptions = {
    origin: (origin, callback) => {
      console.log(`[CORS] Request from origin: ${origin ?? '(no origin)'}`);
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        console.warn(`[CORS] Blocked origin: ${origin}`);
        callback(new Error(`CORS: origin ${origin} not allowed`));
      }
    },
    allowedHeaders: ['content-type', 'traceparent', 'tracestate'],
  };

  app.get("/healthz", (_req, res) => res.sendStatus(200));
  app.get("/readyz", async (_req, res) => {
    try {
      if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
        res.sendStatus(503);
        return;
      }
      const status = await mongoose.connection.db.admin().command({ isMaster: 1 });
      res.sendStatus(status.setName === "rs0" && status.ismaster ? 200 : 503);
    } catch {
      res.sendStatus(503);
    }
  });
  app.use(createIngestRouter(async (input) => {
    const event = await ingestEvent(input);
    return {
      id: event.id,
      eventType: event.eventType,
      timestamp: event.timestamp,
      payload: event.payload,
    };
  }));
  app.use(express.json());
  app.use(createGraphqlRouter(corsOptions, expressMiddleware(server)));

  const PORT = 4000;
  httpServer.listen(PORT, () => {
    console.log(`Server is running at http://localhost:${PORT}/graphql`);
    console.log(`WebSocket is running at ws://localhost:${PORT}/graphql`);
  });

  // Start watching device state changes for GraphQL subscriptions
  startDeviceStateWatcher();
  startDehumidifierRunWatcher();
}

startServer();
