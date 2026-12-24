// PoC: which WebGPU adapters can automated Chrome reach on this machine, headless and headed?
import { chromium } from 'playwright-core';
import http from 'node:http';
const srv = http.createServer((_, r) => { r.setHeader('content-type','text/html'); r.end('<canvas></canvas>'); }).listen(0,'127.0.0.1');
await new Promise(r=>srv.on('listening',r));
const url = `http://127.0.0.1:${srv.address().port}/`;
const probe = async () => {
  const out = {};
  for (const p of ['high-performance','low-power']) {
    const a = await navigator.gpu?.requestAdapter({ powerPreference: p });
    if (!a) { out[p] = null; continue; }
    out[p] = { vendor:a.info.vendor, arch:a.info.architecture, desc:a.info.description, fallback:a.info.isFallbackAdapter, features:[...a.features].join(' '),
      lim:{ sbuf:a.limits.maxStorageBufferBindingSize, buf:a.limits.maxBufferSize, perStage:a.limits.maxStorageBuffersPerShaderStage, wgs:a.limits.maxComputeWorkgroupStorageSize, inv:a.limits.maxComputeInvocationsPerWorkgroup, tex:a.limits.maxTextureDimension2D } };
  }
  return out;
};
const flags = ['--enable-unsafe-webgpu','--force_high_performance_gpu','--ignore-gpu-blocklist','--disable-dawn-features=timestamp_quantization'];
await Promise.all([['headless',true,[]],['headless+flags',true,flags]].map(async ([n,h,args])=>{
  const t=performance.now();
  try { const b = await chromium.launch({ channel:'chrome', headless:h, args }); const p = await b.newPage(); await p.goto(url);
    console.log(n, b.version(), Math.round(performance.now()-t)+'ms', JSON.stringify(await p.evaluate(probe),null,1)); await b.close();
  } catch(e){ console.log(n,'FAILED',e.message.slice(0,400)); }
}));
srv.close();
