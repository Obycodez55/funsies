import { IS_TOUCH } from "../shared/device";

export interface WindMix {
  /** Air tearing past, 0 to 1. */
  rush: number;
  /** How deep in cloud: everything goes dull and close. */
  muffle: number;
  /** Water, once you are down among it. */
  sea: number;
}

/** The fall: air that builds to a roar, closes in with the cloud, then drops away to quiet water. */
export const createWindEngine = (context: BaseAudioContext) => {
  const seconds = 5;
  const buffer = context.createBuffer(2, context.sampleRate * seconds, context.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const out = context.createDynamicsCompressor();
  out.threshold.value = -10;
  out.ratio.value = 10;
  out.connect(context.destination);
  const hood = context.createBiquadFilter();
  hood.type = "lowpass";
  hood.frequency.value = 9000;
  hood.connect(out);

  const sources: AudioBufferSourceNode[] = [];
  const layer = (type: BiquadFilterType, frequency: number, q: number, speed: number, to: AudioNode) => {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = speed;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const level = context.createGain();
    level.gain.value = 0;
    source.connect(filter).connect(level).connect(to);
    source.start(0, Math.random() * seconds);
    sources.push(source);
    return { filter, level };
  };
  const roar = layer("lowpass", 160, 0.8, 0.5, hood);
  const body = layer("bandpass", 420, 0.7, 0.9, hood);
  const whistle = layer("bandpass", 1500, 7, 1, hood);
  const water = layer("bandpass", 520, 0.5, 0.7, out);
  const foam = layer("highpass", 2600, 0.4, 1, out);
  let time = 0;

  return {
    update(dt: number, { rush, muffle, sea }: WindMix): void {
      time += dt;
      const now = context.currentTime;
      const to = (param: AudioParam, value: number, tau = 0.08): void => {
        param.setTargetAtTime(value, now, tau);
      };
      // Gusts, so it buffets rather than hisses.
      const gust = 0.78 + 0.22 * Math.sin(time * 7.3 + 2 * Math.sin(time * 2.9)) * Math.sin(time * 3.1);
      const loud = IS_TOUCH ? 1.5 : 1;
      to(roar.level.gain, rush * rush * 1.5 * gust * loud);
      to(roar.filter.frequency, 120 + 260 * rush);
      to(body.level.gain, rush * rush * 0.85 * gust * loud);
      to(body.filter.frequency, 260 + 760 * rush * gust);
      to(whistle.level.gain, rush * rush * rush * 0.20 * (1 - muffle));
      to(whistle.filter.frequency, 900 + 1100 * rush + 160 * Math.sin(time * 1.7));
      to(hood.frequency, 9000 * Math.pow(0.075, muffle), 0.12);
      // Slow swells, each a little different.
      const swell = Math.pow(0.5 + 0.5 * Math.sin(time * 0.72 + Math.sin(time * 0.23)), 2);
      to(water.level.gain, sea * (0.035 + 0.075 * swell) * loud, 0.4);
      to(foam.level.gain, sea * (0.003 + 0.016 * swell * swell) * loud, 0.4);
    },
    dispose(): void {
      for (const source of sources) source.stop();
      out.disconnect();
    },
  };
};
