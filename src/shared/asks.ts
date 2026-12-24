/** Everything Ade can do because you asked, and what counts as asking for it. Nothing outside this list ever reaches him. */
export const ASKS = {
  drum: "play or beat the drum, make music, sing, dance",
  ball: "play or kick the ball, play football",
  orange: "eat, eat the orange, he must be hungry",
  book: "read the story book, tell a story",
  bird: "make the shadow of a bird, or any animal with no shadow of its own here",
  octopus: "make the shadow of an octopus or jellyfish",
  whale: "make the shadow of a whale or a big fish",
  saturn: "make the shadow of a planet, talk of space, stars or Saturn",
  sister: "call Ajoke, his little sister, or ask where she is",
  draw: "have Ajoke draw something new, or show the one she is doing",
  five: "high five, shake hands, well done",
  hello: "a greeting or a goodbye, in any language, or asking his name or how he is",
  laugh: "a joke, something silly, tickling, praise or love for him",
  sulk: "an insult, or being told off",
  sleep: "go to sleep, he looks tired, good night",
  light: "light the lantern, it is too dark",
  dark: "put the lantern out, turn off the light",
  goat: "anything about a goat, or who ate or tore the drawing",
  danfo: "anything about a danfo, a bus, a horn or driving",
  nepa: "cheer, hooray, the light or electricity is back, up NEPA, or ask when it will be back",
  missing: "ask what is missing or lost, about the planets he made, the empty string, Jupiter, or what is in the sea",
  secret: "ask what to do now, what else there is to see or find, where the secrets are, or about the drawings on the wall",
} as const;
export type Ask = keyof typeof ASKS;

export const isAsk = (one: unknown): one is Ask => typeof one === "string" && Object.hasOwn(ASKS, one);
