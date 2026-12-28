// 題材を見比べるための見本。1マスを100として、同じ配置を3つの絵柄で描く。
const COLS = 8, ROWS = 9;
const ROUTE = [[1, -1], [1, 1], [6, 1], [6, 3], [1, 3], [1, 6], [4, 6], [4, 8]];
const WALLS = [{ y: 2, from: 0, to: 5 }, { y: 5, from: 2, to: 7 }];
const c = (v) => v * 100 + 50;

function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
const attrs = (o = {}) => Object.entries(o).map(([k, v]) => ` ${k}="${v}"`).join('');
const E = (x, y, rx, ry, fill, o) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"${attrs(o)}/>`;
const P = (d, fill, o) => `<path d="${d}" fill="${fill}"${attrs(o)}/>`;
const R = (x, y, w, h, r, fill, o) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"${attrs(o)}/>`;
const L = (d, color, w, o) => P(d, 'none', { stroke: color, 'stroke-width': w, 'stroke-linecap': 'round', ...o });
const N = { stroke: 'none' };
const G = (inner, o) => `<g${attrs(o)}>${inner}</g>`;
const at = (x, y, inner, scale = 1, flip = false) => `<g transform="translate(${c(x)} ${c(y)}) scale(${flip ? -scale : scale} ${scale})">${inner}</g>`;
const shadow = (rx = 30, y = 40) => E(4, y, rx, 8, '#2c3a1c', { opacity: 0.28, stroke: 'none' });
const eye = (x, y, r = 4.6) => E(x, y, r, r * 1.25, '#2a1d18', N) + E(x + r * 0.35, y - r * 0.5, r * 0.36, r * 0.36, '#fff', N);
const brow = (x, y, s = 1) => L(`M${x - 6 * s} ${y - 3} L${x + 6 * s} ${y + 2}`, '#3a261c', 3.4);

/* ---------- 庭園の生き物と道具（A、B） ---------- */
const rabbit = () => [
  E(-27, 19, 9, 9, '#fffaf0'),
  E(12, 37, 13, 6.5, '#b98d62'),
  P('M4 -24 C-14 -52 -12 -72 -2 -70 C8 -68 14 -44 16 -26Z', '#b98d62'),
  E(-4, 19, 24, 20, '#d9b185'), E(-1, 25, 13, 12, '#f6e3c6', N),
  E(-13, 37, 15, 7, '#e7c49b'),
  P('M12 -24 C4 -56 12 -76 22 -72 C33 -66 30 -42 25 -22Z', '#e2bd92'),
  P('M17 -30 C13 -52 17 -64 21 -62 C26 -58 25 -42 22 -29Z', '#eda9a0', N),
  E(12, -8, 27, 22, '#e2bd92'), E(27, 0, 12, 9, '#fbeed8', N),
  E(3, 2, 6, 4, '#ee9d8f', { ...N, opacity: 0.75 }), eye(17, -9, 5), brow(16, -20),
  E(36, -5, 4, 3, '#d3706b', N), R(27, 4, 7, 7, 1.5, '#fff', { 'stroke-width': 2 }),
  P('M-10 11 C4 20 20 18 30 9 L27 18 C16 25 0 25 -11 17Z', '#d8483c'), P('M-9 13 L-26 8 L-22 21Z', '#b93a30'),
].join('');

const fox = () => [
  P('M-22 14 C-50 16 -62 -8 -52 -26 C-46 -10 -34 -8 -18 0Z', '#e07b34'), P('M-52 -26 C-58 -16 -58 -4 -50 3 C-46 -6 -46 -14 -52 -26Z', '#fff3df', N),
  L('M-14 22 L-26 37', '#8e431c', 9, {}), L('M16 22 L32 34', '#8e431c', 9, {}),
  E(0, 12, 29, 16, '#ee8b3f'), E(4, 19, 20, 8, '#ffe9cc', N),
  L('M-8 22 L-12 38', '#5b2f1c', 8, {}), L('M12 22 L10 38', '#5b2f1c', 8, {}),
  P('M12 -20 L10 -46 L28 -28Z', '#c8662a'), P('M24 -24 L32 -50 L42 -22Z', '#ee8b3f'), P('M29 -28 L33 -42 L37 -26Z', '#4b2a20', N),
  P('M6 -12 C8 -30 38 -34 44 -14 L60 0 C52 10 26 14 14 8 C8 4 5 -4 6 -12Z', '#ee8b3f'),
  P('M22 8 C28 -6 42 -8 60 0 C52 10 32 13 22 8Z', '#fff3df', N), E(59, 0, 4.5, 3.6, '#2a1d18', N),
  eye(33, -12, 4.4), brow(32, -22),
  P('M4 4 C12 14 22 16 30 13 L26 21 C16 23 6 18 0 11Z', '#3f8f79'),
].join('');

