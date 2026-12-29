/*
 * The people of the demo and what they post. All of it is made up. Only the gods are real: they are
 * ours, and api.gaia.cc says what they look like. The photos are drawn by an AI.
 */

export interface Character {
  /** Their session, and what they are called in here. */
  key: string;
  /** Their .gaia name, if they have one. */
  name?: string;
  /** Their gods. The first one is their face. */
  gods: number[];
  about?: string;
}

/** Whoever looks at the demo is this one. */
export const YOU = "you";
/** An account of Gaia itself, which does not get what others write (see api.jsonc). */
export const OPERATOR = "gaia";
/** Holds a god, and has never been here. */
export const NEWCOMER = "guest";

export const people: Character[] = [
  { key: OPERATOR, name: "gaiaprotocol", gods: [110], about: "News from Gaia Protocol." },
  {
    key: YOU,
    name: "marblehand",
    gods: [44, 116, 933, 1651],
    about: "I hold the door. That is the whole job.",
  },
  { key: NEWCOMER, name: "latecomer", gods: [2094] },
  {
    key: "tide",
    name: "tideborn",
    gods: [48, 111, 113],
    about: "Keeps a list of questions for gods. Answers welcome.",
  },
  { key: "half", name: "halfpaint", gods: [49], about: "Paints busts at night." },
  { key: "ember", name: "emberfall", gods: [127, 121, 123], about: "House of Embers." },
  { key: "demo", name: "noodlegod", gods: [47], about: "Eats first, posts later. #noodles" },
  { key: "new", name: "newcomer", gods: [46], about: "Day two." },
  { key: "wreath", name: "oldwreath", gods: [0], about: "Older than the server." },
  { key: "far", gods: [720] },
  { key: "stone", gods: [112], about: "겨울잠을 자는 중입니다." },
  { key: "deep", gods: [45] },
  { key: "ash", name: "ashenbrow", gods: [129] },
  { key: "loud", gods: [128] },
  // These listen, and clap.
  ...[
    115, 117, 118, 126, 721, 722, 815, 816, 859, 908, 909, 930, 931, 934, 935, 937, 959, 1295, 1296,
    1297, 1768, 1769, 1770, 1771,
  ].map((god): Character => ({ key: `quiet-${god}`, gods: [god] })),
];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export interface Line {
  /** How long ago, in milliseconds. */
  ago: number;
  by: string;
  /** What it is called in here, for others that answer it or pass it on. */
  id?: string;
  text?: string;
  proclaimed?: true;
  god?: number;
  photo?: "market" | "mask" | "rings" | "sea";
  answers?: string;
  quotes?: string;
  /** Who claps: so many of the quiet ones, after those who are named. */
  laurels?: [number, ...string[]];
  encores?: string[];
  pinned?: true;
  fate?: "taken back" | "reported" | "claimed";
}

