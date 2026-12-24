import { make, type VoiceReply, type VoiceRequest } from "./voices";

self.onmessage = ({ data }: MessageEvent<VoiceRequest>): void => {
  const made = make(data);
  const reply: VoiceReply = { id: data.id, made };
  const moved = made instanceof ArrayBuffer ? [made] : "samples" in made ? [made.samples.buffer] : [];
  self.postMessage(reply, { transfer: moved });
};
