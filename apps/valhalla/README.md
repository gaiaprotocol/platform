# Valhalla

The messenger of those who hold one of The Gods, for [valhalla.gaia.cc](https://valhalla.gaia.cc). It is a web app that people put on their home screen. It is not open yet.

- **The Great Hall**, a room with everyone in it, chats of two, and groups of up to 100.
- **Messages** with photos, emoji, answers, reactions and one's own gods. They can be taken back, and they show when they were read.
- **Faces.** Everyone is one of their gods, with the `.gaia` name of the wallet that holds it.
- **Notifications**, search, and everything that a phone already has while there is no connection.

## How it fits together

| Part                    | What it does                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `src`, `public`         | The app: one static page from Astro, with React in it. The device keeps its messages (IndexedDB)     |
| `sw`                    | Its service worker: opens the app without a connection, and shows notifications                      |
| `worker`                | The server: a Durable Object called `Hall` with every room in it, and the photos in R2               |
| `apps/api/src/valhalla` | The door: finds out who someone is and whether they hold a god, and hands their requests to the hall |
| `packages/valhalla`     | What the three of them say to each other                                                             |

The internet gets nothing from this Worker but static files. The app connects to `wss://api.gaia.cc/valhalla/socket`, because the session cookie belongs to api.gaia.cc. gaia-api passes the connection on over a service binding, which nobody else can use, and the hall believes what it is told there.

Every ten minutes gaia-api tells the hall who holds a god, which sign-ins there are, and which accounts are Gaia's own. Whoever holds no god any more loses their seat, and browsers whose sign-in has ended get no notifications. After 90 days without a seat the hall deletes someone, with everything they wrote.

## What people write

- **Sealed.** Text, photos and the names of groups are encrypted (AES-256-GCM) before they are stored. This is not end-to-end encryption: the server opens them to pass them on. Whoever has both the key and the database can read everything, so nobody should have them.
- **90 days.** The hall deletes messages and photos that are older. Phones may keep them for longer.
- **Not for the people who run Gaia.** The wallets in `OPERATOR_WALLETS` of gaia-api make an account _covered_, as soon as one of them is on it. The hall never sends it what others write, nor their names, photos, reactions and groups. It gets numbers instead, such as how many messages there were today. An account that was covered once stays so, and so does the next one with a wallet of it. A cookie covers every browser that it was signed in on, whoever signs in there later. Without that list, Valhalla does not open for anyone. Only while nobody else has ever been in the hall is nothing covered (see [Trying it first](#trying-it-first)).
- **For one person on each device.** Someone else can sign in on it, also in another app of ours. Before the app shows anything it looks at the cookie `gaia_seat`, which says whose sign-in the browser has, and it deletes what belongs to somebody else.
- **Not in logs.** Errors are logged by their name alone, and this Worker does not log requests.
- **Not in notifications.** They say who wrote, never what. They are encrypted for one device, so the push services that carry them cannot read even that.

People can take back single messages, or everything at once, also after they have sold their god. When they take back everything, the hall still knows that they were there: which account it was, and a fingerprint of each of its wallets. Otherwise leaving and coming back would undo a block. After 90 days this goes too, unless someone has blocked them or Gaia has shut them out.

## Reports

Nobody at Gaia reads reported messages. An AI model on Workers AI does (`worker/judge.ts`), by the rules that `/rules` tells everyone:

- It looks at every message that someone reports, and at every photo before it is sent. While it does not answer, nobody can send photos, and reports are tried again for about a day.
- What breaks the rules is hidden for everyone. When it hides three messages of the same person within a week, they cannot write for a week.
- Three people who report the same message hide it without the AI. That does not count against its sender, so that a few people together cannot silence someone.

Gaia's own accounts can shut an account out: open the god of the person under “Gods” and choose “Shut out of Valhalla”. That deletes everything the person wrote, and no account with one of their wallets can come in again until they are let in under “Chats”. Gaia's own accounts see gods and numbers but no words, so this is for what people tell Gaia by email. Someone who is shut out can move their god to a new wallet and come back with that.

## Within the Workers Free plan

Everything is in one Durable Object that sleeps between messages (WebSocket hibernation), and it can do a limited number of things a day: 100,000 requests, where 20 incoming messages count as one, 100,000 written rows and five million read ones. A message takes five written rows, so all of Valhalla can have about 20,000 a day. That is why nobody can write more than 10 messages at once and then one every 1.5 seconds, why reading is written down only every 20 seconds, and why a room makes a phone ring at most once a minute. These numbers are at the top of `worker/hall.ts`.

Nobody can use up the day of everyone else. One person has a twentieth of it (`worker/budget.ts`), which is about a thousand messages, and can begin 30 chats a day and send 100 photos. Once that is used up they can only read until the next day, and after twice as much they cannot come in.

All photos together stop at 2 GB, and those of one person at 300 MB. R2 stores 10 GB for free. The pictures of the gods take 4.5 of them, and every new look adds one, and the photos in Personas stop at 3. Photos go from R2 to people without passing through the hall, which has 128 MB of memory. When a limit of Cloudflare is reached, Valhalla stops until the next day, and nothing is charged.

## Working on it

```bash
pnpm demo     # all of Valhalla on this computer, with made-up people who answer
pnpm test     # the server inside the Workers runtime, and the parts of the app without a page
pnpm build    # static pages, then a dry run of the Worker
```

The demo needs no wallet. Open <http://localhost:8787/demo/enter?as=you> to come in as someone who holds a god, and `?as=operator` for a covered account. `pnpm demo --still` keeps the others quiet, and `--dev` serves the app with Astro's dev server.

Try changes in Safari and in Chrome: they differ in the keyboard, in how a list keeps its place, and in notifications.

## Setting it up

gaia-api cannot be deployed without this Worker, so this one goes first. Nothing on the internet leads to it yet, because valhalla.gaia.cc belongs to `apps/closed` until the opening.

```bash
# In apps/valhalla. The bucket deletes by itself what the hall failed to delete.
pnpm wrangler r2 bucket create valhalla-photos
pnpm wrangler r2 bucket lifecycle add valhalla-photos after-91-days --expire-days 91
pnpm build && pnpm wrangler deploy

# Straight into Cloudflare, so that nobody ever sees them.
openssl rand -base64 32 | pnpm wrangler secret put MESSAGE_KEY
node -p 'JSON.stringify(crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }))' | pnpm wrangler secret put PUSH_KEY

# In apps/api
pnpm wrangler d1 migrations apply gaia --remote
pnpm wrangler secret put OPERATOR_WALLETS   # addresses, separated by commas
pnpm wrangler deploy
```

Then open gods.gaia.cc once in every browser that the people who run Gaia are signed in on. That covers the browser, so that it gets nothing of what others write with another account either.

### Trying it first

After that Valhalla is open for the operators alone. The secret `VALHALLA_GUESTS` of gaia-api lets others in: their wallets, separated by commas. Guests need a god like everyone else, or they borrow one: `0x…=1234` lets that wallet in as god #1234, as long as an operator holds it. What they write is still there after the opening, unless they take it back.

`ours:` in front, as in `ours:0x…=1234`, says that a guest is someone who runs Gaia, with another wallet. While all guests are, it is a rehearsal: everything in the hall is their own, so nothing is covered, and all of them have private chats and notifications. That is how they get to see what everyone will. It ends for good when the first other guest comes in. Before that one is inside, the hall hangs up on everybody else, and the operators come back covered, and so do the wallets with `ours:`. Other guests are not covered.

Until then the app is at an address that nobody can guess. It is the name of a Worker that has nothing but the files of the app (`preview.jsonc`), so choose one with many random letters and keep it out of commits and pull requests:

```bash
# In apps/valhalla
NAME=…
PUBLIC_GAIA_API=https://gaia-api.gaiaprotocol.workers.dev pnpm astro build --outDir .wrangler/preview
pnpm wrangler deploy --config preview.jsonc --name "$NAME"

# In apps/valhalla, and once more in apps/api
printf "https://$NAME.gaiaprotocol.workers.dev" | pnpm wrangler secret put PREVIEW_ORIGIN
```

An address under gaia.cc would not stay a secret. Cloudflare gets a certificate for each of them, and anyone can look up which certificates there are. A single one covers everything on gaiaprotocol.workers.dev. gaia-api answers there too, so browsers send its cookies along.

### Opening it

Deploy everything from one branch that has all of what is live, best from `main` once it is merged there. Personas shares gaia-api and the room for photos with this app. From a branch without it, gaia-api would close Personas for those who are trying it, and the hall would keep more photos than there is room for. An older `packages/gods` would bring wrong names of accessories back.

1. Sign in at gods.gaia.cc in every browser that the people who run Gaia use. That covers the browser. Whatever the trial covered does not count, because its cookies belong to another address.
2. Put `routes` back in `wrangler.jsonc`, `pnpm build && pnpm wrangler deploy`, and delete the secret `PREVIEW_ORIGIN` of this Worker. Until then valhalla.gaia.cc belongs to the Worker `gaia-closed`. That is not written down in `apps/closed`, so there is nothing to take out: wrangler asks whether to take the address over, and in a script it does so without asking. Notifications lead to valhalla.gaia.cc from then on. Only the guests can come in so far, so there is time to try it at its own address.
3. Deploy `apps/site` with the day of the opening as `since` in `src/pages/privacy.astro` and `src/pages/child-safety-policy.astro`.
4. See to it that every wallet that is `ours:` among the guests is in the secret `OUR_WALLETS` of gaia-api too. The guests are gone after the next step. The hall remembers their accounts and covers them all the same, but gaia-api would no longer mark the browsers in which they sign in. `pnpm wrangler secret list` in `apps/api` says whether there is such a secret, but not what is in it.
5. `pnpm wrangler secret put VALHALLA_GUESTS` in `apps/api`, with the word `everyone`. From then on everyone with a god can come in, and those who borrowed one cannot any more. Open the app with each account of ours that has a god before you tell anyone of the opening: it has to say “Covered for you”.
6. Change what `apps/site`, `apps/gods`, `apps/closed` and the READMEs say about Valhalla.
7. Delete the Worker of the preview, and take its address out of `PREVIEW_ORIGIN` in gaia-api. While Personas is being tried, its own address has to stay in there. Nobody can read what is in a secret, so put it in again without the one of Valhalla. Whoever has the preview on their home screen removes it there and adds valhalla.gaia.cc instead.

### Later

Never replace `MESSAGE_KEY`: what was written before cannot be opened with another one, and everyone sees that it cannot be read any more. After a new `PUSH_KEY`, each app signs up for notifications again the next time it is open.

Durable Objects can go back to any moment of the last 30 days (`onNextSessionRestoreBookmark`). If the hall ever does, put a new id under `hall` in its table `kept`. Otherwise the apps go on from a moment that it does not know any more. With a new one they forget what they have, and begin anew.
