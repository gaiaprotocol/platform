/*
 * Runs all of Personas on this computer, with made-up people who post and answer each other:
 *
 *   pnpm --filter @gaiaprotocol/personas-app demo
 *
 * It asks our API what a few gods look like. Nothing else leaves the computer. `--still` keeps
 * people from posting by themselves, and `--dev` serves the app with Astro's dev server.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import type { Post } from "@gaiaprotocol/personas";
import {
  bookmarks,
  chatter,
  follows,
  type Line,
  NEWCOMER,
  OPERATOR,
  people,
  talk,
  YOU,
} from "./people.ts";

const HERE = join(import.meta.dirname, "..");
const STATE = join(HERE, ".wrangler/demo");
const PUBLIC = join(STATE, "app");
const PORTS = { api: 8788, app: 4322 };
const API = `http://localhost:${PORTS.api}`;
const APP = `http://localhost:${PORTS.app}`;
const GODS = "https://god-images.gaia.cc/";
const FAR_AWAY = Date.now() + 365 * 24 * 60 * 60 * 1_000;

const isStill = process.argv.includes("--still");
const isDev = process.argv.includes("--dev");
const wait = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));
const env = {
  ...process.env,
  PUBLIC_GAIA_API: API,
  WRANGLER_SEND_METRICS: "false",
  WRANGLER_HIDE_BANNER: "true",
};

// What the API has in its database

const walletOf = (n: number) => `0x${String(n + 1).padStart(40, "0")}`;
const sql = (value: string | number | null) =>
  typeof value === "string" ? `'${value.replaceAll("'", "''")}'` : String(value);

interface GodInfo {
  id: number;
  type: string;
  gender: string;
  parts: object;
  image: string;
}
const lookOf = async (id: number) =>
  (await (await fetch(`https://api.gaia.cc/gods/${id}`)).json()) as GodInfo;

async function seed(): Promise<string> {
  const rows: string[] = [];
  // A few at a time, or it would look like an attack.
  const looks = new Map<number, GodInfo>();
  const all = people.flatMap(({ gods }) => gods);
  for (let from = 0; from < all.length; from += 8)
    for (const look of await Promise.all(all.slice(from, from + 8).map(lookOf)))
      looks.set(look.id, look);
  for (const [n, { key, name, gods }] of people.entries()) {
    const wallet = walletOf(n);
    const session = createHash("sha256").update(key).digest("hex");
    rows.push(
      `INSERT INTO users (id, created_at, god_mode, god_checked_at, face) VALUES (${sql(key)}, 1, 1, ${FAR_AWAY}, ${gods[0]});`,
      `INSERT INTO wallets (address, user_id, created_at) VALUES (${sql(wallet)}, ${sql(key)}, 1);`,
      `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (${sql(session)}, ${sql(key)}, ${FAR_AWAY});`,
    );
    if (name)
      rows.push(
        `INSERT INTO names (name, address, created_at) VALUES (${sql(name)}, ${sql(wallet)}, 1);`,
      );
    for (const god of gods) {
      const look = looks.get(god);
      if (!look) continue;
      const { type, gender, parts, image } = look;
      rows.push(
        `INSERT INTO gods (token_id, type, gender, parts, image, owner) VALUES (${god}, ${sql(type)}, ${sql(gender)}, ${sql(JSON.stringify(parts))}, ${sql(image.replace(GODS, ""))}, ${sql(wallet)});`,
      );
    }
  }
  return rows.join("\n");
}

function wrangler(...args: string[]) {
  const { status, stdout, stderr } = spawnSync(
    "pnpm",
    ["exec", "wrangler", ...args, "--config", "demo/api.jsonc", "--persist-to", STATE],
    { cwd: HERE, env: { ...env, CI: "1" }, encoding: "utf8" },
  );
  if (status !== 0) throw new Error(`wrangler ${args.join(" ")} failed\n${stdout}\n${stderr}`);
}

// The app itself

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".atlas": "text/plain",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

/** Sends the files of the app the way Cloudflare does: any other address is the app's page. */
function serve() {
  const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
  createServer(({ url = "/", headers }, response) => {
    const path = decodeURIComponent(new URL(url, APP).pathname);
    const found = [path, `${path}/index.html`].map((one) => join(PUBLIC, one)).find(isFile);
    const isPage = headers["sec-fetch-mode"] === "navigate";
    const file = found ?? (isPage ? join(PUBLIC, "index.html") : undefined);
    if (!file) return void response.writeHead(404).end("Not found");
    const type = TYPES[extname(file)] ?? "application/octet-stream";
    response.writeHead(200, { "content-type": type, "cache-control": "no-cache" });
    response.end(readFileSync(file));
  }).listen(PORTS.app);
}

// The people

async function ask<T>(who: string, method: string, path: string, body?: object | Uint8Array) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { cookie: `__Host-gaia_session=${who}; __Host-gaia_mask=lifted`, origin: APP },
    ...(body ? { body: body instanceof Uint8Array ? body : JSON.stringify(body) } : {}),
  } as RequestInit);
  if (!response.ok)
    throw new Error(`${who}, ${method} ${path}: ${response.status} ${await response.text()}`);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const setClock = (time: number) => fetch(`${API}/demo/clock?ahead=${time - Date.now()}`);
const quiet = people.filter(({ key }) => key.startsWith("quiet-")).map(({ key }) => key);
const godOf = (key: string) => people.find((one) => one.key === key)?.gods[0];

