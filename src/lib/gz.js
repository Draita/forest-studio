// gzip helper: (bytes, new CompressionStream('gzip') | new DecompressionStream('gzip')) -> Blob
export const gz = (b, how) => new Response(new Blob([b]).stream().pipeThrough(how)).blob();
