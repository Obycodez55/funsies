import { createEar, type Ear } from "../core/echo";
import { createRoomVoice } from "../core/room-sound";
import { chipmunk } from "../core/voices";

/** Dev only (/voice-sound.html): your own voice at several heights, through the same room as Ade's, to choose from by ear. */
const HEIGHTS = [
  ["1. Lower", 1.4],
  ["2. Ade", 1.6],
  ["3. Higher", 1.8],
  ["4. Ajoke", 2],
] as const;

const by = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const [go, state, heights] = [by<HTMLButtonElement>("go"), by("state"), by("heights")];
let context: AudioContext | null = null;
let room: ReturnType<typeof createRoomVoice> | null = null;
let ear: Ear | null = null;
let said: Float32Array | null = null;

const play = (up: number): void => {
  if (!said || !context || !room) return;
  room.hush();
  room.speak(chipmunk(said, context.sampleRate, "ade", null, up));
};
const buttons = HEIGHTS.map(([name, up]) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = name;
  button.disabled = true;
  button.addEventListener("click", () => play(up));
  heights.append(button);
  return button;
});
const heard = (sound: Float32Array): void => {
  ear!.deaf = true;
  ear!.close();
  said = sound;
  go.disabled = false;
  for (const button of buttons) button.disabled = false;
  state.textContent = "Now try each height.";
  play(HEIGHTS[1][1]);
};
go.addEventListener("click", async () => {
  go.disabled = true;
  context ??= new AudioContext();
  await context.resume();
  room ??= createRoomVoice(context);
  room.hush();
  ear ??= createEar(context, heard);
  if (await ear.open()) {
    ear.deaf = false;
    state.textContent = "Listening…";
    return;
  }
  state.textContent = "The microphone is off. Allow it for this page, then try again.";
  go.disabled = false;
});
