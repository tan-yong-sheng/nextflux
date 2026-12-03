import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

test("worker only handles explicit updates and removes its previous offline cache", async () => {
  const events = new Map();
  const removed = [];
  const scope = "https://nextflux.example/";
  let activations = 0;
  const oldCache = `workbox-precache-v2-${scope}`;
  runInNewContext(
    await readFile(new URL("../src/sw.js", import.meta.url), "utf8"),
    {
      self: {
        __WB_MANIFEST: [{ url: "index.html", revision: "release" }],
        registration: { scope },
        addEventListener: (type, handler) => events.set(type, handler),
        skipWaiting: () => {
          activations += 1;
        },
      },
      caches: {
        keys: async () => [oldCache, "other-app-cache", `${oldCache}other/`],
        delete: async (name) => {
          removed.push(name);
        },
      },
    },
  );
  assert.equal(events.has("fetch"), false);
  assert.equal(activations, 0);
  assert.deepEqual(removed, []);
  let cleanup;
  events.get("activate")({
    waitUntil: (promise) => {
      cleanup = promise;
    },
  });
  await cleanup;
  assert.deepEqual(removed, [oldCache]);
  events.get("message")({ data: { type: "UNRELATED" } });
  assert.equal(activations, 0);
  events.get("message")({ data: { type: "SKIP_WAITING" } });
  assert.equal(activations, 1);
});

test("push renders test and article notices in the browser language", async () => {
  const source = await readFile(new URL("../src/sw.js", import.meta.url), "utf8");
  const scope = "https://nextflux.example/";
  const makePush = async (language, shown) => {
    const events = new Map();
    runInNewContext(source, {
      self: {
        __WB_MANIFEST: [],
        registration: {
          scope,
          showNotification: async (title, options) => {
            shown.push({ title, ...options });
          },
        },
        navigator: { language },
        addEventListener: (type, handler) => events.set(type, handler),
        skipWaiting: () => {},
      },
    });
    return events.get("push");
  };
  const firePush = async (push, payload) => {
    const pending = [];
    push({
      data: { text: () => JSON.stringify(payload) },
      waitUntil: (promise) => pending.push(promise),
    });
    await Promise.all(pending);
  };

  for (const [language, [title, body]] of [
    [
      "en-US",
      ["Test notification", "If you can read this, notifications reach this device."],
    ],
    ["zh-CN", ["测试通知", "看到此消息说明通知可以送达此设备。"]],
    [
      "fr-FR",
      [
        "Notification de test",
        "Si vous voyez ceci, les notifications atteignent cet appareil.",
      ],
    ],
    [
      "tr-TR",
      ["Test bildirimi", "Bunu görüyorsanız bildirimler bu cihaza ulaşıyor."],
    ],
  ]) {
    const testShown = [];
    const pushTest = await makePush(language, testShown);
    await firePush(pushTest, {
      count: 1,
      titles: [],
      url: "/",
      test: true,
    });
    assert.equal(testShown.length, 1);
    assert.equal(testShown[0].title, title);
    assert.equal(testShown[0].body, body);
    assert.equal(testShown[0].data.url, "/");
    assert.equal(testShown[0].tag, "nextflux:test");
  }

  const articleShown = [];
  const pushEn = await makePush("en-US", articleShown);
  await firePush(pushEn, {
    count: 2,
    titles: ["First", "Second"],
    url: "/articles",
  });
  assert.equal(articleShown.length, 1);
  assert.equal(articleShown[0].title, "2 new articles");
  assert.equal(articleShown[0].body, "First · Second");
  assert.equal(articleShown[0].tag, "nextflux:new-articles");
});

async function notificationClick({ scope, windows, url, test: isTest }) {
  const source = await readFile(new URL("../src/sw.js", import.meta.url), "utf8");
  const events = new Map();
  const clients = {
    matchAll: async () => windows,
    openWindow: async (target) => `opened:${target}`,
  };
  runInNewContext(source, {
    self: {
      __WB_MANIFEST: [],
      registration: { scope },
      clients,
      addEventListener: (type, handler) => events.set(type, handler),
      skipWaiting: () => {},
    },
    URL,
    caches: { keys: async () => [], delete: async () => {} },
  });
  let result;
  events.get("notificationclick")({
    notification: { close: () => {}, data: { url, test: isTest } },
    waitUntil: (promise) => {
      result = promise;
    },
  });
  const settled = await result;
  return settled;
}

test("notification click navigates the open app to the announced page", async () => {
  const scope = "https://nextflux.example/";
  const navigated = [];
  let focused = 0;
  const window = {
    url: "https://nextflux.example/settings",
    focus: async () => {
      focused += 1;
      return "focused-after-navigate";
    },
    navigate: async (target) => {
      navigated.push(target);
      return { focus: async () => "focused-after-navigate" };
    },
  };

  assert.equal(
    await notificationClick({ scope, windows: [window], url: "/?filter=unread" }),
    "focused-after-navigate",
  );
  assert.deepEqual(navigated, ["https://nextflux.example/?filter=unread"]);
  assert.equal(focused, 0, "the navigated window is focused, not the old one");
});

