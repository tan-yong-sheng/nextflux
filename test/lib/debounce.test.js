import test from "node:test";
import assert from "node:assert/strict";
import { debounce } from "../../src/lib/debounce.js";

test("rapid calls collapse into one trailing call with the latest arguments", async () => {
  const calls = [];
  const fn = debounce((...args) => calls.push(args), 20);

  fn("a");
  fn("b");
  fn("c");

  assert.deepEqual(calls, []);

  await new Promise((resolve) => setTimeout(resolve, 60));

  assert.deepEqual(calls, [["c"]]);
});

test("a call runs again after the quiet period", async () => {
  const calls = [];
  const fn = debounce((value) => calls.push(value), 20);

  fn(1);
  await new Promise((resolve) => setTimeout(resolve, 60));
  fn(2);
  await new Promise((resolve) => setTimeout(resolve, 60));

  assert.deepEqual(calls, [1, 2]);
});

test("cancel drops the pending call", async () => {
  const calls = [];
  const fn = debounce((value) => calls.push(value), 20);

  fn("dropped");
  fn.cancel();

  await new Promise((resolve) => setTimeout(resolve, 60));

  assert.deepEqual(calls, []);
});

test("cancel after the call already ran does not throw", async () => {
  const calls = [];
  const fn = debounce((value) => calls.push(value), 20);

  fn("done");
  await new Promise((resolve) => setTimeout(resolve, 60));
  fn.cancel();

  assert.deepEqual(calls, ["done"]);
});
