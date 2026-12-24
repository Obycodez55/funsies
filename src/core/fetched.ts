import { fileAt } from "../shared/files";

/** Sounds fetched only when they are first wanted, and only once. */
const fetched = new Map<string, Promise<ArrayBuffer>>();
export const bring = (path: string): Promise<ArrayBuffer> => {
  let file = fetched.get(path);
  if (!file) {
    file = fetch(fileAt(path)).then((reply) => {
      if (!reply.ok) throw new Error(reply.statusText);
      return reply.arrayBuffer();
    });
    file.catch(() => fetched.delete(path));
    fetched.set(path, file);
  }
  return file;
};

/** Real rain, going round: how long it is, after a little at the front that MP3 may leave silent. */
export const RAIN = { path: "/sounds/room/rain.mp3", seconds: 24, lead: 0.12 } as const;
