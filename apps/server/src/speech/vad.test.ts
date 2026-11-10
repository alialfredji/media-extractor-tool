import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { createSpeechDetector, speechSampleRate } from "./vad";

it("skips instrumental audio and locates speech over it on the source timeline", async () => {
  const vad = await createSpeechDetector();
  const signal = new AbortController().signal;
  const music = Float32Array.from({ length: speechSampleRate * 9 }, (_, i) => {
    const time = i / speechSampleRate;
    const note = [220, 261.63, 329.63, 293.66][Math.floor(time * 2) % 4];
    return (
      Math.exp(-5 * (time % 0.5)) *
      (0.03 * Math.sin(2 * Math.PI * note * time) +
        0.012 * Math.sin(4 * Math.PI * note * time))
    );
  });
  expect(await vad.detect(music, signal)).toEqual([]);

  const { samples } = vad.readWave(
    fileURLToPath(new URL("./fixtures/jfk.wav", import.meta.url)),
  );
  const start = 4 * speechSampleRate;
  for (let i = 0; i < samples.length; i++)
    music[start + i] += samples[i] * 0.22;

  const windows = await vad.detect(music, signal);
  expect(windows).toHaveLength(1);
  expect(windows[0].start / speechSampleRate).toBeGreaterThan(3.5);
  expect(windows[0].start / speechSampleRate).toBeLessThan(5);
  expect(windows[0].end / speechSampleRate).toBeGreaterThan(6);
  expect(windows[0].end / speechSampleRate).toBeLessThan(8.5);
});
