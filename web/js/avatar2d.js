// Аниме-аватар на SVG. Публичный интерфейс тот же, что и у прежнего аватара:
// new Avatar2D(container, id), setEmotion, setMouthOpen, setCharacter, destroy.
// Новое: setViseme(форма рта) — А/И/У/Е/О по звуку, и setStatic(true) для скриншотов.

// ---------------------------------------------------------------- персонажи
// Все четыре персонажа нарисованы с нуля (оригинальные дизайны).
export const CHARACTERS_2D = {
  mika: {
    id: "mika", name: "Мика", hairStyle: "twintails", outfit: "sweater",
    skin: "#eec0b9", skinShade: "#d59d98", hair: "#754450", eye: "#905965",
    outfitColor: "#b87885", accent: "#dec095", ahoge: true, liner: 5.2,
  },
  yuki: {
    id: "yuki", name: "Юки", hairStyle: "long", outfit: "cardigan",
    skin: "#ebcabb", skinShade: "#d7a99a", hair: "#647681", eye: "#587883",
    outfitColor: "#839397", accent: "#e5bd87", pin: true, liner: 4.5,
  },
  haru: {
    id: "haru", name: "Хару", hairStyle: "spiky", outfit: "jacket",
    skin: "#e5b69e", skinShade: "#ca907f", hair: "#4b4d60", eye: "#94694e",
    outfitColor: "#727b64", accent: "#dbb47c",
  },
  mimi: {
    id: "mimi", name: "Мими", hairStyle: "bob", outfit: "hoodie", ears: true,
    skin: "#ecc3a9", skinShade: "#dba68e", hair: "#a4715d", eye: "#6e7460",
    outfitColor: "#8e7c9a", accent: "#ead0a7", liner: 6,
  },
};

const EMOTION_ACCENT = {
  no_emotion: "#8b95a8", joy: "#ffd166", sadness: "#5aa9ff",
  surprise: "#b78cff", fear: "#64d6c4", anger: "#ff5d6c",
};

// Параметры лица для каждой эмоции. Всё, что ниже, плавно «подтягивается» к цели.
//  open     — раскрытие век (1 = норма)       lidIn/lidOut — наклон верхнего века у носа / у виска (px, + вниз)
//  iris     — размер радужки                  pupil — размер зрачка
//  browY    — высота бровей (px, - вверх)     browTilt — наклон бровей (+ злые, − жалобные)
//  smile    — подъём уголков рта (+ улыбка)   mouthW — ширина рта     mouthOpen — базовая открытость
//  blush, tear, sweat, vein, gloom, mark, tremble — интенсивность «значков»
//  lowerLift — подтянутое нижнее веко (улыбка глазами)   droop — опускание головы (px)
const EMOTION_FACE = {
  no_emotion: { open: 1, lidIn: 0, lidOut: 0, iris: 1, pupil: 1, browY: 0, browTilt: 0, smile: 0.8, mouthW: 0.8, mouthOpen: 0, blush: 0.05, tear: 0, sweat: 0, vein: 0, gloom: 0, mark: 0, tremble: 0, lowerLift: 0, droop: 0 },
  joy: { open: 0.9, lidIn: 0, lidOut: -1, iris: 1.06, pupil: 1.12, browY: -4, browTilt: -2, smile: 9, mouthW: 1.3, mouthOpen: 0, blush: 1, tear: 0, sweat: 0, vein: 0, gloom: 0, mark: 0, tremble: 0, lowerLift: 6, droop: 0 },
  sadness: { open: 0.8, lidIn: -2, lidOut: 5, iris: 1.05, pupil: 0.95, browY: -1, browTilt: -14, smile: -6, mouthW: 0.85, mouthOpen: 0, blush: 0.1, tear: 1, sweat: 0, vein: 0, gloom: 1, mark: 0, tremble: 0, lowerLift: 0, droop: 5 },
  surprise: { open: 1.24, lidIn: -3, lidOut: -3, iris: 0.92, pupil: 0.62, browY: -14, browTilt: -2, smile: 0, mouthW: 0.65, mouthOpen: 0, blush: 0.3, tear: 0, sweat: 0, vein: 0, gloom: 0, mark: 1, tremble: 0, lowerLift: 0, droop: 0 },
  fear: { open: 1.12, lidIn: -3, lidOut: 2, iris: 0.9, pupil: 0.5, browY: -7, browTilt: -15, smile: -3, mouthW: 0.95, mouthOpen: 0, blush: 0, tear: 0, sweat: 0, vein: 0, gloom: 0.7, mark: 0, tremble: 0.3, lowerLift: 0, droop: 2 },
  anger: { open: 0.86, lidIn: 8, lidOut: -3, iris: 0.95, pupil: 0.8, browY: 3, browTilt: 17, smile: -7, mouthW: 1.05, mouthOpen: 0, blush: 0.3, tear: 0, sweat: 0, vein: 1, gloom: 0, mark: 0, tremble: 0, lowerLift: 0, droop: 0 },
};

