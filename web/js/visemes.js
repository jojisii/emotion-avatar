// Определение формы рта (виземы А/И/У/Е/О) по спектру звука.
//
// Идея: у каждой гласной свой спектр (форманты). Делим спектр на 6 полос, считаем долю
// энергии в каждой, берём логарифм и подаём в линейный классификатор (логистическая регрессия).
// Веса получены скриптом scripts/train_visemes.py на синтезированных гласных
// (5 голосов Silero × 3 темпа + голоса Edge). Оценку качества следует повторить
// исправленным scripts/train_visemes.py: нормализация теперь обучается внутри каждого фолда.
// Ошибки в основном между А/О/У — они и выглядят похоже, поэтому на анимации это почти незаметно.

const MODEL = {
  edges: [150, 400, 700, 1100, 1800, 3000, 5500],
  classes: ["A", "I", "U", "E", "O"],
  mu: [-0.2146, -0.9919, -1.6886, -2.3486, -2.462, -2.5229],
  sd: [0.2443, 0.5962, 0.8327, 0.7187, 0.558, 0.4904],
  w: [
    [-1.164, -0.805, 2.224, 3.347, -1.215, 0.154],
    [1.396, -0.59, -6.15, -1.998, 3.165, 1.239],
    [0.832, 0.388, 1.294, -1.656, -2.106, -0.418],
    [0.084, 0.807, -0.692, -0.08, 3.203, -0.797],
    [-1.148, 0.2, 3.324, 0.387, -3.048, -0.177],
  ],
  b: [1.972, -6.498, 0.383, 2.606, 1.538],
};

export class VisemeClassifier {
  constructor() {
    this.current = "A";
    this.candidate = "A";
    this.candidateFrames = 0;
  }

  // freqDb — результат analyser.getFloatFrequencyData (дБ), sampleRate — частота дискретизации контекста
  raw(freqDb, sampleRate) {
    const bins = freqDb.length;
    const binHz = sampleRate / 2 / bins;
    const energy = new Array(6).fill(0);
    for (let band = 0; band < 6; band += 1) {
      const from = Math.max(1, Math.floor(MODEL.edges[band] / binHz));
      const to = Math.min(bins, Math.floor(MODEL.edges[band + 1] / binHz));
      let sum = 0;
      for (let i = from; i < to; i += 1) {
        const db = freqDb[i];
        sum += Number.isFinite(db) ? Math.pow(10, db / 10) : 0;
      }
      energy[band] = sum;
    }
    const total = energy.reduce((a, b) => a + b, 0) + 1e-20;
    const z = energy.map((e, i) => (Math.log10(e / total + 1e-3) - MODEL.mu[i]) / MODEL.sd[i]);

    let best = 0;
    let bestScore = -Infinity;
    MODEL.w.forEach((row, k) => {
      let score = MODEL.b[k];
      for (let i = 0; i < 6; i += 1) {
        score += row[i] * z[i];
      }
      if (score > bestScore) {
        bestScore = score;
        best = k;
      }
    });

    // шипящие и свистящие (с, ш, ф): почти вся энергия выше 3 кГц — рот почти закрыт, зубы видны
    const highShare = energy[5] / total;
    return highShare > 0.5 ? "I" : MODEL.classes[best];
  }

  // гистерезис: новая форма принимается, только если продержалась 2 кадра подряд (≈ 33 мс)
  update(freqDb, sampleRate) {
    const shape = this.raw(freqDb, sampleRate);
    if (shape === this.current) {
      this.candidate = shape;
      this.candidateFrames = 0;
      return this.current;
    }
    if (shape === this.candidate) {
      this.candidateFrames += 1;
    } else {
      this.candidate = shape;
      this.candidateFrames = 1;
    }
    if (this.candidateFrames >= 2) {
      this.current = shape;
      this.candidateFrames = 0;
    }
    return this.current;
  }
}
