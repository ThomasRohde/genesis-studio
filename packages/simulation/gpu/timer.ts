/** GPU time of labelled passes since the last call. Wall time says little on a shared GPU. */
export function passTimer(device: GPUDevice): () => Promise<string> {
  const slots = 1024, set = device.createQuerySet({ type: 'timestamp', count: slots * 2 });
  const resolved = device.createBuffer({ size: slots * 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }), mapped = device.createBuffer({ size: slots * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  let timed: string[] = [];
  const begin = GPUCommandEncoder.prototype.beginComputePass;
  GPUCommandEncoder.prototype.beginComputePass = function (d) {
    if (!d?.label || timed.length >= slots) return begin.call(this, d);
    const i = timed.push(d.label) - 1;
    return begin.call(this, { ...d, timestampWrites: { querySet: set, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 } });
  };
  return async () => {
    const e = device.createCommandEncoder(), n = timed.length;
    if (!n) return 'no passes';
    e.resolveQuerySet(set, 0, n * 2, resolved, 0); e.copyBufferToBuffer(resolved, 0, mapped, 0, slots * 16);
    device.queue.submit([e.finish()]);
    await mapped.mapAsync(GPUMapMode.READ);
    const v = new BigUint64Array(mapped.getMappedRange()), by = new Map<string, number[]>();
    timed.forEach((l, i) => by.set(l, [...(by.get(l) ?? []), Number(v[i * 2 + 1] - v[i * 2]) / 1e6]));
    mapped.unmap(); timed = [];
    return [...by].map(([l, a]) => { a.sort((x, y) => x - y); return `${l} ${a[0].toFixed(2)} best, ${a[a.length >> 1].toFixed(2)} median ms (${a.length})`; }).join('; ');
  };
}
