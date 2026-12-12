const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { Event } = require("../dist/models/Event");
const { EventProcessor } = require("../dist/EventProcessor");

for (const event of ["error", "close"]) {
  test(`unexpected change stream ${event} exits for restart`, async (t) => {
    const stream = new EventEmitter();
    t.mock.method(Event, "watch", () => stream);
    const exit = t.mock.method(process, "exit", () => {});
    const processor = new EventProcessor([]);
    await processor.start();

    stream.emit(event, new Error("connection lost"));
    assert.equal(exit.mock.callCount(), 1);
    assert.deepEqual(exit.mock.calls[0].arguments, [1]);
    assert.equal(processor.getStatus().isRunning, false);
  });
}

test("intentional shutdown does not exit with a failure", async (t) => {
  const stream = new EventEmitter();
  stream.close = async () => stream.emit("close");
  t.mock.method(Event, "watch", () => stream);
  const exit = t.mock.method(process, "exit", () => {});
  const processor = new EventProcessor([]);
  await processor.start();
  await processor.stop();

  assert.equal(exit.mock.callCount(), 0);
  assert.equal(processor.getStatus().isRunning, false);
});