const hedgehog = () => [
  E(-10, 34, 8, 5, '#a9774b'), E(14, 34, 8, 5, '#a9774b'),
  P('M-36 28 L-42 14 L-32 12 L-36 -4 L-23 -4 L-22 -20 L-9 -13 L0 -27 L8 -13 L21 -16 L20 -2 L28 6 L24 32Z', '#7a5237'),
  P('M-28 24 L-32 14 L-24 12 L-26 2 L-16 2 L-14 -9 L-5 -3 L1 -14 L7 -2 L15 -4 L16 10 L18 26Z', '#9a6b48', N),
  P('M8 6 C16 -4 32 0 34 12 L44 20 C42 32 20 36 8 32 C0 26 2 12 8 6Z', '#f3d3a6'),
  E(44, 20, 5, 4.4, '#2a1d18', N), eye(23, 13, 4.4), E(16, 23, 5, 3.4, '#ee9d8f', { ...N, opacity: 0.75 }),
].join('');

const potBoar = () => [
  P('M-26 -12 C-48 -20 -58 -4 -62 12 C-48 8 -36 12 -22 14Z', '#d8483c'), P('M-30 -9 L-38 10 M-44 -10 L-52 9', 'none', { stroke: '#fff3df', 'stroke-width': 4 }),
  R(-26, 24, 11, 16, 3, '#54362a'), R(16, 24, 11, 16, 3, '#54362a'),
  P('M-38 6 C-38 -24 -10 -32 16 -28 C38 -26 44 -8 40 12 C36 32 -30 36 -38 6Z', '#93613f'),
  P('M-28 -14 L-24 -28 L-14 -21 L-8 -34 L2 -25 L10 -36 L16 -24Z', '#5f3d2c'),
  E(-6, 18, 26, 9, '#b98359', N), R(-36, 24, 12, 17, 3, '#6d4633'), R(4, 25, 12, 17, 3, '#6d4633'),
  E(32, 2, 24, 21, '#a56f4a'), P('M14 -4 L10 -16 L24 -12Z', '#7a4d34'),
  E(54, 9, 12, 11, '#e6a48c'), E(52, 7, 2.6, 4, '#7a3f34', N), E(59, 7, 2.6, 4, '#7a3f34', N),
  P('M38 18 C40 6 48 4 50 -2 C54 10 50 20 42 22Z', '#fffaf0'),
  eye(36, -2, 4.6), brow(35, -10),
  P('M10 -14 C12 -44 54 -44 56 -14Z', '#8d97a3'), P('M18 -20 C22 -36 32 -38 38 -38 C30 -32 26 -26 25 -19Z', '#d3dbe2', N),
  R(6, -17, 54, 8, 4, '#6f7985'), R(56, -17, 20, 7, 3, '#3f4650'),
].join('');

const squirrelHouse = () => [
  shadow(40, 44),
  R(-32, 14, 64, 31, 6, '#8a5b38'), L('M-22 20 V40 M-4 20 V40 M14 20 V40', '#6b4329', 4), 
  R(-29, -34, 58, 54, 5, '#d79a5b'), L('M-28 -16 H28 M-28 2 H28', '#b57a40', 3), 
  P('M-42 -30 L0 -68 L42 -30 L34 -22 L0 -51 L-34 -22Z', '#3f8f79'), P('M-34 -31 L0 -61 L4 -57 L-28 -27Z', '#6db89f', N),
  E(0, -8, 20, 20, '#4a2c1c'),
  E(-13, -21, 6, 7, '#b0602f'), E(13, -21, 6, 7, '#b0602f'), E(0, -6, 17, 15, '#cf7a40'), E(0, 0, 11, 8, '#fbe6c8', N),
  eye(-7, -8, 3.6), eye(7, -8, 3.6), E(0, -3, 2.6, 2, '#6b2f20', N),
  L('M30 20 L30 0 M30 2 C18 -8 20 -18 20 -24 M30 2 C42 -8 40 -18 40 -24', '#6b4329', 7), L('M20 -23 Q30 -6 40 -23', '#d8483c', 3.4),
].join('');