// Формы рта. w — ширина, o — открытость, teeth — видимость зубов, top — подъём верхней губы.
// A/О/У/Е/И — русские гласные, остальные звуки сводятся к ним по спектру (см. player.js).
const VISEMES = {
  rest: { w: 1, o: 0, teeth: 0, top: 0 },
  A: { w: 1.05, o: 1, teeth: 0.55, top: 2 },
  O: { w: 0.66, o: 0.95, teeth: 0, top: 0 },
  U: { w: 0.42, o: 0.45, teeth: 0, top: 0 },
  E: { w: 1.18, o: 0.55, teeth: 0.85, top: 1 },
  I: { w: 1.32, o: 0.28, teeth: 1, top: 0 },
};

const FACE_PATH =
  "M 87 151 C 86 114 114 91 155 89 C 201 87 232 113 233 152 " +
  "C 234 184 228 214 210 235 C 198 249 182 261 160 263 " +
  "C 142 263 121 254 107 240 C 89 221 84 187 87 151 Z";

const EYE_Y = 172;
const EYES = [{ side: "L", cx: 123, o: -1 }, { side: "R", cx: 197, o: 1 }];
const MOUTH = { cx: 160, cy: 225 };

// ---------------------------------------------------------------- утилиты
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const f1 = (n) => Number(n).toFixed(1);

function palette(character) {
  return {
    ...character,
    line: "#452f36",
    brow: "#664851",
    eyeLine: "#33272e",
    cloth: character.outfitColor,
  };
}

// Силуэты слегка асимметричны, как в рисунке линией от руки.
const HAIR = {
  twintails: {
    front: "M 93 231 C 72 211 60 183 64 145 Q 62 120 79 95 Q 107 53 155 54 " +
      "Q 216 55 240 88 C 261 113 265 150 246 189 L 231 208 Q 241 172 225 145 " +
      "L 221 159 Q 198 153 185 122 Q 185 142 181 158 Q 157 146 147 115 Q 135 145 110 161 " +
      "L 113 143 Q 94 166 94 192 Q 92 214 99 230 Z",
    strands: "M 85 117 Q 76 144 82 167 M 109 88 Q 125 73 144 69 " +
      "M 187 91 Q 198 104 207 128 M 216 85 Q 234 97 241 117",
  },
  long: {
    back: "M 81 116 Q 61 171 62 276 L 55 346 Q 98 363 152 348 Q 204 359 264 343 " +
      "Q 252 278 257 216 Q 261 153 236 114 Z",
    front: "M 87 209 C 62 200 59 148 72 112 Q 89 57 150 55 Q 216 50 244 103 " +
      "Q 261 142 246 206 L 232 235 Q 243 182 229 144 L 217 162 Q 193 141 169 112 " +
      "Q 145 146 111 158 L 119 136 Q 96 163 88 211 Z",
    strands: "M 152 75 Q 117 86 98 110 M 179 78 Q 205 84 222 100",
    backStrands: "M 243 232 Q 239 274 245 314 M 73 233 L 72 291 M 84 265 Q 81 293 83 325",
  },
  spiky: {
    front: "M 81 190 L 74 169 L 66 177 Q 63 137 77 110 L 58 116 L 86 89 L 76 78 " +
      "L 111 76 L 106 54 L 139 67 L 153 42 L 166 62 L 195 48 L 198 65 L 228 60 " +
      "L 222 80 L 250 83 L 237 96 L 258 121 L 246 126 Q 260 155 241 185 L 231 154 " +
      "L 219 166 L 202 134 L 187 154 L 160 124 L 141 148 L 136 128 L 106 157 " +
      "L 103 144 Q 88 167 88 197 Z",
    strands: "M 87 121 Q 100 101 125 94 M 126 116 L 149 98 M 177 81 Q 197 80 216 94",
  },
  bob: {
    back: "M 82 112 Q 61 145 66 209 Q 68 247 93 258 L 104 253 L 128 267 " +
      "Q 170 277 200 262 L 215 268 L 226 255 L 239 258 Q 263 232 254 166 Q 252 134 234 111 Z",
    front: "M 81 211 Q 57 174 72 121 Q 91 64 148 62 Q 215 53 239 97 Q 263 132 250 185 " +
      "L 232 225 L 221 239 Q 234 200 225 158 L 211 169 Q 183 153 174 128 " +
      "L 176 163 Q 151 158 135 137 L 129 156 L 109 151 Q 95 179 98 231 Z",
    strands: "M 84 127 Q 94 105 114 95 M 155 87 Q 177 90 191 105 M 242 142 Q 246 164 239 184",
  },
};

