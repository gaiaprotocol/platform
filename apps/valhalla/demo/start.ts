/*
 * Runs all of Valhalla on this computer, with made-up people who talk to each other and answer:
 *
 *   pnpm --filter @gaiaprotocol/valhalla-app demo
 *
 * It asks our servers what a few gods look like. Nothing else leaves the computer, unless someone
 * turns on notifications: those come from the push service of their browser. `--still` keeps people
 * from talking by themselves, and `--dev` serves the app with Astro's dev server.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import type { Answer, Asks, Command, Message, News, Room } from "@gaiaprotocol/valhalla";
import {
  answers,
  chatter,
  circle,
  type Character,
  FIRE_CIRCLE,
  GREAT_HALL,
  type Line,
  OPERATOR,
  people,
  readByYou,
  talk,
  YOU,
} from "./people.ts";

const HERE = join(import.meta.dirname, "..");
const STATE = join(HERE, ".wrangler/demo");
const PUBLIC = join(STATE, "app");
const API = "http://localhost:8787";
const APP = "http://localhost:4321";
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

async function seed(): Promise<string> {
  const rows = await Promise.all(
    people.map(async ({ key, name, gods }, n) => {
      const wallet = walletOf(n);
      const session = createHash("sha256").update(key).digest("hex");
      const looks = await Promise.all(
        gods.map(
          async (id) => (await (await fetch(`https://api.gaia.cc/gods/${id}`)).json()) as GodInfo,
        ),
      );
      return [
        `INSERT INTO users (id, created_at, god_mode, god_checked_at, face) VALUES (${sql(key)}, 1, 1, ${FAR_AWAY}, ${gods[0]});`,
        `INSERT INTO wallets (address, user_id, created_at) VALUES (${sql(wallet)}, ${sql(key)}, 1);`,
        `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (${sql(session)}, ${sql(key)}, ${FAR_AWAY});`,
        ...(name
          ? [
              `INSERT INTO names (name, address, created_at) VALUES (${sql(name)}, ${sql(wallet)}, 1);`,
            ]
          : []),
        ...looks.map(
          ({ id, type, gender, parts, image }) =>
            `INSERT INTO gods (token_id, type, gender, parts, image, owner) VALUES (${id}, ${sql(type)}, ${sql(gender)}, ${sql(JSON.stringify(parts))}, ${sql(image.replace(GODS, ""))}, ${sql(wallet)});`,
        ),
      ];
    }),
  );
  return rows.flat().join("\n");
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
  ".webp": "image/webp",
  ".png": "image/png",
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
  }).listen(4321);
}

// The people

/** What someone's requests carry. The people of the demo come in while its door is closed. */
const headersOf = (key: string) => ({
  cookie: `__Host-gaia_session=${key}`,
  origin: APP,
  "x-demo": "yes",
});

class Phone {
  readonly rooms = new Map<number, Room>();
  me = 0;
  heard: (news: News) => void = () => undefined;
  private readonly waiting = new Map<number, (answer: Answer) => void>();
  private n = 0;

  readonly who: Character;
  private readonly socket: WebSocket;

  private constructor(who: Character, socket: WebSocket) {
    this.who = who;
    this.socket = socket;
  }

  static async open(who: Character): Promise<Phone> {
    const headers = headersOf(who.key);
    // Browsers cannot send headers along, but Node can.
    const options = { headers } as unknown as string[];
    const socket = new WebSocket(`${API.replace("http", "ws")}/valhalla/socket`, options);
    const phone = new Phone(who, socket);
    await new Promise<void>((done, fail) => {
      socket.addEventListener("message", ({ data }) => {
        if (data === "pong") return;
        const news = JSON.parse(String(data)) as News | Answer;
        if (news.t === "answer") return phone.waiting.get(news.n)?.(news);
        if (news.t === "welcome") {
          phone.me = news.me.id;
          for (const room of news.rooms) phone.rooms.set(room.id, room);
          done();
        }
        if (news.t === "room") phone.rooms.set(news.room.id, news.room);
        phone.heard(news);
      });
      socket.addEventListener("close", ({ code }) => {
        const error = `closed, ${code}`;
        fail(new Error(`${who.key}: ${error}`));
        for (const [n, settle] of phone.waiting) settle({ t: "answer", n, ok: false, error });
      });
    });
    const ping = () => socket.readyState === WebSocket.OPEN && socket.send("ping");
    setInterval(ping, 30_000).unref();
    ping();
    return phone;
  }

