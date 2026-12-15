/* ============================================================
   每日记录 —— Service Worker
   策略（v25.14）：
     - 页面导航 / HTML：缓存优先秒开 + 后台静默拉新（Stale-While-Revalidate），
       彻底避免唤醒主屏幕 PWA 时死等网络导致「卡 2 秒后整页重置」；首次无缓存走网络。
     - 其余同源静态资源：缓存优先，网络回退。
   升级：CACHE 版本号 +1，install 阶段强制 no-cache 预拉新版壳资源，activate 清理旧缓存。
   ============================================================ */
const CACHE = "daily-record-v53";

const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./sw.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) =>
        Promise.all(
          APP_SHELL.map((u) =>
            fetch(new Request(u, { cache: "no-cache" }))
              .then((res) => { if (res && res.ok) return cache.put(u, res); })
              .catch(() => {}) /* 个别资源失败不阻塞安装 */
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; /* 只拦本站，外链与 API 照常走网络 */

  /* 页面导航与 HTML：缓存优先秒开 + 后台静默拉新（绕过 HTTP 缓存），仅响应成功才回写缓存 */
  const isHTML = req.mode === "navigate" || req.destination === "document" || /\.html?($|\?)/.test(url.pathname);
  if (isHTML) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = (await cache.match(req)) || (await cache.match("./index.html")) || (await cache.match("./"));
        const netPromise = fetch(req, { cache: "no-cache" })
          .then((res) => {
            if (res && res.ok) {
              cache.put(req, res.clone());
              if (req.mode === "navigate") cache.put("./index.html", res.clone());
            }
            return res;
          })
          .catch(() => null);
        if (hit) {
          event.waitUntil(netPromise);
          return hit;
        }
        return (await netPromise) || caches.match("./index.html");
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => hit);
    })
  );
});
