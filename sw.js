// 인터넷이 끊겨도 화면과 원판 계산기가 열리게 하는 파일.
// VERSION은 배포할 때 커밋 해시로 바뀌고(.github/workflows/pages.yml), 바뀌면 휴대폰의 앱이 새 버전을 받는다.
const VERSION = "20261224-1";
// 같은 주소(github.io)에 다른 앱도 있어서, 이 앱의 저장소에만 이름표를 붙이고 이것만 지운다.
const CACHE_PREFIX = "strength531-";
const SHELL_CACHE = `${CACHE_PREFIX}shell-${VERSION}`;
const FONT_CACHE = `${CACHE_PREFIX}fonts`;
const PAGE = "./index.html";
const ASSETS = [
  `./app.js?v=${VERSION}`,
  `./styles.css?v=${VERSION}`,
  "./manifest.webmanifest",
  "./icons/favicon-48.png",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(install());
});

async function install() {
  const page = await fetch(new Request(PAGE, { cache: "reload" }));
  const html = page.ok ? await page.clone().text() : "";
  // 배포 직후에는 옛 화면이 잠깐 섞여 올 수 있다. 짝이 안 맞으면 그만두고 다음에 다시 받는다.
  if (!html.includes(`app.js?v=${VERSION}`)) {
    throw new Error("page and service worker versions differ");
  }

  const cache = await caches.open(SHELL_CACHE);
  await cache.addAll(ASSETS.map((url) => new Request(url, { cache: "reload" })));
  await cache.put(PAGE, page);
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== SHELL_CACHE && name !== FONT_CACHE)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "skip-waiting") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(fromFontCache(request));
    return;
  }
  // 구글 시트 조회와 기록 저장은 건드리지 않고 그대로 보낸다.
  if (url.origin !== self.location.origin) {
    return;
  }

  const scope = new URL(self.registration.scope);
  if (request.mode === "navigate") {
    if (url.pathname === scope.pathname || url.pathname === `${scope.pathname}index.html`) {
      event.respondWith(fromShell(PAGE, request));
    }
    return;
  }
  event.respondWith(fromShell(request, request));
});

async function fromShell(key, request) {
  const cache = await caches.open(SHELL_CACHE);
  return (await cache.match(key)) || fetch(request);
}

async function fromFontCache(request) {
  const cache = await caches.open(FONT_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
  }
  return response;
}