test("notification click does not reload a window already on the announced page", async () => {
  const scope = "https://nextflux.example/";
  const navigated = [];
  const window = {
    url: "https://nextflux.example/?filter=unread",
    focus: async () => "focused",
    navigate: async (target) => {
      navigated.push(target);
      return { focus: async () => "focused-after-navigate" };
    },
  };

  assert.equal(await notificationClick({ scope, windows: [window], url: "/?filter=unread" }), "focused");
  assert.deepEqual(navigated, []);
});

test("notification click loads a notice link so the pin applies", async () => {
  const scope = "https://nextflux.example/";
  const navigated = [];
  // The app strips `notice` (and `filter`) from the address bar once it has
  // read them, so the open window sits on a URL without them. A notice link
  // must still load: the pin lives in the URL, and an open window cannot
  // apply a new pin from the address it already shows.
  const window = {
    url: "https://nextflux.example/?filter=unread",
    focus: async () => "focused",
    navigate: async (target) => {
      navigated.push(target);
      return { focus: async () => "focused-after-navigate" };
    },
  };

  assert.equal(
    await notificationClick({
      scope,
      windows: [window],
      url: "/?filter=unread&notice=9%2C4%2C1",
    }),
    "focused-after-navigate",
  );
  assert.deepEqual(navigated, [
    "https://nextflux.example/?filter=unread&notice=9%2C4%2C1",
  ]);
});

test("a pin-less link switches the filter of an open window", async () => {
  const scope = "https://nextflux.example/";
  const navigated = [];
  const client = {
    url: "https://nextflux.example/?filter=all",
    focus: async () => "focused",
    navigate: async (target) => {
      navigated.push(target);
      return { focus: async () => "focused-after-navigate" };
    },
  };

  // The app only reads the filter when it loads, so a window showing `all`
  // must navigate to show the unread list a pin-less link asks for.
  assert.equal(
    await notificationClick({
      scope,
      windows: [client],
      url: "/?filter=unread",
    }),
    "focused-after-navigate",
  );
  assert.deepEqual(navigated, ["https://nextflux.example/?filter=unread"]);
});

test("a notice link loads even over a window still carrying an older pin", async () => {
  const scope = "https://nextflux.example/";
  const navigated = [];
  // The window still shows the pin of an earlier notification. The new link
  // names other entries, so the page has to load for them to be applied: an
  // address that merely matches after the pin is dropped would not.
  const window = {
    url: "https://nextflux.example/?filter=unread&notice=1%2C2",
    focus: async () => "focused",
    navigate: async (target) => {
      navigated.push(target);
      return { focus: async () => "focused-after-navigate" };
    },
  };

  assert.equal(
    await notificationClick({
      scope,
      windows: [window],
      url: "/?filter=unread&notice=9%2C4",
    }),
    "focused-after-navigate",
  );
  assert.deepEqual(navigated, [
    "https://nextflux.example/?filter=unread&notice=9%2C4",
  ]);
});

test("a test notification focuses the open app without navigating it", async () => {
  const scope = "https://nextflux.example/";
  const navigated = [];
  const window = {
    url: "https://nextflux.example/settings",
    focus: async () => "focused",
    navigate: async (target) => {
      navigated.push(target);
      return window;
    },
  };

  assert.equal(
    await notificationClick({ scope, windows: [window], url: "/", test: true }),
    "focused",
  );
  assert.deepEqual(navigated, []);

  // With no window open a test notification still opens the app root.
  assert.equal(
    await notificationClick({ scope, windows: [], url: "/", test: true }),
    `opened:${scope}`,
  );
});

test("notification click opens a new window when the open one refuses navigation", async () => {
  const scope = "https://nextflux.example/";
  const window = {
    url: "https://nextflux.example/settings",
    focus: async () => "focused",
    navigate: async () => {
      throw new Error("not navigable");
    },
  };

  assert.equal(
    await notificationClick({ scope, windows: [window], url: "/?filter=unread" }),
    "opened:https://nextflux.example/?filter=unread",
  );
});

test("notification click never follows a URL outside the app scope", async () => {
  const scope = "https://nextflux.example/";
  for (const url of ["https://evil.example/", "https://nextflux.example.evil.example/"]) {
    assert.equal(
      await notificationClick({ scope, windows: [], url }),
      "opened:https://nextflux.example/",
      url,
    );
  }
});

test("notification click treats a sibling path as outside a subpath scope", async () => {
  const scope = "https://nextflux.example/app";
  assert.equal(
    await notificationClick({ scope, windows: [], url: "/app2/?filter=unread" }),
    "opened:https://nextflux.example/app",
  );

  const calls = [];
  const window = {
    url: "https://nextflux.example/app2/",
    focus: async () => {
      calls.push("focus");
      return "wrong-window";
    },
    navigate: async () => {
      calls.push("navigate");
      return "wrong-window";
    },
  };
  assert.equal(
    await notificationClick({
      scope,
      windows: [window],
      url: "/?filter=unread",
    }),
    "opened:https://nextflux.example/app",
  );
  assert.deepEqual(calls, []);
});

