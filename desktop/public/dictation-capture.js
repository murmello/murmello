// The microphone's sound for dictation, taken on the audio thread (`src/lib/dictation.ts` loads this as an audio
// worklet, which is a file of its own by the page's content policy): the samples as they come, as 16-bit ones, handed
// to the page a twentieth of a second at a time. A message from the page asks for what is left at the end: it is
// handed over, then `null` says nothing more comes.

/* global AudioWorkletProcessor, registerProcessor, sampleRate */

class DictationCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.piece = new Int16Array(Math.round(sampleRate / 20));
    this.filled = 0;
    this.port.onmessage = () => {
      this.hand();
      this.port.postMessage(null);
    };
  }

  hand() {
    if (!this.filled) return;
    const samples = this.piece.slice(0, this.filled);
    this.filled = 0;
    this.port.postMessage(samples.buffer, [samples.buffer]);
  }

  process(inputs) {
    const sound = inputs[0]?.[0];
    if (!sound) return true;
    for (const sample of sound) {
      this.piece[this.filled] = Math.max(-1, Math.min(1, sample)) * 32767;
      this.filled += 1;
      if (this.filled === this.piece.length) this.hand();
    }
    return true;
  }
}

registerProcessor('dictation-capture', DictationCapture);
