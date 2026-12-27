/*
 * Runs beside the app: keeps it on the phone, so that it opens at once and without a connection,
 * and shows its notifications. scripts/service-worker.ts puts it together with the list of files.
 */
declare const VERSION: string;
declare const FILES: string[];

const worker = self as unknown as ServiceWorkerGlobalScope;

const APP = "app:";
const CACHE = APP + VERSION;
/** Pages that are not the app. */
const OTHERS = ["/rules", "/privacy", "/child-safety-policy"];

/** What our hall sends. Safari shows it by itself. */
interface Notice {
  title: string;
  body: string;
  navigate: string;
  tag: string;
  lang: string;
  app_badge: string;
}

/** While a new version is on its way out, the server can answer with the page of another one. */
const isOurs = (page: string) =>
  [...page.matchAll(/\/_astro\/[\w.@-]+\.(?:js|css)/g)].every(([path]) => FILES.includes(path));

async function install() {
  const page = await fetch("/", { cache: "reload" });
  // The browser tries it again later. Until then the version before this one stays.
  if (!page.ok || !isOurs(await page.clone().text())) throw new Error("This is another version");
  const cache = await caches.open(CACHE);
  await cache.put("/", page);
  await cache.addAll(FILES);
  await worker.skipWaiting();
}

async function activate() {
  const old = (await caches.keys()).filter((name) => name.startsWith(APP) && name !== CACHE);
  await Promise.all(old.map((name) => caches.delete(name)));
  await worker.clients.claim();
}

/** Every address of the app is the same page. */
async function page(request: Request): Promise<Response> {
  return (await caches.match("/", { cacheName: CACHE })) ?? fetch(request);
}

/** What is in these files never changes, so one that is here is good for ever. */
async function file(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(request);
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function show({ title, body, navigate, tag, lang, app_badge }: Notice) {
  await worker.registration.showNotification(title, {
    body,
    tag,
    lang,
    icon: "/icon-192.png",
    badge: "/badge.png",
    data: navigate,
    // One that takes the place of another is news too. The hall sends at most one a minute.
    renotify: true,
  } as NotificationOptions);
  await navigator.setAppBadge?.(Number(app_badge));
}

async function open(address: string) {
  const { pathname } = new URL(address, worker.location.origin);
  const windows = await worker.clients.matchAll({ type: "window", includeUncontrolled: true });
  const app = windows.find(
    ({ url }) => !OTHERS.some((path) => new URL(url).pathname.startsWith(path)),
  );
  if (!app) return worker.clients.openWindow(pathname);
  app.postMessage({ open: pathname });
  return app.focus();
}

worker.addEventListener("install", (event) => event.waitUntil(install()));
worker.addEventListener("activate", (event) => event.waitUntil(activate()));

worker.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== worker.location.origin) return;
  const isApp = !pathname.includes(".") && !OTHERS.some((path) => pathname.startsWith(path));
  if (request.mode === "navigate") {
    if (isApp) event.respondWith(page(request));
  } else if (pathname.startsWith("/_astro/")) event.respondWith(file(request));
});

worker.addEventListener("push", (event) => {
  const { notification } = (event.data?.json() ?? {}) as { notification?: Notice };
  if (notification) event.waitUntil(show(notification));
});

worker.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(open(String(event.notification.data ?? "/")));
});