function hairFill(c) {
  return `fill="${c.pal.hair}" stroke="${c.pal.line}" stroke-width="2.15" stroke-linejoin="round"`;
}

function hairDetail(path, p) {
  return `<path d="${path}" fill="none" stroke="${p.line}" stroke-width="1.25" opacity=".55" stroke-linecap="round"/>`;
}

function renderHairBack(c, hair) {
  if (c.def.hairStyle === "twintails") {
    const tail = "M 103 154 Q 74 154 65 185 C 57 210 66 222 62 241 Q 59 258 47 268 " +
      "L 58 281 Q 54 294 42 309 L 53 315 Q 47 333 39 342 Q 56 334 63 314 L 74 309 " +
      "Q 68 293 78 278 L 72 267 Q 86 258 90 243 Q 105 218 124 185 Z";
    const tailDrawing = `<path d="${tail}" ${hairFill(c)}/>${hairDetail("M 77 221 Q 80 239 70 254 M 68 273 Q 62 288 59 300", c.pal)}`;
    return `<g id="${c.id("tailL")}">${tailDrawing}</g>
      <g id="${c.id("tailR")}"><g transform="matrix(-1 0 0 1 320 0)">${tailDrawing}</g></g>`;
  }
  return hair.back ? `<path d="${hair.back}" ${hairFill(c)}/>\n${hair.backStrands ? hairDetail(hair.backStrands, c.pal) : ""}` : "";
}

function renderHairFront(c, hair) {
  return `<path d="${hair.front}" ${hairFill(c)}/>${hairDetail(hair.strands, c.pal)}`;
}

// Одежда разделена на заливки, швы и детали. Контуры тела остаются общими.
const OUTFITS = {
  sweater: (p) => `<path d="M 141 280 Q 161 284 180 279 L 187 301 Q 164 313 133 300 Z" fill="${p.cloth}"/>
    <path d="M 144 284 L 142 299 M 153 285 L 152 303 M 165 286 L 164 305 M 176 285 L 177 302"/>
    <path d="M 105 339 Q 114 334 120 342 Q 113 350 105 339 Z" fill="${p.accent}"/>`,
  cardigan: (p) => `<path d="M 130 297 L 158 327 L 187 294 L 176 380 L 142 380 Z" fill="#e2d4bd"/>
    <path d="M 130 298 L 154 346 L 150 380 M 188 297 L 169 349 L 169 380"/>
    <circle cx="164" cy="349" r="3" fill="${p.accent}"/><circle cx="162" cy="367" r="3" fill="${p.accent}"/>`,
  jacket: (p) => `<path d="M 131 293 L 144 280 L 159 293 L 175 279 L 190 293 L 174 319 L 159 302 L 144 318 Z" fill="#8f956e"/>
    <path d="M 159 302 L 161 380 M 198 333 L 222 332 L 220 351 Q 207 356 197 350 Z"/>
    <circle cx="167" cy="331" r="2.2" fill="${p.accent}"/>`,
  hoodie: (p) => `<path d="M 97 305 Q 95 281 131 281 L 151 297 L 178 281 Q 221 282 222 306
    Q 200 318 160 312 Q 123 320 97 305 Z" fill="#a38eaa"/>
    <path d="M 147 312 L 146 340 M 171 313 L 173 343" stroke="${p.accent}"/>`,
};

function renderBody(c) {
  const p = c.pal;
  return `<g id="${c.id("body")}" fill="none" stroke="${p.line}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
    <path d="M 142 244 L 140 293 Q 160 306 182 292 L 178 243 Z" fill="${p.skinShade}"/>
    <path d="M 146 263 Q 160 273 175 262" stroke-width="1" opacity=".5"/>
    <path d="M 49 379 Q 53 330 78 312 Q 100 293 139 288 Q 155 305 183 288
      Q 224 293 249 316 Q 270 339 271 379 Z" fill="${p.cloth}"/>
    <path d="M 87 376 Q 88 354 94 338 M 235 377 Q 233 353 228 342" opacity=".62"/>
    <path d="M 71 353 L 79 348 M 245 350 L 253 356" stroke-width="1" opacity=".5"/>
    ${OUTFITS[c.def.outfit](p)}
  </g>`;
}

