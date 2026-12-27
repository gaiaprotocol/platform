/*
 * The people of the demo and what they say. All of it is made up. Only the gods are real: they
 * are ours, and api.gaia.cc says what they look like.
 */

export interface Character {
  /** Their session, and what they are called in here. */
  key: string;
  /** Their .gaia name, if they have one. */
  name?: string;
  /** Their gods. The first one is their face. */
  gods: number[];
  /** Has Valhalla in front of them when the demo begins. */
  here?: true;
}

/** Whoever looks at the demo is this one. */
export const YOU = "you";
/** An account of Gaia itself, which does not get what others write (see api.jsonc). */
export const OPERATOR = "operator";

export const people: Character[] = [
  { key: OPERATOR, gods: [45] },
  { key: YOU, name: "aurumvale", gods: [110, 111, 0] },
  { key: "demo", name: "demo", gods: [47], here: true },
  { key: "newcomer", name: "newcomer", gods: [46], here: true },
  { key: "water", gods: [48], here: true },
  { key: "stone", gods: [112], here: true },
  { key: "horns", gods: [127], here: true },
  { key: "ember", name: "emberfall", gods: [121, 123], here: true },
  { key: "tide", name: "tideborn", gods: [113], here: true },
  { key: "marble", name: "marblehand", gods: [115], here: true },
  { key: "far", gods: [720] },
  { key: "friend", gods: [44] },
  { key: "stranger", name: "ashenbrow", gods: [129] },
];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export interface Line {
  /** How long ago, in milliseconds. */
  ago: number;
  /** The hall, the name of a group, or the one it is for. */
  to: string;
  from: string;
  text?: string;
  god?: number;
  photo?: true;
  /** A word from the message that it answers. */
  answers?: string;
  reactions?: Record<string, string>;
  /** What became of it. */
  fate?: "taken back" | "reported";
}

export const GREAT_HALL = "Great Hall";
export const FIRE_CIRCLE = "Fire Circle";
export const circle = ["horns", YOU, "demo", "newcomer", "ember"];

const yesterday = 25 * HOUR;