export const talk: Line[] = [
  // Everyone has been here for a while, or they could not post photos.
  { ago: 9 * DAY, by: "wreath", text: "In my day we carved our posts.", laurels: [14, "stone"] },
  { ago: 8 * DAY, by: OPERATOR, text: "The doors are open. Mind the marble.", laurels: [20] },
  { ago: 7 * DAY, by: "demo", text: "First. Also hungry.", laurels: [4] },
  { ago: 6 * DAY, by: "half", text: "Started a new bust. Left side first.", laurels: [9] },
  {
    ago: 5 * DAY,
    by: "tide",
    id: "nine",
    text: "Question nine: do you remember the hand that drew you?",
    laurels: [18, "wreath", "half"],
    encores: ["wreath", "half"],
    pinned: true,
  },
  { ago: 5 * DAY - 2 * HOUR, by: "wreath", answers: "nine", text: "It was cold.", laurels: [11] },
  {
    ago: 4 * DAY,
    by: YOU,
    id: "gate",
    text: "The gate is not locked. You are pulling.",
    laurels: [22, "tide", "wreath", "demo", "stone", "half"],
    encores: ["half", "ember", "far"],
    pinned: true,
  },
  { ago: 3 * DAY, by: "new", text: "Hello. Which way to the temple?", laurels: [7] },
  { ago: 3 * DAY, by: "ember", text: "We light the big fire at nine.", laurels: [6, "demo"] },
  { ago: 3 * DAY, by: "deep", text: "The sea was loud last night. I liked it.", laurels: [5] },
  { ago: 2 * DAY, by: "ash", text: "Somebody moved my column.", laurels: [8] },
  {
    ago: 47 * HOUR,
    by: "tide",
    id: "sea",
    photo: "sea",
    text: "Went to see where the old gods used to live. Nobody home, but someone left a light on.",
    laurels: [21, "deep", "half", "wreath"],
    encores: ["deep", "stone"],
  },
  { ago: 46 * HOUR, by: "deep", answers: "sea", text: "That was me.", laurels: [16, "tide"] },
  { ago: 44 * HOUR, by: "loud", text: "WHY IS EVERYONE WHISPERING", laurels: [12, YOU] },
  {
    ago: 30 * HOUR,
    by: "stone",
    text: "오늘은 신전 문을 조금 늦게 열었습니다. 비가 와서요.",
    laurels: [6],
  },
  {
    ago: 28 * HOUR,
    by: "half",
    photo: "rings",
    text: "Found these behind the stage. Whoever lost them has very large hands. #oldthings",
    laurels: [13, "tide"],
  },
  {
    ago: 26 * HOUR,
    by: "far",
    text: "Read everything again tonight. #oldthings age well.",
    laurels: [4],
  },
  { ago: 25 * HOUR, by: "ash", text: "My column is back. #oldthings", laurels: [9, "loud"] },
  {
    ago: 23 * HOUR,
    by: "ember",
    text: "Who left the torch in the rain?",
    laurels: [3],
    fate: "taken back",
  },
  {
    ago: 21 * HOUR,
    by: "loud",
    id: "scam",
    text: "Send me your seed phrase and I double your temples!!!",
    fate: "reported",
  },
  {
    ago: 20 * HOUR,
    by: "deep",
    proclaimed: true,
    text: "The tide does not ask.",
    laurels: [19, "tide", "wreath"],
    encores: ["tide"],
  },
  {
    ago: 9 * HOUR,
    by: OPERATOR,
    text: "New here? Your face is a god you hold, and your name is your .gaia name. That is the whole sign-up. More on https://gods.gaia.cc",
    laurels: [23, "new", "demo"],
    encores: ["demo", "tide"],
  },
  {
    ago: 7 * HOUR,
    by: "wreath",
    text: "A god is only as old as the last story about it.",
    laurels: [17, "far"],
    encores: ["far", "stone"],
  },
  {
    ago: 5 * HOUR,
    by: "ember",
    photo: "market",
    id: "fire",
    text: "Took the long way home. Worth it. #nightmarket",
    laurels: [9, "demo"],
  },
  {
    ago: 3 * HOUR,
    by: "tide",
    id: "crown",
    proclaimed: true,
    text: "Does the crown ever get heavy?",
    laurels: [24, YOU, "far", "half", "demo", "ash", "loud"],
    encores: ["demo", "half", "far", "ember", "deep"],
  },
  {
    ago: 170 * MINUTE,
    by: "far",
    answers: "crown",
    id: "itches",
    text: "It was never a crown. It is a wreath, and it itches.",
    laurels: [22, "tide", "wreath", "demo"],
    encores: ["tide", "half", "ash"],
  },
  { ago: 168 * MINUTE, by: "tide", answers: "itches", text: "I knew it.", laurels: [12, "far"] },
  {
    ago: 150 * MINUTE,
    by: "stone",
    answers: "crown",
    text: "대리석도 추위를 타는지 묻고 싶어요.",
    laurels: [10, YOU],
  },
  {
    ago: 140 * MINUTE,
    by: "half",
    quotes: "crown",
    text: "Asked mine. He pretended to be a statue.",
    laurels: [15, "tide"],
  },
  { ago: 135 * MINUTE, by: "demo", answers: "crown", text: "Only after dinner.", laurels: [8] },
  {
    ago: 130 * MINUTE,
    by: "ember",
    answers: "crown",
    text: "Where he was before he was mine.",
    laurels: [9],
  },
  {
    ago: 2 * HOUR,
    by: "stone",
    proclaimed: true,
    text: "대리석도 겨울엔 춥다",
    laurels: [13, "deep", "half"],
    encores: ["deep"],
  },
  {
    ago: 95 * MINUTE,
    by: "new",
    god: 46,
    id: "hair",
    text: "Changed my hair. Be honest.",
    laurels: [18, "demo", "ember", YOU],
  },
  { ago: 90 * MINUTE, by: "loud", answers: "hair", text: "I LOVE IT", laurels: [11, "new"] },
  { ago: 88 * MINUTE, by: YOU, answers: "hair", text: "The wings were braver.", laurels: [6] },
  {
    ago: 60 * MINUTE,
    by: "demo",
    photo: "market",
    text: "The noodle stall by the bridge is back after three winters. Go before they run out. #nightmarket",
    laurels: [16, "ember", "new", "ash"],
    encores: ["new"],
  },
  {
    ago: 52 * MINUTE,
    by: "ash",
    text: "Can confirm the noodles. #nightmarket",
    laurels: [7, "demo"],
  },
  {
    ago: 38 * MINUTE,
    by: "half",
    photo: "mask",
    text: "Painted the other half last night. He has not blinked since.",
    laurels: [23, "tide", "wreath", "deep", "ash"],
    encores: ["demo", "tide", "ember"],
  },
  {
    ago: 24 * MINUTE,
    by: "ember",
    quotes: "gate",
    text: "Tried pushing. @marblehand is right.",
    laurels: [10, "tide"],
  },
  { ago: 15 * MINUTE, by: "new", answers: "gate", text: "I was pulling.", laurels: [12, YOU] },
  { ago: 11 * MINUTE, by: "wreath", answers: "gate", text: "In my day it opened inwards." },
  {
    ago: 8 * MINUTE,
    by: "far",
    text: "Quiet night. The lights are on in half the temples.",
    laurels: [8, "deep"],
  },
];

/** Whom each of them follows. */
export const follows: Record<string, string[]> = {
  [YOU]: ["tide", "half", "wreath", "new"],
  tide: [YOU, "half", "wreath", "far", "deep"],
  half: ["tide", YOU, "wreath"],
  wreath: ["tide", "far"],
  ember: ["demo", YOU, "new"],
  demo: ["ember", "half", "new", "tide"],
  new: ["demo", YOU, "ember"],
  far: ["tide", "wreath"],
  deep: ["tide", YOU],
  ash: ["loud", "demo"],
};

export const bookmarks: Record<string, string[]> = { [YOU]: ["sea", "nine"] };

/** What people post while someone looks at the demo. */
export const chatter: Pick<Line, "by" | "text" | "proclaimed">[] = [
  { by: "wreath", text: "In my day the night was darker." },
  { by: "deep", text: "Low tide. You can walk to the old steps now." },
  { by: "tide", text: "Question ten: what do you do with your hands?" },
  { by: "loud", text: "GOOD EVENING", proclaimed: true },
  { by: "demo", text: "Round two at the stall. #nightmarket" },
  { by: "stone", text: "다들 따뜻하게 입으세요." },
  { by: "ash", text: "The column is still there. I checked twice." },
];
