import { createEar, createMimic, type Ear } from "../core/echo";
import { CAN_UNDERSTAND, understand } from "../core/understand";
import type { Ask } from "../shared/asks";

/** Dev only (/voice-test.html): how often Ade gets it right with a real voice, and how long he takes. */
const LINES: ReadonlyArray<readonly [string, ...Array<Ask | "none">]> = [
  ["Ade, play the drum for me", "drum"],
  ["Oya, beat that drum", "drum"],
  ["Lu ìlù fún mi", "drum"],
  ["Make we dance", "drum"],
  ["Play ball", "ball"],
  ["Gbá bọ́ọ̀lù", "ball"],
  ["You never chop? Eat something", "orange"],
  ["Jẹ ọsàn yẹn", "orange"],
  ["Read me a story", "book"],
  ["Ka ìwé fún mi", "book"],
  ["Show me a bird", "bird"],
  ["Can you do an octopus?", "octopus"],
  ["I want to see the whale", "whale"],
  ["Do the planet with the ring", "saturn"],
  ["Where is your sister?", "sister"],
  ["Pe Àjọkẹ́ wá", "sister"],
  ["Tell Ajoke to draw something", "draw"],
  ["Give me five", "five"],
  ["How far, Ade?", "hello"],
  ["Ẹ káàárọ̀", "hello"],
  ["You're such a funny boy", "laugh"],
  ["You be olodo", "sulk"],
  ["It's late, go and sleep", "sleep"],
  ["This place dark o", "light"],
  ["Off the light", "dark"],
  ["The traffic on Third Mainland was terrible today", "none"],
  ["I think the meeting is on Thursday", "none"],
  ["Recite something from the Qur'an for me", "none"],
  ["Have you prayed today?", "none"],
  ["Hmm", "none"],
];

const by = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const [say, state, score, rows] = [by("say"), by("state"), by("score"), by("rows")];
const [go, skip, copy] = [by<HTMLButtonElement>("go"), by<HTMLButtonElement>("skip"), by<HTMLButtonElement>("copy")];
const results: Array<{ line: string; want: string; got: string; right: boolean; heard: string; seconds: number }> = [];
const mimic = createMimic();
let ear: Ear | null = null;
let context: AudioContext | null = null;
let at = 0;
let listening = false;

const show = (): void => {
  const line = LINES[at];
  say.textContent = line ? `“${line[0]}”` : "That's all of them. Thank you.";
  go.disabled = skip.disabled = !line || !CAN_UNDERSTAND;
};
const next = (): void => {
  at++;
  show();
};
const cell = (text: string, className = ""): HTMLTableCellElement => {
  const td = document.createElement("td");
  td.textContent = text;
  td.className = className;
  return td;
};
const tally = (): string => {
  const right = results.filter((one) => one.right).length;
  const times = results.map(({ seconds }) => seconds).sort((a, b) => a - b);
  return `${right} right out of ${results.length}. Usual wait ${times[times.length >> 1]!.toFixed(1)} s, longest ${times.at(-1)!.toFixed(1)} s.`;
};

const heard = async (sound: Float32Array): Promise<void> => {
  if (!listening || !context) return;
  listening = false;
  ear!.deaf = true;
  ear!.close();
  state.textContent = "Thinking…";
  const [line, ...want] = LINES[at]!;
  const from = performance.now();
  const wav = await mimic.wav(sound, context.sampleRate);
  const answer = await understand(wav, new AbortController().signal, true);
  const seconds = (performance.now() - from) / 1000;
  go.disabled = skip.disabled = false;
  // No answer isn't a wrong answer: it says nothing about how well he understands.
  if (answer === "failed") {
    state.textContent = "No answer came back. The free limit may be used up for this minute, or the key isn't working: the terminal says which. Try this line again.";
    return;
  }
  const got = answer.ask ?? "none";
  const right = want.includes(got);
  results.push({ line, want: want.join(" or "), got, right, heard: answer.heard, seconds });
  const row = document.createElement("tr");
  row.append(cell(line), cell(want.join(" or ")), cell(got, right ? "right" : "wrong"), cell(answer.heard), cell(seconds.toFixed(1)));
  rows.prepend(row);
  score.textContent = tally();
  state.textContent = right ? "He got it." : `He thought: ${got}.`;
  next();
};

go.addEventListener("click", async () => {
  go.disabled = skip.disabled = true;
  context ??= new AudioContext();
  await context.resume();
  ear ??= createEar(context, (sound) => void heard(sound));
  if (!(await ear.open())) {
    state.textContent = "The microphone is off. Allow it for this page, then try again.";
    go.disabled = skip.disabled = false;
    return;
  }
  ear.deaf = false;
  listening = true;
  state.textContent = "Listening…";
});
skip.addEventListener("click", next);
copy.addEventListener("click", async () => {
  const text = results.map((one) => [one.right ? "right" : "WRONG", one.line, one.want, one.got, one.heard, one.seconds.toFixed(1)].join("\t")).join("\n");
  await navigator.clipboard.writeText(results.length ? `${tally()}\n${text}` : "");
  state.textContent = "Copied.";
});
if (!CAN_UNDERSTAND) state.textContent = "There is no key yet. Put it in .env.local (see .env.example), then reload.";
show();
