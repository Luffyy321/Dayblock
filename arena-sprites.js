// Sprites provisoires dessinés en code. Dès qu'un GIF est déclaré dans
// assets/sprites/sprites.json, il remplace le dessin (voir assets/sprites/README.md).
const SHAPES = {
  human: ["....hhhh....", "...hhhhhh...", "...hssssh...", "...sesses...", "....ssss....", "...aaaaaa...", "..saaaaaas..", "..s.aaaa.s..", "....aaaa....", "....pppp....", "....p..p....", "...bb..bb..."],
  blob: ["............", "............", "............", "....aaaa....", "..aaaaaaaa..", ".aaaaaaaaaa.", ".aakkaakkaa.", "aaaaaaaaaaaa", "aaaaabbaaaaa", "aaaaaaaaaaaa", ".aaaaaaaaaa.", "..bbbbbbbb.."],
  bell: ["............", ".....bb.....", "....aaaa....", "...aaaaaa...", "...aeaaea...", "...aaaaaa...", "..aaaaaaaa..", "..aaaaaaaa..", ".bbbbbbbbbb.", ".....kk.....", "............", "............"],
  sock: ["....aaaa....", "....bbbb....", "....aaaa....", "....aeae....", "....aaaa....", "....aaaa....", "....aaaaa...", "....aaaaaaa.", ".....aaaaaaa", "......aaaaab", ".......abbb.", "............"],
  ghost: ["....aaaa....", "..aaaaaaaa..", ".aaaaaaaaaa.", ".aakkaakkaa.", ".aakkaakkaa.", ".aaaaaaaaaa.", ".aaaakkaaaa.", ".aaaaaaaaaa.", ".aaaaaaaaaa.", ".aaaaaaaaaa.", ".a.aa.aa.aa.", "............"],
  clock: ["..bb....bb..", ".bbb....bbb.", "...aaaaaa...", "..awwwkwwa..", ".awwwwkwwwa.", ".awwwwkkkwa.", ".awwwwwwwwa.", "..awwwwwwa..", "...aaaaaa...", "...k....k...", "..kk....kk..", "............"],
  golem: ["....bbbb....", "...aeaaea...", "...aaaaaa...", ".bbccccccbb.", "bbbccccccbbb", "bbaaaaaaaabb", "bb.cccccc.bb", "...aaaaaa...", "...bbbbbb...", "...cc..cc...", "..ccc..ccc..", "............"],
  window: ["aaaaaaaaa...", "abbbbbbba...", "awwwwwwwaaaa", "awkwwkwwabba", "awwwwwwwawwa", "awwkkkwwawwa", "aaaaaaaaawwa", "...awwwwwwwa", "...aaaaaaaaa", "....k....k..", "...kk....kk.", "............"],
  sofa: ["............", "............", ".aaaaaaaaaa.", ".abbbbbbbba.", ".abeebbeeba.", "aabbbbbbbbaa", "aabbkkkkbbaa", "aaccccccccaa", "aaccccccccaa", "aaaaaaaaaaaa", ".k........k.", "............"],
  screen: ["aaaaaaaaaaaa", "abbbbbbbbbba", "abwwbbbbwwba", "abwkbbbbkwba", "abbbbbbbbbba", "abbbwwwwbbba", "abbbbbbbbbba", "aaaaaaaaaaaa", ".....aa.....", ".....aa.....", "...aaaaaa...", "............"],
  glass: ["aaaaaaaaaaaa", ".abbbbbbbba.", "..abbbbbba..", "...aeaaea...", "....abba....", ".....aa.....", "....abba....", "...akkkka...", "..a..bb..a..", ".a.bbbbbb.a.", "aaaaaaaaaaaa", "............"],
  paper: ["..aaaaaaa...", "..awwwwwaa..", "..awwwwwwaa.", "..awkwwkwwa.", "..awwwwwwwa.", "..awwkkwwwa.", "..awwwwwwwa.", "..awwwwwwwa.", "..awwwwwwwa.", "..aaaaaaaaa.", "............", "............"],
  beast: ["............", "............", "............", "........a.a.", "a.......aaa.", "a.......aeab", ".a.aaaaaaaa.", "..aaaaaaaa..", "..aaaaaaaa..", "..aaaaaaaa..", "..a.a..a.a..", "..b.b..b.b.."],
  bird: ["............", "............", "............", "......aaa...", ".....aaeab..", "......aaa...", "..aaaaaaa...", ".aabbbbaa...", "..aabbaa....", "...aaaa.....", "....k.k.....", "............"],
  shell: ["............", "............", "............", "............", "....bbbb....", "..bbcbbcbb..", ".bcbbccbbcb.", ".bbbbbbbbbbaa", ".bcbbccbbcbae", "..bbbbbbbbaa", "..aa....aa..", "............"],
  dragon: ["........aa..", ".......aaea.", "..b....aaaaa", ".bbb...aa.cc", "bbbbb.aaa...", ".bbbbaaaa...", "....aaaaaa..", "a..aaccaaa..", "aaaaaccaaa..", ".aaaaaaaa...", "...aa..aa...", "..bb...bb..."],
};

