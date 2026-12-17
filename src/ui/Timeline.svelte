<script>
  // Photoshop-style Timeline panel: transport bar, time ruler with a draggable playhead, zoomable / pannable keyframe lanes.
  // Data stays S.anim = { fps, dur, t, keys } (anim.js); a key holds the whole camera, so every camera lane shows the same keys. k.ease is optional (smooth when absent).
  import { tick, onMount } from 'svelte';
  import { ui } from './bridge.svelte.js';
  import { camAt } from '../anim.js';
  let { anim, A, addKey, edit, camKey, setup, render, cancel } = $props();
  let samples = $state(8);
  let fmt = $state('webm');
  let pps = $state(null); /* pixels per second; null = fit the duration */
  let vw = $state(600);
  let sl = $state(0);
  let open = $state(true);
  let sel = $state.raw([]); /* selected keys (the objects in S.anim.keys) */
  let menu = $state.raw(null);
  let box = $state(null);
  let tip = $state(null);
  let hot = false;
  let vEl, cEl;
  const PAD = 14;
  const MAXZ = 4000;
  const a = $derived((ui.v, { ...A(), keys: A().keys.map(k => ({ ...k, ref: k })) }));
  const fr = $derived(1 / a.fps);
  const nf = $derived(Math.max(1, Math.round(a.dur * a.fps)));
  const fit = $derived(Math.max(1, (vw - 2 * PAD) / a.dur));
  const pxs = $derived(pps ?? fit);
  const W = $derived(Math.max(vw, a.dur * pxs + 2 * PAD));
  const X = t => PAD + t * pxs;
  const snap = t => Math.min(a.dur, Math.max(0, Math.round(t * a.fps) / a.fps));
  const at = e => (e.clientX - cEl.getBoundingClientRect().left - PAD) / pxs;
  const pad = n => String(n).padStart(2, '0');
  const fno = t => Math.round(t * a.fps);
  const tc = t => {
    const f = fno(t);
    const s = Math.floor(f / a.fps + 1e-9);
    return `${pad(Math.floor(s / 60))}:${pad(s % 60)}:${pad(Math.round(f - s * a.fps))}`;
  };
  const live = $derived(sel.filter(r => a.keys.some(k => k.ref === r)));
  const isSel = k => live.includes(k.ref);
  const onKey = $derived(a.keys.find(k => Math.abs(k.t - a.t) < fr / 2));
  const cur = $derived(camAt(a.keys, a.t));
  const EASES = [['smooth', 'Smooth (ease in and out)'], ['linear', 'Linear'], ['hold', 'Hold']];
  const easeName = k => EASES.find(e => e[0] === (k.ease ?? 'smooth'))?.[1] ?? 'Smooth';
  const v3 = p => p.map(v => v.toFixed(1)).join('  ');
  const LANES = [
    { id: 'cam', name: 'Camera', val: () => '' },
    { id: 'pos', name: 'Position', sub: 1, val: () => cur ? v3(cur.pos) : '' },
    { id: 'target', name: 'Target', sub: 1, val: () => cur ? v3(cur.target) : '' },
    { id: 'focal', name: 'Focal length', sub: 1, val: () => cur ? `${Math.round(cur.focal)} mm` : '' },
    { id: 'focus', name: 'Focus distance', sub: 1, val: () => cur ? `${cur.focus.toFixed(1)} m` : '' },
  ];
  const lanes = $derived(open ? LANES : LANES.slice(0, 1));
  // ruler: major step >= 64 px from frame or second multiples, minor ticks between; only the visible range
  const ticks = $derived.by(() => {
    const steps = [1, 2, 5, 10].map(n => n * fr).concat([1, 2, 5, 10, 15, 30, 60, 120, 300]).sort((x, y) => x - y);
    const maj = steps.find(s => s * pxs >= 64) ?? 300;
    const mi = Math.max(fr, maj / (maj * pxs >= 160 ? 10 : 5));
    const t1 = Math.min(a.dur, (sl + vw) / pxs);
    const out = [];
    for (let i = Math.max(0, Math.floor((sl - PAD) / pxs / mi)); i * mi <= t1 + 1e-9 && out.length < 800; i++) {
      const t = i * mi;
      const s = Math.floor(t + 1e-9);
      const mj = Math.abs(t / maj - Math.round(t / maj)) < 1e-6;
      const lab = maj >= 1 ? (t >= 60 ? `${Math.floor(t / 60)}:${pad(Math.round(t % 60))}` : `${Math.round(t)}s`) : `${s}:${pad(Math.round((t - s) * a.fps))}f`;
      out.push({ t, mj, lab });
    }
    return out;
  });
  const go = t => {
    anim.pause();
    anim.set(snap(t));
  };
  const keyT = d => {
    const K = a.keys.map(k => k.t);
    const t = d < 0 ? K.filter(t => t < a.t - fr / 2).at(-1) : K.find(t => t > a.t + fr / 2);
    if (t != null) go(t);
  };
  const del = R => {
    if (!R.length) return;
    edit(A => A.keys = A.keys.filter(k => !R.includes(k)));
    sel = [];
  };
  const toggleKey = () => onKey ? del([onKey.ref]) : addKey();
  const setEase = (R, v) => edit(() => R.forEach(k => v === 'smooth' ? delete k.ease : k.ease = v));
  const setCam = R => edit(() => R.forEach(k => Object.assign(k, camKey(), { t: k.t })));
  const act = f => () => {
    f();
    menu = null;
  };
  // pointer drag on the pressed element: move(e) per move, up(e) on release
  function drag(e, move, up) {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const end = ev => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      up?.(ev);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  function rulerDown(e) {
    if (e.button) return;
    go(at(e));
    drag(e, ev => go(at(ev)));
  }
  function keyDown(e, k) {
    e.stopPropagation();
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    if (e.button === 2) {
      if (!isSel(k)) sel = [k.ref];
      menu = { x: e.clientX, y: e.clientY, R: live };
      return;
    }
    if (e.button) return;
    if (add) sel = isSel(k) ? live.filter(r => r !== k.ref) : [...live, k.ref];
    else if (!isSel(k)) sel = [k.ref];
    if (!isSel(k)) return;
    const R = live, t0 = R.map(r => r.t), x0 = e.clientX, lo = -Math.min(...t0), hi = a.dur - Math.max(...t0);
    let dt = 0;
    drag(e, ev => {
      dt = Math.min(hi, Math.max(lo, Math.round((ev.clientX - x0) / pxs * a.fps) / a.fps));
      R.forEach((r, i) => r.t = t0[i] + dt);
      tip = { x: ev.clientX, y: e.clientY, s: `${tc(k.ref.t)}  ${dt >= 0 ? '+' : ''}${fno(dt)} f` };
      anim.set(A().t);
    }, () => {
      tip = null;
      if (dt) edit(A => {
        A.keys = A.keys.filter(q => R.includes(q) || !R.some(r => Math.abs(r.t - q.t) < fr / 2));
        A.keys.sort((p, q) => p.t - q.t);
      });
      else if (!add) sel = [k.ref];
    });
  }
  function laneDown(e) {
    if (e.button === 1) {
      e.preventDefault();
      const x0 = e.clientX, s0 = vEl.scrollLeft;
      return drag(e, ev => vEl.scrollLeft = s0 - (ev.clientX - x0));
    }
    if (e.button === 2) {
      menu = { x: e.clientX, y: e.clientY, R: [] };
      return;
    }
    if (e.button) return;
    const base = e.shiftKey || e.ctrlKey || e.metaKey ? live : [], t0 = at(e);
    sel = base;
    drag(e, ev => {
      const t1 = at(ev), lo = Math.min(t0, t1), hi = Math.max(t0, t1);
      box = { l: X(lo), w: (hi - lo) * pxs };
      sel = [...new Set([...base, ...a.keys.filter(k => k.t >= lo - 1e-9 && k.t <= hi + 1e-9).map(k => k.ref)])];
    }, () => box = null);
  }
  async function zoom(p, xm = vw / 2) {
    const tm = (sl + xm - PAD) / pxs;
    pps = p <= fit * 1.001 ? null : Math.min(MAXZ, p);
    await tick();
    vEl.scrollLeft = PAD + tm * pxs - xm;
  }
  const zl = $derived(Math.log(pxs / fit) / Math.log(Math.max(1.01, MAXZ / fit)));
  // during playback keep the playhead in view (page along)
  $effect(() => {
    const x = X(a.t);
    if (anim.playing && vEl && (x < sl || x > sl + vw - 20)) vEl.scrollLeft = x - 30;
  });
  onMount(() => {
    const wh = e => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey || e.altKey) zoom(pxs * Math.exp(-e.deltaY * .002), e.clientX - vEl.getBoundingClientRect().left);
      else vEl.scrollLeft += e.deltaY + e.deltaX;
    };
    vEl.addEventListener('wheel', wh, { passive: false });
    // keys: , . step a frame (Shift: to the previous / next key), K keys the camera; over the panel also Space play, Home / End, Del, Ctrl A, Esc
    const kd = e => {
      if (e.target.closest?.('input,select,textarea,[contenteditable]') || anim.busy) return;
      const k = e.key.toLowerCase(), ctl = e.ctrlKey || e.metaKey;
      const run = f => {
        e.preventDefault();
        e.stopImmediatePropagation();
        f();
      };
      if ((e.code === 'Comma' || e.code === 'Period') && !ctl && !e.altKey) return run(() => e.shiftKey ? keyT(e.code === 'Comma' ? -1 : 1) : go(a.t + (e.code === 'Comma' ? -fr : fr)));
      if (k === 'k' && !ctl && !e.altKey) return run(() => e.repeat || addKey());
      if (!hot) return;
      if (k === ' ') return run(() => e.repeat || (anim.playing ? anim.pause() : anim.play()));
      if (k === 'home' || k === 'end') return run(() => go(k === 'home' ? 0 : a.dur));
      if ((k === 'delete' || k === 'backspace') && live.length) return run(() => del(live));
      if (ctl && k === 'a') return run(() => sel = a.keys.map(q => q.ref));
      if (k === 'escape' && (menu || live.length)) return run(() => menu ? menu = null : sel = []);
    };
    const pd = e => {
      if (menu && !e.target.closest?.('.tlm')) menu = null;
    };
    addEventListener('keydown', kd, true);
    addEventListener('pointerdown', pd, true);
    return () => {
      vEl.removeEventListener('wheel', wh);
      removeEventListener('keydown', kd, true);
      removeEventListener('pointerdown', pd, true);
    };
  });