// ---------------------------------------------------------------- класс
export class Avatar2D {
  constructor(container, characterId = "mika") {
    this.container = container;
    this.uid = "a" + Math.random().toString(36).slice(2, 7);
    this.character = CHARACTERS_2D[characterId] ? characterId : "mika";
    this.emotion = "no_emotion";
    this.face = { ...EMOTION_FACE.no_emotion };
    this.target = { ...EMOTION_FACE.no_emotion };
    this.mouth = { w: 1, o: 0, teeth: 0, top: 0 };
    this.viseme = "A";
    this.amp = 0;
    this.ampSmooth = 0;
    this.gaze = { x: 0, y: 0, tx: 0, ty: 0, next: 1.5 };
    this.blink = { clock: 0, next: 2.5, t: -1 };
    this.clock = 0;
    this.static = false;
    this.lastTime = performance.now();
    this.build();
    this.setEmotion("no_emotion", true);
    this.tick = this.tick.bind(this);
    this.raf = requestAnimationFrame(this.tick);
  }

  id(name) {
    return `${this.uid}-${name}`;
  }

  setStatic(value) {
    this.static = Boolean(value);
  }

  // ------------------------------------------------------------ сборка SVG
  build() {
    const def = CHARACTERS_2D[this.character];
    const p = palette(def);
    const ctx = { def, pal: p, id: (name) => this.id(name) };
    const hair = HAIR[def.hairStyle];

    const brows = EYES.map(({ side }) => `<g id="${this.id("brow" + side)}">
      <path d="M -8 .7 Q -3 -.8 8 -.4" fill="none" stroke="${p.brow}" stroke-width="1.8" stroke-linecap="round"/>
    </g>`).join("");
    const catEars = def.ears ? this.renderCatEars(ctx) : "";
    const ahoge = def.ahoge
      ? `<g id="${this.id("ahoge")}"><path d="M 158 61 Q 148 45 158 35 Q 160 49 174 51 L 167 57 Z" ${hairFill(ctx)}/></g>`
      : "";
    const pin = def.pin
      ? `<path d="M 206 110 L 220 104 M 209 115 L 225 109" stroke="${p.accent}" stroke-width="3" stroke-linecap="round"/>`
      : "";
    const bows = def.hairStyle === "twintails"
      ? [80, 243].map((x) => `<g transform="translate(${x} 147) scale(.74)" fill="${p.accent}" stroke="${p.line}" stroke-width="1.45" stroke-linejoin="round">
        <path d="M 0 0 L -12 -6 L -13 5 L 0 3 L 11 8 L 14 -3 Z"/>
        <ellipse rx="3.3" ry="3.7"/>
      </g>`).join("")
      : "";

    this.container.innerHTML = `
      <svg viewBox="0 0 320 380" class="avatar-svg emotion-${this.emotion}" role="img" aria-label="Анимированный персонаж ${def.name}">
        <defs>
          <clipPath id="${this.id("mclip")}"><path id="${this.id("mclipPath")}" d=""/></clipPath>
          ${EYES.map(({ side }) => `<clipPath id="${this.id("eclip" + side)}"><path id="${this.id("eclipPath" + side)}" d=""/></clipPath>`).join("")}
        </defs>
        <g id="${this.id("hairBack")}">${renderHairBack(ctx, hair)}</g>
        ${renderBody(ctx)}
        <g id="${this.id("head")}">
          ${catEars}${ahoge}
          <path d="M 91 178 Q 73 169 74 188 Q 76 202 95 205 M 229 178 Q 249 166 246 191 Q 242 205 226 207"
            fill="${p.skin}" stroke="${p.line}" stroke-width="1.9" stroke-linecap="round"/>
          <path d="M 82 185 L 87 194 L 82 196 M 239 184 L 233 193 L 239 194" fill="none"
            stroke="${p.brow}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="${FACE_PATH}" fill="${p.skin}" stroke="${p.line}" stroke-width="2.15" stroke-linejoin="round"/>
          <path d="M 101 226 Q 120 249 158 258 Q 125 256 109 242 Z" fill="${p.skinShade}" opacity=".21"/>
          ${this.renderBlush()}
          ${EYES.map(e => this.renderEye(e, p)).join("")}
          ${this.renderMouth(p)}
          ${renderHairFront(ctx, hair)}
          ${bows}${pin}
          ${brows}
          ${this.renderMarks(p)}
        </g>
      </svg>`;

    this.svg = this.container.querySelector("svg");
    const q = (n) => this.svg.querySelector("#" + this.id(n));
    this.els = {
      head: q("head"), hairBack: q("hairBack"), body: q("body"),
      tailL: q("tailL"), tailR: q("tailR"), ahoge: q("ahoge"), earL: q("earL"), earR: q("earR"),
      mline: q("mline"), mopen: q("mopen"), mcav: q("mcav"), mclipPath: q("mclipPath"),
      mteeth: q("mteeth"), mtongue: q("mtongue"),
      blushL: q("blushL"), blushR: q("blushR"),
      tearL: q("tearL"), tearR: q("tearR"), sweat: q("sweat"), vein: q("vein"), mark: q("mark"),
      gloom: q("gloom"),
    };
    for (const e of EYES) {
      for (const n of ["eclipPath", "lash", "wing", "low", "iris", "pupil", "brow"]) {
        this.els[n + e.side] = q(n + e.side);
      }
    }
    this.applyEmotionStyle();
  }