const pumpkinCannon = () => [
  shadow(42, 44),
  R(-38, 16, 76, 29, 5, '#b57a40'), L('M-37 30 H37 M-14 17 V29 M12 31 V44', '#8a5b38', 3.4),
  R(-62, -34, 44, 24, 5, '#7fa85a', { transform: 'rotate(14 -20 -20)' }), R(-68, -37, 11, 30, 4, '#a7c97a', { transform: 'rotate(14 -20 -20)' }),
  L('M4 -44 C4 -58 14 -60 20 -56', '#4f7a35', 8),
  E(-18, -8, 20, 27, '#e07a26'), E(22, -8, 20, 27, '#e07a26'), E(2, -9, 22, 31, '#f59638'),
  E(-5, -22, 6, 11, '#ffc276', { ...N, opacity: 0.9 }),
  P('M-16 -4 L-8 -12 L-3 -3Z M8 -3 L13 -12 L21 -4Z M-14 5 L-6 9 L-1 5 L4 9 L9 5 L18 5 C10 20 -8 20 -14 5Z', '#5a2a16', N),
].join('');

const greenhouse = () => [
  shadow(74, 46),
  R(-64, 26, 128, 22, 4, '#b8785a'), L('M-63 37 H63 M-40 27 V36 M-8 27 V36 M26 27 V36 M-24 38 V47 M10 38 V47 M44 38 V47', '#94593f', 3),
  P('M-60 28 V-22 L0 -68 L60 -22 V28Z', '#cdeae6'),
  E(-40, 16, 14, 12, '#e8503f', N), E(-40, 4, 5, 4, '#4f8a3c', N), E(42, 14, 15, 13, '#f0963a', N), E(42, 0, 5, 4, '#4f8a3c', N),
  P('M-58 -6 L-20 -40 L-8 -40 L-58 8Z', '#fff', { ...N, opacity: 0.6 }),
  L('M-60 -22 L60 -22 M-30 -44 V28 M30 -44 V28', '#fffaf0', 5), P('M-60 28 V-22 L0 -68 L60 -22 V28Z', 'none', { stroke: '#fffaf0', 'stroke-width': 7 }),
  R(-19, -14, 38, 60, 5, '#3f8f79'), R(-13, -8, 26, 22, 3, '#d9f1ec', N), E(12, 24, 3, 3, '#ffd86b', N),
].join('');

const melon = () => [
  ...[[-74, -18, 20], [-52, -52, 60], [66, -34, -30], [78, 8, 10], [-66, 24, -20], [34, -66, 80]].map(([x, y, r]) =>
    G(P('M-12 4 A13 13 0 0 0 12 4Z', '#e8503f') + L('M-13 4 A14 14 0 0 0 13 4', '#3d8a45', 5), { transform: `translate(${x} ${y}) rotate(${r})` })),
  P('M-58 10 C-70 -8 -44 -14 -48 -32 C-26 -26 -22 -50 -4 -42 C10 -56 24 -34 42 -36 C42 -18 68 -12 58 6 C72 22 44 28 30 26 C10 38 -20 34 -32 28 C-50 32 -62 24 -58 10Z', '#f2705c', { opacity: 0.94 }),
  E(0, 0, 34, 27, '#3d8a45'), E(0, -2, 28, 21, '#f7f0cf', N), E(0, -2, 24, 17.5, '#e8503f', N),
  ...[[-10, -6], [1, -11], [11, -4], [-4, 4], [8, 6], [-52, -4], [48, -6], [-20, -34], [34, 18]].map(([x, y]) => E(x, y, 2.6, 4, '#2a1d18', N)),
].join('');

const acorn = () => L('M-46 -20 L-14 -6', '#fff', 5, { opacity: 0.75 }) + E(0, 2, 8, 10, '#c98544', { transform: 'rotate(-60)' }) + P('M-10 -6 C-12 -14 4 -18 6 -4Z', '#7a4d2c');

