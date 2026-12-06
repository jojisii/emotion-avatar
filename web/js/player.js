import { VisemeClassifier } from "./visemes.js";

export class SpeechPlayer {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.context = null;
    this.analyser = null;
    this.data = null;
    this.audio = null;
    this.source = null;
    this.raf = null;
    this.smooth = 0;
    this.currentUrl = null;
    this.fallbackDuration = 0;
    this.freq = null;
    this.visemes = new VisemeClassifier();
  }

  ensureContext() {
    if (this.context) {
      return;
    }
    const Context = window.AudioContext || window.webkitAudioContext;
    this.context = new Context();
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.35;
    this.analyser.connect(this.context.destination);
    this.data = new Uint8Array(this.analyser.fftSize);
    this.freq = new Float32Array(this.analyser.frequencyBinCount);
  }

  async play(url, durationHint = 0, signal) {
    this.stop();
    this.ensureContext();
    if (this.context.state === "suspended") {
      await this.context.resume();
    }
    if (signal?.aborted) return;

    this.currentUrl = url;
    this.fallbackDuration = durationHint || 0;

    const audio = new Audio();
    audio.crossOrigin = "anonymous";
    audio.preload = "auto";
    audio.src = url;
    this.audio = audio;

    this.source = this.context.createMediaElementSource(audio);
    this.source.connect(this.analyser);

    audio.addEventListener("play", () => {
      if (this.audio !== audio) return;
      this.callbacks.onState?.(true);
      this.startLoop();
    });
    audio.addEventListener("pause", () => {
      if (this.audio !== audio) return;
      this.callbacks.onState?.(false);
      this.stopLoop();
      this.callbacks.onAmplitude?.(0);
    });
    audio.addEventListener("timeupdate", () => {
      if (this.audio !== audio) return;
      this.callbacks.onProgress?.(audio.currentTime || 0, this.duration());
    });
    audio.addEventListener("loadedmetadata", () => {
      if (this.audio !== audio) return;
      this.callbacks.onProgress?.(0, this.duration());
    });
    audio.addEventListener("ended", () => {
      if (this.audio !== audio) return;
      this.callbacks.onState?.(false);
      this.stopLoop();
      this.callbacks.onAmplitude?.(0);
      this.callbacks.onProgress?.(this.duration(), this.duration());
      this.callbacks.onEnded?.();
    });

    await audio.play();
    if (this.audio === audio && !signal?.aborted) this.callbacks.onProgress?.(0, this.duration());
  }

  duration() {
    if (this.audio && Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
      return this.audio.duration;
    }
    return this.fallbackDuration;
  }

  get isPlaying() {
    return Boolean(this.audio && !this.audio.paused && !this.audio.ended);
  }

  get hasAudio() {
    return Boolean(this.audio);
  }

  async toggle() {
    if (!this.audio) {
      return;
    }
    if (this.isPlaying) {
      this.audio.pause();
      return;
    }
    if (this.audio.ended) {
      this.audio.currentTime = 0;
    }
    if (this.context?.state === "suspended") {
      await this.context.resume();
    }
    await this.audio.play();
  }

  seek(ratio) {
    if (!this.audio) {
      return;
    }
    const duration = this.duration();
    if (duration > 0) {
      this.audio.currentTime = Math.max(0, Math.min(1, ratio)) * duration;
      this.callbacks.onProgress?.(this.audio.currentTime, duration);
    }
  }

  startLoop() {
    this.stopLoop();
    const loop = () => {
      if (!this.analyser) {
        return;
      }
      this.analyser.getByteTimeDomainData(this.data);
      let sum = 0;
      for (let i = 0; i < this.data.length; i += 1) {
        const value = (this.data[i] - 128) / 128;
        sum += value * value;
      }
      const rms = Math.sqrt(sum / this.data.length);
      const open = Math.max(0, Math.min(1, (rms - 0.012) * 7.5));
      this.smooth = this.smooth + (open - this.smooth) * 0.45;
      // форма рта определяется только пока звучит голос: в паузах и шумах она не меняется
      if (rms > 0.02) {
        this.analyser.getFloatFrequencyData(this.freq);
        this.callbacks.onViseme?.(this.visemes.update(this.freq, this.context.sampleRate));
      }
      this.callbacks.onAmplitude?.(this.smooth);
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  stopLoop() {
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = null;
    }
    this.smooth = 0;
  }

  stop() {
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch (error) {
        // источник уже мог быть отключён
      }
      this.source = null;
    }
    this.stopLoop();
    this.audio = null;
    this.callbacks.onState?.(false);
    this.callbacks.onAmplitude?.(0);
  }

  replay() {
    if (!this.currentUrl) {
      return null;
    }
    return this.play(this.currentUrl, this.fallbackDuration);
  }
}
