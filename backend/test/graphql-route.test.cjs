const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const { createGraphqlRouter } = require("../dist/graphql-route");
const { createIngestRouter } = require("../dist/ingest");

test("GraphQL only handles its endpoint, not unnormalized ingestion paths", async (t) => {
  const app = express();
  app.use(createIngestRouter(async () => ({}), () => "test-token"));
  app.use(createGraphqlRouter({}, (_req, res) => res.sendStatus(200)));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const request = (path) => new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1",
      port: server.address().port,
      method: "POST",
      path,
    }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
    });
    req.on("error", reject);
    req.end();
  });

  assert.equal(await request("/graphql"), 200);
  assert.equal(await request("/graphql?query=test"), 200);
  assert.equal(await request("/ingest"), 401);
  assert.equal(await request("/graphql/../ingest"), 404);
  assert.equal(await request("/graphql/%2e%2e/ingest"), 404);
  assert.equal(await request("/graphql/other"), 404);
});
