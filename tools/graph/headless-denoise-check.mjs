/* node tools/graph/headless-denoise-check.mjs : the noise filter of Render mode in tools/headless (scene.mjs --denoise), without a graphics card. Its weights come from the network, which the headless app shut out: the filter failed without a word and never
   finished, so every photo was the bare samples. Here the app's own address goes through the headless fetch (shims.mjs), and the filter built from it runs all its tiles to the end on Dawn's null backend (nothing is computed there: the picture is not looked at). */
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (s, c, next) => next(/oidn-webgpu/.test(c.parentURL ?? '') && s[0] === '.' && !/\.m?js$/.test(s) ? s + '.js' : s, c) }); /* the package names its files without .js; the app gets it through vite */
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const film = readFileSync(new URL('../../src/film.js', import.meta.url), 'utf8'), url = /OIDNW = '([^']+)'/.exec(film)[1] + /OIDNW \+ '(rt_hdr_alb_nrm\.tza)'/.exec(film)[1];
let asked = 0; const net = globalThis.fetch; globalThis.fetch = (...a) => (asked++, net(...a));
await import('../headless/shims.mjs').then(m => (m.installFetch(), m));
let head = null, err = ''; try { const b = new Uint8Array(await (await fetch(url)).arrayBuffer()); head = b[0] === 0xd7 && b[1] === 0x41 && b.length; } catch (e) { err = e.message; }
ok(head > 1e5, `the weights the app asks for arrive: ${head || err}`);
const n = asked; await fetch(url).catch(() => {}); ok(head && asked === n, 'and from the disk the second time');
let shut = false; try { await fetch('https://cdn.jsdelivr.net/npm/other@1.0.0/x.js'); } catch { shut = true; } ok(shut, 'every other address stays shut');
if (head) {
 const { create, globals } = await import('webgpu'); Object.assign(globalThis, globals); globalThis.requestAnimationFrame = f => setTimeout(f, 1); globalThis.cancelAnimationFrame = clearTimeout;
 const gpu = (globalThis.__gpu = create(['backend=null'])) /* held: Dawn dies when it is collected */, device = await (await gpu.requestAdapter()).requestDevice(), { initUNetFromURL } = await import('oidn-webgpu'), W = 1200, H = 800, tex = () => ({ data: device.createTexture({ size: [W, H], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }), width: W, height: H });
 let tiles = 0; const end = await Promise.race([new Promise(async (go, no) => { try { (await initUNetFromURL(url, { device }, { aux: true, hdr: true })).tileExecute({ color: tex(), albedo: tex(), normal: tex(), scheduling: 'animation-frame', progress: () => tiles++, done: () => go('done'), error: no }); } catch (e) { no(e); } }).catch(e => 'failed: ' + e.message), new Promise(go => setTimeout(go, 45000, 'not finished in 45 s'))]);
 ok(end === 'done' && tiles > 1, `the filter goes through a 1200 x 800 picture: ${end}, ${tiles} tiles`);
}
if (bad) console.error('headless-denoise-check: ' + bad + ' failure(s)'); else console.log('headless-denoise-check: ok');
process.exit(bad ? 1 : 0);
