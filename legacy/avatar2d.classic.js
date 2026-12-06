export const CHARACTERS_2D = {
  anya: {
    id: "anya",
    name: "Аня",
    type: "human",
    skin: "#f6c7a6",
    skinShade: "#d99672",
    hair: "#6b3b2a",
    hairStyle: "bob",
    brow: "#4a2a1e",
    eye: "#4a7bd8",
    shirt: "#ef5d7a",
    shirtDark: "#b93350",
    mouth: "#9a4552",
    lashes: true,
  },
  max: {
    id: "max",
    name: "Макс",
    type: "human",
    skin: "#e8b58f",
    skinShade: "#c07e56",
    hair: "#2e2a28",
    hairStyle: "short",
    brow: "#1d1a18",
    eye: "#5f46c9",
    shirt: "#4d7cff",
    shirtDark: "#2c4fb8",
    mouth: "#8a4550",
  },
  fox: {
    id: "fox",
    name: "Лиса",
    type: "fox",
    skin: "#f08a3c",
    skinShade: "#c45f1c",
    hair: "#c85f1d",
    brow: "#5b2f12",
    eye: "#2f7a4d",
    shirt: "#2e9e6e",
    shirtDark: "#1b6b4a",
    mouth: "#7a3a22",
  },
  robot: {
    id: "robot",
    name: "Робот",
    type: "robot",
    skin: "#c9d4e2",
    skinShade: "#8798ae",
    hair: "#8fa3bd",
    eye: "#42e6b0",
    shirt: "#334155",
    shirtDark: "#1a2534",
    mouth: "#42e6b0",
  },
};

const EMOTION_ACCENT = {
  no_emotion: "#8b95a8",
  joy: "#ffd166",
  sadness: "#5aa9ff",
  surprise: "#b78cff",
  fear: "#64d6c4",
  anger: "#ff5d6c",
};

const EMOTION_FACE = {
  no_emotion: { eyeOpen: 1, browTilt: 0, browY: 0, mouthCurve: 4, mouthWidth: 46, mouthOpen: 0.04, blush: 0 },
  joy: { eyeOpen: 0.9, browTilt: -3, browY: -4, mouthCurve: 13, mouthWidth: 54, mouthOpen: 0.12, blush: 1 },
  sadness: { eyeOpen: 0.7, browTilt: 11, browY: 2, mouthCurve: -10, mouthWidth: 40, mouthOpen: 0.03, blush: 0 },
  surprise: { eyeOpen: 1.24, browTilt: -8, browY: -11, mouthCurve: 2, mouthWidth: 34, mouthOpen: 0.36, blush: 0.35 },
  fear: { eyeOpen: 1.28, browTilt: 13, browY: -6, mouthCurve: -4, mouthWidth: 38, mouthOpen: 0.2, blush: 0 },
  anger: { eyeOpen: 0.92, browTilt: -18, browY: 4, mouthCurve: -13, mouthWidth: 48, mouthOpen: 0.06, blush: 0.2 },
};

const EXTRA_POS = {
  human: { tear: [100, 182], sweat: [236, 112], anger: [244, 98] },
  fox: { tear: [104, 176], sweat: [242, 104], anger: [246, 92] },
  robot: { tear: [118, 168], sweat: [248, 104], anger: [248, 92] },
};

const ANCHORS = {
  human: { eyes: [[128, 162], [192, 162]], brows: [[127, 130], [193, 130]], mouth: [160, 207] },
  fox: { eyes: [[128, 158], [192, 158]], brows: [[127, 128], [193, 128]], mouth: [160, 204] },
  robot: { eyes: [[130, 150], [190, 150]], brows: [[129, 126], [191, 126]], mouth: [160, 200] },
};

function lerp(current, target, amount) {
  return current + (target - current) * amount;
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function toRgb(hex) {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? value.split("").map((char) => char + char).join("") : value;
  return [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16));
}