  renderEye(e, p) {
    const { side, cx } = e;
    const liner = p.liner ? "#221923" : p.eyeLine;
    return `
      <g clip-path="url(#${this.id("eclip" + side)})">
        <rect x="${cx - 25}" y="${EYE_Y - 35}" width="50" height="55" fill="#fffdfb"/>
        <g id="${this.id("iris" + side)}">
          <ellipse cx="${cx}" cy="${EYE_Y + 1}" rx="8.5" ry="10" fill="${p.eye}"
            stroke="${p.eyeLine}" stroke-width="1.05"/>
          <path d="M ${cx - 5} ${EYE_Y + 6} Q ${cx} ${EYE_Y + 9} ${cx + 5} ${EYE_Y + 5}"
            fill="none" stroke="#f2d4b8" stroke-width="1.05" opacity=".45" stroke-linecap="round"/>
          <ellipse id="${this.id("pupil" + side)}" cx="${cx}" cy="${EYE_Y + 1}" rx="4.7" ry="6.4" fill="${p.eyeLine}"/>
          <circle cx="${cx - 3.4}" cy="${EYE_Y - 2.5}" r="1.35" fill="#fffaf3"/>
        </g>
      </g>
      <path id="${this.id("low" + side)}" d="" fill="none" stroke="${p.eyeLine}" stroke-width="1" stroke-linecap="round" opacity="0"/>
      <path id="${this.id("lash" + side)}" d="" fill="none" stroke="${liner}" stroke-width="${p.liner ? 3.15 : 2.4}" stroke-linecap="round"/>
      ${p.liner ? `<path id="${this.id("wing" + side)}" d="" fill="${liner}"/>` : ""}`;
  }

  renderCatEars(c) {
    const p = c.pal;
    const ear = (side) => `<g id="${this.id("ear" + side)}" ${side === "R" ? 'transform="matrix(-1 0 0 1 320 0)"' : ""}>
      <path d="M 90 124 L 66 40 L 140 86 Z" ${hairFill(c)}/>
      <path d="M 96 108 L 79 62 L 128 90 Z" fill="#cf9a93" stroke="${p.line}" stroke-width="1.35"/></g>`;
    return ear("L") + ear("R");
  }

  renderBlush() {
    const hatch = (x) => `<path d="M ${x - 4} 204 l 4 -5 M ${x + 3} 205 l 4 -6"
      fill="none" stroke="#8e595c" stroke-width="1.5" stroke-linecap="round"/>`;
    return `
      <g opacity=".65">${hatch(108)}${hatch(212)}</g>
      <g id="${this.id("blushL")}" opacity="0"><ellipse cx="108" cy="199" rx="14" ry="7" fill="#be7778" opacity=".26"/>${hatch(108)}</g>
      <g id="${this.id("blushR")}" opacity="0"><ellipse cx="212" cy="199" rx="14" ry="7" fill="#be7778" opacity=".26"/>${hatch(212)}</g>`;
  }

  renderMouth(p) {
    return `
      <path id="${this.id("mline")}" d="" fill="none" stroke="${p.line}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <g id="${this.id("mopen")}" style="display:none">
        <path id="${this.id("mcav")}" d="" fill="#794a51" stroke="${p.line}" stroke-width="2" stroke-linejoin="round"/>
        <g clip-path="url(#${this.id("mclip")})">
          <rect id="${this.id("mteeth")}" x="140" y="220" width="40" height="5" rx="2" fill="#fffdf8"/>
          <ellipse id="${this.id("mtongue")}" cx="160" cy="232" rx="8" ry="4" fill="#ca8189"/>
        </g>
      </g>`;
  }

