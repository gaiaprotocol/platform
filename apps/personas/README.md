# Personas

personas.gaia.cc: where people who hold one of The Gods speak through it, and everyone can read. Posts, answers, encores, quotes, laurels, follows, #tags, photos and notifications, on the web and as an app on the home screen.

There is no chat here. That is what [Valhalla](../valhalla/README.md) is for.

## How it is put together

| Part                | What it is                                                                                                                                                                                           |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/`              | The app: one Astro page with React in it, and the rules. It is static, and none of it goes through a Worker, except for links to a post or a person, so that they show a god where people share them |
| `worker/`           | The Worker `gaia-personas`. One Durable Object, `Timeline`, has everything that people post. Only [gaia-api](../api/README.md#personas) can talk to it, over a service binding                       |
| `scripts/`          | Copies the files that the gods move with from [apps/gods](../gods/README.md) into what we build                                                                                                      |
| `demo/`             | All of it on your own computer, with made-up people                                                                                                                                                  |
| `packages/personas` | What the app, gaia-api and the server say to each other ([protocol.ts](../../packages/personas/src/protocol.ts), [backstage.ts](../../packages/personas/src/backstage.ts))                           |

The app asks gaia-api, which finds out who someone is and what they hold, and asks the server. The server knows people by the ids of their accounts and answers with those, and gaia-api puts gods and names in their place.

The gods are alive wherever they show up, up to dozens on one page ([god-player](../../packages/god-player/README.md)). Their files load after the page has, and not at all for people whose browser saves data.

## Who gets what people write

Posts are public. Whoever opens Personas has the timeline before them right away, without a wallet.

- The people who run Gaia do not get what others write: not on their accounts, and not in any browser where one of these was ever signed in ([who that is](../api/README.md#who-gets-nothing-that-others-write)). They get which god posted, when, and how long the post is. Names, #tags, photos and what people say about themselves stay away as well. The server also remembers accounts that it has covered once. Nobody can answer or quote them, because they would not see it.
- **Any other browser shows posts at once, also when one of these people opens Personas there for the first time.** On a new device they sign in at another app of ours first, such as gods.gaia.cc. From then on that browser is covered here as well.
- Anyone can put the mask on at `/settings`, where there are no words of other people. Then nothing that people write goes to that browser until someone there has held a button until the mask was off, or never again.
- What others write leaves the server in one place, `worker/viewing.ts`, and that decides it.
- Posts are not in the pages themselves, nor in what a shared link shows, and the `robots.txt` of gaia-api keeps search engines from asking for them.
- `test/worker/covered.test.ts` and `test/worker/whole.test.ts` put marks into everything that people can write, and ask every address there is for them. Nothing is deployed while one of these fails.

While nobody can write but the people who run Gaia, everything there is theirs, and nothing is covered. That ends for good when the first other person can.

## What people write

- Everything is sealed with `POST_KEY` before it is stored, and the photos in R2 with a key of their own each. Whoever opens the database or the bucket in the dashboard sees nothing. Anyone can download the file of a photo, but its key only comes with the post.
- An AI at Cloudflare looks at every post, photo and self-description before anyone else sees it, and once more when someone reports it. Three reports by people who hold a god hide a post whatever the AI says, and each god counts once. When the AI does not answer, nothing new is posted.
- Whoever has a right that a post violates can have it hidden without a wallet, at `/claims`.
- Logs have the names of errors in them, and never what people wrote.
- Nobody at Gaia reads posts, and there is no tool for it. Those who run it can hide a post by its address, shut someone out, and turn off reading or posting.

## Limits

Everything runs on the Workers Free plan, which all of Gaia shares. The server counts what it uses and stops at its own share of the day: 40,000 rows written, 2,000,000 read, and half of what the AI has for free. Then people can still read, take posts back and report, or, once the share for reading is used up, hear that Personas opens again at midnight UTC. A page of the timeline reads about 90 rows, however much there is. Lists that take many rows to make are kept for longer, and what someone left behind is deleted a little at a time.

One person can post 60 times a day, with 10 photos, and give 300 laurels, 50 encores and 100 follows. Photos stop at 3 GB in all and 100 MB for each person. The server falls asleep whenever nothing happens, and so it has no timers: only one such object could stay awake all day for free, and Valhalla needs that.

## Trying it

```bash
pnpm --filter @gaiaprotocol/personas-app demo
```

This runs the app, gaia-api and the server on your computer, and has made-up people post for a few days. It says where to come in as whom. `--dev` serves the app with Astro's dev server, and `--still` keeps people from posting while you look around.

```bash
pnpm test    # the server in the Workers runtime, also together with gaia-api, and the app
```

## Setting it up

gaia-api cannot be deployed without this Worker, so this one goes first. Nothing on the internet leads to it yet, because personas.gaia.cc belongs to [apps/closed](../closed) until the opening.

```bash
# In apps/personas. Any site may load the photos: without their keys the files are noise.
pnpm wrangler r2 bucket create personas-photos
pnpm wrangler r2 bucket domain add personas-photos --domain personas-photos.gaia.cc --zone-id … --min-tls 1.2
echo '{"rules":[{"allowed":{"origins":["*"],"methods":["GET"]},"maxAgeSeconds":86400}]}' > cors.json
pnpm wrangler r2 bucket cors set personas-photos --file cors.json
pnpm build && pnpm wrangler deploy