  tell = (command: Extract<Command, { t: "read" | "typing" | "away" }>) =>
    this.socket.send(JSON.stringify(command));

  ask<T extends keyof Asks>(t: T, what: Asks[T]) {
    const n = ++this.n;
    this.socket.send(JSON.stringify({ t, n, ...what }));
    return new Promise<Extract<Answer, { ok: true }>["value"]>((done, fail) =>
      this.waiting.set(n, (answer) =>
        answer.ok ? done(answer.value) : fail(new Error(`${this.who.key}, ${t}: ${answer.error}`)),
      ),
    );
  }

  close = () => this.socket.close();
}

const phones = new Map<string, Phone>();
const phoneOf = (key: string): Phone => {
  const phone = phones.get(key);
  if (!phone) throw new Error(`Nobody is called ${key}`);
  return phone;
};

/** A photo that is no secret: one of our own gods. */
async function takePhoto(key: string): Promise<string> {
  const { thumbnail } = (await (await fetch("https://api.gaia.cc/gods/44")).json()) as {
    thumbnail: string;
  };
  const jpeg = await (await fetch(thumbnail)).arrayBuffer();
  const response = await fetch(`${API}/valhalla/photos`, {
    method: "POST",
    headers: { ...headersOf(key), "content-type": "image/jpeg" },
    body: jpeg,
  });
  const { id, error } = (await response.json()) as { id?: string; error?: string };
  if (!id) throw new Error(`The photo was not taken: ${error}`);
  return id;
}

/** Everything that was said, to find it again by a word. */
const said: { text: string; place: string; message: Message }[] = [];
const placeOf = ({ to, from }: Pick<Line, "to" | "from">) => (to === YOU ? from : to);
const find = (word: string) => {
  const found = said.findLast(({ text }) => text.includes(word));
  if (!found) throw new Error(`Nobody said "${word}"`);
  return found.message;
};

/** The hall counts what is said in a day. It notices a new one when someone comes in. */
async function beginDay() {
  (await Phone.open(phoneOf("demo").who)).close();
  await wait(300);
}

/** Has everyone say what they said, when they said it. */
async function replay() {
  const start = Date.now();
  const groups = new Map([[GREAT_HALL, 1]]);
  let day = "";
  for (const line of talk) {
    await fetch(`${API}/demo/clock?ahead=${start - line.ago - Date.now()}`);
    const today = new Date(start - line.ago).toISOString().slice(0, 10);
    if (day && today !== day) await beginDay();
    day = today;
    const phone = phoneOf(line.from);
    if (line.to === FIRE_CIRCLE && !groups.has(FIRE_CIRCLE)) {
      const invited = circle.filter((key) => key !== line.from);
      const made = (await phone.ask("group", {
        id: crypto.randomUUID(),
        title: FIRE_CIRCLE,
        people: invited.map((key) => phoneOf(key).me),
      })) as Room;
      groups.set(FIRE_CIRCLE, made.id);
      for (const key of invited) await phoneOf(key).ask("accept", { room: made.id });
    }
    const room = groups.get(line.to);
    const other = room ? undefined : phoneOf(line.to);
    const draft = {
      id: crypto.randomUUID(),
      ...(line.text ? { text: line.text } : {}),
      ...(line.god === undefined ? {} : { god: line.god }),
      ...(line.photo ? { photo: await takePhoto(line.from) } : {}),
      ...(line.answers ? { reply: find(line.answers).seq } : {}),
    };
    const { message } = (await phone.ask(
      "send",
      room ? { room, draft } : { to: other?.me ?? 0, draft },
    )) as { message: Message };
    said.push({ text: line.text ?? "", place: placeOf(line), message });
    // The stranger has to wait for an answer.
    if (other && line.from !== "stranger")
      await other.ask("accept", { room: message.room }).catch(() => undefined);
    const at = { room: message.room, seq: message.seq };
    for (const [key, emoji] of Object.entries(line.reactions ?? {}))
      await phoneOf(key).ask("react", { ...at, emoji: emoji as "🔥" });
    if (line.fate === "taken back") await phone.ask("unsend", at);
    if (line.fate === "reported") await phoneOf("demo").ask("report", at);
    // Everyone reads along, except for whoever looks at the demo.
    for (const [key, reader] of phones)
      if (key !== YOU && key !== OPERATOR) reader.tell({ t: "read", ...at });
  }
  await fetch(`${API}/demo/clock?ahead=0`);

  const you = phoneOf(YOU);
  const places = new Map(said.map(({ place, message }) => [place, message]));
  for (const { room, word } of readByYou) {
    you.tell({ t: "read", room: find(word).room, seq: find(word).seq });
    places.delete(room);
  }
  for (const [place, { room, seq }] of places)
    if (place !== "stranger") you.tell({ t: "read", room, seq });
}

