import test from "node:test";
import assert from "node:assert/strict";

// Each case imports the module fresh: the store is module state.
async function freshStore(caseName) {
  return import(`../../src/stores/noticeArticlesStore.js?case=${caseName}`);
}

function recordingHistory() {
  const rewritten = [];
  return {
    state: {},
    rewritten,
    replaceState(_state, _title, url) {
      rewritten.push(String(url));
    },
  };
}

test("a notification link names the entries it announced, in order", async () => {
  const { noticeArticleIds, applyNoticeFromLocation } = await freshStore("ids");
  const history = recordingHistory();

  applyNoticeFromLocation(
    { href: "https://nextflux.example/?filter=unread&notice=9,4,1" },
    history,
  );

  assert.deepEqual(noticeArticleIds.get(), [9, 4, 1]);
  // The pin and the filter both belong to this session, not to the URL.
  assert.deepEqual(history.rewritten, ["https://nextflux.example/"]);
});

test("a link cannot pin more entries than the notice showed", async () => {
  const { noticeArticleIds, applyNoticeFromLocation } = await freshStore("clamp");

  applyNoticeFromLocation(
    { href: "https://nextflux.example/?notice=5,4,3,2,1" },
    recordingHistory(),
  );

  assert.deepEqual(noticeArticleIds.get(), [5, 4, 3]);
});

test("a link without announced entries leaves the list unpinned", async () => {
  const { noticeArticleIds, applyNoticeFromLocation } = await freshStore("none");
  const history = recordingHistory();

  for (const href of [
    "https://nextflux.example/",
    "https://nextflux.example/?filter=unread",
    "https://nextflux.example/?notice=",
    "https://nextflux.example/?notice=abc,0,-2",
  ]) {
    history.rewritten.length = 0;
    applyNoticeFromLocation({ href }, history);
    assert.deepEqual(noticeArticleIds.get(), [], href);
    assert.deepEqual(
      history.rewritten,
      ["https://nextflux.example/"],
      `a link without ids should still remove the one-use filter: ${href}`,
    );
  }
});

test("a broken location or history never throws into the app", async () => {
  const { noticeArticleIds, applyNoticeFromLocation } = await freshStore("broken");

  applyNoticeFromLocation(null, null);
  applyNoticeFromLocation({ href: "not a url" }, recordingHistory());
  applyNoticeFromLocation(
    { href: "https://nextflux.example/?notice=1,2" },
    {
      state: {},
      replaceState() {
        throw new Error("history is read-only");
      },
    },
  );

  assert.deepEqual(noticeArticleIds.get(), [1, 2]);
});

test("the module seeds the pin from the link it was loaded with", async () => {
  const original = globalThis.location;
  globalThis.location = {
    href: "https://nextflux.example/?filter=unread&notice=9,4",
  };
  try {
    const { noticeArticleIds } = await freshStore("seeded");
    assert.deepEqual(noticeArticleIds.get(), [9, 4]);
  } finally {
    if (original === undefined) delete globalThis.location;
    else globalThis.location = original;
  }
});

test("a link naming the same entry twice pins it once", async () => {
  const { noticeArticleIds, applyNoticeFromLocation } = await freshStore(
    "duplicates",
  );

  applyNoticeFromLocation(
    { href: "https://nextflux.example/?notice=9,9,4" },
    recordingHistory(),
  );

  assert.deepEqual(noticeArticleIds.get(), [9, 4]);
});
