const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { createIngestRouter } = require("../dist/ingest");
const { Event } = require("../dist/models/Event");
const { ingestEvent, pubsub } = require("../dist/resolvers");

test("ingestion requires a token and accepts only valid events", async (t) => {
  const events = [];
  let token = "test-token";
  const app = express();
  app.use(createIngestRouter(async (event) => {
    events.push(event);
    return { id: "1", ...event };
  }, () => token));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/ingest`;
  const request = (body, authorization = "Bearer test-token", method = "POST") =>
    fetch(url, { method, headers: { authorization, "content-type": "application/json" }, ...(method === "POST" ? { body } : {}) });

  assert.equal((await request('{"eventType":"TEST"}', "")).status, 401);
  assert.equal((await request('{"eventType":"TEST"}', "Bearer wrong")).status, 401);
  assert.equal((await request('{"eventType":"TEST"}', "bearer TEST-TOKEN")).status, 401);
  token = undefined;
  assert.equal((await request('{"eventType":"TEST"}')).status, 401);
  token = "test-token";
  assert.equal((await request("", "Bearer test-token", "GET")).status, 405);
  assert.equal((await request("{")).status, 400);
  assert.equal((await fetch(url, { method: "POST", headers: { authorization: "Bearer test-token", "content-type": "text/plain" }, body: "{}" })).status, 415);
  assert.equal((await request('{"eventType":"","payload":{}}')).status, 400);
  assert.equal((await request('{"eventType":"TEST","query":"{ events { id } }"}')).status, 400);
  assert.equal((await request(JSON.stringify({ eventType: "TEST", payload: "x".repeat(65536) }))).status, 413);
  const response = await request('{"eventType":"TEST","payload":{"state":"on"}}');
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { id: "1", eventType: "TEST", payload: { state: "on" } });
  assert.deepEqual(events, [{ eventType: "TEST", payload: { state: "on" } }]);
  assert.equal((await request('{"eventType":"TEST"}', "bearer test-token")).status, 201);
  assert.equal((await request('{"eventType":"TEST"}', "BEARER test-token")).status, 201);
});

test("ingestion shares GraphQL event persistence and publication", async (t) => {
  const saved = [];
  const published = [];
  t.mock.method(Event.prototype, "save", async function () {
    saved.push(this);
    return this;
  });
  t.mock.method(pubsub, "publish", async (topic, value) => {
    published.push({ topic, value });
  });

  const event = await ingestEvent({ eventType: "TEST", payload: '{"state":"on"}' });
  assert.equal(saved[0], event);
  assert.deepEqual(event.payload, { state: "on" });
  assert.equal(published[0].value.eventIngested, event);
});