</script>

{#snippet ic(d, s)}<svg class="ti" class:s viewBox="0 0 16 16"><path {d} /></svg>{/snippet}
{#snippet nav()}
  <span class="nv">
    <button title="Previous key (Shift ,)" onclick={() => keyT(-1)}>{@render ic('M7 4v8L3 8z')}</button>
    <button class:on={!!onKey} title={onKey ? 'Remove the camera key at the playhead' : 'Key the camera (position, target, focal length, focus) at the playhead (K)'} onclick={toggleKey}>{@render ic('M8 3.5l4.5 4.5L8 12.5 3.5 8z')}</button>
    <button title="Next key (Shift .)" onclick={() => keyT(1)}>{@render ic('M9 4v8l4-4z')}</button>
  </span>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="tlp" onpointerenter={() => hot = true} onpointerleave={() => hot = false}>
  <div class="tlh" data-grip>
    <span class="grip" title="Drag to float the panel; drop it on the bottom edge to dock it again (double-click: float / dock)">{@render ic('M5 3h2v2H5zM9 3h2v2H9zM5 7h2v2H5zM9 7h2v2H9zM5 11h2v2H5zM9 11h2v2H9z')}</span>
    <b class="ttl">Timeline</b>
    <span class="sep"></span>
    <button class="tb" title="Go to first frame (Home)" onclick={() => go(0)}>{@render ic('M3 3h2v10H3zM13 3v10L6 8z')}</button>
    <button class="tb" title="Previous frame (,)" onclick={() => go(a.t - fr)}>{@render ic('M12 3v10L5 8z')}</button>
    <button class="tb play" class:on={(ui.v, anim.playing)} title="Play / pause (Space over the timeline)" onclick={() => anim.playing ? anim.pause() : anim.play()}>{#if (ui.v, anim.playing)}{@render ic('M4 3h3v10H4zM9 3h3v10H9z')}{:else}{@render ic('M4.5 2.5v11L13.5 8z')}{/if}</button>
    <button class="tb" title="Next frame (.)" onclick={() => go(a.t + fr)}>{@render ic('M4 3v10l7-5z')}</button>
    <button class="tb" title="Go to last frame (End)" onclick={() => go(a.dur)}>{@render ic('M11 3h2v10h-2zM3 3v10l7-5z')}</button>
    <button class="tb" class:on={(ui.v, anim.loop)} title="Loop playback" onclick={() => { anim.loop = !anim.loop; ui.v++; }}>{@render ic('M2.5 9V7.5a3 3 0 0 1 3-3h7M10.5 2.5l2 2-2 2M13.5 7v1.5a3 3 0 0 1-3 3h-7M5.5 13.5l-2-2 2-2', 1)}</button>
    <span class="sep"></span>
    <span class="tc" title="Current time (minutes : seconds : frames)">{tc(a.t)}</span>
    <label class="fl" title="Current frame">Frame <input type="number" min="0" max={nf} value={fno(a.t)} onchange={e => go(+e.target.value / a.fps)} /></label>
    <span class="dim">/ {nf}</span>
    <span class="grow"></span>
    <label class="fl" title="Length of the animation in seconds">Duration <input type="number" min=".5" max="600" step=".5" value={a.dur} onchange={e => setup('dur', e.target.value)} /> s</label>
    <label class="fl" title="Frames per second">FPS <input type="number" min="1" max="60" value={a.fps} onchange={e => setup('fps', e.target.value)} /></label>
    <span class="sep"></span>
    {#if ui.tl}
      <span class="dim prog">{ui.tl.m ?? `Rendering frame ${ui.tl.i + 1} / ${ui.tl.n}`}</span>
      <button onclick={cancel}>Cancel</button>
    {:else}
      <label class="fl" title="Path-tracing samples per frame">Samples <input type="number" min="1" max="4096" bind:value={samples} /></label>
      <select bind:value={fmt} title="Output"><option value="webm">WebM video</option><option value="zip">PNG sequence (zip)</option></select>
      <button title="Path-trace every frame ({nf}) to the sample count, denoise, and download" onclick={() => render({ samples, fmt })}>Render animation</button>
    {/if}
    <span class="sep"></span>
    <button class="tb" data-dk="float" title="Float / dock the panel">{@render ic('M2.5 5.5h8v8h-8zM5.5 2.5h8v8', 1)}</button>
    <button class="tb" data-dk="min" title="Collapse / expand the panel"><span class="i-min">{@render ic('M4 6l4 4 4-4', 1)}</span><span class="i-exp">{@render ic('M4 10l4-4 4 4', 1)}</span></button>
  </div>
  <div class="tlBody">
    <div class="tlN">
      <div class="tlZ" title="Zoom (Ctrl + wheel over the lanes; wheel pans, middle-drag pans)">
        <button class="tb" title="Zoom out" onclick={() => zoom(pxs / 1.5)}>{@render ic('M3.5 8h9', 1)}</button>
        <input type="range" min="0" max="1" step=".001" value={zl} oninput={e => zoom(fit * Math.pow(MAXZ / fit, +e.target.value))} />
        <button class="tb" title="Zoom in" onclick={() => zoom(pxs * 1.5)}>{@render ic('M3.5 8h9M8 3.5v9', 1)}</button>
        <button class="tb" title="Fit the whole animation" onclick={() => pps = null}>{@render ic('M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3', 1)}</button>
      </div>
      {#each lanes as l (l.id)}
        <div class="ln" class:sub={l.sub}>
          {#if !l.sub}<button class="car" title={open ? 'Hide the camera properties' : 'Show the camera properties'} onclick={() => open = !open}>{@render ic(open ? 'M4 6l4 4 4-4' : 'M6 4l4 4-4 4', 1)}</button>{/if}
          <span class="nm">{l.name}</span>
          <em title={l.val()}>{l.val()}</em>
          {@render nav()}
        </div>
      {/each}
    </div>
    <div class="tlV" bind:this={vEl} bind:clientWidth={vw} onscroll={() => sl = vEl.scrollLeft}>
      <div class="tlC" bind:this={cEl} style="width:{W}px">
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="tlR" title="Click or drag to move the playhead" onpointerdown={rulerDown}>
          {#each ticks as k}<i class:mj={k.mj} style="left:{X(k.t)}px"></i>{#if k.mj}<span style="left:{X(k.t)}px">{k.lab}</span>{/if}{/each}
          <b class="phh" style="left:{X(a.t)}px"></b>
        </div>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="tlL" onpointerdown={laneDown}>
          {#each lanes as l (l.id)}
            <div class="row" class:sub={l.sub}>
              {#each a.keys as k}
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <i class="kf {k.ease ?? 'smooth'}" class:on={isSel(k)} style="left:{X(k.t)}px" title="Camera key · {tc(k.t)} (frame {fno(k.t)}) · {easeName(k)}&#10;Click: select · Shift-click: add to selection · drag: retime · double-click: go to · right-click: menu" onpointerdown={e => keyDown(e, k)} ondblclick={() => go(k.t)}></i>
              {/each}
              {#if !a.keys.length && !l.sub}<span class="hint" style="left:{sl + 8}px">Frame the camera, then press ◆ or K to add a key</span>{/if}
            </div>
          {/each}
          {#if box}<div class="box" style="left:{box.l}px;width:{box.w}px"></div>{/if}
        </div>
        <div class="post" style="left:{X(a.dur)}px"></div>
        <div class="ph" style="left:{X(a.t)}px"></div>
      </div>
    </div>
  </div>
  {#if menu}
    <div class="tlm" style="left:{Math.min(menu.x, innerWidth - 230)}px;top:{Math.min(menu.y, innerHeight - 220)}px">
      {#if menu.R.length}
        {#if menu.R.length === 1}<button onclick={act(() => go(menu.R[0].t))}>Go to key</button>{/if}
        <button onclick={act(() => setCam(menu.R))}>Set to current camera</button>
        <hr />
        {#each EASES as [v, n]}<button class:chk={menu.R.every(k => (k.ease ?? 'smooth') === v)} onclick={act(() => setEase(menu.R, v))}>{n}</button>{/each}
        <hr />
        <button onclick={act(() => del(menu.R))}>Delete {menu.R.length > 1 ? menu.R.length + ' keys' : 'key'} <kbd>Del</kbd></button>
      {:else}
        <button onclick={act(addKey)}>Add camera key at playhead <kbd>K</kbd></button>
        <button onclick={act(() => sel = a.keys.map(q => q.ref))} disabled={!a.keys.length}>Select all keys <kbd>Ctrl A</kbd></button>
        <button onclick={act(() => pps = null)}>Zoom to fit</button>
      {/if}
    </div>
  {/if}
  {#if tip}<div class="tltip" style="left:{tip.x}px;top:{tip.y}px">{tip.s}</div>{/if}
</div>