/** Has people answer whoever looks at the demo. */
function answerYou() {
  const you = phoneOf(YOU).me;
  let turn = 0;
  for (const phone of phones.values()) {
    if (!phone.who.here && phone.who.key !== "stranger") continue;
    phone.heard = async (news) => {
      if (news.t !== "message" || news.message.from !== you || news.message.gone) return;
      const { room, seq } = news.message;
      const kind = phone.rooms.get(room)?.kind;
      if (phone.rooms.get(room)?.invited) await phone.ask("accept", { room });
      // In a room with others, one of them answers.
      const ready = [...phones.values()].filter(({ who, rooms }) => who.here && rooms.has(room));
      if (kind !== "direct" && ready[seq % ready.length] !== phone) return;
      await wait(900);
      phone.tell({ t: "read", room, seq });
      await wait(700);
      phone.tell({ t: "typing", room });
      await wait(2_200);
      const text = answers[turn++ % answers.length] ?? "";
      await phone.ask("send", { room, draft: { id: crypto.randomUUID(), text, reply: seq } });
    };
  }
}

async function goOn() {
  for (const [key, text] of chatter) {
    await wait(20_000 + Math.random() * 20_000);
    const phone = phoneOf(key);
    phone.tell({ t: "typing", room: 1 });
    await wait(2_500);
    await phone.ask("send", { room: 1, draft: { id: crypto.randomUUID(), text } });
  }
}

// All of it

rmSync(STATE, { recursive: true, force: true });
mkdirSync(STATE, { recursive: true });
const children: ReturnType<typeof spawn>[] = [];
process.on("exit", () => children.forEach((child) => child.kill()));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(0));

console.log("Making up people…");
const [data] = await Promise.all([
  seed(),
  isDev || spawnBuild(),
  Promise.resolve().then(() => wrangler("d1", "migrations", "apply", "gaia", "--local")),
]);
writeFileSync(join(STATE, "people.sql"), data);
wrangler("d1", "execute", "gaia", "--local", "--file", join(STATE, "people.sql"));

function spawnBuild(): Promise<void> {
  return new Promise((done, fail) => {
    const build = spawn("pnpm", ["exec", "astro", "build", "--outDir", PUBLIC], {
      cwd: HERE,
      env,
      stdio: ["ignore", "ignore", "inherit"],
    });
    build.on("exit", (code) => (code ? fail(new Error("The app did not build")) : done()));
  });
}

console.log("Opening the hall…");
const configs = ["front", "api", "hall"].flatMap((name) => ["--config", `demo/${name}.jsonc`]);
children.push(
  spawn("pnpm", ["exec", "wrangler", "dev", ...configs, "--persist-to", STATE, "--port", "8787"], {
    cwd: HERE,
    env,
    stdio: ["ignore", "ignore", "inherit"],
  }),
);
if (isDev)
  children.push(
    spawn("pnpm", ["exec", "astro", "dev", "--port", "4321"], {
      cwd: HERE,
      env,
      stdio: ["ignore", "ignore", "inherit"],
    }),
  );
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

const door = (closed: "yes" | "no") => fetch(`${API}/demo/door?closed=${closed}`);
await door("yes");
for (const who of people) phones.set(who.key, await Phone.open(who));
await replay();
await door("no");
answerYou();
for (const [key, phone] of phones) if (!phone.who.here && key !== YOU) phone.close();
phoneOf(YOU).close();

console.log(`
Valhalla is open. Come in as
  someone who holds a god:  ${API}/demo/enter?as=${YOU}
  an account of Gaia:       ${API}/demo/enter?as=${OPERATOR}

Nothing in it is real. Ctrl+C closes it.`);
if (!isStill) await goOn();
