// File > New: the "New scene" dialog, like Photoshop's New Document. Left tabs: Presets (the built-in scenes), Generate (a configurable forest or an Inspire mood), Blank (an empty snow field).
// It needs no engine: it hands a spec ({ type: 'preset' | 'forest' | 'inspire' | 'blank', ... }) to go(spec) and the home screen waits for the engine.
// Generate merges the old "Random forest" dialog and "Inspire me". The map preview is src/ui/mapprev.js.
import { mk } from '../lib/dom.js';
import { icon, snowTile } from '../lib/tiles.js';
import { SCENES } from '../scenes.js';
import { SKY, MOODS } from '../gen/moods.js';
import { FOREST_OPT, SPECIES, SP } from '../gen/forest.js';
import { drawMap, TREE_COL } from './mapprev.js';

const KEY = 'fs-new';
const el = (cx, cy, rx, ry) => `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`;
const RIVER = 'M58 6C26 26 80 44 46 64S58 86 50 94';
const LAKE = el(50, 54, 36, 22);
const IC = {
 flat: 'M6 62H94M14 72H86',
 rolling: 'M6 58Q22 38 38 56T70 54T94 48M6 74Q24 58 40 70T72 68T94 62',
 'round hill': 'M6 80H94M14 80Q50 4 86 80',
 ridge: 'M6 80L26 50L38 60L58 24L72 46L94 80',
 valley: 'M6 26Q30 38 40 68H60Q70 38 94 26M6 80H94',
 basin: 'M8 30Q50 18 92 30M10 36Q14 74 50 76Q86 74 90 36',
 random: 'M20 20H80V80H20zM36 36h1M64 36h1M50 50h1M36 64h1M64 64h1',
 none: 'M8 66H92',
 river: RIVER,
 lake: LAKE,
 both: LAKE + 'M72 10C58 22 78 34 62 44',
 spruce: 'M50 8L70 36H60L78 62H22L40 36H30ZM50 62V92',
 beech: el(50, 36, 28, 26) + 'M50 62V92',
 hornbeam: el(50, 38, 20, 30) + 'M50 68V92',
 birch: 'M50 92V28M50 62L32 42M50 50L68 32M50 74L70 58M50 40L40 22',
 alder: 'M50 10Q82 30 74 62H26Q18 30 50 10M50 62V92',
 auto: 'M50 14V86M14 50H86M26 26L74 74M74 26L26 74',
 s150: 'M40 40H60V60H40Z',
 s300: 'M32 32H68V68H32Z',
 s600: 'M22 22H78V78H22Z',
 s900: 'M10 10H90V90H10Z',
 clear: el(50, 50, 16, 16) + 'M50 12V24M50 76V88M12 50H24M76 50H88M23 23L31 31M69 69L77 77M77 23L69 31M31 69L23 77',
 mist: 'M10 36H90M10 52H78M22 68H90',
 fog: 'M6 28H94M6 42H94M6 56H94M6 70H94',
 snowfall: 'M50 14V86M19 32L81 68M81 32L19 68M42 20L50 28L58 20M42 80L50 72L58 80',
 dawn: 'M8 72H92M26 72A24 24 0 0 1 74 72M50 30V20M24 44L18 38M76 44L82 38',
 morning: 'M8 72H92M30 72A20 20 0 0 1 70 72M50 36V24M28 46L20 38M72 46L80 38M16 60H8M84 60H92',
 midday: el(50, 40, 14, 14) + 'M50 8V16M18 40H26M74 40H82M27 17L33 23M73 17L67 23M8 80H92',
 dusk: 'M8 72H92M30 72A20 20 0 0 1 70 72M20 56H80M30 46H70',
 overcast: 'M26 66Q10 66 12 52Q14 40 28 42Q32 24 52 26Q68 28 70 42Q88 40 88 56Q88 66 74 66Z'
};
const AREAS = [
 [150, '150 m wide', 'Small'],
 [300, '300 m wide', 'Medium'],
 [600, '600 m wide', 'Large'],
 [900, '900 m wide', 'Whole map']
];
const SHAPES = [
 ['flat', 'Flat'],
 ['rolling', 'Rolling'],
 ['round hill', 'Round hill'],
 ['ridge', 'Ridge'],
 ['valley', 'Valley'],
 ['basin', 'Basin'],
 ['random', 'Random']
];
const WATER = [
 ['none', 'None'],
 ['river', 'River'],
 ['lake', 'Lake'],
 ['both', 'River + lake']
];
const WEATHER = [
 ['auto', 'Auto'],
 ['clear', 'Clear'],
 ['mist', 'Mist'],
 ['fog', 'Fog'],
 ['snowfall', 'Snowfall']
];
const SUN = [
 ['auto', 'Auto'],
 ['dawn', 'Dawn'],
 ['morning', 'Morning'],
 ['midday', 'Midday'],
 ['dusk', 'Dusk'],
 ['overcast', 'Overcast']
];
const GROUND = [
 ['flat', 'Flat', 'flat'],
 ['gentle', 'Gentle', 'rolling'],
 ['hilly', 'Hilly', 'ridge']
];
const SPN = { spruce: 'Spruce', beech: 'Beech', hornbeam: 'Hornbeam', birch: 'Birch', alder: 'Alder' };
// species presets: a site-driven mix (the generator places species by height, slope and water) or fixed percentages
const MIXES = [
 ['spruce', 'Spruce forest', { spruce: 85, beech: 3, hornbeam: 0, birch: 12, alder: 0 }],
 ['mixed', 'Mixed', { spruce: 35, beech: 30, hornbeam: 10, birch: 15, alder: 10 }],
 ['broadleaf', 'Broadleaf', { spruce: 8, beech: 45, hornbeam: 27, birch: 10, alder: 10 }],
 ['birch', 'Birch grove', { spruce: 8, beech: 3, hornbeam: 2, birch: 82, alder: 5 }]
];
const MOOD_LABEL = Object.fromEntries(MOODS.map(m => [m, m[0].toUpperCase() + m.slice(1)]));
const DEF = { tab: 'presets', world: 0, preset: 'Return Home', gen: { ...FOREST_OPT, weights: { ...MIXES[1][2] }, seed: 1, style: 'forest' }, blank: { sky: 'cool', ground: 'gentle' } };
const load = () => {
 let s = {};
 try {
  s = JSON.parse(localStorage.getItem(KEY) || '{}');
 } catch {}
 return { ...DEF, ...s, gen: { ...DEF.gen, ...s.gen }, blank: { ...DEF.blank, ...s.blank } };
};
const rnd = a => a[(Math.random() * a.length) | 0];
const treesIn = st => (st.objs || []).reduce((n, o) => n + (o[0] === 'trees' ? (o[1].pts?.length ?? o[1].count ?? 0) : 0), 0);

