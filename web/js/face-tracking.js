const NEUTRAL = "no_emotion";
const CALIBRATION_MS = 600;
const MAX_FRAME_GAP_MS = 550;
const RECOVERY_MS = 1500;
const SAMPLE_DELAY_MS = 400;
const SAMPLE_WINDOW_MS = 900;
const SHAPE_PAIRS = [[33, 133], [263, 362], [133, 362], [129, 358], [168, 1], [1, 33], [1, 263]];

const FEATURE_SCALES = {
  innerBrow: 0.19, outerBrow: 0.16, browDown: 0.20, browLift: 0.027,
  browCompression: 0.033, medialBrowDrop: 0.022,
  eyesWide: 0.16, eyeOpening: 0.022, eyeTightening: 0.022, squint: 0.16,
  smile: 0.22, frown: 0.14, press: 0.14, mouthCorner: 0.034, mouthWidth: 0.036,
};
const EXPRESSION_CUES = {
  sadness: ["innerBrow", "outerBrow", "browDown", "frown", "mouthCorner"],
  anger: ["innerBrow", "browDown", "browLift", "browCompression", "medialBrowDrop", "squint", "eyeTightening", "press"],
};

function describeFace(points, aspect) {
  const left = points[33];
  const right = points[263];
  const nose = points[1];
  if (!left || !right || !nose) return null;

  const dx = (right.x - left.x) * aspect;
  const dy = right.y - left.y;
  const depth = (p) => p.z ?? 0;
  const dz = (depth(right) - depth(left)) * aspect;
  const projection = Math.hypot(dx, dy);
  const scale = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(scale) || projection < 0.001) return null;
  const x = (left.x + right.x) / 2;
  const y = (left.y + right.y) / 2;
  const z = (depth(left) + depth(right)) / 2;
  const horizontal = (p) =>
    ((p.x - x) * aspect * dx + (p.y - y) * dy + (depth(p) - z) * aspect * dz) / scale ** 2;
  const vertical = (p) => ((p.y - y) * dx - (p.x - x) * aspect * dy) / (scale * projection);
  // Distances in depth as well as on screen change less when the head turns.
  const shape = SHAPE_PAIRS.map(([first, second]) => {
    const a = points[first];
    const b = points[second];
    return Math.hypot((a.x - b.x) * aspect, a.y - b.y, (depth(a) - depth(b)) * aspect) / scale;
  });

  return {
    x: x * aspect,
    y,
    scale,
    centered: Math.abs(x - 0.5) <= 0.18 && Math.abs(y - 0.5) <= 0.25 && scale / aspect >= 0.09,
    shape,
    vertical,
    horizontal,
    points,
  };
}

function sameTrack(previous, next, maxShift = 0.55) {
  const shift = Math.hypot(next.x - previous.x, next.y - previous.y) / previous.scale;
  const resize = next.scale / previous.scale;
  return shift < maxShift && resize > 0.68 && resize < 1.47;
}

function similarShape(reference, next, tolerance = 0.08) {
  const difference = reference.shape.map((value, i) => value - next.shape[i]);
  return Math.hypot(...difference) / Math.sqrt(difference.length) < tolerance &&
    Math.max(...difference.map(Math.abs)) < tolerance * 2.4;
}

function overlappingFaces(first, second) {
  const width = Math.max(first.scale, second.scale);
  return Math.abs(first.x - second.x) < width * 0.96 && Math.abs(first.y - second.y) < width * 1.15;
}

function expressionMeasures({ points, vertical, horizontal }) {
  const height = (index) => vertical(points[index]);
  return {
    mouthWidth: horizontal(points[291]) - horizontal(points[61]),
    mouthCornerHeight: height(13) - (height(61) + height(291)) / 2,
    mouthOpening: height(14) - height(13),
    leftEyeOpening: height(145) - height(159),
    rightEyeOpening: height(374) - height(386),
    leftBrowHeight: (height(33) + height(133)) / 2 - height(105),
    rightBrowHeight: (height(263) + height(362)) / 2 - height(334),
    innerBrowDistance: Math.abs(horizontal(points[336]) - horizontal(points[107])),
    leftMedialBrow: height(133) - height(107),
    rightMedialBrow: height(362) - height(336),
  };
}