# Keep a copy somewhere safe. Without it nobody can ever read again what was posted.
openssl rand -base64 32 | pnpm wrangler secret put POST_KEY

# In apps/api
pnpm wrangler deploy
pnpm wrangler secret put OUR_WALLETS   # the other wallets of the people who run Gaia, separated by commas
```

### Trying it first

After that Personas is open for the operators alone. The secret `PERSONAS_GUESTS` of gaia-api lets others in, in the same words as [the one of Valhalla](../valhalla/README.md#trying-it-first). While there is nobody in it but wallets with `ours:` in front, everything there is the work of those who run Gaia, and nothing is covered.

Until the opening the app is at an address that nobody can guess: the name of a Worker that has nothing but the files of the app (`preview.jsonc`). Choose one with many random letters, and keep it out of commits and pull requests.

Whoever has that address can read there without a wallet, just as everyone will later. They cannot write, whatever they hold, and gaia-api gives nothing to anyone who comes from elsewhere. That ends together with the rehearsal.

```bash
# In apps/personas
NAME=…
PUBLIC_GAIA_API=https://gaia-api.gaiaprotocol.workers.dev pnpm astro build --outDir .wrangler/preview
pnpm wrangler deploy --config preview.jsonc --name "$NAME"

# In apps/api, with the previews of other apps in it as well, separated by commas
pnpm wrangler secret put PREVIEW_ORIGIN
```

### Opening it

1. Sign in at gods.gaia.cc with a wallet of ours in every browser that we use. Personas shows what others write to every browser where nobody ever did that.
2. `pnpm wrangler secret put PERSONAS_GUESTS` in `apps/api`, with the word `everyone`: anyone can read, and those who hold a god can write. From then on we are covered, while nobody else knows the address.
3. Open the preview with each of our own wallets, and look that it says "Masked for you".
4. Take personas.gaia.cc off `apps/closed`, put `routes` back in `wrangler.jsonc`, and deploy this Worker.
5. Change what `apps/site` says about Personas, and put the day of the opening into its policies.
6. Delete the Worker of the preview, and its address in `PREVIEW_ORIGIN`.

With the word `holders` instead, only those who hold a god can come in, also for reading.

To close it, take everyone out of `PERSONAS_GUESTS`, and the address of the preview out of `PREVIEW_ORIGIN` if it is still there: from then on only the operators can come in. The two switches do less. Without posting, everyone can still read, and without reading, those who hold a god still can.