function mix(hex, target, amount) {
  const base = toRgb(hex);
  const [r, g, b] = base.map((channel, index) => clampByte(channel + (target[index] - channel) * amount));
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function lighten(hex, amount) {
  return mix(hex, [255, 255, 255], amount);
}

function darken(hex, amount) {
  return mix(hex, [0, 0, 0], amount);
}

function palette(character) {
  return {
    skin: character.skin,
    skinLight: lighten(character.skin, 0.18),
    skinShade: character.skinShade,
    skinDeep: darken(character.skinShade, 0.22),
    hair: character.hair,
    hairLight: lighten(character.hair, 0.22),
    hairDark: darken(character.hair, 0.2),
    brow: character.brow || darken(character.hair, 0.08),
    eye: character.eye,
    eyeLight: lighten(character.eye, 0.42),
    eyeDark: darken(character.eye, 0.3),
    shirt: character.shirt,
    shirtLight: lighten(character.shirt, 0.16),
    shirtDark: character.shirtDark,
    mouth: character.mouth,
    mouthLight: lighten(character.mouth, 0.24),
    mouthDark: darken(character.mouth, 0.28),
  };
}

export class Avatar2D {
  constructor(container, characterId = "anya") {
    this.container = container;
    this.uid = "a" + Math.random().toString(36).slice(2, 7);
    this.character = CHARACTERS_2D[characterId] ? characterId : "anya";
    this.emotion = "no_emotion";
    this.face = { ...EMOTION_FACE.no_emotion };
    this.target = { ...EMOTION_FACE.no_emotion };
    this.mouthTarget = 0;
    this.mouth = 0;
    this.blinkScale = 1;
    this.blinkClock = 0;
    this.nextBlink = 2.5;
    this.blinking = false;
    this.blinkTime = 0;
    this.lastTime = performance.now();
    this.build();
    this.setEmotion("no_emotion", true);
    this.tick = this.tick.bind(this);
    this.raf = requestAnimationFrame(this.tick);
  }

  id(name) {
    return `${this.uid}-${name}`;
  }

  build() {
    const character = CHARACTERS_2D[this.character];
    const colors = palette(character);
    this.colors = colors;
    this.anchors = ANCHORS[character.type];
    this.isRobot = character.type === "robot";

    const [left, right] = this.anchors.eyes;
    const brows = this.anchors.brows;

    const body = this.renderBody(character, colors);
    const head = this.renderHead(character, colors);
    const eyes = this.renderEyes(character, colors, left, right);
    const browSvg = this.renderBrows(character, colors, brows);
    const mouth = this.renderMouth(character, colors);
    const blush = this.renderBlush(character, colors);
    const extras = this.renderExtras(character);

    this.container.innerHTML = `
      <svg viewBox="0 0 320 380" class="avatar-svg emotion-${this.emotion}" role="img" aria-label="Анимированный персонаж">
        <defs>${this.renderDefs(character, colors)}</defs>
        <ellipse cx="160" cy="352" rx="116" ry="15" fill="#000000" opacity=".34" filter="url(#${this.id("soft")})"/>
        ${body}
        <g id="${this.id("head")}">
          ${character.type === "human" ? this.renderHairBack(character, colors) : ""}
          ${head}
          ${character.type === "human" ? this.renderHairFront(character, colors) : ""}
          ${eyes}
          ${browSvg}
          ${character.type === "fox" ? this.renderFoxMuzzle(character, colors) : ""}
          ${character.type === "human" ? this.renderNose(character, colors) : ""}
          ${mouth}
          ${blush}
          ${extras}
        </g>
      </svg>`;

    this.svg = this.container.querySelector("svg");
    this.els = {
      head: this.svg.querySelector(`#${this.id("head")}`),
      eyeLeft: this.svg.querySelector(`#${this.id("eye-left")}`),
      eyeRight: this.svg.querySelector(`#${this.id("eye-right")}`),
      browLeft: this.svg.querySelector(`#${this.id("brow-left")}`),
      browRight: this.svg.querySelector(`#${this.id("brow-right")}`),
      mouthLine: this.svg.querySelector(`#${this.id("mouth-line")}`),
      mouthOpen: this.svg.querySelector(`#${this.id("mouth-open")}`),
      mouthCavity: this.svg.querySelector(`#${this.id("mouth-cavity")}`),
      mouthTeeth: this.svg.querySelector(`#${this.id("mouth-teeth")}`),
      mouthTongue: this.svg.querySelector(`#${this.id("mouth-tongue")}`),
      robotMouth: this.svg.querySelector(`#${this.id("robot-mouth")}`),
      robotMouthShine: this.svg.querySelector(`#${this.id("robot-mouth-shine")}`),
      blushLeft: this.svg.querySelector(`#${this.id("blush-left")}`),
      blushRight: this.svg.querySelector(`#${this.id("blush-right")}`),
    };
    this.applyEmotionStyle();
  }

  renderDefs(character, c) {
    const metal = character.type === "robot";
    return `
      <filter id="${this.id("glow")}" x="-80%" y="-80%" width="260%" height="260%">
        <feGaussianBlur stdDeviation="3.2" result="blur"/>
        <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
      <filter id="${this.id("soft")}" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="10"/>
      </filter>
      <linearGradient id="${this.id("skin")}" x1="0" y1="0" x2="0.35" y2="1">
        <stop offset="0" stop-color="${c.skinLight}"/>
        <stop offset="0.58" stop-color="${c.skin}"/>
        <stop offset="1" stop-color="${c.skinShade}"/>
      </linearGradient>
      <radialGradient id="${this.id("face")}" cx="45%" cy="34%" r="72%">
        <stop offset="0" stop-color="${lighten(c.skin, 0.12)}"/>
        <stop offset="0.7" stop-color="${c.skin}"/>
        <stop offset="1" stop-color="${c.skinShade}"/>
      </radialGradient>
      <linearGradient id="${this.id("hair")}" x1="0" y1="0" x2="0.25" y2="1">
        <stop offset="0" stop-color="${c.hairLight}"/>
        <stop offset="0.45" stop-color="${c.hair}"/>
        <stop offset="1" stop-color="${c.hairDark}"/>
      </linearGradient>
      <linearGradient id="${this.id("shirt")}" x1="0" y1="0" x2="0.2" y2="1">
        <stop offset="0" stop-color="${c.shirtLight}"/>
        <stop offset="0.55" stop-color="${c.shirt}"/>
        <stop offset="1" stop-color="${c.shirtDark}"/>
      </linearGradient>
      <radialGradient id="${this.id("iris")}" cx="38%" cy="32%" r="68%">
        <stop offset="0" stop-color="${c.eyeLight}"/>
        <stop offset="0.55" stop-color="${c.eye}"/>
        <stop offset="1" stop-color="${c.eyeDark}"/>
      </radialGradient>
      <linearGradient id="${this.id("lip")}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${c.mouthLight}"/>
        <stop offset="1" stop-color="${c.mouthDark}"/>
      </linearGradient>
      <radialGradient id="${this.id("blush")}" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="#ff8fa3" stop-opacity=".7"/>
        <stop offset="1" stop-color="#ff8fa3" stop-opacity="0"/>
      </radialGradient>
      ${metal ? `
      <linearGradient id="${this.id("metal")}" x1="0.1" y1="0" x2="0.9" y2="1">
        <stop offset="0" stop-color="${lighten(c.skin, 0.3)}"/>
        <stop offset="0.45" stop-color="${c.skin}"/>
        <stop offset="1" stop-color="${c.skinShade}"/>
      </linearGradient>
      <linearGradient id="${this.id("screen")}" x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0" stop-color="#0d1d2c"/>
        <stop offset="0.55" stop-color="#06101a"/>
        <stop offset="1" stop-color="#030811"/>
      </linearGradient>` : ""}`;
  }

  renderBody(character, c) {
    if (character.type === "robot") {
      return `<g>
        <rect x="144" y="226" width="32" height="52" rx="13" fill="${c.skinShade}"/>
        <rect x="147" y="226" width="9" height="48" rx="4.5" fill="${c.skin}" opacity=".5"/>
        <path d="M 58 380 C 58 309 94 278 160 278 C 226 278 262 309 262 380 Z" fill="url(#${this.id("shirt")})"/>
        <path d="M 96 318 C 120 300 200 300 224 318" fill="none" stroke="#ffffff" stroke-width="2" opacity=".08"/>
        <rect x="118" y="292" width="84" height="42" rx="14" fill="#0b1420" stroke="#3a4c62" stroke-width="1.5"/>
        <rect x="136" y="305" width="48" height="9" rx="4.5" fill="var(--face-accent)" opacity=".9" filter="url(#${this.id("glow")})"/>
        <circle cx="112" cy="358" r="7" fill="#0d1722" stroke="var(--face-accent)" stroke-width="1.6" opacity=".8"/>
        <circle cx="208" cy="358" r="7" fill="#0d1722" stroke="var(--face-accent)" stroke-width="1.6" opacity=".8"/>
        <path d="M 132 278 L 160 302 L 188 278" fill="none" stroke="#ffffff" stroke-width="3" opacity=".08"/>
      </g>`;
    }

    if (character.type === "fox") {
      return `<g>
        <path d="M 238 326 C 288 320 308 274 286 244 C 300 288 274 310 234 312 Z" fill="url(#${this.id("hair")})"/>
        <path d="M 272 252 C 288 260 294 282 288 298 C 281 281 272 270 262 264 Z" fill="#fff6e8" opacity=".95"/>
        <rect x="144" y="220" width="32" height="58" rx="14" fill="${c.skinShade}"/>
        <rect x="147" y="220" width="10" height="52" rx="5" fill="${c.skin}" opacity=".45"/>
        <path d="M 56 380 C 56 309 94 280 160 280 C 226 280 264 309 264 380 Z" fill="url(#${this.id("shirt")})"/>
        <path d="M 104 314 C 128 296 192 296 216 314" fill="none" stroke="#ffffff" stroke-width="2" opacity=".08"/>
        <path d="M 124 282 Q 160 332 196 282 L 206 294 Q 160 350 114 294 Z" fill="#fff6e8" opacity=".94"/>
        <path d="M 126 300 C 142 314 178 314 194 300" fill="none" stroke="${c.shirtDark}" stroke-width="2" opacity=".35"/>
      </g>`;
    }

    return `<g>
      <rect x="145" y="222" width="30" height="58" rx="13" fill="${c.skinShade}"/>
      <rect x="148" y="222" width="9" height="52" rx="4.5" fill="${c.skin}" opacity=".45"/>
      <ellipse cx="160" cy="236" rx="24" ry="12" fill="${c.skinDeep}" opacity=".18"/>
      <path d="M 54 380 C 54 307 94 278 160 278 C 226 278 266 307 266 380 Z" fill="url(#${this.id("shirt")})"/>
      <path d="M 102 314 C 126 298 194 298 218 314" fill="none" stroke="#ffffff" stroke-width="2.4" opacity=".09"/>
      <path d="M 128 280 Q 160 310 192 280 L 202 291 Q 160 330 118 291 Z" fill="${c.shirtDark}" opacity=".9"/>
      <path d="M 132 286 Q 160 310 188 286" fill="none" stroke="#ffffff" stroke-width="1.5" opacity=".12"/>
      ${character.id === "anya" ? `
        <path d="M 147 288 Q 160 300 173 288" fill="none" stroke="#ffd166" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="160" cy="302" r="3.6" fill="#ffd166" stroke="#ffb84d" stroke-width="1.2"/>` : `
        <path d="M 160 292 L 160 336" stroke="#ffffff" stroke-width="2" opacity=".16"/>
        <circle cx="160" cy="306" r="2.2" fill="#ffffff" opacity=".25"/>`}
    </g>`;
  }

  renderHead(character, c) {
    if (character.type === "robot") {
      return `<g>
        <rect x="68" y="144" width="16" height="50" rx="8" fill="${c.skinShade}"/>
        <rect x="236" y="144" width="16" height="50" rx="8" fill="${c.skinShade}"/>
        <line x1="160" y1="78" x2="160" y2="46" stroke="${c.skinShade}" stroke-width="5" stroke-linecap="round"/>
        <circle cx="160" cy="42" r="9" fill="var(--face-accent)" filter="url(#${this.id("glow")})"/>
        <rect x="80" y="74" width="160" height="174" rx="38" fill="url(#${this.id("metal")})" stroke="${c.skinShade}" stroke-width="2"/>
        <rect x="92" y="88" width="136" height="146" rx="30" fill="#050e18" opacity=".6"/>
        <rect x="98" y="94" width="124" height="134" rx="27" fill="url(#${this.id("screen")})"/>
        <path d="M 112 110 C 136 100 184 100 208 110" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round" opacity=".07"/>
        <circle cx="88" cy="206" r="4" fill="var(--face-accent)" opacity=".5"/>
        <circle cx="232" cy="206" r="4" fill="var(--face-accent)" opacity=".5"/>
        <rect x="132" y="82" width="56" height="5" rx="2.5" fill="${c.skinShade}" opacity=".8"/>
      </g>`;
    }

    if (character.type === "fox") {
      return `<g>
        <path d="M 94 136 L 70 46 L 146 92 Z" fill="url(#${this.id("hair")})"/>
        <path d="M 226 136 L 250 46 L 174 92 Z" fill="url(#${this.id("hair")})"/>
        <path d="M 102 120 L 86 64 L 132 96 Z" fill="#5a3a2a" opacity=".55"/>
        <path d="M 218 120 L 234 64 L 188 96 Z" fill="#5a3a2a" opacity=".55"/>
        <path d="M 112 126 L 98 76 L 128 98 Z" fill="#ffc59a" opacity=".55"/>
        <path d="M 208 126 L 222 76 L 192 98 Z" fill="#ffc59a" opacity=".55"/>
        <path d="M 86 172 C 86 118 116 84 160 84 C 204 84 234 118 234 172 C 234 222 198 254 160 254 C 122 254 86 222 86 172 Z" fill="url(#${this.id("face")})"/>
        <ellipse cx="160" cy="196" rx="55" ry="38" fill="#fff6e8"/>
        <ellipse cx="160" cy="140" rx="46" ry="30" fill="#ffffff" opacity=".06"/>
        <path d="M 92 190 C 82 196 80 212 88 222 C 92 210 96 200 102 194 Z" fill="${c.skin}" opacity=".8"/>
        <path d="M 228 190 C 238 196 240 212 232 222 C 228 210 224 200 218 194 Z" fill="${c.skin}" opacity=".8"/>
        <path d="M 104 150 C 116 136 142 128 160 128" fill="none" stroke="#ffffff" stroke-width="3" opacity=".12" stroke-linecap="round"/>
      </g>`;
    }

    return `<g>
      <ellipse cx="85" cy="176" rx="13" ry="20" fill="${c.skin}"/>
      <ellipse cx="85" cy="176" rx="5.5" ry="11" fill="${c.skinShade}" opacity=".55"/>
      <ellipse cx="235" cy="176" rx="13" ry="20" fill="${c.skin}"/>
      <ellipse cx="235" cy="176" rx="5.5" ry="11" fill="${c.skinShade}" opacity=".55"/>
      <path d="M 87 176 C 87 102 118 78 160 78 C 202 78 233 102 233 176 C 233 234 202 260 160 260 C 118 260 87 234 87 176 Z" fill="url(#${this.id("face")})"/>
      <ellipse cx="160" cy="222" rx="38" ry="24" fill="${c.skinShade}" opacity=".14"/>
      <ellipse cx="147" cy="132" rx="36" ry="42" fill="#ffffff" opacity=".06"/>
      <path d="M 101 186 C 109 224 132 243 160 243" fill="none" stroke="${c.skinShade}" stroke-width="2" opacity=".2"/>
      ${character.id === "anya" ? `
        <g fill="${c.skinShade}" opacity=".32">
          <circle cx="124" cy="187" r="1.1"/><circle cx="132" cy="192" r="1"/><circle cx="118" cy="195" r=".9"/>
          <circle cx="196" cy="187" r="1.1"/><circle cx="188" cy="192" r="1"/><circle cx="202" cy="195" r=".9"/>
        </g>` : ""}
    </g>`;
  }

  renderHairBack(character, c) {
    if (character.hairStyle === "bob") {
      return `<path d="M 78 172 C 78 92 110 54 160 54 C 210 54 242 92 242 172 C 242 216 232 240 216 248 C 224 214 216 180 204 158 C 188 128 174 118 160 118 C 146 118 132 128 116 158 C 104 180 96 214 104 248 C 88 240 78 216 78 172 Z" fill="url(#${this.id("hair")})"/>`;
    }
    return `<path d="M 92 168 C 92 94 120 64 160 64 C 200 64 228 94 228 168 C 228 200 218 220 206 230 C 212 196 200 164 186 146 C 174 126 148 126 134 146 C 118 166 108 198 114 230 C 102 220 92 200 92 168 Z" fill="url(#${this.id("hair")})"/>`;
  }

  renderHairFront(character, c) {
    const shine = `<path d="M 114 94 C 128 82 148 76 164 78" fill="none" stroke="${c.hairLight}" stroke-width="4" stroke-linecap="round" opacity=".35"/>`;
    if (character.hairStyle === "bob") {
      return `<g>
        <path d="M 86 164 C 88 108 116 74 160 74 C 204 74 232 108 234 164 C 220 136 204 120 184 112 C 168 126 146 134 124 126 C 110 134 96 146 86 164 Z" fill="url(#${this.id("hair")})"/>
        <path d="M 92 160 C 96 120 118 94 148 84 C 134 102 124 120 122 138 C 112 142 102 150 92 160 Z" fill="${c.hairDark}" opacity=".35"/>
        ${shine}
        <path d="M 194 84 C 210 94 220 114 224 138" fill="none" stroke="${c.hairLight}" stroke-width="2.4" stroke-linecap="round" opacity=".22"/>
      </g>`;
    }
    return `<g>
      <path d="M 88 166 C 88 104 118 70 160 70 C 202 70 232 104 232 166 C 218 138 202 122 180 114 C 170 128 150 136 130 130 C 112 138 98 150 88 166 Z" fill="url(#${this.id("hair")})"/>
      <path d="M 94 156 C 100 116 122 90 148 82 C 134 100 126 116 124 132 C 114 138 104 146 94 156 Z" fill="${c.hairDark}" opacity=".3"/>
      <path d="M 166 80 C 190 84 212 102 222 132" fill="none" stroke="${c.hairLight}" stroke-width="2.6" stroke-linecap="round" opacity=".24"/>
      ${shine}
    </g>`;
  }

  renderEyes(character, c, left, right) {
    if (character.type === "robot") {
      const lens = (x, side) => `
        <g id="${this.id("eye-" + side)}" filter="url(#${this.id("glow")})">
          <circle cx="${x}" cy="150" r="13" fill="#06121b" stroke="var(--face-accent)" stroke-width="2"/>
          <circle cx="${x}" cy="150" r="9" fill="var(--face-accent)"/>
          <circle cx="${x}" cy="150" r="4.2" fill="#071118" opacity=".75"/>
          <circle cx="${x - 3}" cy="146" r="2.8" fill="#ffffff" opacity=".9"/>
        </g>`;
      return lens(left[0], "left") + lens(right[0], "right");
    }

    const eye = (cx, cy, side) => {
      if (character.type === "fox") {
        const lash = side === "left"
          ? `<path d="M ${cx - 17} ${cy - 4} Q ${cx - 21} ${cy - 9} ${cx - 24} ${cy - 7}" fill="none" stroke="${c.brow}" stroke-width="2" stroke-linecap="round" opacity=".7"/>`
          : "";
        return `<g id="${this.id("eye-" + side)}">
          <path d="M ${cx - 17} ${cy} Q ${cx} ${cy - 15} ${cx + 17} ${cy} Q ${cx} ${cy + 14} ${cx - 17} ${cy} Z" fill="#fffdf6"/>
          <path d="M ${cx - 17} ${cy} Q ${cx} ${cy - 15} ${cx + 17} ${cy}" fill="none" stroke="${c.brow}" stroke-width="1.5" opacity=".55"/>
          <circle cx="${cx}" cy="${cy}" r="8.4" fill="url(#${this.id("iris")})"/>
          <ellipse cx="${cx}" cy="${cy}" rx="2.5" ry="6.4" fill="#101820"/>
          <circle cx="${cx - 2.8}" cy="${cy - 3}" r="2" fill="#ffffff" opacity=".95"/>
          ${lash}
        </g>`;
      }

      const lash = character.lashes && side === "left"
        ? `<path d="M ${cx - 14} ${cy - 12} Q ${cx - 18} ${cy - 16} ${cx - 20} ${cy - 14}" fill="none" stroke="${c.brow}" stroke-width="1.7" stroke-linecap="round"/>`
        : "";
      const lowerLash = character.lashes && side === "right"
        ? `<path d="M ${cx + 13} ${cy + 10} Q ${cx + 17} ${cy + 14} ${cx + 20} ${cy + 12}" fill="none" stroke="${c.brow}" stroke-width="1.5" stroke-linecap="round"/>`
        : "";
      return `<g id="${this.id("eye-" + side)}">
        <ellipse cx="${cx}" cy="${cy}" rx="16.5" ry="19" fill="#fffdfb"/>
        <ellipse cx="${cx}" cy="${cy - 8}" rx="16" ry="10" fill="#1b2638" opacity=".08"/>
        <circle cx="${cx}" cy="${cy + 1}" r="9.6" fill="url(#${this.id("iris")})"/>
        <circle cx="${cx}" cy="${cy + 1}" r="4.3" fill="#0d1420"/>
        <circle cx="${cx - 3.2}" cy="${cy - 3.4}" r="2.7" fill="#ffffff" opacity=".95"/>
        <circle cx="${cx + 3.1}" cy="${cy + 3.4}" r="1.2" fill="#ffffff" opacity=".55"/>
        <path d="M ${cx - 16} ${cy - 8} Q ${cx} ${cy - 18} ${cx + 16} ${cy - 8}" fill="none" stroke="${c.brow}" stroke-width="1.7" stroke-linecap="round" opacity=".72"/>
        <path d="M ${cx - 12} ${cy + 14} Q ${cx} ${cy + 19} ${cx + 12} ${cy + 14}" fill="none" stroke="${c.skinShade}" stroke-width="1.4" stroke-linecap="round" opacity=".4"/>
        ${lash}${lowerLash}
      </g>`;
    };

    return eye(left[0], left[1], "left") + eye(right[0], right[1], "right");
  }

  renderBrows(character, c, brows) {
    const [left, right] = brows;
    const color = character.type === "robot" ? "var(--face-accent)" : c.brow;
    const width = character.type === "robot" ? 5 : 6;
    return `
      <g id="${this.id("brow-left")}">
        <path d="M ${left[0] - 20} ${left[1] + 3} Q ${left[0]} ${left[1] - 7} ${left[0] + 20} ${left[1] - 1}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>
      </g>
      <g id="${this.id("brow-right")}">
        <path d="M ${right[0] - 20} ${right[1] - 1} Q ${right[0]} ${right[1] - 7} ${right[0] + 20} ${right[1] + 3}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>
      </g>`;
  }

  renderMouth(character, c) {
    if (character.type === "robot") {
      return `<g>
        <rect id="${this.id("robot-mouth")}" x="138" y="198" width="44" height="8" rx="4" fill="#061019" stroke="var(--face-accent)" stroke-width="2.4" filter="url(#${this.id("glow")})"/>
        <rect id="${this.id("robot-mouth-shine")}" x="140" y="195" width="40" height="1.6" rx="0.8" fill="#ffffff" opacity=".2"/>
      </g>`;
    }
    return `<g>
      <path id="${this.id("mouth-line")}" d="M 137 207 Q 160 211 183 207" fill="none" stroke="url(#${this.id("lip")})" stroke-width="5.2" stroke-linecap="round"/>
      <g id="${this.id("mouth-open")}" style="display:none">
        <path id="${this.id("mouth-cavity")}" d="" fill="#3d121d" stroke="url(#${this.id("lip")})" stroke-width="3.4" stroke-linejoin="round"/>
        <ellipse id="${this.id("mouth-teeth")}" cx="160" cy="205" rx="20" ry="3" fill="#fff8ef"/>
        <ellipse id="${this.id("mouth-tongue")}" cx="160" cy="213" rx="13" ry="5" fill="#d4546a"/>
      </g>
    </g>`;
  }

  renderNose(character, c) {
    const freckle = character.id === "anya"
      ? `<circle cx="148" cy="184" r="1" fill="${c.skinShade}" opacity=".45"/><circle cx="155" cy="187" r=".9" fill="${c.skinShade}" opacity=".4"/>`
      : "";
    return `<g>
      <path d="M 160 174 Q 153 186 159 189 Q 166 188 162 180" fill="none" stroke="${c.skinShade}" stroke-width="2.8" stroke-linecap="round"/>
      <path d="M 157 191 Q 160 193 164 190" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" opacity=".35"/>
      ${freckle}
    </g>`;
  }

  renderFoxMuzzle(character, c) {
    return `<g>
      <path d="M 160 188 L 147 178 Q 160 174 173 178 Z" fill="${c.brow}"/>
      <path d="M 152 180 Q 160 184 168 180" fill="none" stroke="#ffffff" stroke-width="1.2" opacity=".35"/>
      <path d="M 160 198 L 160 204" stroke="${c.brow}" stroke-width="2.4" stroke-linecap="round" opacity=".7"/>
      <path d="M 148 229 Q 160 235 172 229" fill="none" stroke="${c.brow}" stroke-width="2.2" stroke-linecap="round" opacity=".6"/>
      <path d="M 112 198 L 72 190 M 112 206 L 70 210 M 208 198 L 248 190 M 208 206 L 250 210" stroke="${c.brow}" stroke-width="1.8" stroke-linecap="round" opacity=".5"/>
      <circle cx="122" cy="186" r="1.2" fill="${c.brow}" opacity=".35"/>
      <circle cx="130" cy="192" r="1" fill="${c.brow}" opacity=".3"/>
      <circle cx="198" cy="186" r="1.2" fill="${c.brow}" opacity=".35"/>
      <circle cx="190" cy="192" r="1" fill="${c.brow}" opacity=".3"/>
    </g>`;
  }

  renderBlush(character, c) {
    if (character.type === "robot") {
      return "";
    }
    return `
      <ellipse id="${this.id("blush-left")}" cx="113" cy="190" rx="18" ry="10" fill="url(#${this.id("blush")})" opacity="0"/>
      <ellipse id="${this.id("blush-right")}" cx="207" cy="190" rx="18" ry="10" fill="url(#${this.id("blush")})" opacity="0"/>`;
  }

  renderExtras(character) {
    const pos = EXTRA_POS[character.type];
    return `
      <g transform="translate(${pos.tear[0]} ${pos.tear[1]})">
        <path class="tear" d="M0 -12 C-7 0 -8 7 0 11 C8 7 7 0 0 -12 Z" fill="#7cc4ff"/>
        <path class="tear" d="M-2 -3 C-4 1 -4 4 -1 6" fill="none" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round" opacity=".65"/>
      </g>
      <g transform="translate(${pos.sweat[0]} ${pos.sweat[1]})">
        <path class="sweat" d="M0 -12 C-6 -2 -7 4 0 8 C7 4 6 -2 0 -12 Z" fill="#9fe8ff"/>
      </g>
      <g transform="translate(${pos.anger[0]} ${pos.anger[1]})">
        <g class="anger-mark">
          <path d="M -9 -9 L 9 9 M 9 -9 L -9 9" fill="none" stroke="#ff5d6c" stroke-width="4.5" stroke-linecap="round"/>
        </g>
      </g>`;
  }

  setCharacter(characterId) {
    if (!CHARACTERS_2D[characterId] || characterId === this.character) {
      return;
    }
    this.character = characterId;
    this.build();
    this.face = { ...this.target };
  }

  setEmotion(emotion, immediate = false) {
    const next = EMOTION_FACE[emotion] ? emotion : "no_emotion";
    this.emotion = next;
    this.target = { ...EMOTION_FACE[next] };
    if (immediate) {
      this.face = { ...this.target };
    }
    this.applyEmotionStyle();
  }

  applyEmotionStyle() {
    if (!this.svg) {
      return;
    }
    this.svg.setAttribute("class", `avatar-svg emotion-${this.emotion}`);
    this.svg.style.setProperty("--face-accent", EMOTION_ACCENT[this.emotion]);
  }

  setMouthOpen(value) {
    this.mouthTarget = Math.max(0, Math.min(1, Number(value) || 0));
  }

  tick(now) {
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const ease = Math.min(1, dt * 11);
    const f = this.face;
    const t = this.target;

    for (const key of ["eyeOpen", "browTilt", "browY", "mouthCurve", "mouthWidth", "mouthOpen", "blush"]) {
      f[key] = lerp(f[key], t[key], ease);
    }
    this.mouth = lerp(this.mouth, this.mouthTarget, Math.min(1, dt * 20));

    this.blinkClock += dt;
    if (!this.blinking && this.blinkClock > this.nextBlink) {
      this.blinking = true;
      this.blinkTime = 0;
    }
    if (this.blinking) {
      this.blinkTime += dt;
      if (this.blinkTime < 0.07) {
        this.blinkScale = 1 - this.blinkTime / 0.07;
      } else if (this.blinkTime < 0.14) {
        this.blinkScale = (this.blinkTime - 0.07) / 0.07;
      } else {
        this.blinking = false;
        this.blinkScale = 1;
        this.blinkClock = 0;
        this.nextBlink = 2.4 + Math.random() * 4;
      }
    }

    const [leftEye, rightEye] = this.anchors.eyes;
    const scale = Math.max(0.06, f.eyeOpen * this.blinkScale);
    this.els.eyeLeft.setAttribute("transform", `translate(${leftEye[0]} ${leftEye[1]}) scale(1 ${scale}) translate(${-leftEye[0]} ${-leftEye[1]})`);
    this.els.eyeRight.setAttribute("transform", `translate(${rightEye[0]} ${rightEye[1]}) scale(1 ${scale}) translate(${-rightEye[0]} ${-rightEye[1]})`);

    const [leftBrow, rightBrow] = this.anchors.brows;
    this.els.browLeft.setAttribute("transform", `translate(0 ${f.browY}) rotate(${-f.browTilt} ${leftBrow[0]} ${leftBrow[1]})`);
    this.els.browRight.setAttribute("transform", `translate(0 ${f.browY}) rotate(${f.browTilt} ${rightBrow[0]} ${rightBrow[1]})`);

    const bob = Math.sin(now / 900) * 1.5;
    const tilt = Math.sin(now / 1500) * 0.5;
    this.els.head.setAttribute("transform", `translate(0 ${bob}) rotate(${tilt} 160 200)`);

    const staticOpen = f.mouthOpen >= 0.18 ? f.mouthOpen : 0;
    const open = Math.max(staticOpen, this.mouth);
    this.renderMouthFrame(f, open);

    if (this.els.blushLeft) {
      const opacity = Math.max(0, Math.min(0.7, f.blush * 0.6));
      this.els.blushLeft.style.opacity = opacity.toFixed(2);
      this.els.blushRight.style.opacity = opacity.toFixed(2);
    }

    this.raf = requestAnimationFrame(this.tick);
  }

  renderMouthFrame(f, open) {
    const [cx, cy] = this.anchors.mouth;
    if (this.isRobot) {
      const width = 44 + (f.mouthWidth - 46) * 0.5 + open * 3;
      const height = 7 + open * 31;
      this.els.robotMouth.setAttribute("x", cx - width / 2);
      this.els.robotMouth.setAttribute("y", cy - 2 - open * 9);
      this.els.robotMouth.setAttribute("width", width);
      this.els.robotMouth.setAttribute("height", height);
      this.els.robotMouthShine.setAttribute("x", cx - width / 2 + 2);
      this.els.robotMouthShine.setAttribute("y", cy - 3 - open * 9);
      this.els.robotMouthShine.setAttribute("width", width - 4);
      return;
    }

    const widthScale = this.character === "fox" ? 0.82 : 1;
    const w = f.mouthWidth * widthScale * (1 + open * 0.16);
    const half = w / 2;
    const curve = f.mouthCurve;

    if (open < 0.05) {
      this.els.mouthLine.style.display = "";
      this.els.mouthOpen.style.display = "none";
      this.els.mouthLine.setAttribute("d", `M ${cx - half} ${cy} Q ${cx} ${cy + curve} ${cx + half} ${cy}`);
      return;
    }

    this.els.mouthLine.style.display = "none";
    this.els.mouthOpen.style.display = "";
    const cornerY = cy + curve * 0.2;
    const top = cy - 2.5 - Math.max(0, curve) * 0.12;
    const bottom = cy + 7 + open * 33;
    const d = `M ${cx - half} ${cornerY} Q ${cx} ${top} ${cx + half} ${cornerY} Q ${cx} ${bottom} ${cx - half} ${cornerY} Z`;
    this.els.mouthCavity.setAttribute("d", d);
    this.els.mouthTeeth.setAttribute("cx", cx);
    this.els.mouthTeeth.setAttribute("cy", cornerY + 2.5);
    this.els.mouthTeeth.setAttribute("rx", half * 0.56);
    this.els.mouthTeeth.setAttribute("ry", 2.2 + open * 2);
    this.els.mouthTongue.setAttribute("cx", cx);
    this.els.mouthTongue.setAttribute("cy", bottom - 2 - open * 4);
    this.els.mouthTongue.setAttribute("rx", half * 0.4);
    this.els.mouthTongue.setAttribute("ry", 2.5 + open * 4);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
  }
}