test("notification click opens a new window when navigation resolves without a window", async () => {
  const scope = "https://nextflux.example/";
  const opened = [];
  const source = await readFile(new URL("../src/sw.js", import.meta.url), "utf8");
  const events = new Map();
  runInNewContext(source, {
    self: {
      __WB_MANIFEST: [],
      registration: { scope },
      clients: {
        matchAll: async () => [{
          url: `${scope}settings`,
          focus: async () => "old-page",
          navigate: async () => null,
        }],
        openWindow: async (target) => opened.push(target),
      },
      addEventListener: (type, handler) => events.set(type, handler),
      skipWaiting: () => {},
    },
    URL,
    caches: { keys: async () => [], delete: async () => {} },
  });
  let result;
  events.get("notificationclick")({
    notification: { close: () => {}, data: { url: "/?filter=unread" } },
    waitUntil: (promise) => { result = promise; },
  });
  await result;
  assert.deepEqual(opened, ["https://nextflux.example/?filter=unread"]);
});

test("notification click resolves a query-only target inside a subpath scope", async () => {
  const scope = "https://nextflux.example/app/";
  assert.equal(
    await notificationClick({ scope, windows: [], url: "?filter=unread&notice=7" }),
    "opened:https://nextflux.example/app/?filter=unread&notice=7",
  );
  // A path outside the subpath falls back to the app root, not the origin root.
  assert.equal(
    await notificationClick({ scope, windows: [], url: "/?filter=unread" }),
    "opened:https://nextflux.example/app/",
  );
});

test("notification click opens the announced page when no window is open", async () => {
  const opened = await notificationClick({
    scope: "https://nextflux.example/",
    windows: [{ url: "https://other.example/", focus: async () => "wrong" }],
    url: "/?filter=unread",
  });
  assert.equal(opened, "opened:https://nextflux.example/?filter=unread");
});

test("a notification without a target opens the app root", async () => {
  const opened = await notificationClick({ scope: "https://nextflux.example/", windows: [], url: undefined });
  assert.equal(opened, "opened:https://nextflux.example/");
});

test("only macOS Chromium selects the compensated manifest", async () => {
  const html = await readFile(
    new URL("../index.html", import.meta.url),
    "utf8",
  );
  const startup = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  for (const [userAgent, expected] of [
    [
      "Macintosh Chrome/140.0 Safari/537.36",
      "/site-chromium-macos.webmanifest",
    ],
    ["Macintosh Version/26.0 Safari/605.1.15", "/site.webmanifest"],
    ["Windows NT 10.0 Chrome/140.0", "/site.webmanifest"],
    ["Linux; Android 16 Chrome/140.0", "/site.webmanifest"],
    ["iPhone CriOS/140.0 Mobile Safari/604.1", "/site.webmanifest"],
  ]) {
    const manifest = { href: "/site.webmanifest" };
    runInNewContext(startup, {
      navigator: { userAgent },
      localStorage: { getItem: () => null },
      matchMedia: () => ({ matches: false }),
      document: {
        documentElement: { classList: { add() {} }, dataset: {} },
        querySelector: (selector) =>
          selector.includes("manifest") ? manifest : {},
      },
    });
    assert.equal(manifest.href, expected, userAgent);
  }
});

test("platform manifests share app identity and keep Safari artwork independent", async () => {
  const load = async (name) =>
    JSON.parse(await readFile(new URL(`../public/${name}`, import.meta.url)));
  const standard = await load("site.webmanifest");
  const chrome = await load("site-chromium-macos.webmanifest");
  for (const key of ["id", "name", "start_url", "scope", "display"]) {
    assert.equal(chrome[key], standard[key]);
  }
  for (const icon of chrome.icons.filter(
    (icon) => icon.purpose === "maskable",
  )) {
    assert.ok(icon.src.includes("macos-chromium"));
    const png = await readFile(
      new URL(`../public${icon.src}`, import.meta.url),
    );
    assert.equal(icon.sizes, `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);
  }
  assert.ok(
    standard.icons.every((icon) => !icon.src.includes("macos-chromium")),
  );
});

test("manifest supplies real PNG sizes for ordinary and maskable platform icons", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("../public/site.webmanifest", import.meta.url)),
  );
  assert.equal(manifest.id, "/");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.display, "standalone");
  assert.ok(
    manifest.icons.some(
      (icon) => icon.purpose === "maskable" && icon.sizes === "1024x1024",
    ),
    "Safari on macOS needs a high-resolution full-bleed icon",
  );
  for (const purpose of ["any", "maskable"]) {
    for (const size of [192, 512]) {
      assert.ok(
        manifest.icons.some(
          (icon) =>
            icon.purpose === purpose && icon.sizes === `${size}x${size}`,
        ),
      );
    }
  }
  for (const icon of manifest.icons) {
    const png = await readFile(
      new URL(`../public${icon.src}`, import.meta.url),
    );
    assert.equal(png.subarray(1, 4).toString(), "PNG");
    assert.equal(icon.sizes, `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);
  }
});