export const talk: Line[] = [
  { ago: yesterday, to: GREAT_HALL, from: "horns", text: "Good evening, everyone." },
  {
    ago: yesterday - 1 * MINUTE,
    to: GREAT_HALL,
    from: "demo",
    text: "Evening! The fire is lit and there are seats left.",
  },
  {
    ago: yesterday - 6 * MINUTE,
    to: GREAT_HALL,
    from: "marble",
    text: "I gave mine a new look tonight. What do you think?",
  },
  {
    ago: yesterday - 6 * MINUTE,
    to: GREAT_HALL,
    from: "marble",
    god: 115,
    reactions: { demo: "😍", ember: "😍", tide: "🔥", [YOU]: "😍" },
  },
  {
    ago: yesterday - 8 * MINUTE,
    to: GREAT_HALL,
    from: "ember",
    text: "She is beautiful. Where do you change that?",
    answers: "new look",
  },
  {
    ago: yesterday - 9 * MINUTE,
    to: GREAT_HALL,
    from: "marble",
    text: "On https://gods.gaia.cc. You can try everything on before you save it.",
  },
  { ago: yesterday - 11 * MINUTE, to: GREAT_HALL, from: "tide", text: "😍🔥" },
  {
    ago: yesterday - 12 * MINUTE,
    to: GREAT_HALL,
    from: YOU,
    text: "That looks great. The wings were a good choice.",
    reactions: { marble: "❤️" },
  },
  {
    ago: yesterday - 30 * MINUTE,
    to: GREAT_HALL,
    from: "far",
    text: "Wrong chat, sorry.",
    fate: "taken back",
  },
  {
    ago: yesterday - 50 * MINUTE,
    to: GREAT_HALL,
    from: "stranger",
    text: "Send me your seed phrase and I will double your tokens!",
    fate: "reported",
  },
  {
    ago: yesterday - 52 * MINUTE,
    to: GREAT_HALL,
    from: "demo",
    text: "Nobody here will ever need that from you. Report such messages, and they are gone.",
    reactions: { [YOU]: "👏", marble: "👍", water: "👍" },
  },
  { ago: yesterday - 90 * MINUTE, to: "friend", from: YOU, text: "Safe travels, friend." },
  { ago: yesterday - 95 * MINUTE, to: YOU, from: "far", text: "I found your statue in Rome!" },
  { ago: yesterday - 95 * MINUTE, to: YOU, from: "far", photo: true },

  { ago: 170 * MINUTE, to: FIRE_CIRCLE, from: "horns", text: "Fire gods, this one is ours." },
  { ago: 168 * MINUTE, to: FIRE_CIRCLE, from: "ember", text: "Finally some warmth." },
  { ago: 120 * MINUTE, to: "water", from: YOU, text: "Good morning!" },
  {
    ago: 75 * MINUTE,
    to: GREAT_HALL,
    from: "newcomer",
    text: "Hello, everyone. I just got my first god.",
  },
  {
    ago: 75 * MINUTE,
    to: GREAT_HALL,
    from: "newcomer",
    god: 46,
    reactions: { [YOU]: "🔥", demo: "🔥", ember: "🔥", horns: "🔥", tide: "👏", stone: "👏" },
  },
  { ago: 74 * MINUTE, to: GREAT_HALL, from: "demo", text: "Welcome! He looks fierce." },
  {
    ago: 73 * MINUTE,
    to: GREAT_HALL,
    from: YOU,
    text: "Welcome to the hall. The gold light suits him.",
  },
  {
    ago: 72 * MINUTE,
    to: GREAT_HALL,
    from: "stone",
    text: "There is a seat next to mine.",
    answers: "my first god",
  },
  { ago: 60 * MINUTE, to: YOU, from: "stone", text: "Did you see who came in?" },
  { ago: 59 * MINUTE, to: "stone", from: YOU, text: "I did! We should invite him to the circle." },
  { ago: 40 * MINUTE, to: YOU, from: "demo", text: "Are you coming tonight?" },
  { ago: 38 * MINUTE, to: "demo", from: YOU, text: "Of course. She has new wings." },
  { ago: 38 * MINUTE, to: "demo", from: YOU, god: 110, reactions: { demo: "😍" } },
  {
    ago: 33 * MINUTE,
    to: FIRE_CIRCLE,
    from: "horns",
    text: "The new cloak suits yours.",
    answers: "warmth",
  },
  { ago: 30 * MINUTE, to: YOU, from: "demo", text: "Beautiful!" },
  { ago: 29 * MINUTE, to: YOU, from: "demo", text: "See you at nine." },
  {
    ago: 20 * MINUTE,
    to: YOU,
    from: "stranger",
    text: "Hi! Are you the one with the laurel wreath?",
  },
  {
    ago: 12 * MINUTE,
    to: GREAT_HALL,
    from: "tide",
    text: "Does anyone else keep this open all day?",
  },
  { ago: 11 * MINUTE, to: GREAT_HALL, from: "water", text: "Guilty." },
  {
    ago: 4 * MINUTE,
    to: GREAT_HALL,
    from: "newcomer",
    text: "Thank you all for the welcome!",
    reactions: { demo: "❤️", stone: "❤️" },
  },
];

/** Up to which message of a room someone has read, as a word from it. The rest is new to them. */
export const readByYou = [
  { room: GREAT_HALL, word: "suits him" },
  { room: FIRE_CIRCLE, word: "warmth" },
  { room: "demo", word: "new wings" },
];

/** What people answer, in turn. */
export const answers = [
  "Good point.",
  "Ha! I thought the same.",
  "Tell me more.",
  "I will think about it over some mead.",
  "Yes, let's do that.",
  "🔥",
];

/** What people say when nobody else does. */
export const chatter = [
  ["ember", "The hall is lovely at this hour."],
  ["marble", "I keep changing her hair and always go back to the first one."],
  ["horns", "Mine has horns. Hair was never a question."],
  ["tide", "😂"],
  ["water", "Is anyone from Seoul here?"],
  ["demo", "A few of us. It is late there now."],
  ["stone", "Good night to them, then."],
] as const;
