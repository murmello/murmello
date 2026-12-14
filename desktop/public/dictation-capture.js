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
