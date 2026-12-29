# Personas

personas.gaia.cc: where people who hold one of The Gods speak through it, and everyone who lifts the mask can read. Posts, answers, encores, quotes, laurels, follows, #tags, photos and notifications, on the web and as an app on the home screen.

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

## The mask

Nothing that people write comes to a browser by accident.

- Everyone sees the first page to begin with. Only once someone has held the button there until the mask is off does the server send anything that others wrote, for 30 days. Someone can also leave the mask on for good in a browser.
- The people who run Gaia do not get it at all: not on their accounts, and not in any browser where one of these was ever signed in ([who that is](../api/README.md#who-gets-nothing-that-others-write)). They get which god posted, when, and how long the post is. Names, #tags, photos and what people say about themselves stay away as well. The server also remembers accounts that it has covered once. Nobody can answer or quote them, because they would not see it.
- What others write leaves the server in one place, `worker/viewing.ts`, and that decides it.
- Posts are not in the pages themselves, nor in what a shared link shows, so search engines and messengers do not have them either.
- `test/worker/covered.test.ts` and `test/worker/whole.test.ts` put marks into everything that people can write, and ask every address there is for them. Nothing is deployed while one of these fails.

While nobody can come in but the people who run Gaia, everything there is theirs, and nothing is covered. That ends for good when the first other person comes in, and masks that were lifted before are on again.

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

Nothing of this is there so far. Until the opening, personas.gaia.cc belongs to [apps/closed](../closed).

1. An R2 bucket `personas-photos`, with `personas-photos.gaia.cc` as its public domain. Its CORS rules let `https://personas.gaia.cc` and the address of a preview read it.
2. The secret `POST_KEY` of `gaia-personas`: `openssl rand -base64 32`. Keep a copy of it somewhere safe. Without it nobody can ever read again what was posted.
3. Deploy this Worker, and then `gaia-api`.
4. The secrets of `gaia-api`: `OUR_WALLETS` with the other wallets of the people who run Gaia, and then `PERSONAS_GUESTS`. While that is missing, only the operators can come in.

To try it before it opens, serve it at an address that nobody knows, which goes into `PREVIEW_ORIGIN` of `gaia-api`, and leave `PERSONAS_GUESTS` empty or with nothing but `ours:` wallets in it. After that it takes `holders`, and in the end `everyone`. Before others come in, open Personas with each of our own wallets and look that it says "Masked for you".

To close it, take everyone out of `PERSONAS_GUESTS`: from then on only the operators can come in. The two switches do less. Without posting, everyone can still read, and without reading, those who hold a god still can.