const LOOKS = {
  apprenti: ["human", { h: "#6b4a2b", a: "#5b4be0", p: "#3d4466" }],
  bretteuse: ["human", { h: "#c2442d", a: "#0f9d9d", p: "#27324a" }],
  colosse: ["human", { h: "#2b2b33", a: "#8a6d3b", p: "#4a3b2a" }],
  alchimiste: ["human", { h: "#3f7d4e", a: "#7a3fa0", p: "#2d2440" }],
  messagere: ["human", { h: "#e0a526", a: "#d9508a", p: "#3a2f45" }],
  flemmard: ["blob", { a: "#8a9656", b: "#6d7843" }],
  notif: ["bell", { a: "#e0a526", b: "#a87610" }],
  chaussette: ["sock", { a: "#e0575b", b: "#f4f1ea" }],
  scrolleur: ["ghost", { a: "#7fb4e8" }],
  snooze: ["clock", { a: "#c2442d", b: "#e0a526" }],
  linge: ["golem", { a: "#a87b66", b: "#2f80ed", c: "#d9508a" }],
  onglet: ["window", { a: "#5d6178", b: "#a5aac0" }],
  page: ["paper", { a: "#a5aac0" }],
  canape: ["sofa", { a: "#7a3f3f", b: "#a35a5a", c: "#b97070" }],
  ecran: ["screen", { a: "#3b3f52", b: "#2f80ed" }],
  deadline: ["glass", { a: "#8a6d3b", b: "#e0a526" }],
  burnout: ["ghost", { a: "#d9633b" }],
  flemme: ["blob", { a: "#7b4fa8", b: "#553475" }],
  chat: ["beast", { a: "#4a4a55", b: "#2d2d36" }],
  pigeon: ["bird", { a: "#8d93a8", b: "#5d6178" }],
  chien: ["beast", { a: "#b98552", b: "#7c5532" }],
  herisson: ["blob", { a: "#8c6a4f", b: "#4f3a2a" }],
  renard: ["beast", { a: "#e0712e", b: "#f4f1ea" }],
  tortue: ["shell", { a: "#6aa35f", b: "#8a6d3b", c: "#6b5229" }],
  hibou: ["bird", { a: "#9a7b5a", b: "#e0a526" }],
  dragon: ["dragon", { a: "#27a35a", b: "#b7e07a", c: "#e0a526" }],
};
const COMMON = { s: "#f0c29c", e: "#1a1d2e", k: "#2b2e3d", w: "#f4f6fb" };
const ACTIONS = { idle: "repos", attack: "attaque", hurt: "blesse", ko: "ko" };

let custom = {};
export async function loadCustomSprites() {
  try {
    const response = await fetch("/assets/sprites/sprites.json", { cache: "no-cache" });
    if (response.ok) custom = await response.json();
  } catch {
    // Hors ligne : les dessins provisoires suffisent.
  }
}

function drawing(id) {
  const [shape, colors] = LOOKS[id] || ["blob", { a: "#8d93a8", b: "#5d6178" }];
  const palette = { ...COMMON, ...colors };
  let cells = "";
  SHAPES[shape].forEach((row, y) =>
    [...row].forEach((key, x) => {
      if (key !== ".") cells += `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${palette[key] || palette.a}"/>`;
    }),
  );
  return `<svg viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">${cells}</svg>`;
}

export function sprite(id, className = "") {
  const node = document.createElement("span");
  node.className = `sprite ${className}`;
  node.dataset.sprite = id;
  setAction(node, "idle");
  return node;
}

export function setAction(node, action) {
  const files = custom[node.dataset.sprite];
  const file = files?.[ACTIONS[action]] || files?.repos;
  if (!file) {
    if (!node.firstElementChild) node.innerHTML = drawing(node.dataset.sprite);
    return;
  }
  const image = new Image();
  image.alt = "";
  image.src = `/assets/sprites/${encodeURIComponent(file)}`;
  image.onerror = () => (node.innerHTML = drawing(node.dataset.sprite));
  node.replaceChildren(image);
}
