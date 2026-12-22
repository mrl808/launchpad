/// <reference types="@types/audioworklet" />
import { Engine } from './dsp';
import type { EngineIn } from './protocol';

class LaunchpadEngine extends AudioWorkletProcessor {
  private engine = new Engine(sampleRate, (m) => this.port.postMessage(m));
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<EngineIn>) => this.engine.post(e.data);
  }
  process(_in: Float32Array[][], out: Float32Array[][]): boolean {
    this.engine.process(out[0][0], out[0][1] ?? new Float32Array(out[0][0].length));
    return true;
  }
}
registerProcessor('launchpad-engine', LaunchpadEngine);
