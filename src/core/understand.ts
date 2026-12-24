import { type Ask, isAsk } from "../shared/asks";

/** Whether this copy of the site can understand speech at all. Off unless it was built, or is being run, with a key to do it with. */
export const CAN_UNDERSTAND = __ADE_UNDERSTANDS__;

const TIMEOUT_MS = 8000;
/** After being turned away, it isn't worth sending anything for a while. */
const REST_MS = 60_000;
let restUntil = 0;

/** What you want him to do, or null if that isn't clear, there is no answer in time, or you are offline. Never throws. */
export function understand(wav: ArrayBuffer, stop: AbortSignal): Promise<Ask | null>;
/** `tell` is for testing: it gives the words he thought he heard too, and "failed" when there was no answer at all, and keeps trying. */
export function understand(wav: ArrayBuffer, stop: AbortSignal, tell: true): Promise<{ ask: Ask | null; heard: string } | "failed">;
export async function understand(wav: ArrayBuffer, stop: AbortSignal, tell = false): Promise<Ask | null | { ask: Ask | null; heard: string } | "failed"> {
  const failed = tell ? "failed" : null;
  if (!CAN_UNDERSTAND || (!tell && performance.now() < restUntil)) return failed;
  try {
    const response = await fetch("/api/understand", {
      method: "POST",
      headers: { "content-type": "audio/wav" },
      body: wav,
      signal: AbortSignal.any([stop, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    if (response.status === 429 || response.status === 503) restUntil = performance.now() + REST_MS;
    if (!response.ok) return failed;
    const { ask, heard } = (await response.json()) as { ask?: unknown; heard?: unknown };
    const known = isAsk(ask) ? ask : null;
    return tell ? { ask: known, heard: String(heard ?? "") } : known;
  } catch {
    return failed;
  }
}
