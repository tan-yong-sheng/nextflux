import test, { after } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const srcRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../src",
);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return {
        url: pathToFileURL(path.join(srcRoot, specifier.slice(2))).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

globalThis.window = new EventTarget();
globalThis.window.location = { reload() {} };
globalThis.localStorage = {
  getItem: () => null,
  setItem() {},
  removeItem() {},
};
globalThis.indexedDB = (await import("fake-indexeddb")).default;
globalThis.IDBKeyRange = (await import("fake-indexeddb")).IDBKeyRange;
const { db } = await import("../../src/db/database.js");
const { getArticlesByPage, getArticlesByIds } = await import(
  "../../src/db/repositories/articleRepository.js"
);
const { loadNoticeArticlePage } = await import(
  "../../src/domain/articles/noticePage.js"
);
hooks.deregister();

await db.open();

const rows = [
  {
    id: 1,
    feedId: 1,
    status: "unread",
    starred: 0,
    published_at: "2026-01-04T00:00:00Z",
  },
  {
    id: 2,
    feedId: 1,
    status: "read",
    starred: 0,
    published_at: "2026-01-03T00:00:00Z",
  },
  {
    id: 3,
    feedId: 1,
    status: "unread",
    starred: 1,
    published_at: "2026-01-05T00:00:00Z",
  },
  {
    id: 4,
    feedId: 2,
    status: "unread",
    starred: 0,
    published_at: "2026-01-06T00:00:00Z",
  },
  {
    id: 5,
    feedId: 1,
    status: "removed",
    starred: 0,
    published_at: "2026-01-02T00:00:00Z",
  },
  {
    id: 6,
    feedId: 1,
    status: "unread",
    starred: 0,
    published_at: "2026-01-07T00:00:00Z",
  },
];

await db.articles.bulkPut(rows);

after(async () => {
  await db.delete();
});

test("the list query applies scope, filter, sort and the pinned-row exclusion", async () => {
  const page = await getArticlesByPage(
    [1],
    "unread",
    1,
    10,
    "desc",
    "published_at",
    new Set([3]),
  );

  assert.deepEqual(
    page.map(({ id }) => id),
    [6, 1],
  );
});

test("announced rows keep the notice order and obey the list scope", async () => {
  const pinned = await getArticlesByIds([6, 4, 2, 5, 3], [1], "unread");

  assert.deepEqual(
    pinned.map(({ id }) => id),
    [6, 3],
  );
});

test("the notice page wires exclusions and scoped reads through its adapters", async () => {
  const calls = [];
  const result = await loadNoticeArticlePage({
    noticeIds: [3],
    feedIds: [1],
    filter: "unread",
    page: 1,
    pageSize: 2,
    sortDirection: "desc",
    sortField: "published_at",
    readPinned: (...args) => {
      calls.push(["pinned", args]);
      return getArticlesByIds(...args);
    },
    readPrefix: (args) => {
      calls.push(["prefix", args]);
      return getArticlesByPage(
        args.feedIds,
        args.filter,
        1,
        args.pageSize,
        args.sortDirection,
        args.sortField,
        args.excludeIds,
      );
    },
  });

  assert.deepEqual(calls[0], ["pinned", [[3], [1], "unread"]]);
  assert.equal(calls[1][0], "prefix");
  assert.deepEqual(calls[1][1].excludeIds, new Set([3]));
  assert.equal(calls[1][1].pageSize, 3);
  assert.deepEqual(result.articles.map(({ id }) => id), [3, 6, 1]);
});

test("a repeated id is returned once, in the notice's order", async () => {
  const pinned = await getArticlesByIds([3, 6, 3], [1], "all");

  assert.deepEqual(
    pinned.map(({ id }) => id),
    [3, 6],
  );
});