/** The codes of what was posted, by what it is called in here. */
const posted = new Map<string, string>();
const codeOf = (id: string) => {
  const code = posted.get(id);
  if (!code) throw new Error(`Nobody posted "${id}"`);
  return code;
};

async function post({ by, text = "", proclaimed, god, photo, answers, quotes }: Line) {
  const jpeg = photo && readFileSync(join(HERE, `demo/photos/${photo}.jpg`));
  const sent = jpeg && (await ask<{ id: string }>(by, "POST", "/personas/photos", jpeg));
  return ask<Post>(by, "POST", "/personas/posts", {
    id: crypto.randomUUID(),
    text,
    ...(proclaimed ? { proclaimed } : {}),
    ...(god === undefined ? {} : { god }),
    ...(sent ? { photo: sent.id } : {}),
    ...(answers ? { answers: codeOf(answers) } : {}),
    ...(quotes ? { quotes: codeOf(quotes) } : {}),
  });
}

/** Has everyone post what they posted, when they posted it. */
async function replay() {
  const start = Date.now();
  // Whoever is followed or claps has to be known first, and that takes doing something.
  await setClock(start - 10 * 24 * 60 * 60_000);
  for (const { key, about } of people)
    if (key !== NEWCOMER) await ask(key, "PUT", "/me/persona", { about: about ?? "" });

  const marks: (() => Promise<unknown>)[] = [];
  for (const line of talk) {
    const at = start - line.ago;
    await setClock(at);
    const { code } = await post(line);
    if (line.id) posted.set(line.id, code);
    const [count = 0, ...named] = line.laurels ?? [];
    const path = `/personas/posts/${code}`;
    if (line.pinned) await ask(line.by, "PUT", `${path}/pin`);
    if (line.fate === "taken back") await ask(line.by, "DELETE", path);
    if (line.fate === "reported")
      marks.push(async () => {
        await setClock(Date.now());
        await ask("demo", "POST", `${path}/report`, { why: "scam" });
      });
    if (line.fate) continue;
    // People do not clap at once.
    marks.push(async () => {
      await setClock(Math.min(start - 30_000, at + Math.min(line.ago / 2, 3 * 60 * 60_000)));
      for (const who of [...named, ...quiet.slice(0, count)])
        await ask(who, "PUT", `${path}/laurel`);
      for (const who of line.encores ?? []) await ask(who, "PUT", `${path}/encore`);
    });
  }
  for (const [who, whom] of Object.entries(follows))
    for (const other of whom) {
      await setClock(start - 6 * 60 * 60_000);
      await ask(who, "PUT", `/personas/people/${godOf(other)}/follow`);
    }
  for (const work of marks) await work();
  await setClock(Date.now());
  for (const [who, which] of Object.entries(bookmarks))
    for (const id of which) await ask(who, "PUT", `/personas/posts/${codeOf(id)}/bookmark`);
}

async function goOn() {
  for (let n = 0; ; n++) {
    await wait(25_000 + Math.random() * 25_000);
    const line = chatter[n % chatter.length];
    if (line) await post({ ago: 0, ...line }).catch((error: unknown) => console.error(error));
  }
}

// All of it

rmSync(STATE, { recursive: true, force: true });
mkdirSync(STATE, { recursive: true });
const children: ReturnType<typeof spawn>[] = [];
process.on("exit", () => children.forEach((child) => child.kill()));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(0));

function run(...args: string[]) {
  const child = spawn("pnpm", ["exec", ...args], {
    cwd: HERE,
    env,
    stdio: ["ignore", "ignore", "inherit"],
  });
  return child;
}
const build = () =>
  new Promise<void>((done, fail) => {
    run("astro", "build", "--outDir", PUBLIC).on("exit", (code) =>
      code ? fail(new Error("The app did not build")) : done(),
    );
  });

console.log("Making up people…");
const [data] = await Promise.all([
  seed(),
  isDev || build(),
  Promise.resolve().then(() => wrangler("d1", "migrations", "apply", "gaia", "--local")),
]);
writeFileSync(join(STATE, "people.sql"), data);
wrangler("d1", "execute", "gaia", "--local", "--file", join(STATE, "people.sql"));

console.log("Opening the stage…");
const configs = ["front", "api", "stage"].flatMap((name) => ["--config", `demo/${name}.jsonc`]);
children.push(run("wrangler", "dev", ...configs, "--persist-to", STATE, "--port", `${PORTS.api}`));
if (isDev) children.push(run("astro", "dev", "--port", `${PORTS.app}`));
else serve();
for (let tries = 0; ; tries++) {
  const isUp = await fetch(`${API}/gods/47`).then(
    ({ ok }) => ok,
    () => false,
  );
  if (isUp) break;
  if (tries > 120) throw new Error("The API did not start");
  await wait(500);
}
await replay();
// For whoever waits for it.
writeFileSync(join(STATE, "ready"), "");

console.log(`
Personas is open. Come in as
  someone new:                     ${API}/demo/enter
  someone who holds a god:         ${API}/demo/enter?as=${YOU}
  someone who has never posted:    ${API}/demo/enter?as=${NEWCOMER}
  an account of Gaia:              ${API}/demo/enter?as=${OPERATOR}
Add &mask=lifted to go straight to the timeline.

Nothing in it is real. Ctrl+C closes it.`);
if (!isStill) await goOn();