  // «Значки» эмоций в стиле аниме
  renderMarks(p) {
    const tear = (side, x) => `<g id="${this.id("tear" + side)}" opacity="0"><path d="M ${x} 0 C ${x - 6} 9 ${x - 7} 15 ${x} 18 C ${x + 7} 15 ${x + 6} 9 ${x} 0 Z" fill="#8fd2ff" stroke="#4aa3e6" stroke-width="1.2"/><path d="M ${x - 2} 7 C ${x - 4} 10 ${x - 3.5} 13 ${x - 1} 14" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round" opacity=".8"/></g>`;
    const gloomLines = [118, 134, 150, 166, 182, 198].map((x, i) => `<path d="M ${x} ${108 + (i % 2) * 5} L ${x} ${136 + (i % 3) * 5}" />`).join("");
    return `
      <g id="${this.id("gloom")}" opacity="0" stroke="#6573d8" stroke-width="3" stroke-linecap="round">${gloomLines}</g>
      ${tear("L", 0)}${tear("R", 0)}
      <g id="${this.id("sweat")}" opacity="0"><path d="M 0 -13 C -8 -1 -9 7 0 11 C 9 7 8 -1 0 -13 Z" fill="#a8e8ff" stroke="#4fb4e0" stroke-width="1.4"/><path d="M -3 -2 C -5 2 -4.5 5 -2 6" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/></g>
      <g id="${this.id("vein")}" opacity="0" transform="translate(252 88)"><path d="M -11 -4 Q -4 -4 -4 -11 M 11 -4 Q 4 -4 4 -11 M -11 4 Q -4 4 -4 11 M 11 4 Q 4 4 4 11" fill="none" stroke="#ff3d57" stroke-width="3.6" stroke-linecap="round"/></g>
      <g id="${this.id("mark")}" opacity="0" transform="translate(246 104)"><path d="M -4 -22 L 4 -22 L 2.4 4 L -2.4 4 Z" fill="#b78cff" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><circle cy="12" r="3.6" fill="#b78cff" stroke="#fff" stroke-width="2"/></g>`;
  }