/* ---------- 中世ファンタジー（C） ---------- */
const goblin = () => [
  L('M-8 24 L-12 38 M8 24 L14 37', '#4e7a34', 10, {}), P('M-20 6 C-18 -6 18 -6 20 6 L22 30 L-22 30Z', '#8a5b38'), R(-21, 16, 42, 6, 2, '#4a2f20'),
  P('M-18 -16 C-40 -36 -52 -28 -54 -24 C-46 -8 -30 -6 -18 -4Z', '#6fa348'), P('M28 -14 C46 -34 58 -28 60 -24 C52 -8 40 -6 28 -4Z', '#5f913c'),
  E(6, -14, 28, 23, '#86bd58'), P('M-24 -18 C-24 -46 6 -62 34 -42 C28 -40 34 -26 34 -20 C16 -30 -8 -28 -24 -18Z', '#c4412f'),
  P('M-12 -36 C-2 -46 10 -48 18 -44 C6 -42 -2 -38 -8 -30Z', '#e6705a', N),
  E(1, -13, 7, 7.5, '#fff6c8', N), E(20, -13, 7, 7.5, '#fff6c8', N), E(3, -12, 3.2, 4, '#2a1d18', N), E(22, -12, 3.2, 4, '#2a1d18', N), brow(1, -22), L('M16 -20 L27 -24', '#3a261c', 3.4),
  P('M-4 -1 C6 6 18 5 26 -3 L22 5 C14 11 2 9 -4 -1Z', '#5a2320', N), P('M2 1 L5 7 L8 3Z M16 3 L18 8 L21 1Z', '#fff', N),
  L('M22 14 L36 0', '#86bd58', 10, {}), P('M32 4 C34 -18 44 -34 54 -30 C62 -24 50 -2 40 8Z', '#a5733f'),
].join('');
const wolf = () => [
  P('M-24 8 C-46 4 -58 -14 -60 -26 C-46 -22 -32 -18 -20 -8Z', '#5c6779'),
  L('M-16 20 L-28 37 M18 20 L32 35', '#3d4656', 9, {}), P('M-30 6 C-28 -14 -4 -16 24 -14 L32 14 C14 28 -26 28 -30 6Z', '#75829a'), P('M-20 16 C-4 26 14 24 26 14 L22 22 C8 30 -12 28 -20 16Z', '#c9d2de', N),
  L('M-8 22 L-12 38 M12 22 L12 38', '#4c5769', 9, {}),
  P('M10 -20 L8 -46 L26 -30Z', '#4c5769'), P('M22 -26 L30 -52 L40 -24Z', '#75829a'), P('M4 -10 C6 -32 36 -34 42 -16 L62 -4 C56 10 28 16 14 10 C4 6 2 0 4 -10Z', '#8390a8'),
  P('M22 8 C30 -4 44 -8 62 -4 C56 10 34 14 22 8Z', '#dfe5ec', N), P('M40 7 L43 14 L47 6Z', '#fff'), E(61, -4, 5, 4, '#2a1d18', N), E(32, -13, 6, 5, '#ffd75a', N), E(34, -13, 2.4, 4, '#2a1d18', N), brow(31, -21),
].join('');
const slime = () => [
  P('M-34 36 C-40 6 -20 -20 2 -20 C24 -20 40 8 36 36 C20 42 -20 42 -34 36Z', '#9a5fc9'), P('M-24 32 C-28 12 -14 -8 2 -10 C18 -8 28 12 26 32 C12 36 -12 36 -24 32Z', '#b985e0', { ...N, opacity: 0.8 }),
  E(-12, -2, 8, 6, '#f1e0ff', { ...N, transform: 'rotate(-30 -12 -2)' }), eye(4, 12, 4.6), eye(20, 12, 4.6), L('M8 23 Q13 27 18 22', '#4b2570', 3),
].join('');
const knightBoar = () => potBoar().split(P('M10 -14 C12 -44 54 -44 56 -14Z', '#8d97a3'))[0]
  + P('M-36 0 C-34 -26 -8 -34 14 -30 L12 12 C-10 20 -32 16 -36 0Z', '#8d97a3') + P('M-28 -8 C-22 -22 -8 -26 4 -26 L2 -14 C-10 -14 -20 -10 -28 -8Z', '#d3dbe2', N)
  + [[-26, 6], [-10, 10], [6, 6]].map(([x, y]) => E(x, y, 3.4, 3.4, '#e0b551', N)).join('')
  + P('M12 -12 C14 -34 46 -38 54 -12 L42 -8 L30 -16 L20 -8Z', '#8d97a3') + P('M28 -28 L32 -50 L38 -28Z', '#e0b551');
