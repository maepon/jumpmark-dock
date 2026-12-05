// 詰めた形での書き込み（#37 段階 2、Issue #76）を、chrome.storage.sync のスタブ越しに確かめる。
// テスト名の AC-n は Issue #76 の指示書の受入基準の番号。
// V(X) = データ X の v2.5.0 形式（今の形・印なし）のストア、C(X) = 空のストアに writeJumpmarksStore(X) で書いたストア
const test = require("node:test");
const assert = require("node:assert");
const vm = require("node:vm");
const {
  plain,
  readSource,
  createSyncStub,
  buildLegacyShapeItems,
} = require("./helpers/sync-stub");

function load(items = {}) {
  const stub = createSyncStub(items);
  const state = Object.assign(stub.state, { warns: [] });
  const sandbox = {
    console: {
      ...console,
      error() {},
      warn: (...a) => state.warns.push(a),
      log() {},
    },
    URL,
    TextEncoder,
    window: { matchMedia: () => ({ matches: false, addEventListener() {} }) },
    document: {
      createElement: () => ({}),
      getElementById: () => ({
        classList: { add() {}, remove() {}, contains: () => false },
        addEventListener() {},
      }),
      querySelectorAll: () => [],
      addEventListener: () => {},
      documentElement: {},
    },
    chrome: {
      i18n: { getMessage: (key) => key },
      storage: {
        onChanged: { addListener() {} },
        sync: stub.sync,
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(readSource("shared.js"), sandbox);
  let nextId = 0;
  sandbox.generateUniqueId = () => `gen${++nextId}`;
  return { sandbox, state };
}

const pure = load().sandbox;
const bucketOfUrl = (url) => pure.getJumpmarksBucketIndex(url);
const bucketOfKey = (key) => Number(/^jm:(\d+)/.exec(key)?.[1] ?? -1);
const bytesOf = (key, value) => pure.calculateStorageItemBytes(key, value);
const totalBytes = (items) => pure.calculateStorageItemsBytes(items);
const compact = (jumpmark, url) => plain(pure.compactJumpmark(jumpmark, url));
const META = { "jm:meta": { v: 2, legacyIds: [] } };
const ISO = "2026-10-02T12:34:56.789Z";

// ---- テストデータ D ----

function pickUrls() {
  const picked = { even: [], odd: [] };
  const used = new Set();
  for (let n = 0; picked.even.length < 4 || picked.odd.length < 4; n++) {
    const kind = (list) => (list.length === 0 ? `s${n}.com/d*` : `s${n}.com`);
    for (const group of ["even", "odd"]) {
      const url = kind(picked[group]);
      const bucket = bucketOfUrl(url);
      const parity = bucket % 2 === 0 ? "even" : "odd";
      if (parity !== group || used.has(bucket) || picked[group].length >= 4) {
        continue;
      }
      used.add(bucket);
      picked[group].push(url);
    }
  }
  return picked;
}

function entriesFor(url, tag) {
  const wildcard = url.endsWith("*");
  const make = (i, extra) => ({
    id: `${tag}-${i}`,
    title: `T ${tag} ${i}`,
    url: `https://t.com/${tag}/${i}`,
    sourceUrl: url,
    created: ISO,
    ...extra,
    ...(wildcard ? { isWildcard: true } : {}),
  });
  return [
    make(1, { icon: "🔖" }),
    make(2, { icon: "🔗" }),
    make(3, {
      icon: "🔗",
      created: "2025-06-30T10:00:00Z",
      bidirectional: true,
      updated: "2026-01-01",
    }),
    make(4, {}),
  ];
}

const urls = pickUrls();
const allUrls = [...urls.even, ...urls.odd];
const BIG_URL = "big.example.com";
const BIG_BUCKET = bucketOfUrl(BIG_URL);
const makeD = () => ({
  ...Object.fromEntries(
    allUrls.map((url, i) => [url, entriesFor(url, `u${i}`)]),
  ),
  [BIG_URL]: Array.from({ length: 60 }, (_, i) => ({
    id: `b${i}`,
    title: `${"t".repeat(150)}${i}`,
    url: `https://big.example.com/${i}`,
    icon: i % 2 ? "🔖" : "🔗",
    sourceUrl: BIG_URL,
    created: ISO,
  })),
});
const D = makeD();

const V = (data) => buildLegacyShapeItems(data);
const C = async (data) => {
  const { sandbox, state } = load();
  await sandbox.writeJumpmarksStore(data);
  return plain(state.items);
};
const read = async (items) =>
  plain(await load(items).sandbox.readJumpmarksStore());

// まだ使われていないバケットに入る作成元 URL
function freeUrl(prefix = "free") {
  const used = new Set(Object.keys(D).map(bucketOfUrl));
  for (let n = 0; ; n++) {
    if (!used.has(bucketOfUrl(`${prefix}${n}.com`))) return `${prefix}${n}.com`;
  }
}

const hasEntries = (item) =>
  item &&
  typeof item === "object" &&
  item.d &&
  Object.values(item.d).some((l) => Array.isArray(l) && l.length > 0);
const bucketKeys = (items) =>
  Object.keys(items).filter((k) => /^jm:\d+(:\d+)?$/.test(k));
// バケットの項目のうちエントリを持つものがすべて f: 1
function assertAllCompact(items, message = "") {
  for (const key of bucketKeys(items)) {
    if (hasEntries(items[key])) {
      assert.strictEqual(items[key].f, 1, `${message} ${key}`);
    }
  }
}
const withoutPlain = (data, id) =>
  Object.fromEntries(
    Object.entries(data).map(([url, list]) => [
      url,
      list.filter((j) => j.id !== id),
    ]),
  );

// ---- 書き込みの形 ----

test("#76 AC-1: 空のストアへ 1 件書くと詰めた 1 項目になる", async () => {
  const J = {
    id: "m1abc2de-x7k9qz",
    title: "T",
    url: "https://t.com",
    icon: "🔖",
    sourceUrl: "a.com",
    created: ISO,
  };
  const { sandbox, state } = load();
  await sandbox.writeJumpmarksStore({ "a.com": [J] });
  assert.deepStrictEqual(state.setCalls, [
    {
      [`jm:${bucketOfUrl("a.com")}`]: {
        f: 1,
        d: { "a.com": [compact(J, "a.com")] },
      },
      "jm:meta": { v: 2, legacyIds: [] },
    },
  ]);
  assert.strictEqual(state.removeCalls.length, 0);
});

test("#76 AC-2: 分割した項目はすべて f:1 で r が揃う", async () => {
  const items = await C(D);
  const keys = Object.keys(items).filter((k) => bucketOfKey(k) === BIG_BUCKET);
  const head = items[`jm:${BIG_BUCKET}`];
  assert.ok(head.n >= 2);
  assert.strictEqual(keys.length, head.n);
  assert.deepStrictEqual(Object.keys(head).sort(), ["d", "f", "n", "r"]);
  const joined = [];
  for (let i = 0; i < head.n; i++) {
    const key = i === 0 ? `jm:${BIG_BUCKET}` : `jm:${BIG_BUCKET}:${i}`;
    const item = items[key];
    if (i > 0)
      assert.deepStrictEqual(Object.keys(item).sort(), ["d", "f", "r"]);
    assert.strictEqual(item.f, 1);
    assert.strictEqual(item.r, head.r);
    assert.match(item.r, /^[0-9a-f]{8}$/);
    assert.ok(bytesOf(key, item) <= 8192, key);
    for (const entry of item.d[BIG_URL] ?? []) {
      assert.ok(!("id" in entry));
      joined.push(entry);
    }
  }
  assert.deepStrictEqual(
    joined,
    D[BIG_URL].map((j) => compact(j, BIG_URL)),
  );
});

test("#76 AC-3: 書いて読むと元に戻る / 保存・更新・削除の流れ", async () => {
  assert.deepStrictEqual(await read(await C(D)), plain(D));

  const { sandbox, state } = load();
  const saved = plain(
    await sandbox.saveJumpmark({
      title: "new",
      url: "https://y1.com",
      sourceUrl: "x1.com",
      createBidirectional: true,
    }),
  );
  let result = plain(await sandbox.readJumpmarksStore());
  const found = result["x1.com"].find((j) => j.id === saved.id);
  assert.strictEqual(found.title, "new");
  assert.strictEqual(found.url, "https://y1.com");
  assert.strictEqual(found.sourceUrl, "x1.com");
  assert.strictEqual(typeof found.created, "string");
  assert.ok(found.icon);
  assert.strictEqual(result["y1.com"].length, 1);

  await sandbox.updateJumpmark(saved.id, { title: "renamed" });
  result = plain(await sandbox.readJumpmarksStore());
  assert.strictEqual(
    result["x1.com"].find((j) => j.id === saved.id).title,
    "renamed",
  );

  await sandbox.deleteJumpmark(saved.id);
  result = plain(await sandbox.readJumpmarksStore());
  assert.ok(!(result["x1.com"] ?? []).some((j) => j.id === saved.id));

  assert.ok(state.setCalls.length >= 3);
  for (const call of state.setCalls) assertAllCompact(call);
});

test("#76 AC-4: 削除跡の形は変わらない", async () => {
  const A = {
    id: "j1",
    title: "title-j1",
    url: "https://t.com",
    sourceUrl: "a.com",
  };
  const B = { ...A, id: "j2", sourceUrl: "b.com" };
  const first = load();
  await first.sandbox.writeJumpmarksStore({ "a.com": [A], "b.com": [B] });
  first.state.setCalls.length = 0;
  await first.sandbox.writeJumpmarksStore({ "a.com": [A] });
  const emptied = `jm:${bucketOfUrl("b.com")}`;
  assert.deepStrictEqual(first.state.setCalls, [{ [emptied]: { d: {} } }]);
  assert.deepStrictEqual(first.state.removeCalls, [[emptied]]);
  assert.ok(!(emptied in first.state.items));

  const list = Array.from({ length: 100 }, (_, i) => ({
    id: `big${i}`,
    title: "t".repeat(130),
    url: "https://example.com/page",
    sourceUrl: "a.com",
    created: "2025-01-01T00:00:00.000Z",
  }));
  const second = load();
  await second.sandbox.writeJumpmarksStore(
    { "a.com": list },
    { checkQuota: false },
  );
  const head = `jm:${bucketOfUrl("a.com")}`;
  assert.ok(`${head}:2` in second.state.items);
  const extra = Object.keys(second.state.items).filter((k) =>
    k.startsWith(`${head}:`),
  );
  second.state.setCalls.length = 0;
  await second.sandbox.writeJumpmarksStore({ "a.com": [A] });
  const call = second.state.setCalls[0];
  assert.deepStrictEqual(call[head], {
    f: 1,
    d: { "a.com": [compact(A, "a.com")] },
  });
  for (const key of extra) assert.deepStrictEqual(call[key], { r: "", d: {} });
  assert.strictEqual(second.state.removeCalls.length, 1);
  assert.deepStrictEqual([...second.state.removeCalls[0]].sort(), extra.sort());
});

test("#76 AC-5: jm:meta は v:2 と legacyIds だけ", async () => {
  const { sandbox, state } = load({
    jumpmarks: { "old.com": [{ id: "L1", title: "l", url: "https://l.com" }] },
  });
  await sandbox.writeJumpmarksStore({ "a.com": [{ id: "x1", title: "t" }] });
  await sandbox.saveJumpmark({
    title: "n",
    url: "https://n.com",
    sourceUrl: "b.com",
  });
  await sandbox.deleteJumpmark("x1");
  const metas = state.setCalls
    .map((c) => c["jm:meta"])
    .filter((m) => m !== undefined);
  assert.ok(metas.length >= 1);
  for (const meta of metas) {
    assert.deepStrictEqual(Object.keys(meta).sort(), ["legacyIds", "v"]);
    assert.strictEqual(meta.v, 2);
  }
  assert.ok(state.items.jumpmarks);
  for (const call of state.setCalls) assert.ok(!("jumpmarks" in call));
});

// ---- 古い形のバケットの書き直し ----

test("#76 AC-6: 最初の保存で古い形のバケットをまとめて直す", async () => {
  const legacy = {
    "old.com": [{ id: "L1", title: "l", url: "https://l.com" }],
  };
  const items = {
    ...V(D),
    jumpmarks: legacy,
    "jm:meta": { v: 2, legacyIds: ["L1"] },
  };
  const url = freeUrl("saved");
  const { sandbox, state } = load(items);
  await sandbox.saveJumpmark({
    title: "new",
    url: "https://n.com",
    sourceUrl: url,
  });
  assert.strictEqual(state.setCalls.length, 1);
  const set = state.setCalls[0];
  const heads = [...new Set(Object.keys(D).map(bucketOfUrl)), bucketOfUrl(url)];
  for (const bucket of heads) assert.ok(`jm:${bucket}` in set, `jm:${bucket}`);
  assert.ok(state.removeCalls.length <= 1);
  for (const key of state.removeCalls[0] ?? []) {
    assert.deepStrictEqual(
      set[key],
      parseKeyIndex(key) === 0 ? { d: {} } : { r: "", d: {} },
    );
    assert.ok(!(key in state.items));
  }
  assertAllCompact(state.items);
  const result = plain(await sandbox.readJumpmarksStore());
  assert.strictEqual(result[url].length, 1);
  assert.deepStrictEqual(
    { ...result, [url]: undefined },
    {
      ...plain(D),
      [url]: undefined,
    },
  );
  assert.deepStrictEqual(state.items.jumpmarks, legacy);
});
const parseKeyIndex = (key) => {
  const m = /^jm:\d+(?::(\d+))?$/.exec(key);
  return m[1] === undefined ? 0 : Number(m[1]);
};

test("#76 AC-7: 同じ内容の再書き込みは何もしない", async () => {
  const { sandbox, state } = load({ ...V(D), ...META });
  for (let i = 0; i < 3; i++) {
    await sandbox.writeJumpmarksStore(await sandbox.readJumpmarksStore());
    assert.strictEqual(state.setCalls.length, 1, `round ${i}`);
    assert.strictEqual(state.removeCalls.length <= 1, true);
    const result = plain(await sandbox.readJumpmarksStore());
    assert.deepStrictEqual(result, plain(D));
    for (const list of Object.values(result)) {
      assert.strictEqual(new Set(list.map((j) => j.id)).size, list.length);
    }
  }
  assertAllCompact(state.items);
});

test("#76 AC-8: 古い形のバケットだけ書き直す", async () => {
  const compacted = await C(D);
  const legacy = V(D);
  const mixed = { ...META };
  for (const [key, value] of Object.entries(legacy)) {
    if (bucketOfKey(key) % 2 === 1) mixed[key] = value;
  }
  for (const [key, value] of Object.entries(compacted)) {
    if (key !== "jm:meta" && bucketOfKey(key) % 2 === 0) mixed[key] = value;
  }
  const { sandbox, state } = load(mixed);
  await sandbox.writeJumpmarksStore(await sandbox.readJumpmarksStore());
  assert.strictEqual(state.setCalls.length, 1);
  const keys = Object.keys(state.setCalls[0]);
  for (const key of keys) assert.strictEqual(bucketOfKey(key) % 2, 1, key);
  const oddHeads = Object.keys(legacy).filter(
    (k) => !k.includes(":", 3) && bucketOfKey(k) % 2 === 1,
  );
  assert.ok(oddHeads.length > 0);
  for (const key of oddHeads) assert.ok(keys.includes(key), key);
});

test("#76 AC-9: エントリを持たない印なし項目は書き直しのきっかけにならない", async () => {
  const items = { ...(await C(D)) };
  const used = new Set(Object.keys(D).map(bucketOfUrl));
  const free = [];
  for (let b = 0; free.length < 2; b++) if (!used.has(b)) free.push(b);
  const n = items[`jm:${BIG_BUCKET}`].n;
  items[`jm:${free[0]}`] = { d: {} };
  items[`jm:${BIG_BUCKET}:${n}`] = { r: "", d: {} };
  items[`jm:${free[1]}`] = { d: { "q.com": [] } };
  const { sandbox, state } = load(items);
  await sandbox.writeJumpmarksStore(await sandbox.readJumpmarksStore());
  assert.strictEqual(state.setCalls.length, 0);
  assert.strictEqual(state.removeCalls.length, 0);
});

test("#76 AC-10: set 失敗でも元のデータが残り再試行できる", async () => {
  const { sandbox, state } = load({ ...V(D), ...META });
  const before = plain(state.items);
  const url = freeUrl("retry");
  const error = new Error("set failed");
  state.setError = error;
  const params = { title: "new", url: "https://n.com", sourceUrl: url };
  await assert.rejects(sandbox.saveJumpmark(params), (e) => e === error);
  assert.strictEqual(state.removeCalls.length, 0);
  assert.deepStrictEqual(plain(state.items), before);
  assert.deepStrictEqual(plain(await sandbox.readJumpmarksStore()), plain(D));

  state.setError = null;
  await sandbox.saveJumpmark(params);
  const result = plain(await sandbox.readJumpmarksStore());
  assert.strictEqual(result[url].length, 1);
  assert.strictEqual(result[url][0].title, "new");
  assert.deepStrictEqual(
    { ...result, [url]: undefined },
    {
      ...plain(D),
      [url]: undefined,
    },
  );
});

test("#76 AC-11: remove 失敗は警告だけで読み込み結果は変わらない", async () => {
  const B = {
    "many.example.com": Array.from({ length: 200 }, (_, i) => ({
      id: `b${i}`,
      title: `${"t".repeat(150)}${i}`,
      url: `https://many.example.com/${i}`,
      icon: "🔗",
      sourceUrl: "many.example.com",
      created: ISO,
    })),
  };
  const legacyCount = Object.keys(V(B)).length;
  const compactCount = Object.keys(await C(B)).filter(
    (k) => k !== "jm:meta",
  ).length;
  assert.ok(legacyCount > compactCount, `${legacyCount} > ${compactCount}`);

  const { sandbox, state } = load({ ...V(B), ...META });
  state.removeError = new Error("remove failed");
  await sandbox.writeJumpmarksStore(await sandbox.readJumpmarksStore());
  assert.strictEqual(state.warns.length, 1);
  assert.deepStrictEqual(plain(await sandbox.readJumpmarksStore()), B);

  state.removeError = null;
  const sets = state.setCalls.length;
  await sandbox.writeJumpmarksStore(await sandbox.readJumpmarksStore());
  assert.strictEqual(state.setCalls.length, sets);
});

// ---- 容量 ----

test("#76 AC-12: 今の形では入らない 600 件が詰めた形で入る", async () => {
  const data = {};
  for (let i = 0; i < 600; i++) {
    const url = `site${i}.example.com/page`;
    data[url] = [
      {
        id: `m${i}abc2de-x7k9qz`,
        title: `Title ${i} – some page`,
        url: `https://target${i}.example.com/path/${i}`,
        icon: "🔗",
        sourceUrl: url,
        created: "2026-10-02T12:34:56.789Z",
      },
    ];
  }
  assert.ok(totalBytes(V(data)) > 102400);
  const { sandbox, state } = load();
  await sandbox.writeJumpmarksStore(data);
  assert.strictEqual(state.setCalls.length, 1);
  assert.ok(totalBytes(state.items) <= 102400);
  assert.deepStrictEqual(plain(await sandbox.readJumpmarksStore()), data);
});

test("#76 AC-13: 1 項目の境界（詰めた形の大きさで 8,192 / 8,193）", async () => {
  const key = `jm:${bucketOfUrl("a.com")}`;
  const sizeOf = (jumpmark) =>
    bytesOf(key, { f: 1, d: { "a.com": [compact(jumpmark, "a.com")] } });
  const base = sizeOf({ title: "" });
  const fits = { title: "x".repeat(8192 - base) };
  assert.strictEqual(sizeOf(fits), 8192);
  const ok = load();
  await ok.sandbox.writeJumpmarksStore({ "a.com": [fits] });
  assert.strictEqual(ok.state.setCalls.length, 1);

  const over = { title: "x".repeat(8193 - base) };
  assert.strictEqual(sizeOf(over), 8193);
  const ng = load();
  await assert.rejects(
    ng.sandbox.writeJumpmarksStore({ "a.com": [over] }),
    (e) => ng.sandbox.isStorageQuotaError(e) === true,
  );
  assert.strictEqual(ng.state.setCalls.length, 0);
});

test("#76 AC-14: 上限近くでも最初の保存で容量が空く", async () => {
  const url = freeUrl("near");
  const items = { ...V(D), ...META };
  // 埋め草（jm: でも jumpmarks でもない項目）で全体を 102,400 の手前まで埋める
  const entry = {
    id: "m1abc2de-x7k9qz",
    title: "new",
    url: "https://n.com",
    icon: "🔗",
    sourceUrl: url,
    created: ISO,
  };
  const added = bytesOf(`jm:${bucketOfUrl(url)}`, { d: { [url]: [entry] } });
  let remaining = 102400 - 10 - totalBytes(items);
  for (let i = 0; remaining > 0; i++) {
    const size = Math.min(remaining, 8000);
    const key = `fill${i}`;
    items[key] = "x".repeat(Math.max(size - key.length - 2, 0));
    remaining -= bytesOf(key, items[key]);
  }
  assert.ok(totalBytes(items) <= 102400);
  assert.ok(totalBytes(items) + added > 102400);

  const { sandbox, state } = load(items);
  await sandbox.saveJumpmark({
    title: "new",
    url: "https://n.com",
    sourceUrl: url,
  });
  assert.strictEqual(state.setCalls.length, 1);
  assert.ok(totalBytes(state.items) <= 102400);
  const result = plain(await sandbox.readJumpmarksStore());
  assert.strictEqual(result[url].length, 1);
});

test("#76 AC-15: 古い形のストアでの削除", async () => {
  const { sandbox, state } = load({ ...V(D), ...META });
  await sandbox.deleteJumpmark("b5");
  assert.strictEqual(state.setCalls.length, 1);
  assertAllCompact(state.items);
  assert.deepStrictEqual(
    plain(await sandbox.readJumpmarksStore()),
    withoutPlain(plain(D), "b5"),
  );
});

// ---- v2.4.x の端末が残る場合 ----

const N = (url) => ({
  id: "n1",
  title: "N",
  url: "https://n.com",
  icon: "🔖",
  sourceUrl: url,
  created: ISO,
});

test("#76 AC-16: v2.4.x が書き直したストア（印なし・今の形を追記・r 不一致）", async () => {
  const items = await C(D);
  const url = urls.even[1];
  const headKey = `jm:${bucketOfUrl(url)}`;
  const n1 = N(url);
  items[headKey] = {
    d: { ...items[headKey].d, [url]: [...items[headKey].d[url], n1] },
  };
  const n2 = { ...N(BIG_URL), id: "n2" };
  const head = items[`jm:${BIG_BUCKET}`];
  for (let i = 0; i < head.n; i++) {
    const key = i === 0 ? `jm:${BIG_BUCKET}` : `jm:${BIG_BUCKET}:${i}`;
    delete items[key].f;
    items[key].r = "0f0f0f0f";
    if (i === head.n - 1)
      items[key].d[BIG_URL] = [...items[key].d[BIG_URL], n2];
  }
  const expected = plain(D);
  expected[url].push(n1);
  expected[BIG_URL].push(n2);
  assert.deepStrictEqual(await read(items), expected);

  const { sandbox, state } = load(items);
  await sandbox.writeJumpmarksStore(await sandbox.readJumpmarksStore());
  for (const key of bucketKeys(state.items)) {
    if ([headKey, `jm:${BIG_BUCKET}`].includes(`jm:${bucketOfKey(key)}`)) {
      if (bucketOfKey(key) === BIG_BUCKET || key === headKey) {
        if (hasEntries(state.items[key]))
          assert.strictEqual(state.items[key].f, 1);
      }
    }
  }
  assert.deepStrictEqual(plain(await sandbox.readJumpmarksStore()), expected);
  const sets = state.setCalls.length;
  await sandbox.writeJumpmarksStore(await sandbox.readJumpmarksStore());
  assert.strictEqual(state.setCalls.length, sets);
});

test("#76 AC-17: マージ・インポートで sourceUrl が付いた詰めたエントリ", async () => {
  const items = await C(D);
  const url = urls.even[1];
  const headKey = `jm:${bucketOfUrl(url)}`;
  delete items[headKey].f;
  for (const [key, list] of Object.entries(items[headKey].d)) {
    items[headKey].d[key] = list.map((e) => ({ ...e, sourceUrl: key }));
  }
  assert.deepStrictEqual(await read(items), plain(D));

  const { sandbox, state } = load(items);
  await sandbox.writeJumpmarksStore(await sandbox.readJumpmarksStore());
  assert.deepStrictEqual(plain(await sandbox.readJumpmarksStore()), plain(D));
  assert.strictEqual(state.items[headKey].f, 1);
});

test("#76 AC-18: 先頭 f:1・続き印なしで r が食い違う混在", async () => {
  const items = await C(D);
  const headKey = `jm:${BIG_BUCKET}`;
  const contKey = `${headKey}:1`;
  const first = pure.expandJumpmark(items[headKey].d[BIG_URL][0], BIG_URL);
  const second = items[contKey].d[BIG_URL].map((e) =>
    plain(pure.expandJumpmark(e, BIG_URL)),
  );
  items[contKey] = {
    r: "0f0f0f0f",
    d: { [BIG_URL]: [...second, plain(first)] },
  };
  const result = (await read(items))[BIG_URL];
  const ids = result.map((j) => j.id);
  assert.deepStrictEqual([...ids].sort(), D[BIG_URL].map((j) => j.id).sort());
  assert.strictEqual(new Set(ids).size, ids.length);
  for (const entry of result) {
    assert.strictEqual(typeof entry.id, "string");
    for (const name of ["i", "t", "u", "f"]) assert.ok(!(name in entry), name);
  }

  const { sandbox, state } = load(items);
  const before = plain(await sandbox.readJumpmarksStore());
  await sandbox.writeJumpmarksStore(before);
  const keys = Object.keys(state.items).filter(
    (k) => bucketOfKey(k) === BIG_BUCKET,
  );
  for (const key of keys) {
    assert.strictEqual(state.items[key].f, 1, key);
    assert.strictEqual(state.items[key].r, state.items[headKey].r, key);
  }
  assert.strictEqual(state.items[headKey].n, keys.length);
  assert.deepStrictEqual(plain(await sandbox.readJumpmarksStore()), before);
});

// ---- 壊れたエントリ・f: 1 の項目の今の形のエントリ ----

test("#76 AC-19: 壊れた詰めたエントリで落ちず、書き直しても値を変えない", async () => {
  const key = `jm:${bucketOfUrl("a.com")}`;
  const items = {
    [key]: {
      f: 1,
      d: {
        "a.com": [
          { i: 5, t: null, u: {}, k: [1] },
          { t: "T" },
          { i: "x", t: true, u: 1, c: null },
          { i: "y", c: 1e20 },
          "str",
          7,
          ["arr"],
        ],
      },
    },
    ...META,
  };
  const expected = [
    { id: 5, title: null, url: {}, icon: [1], sourceUrl: "a.com" },
    { title: "T", icon: "🔗", sourceUrl: "a.com" },
    {
      id: "x",
      title: true,
      url: 1,
      icon: "🔗",
      created: null,
      sourceUrl: "a.com",
    },
    { id: "y", icon: "🔗", created: 1e20, sourceUrl: "a.com" },
    "str",
    7,
    ["arr"],
  ];
  assert.deepStrictEqual((await read(items))["a.com"], expected);

  const { sandbox, state } = load(items);
  await sandbox.saveJumpmark({
    title: "saved",
    url: "https://s.com",
    sourceUrl: "a.com",
  });
  const result = plain(await sandbox.readJumpmarksStore())["a.com"];
  assert.deepStrictEqual(result.slice(0, 7), expected);
  assert.strictEqual(result[7].title, "saved");
  assert.strictEqual(state.items[key].f, 1);
});

test("#76 AC-20: f:1 の項目の中の今の形のエントリ", async () => {
  const key = `jm:${bucketOfUrl("a.com")}`;
  const F = {
    id: "x1",
    title: "T",
    url: "https://t.com",
    icon: "🔖",
    sourceUrl: "a.com",
    created: ISO,
  };
  const J2 = {
    id: "x3",
    title: "T2",
    url: "https://t2.com",
    icon: "🔖",
    sourceUrl: "a.com",
    created: ISO,
  };
  const F2 = { id: "x2", title: "T" };
  for (const first of [F, F2]) {
    const items = {
      [key]: { f: 1, d: { "a.com": [first, compact(J2, "a.com")] } },
      ...META,
    };
    const before = (await read(items))["a.com"];
    assert.deepStrictEqual(before, [plain(first), J2]);

    const { sandbox, state } = load(items);
    await sandbox.saveJumpmark({
      title: "saved",
      url: "https://s.com",
      sourceUrl: "a.com",
    });
    const after = plain(await sandbox.readJumpmarksStore())["a.com"];
    assert.deepStrictEqual(after.slice(0, 2), before);
    for (const call of state.setCalls) {
      for (const [k, item] of Object.entries(call)) {
        if (k === "jm:meta") continue;
        for (const list of Object.values(item.d)) {
          for (const entry of list) assert.ok(!("id" in entry));
        }
      }
    }
  }
});

test("#76 AC-21: isCompactJumpmarkEntry は段階 1 と同じ結果を返す", () => {
  const cases = [
    [{ i: "x1" }, true],
    [{ i: "x1", t: "T" }, true],
    [{ id: "x1", i: "y" }, false],
    [{ i: 1 }, false],
    [{ t: "T" }, false],
    [{ id: undefined, i: "x1" }, false],
    [["x"], false],
    ["str", false],
    [null, false],
  ];
  for (const [entry, expected] of cases) {
    assert.strictEqual(
      pure.isCompactJumpmarkEntry(entry),
      expected,
      JSON.stringify(entry),
    );
  }
});

// ---- ドキュメント ----

const readDoc = (name) => readSource(name);
const section = (text, start, endMarker) => {
  const from = text.indexOf(start);
  assert.ok(from >= 0, `${start} not found`);
  const rest = text.slice(from + start.length);
  const next = endMarker ? rest.indexOf(endMarker) : rest.search(/\n#{1,3} /);
  return next === -1 ? rest : rest.slice(0, next);
};

test("#76 AC-22: README に（読み込みのみ）/(read only) が残らない", () => {
  assert.ok(!readDoc("README.md").includes("（読み込みのみ）"));
  assert.ok(!readDoc("README.en.md").includes("(read only)"));
});

test("#76 AC-23: README のデータ構造の節の文言", () => {
  const ja = section(readDoc("README.md"), "### データ構造");
  const en = section(readDoc("README.en.md"), "### Data structure");
  for (const word of [
    "書き込みは詰めた形で行います",
    "印の無い項目",
    "自分のプロパティとして `id` を持つエントリは今の形として読みます",
  ]) {
    assert.ok(ja.includes(word), word);
  }
  assert.ok(!ja.includes("書き込みは今の形"));
  for (const word of [
    "writes the compact form",
    "without the marker",
    "an entry that has an own `id` is read as the current format",
  ]) {
    assert.ok(en.includes(word), word);
  }
  assert.ok(!en.includes("writes the current format"));
  const rows = (text) => text.split("\n").filter((l) => l.startsWith("| `"));
  assert.strictEqual(rows(ja).length, rows(en).length);
});

test("#76 AC-24: README の同期と保存容量の節", () => {
  const ja = section(readDoc("README.md"), "## 同期と保存容量", "## 開発");
  const en = section(
    readDoc("README.en.md"),
    "## Sync and storage",
    "## Development",
  );
  for (const word of ["v2.5.0", "v2.4", "詰めた形"]) {
    assert.ok(ja.includes(word), word);
  }
  for (const word of ["v2.5.0", "v2.4", "compact form"]) {
    assert.ok(en.includes(word), word);
  }
});

test("#76 AC-25: CHANGELOG の Unreleased", () => {
  const text = readDoc("CHANGELOG.md");
  const from = text.indexOf("## [Unreleased]");
  const to = text.indexOf("## [2.5.0]");
  assert.ok(from >= 0 && to > from);
  const body = text.slice(from, to);
  for (const word of ["#76", "v2.5.0", "v2.4"]) {
    assert.ok(body.includes(word), word);
  }
});

test("#76 AC-26: CLAUDE.md の Storage Schema", () => {
  const whole = readDoc("CLAUDE.md");
  assert.ok(!whole.includes("never writes"));
  assert.ok(!whole.includes("read only)"));
  const text = section(whole, "**Storage Schema**");
  for (const word of [
    '"f": 1',
    "`i`",
    "`x`",
    "no own `id`",
    "writes the compact form",
    "own `id` is read as the current format",
  ]) {
    assert.ok(text.includes(word), word);
  }
});

// 実装の時点では「[Unreleased]: なし」が残らないことを確かめていた。v2.6.0 のリリースで
// [Unreleased] が空に戻るので、引き継ぎ記録に #76 が書かれていることを確かめる形にした
test("#76 AC-27: 引き継ぎ記録に #76 が書かれている", () => {
  assert.ok(readDoc("docs/work-session-handoff.md").includes("#76"));
});