  // ------------------------------------------------------------ управление
  setCharacter(characterId) {
    if (!CHARACTERS_2D[characterId] || characterId === this.character) {
      return;
    }
    this.character = characterId;
    this.build();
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

  // громкость 0..1 (из анализатора звука)
  setMouthOpen(value) {
    this.amp = clamp(Number(value) || 0, 0, 1);
  }

  // форма рта: "A" | "I" | "U" | "E" | "O"
  setViseme(shape) {
    if (VISEMES[shape] && shape !== "rest") {
      this.viseme = shape;
    }
  }

  // ------------------------------------------------------------ анимация
  tick(now) {
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    if (!this.static) {
      this.clock += dt;
    }
    const f = this.face;
    const ease = Math.min(1, dt * 9);
    for (const key of Object.keys(this.target)) {
      f[key] = lerp(f[key], this.target[key], ease);
    }
    this.ampSmooth = lerp(this.ampSmooth, this.amp, Math.min(1, dt * 22));
    // медленная огибающая — только для лёгких кивков головы; мгновенная громкость двигает лишь рот
    this.env = lerp(this.env || 0, this.amp, Math.min(1, dt * 2.5));

    this.updateBlinkAndGaze(dt);
    this.updateEyes(f);
    this.updateBrows(f);
    this.updateMouth(f, dt);
    this.updateBodyAndMarks(f);

    this.raf = requestAnimationFrame(this.tick);
  }

  updateBlinkAndGaze(dt) {
    if (this.static) {
      this.blinkOpen = 1;
      return;
    }
    const b = this.blink;
    b.clock += dt;
    if (b.t < 0 && b.clock > b.next) {
      b.t = 0;
    }
    let open = 1;
    if (b.t >= 0) {
      b.t += dt;
      const phase = b.t / 0.16;
      open = phase < 0.45 ? 1 - phase / 0.45 : phase < 1 ? (phase - 0.45) / 0.55 : 1;
      if (b.t > 0.16) {
        b.t = -1;
        b.clock = 0;
        b.next = 2.2 + Math.random() * 4;
      }
    }
    this.blinkOpen = clamp(open, 0, 1);

    const g = this.gaze;
    g.next -= dt;
    if (g.next <= 0) {
      g.tx = (Math.random() - 0.5) * 5;
      g.ty = (Math.random() - 0.5) * 3;
      g.next = 1 + Math.random() * 2.5;
    }
    g.x = lerp(g.x, g.tx, Math.min(1, dt * 8));
    g.y = lerp(g.y, g.ty, Math.min(1, dt * 8));
  }

  updateEyes(f) {
    const blink = this.blinkOpen ?? 1;
    const open = clamp(f.open * blink, 0.02, 1.3);
    for (const e of EYES) {
      const { side, cx, o } = e;
      const w = 18.4;
      const inner = [cx - o * w, EYE_Y + 1.6];
      const outer = [cx + o * w, EYE_Y - 1.3 + Math.max(0, f.lidOut) * blink * 0.36];
      const topPeak = EYE_Y + 2 - 12 * open - 38 * Math.max(0, open - 1);
      const c1 = [inner[0] + o * w * 0.6, topPeak + f.lidIn * blink];
      const c2 = [outer[0] - o * w * 0.55, topPeak + f.lidOut * blink];
      const bottom = EYE_Y + 2 + (14 - f.lowerLift) * Math.min(1, open);
      const b1 = [outer[0] - o * w * 0.45, bottom];
      const b2 = [inner[0] + o * w * 0.5, bottom + 1];
      const upper = `M ${f1(inner[0])} ${f1(inner[1])} C ${f1(c1[0])} ${f1(c1[1])} ${f1(c2[0])} ${f1(c2[1])} ${f1(outer[0])} ${f1(outer[1])}`;
      const lower = `C ${f1(b1[0])} ${f1(b1[1])} ${f1(b2[0])} ${f1(b2[1])} ${f1(inner[0])} ${f1(inner[1])}`;
      this.els["eclipPath" + side].setAttribute("d", `${upper} ${lower} Z`);
      this.els["lash" + side].setAttribute("d", upper);
      const wing = this.els["wing" + side];
      if (wing) {
        const [x, y] = outer;
        const length = CHARACTERS_2D[this.character].liner;
        const tipX = x + o * length;
        wing.setAttribute("d", `M ${f1(x - o * 3)} ${f1(y - 1.65)} ` +
          `Q ${f1(x + o * 1.5)} ${f1(y - .8)} ${f1(tipX)} ${f1(y - 3.4 * blink)} ` +
          `Q ${f1(x + o * 1.8)} ${f1(y + 1.7)} ${f1(x - o * 1.2)} ${f1(y + 1.35)} Z`);
      }
      this.els["low" + side].setAttribute("d", `M ${f1(outer[0])} ${f1(outer[1])} ${lower}`);
      this.els["low" + side].setAttribute("opacity", f1(clamp(open * .28, 0, .4)));

      // радужка: размер, взгляд и «дрожь»
      const s = f.iris;
      const tremble = f.tremble * Math.sin(this.clock * 24 + o) * 0.5;
      const gx = this.gaze.x + tremble;
      const gy = this.gaze.y;
      this.els["iris" + side].setAttribute(
        "transform",
        `translate(${f1(cx + gx)} ${f1(EYE_Y + 3 + gy)}) scale(${f1(s)} ${f1(s)}) translate(${-cx} ${-(EYE_Y + 3)})`,
      );
      const pupil = this.els["pupil" + side];
      pupil.setAttribute("rx", f1(4.7 * f.pupil));
      pupil.setAttribute("ry", f1(6.4 * f.pupil));
    }
  }

  updateBrows(f) {
    for (const e of EYES) {
      const { side, cx, o } = e;
      // у левой брови внутренний край справа (+x): положительный наклон опускает его
      const tilt = f.browTilt * (o < 0 ? 1 : -1);
      this.els["brow" + side].setAttribute(
        "transform",
        `translate(${cx} ${f1(154 + f.browY)}) rotate(${f1(tilt)})`,
      );
    }
  }

  updateMouth(f, dt) {
    const v = VISEMES[this.viseme] || VISEMES.A;
    const speak = this.ampSmooth;
    // при звуке рот берёт форму гласной, в тишине — форму эмоции
    const tw = lerp(1, v.w, clamp(speak * 2.2, 0, 1));
    const to = speak * v.o * 1.15;
    // при злости рот во время речи «оскален»: зубы видны сильнее
    const grit = f.smile < -4 ? 0.55 : 0;
    const tt = lerp(0, Math.min(1, v.teeth + grit), clamp(speak * 2, 0, 1));
    const top = lerp(0, v.top, clamp(speak * 2, 0, 1));
    const m = this.mouth;
    const k = Math.min(1, dt * 18);
    m.w = lerp(m.w, tw, k);
    m.o = lerp(m.o, to, k);
    m.teeth = lerp(m.teeth, tt, k);
    m.top = lerp(m.top, top, k);

    const { cx, cy } = MOUTH;
    const hw = 13.5 * f.mouthW * m.w;
    const cornerY = cy - f.smile * (f.smile < 0 ? 0.9 : 0.5);
    // у грустных и злых эмоций нижняя губа площе — рот не должен выглядеть как улыбка
    const frown = clamp(-f.smile / 7, 0, 1);
    const depth = m.o * 27 * (1 - 0.3 * frown);

    if (depth < 1.2) {
      this.els.mline.style.display = "";
      this.els.mopen.style.display = "none";
      const cY = cy + f.smile * 0.5 + 1;
      this.els.mline.setAttribute("d", `M ${f1(cx - hw)} ${f1(cornerY)} Q ${cx} ${f1(cY)} ${f1(cx + hw)} ${f1(cornerY)}`);
      return;
    }

    this.els.mline.style.display = "none";
    this.els.mopen.style.display = "";
    const topY = cy - m.top - Math.max(0, f.smile) * 0.15 - frown * 5;
    const d =
      `M ${f1(cx - hw)} ${f1(cornerY)} Q ${cx} ${f1(topY - 1)} ${f1(cx + hw)} ${f1(cornerY)} ` +
      `C ${f1(cx + hw * 0.92)} ${f1(cornerY + depth * 1.3)} ${f1(cx - hw * 0.92)} ${f1(cornerY + depth * 1.3)} ${f1(cx - hw)} ${f1(cornerY)} Z`;
    this.els.mcav.setAttribute("d", d);
    this.els.mclipPath.setAttribute("d", d);
    const teethH = 2 + m.teeth * 5.5;
    this.els.mteeth.setAttribute("x", f1(cx - hw));
    this.els.mteeth.setAttribute("width", f1(hw * 2));
    this.els.mteeth.setAttribute("y", f1(topY - 2));
    this.els.mteeth.setAttribute("height", f1(m.teeth > 0.05 ? teethH : 0));
    this.els.mtongue.setAttribute("cx", cx);
    this.els.mtongue.setAttribute("cy", f1(cornerY + depth * 0.95));
    this.els.mtongue.setAttribute("rx", f1(hw * 0.6));
    this.els.mtongue.setAttribute("ry", f1(Math.max(1.5, depth * 0.32)));
  }

  updateBodyAndMarks(f) {
    const t = this.clock;
    const speak = this.ampSmooth;
    const breathe = Math.sin(t * 1.9) * 0.6;
    const sway = Math.sin(t * 1.1) * 0.7;
    const tremble = f.tremble * Math.sin(t * 26) * 0.6;
    const nod = (this.env || 0) * 1.1;
    this.els.head.setAttribute(
      "transform",
      `translate(${f1(tremble)} ${f1(breathe * 0.5 + f.droop + nod)}) rotate(${f1(sway - f.droop * 0.25)} 160 262)`,
    );
    this.els.hairBack.setAttribute("transform", `rotate(${f1(-sway * 0.9 + tremble * 0.2)} 160 90)`);
    this.els.body.setAttribute("transform", `translate(0 ${f1(breathe * 0.6)})`);
    if (this.els.tailL) {
      this.els.tailL.setAttribute("transform", `rotate(${f1(Math.sin(t * 1.6) * 2.2)} 104 100)`);
      this.els.tailR.setAttribute("transform", `rotate(${f1(-Math.sin(t * 1.6 + 0.6) * 2.2)} 216 100)`);
    }
    if (this.els.ahoge) {
      this.els.ahoge.setAttribute("transform", `rotate(${f1(Math.sin(t * 2.4) * 5)} 160 62)`);
    }
    if (this.els.earL) {
      const twitch = Math.max(0, Math.sin(t * 0.9)) ** 12 * 10;
      this.els.earL.setAttribute("transform", `rotate(${f1(-twitch)} 108 100)`);
      this.els.earR.setAttribute("transform", `matrix(-1 0 0 1 320 0) rotate(${f1(-twitch * 0.5)} 108 100)`);
    }

    // румянец
    const blush = clamp(f.blush, 0, 1);
    this.els.blushL.setAttribute("opacity", f1(blush));
    this.els.blushR.setAttribute("opacity", f1(blush));

    // слёзы: капля сползает по щеке и появляется снова
    for (const e of EYES) {
      const phase = (t * 0.55 + (e.o > 0 ? 0.3 : 0)) % 1;
      const el = this.els["tear" + e.side];
      el.setAttribute("opacity", f1((this.emotion === "fear" ? 0 : clamp(f.tear, 0, 1)) * (1 - phase * phase)));
      el.setAttribute("transform", `translate(${e.cx + e.o * 4} ${f1(EYE_Y + 14 + phase * 34)}) scale(${f1(0.6 + phase * 0.4)})`);
    }

    // пот (страх)
    const sweatPhase = (t * 0.5) % 1;
    this.els.sweat.setAttribute("opacity", f1((this.emotion === "fear" ? 0 : clamp(f.sweat, 0, 1)) * (1 - sweatPhase * 0.6)));
    this.els.sweat.setAttribute("transform", `translate(${236 + Math.sin(t * 5) * 0.8} ${f1(116 + sweatPhase * 26)})`);

    // линии уныния
    this.els.gloom.setAttribute("opacity", f1(clamp(f.gloom, 0, 1) * (0.75 + 0.25 * Math.sin(t * 2))));

    // вена злости пульсирует
    const pulse = 1 + 0.18 * Math.sin(t * 9);
    this.els.vein.setAttribute("opacity", f1(clamp(f.vein, 0, 1)));
    this.els.vein.setAttribute("transform", `translate(252 88) scale(${f1(1.35 * pulse * clamp(f.vein, 0, 1))})`);

    // «!» удивления выскакивает
    const pop = 1 + 0.12 * Math.sin(t * 7);
    this.els.mark.setAttribute("opacity", f1(clamp(f.mark, 0, 1)));
    this.els.mark.setAttribute("transform", `translate(246 104) scale(${f1(pop * clamp(f.mark, 0, 1))}) rotate(${f1(Math.sin(t * 5) * 4)})`);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
  }
}