const archerTower = () => [
  shadow(42, 46),
  P('M-32 46 L-27 0 H27 L32 46Z', '#b9b3a2'), L('M-28 16 H28 M-30 31 H30 M-8 2 V15 M10 17 V30 M-12 32 V45', '#8b8576', 3.4), P('M8 1 H26 L31 45 H14Z', '#6f6a5e', { ...N, opacity: 0.35 }),
  R(-31, -34, 7, 32, 2, '#6b4329'), R(24, -34, 7, 32, 2, '#6b4329'),
  E(0, -15, 16, 16, '#4f8a3c'), E(0, -12, 11, 11, '#f5cfa3'), eye(-4, -13, 2.6), eye(5, -13, 2.6), P('M-17 -18 C-12 -36 12 -36 17 -18 C6 -24 -6 -24 -17 -18Z', '#5fa04a'),
  R(-37, -4, 74, 13, 3, '#9a6a3e'), L('M-20 -3 V8 M0 -3 V8 M20 -3 V8', '#6b4329', 3), 
  P('M-46 -30 C-26 -40 -8 -58 0 -78 C8 -58 26 -40 46 -30Z', '#cf4f38'), P('M-36 -33 C-20 -42 -8 -56 -1 -70 L2 -34Z', '#e97a5c', N), L('M-22 -32 C-12 -42 -4 -54 0 -66 M22 -32 C12 -42 4 -54 0 -66', '#8f2f22', 3),
  L('M0 -78 V-92', '#6b4329', 4), P('M1 -92 L22 -86 L1 -79Z', '#3a6fc0'),
].join('');
const cannonTower = () => [
  shadow(44, 46),
  P('M-36 46 L-33 2 H33 L36 46Z', '#b9b3a2'), L('M-34 16 H34 M-35 31 H35 M-10 3 V15 M12 17 V30 M-14 32 V45', '#8b8576', 3.4), P('M10 3 H32 L35 45 H18Z', '#6f6a5e', { ...N, opacity: 0.35 }),
  P('M-40 4 V-14 H-24 V-6 H-8 V-14 H8 V-6 H24 V-14 H40 V4Z', '#d5cfbe'),
  G(P('M-52 -14 L22 -17 C36 -16 36 14 22 14 L-52 10Z', '#474c57') + P('M-44 -9 L18 -11 L18 -5 L-44 -4Z', '#8d95a5', N) + R(-60, -18, 13, 32, 4, '#5d6470') + R(-18, -17, 8, 32, 2, '#e0b551'), { transform: 'translate(4 -28) rotate(12)' }),
  E(12, -14, 15, 15, '#9a6a3e'), E(12, -14, 5, 5, '#e0b551'),
].join('');
const castle = () => {
  const tower = (x, w, top) => R(x - w / 2, top, w, 48 - top, 3, '#e6ddc6') + P(`M${x + w * 0.15} ${top + 3} H${x + w / 2 - 2} V46 H${x + w * 0.15}Z`, '#a89c80', { ...N, opacity: 0.45 })
    + P(`M${x - w / 2 - 8} ${top + 2} L${x} ${top - 42} L${x + w / 2 + 8} ${top + 2}Z`, '#cf4f38') + P(`M${x - w / 2} ${top - 2} L${x - 1} ${top - 34} L${x + 2} ${top - 2}Z`, '#e97a5c', N) + R(x - 4, top + 14, 8, 15, 4, '#574536', N);
  return shadow(78, 48) + R(-60, 0, 120, 48, 3, '#d8ceb4') + tower(-54, 30, -14) + tower(54, 30, -14) + tower(0, 54, -34) + P('M-15 48 V18 C-15 0 15 0 15 18 V48Z', '#7a4d2c') + L('M0 6 V46', '#54331d', 3);
};
const meteor = () => [
  P('M-62 14 C-80 -10 -46 -16 -56 -46 C-32 -36 -30 -64 -8 -52 C4 -78 24 -48 44 -56 C40 -30 78 -24 62 4 C80 22 50 34 34 30 C10 44 -22 40 -36 32 C-52 36 -68 28 -62 14Z', '#e4572e'),
  P('M-42 12 C-52 -6 -30 -10 -34 -30 C-18 -24 -14 -42 0 -34 C14 -46 20 -26 34 -28 C32 -12 52 -8 42 8 C48 22 26 24 14 24 C-4 30 -36 26 -42 12Z', '#f9a03c', N), E(0, 2, 26, 18, '#ffe38a', N),
  P('M-18 6 L-14 -12 L2 -18 L18 -8 L18 8 L4 17 L-10 15Z', '#6b4a3c'), E(-4, -5, 5, 4, '#a5735a', N), E(8, 5, 4, 3, '#a5735a', N),
  ...[[-76, -30], [70, -44], [82, 4], [-78, 22]].map(([x, y]) => P(`M${x - 8} ${y} L${x} ${y - 9} L${x + 8} ${y - 2} L${x + 3} ${y + 8}Z`, '#6b4a3c')),
].join('');
const arrow = () => L('M-26 -14 L10 4', '#7a4d2c', 5) + P('M18 8 L4 9 L9 -3Z', '#dfe5ec') + P('M-26 -14 L-36 -12 L-32 -22Z', '#d8483c');

