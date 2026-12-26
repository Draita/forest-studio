/* A WebGPU device that draws nothing and counts everything: plain JavaScript objects with the calls three.js makes, so the app runs its real frame loop (Live included, which the null device of Dawn refuses for its low limits)
   and tools can read what a frame asks of the graphics card. Reads back zeros. Used with the environment variable FS_GPU=count (app.mjs), for example by tools/graph/macro-settled-check.mjs.
   GPU.log = the current bucket: { pass name: { draws, tris, insts, pipes, binds, vbufs, passes, dispatches, writes, bytes, texBytes, newBufs, newTex, newGroups, newPipes, newShaders } }; GPU.push(name) / pop(): the pass that work is booked under */
const KEYS = ['passes', 'draws', 'tris', 'insts', 'pipes', 'binds', 'vbufs', 'dispatches', 'writes', 'bytes', 'texWrites', 'texBytes', 'newBufs', 'newTex', 'newGroups', 'newPipes', 'newShaders', 'maps'];
export const GPU = { log: new Map(), stack: ['(outside)'], who: null, asyncMs: 0, passOf: null,
 row(k = this.stack[this.stack.length - 1]) { let r = this.log.get(k); if (!r) this.log.set(k, (r = Object.fromEntries(KEYS.map(q => [q, 0])))); return r; },
 push(n) { this.stack.push(n); }, pop() { this.stack.length > 1 && this.stack.pop(); },
 take() { const l = this.log; this.log = new Map(); return l; } };
const add = (k, v = 1) => { GPU.row()[k] += v; };
const LIM = { maxTextureDimension1D: 16384, maxTextureDimension2D: 16384, maxTextureDimension3D: 2048, maxTextureArrayLayers: 2048, maxBindGroups: 4, maxBindGroupsPlusVertexBuffers: 24, maxBindingsPerBindGroup: 1000, maxDynamicUniformBuffersPerPipelineLayout: 10, maxDynamicStorageBuffersPerPipelineLayout: 8, maxSampledTexturesPerShaderStage: 48, maxSamplersPerShaderStage: 16, maxStorageBuffersPerShaderStage: 16, maxStorageTexturesPerShaderStage: 8, maxUniformBuffersPerShaderStage: 12, maxUniformBufferBindingSize: 65536, maxStorageBufferBindingSize: 2147483644, minUniformBufferOffsetAlignment: 256, minStorageBufferOffsetAlignment: 256, maxVertexBuffers: 8, maxBufferSize: 2147483648, maxVertexAttributes: 30, maxVertexBufferArrayStride: 2048, maxInterStageShaderVariables: 28, maxColorAttachments: 8, maxColorAttachmentBytesPerSample: 128, maxComputeWorkgroupStorageSize: 32768, maxComputeInvocationsPerWorkgroup: 1024, maxComputeWorkgroupSizeX: 1024, maxComputeWorkgroupSizeY: 1024, maxComputeWorkgroupSizeZ: 1024, maxComputeWorkgroupsPerDimension: 65535 };
const FEAT = new Set(['core-features-and-limits', 'depth-clip-control', 'depth32float-stencil8', 'texture-compression-bc', 'indirect-first-instance', 'shader-f16', 'rg11b10ufloat-renderable', 'bgra8unorm-storage', 'float32-filterable', 'float32-blendable', 'clip-distances', 'dual-source-blending', 'subgroups', 'timestamp-query']);
const nop = () => {}, later = v => new Promise(r => setTimeout(() => r(v), GPU.asyncMs));
class Buf { constructor(d) { this.label = d.label ?? ''; this.size = d.size; this.usage = d.usage; this.mapState = d.mappedAtCreation ? 'mapped' : 'unmapped'; if (d.mappedAtCreation) { this.mem = new ArrayBuffer(d.size); add('writes'); add('bytes', d.size); } }
 getMappedRange(o = 0, n) { return this.mem?.slice ? (o === 0 && (n === undefined || n === this.mem.byteLength) ? this.mem : new ArrayBuffer(n ?? this.size - o)) : new ArrayBuffer(n ?? this.size - o); }
 mapAsync() { add('maps'); this.mem = new ArrayBuffer(this.size); this.mapState = 'mapped'; return later(); } unmap() { this.mem = null; this.mapState = 'unmapped'; } destroy() {} }