function readFeatures(face, categories) {
  if (!categories?.length) return null;
  const features = expressionMeasures(face);
  for (const { categoryName, score } of categories) {
    if (Number.isFinite(score)) features[categoryName] = score;
  }
  return features;
}

function expressionSignals(features, baseline) {
  const change = (key) => (features[key] ?? 0) - (baseline[key] ?? 0);
  const both = (key) => Math.min(change(`${key}Left`), change(`${key}Right`));
  return {
    innerBrow: change("browInnerUp"),
    outerBrow: both("browOuterUp"),
    browDown: both("browDown"),
    browLift: Math.min(change("leftBrowHeight"), change("rightBrowHeight")),
    browCompression: -change("innerBrowDistance"),
    medialBrowDrop: Math.min(-change("leftMedialBrow"), -change("rightMedialBrow")),
    eyesWide: both("eyeWide"),
    eyeOpening: Math.min(change("leftEyeOpening"), change("rightEyeOpening")),
    eyeTightening: Math.min(-change("leftEyeOpening"), -change("rightEyeOpening")),
    squint: both("eyeSquint"),
    smile: both("mouthSmile"),
    frown: both("mouthFrown"),
    press: both("mouthPress"),
    mouthCorner: change("mouthCornerHeight"),
    mouthWidth: change("mouthWidth"),
    mouthOpening: change("mouthOpening"),
    jawOpen: change("jawOpen"),
  };
}

function automaticExpression(signals) {
  const { innerBrow, outerBrow, browDown, browLift, eyesWide, eyeOpening,
    browCompression, medialBrowDrop, eyeTightening, squint, smile, frown, press,
    mouthCorner, mouthWidth, mouthOpening, jawOpen } = signals;
  const eyesOpen = eyesWide > 0.1 || eyeOpening > 0.016;
  const eyebrowsUp = outerBrow > 0.12 || browLift > 0.024 || innerBrow > 0.24;
  const jawDown = jawOpen > 0.23 || mouthOpening > 0.055;

  const furrow = browCompression > 0.026 && medialBrowDrop > 0.013;
  if (!furrow && browDown < 0.18 && eyesOpen && eyebrowsUp) return "surprise";

  // Use several cues before choosing a face. Speech by itself also changes the mouth.
  const downturned = mouthCorner < -0.022 || frown > 0.19;
  const sadBrow = innerBrow > 0.08 && innerBrow > outerBrow + 0.045;
  if (!furrow && downturned && sadBrow && !eyesOpen && (!jawDown || browLift < 0.012)) return "sadness";

  const tense = squint > 0.065 || press > 0.085 || eyeTightening > 0.012;
  const knittedBrow = browDown > 0.12 || (browDown > 0.065 && browLift < -0.021);
  const pronouncedFurrow = browCompression > 0.04 && medialBrowDrop > 0.018;
  if ((furrow && (pronouncedFurrow || tense)) ||
      (innerBrow < 0.16 && (browDown > 0.28 || (knittedBrow && tense)))) return "anger";

  const smileShape = mouthCorner > 0.014 && mouthWidth > 0.014;
  if (smile > 0.16 && (smileShape || (smile > 0.32 && mouthCorner >= 0)) && frown < 0.12) return "joy";
  return NEUTRAL;
}

function expressionVector(signals) {
  return Object.entries(FEATURE_SCALES).map(([name, scale]) =>
    Math.max(-3, Math.min(3, signals[name] / scale))
  );
}

function alignment(left, right) {
  const dot = left.reduce((sum, value, index) => sum + value * right[index], 0);
  return dot / (Math.hypot(...left) * Math.hypot(...right) || 1);
}