/* ---------- 背景 ---------- */
const road = (color, width, o) => `<polyline points="${ROUTE.map(([x, y]) => `${c(x)},${c(y)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"${attrs(o)}/>`;
const nearRoad = (x, y, gap = 58) => ROUTE.some(([ax, ay], i) => {
  const next = ROUTE[i + 1]; if (!next) return false;
  const px = Math.max(Math.min(c(ax), c(next[0])), Math.min(Math.max(c(ax), c(next[0])), x)), py = Math.max(Math.min(c(ay), c(next[1])), Math.min(Math.max(c(ay), c(next[1])), y));
  return Math.hypot(px - x, py - y) < gap;
});
const nearWall = (x, y) => WALLS.some((w) => y > w.y * 100 - 50 && y < w.y * 100 + 115 && x > w.from * 100 - 20 && x < w.to * 100 + 120);
const nearGoal = (x, y) => Math.hypot(x - c(4), y - c(7.7)) < 110;
function scatter(seed, count, draw) {
  const r = rng(seed); let out = '';
  for (let i = 0; i < count; i++) { const x = r() * COLS * 100, y = r() * ROWS * 100; const a = r(), b = r(); if (!nearRoad(x, y) && !nearWall(x, y) && !nearGoal(x, y)) out += draw(x, y, a, b); }
  return out;
}
const flower = (x, y, size, petal, heart = '#ffd34f') => [0, 72, 144, 216, 288].map((d) => E(x + Math.cos(d * Math.PI / 180) * size, y + Math.sin(d * Math.PI / 180) * size, size * 0.72, size * 0.72, petal, N)).join('') + E(x, y, size * 0.6, size * 0.6, heart, N);
const pebbles = (color, seed) => { const r = rng(seed); let s = ''; ROUTE.slice(0, -1).forEach(([x, y], i) => { const [nx, ny] = ROUTE[i + 1]; const len = Math.abs(nx - x) + Math.abs(ny - y); for (let k = 0; k < len * 4; k++) { const t = r(); s += E(c(x + (nx - x) * t) + (r() - 0.5) * 48, c(y + (ny - y) * t) + (r() - 0.5) * 48, 2 + r() * 4, 1.6 + r() * 2.6, color, { opacity: 0.55 }); } }); return s; };

function hedgeRow({ y, from, to }, i) {
  const r = rng(31 + i * 17), n = (to - from + 1) * 2, x0 = from * 100;
  const bumps = [];
  for (let k = 0; k <= n; k++) bumps.push([x0 + 8 + (k * ((to - from + 1) * 100 - 16)) / n, 20 + r() * 7, 25 + r() * 5]);
  const body = (o) => R(x0 + 2, 18, (to - from + 1) * 100 - 4, 74, 18, 'url(#hedge)', o) + bumps.map(([x, by, s]) => E(x, by, s, s * 0.86, 'url(#hedge)', o)).join('');
  let leaves = '';
  for (let k = 0; k < n * 9; k++) { const x = x0 + 6 + r() * ((to - from + 1) * 100 - 12), ly = 4 + r() * 80; leaves += P(`M${x} ${ly} q6 -7 13 -1 q-5 7 -13 1Z`, ly < 38 ? '#a4d46c' : '#3f7d3c', { opacity: ly < 38 ? 0.85 : 0.6, transform: `rotate(${r() * 60 - 30} ${x} ${ly})` }); }
  let blooms = '';
  for (let k = 0; k < n; k++) if (r() > 0.45) blooms += flower(x0 + 25 + k * 50 + r() * 12, 26 + r() * 40, 6, r() > 0.5 ? '#ff9fb2' : '#fff7ee');
  return `<g transform="translate(0 ${y * 100})">${R(x0 + 10, 56, (to - from + 1) * 100 - 6, 48, 22, '#26411f', { opacity: 0.3 })}${G(body(), { stroke: '#2c5130', 'stroke-width': 9 })}${body()}${leaves}${blooms}</g>`;
}
function paperHedge({ y, from, to }, i) {
  const r = rng(7 + i * 5), x0 = from * 100, x1 = (to + 1) * 100;
  const strip = (top, step, depth, fill) => { let d = `M${x0 + 3} 92 V${top}`; for (let x = x0 + 3; x < x1 - 4; x += step) d += ` q${step / 2} ${-depth} ${step} 0`; return P(`${d} V92Z`, fill); };
  const w = x1 - x0 - 6; let out = G(strip(22, w / ((to - from + 1) * 2), 34, '#4f8f6b'), { filter: 'url(#cut)' }) + G(strip(48, w / ((to - from + 1) * 3), 24, '#79b77f'), { filter: 'url(#cut)' });
  for (let x = from + 1; x <= to; x++) out += L(`M${x * 100} 44 V90`, '#4f8f6b', 2.5, { 'stroke-dasharray': '6 6' });
  let blooms = ''; for (let x = from; x <= to; x++) blooms += flower(x * 100 + 24 + r() * 50, 62 + r() * 12, 7.5, ['#f7a8a0', '#fff', '#f6cf6a'][Math.floor(r() * 3)], '#e5785f');
  return `<g transform="translate(0 ${y * 100})">${out}${G(blooms, { filter: 'url(#cutSmall)' })}</g>`;
}
function stoneRow({ y, from, to }, i) {
  const r = rng(91 + i * 13), x0 = from * 100 + 2, x1 = (to + 1) * 100 - 2; let s = '';
  const shades = ['#bdb7a6', '#aaa493', '#c9c3b2', '#b2ac9b'];
  for (let k = 0; k < 3; k++) { let x = x0; const top = 28 + k * 22; while (x < x1 - 1) { let w = 26 + r() * 22; if (x1 - x - w < 18) w = x1 - x; s += R(x + 1, top, w - 2, 21, 5, shades[Math.floor(r() * 4)]) + R(x + 5, top + 3, Math.max(4, w - 14), 4, 2, '#fff', { ...N, opacity: 0.3 }); x += w; } }
  for (let x = x0; x < x1 - 30; x += 50) s += R(x + 5, 6, 32, 24, 5, '#d5cfbe') + R(x + 9, 9, 22, 5, 2, '#fff', { ...N, opacity: 0.45 });
  let ivy = ''; for (let k = 0; k < (to - from + 1) * 9; k++) { const cx = x0 + Math.floor(r() * (to - from + 1)) * 100 + 14 + r() * 26; ivy += E(cx, 26 + r() * 58, 6, 5, r() > 0.5 ? '#6ea24a' : '#4f8038', N); }
  return `<g transform="translate(0 ${y * 100})">${R(x0 + 8, 54, x1 - x0, 48, 8, '#26351c', { opacity: 0.32 })}${R(x0, 26, x1 - x0, 68, 6, '#5d584d')}${G(s, { stroke: '#5d584d', 'stroke-width': 3 })}${ivy}</g>`;
}

/* ---------- 3案 ---------- */
const bar = (rate) => R(-34, -62, 68, 10, 5, '#3b2b22', N) + R(-32, -60, 64 * rate, 6, 3, '#e8503f', N);
function actors(set, wrap) {
  const { small, fast, swarm, boss, tower1, tower2, goal, spell, shot } = set;
  const item = (x, y, art, scale, flip, shade = 32) => at(x, y, (shade ? shadow(shade) : '') + wrap(art), scale, flip);
  return [
    item(2.5, 0.95, small(), 0.92), item(3.75, 0.95, small(), 0.92), item(5.3, 0.95, fast(), 0.92),
    item(3, 2, tower1(), 1.12, false, 0),
    item(4.35, 2.9, boss(), 1.42, true, 44), at(4.35, 2.55, bar(0.7)), item(2.35, 2.95, small(), 0.92, true),
    item(3.68, 2.38, shot(), 0.9, false, 0),
    item(0.75, 4.35, swarm(), 0.82, false), item(1.02, 5.05, swarm(), 0.82, false),
    item(5, 5, tower2(), 1.12, false, 0),
    at(1.55, 6, E(0, 0, 150, 150, '#fff', { opacity: 0.22 }) + E(0, 0, 150, 150, 'none', { stroke: '#fff', 'stroke-width': 5, 'stroke-dasharray': '16 12', opacity: 0.85 })),
    item(3.2, 6, swarm(), 0.82, false), at(1.55, 6, wrap(spell()), 0.98), item(4, 7.75, goal(), 1.05, false, 0),
  ].join('');
}
const GARDEN = { small: rabbit, fast: fox, swarm: hedgehog, boss: potBoar, tower1: squirrelHouse, tower2: pumpkinCannon, goal: greenhouse, spell: melon, shot: acorn };
const MEDIEVAL = { small: goblin, fast: wolf, swarm: slime, boss: knightBoar, tower1: archerTower, tower2: cannonTower, goal: castle, spell: meteor, shot: arrow };
const inked = (color) => (art) => G(art, { stroke: color, 'stroke-width': 4.5, 'stroke-linejoin': 'round' });

const SCENES = {
  a: { name: 'A 生け垣の迷路庭園', draw: () => {
    let lawn = R(0, 0, 800, 900, 0, '#a9d46f'); for (let x = 0; x < COLS; x += 2) lawn += R(x * 100, 0, 100, 900, 0, '#b8df7f');
    return lawn + scatter(5, 90, (x, y, a) => L(`M${x} ${y} l-4 -9 M${x + 4} ${y} l1 -12 M${x + 8} ${y} l5 -8`, '#7fb24d', 3))
      + scatter(23, 60, (x, y, a, b) => flower(x, y, 5 + b * 3, ['#ff9fb2', '#fff', '#ffd76a', '#b9a2f0'][Math.floor(a * 4)], a > 0.5 && a < 0.75 ? '#e88b3a' : '#ffd34f'))
      + road('#8fb95a', 88) + road('#c99b63', 78) + road('#efcf98', 68) + road('#f8e0b2', 40, { opacity: 0.6 }) + pebbles('#c99b63', 3)
      + WALLS.map(hedgeRow).join('') + actors(GARDEN, inked('#4a3226'));
  } },
  b: { name: 'A＋B 紙でできた迷路庭園', draw: () => R(0, 0, 800, 900, 0, '#cfe3b4')
      + G(P('M0 0 H800 V170 C640 230 560 120 380 190 C220 250 120 160 0 220Z', '#dcecc4') + P('M0 900 V700 C140 640 260 760 420 700 C580 640 700 740 800 680 V900Z', '#bcd8a2'), { filter: 'url(#cutFlat)' })
      + scatter(23, 44, (x, y, a, b) => G(flower(x, y, 7 + b * 3, ['#f7a8a0', '#fff', '#f6cf6a'][Math.floor(a * 3)], '#e5785f'), { filter: 'url(#cutSmall)' }))
      + G(road('#fffaf0', 82) + road('#f3ddb3', 70), { filter: 'url(#cutFlat)' }) + road('#dcbf8c', 3, { 'stroke-dasharray': '14 14' })
      + WALLS.map(paperHedge).join('') + actors(GARDEN, (art) => G(art, { filter: 'url(#cut)' }))
      + R(0, 0, 800, 900, 0, '#fff', { filter: 'url(#grain)', opacity: 0.35, style: 'mix-blend-mode:multiply' }) },
  c: { name: 'C 今の中世ファンタジーを描き込む', draw: () => R(0, 0, 800, 900, 0, '#8fb858')
      + scatter(9, 70, (x, y, a, b) => E(x, y, 40 + a * 50, 20 + b * 26, a > 0.5 ? '#a3c868' : '#7ea64a', { opacity: 0.4 }))
      + scatter(5, 120, (x, y) => L(`M${x} ${y} l-4 -9 M${x + 4} ${y} l1 -12 M${x + 8} ${y} l5 -8`, '#648c3a', 3)) + scatter(41, 26, (x, y, a) => flower(x, y, 5, a > 0.5 ? '#fff' : '#ffe07a'))
      + scatter(77, 12, (x, y, a) => E(x + 3, y + 6, 17, 8, '#2c3a1c', { opacity: 0.3 }) + E(x, y, 16, 11, '#a8a293', { stroke: '#5d584d', 'stroke-width': 3 }) + E(x - 4, y - 4, 7, 4, '#d5cfbe'))
      + road('#5f8436', 88) + road('#9a7443', 80) + road('#d9b277', 68) + road('#e8c893', 38, { opacity: 0.65 }) + pebbles('#9a7443', 3)
      + WALLS.map(stoneRow).join('') + actors(MEDIEVAL, inked('#33241c')) },
};
const DEFS = `<defs>
<linearGradient id="hedge" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="95"><stop offset="0" stop-color="#8fcb5c"/><stop offset=".42" stop-color="#67ab4b"/><stop offset=".5" stop-color="#4f9345"/><stop offset="1" stop-color="#356f3a"/></linearGradient>
<filter id="cut" x="-20%" y="-20%" width="150%" height="150%"><feMorphology in="SourceAlpha" operator="dilate" radius="3.2" result="o"/><feFlood flood-color="#fffaf0"/><feComposite in2="o" operator="in" result="edge"/><feMerge result="m"><feMergeNode in="edge"/><feMergeNode in="SourceGraphic"/></feMerge><feDropShadow in="m" dx="5" dy="7" stdDeviation="3.5" flood-color="#3b4a2c" flood-opacity=".45"/></filter>
<filter id="cutFlat" filterUnits="userSpaceOnUse" x="-20" y="-120" width="840" height="1040"><feDropShadow dx="3" dy="4" stdDeviation="3" flood-color="#3b4a2c" flood-opacity=".35"/></filter>
<filter id="cutSmall" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="2" dy="3" stdDeviation="1.5" flood-color="#3b4a2c" flood-opacity=".4"/></filter>
<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".035 .05" numOctaves="4"/><feColorMatrix values="0 0 0 0 .55  0 0 0 0 .48  0 0 0 0 .38  .9 0 0 0 -.3"/></filter>
</defs>`;

const query = new URLSearchParams(location.search);
const size = Number(query.get('size')) || 48;
document.getElementById('note').textContent = `同じ配置を3つの絵柄で描いた見本。1マス${size}px${size === 37 ? '（幅390pxのスマホでの実際の大きさ）' : ''}`;
document.getElementById('main').innerHTML = DEFS && Object.entries(SCENES)
  .filter(([key]) => !query.get('only') || query.get('only') === key)
  .map(([, { name, draw }]) => `<figure><figcaption>${name}</figcaption><svg width="${COLS * size}" height="${ROWS * size}" viewBox="0 0 ${COLS * 100} ${ROWS * 100}" role="img" aria-label="${name}">${DEFS}${draw()}</svg></figure>`).join('');