const dim = s => (Array.isArray(s) || s?.[Symbol.iterator] ? [...s] : [s.width, s.height, s.depthOrArrayLayers]).map(v => v ?? 1);
class Tex { constructor(d) { const [w, h = 1, l = 1] = dim(d.size); Object.assign(this, { label: d.label ?? '', width: w, height: h, depthOrArrayLayers: l, format: d.format, mipLevelCount: d.mipLevelCount ?? 1, sampleCount: d.sampleCount ?? 1, dimension: d.dimension ?? '2d', usage: d.usage }); } createView(d) { return { tex: this, ...d }; } destroy() {} }
const tri = (p, n) => (p?.topology === 'line-list' || p?.topology === 'point-list' ? 0 : p?.topology === 'triangle-strip' ? n - 2 : n / 3);
class Pass { constructor() { add('passes'); } setPipeline(p) { this.p = p; add('pipes'); } setBindGroup() { add('binds'); } setVertexBuffer() { add('vbufs'); } setIndexBuffer() { add('vbufs'); }
 draw(n, i = 1) { add('draws'); add('insts', i); add('tris', tri(this.p, n) * i); GPU.who?.(tri(this.p, n) * i, i); } drawIndexed(n, i = 1) { this.draw(n, i); } drawIndirect() { add('draws'); } drawIndexedIndirect() { add('draws'); }
 dispatchWorkgroups() { add('dispatches'); } dispatchWorkgroupsIndirect() { add('dispatches'); } executeBundles(b) { for (const q of b) for (const [n, i, p] of q.d) (this.p = p), this.draw(n, i); }
 setViewport() {} setScissorRect() {} setStencilReference() {} setBlendConstant() {} beginOcclusionQuery() {} endOcclusionQuery() {} end() {} insertDebugMarker() {} pushDebugGroup() {} popDebugGroup() {} }
class Enc { constructor() {} beginRenderPass() { return new Pass(); } beginComputePass() { return new Pass(); } copyBufferToBuffer() {} copyBufferToTexture() {} copyTextureToBuffer() {} copyTextureToTexture() {} clearBuffer() {} resolveQuerySet() {} writeTimestamp() {} finish() { return {}; } insertDebugMarker() {} pushDebugGroup() {} popDebugGroup() {} }
class Bundle { d = []; setPipeline(p) { this.p = p; } setBindGroup() {} setVertexBuffer() {} setIndexBuffer() {} draw(n, i = 1) { this.d.push([n, i, this.p]); } drawIndexed(n, i = 1) { this.d.push([n, i, this.p]); } finish() { return { d: this.d }; } }
const entries = l => ({ label: l?.label ?? '' });
class Device extends EventTarget {
 constructor(d = {}) { super(); this.limits = { ...LIM }; this.features = new Set(d.requiredFeatures ?? []); this.lost = new Promise(nop); this.adapterInfo = { vendor: 'nvidia', architecture: 'lovelace', description: 'counting device' };
  this.queue = { submit: nop, onSubmittedWorkDone: () => later(), label: '',
   writeBuffer: (b, o, src, so = 0, n) => { const w = src.BYTES_PER_ELEMENT ?? 1, bytes = n === undefined ? src.byteLength - so * w : n * w; add('writes'); add('bytes', bytes); GPU.write?.(b, bytes); },
   writeTexture: (t, src) => { add('texWrites'); add('texBytes', src.byteLength); GPU.tex?.(t, src.byteLength); }, copyExternalImageToTexture: (s, t, z) => { const [w, h = 1] = dim(z); add('texWrites'); add('texBytes', w * h * 4); GPU.tex?.(t, w * h * 4); } }; }
 createBuffer(d) { add('newBufs'); return new Buf(d); } createTexture(d) { add('newTex'); return new Tex(d); } createSampler() { return {}; }
 createBindGroupLayout(d) { return entries(d); } createPipelineLayout(d) { return entries(d); } createBindGroup() { add('newGroups'); return {}; }
 createShaderModule(d) { add('newShaders'); GPU.shader?.(d); return { label: d?.label, getCompilationInfo: async () => ({ messages: [] }) }; } /* GPU.shader(descriptor): tools take the generated WGSL (macro-wgsl-check.mjs compiles it on Dawn's null backend) */
 pipe(d) { add('newPipes'); GPU.pipe?.(d); return { topology: d.primitive?.topology, label: d.label, getBindGroupLayout: () => ({}) }; }
 createRenderPipeline(d) { return this.pipe(d); } createComputePipeline(d) { return this.pipe(d); } createRenderPipelineAsync(d) { return later(this.pipe(d)); } createComputePipelineAsync(d) { return later(this.pipe(d)); }
 createCommandEncoder() { return new Enc(); } createRenderBundleEncoder() { return new Bundle(); } createQuerySet(d) { return { ...d, destroy: nop }; } pushErrorScope() {} popErrorScope() { return later(null); } destroy() {} importExternalTexture() { return {}; }
}
export const gpu = { getPreferredCanvasFormat: () => 'bgra8unorm', wgslLanguageFeatures: new Set(), requestAdapter: async () => ({ limits: { ...LIM }, features: FEAT, info: { vendor: 'nvidia', architecture: 'lovelace' }, isFallbackAdapter: false, requestDevice: async d => new Device(d) }) };
/* books each draw and upload under the pass three.js renders it in: name(renderContext) from the target's name or size and the camera */
export function hookRenderer(R, name) {
 const B = R.backend, w = (o, k, f) => { const g = o[k].bind(o); o[k] = (...a) => f(g, ...a); };
 w(B, 'beginRender', (g, c) => { GPU.push(name(c)); return g(c); });
 w(B, 'finishRender', (g, c) => { try { return g(c); } finally { GPU.pop(); } });
 w(B, 'beginCompute', (g, c) => { GPU.push('compute ' + (Array.isArray(c) ? c.map(q => q.name || '?').join(',') : c.name || c.computeNode?.name || '?').slice(0, 60)); return g(c); });
 w(B, 'finishCompute', (g, c) => { try { return g(c); } finally { GPU.pop(); } });
}