function expressionCues(vector, emotion) {
  const cues = EXPRESSION_CUES[emotion];
  return cues ? Object.keys(FEATURE_SCALES).flatMap((key, index) => cues.includes(key) ? [vector[index]] : []) : vector;
}

function personalizedExpression(vector, examples) {
  const matches = [...examples].flatMap(([emotion, example]) => {
    const current = expressionCues(vector, emotion);
    const template = expressionCues(example, emotion);
    const similarity = alignment(current, template);
    return Math.hypot(...current) >= Math.max(0.75, Math.hypot(...template) * 0.38)
      ? [{ emotion, similarity }] : [];
  }).sort((left, right) => right.similarity - left.similarity);
  const [best, second] = matches;
  if (!best || best.similarity < 0.80) return null;
  return second && best.similarity - second.similarity < 0.12 ? NEUTRAL : best.emotion;
}

export class PresenterTracker {
  constructor() {
    this.state = "idle";
    this.emotion = NEUTRAL;
    this.examples = new Map();
    this.exampleSample = null;
    this.exampleResult = null;
  }

  arm({ resetExamples = false } = {}) {
    if (resetExamples) {
      this.examples.clear();
      this.calibratedPresenter = null;
    }
    this.state = "calibrating";
    this.emotion = NEUTRAL;
    this.reference = null;
    this.previous = null;
    this.calibration = [];
    this.recoveryCandidate = null;
    this.bystanders = [];
    this.exampleSample = this.exampleResult = null;
  }

  lose() {
    this.state = "lost";
    this.emotion = NEUTRAL;
    this.reference = null;
    this.previous = null;
    this.calibration = [];
    this.recoveryCandidate = null;
    this.bystanders = [];
    this.exampleSample = this.exampleResult = null;
    return this.state;
  }

  pause() {
    this.state = "recovering";
    this.emotion = this.pendingEmotion = NEUTRAL;
    this.recoveryCandidate = null;
    this.exampleSample = this.exampleResult = null;
    return this.state;
  }

  startExample(emotion, now) {
    if (this.state !== "tracking" || this.exampleSample) return false;
    this.exampleResult = null;
    this.exampleSample = { emotion, start: now + SAMPLE_DELAY_MS, vectors: [] };
    return true;
  }

  captureExample(vector, now) {
    const sample = this.exampleSample;
    if (vector && now >= sample.start && now < sample.start + SAMPLE_WINDOW_MS) {
      sample.vectors.push(vector);
    }
    if (now < sample.start + SAMPLE_WINDOW_MS) return;

    const { emotion, vectors } = sample;
    this.exampleSample = null;
    const average = vectors[0]?.map((_, index) =>
      vectors.reduce((sum, row) => sum + row[index], 0) / vectors.length
    );
    const cues = average && expressionCues(average, emotion);
    const strong = vectors.length >= 4 && Math.hypot(...cues) >= 0.9;
    const stable = strong && vectors.filter((vector) =>
      alignment(expressionCues(vector, emotion), cues) >= 0.8
    ).length >= vectors.length * 0.7;
    if (!stable) {
      this.exampleResult = { emotion, outcome: "weak" };
    } else if ([...this.examples].some(([name, example]) => name !== emotion && alignment(average, example) > 0.90)) {
      this.exampleResult = { emotion, outcome: "similar" };
    } else {
      this.examples.set(emotion, average);
      this.exampleResult = { emotion, outcome: "saved" };
    }
  }

  checkFrameGap(now) {
    if (!this.previous || now - this.lastFrame <= MAX_FRAME_GAP_MS) return;
    if (this.state === "calibrating" || now - this.lastFrame > RECOVERY_MS || this.bystanders.length) {
      this.lose();
    } else if (this.state === "tracking") {
      this.pause();
    }
  }