let D = null;
// thumbs: { name: dataURL } of the cached preset thumbnails; returns { open(go), setThumb(name, data) }
export function newDialog(thumbs = {}) {
 if (D) return D;
 const v = load(),
  th = { ...thumbs },
  tiles = {}; // preset name -> its tile's picture holder
 let go = null,
  prevT = 0,
  body,
  tabs,
  mapC,
  mapInfo,
  warn;
 const root = mk('div', { id: 'nsd', className: 'nsd' }),
  save = () => localStorage.setItem(KEY, JSON.stringify({ tab: v.tab, world: v.world, preset: v.preset, gen: v.gen, blank: v.blank }));
 // a grid of tiles: items [id, name, iconKey?, tip?]; get/set read and write the field
 const grid = (items, get, set, cls = '') => {
  const g = mk('div', { className: 'bgr ' + cls });
  const mark = () => [...g.children].forEach((t, i) => t.classList.toggle('on', items[i][0] === get()));
  items.forEach(([id, name, ic, tip]) =>
   g.append(
    mk('div', { className: 'bt', tabIndex: 0, title: tip || name, onclick: () => (set(id), mark()), onkeydown: e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), set(id), mark()) }, [
     icon(IC[ic ?? id], 36),
     mk('span', { textContent: name })
    ])
   )
  );
  mark();
  g.mark = mark;
  return g;
 };
 const row = (label, ...kids) => mk('div', { className: 'nr' }, [mk('label', { textContent: label }), mk('div', {}, kids)]);
 const sect = (title, ...kids) => {
  const h = mk('div', { className: 'bg', textContent: title }),
   b = mk('div', { className: 'ns-b' }, kids);
  h.onclick = () => (h.classList.toggle('cl'), (b.style.display = h.classList.contains('cl') ? 'none' : ''));
  return mk('div', { className: 'fo' }, [h, b]);
 };
 // a slider with its value
 const rng = (get, set, min, max, step, fmt = x => x) => {
  const o = mk('output'),
   i = mk('input', { type: 'range', min, max, step, value: get() }),
   sync = () => (o.textContent = fmt(+i.value));
  i.oninput = () => (set(+i.value), sync(), changed());
  sync();
  i.sync = () => ((i.value = get()), sync());
  return mk('div', { className: 'rg' }, [i, o]);
 };
 const G = v.gen;
 const changed = () => {
  save();
  const n = G.trees;
  warn.className = 'w' + (n > 4000 ? ' r' : '');
  warn.textContent = n > 4000 ? 'Render may fail: this many trees can exhaust memory in the path tracer.' : n > 2500 ? 'The editor gets slow and renders take long above 2500 trees.' : '';
  clearTimeout(prevT);
  prevT = setTimeout(drawPrev, 90);
 };
 const drawPrev = () => {
  if (v.tab !== 'gen') return;
  const x = mapC.getContext('2d');
  if (G.style !== 'forest') {
   x.fillStyle = '#d9dee2';
   x.fillRect(0, 0, mapC.width, mapC.width);
   x.fillStyle = '#4a545c';
   x.font = '13px "Segoe UI",sans-serif';
   x.textAlign = 'center';
   x.fillText('A framed scene (' + MOOD_LABEL[G.style] + ')', mapC.width / 2, mapC.width / 2 - 6);
   x.fillText('has no map: it is composed around the camera.', mapC.width / 2, mapC.width / 2 + 14);
   x.textAlign = 'start';
   mapInfo.textContent = '';
   return;
  }
  const t0 = performance.now(),
   r = drawMap(mapC, G.seed, opts()),
   dt = Math.round(performance.now() - t0);
  mapInfo.replaceChildren(
   mk('div', { textContent: r ? r.trees.toLocaleString() + ' trees on ' + G.area + ' × ' + G.area + ' m' : 'The preview failed' }),
   mk('div', { className: 'sp' }, SPECIES.filter(k => r?.by[k]).map(k => mk('span', {}, [mk('i', { style: `background:${TREE_COL[k]}` }), `${SPN[k]} ${Math.round((100 * r.by[k]) / r.trees)}%`]))),
   mk('em', { textContent: 'Approximate map (' + dt + ' ms): the terrain and river are redrawn by the engine when you create the scene, so trees by the water can shift.' })
  );
 };
 // options handed to forest(): a species preset keeps the site-driven mix, anything else sends the percentages
 const opts = () => ({ area: G.area, trees: G.trees, shape: G.shape, water: G.water, mix: G.mixPreset || 'custom', weights: G.weights, snow: G.snow, clearings: G.clearings, riverW: G.riverAuto ? 0 : G.riverW, frozen: G.frozen, weather: G.weather, sun: G.sun });
 Object.assign(G, { mixPreset: G.mixPreset === undefined ? 'mixed' : G.mixPreset, riverAuto: G.riverAuto ?? true });

 // ---------- Generate form ----------
  const treeN = mk('input', { type: 'number', min: 50, max: 6000, step: 50, value: G.trees });
 const treeR = rng(
  () => G.trees,
  x => ((G.trees = x), (treeN.value = x)),
  50,
  6000,
  50,
  x => ''
 );
 treeN.onchange = () => ((G.trees = Math.min(6000, Math.max(50, +treeN.value || 50))), (treeN.value = G.trees), treeR.firstChild.value = G.trees, changed());
 warn = mk('div', { className: 'w' });
 const mixRows = {};
 const mixChips = mk('div', { className: 'brec' });
 const setMix = k => {
  G.mixPreset = k;
  if (k) Object.assign(G.weights, MIXES.find(m => m[0] === k)[2]);
  SPECIES.forEach(s => mixRows[s].i.sync());
  [...mixChips.children].forEach(c => c.classList.toggle('on', c.dataset.k === String(k || '')));
 };
 MIXES.forEach(([k, name]) => mixChips.append(mk('button', { className: 'chipb', textContent: name, dataset: { k }, onclick: () => (setMix(k), changed()) })));
 mixChips.append(mk('button', { className: 'chipb', textContent: 'Custom', dataset: { k: '' }, onclick: () => (setMix(null), changed()) }));
 const mixBox = mk('div', { className: 'mix' });
 SPECIES.forEach(s => {
  const i = rng(
   () => G.weights[s],
   x => ((G.weights[s] = x), (G.mixPreset = null), [...mixChips.children].forEach(c => c.classList.toggle('on', c.dataset.k === ''))),
   0,
   100,
   5,
   x => x + '%'
  );
  mixRows[s] = { i: i.firstChild };
  mixBox.append(mk('div', { className: 'mr' }, [mk('i', { style: `background:${TREE_COL[s]}` }), icon(IC[s], 22), mk('span', { textContent: SPN[s] }), i]));
 });
 const riverW = rng(
  () => G.riverW || 6,
  x => ((G.riverW = x), (G.riverAuto = false)),
  4,
  14,
  0.5,
  x => x + ' m'
 );
 const frozen = mk('select', { onchange: () => ((G.frozen = frozen.value), changed()) }, [['auto', 'Automatic'], ['yes', 'Frozen'], ['no', 'Open water']].map(([a, b]) => mk('option', { value: a, textContent: b })));
 frozen.value = G.frozen;
 const clear = rng(
  () => G.clearings,
  x => (G.clearings = x),
  0,
  1,
  0.05,
  x => x.toFixed(2)
 );
 const snow = rng(
  () => G.snow,
  x => (G.snow = x),
  0,
  1,
  0.05,
  x => x.toFixed(2)
 );
 const seed = mk('input', { type: 'number', min: 0, max: 99999, step: 1, value: G.seed, oninput: () => ((G.seed = Math.max(0, Math.floor(+seed.value) || 0)), changed()) });
 const dice = mk('button', { className: 'dice', title: 'A new seed', onclick: () => ((seed.value = G.seed = Math.floor(Math.random() * 100000)), changed()) }, [icon(IC.random, 18)]);
 const style = mk(
  'select',
  { onchange: () => ((G.style = style.value), form.classList.toggle('mood', G.style !== 'forest'), changed()) },
  [mk('option', { value: 'forest', textContent: 'Forest map: the whole landscape' }), mk('optgroup', { label: 'Framed scene examples' }, MOODS.map(m => mk('option', { value: m, textContent: MOOD_LABEL[m] })))]
 );
 style.value = G.style;
 const watW = mk('div', {}, [row('River width', riverW), row('Ice', frozen)]);
 const waterGrid = grid(WATER, () => G.water, x => ((G.water = x), (watW.style.display = x === 'river' || x === 'both' ? '' : 'none'), changed()));
 watW.style.display = G.water === 'river' || G.water === 'both' ? '' : 'none';
 const form = mk('div', { className: 'ns-form' + (G.style !== 'forest' ? ' mood' : '') }, [
  mk('div', { className: 'fo2' }, [row('Style', style)]),
  sect(
   'Size',
   grid(
    AREAS.map(([a, n, t]) => [a, n, 's' + a, t]),
    () => G.area,
    x => ((G.area = x), changed()),
    'sq'
   )
  ),
  sect('Trees', row('Amount', mk('div', { className: 'rg' }, [treeR, treeN])), warn),
  sect('Species', mixChips, mixBox),
  sect(
   'Terrain',
   grid(SHAPES, () => G.shape, x => ((G.shape = x), changed()))
  ),
  sect('Water', waterGrid, watW),
  sect('Clearings and snow', row('Clearings', clear), row('Snow depth', snow)),
  sect(
   'Weather',
   grid(WEATHER, () => G.weather, x => ((G.weather = x), changed()))
  ),
  sect(
   'Time of day',
   grid(SUN, () => G.sun, x => ((G.sun = x), changed()))
  ),
  mk('div', { className: 'fo2' }, [row('Seed', mk('div', { className: 'rg' }, [seed, dice]))])
 ]);
 setMix(G.mixPreset);
 const surprise = () => {
  const mix = rnd([...MIXES.map(m => m[0]), 'custom']),
   w = Object.fromEntries(SPECIES.map(s => [s, 0]));
  [...SPECIES]
   .sort(() => Math.random() - 0.5)
   .slice(0, rnd([2, 3, 3]))
   .forEach(s => (w[s] = 10 + 10 * Math.floor(Math.random() * 8)));
  Object.assign(G, {
   area: rnd([150, 300, 300, 600, 900]),
   trees: Math.min(3000, 100 * Math.round(3 + Math.random() * 20)),
   shape: rnd(SHAPES.map(s => s[0]).filter(s => s !== 'random')),
   water: rnd(['none', 'river', 'lake', 'both', 'none']),
   riverW: 5 + Math.round(Math.random() * 12) / 2,
   riverAuto: false,
   frozen: rnd(['auto', 'yes', 'no']),
   clearings: +(0.15 + Math.random() * 0.6).toFixed(2),
   snow: +Math.random().toFixed(2),
   weather: rnd(WEATHER.map(s => s[0])),
   sun: rnd(SUN.map(s => s[0])),
   seed: Math.floor(Math.random() * 100000),
   style: 'forest'
  });
  if (mix === 'custom') Object.assign(G.weights, w);
  setMix(mix === 'custom' ? null : mix);
  frozen.value = G.frozen;
  watW.style.display = G.water === 'river' || G.water === 'both' ? '' : 'none';
  waterGrid.mark();
  render();
 };

 // ---------- Presets ----------
 const sceneFacts = k => {
  const st = SCENES[k];
  return `${treesIn(st).toLocaleString()} trees · ${st.objs.length} layers`;
 };
 const pvImg = mk('div', { className: 'pv' }),
  pvName = mk('h4'),
  pvFacts = mk('p');
 const showThumb = (k, holder = pvImg, big = false) => {
  holder.replaceChildren(th[k] ? mk('img', { src: th[k], alt: '' }) : snowTile([...k].reduce((a, c) => a + c.charCodeAt(0), 0), big ? 360 : 160, big ? 225 : 100));
 };
 const presetGrid = mk('div', { className: 'bgr big' });
 const setPreset = k => {
  v.preset = k;
  [...presetGrid.children].forEach(t => t.classList.toggle('on', t.dataset.k === k));
  pvName.textContent = k;
  pvFacts.textContent = sceneFacts(k);
  showThumb(k, pvImg, true);
  save();
 };
 Object.keys(SCENES).forEach(k => {
  const pic = mk('div', { className: 'th' });
  tiles[k] = pic;
  showThumb(k, pic);
  presetGrid.append(mk('div', { className: 'bt', dataset: { k }, tabIndex: 0, title: k + ' · ' + sceneFacts(k), onclick: () => setPreset(k), ondblclick: () => create(), onkeydown: e => e.key === 'Enter' && create() }, [pic, mk('span', { textContent: k })]));
 });

 // ---------- Blank ----------
 const B = v.blank;
 const skyPrev = mk('div', { className: 'pv sky' });
 const setSky = () => {
  const s = SKY[B.sky];
  skyPrev.style.background = `linear-gradient(${s[0]}, ${s[1]} 70%, #f4f6f7 70%)`;
  save();
 };
 const skyGrid = mk(
  'div',
  { className: 'bgr big' },
  Object.entries({ cool: 'Cool grey', dawn: 'Dawn', snow: 'Snow haze', pale: 'Pale blue' }).map(([k, n]) =>
   mk('div', { className: 'bt' + (k === B.sky ? ' on' : ''), tabIndex: 0, onclick: e => ((B.sky = k), [...skyGrid.children].forEach(c => c.classList.toggle('on', c === e.currentTarget)), setSky()) }, [
    mk('div', { className: 'th', style: `background:linear-gradient(${SKY[k][0]},${SKY[k][1]})` }),
    mk('span', { textContent: n })
   ])
  )
 );
 const groundGrid = grid(GROUND, () => B.ground, x => ((B.ground = x), save()), 'sq');

 // ---------- shell ----------
 const panels = {
  presets: { a: presetGrid, b: [pvImg, pvName, pvFacts], label: 'Presets', tip: 'Built-in scenes', btn: 'Create' },
  gen: { a: form, b: [mapC = mk('canvas', { width: 330, height: 330, className: 'map' }), (mapInfo = mk('div', { className: 'mi' }))], label: 'Generate', tip: 'A forest from a seed and a few choices', btn: 'Create' },
  blank: { a: mk('div', { className: 'ns-form' }, [sect('Sky', skyGrid), sect('Terrain', groundGrid)]), b: [skyPrev, mk('p', { textContent: 'An empty snow field. Add trees, figures and a camera yourself.' })], label: 'Blank', tip: 'An empty snow field', btn: 'Create' }
 };
 const A = mk('div', { className: 'ns-a' }),
  Bp = mk('div', { className: 'ns-p' }),
  foot = mk('div', { className: 'ns-ft' });
 const okB = mk('button', { className: 'prim', textContent: 'Create' }),
  surpriseB = mk('button', { textContent: 'Surprise me', title: 'Randomize every field', onclick: surprise }),
  cancel = mk('button', { textContent: 'Cancel', onclick: () => close() });
 /* the scene inside the macro world (src/macro): mountains, far forest and skyline round the scene's window; 0 = the scene alone */
 const worldS = mk(
  'select',
  { title: 'Build the scene inside a large world of mountains and forest (slower to start)', onchange: () => ((v.world = +worldS.value), save()) },
  [[0, 'No world'], [2000, '2 km world'], [5000, '5 km world'], [10000, '10 km world']].map(([k, n]) => mk('option', { value: k, textContent: n }))
 );
 worldS.value = v.world;
 foot.append(surpriseB, mk('span', { className: 'grow' }), worldS, cancel, okB);
 Bp.append(mk('div', { className: 'ns-pb' }), foot);
 const render = () => {
  A.replaceChildren(panels[v.tab].a);
  Bp.firstChild.replaceChildren(...panels[v.tab].b);
  [...tabs.children].forEach(t => t.classList.toggle('on', t.dataset.k === v.tab));
  surpriseB.style.display = v.tab === 'gen' ? '' : 'none';
  treeN.value = G.trees;
  treeR.firstChild.value = G.trees;
  seed.value = G.seed;
  style.value = G.style;
  form.classList.toggle('mood', G.style !== 'forest');
  setPreset(v.preset in SCENES ? v.preset : 'Return Home');
  setSky();
  Object.values(panels).forEach(p => p.a.querySelectorAll?.('input[type=range]').forEach(i => i.sync?.()));
  if (v.tab === 'gen') changed();
  else save();
 };
 tabs = mk(
  'div',
  { className: 'ns-t' },
  Object.entries(panels).map(([k, p]) => mk('div', { className: 'nt', dataset: { k }, title: p.tip, textContent: p.label, tabIndex: 0, onclick: () => ((v.tab = k), render()) }))
 );
 const close = () => root.classList.remove('open');
 const create = () => {
  const gen = v.tab === 'gen' && G.style !== 'forest';
  const spec =
   v.tab === 'presets'
    ? { type: 'preset', name: v.preset }
    : v.tab === 'blank'
      ? { type: 'blank', sky: B.sky, ground: B.ground }
      : gen
        ? { type: 'inspire', seed: G.seed, mood: G.style }
        : { type: 'forest', seed: G.seed, opts: opts() };
  spec.world = v.world | 0;
  save();
  close();
  go?.(spec);
 };
 okB.onclick = create;
 root.onkeydown = e => {
  if (e.key === 'Escape') (e.stopPropagation(), close());
  else if (e.key === 'Enter' && !/^(BUTTON|SELECT|TEXTAREA)$/.test(e.target.tagName) && !e.target.closest('.bt')) create();
 };
 root.onclick = e => e.target === root && close();
 root.append(
  mk('div', { className: 'ns', role: 'dialog', ariaLabel: 'New scene' }, [
   mk('div', { className: 'ns-h' }, [mk('span', { textContent: 'New scene' }), mk('b', { textContent: '×', title: 'Close (Esc)', onclick: close })]),
   mk('div', { className: 'ns-body' }, [tabs, A, Bp])
  ])
 );
 document.body.append(root);
 return (D = {
  root,
  open(f, tab) {
   go = f;
   if (tab) v.tab = tab;
   render();
   root.classList.add('open');
   (root.querySelector('.nt.on') ?? root).focus();
  },
  close,
  isOpen: () => root.classList.contains('open'),
  setThumb(k, data) {
   th[k] = data;
   if (tiles[k]) showThumb(k, tiles[k]);
   if (v.preset === k) showThumb(k, pvImg, true);
  }
 });
}