  recover(faces, frameCount, now) {
    if (now - this.lastFrame > RECOVERY_MS || frameCount > 1 || faces.length !== frameCount) return this.lose();
    const [face] = faces;
    if (!face) return this.pause();
    if (!sameTrack(this.previous, face, 0.72)) return this.lose();
    if (!similarShape(this.previous, face, 0.063) || !similarShape(this.reference, face)) {
      return this.pause();
    }
    if (this.recoveryCandidate && sameTrack(this.recoveryCandidate, face) &&
        similarShape(this.recoveryCandidate, face, 0.055)) {
      this.previous = face;
      this.lastFrame = now;
      this.recoveryCandidate = null;
      this.state = "tracking";
    } else {
      this.recoveryCandidate = face;
    }
    return this.state;
  }

  update(landmarks, aspect, now, readBlendshapes) {
    this.checkFrameGap(now);
    if (this.state === "idle" || this.state === "lost") return this.state;
    const faces = landmarks.map((points) => describeFace(points, aspect)).filter(Boolean);
    if (this.state === "recovering") return this.recover(faces, landmarks.length, now);

    if (this.state === "calibrating") {
      const face = faces.length === 1 && landmarks.length === 1 && faces[0].centered ? faces[0] : null;
      if (!this.previous) {
        if (!face) return this.state;
        if (this.examples.size && this.calibratedPresenter &&
            !similarShape(this.calibratedPresenter, face)) return this.state;
        this.reference = face;
        this.calibrationStart = now;
      } else if (!face || !sameTrack(this.previous, face) || !similarShape(this.reference, face)) {
        return this.lose();
      }
      this.lastFrame = now;
      this.previous = face;
      const features = readFeatures(face, readBlendshapes(face.points));
      if (features) this.calibration.push(features);
      if (this.calibration.length >= 5 && now - this.calibrationStart >= CALIBRATION_MS) {
        this.baseline = Object.fromEntries(
          Object.keys(this.calibration[0]).map((key) => [
            key, this.calibration.reduce((sum, row) => sum + (row[key] ?? 0), 0) / this.calibration.length,
          ])
        );
        if (!this.examples.size) {
          this.calibratedPresenter = { shape: this.reference.shape };
        }
        this.calibration = [];
        this.state = "tracking";
        this.pendingEmotion = NEUTRAL;
        this.pendingSince = now;
      }
      return this.state;
    }

    // A replacement is never selected by ordering or proximity alone.
    if (!landmarks.length) return this.bystanders.length ? this.lose() : this.pause();
    const candidates = faces.filter((face) => sameTrack(this.previous, face) &&
      similarShape(this.reference, face, 0.11) && similarShape(this.previous, face));
    const [face] = candidates;
    if (!face && faces.length === 1 && landmarks.length === 1 && !this.bystanders.length &&
        sameTrack(this.previous, faces[0], 0.72)) {
      this.pause();
      return this.recover(faces, landmarks.length, now);
    }
    if (candidates.length !== 1 || faces.length !== landmarks.length ||
        faces.some((other) => other !== face && overlappingFaces(face, other))) return this.lose();
    if (this.bystanders.some((other) => sameTrack(other, face) && similarShape(other, face, 0.063))) {
      return this.lose();
    }

    this.bystanders = faces.filter((other) => other !== face);
    this.previous = face;
    this.lastFrame = now;
    const features = readFeatures(face, readBlendshapes(face.points));
    const signals = expressionSignals(features || { ...this.baseline, ...expressionMeasures(face) }, this.baseline);
    const vector = expressionVector(signals);
    if (this.exampleSample) this.captureExample(features && vector, now);
    const automatic = automaticExpression(signals);
    const next = automatic === "surprise" ? automatic : personalizedExpression(vector, this.examples) ?? automatic;
    if (next !== this.pendingEmotion) {
      this.pendingEmotion = next;
      this.pendingSince = now;
    }
    if (now - this.pendingSince >= (next === NEUTRAL ? 200 : 120)) this.emotion = next;
    return this.state;
  }
}
