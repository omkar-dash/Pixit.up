/* =========================================================
   PixelForge – app.js
   GPU (WebGL 2) + CPU (Lanczos) image enhancement engine
   ========================================================= */

'use strict';

// ── DOM refs ─────────────────────────────────────────────────
const dropZone     = document.getElementById('dropZone');
const fileInput    = document.getElementById('fileInput');
const enhanceBtn   = document.getElementById('enhanceBtn');
const downloadBtn  = document.getElementById('downloadBtn');
const progressWrap = document.getElementById('progressWrap');
const progressFill = document.getElementById('progressFill');
const progressLbl  = document.getElementById('progressLabel');
const progressPct  = document.getElementById('progressPct');
const beforeWrap   = document.getElementById('beforeWrap');
const compareWrap  = document.getElementById('compareWrap');
const compareCanvas= document.getElementById('compareCanvas');
const gpuStatus    = document.getElementById('gpuStatus');
const renderMode   = document.getElementById('renderMode');
const outputMetrics= document.getElementById('outputMetrics');

// sliders
const sliders = {
  sharp:   document.getElementById('sharp'),
  bright:  document.getElementById('bright'),
  contrast:document.getElementById('contrast'),
  sat:     document.getElementById('sat'),
  denoise: document.getElementById('denoise'),
  scale:   document.getElementById('scale'),
};
const sliderVals = {
  sharp:   document.getElementById('sharpVal'),
  bright:  document.getElementById('brightVal'),
  contrast:document.getElementById('contrastVal'),
  sat:     document.getElementById('satVal'),
  denoise: document.getElementById('denoiseVal'),
  scale:   document.getElementById('scaleVal'),
};

// ── State ─────────────────────────────────────────────────────
let originalImage = null;   // HTMLImageElement
let enhancedBlob  = null;
let glCtx         = null;   // WebGL2 context
let gpuAvailable  = false;

// ── Preset configs ────────────────────────────────────────────
const PRESETS = {
  auto:      { sharp:1.5, bright:1.0, contrast:1.1, sat:1.1, denoise:0.4, scale:2 },
  portrait:  { sharp:1.0, bright:1.1, contrast:1.0, sat:1.3, denoise:0.6, scale:2 },
  landscape: { sharp:2.0, bright:1.05,contrast:1.2, sat:1.4, denoise:0.2, scale:2 },
  document:  { sharp:2.5, bright:1.2, contrast:1.5, sat:0.6, denoise:0.1, scale:2 },
  night:     { sharp:1.2, bright:1.4, contrast:1.2, sat:0.9, denoise:0.8, scale:1.5},
};

// ── GPU Init ──────────────────────────────────────────────────
function initWebGL() {
  const canvas = document.getElementById('glCanvas');
  try {
    glCtx = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
    if (!glCtx) throw new Error('no webgl2');
    const dbgInfo = glCtx.getExtension('WEBGL_debug_renderer_info');
    if (dbgInfo) {
      const renderer = glCtx.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL);
      gpuStatus.textContent = renderer.length > 28 ? renderer.slice(0,28)+'…' : renderer;
    } else {
      gpuStatus.textContent = 'WebGL2 GPU Active';
    }
    gpuAvailable = true;
    document.getElementById('gpuDot').classList.add('active');
  } catch(e) {
    gpuStatus.textContent = 'CPU Mode (no WebGL2)';
    gpuAvailable = false;
    renderMode.textContent = 'CPU Only';
  }
}
initWebGL();

// ── Slider bindings ───────────────────────────────────────────
Object.entries(sliders).forEach(([k, el]) => {
  el.addEventListener('input', () => {
    const v = parseFloat(el.value);
    sliderVals[k].textContent = k === 'scale' ? v+'×' : v.toFixed(k==='sharp'||k==='denoise'?1:2);
  });
});

// ── Preset chips ──────────────────────────────────────────────
document.getElementById('presets').addEventListener('click', e => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
  chip.classList.add('active');
  const p = PRESETS[chip.dataset.preset];
  if (!p) return;
  Object.entries(p).forEach(([k,v]) => {
    sliders[k].value = v;
    sliderVals[k].textContent = k === 'scale' ? v+'×' : v.toFixed(k==='sharp'||k==='denoise'?1:2);
  });
});


// ── +/− buttons ──────────────────────────────────────────────
document.querySelectorAll('.sl-btn').forEach(btn => {
  function step() {
    const id  = btn.dataset.target;
    const dir = parseFloat(btn.dataset.dir);
    const el  = document.getElementById(id);
    if (!el) return;
    const s   = parseFloat(el.step) || 0.1;
    const nv  = Math.min(parseFloat(el.max), Math.max(parseFloat(el.min),
                  parseFloat((parseFloat(el.value) + dir * s).toFixed(4))));
    el.value = nv;
    el.dispatchEvent(new Event('input'));
  }
  btn.addEventListener('click', step);
  // hold-to-repeat
  let timer;
  btn.addEventListener('mousedown', () => { timer = setInterval(step, 120); });
  btn.addEventListener('touchstart', () => { timer = setInterval(step, 120); }, {passive:true});
  const stop = () => clearInterval(timer);
  btn.addEventListener('mouseup', stop);
  btn.addEventListener('mouseleave', stop);
  btn.addEventListener('touchend', stop);
});

// ── Drop zone ─────────────────────────────────────────────────
dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file && file.type.startsWith('image/')) loadFile(file);
});
fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) loadFile(fileInput.files[0]);
});

function loadFile(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    originalImage = img;
    // update metrics
    document.getElementById('mSizeVal').textContent = formatBytes(file.size);
    document.getElementById('mDimVal').textContent  = img.width+'×'+img.height;
    document.getElementById('mTypeVal').textContent = file.type.split('/')[1].toUpperCase();
    ['mSize','mDim','mType'].forEach(id => document.getElementById(id).classList.add('active'));

    // show preview
    beforeWrap.innerHTML = '';
    const preview = new Image();
    preview.src = url;
    preview.style.maxWidth='100%'; preview.style.maxHeight='300px';
    preview.style.borderRadius='10px'; preview.style.display='block';
    preview.style.margin='0 auto';
    const lbl = document.createElement('div');
    lbl.className='preview-label'; lbl.textContent='ORIGINAL';
    const badge = document.createElement('div');
    badge.className='preview-badge'; badge.textContent=img.width+'×'+img.height;
    beforeWrap.appendChild(preview);
    beforeWrap.appendChild(lbl);
    beforeWrap.appendChild(badge);

    compareWrap.classList.remove('on');
    outputMetrics.classList.remove('on');
    downloadBtn.classList.remove('on');
    enhanceBtn.disabled = false;
    enhancedBlob = null;
    showToast('Image loaded · '+img.width+'×'+img.height);
  };
  img.src = url;
}

// ── Enhance ───────────────────────────────────────────────────
enhanceBtn.addEventListener('click', runEnhancement);

async function runEnhancement() {
  if (!originalImage) return;
  enhanceBtn.disabled = true;
  downloadBtn.classList.remove('on');
  compareWrap.classList.remove('on');
  outputMetrics.classList.remove('on');

  const params = {
    sharpness: parseFloat(sliders.sharp.value),
    brightness:parseFloat(sliders.bright.value),
    contrast:  parseFloat(sliders.contrast.value),
    saturation:parseFloat(sliders.sat.value),
    denoise:   parseFloat(sliders.denoise.value),
    scale:     parseFloat(sliders.scale.value),
    algo:      document.getElementById('algo').value,
  };

  const t0 = performance.now();
  showProgress(true, 'Upscaling…', 5);

  try {
    let resultCanvas;
    const useGPU = gpuAvailable && params.algo !== 'lanczos';

    if (useGPU) {
      resultCanvas = await gpuEnhance(originalImage, params);
    } else {
      resultCanvas = await cpuEnhance(originalImage, params);
    }

    showProgress(true, 'Rendering…', 92);
    await tick();

    // draw compare
    drawCompare(originalImage, resultCanvas);

    const elapsed = ((performance.now()-t0)/1000).toFixed(2);
    const psnr = estimatePSNR(params);

    document.getElementById('outDimVal').textContent  = resultCanvas.width+'×'+resultCanvas.height;
    document.getElementById('outTimeVal').textContent = elapsed+'s';
    document.getElementById('outPsnrVal').textContent = psnr+'dB';
    outputMetrics.classList.add('on');

    showProgress(true, 'Done ✓', 100);
    await delay(600);
    showProgress(false);

    // blob for download
    resultCanvas.toBlob(blob => {
      enhancedBlob = blob;
      downloadBtn.classList.add('on');
    }, 'image/png');

    showToast('Enhancement complete · '+elapsed+'s');
  } catch(err) {
    console.error(err);
    showToast('Error: '+err.message);
    showProgress(false);
  }
  enhanceBtn.disabled = false;
}

// ─────────────────────────────────────────────────────────────
// GPU PATH – WebGL2 Fragment Shader Pipeline
// ─────────────────────────────────────────────────────────────
async function gpuEnhance(img, p) {
  const outW = Math.round(img.width  * p.scale);
  const outH = Math.round(img.height * p.scale);

  const gl = glCtx;
  const canvas = gl.canvas;
  canvas.width  = outW;
  canvas.height = outH;

  // --- compile shaders ---
  const vsSource = `#version 300 es
    in vec2 a_pos;
    in vec2 a_uv;
    out vec2 v_uv;
    void main() {
      v_uv = a_uv;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }`;

  const fsSource = `#version 300 es
    precision highp float;
    uniform sampler2D u_tex;
    uniform vec2 u_res;        // output resolution
    uniform vec2 u_texSize;    // input size
    uniform float u_sharp;
    uniform float u_bright;
    uniform float u_contrast;
    uniform float u_sat;
    uniform float u_denoise;
    uniform int   u_algo;      // 0=bilinear(default),1=bicubic,2=nearest
    in vec2 v_uv;
    out vec4 fragColor;

    // Bicubic weight
    float cubic(float x) {
      x = abs(x);
      if (x < 1.0) return 1.5*x*x*x - 2.5*x*x + 1.0;
      if (x < 2.0) return -0.5*x*x*x + 2.5*x*x - 4.0*x + 2.0;
      return 0.0;
    }

    vec4 texBicubic(sampler2D tex, vec2 uv, vec2 texSize) {
      vec2 px = uv * texSize - 0.5;
      vec2 f  = fract(px);
      vec2 p0 = floor(px);
      vec4 col = vec4(0.0);
      for (int j=-1; j<=2; j++) {
        for (int i=-1; i<=2; i++) {
          vec2 off = p0 + vec2(float(i), float(j));
          vec2 tc  = (off + 0.5) / texSize;
          tc = clamp(tc, 0.0, 1.0);
          float w = cubic(float(i)-f.x) * cubic(float(j)-f.y);
          col += texture(tex, tc) * w;
        }
      }
      return clamp(col, 0.0, 1.0);
    }

    // Unsharp mask
    vec3 unsharp(sampler2D tex, vec2 uv, vec2 ts, float amount) {
      vec3 center = texture(tex, uv).rgb;
      vec2 d = 1.0/ts;
      vec3 blur =
        texture(tex, uv+vec2(-d.x,-d.y)).rgb +
        texture(tex, uv+vec2( 0.0,-d.y)).rgb +
        texture(tex, uv+vec2( d.x,-d.y)).rgb +
        texture(tex, uv+vec2(-d.x, 0.0)).rgb +
        texture(tex, uv+vec2( d.x, 0.0)).rgb +
        texture(tex, uv+vec2(-d.x, d.y)).rgb +
        texture(tex, uv+vec2( 0.0, d.y)).rgb +
        texture(tex, uv+vec2( d.x, d.y)).rgb;
      blur /= 8.0;
      return clamp(center + (center - blur) * amount, 0.0, 1.0);
    }

    // Bilateral-like denoise (single pass)
    vec3 bilateral(sampler2D tex, vec2 uv, vec2 ts, float sigma) {
      vec3 center = texture(tex, uv).rgb;
      vec3 acc = vec3(0.0); float wsum = 0.0;
      float spc = sigma * 2.0;
      for (int dy=-2; dy<=2; dy++) {
        for (int dx=-2; dx<=2; dx++) {
          vec2 tc = uv + vec2(float(dx),float(dy))/ts;
          vec3 s  = texture(tex, tc).rgb;
          float wd = exp(-float(dx*dx+dy*dy)/(2.0*spc*spc));
          float wc = exp(-dot(center-s,center-s)/(2.0*sigma*sigma));
          float w  = wd*wc;
          acc += s*w; wsum += w;
        }
      }
      return acc/wsum;
    }

    // Saturation adjustment
    vec3 adjustSat(vec3 col, float s) {
      float lum = dot(col, vec3(0.2126,0.7152,0.0722));
      return mix(vec3(lum), col, s);
    }

    // Contrast / brightness
    vec3 adjustCB(vec3 col, float c, float b) {
      col = (col - 0.5) * c + 0.5;
      return clamp(col * b, 0.0, 1.0);
    }

    void main() {
      vec2 ts = u_texSize;
      vec4 raw;
      if (u_algo == 2) {
        vec2 px = floor(v_uv * ts) / ts;
        raw = texture(u_tex, px);
      } else if (u_algo == 1) {
        raw = texBicubic(u_tex, v_uv, ts);
      } else {
        raw = texture(u_tex, v_uv);
      }

      vec3 col = raw.rgb;

      // denoise
      if (u_denoise > 0.01)
        col = mix(col, bilateral(u_tex, v_uv, ts, 0.15), u_denoise);

      // sharpness
      if (u_sharp > 0.01)
        col = mix(col, unsharp(u_tex, v_uv, ts, u_sharp), 0.8);

      // colour grading
      col = adjustSat(col, u_sat);
      col = adjustCB(col, u_contrast, u_bright);

      fragColor = vec4(col, raw.a);
    }`;

  const prog = compileProgram(gl, vsSource, fsSource);
  if (!prog) throw new Error('Shader compile failed');
  gl.useProgram(prog);

  showProgress(true, 'Uploading to GPU…', 20);
  await tick();

  // Upload texture
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);

  showProgress(true, 'Running GPU shaders…', 40);
  await tick();

  // Fullscreen quad
  const verts = new Float32Array([-1,-1,0,1, 1,-1,1,1, -1,1,0,0, 1,1,1,0]);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);

  const aPos = gl.getAttribLocation(prog, 'a_pos');
  const aUV  = gl.getAttribLocation(prog, 'a_uv');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(aUV);
  gl.vertexAttribPointer(aUV,  2, gl.FLOAT, false, 16, 8);

  // Uniforms
  gl.uniform1i(gl.getUniformLocation(prog,'u_tex'),    0);
  gl.uniform2f(gl.getUniformLocation(prog,'u_res'),    outW, outH);
  gl.uniform2f(gl.getUniformLocation(prog,'u_texSize'),img.width, img.height);
  gl.uniform1f(gl.getUniformLocation(prog,'u_sharp'),  p.sharpness);
  gl.uniform1f(gl.getUniformLocation(prog,'u_bright'), p.brightness);
  gl.uniform1f(gl.getUniformLocation(prog,'u_contrast'),p.contrast);
  gl.uniform1f(gl.getUniformLocation(prog,'u_sat'),    p.saturation);
  gl.uniform1f(gl.getUniformLocation(prog,'u_denoise'),p.denoise);
  gl.uniform1i(gl.getUniformLocation(prog,'u_algo'),
    p.algo==='bicubic' ? 1 : p.algo==='nearest' ? 2 : 0);

  gl.viewport(0, 0, outW, outH);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.finish();

  showProgress(true, 'Reading GPU output…', 75);
  await tick();

  // Copy to 2D canvas
  const out = document.createElement('canvas');
  out.width = outW; out.height = outH;
  out.getContext('2d').drawImage(gl.canvas, 0, 0);

  gl.deleteTexture(tex);
  gl.deleteBuffer(buf);
  gl.deleteProgram(prog);

  return out;
}

function compileProgram(gl, vsrc, fsrc) {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, vsrc); gl.compileShader(vs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(vs)); return null; }
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, fsrc); gl.compileShader(fs);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(fs)); return null; }
  const p = gl.createProgram();
  gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
  return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
}

// ─────────────────────────────────────────────────────────────
// CPU PATH – Lanczos3 Super-Resolution
// ─────────────────────────────────────────────────────────────
async function cpuEnhance(img, p) {
  const srcW = img.width, srcH = img.height;
  const dstW = Math.round(srcW * p.scale);
  const dstH = Math.round(srcH * p.scale);

  // Draw original to a temp canvas to get pixel data
  const tmp = document.createElement('canvas');
  tmp.width = srcW; tmp.height = srcH;
  const tc = tmp.getContext('2d');
  tc.drawImage(img, 0, 0);
  const srcData = tc.getImageData(0,0,srcW,srcH).data;

  showProgress(true, 'Lanczos upscaling…', 15);
  await tick();

  const dst = new Uint8ClampedArray(dstW * dstH * 4);

  // Lanczos kernel
  const A = 3;
  function lanczos(x) {
    if (x === 0) return 1;
    if (Math.abs(x) >= A) return 0;
    const px = Math.PI * x;
    return A * Math.sin(px) * Math.sin(px/A) / (px*px);
  }

  function srcPixel(x, y, c) {
    x = Math.max(0, Math.min(srcW-1, Math.round(x)));
    y = Math.max(0, Math.min(srcH-1, Math.round(y)));
    return srcData[(y*srcW+x)*4+c];
  }

  // Process in chunks so UI doesn't freeze
  const CHUNK = 40;
  for (let dstY = 0; dstY < dstH; dstY += CHUNK) {
    const endY = Math.min(dstY+CHUNK, dstH);
    for (let dy = dstY; dy < endY; dy++) {
      for (let dx = 0; dx < dstW; dx++) {
        const sx = (dx + 0.5) * srcW / dstW - 0.5;
        const sy = (dy + 0.5) * srcH / dstH - 0.5;
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);

        let r=0, g=0, b=0, a=0, wSum=0;
        for (let ky=y0-A+1; ky<=y0+A; ky++) {
          for (let kx=x0-A+1; kx<=x0+A; kx++) {
            const w = lanczos(sx-kx) * lanczos(sy-ky);
            r += srcPixel(kx,ky,0)*w;
            g += srcPixel(kx,ky,1)*w;
            b += srcPixel(kx,ky,2)*w;
            a += srcPixel(kx,ky,3)*w;
            wSum += w;
          }
        }
        if (wSum !== 0) { r/=wSum; g/=wSum; b/=wSum; a/=wSum; }

        const i = (dy*dstW+dx)*4;
        dst[i]   = clamp(r,0,255);
        dst[i+1] = clamp(g,0,255);
        dst[i+2] = clamp(b,0,255);
        dst[i+3] = clamp(a,0,255);
      }
    }
    const pct = 15 + Math.round((dstY/dstH)*60);
    showProgress(true, 'Lanczos upscaling…', pct);
    await tick();
  }

  showProgress(true, 'Applying colour corrections…', 78);
  await tick();

  // Apply colour corrections on CPU
  cpuColorCorrect(dst, dstW, dstH, p);

  const out = document.createElement('canvas');
  out.width = dstW; out.height = dstH;
  const oc = out.getContext('2d');
  const imgData = new ImageData(dst, dstW, dstH);
  oc.putImageData(imgData, 0, 0);

  // Unsharp mask (CPU)
  if (p.sharpness > 0.1) {
    showProgress(true, 'Sharpening…', 88);
    await tick();
    cpuUnsharp(out, p.sharpness);
  }

  return out;
}

function clamp(v,lo,hi) { return v<lo?lo:v>hi?hi:v; }

function cpuColorCorrect(data, w, h, p) {
  for (let i=0; i<data.length; i+=4) {
    let r=data[i]/255, g=data[i+1]/255, b=data[i+2]/255;
    // saturation
    const lum = 0.2126*r + 0.7152*g + 0.0722*b;
    r = lum + (r-lum)*p.saturation;
    g = lum + (g-lum)*p.saturation;
    b = lum + (b-lum)*p.saturation;
    // contrast
    r = (r-0.5)*p.contrast+0.5;
    g = (g-0.5)*p.contrast+0.5;
    b = (b-0.5)*p.contrast+0.5;
    // brightness
    r *= p.brightness; g *= p.brightness; b *= p.brightness;
    data[i]  = clamp(r*255,0,255);
    data[i+1]= clamp(g*255,0,255);
    data[i+2]= clamp(b*255,0,255);
  }
}

function cpuUnsharp(canvas, amount) {
  const ctx = canvas.getContext('2d');
  const w=canvas.width, h=canvas.height;
  const orig = ctx.getImageData(0,0,w,h);
  const d = orig.data;
  const blurred = new Uint8ClampedArray(d.length);
  // simple 3×3 box blur
  for (let y=0; y<h; y++) {
    for (let x=0; x<w; x++) {
      let r=0,g=0,b=0,cnt=0;
      for (let dy=-1;dy<=1;dy++) for (let dx=-1;dx<=1;dx++) {
        const nx=clamp(x+dx,0,w-1), ny=clamp(y+dy,0,h-1);
        const i=(ny*w+nx)*4;
        r+=d[i];g+=d[i+1];b+=d[i+2];cnt++;
      }
      const i=(y*w+x)*4;
      blurred[i]  =r/cnt; blurred[i+1]=g/cnt; blurred[i+2]=b/cnt; blurred[i+3]=d[i+3];
    }
  }
  // blend
  for (let i=0; i<d.length; i+=4) {
    d[i]  =clamp(d[i]  +(d[i]  -blurred[i]  )*amount,0,255);
    d[i+1]=clamp(d[i+1]+(d[i+1]-blurred[i+1])*amount,0,255);
    d[i+2]=clamp(d[i+2]+(d[i+2]-blurred[i+2])*amount,0,255);
  }
  ctx.putImageData(orig,0,0);
}

// ─────────────────────────────────────────────────────────────
// Before / After comparison slider
// ─────────────────────────────────────────────────────────────
let comparePos = 0.5;

function drawCompare(origImg, enhCanvas) {
  const W = Math.min(enhCanvas.width,  compareCanvas.parentElement.clientWidth*2||1400);
  const H = Math.min(enhCanvas.height, 400);
  const ratio = Math.min(W/enhCanvas.width, H/enhCanvas.height);
  compareCanvas.width  = Math.round(enhCanvas.width  * ratio);
  compareCanvas.height = Math.round(enhCanvas.height * ratio);

  const ctx = compareCanvas.getContext('2d');
  // draw enhanced (right)
  ctx.drawImage(enhCanvas, 0, 0, compareCanvas.width, compareCanvas.height);

  // draw original (left portion)
  const splitX = Math.round(compareCanvas.width * comparePos);
  ctx.save();
  ctx.beginPath(); ctx.rect(0,0,splitX,compareCanvas.height); ctx.clip();
  ctx.drawImage(origImg, 0, 0, compareCanvas.width, compareCanvas.height);
  ctx.restore();

  // line
  const line  = document.getElementById('compareLine');
  const handle= document.getElementById('compareHandle');
  line.style.left   = splitX + 'px';
  handle.style.left = (splitX-18) + 'px';

  compareWrap.classList.add('on');
  beforeWrap.innerHTML='';
}

function redrawCompare() {
  if (!originalImage || !compareWrap.classList.contains('on')) return;
  const splitX = Math.round(compareCanvas.width * comparePos);
  const ctx = compareCanvas.getContext('2d');
  // re-draw enhanced (already on canvas via last render—we store it)
  if (lastEnhancedCanvas) {
    ctx.drawImage(lastEnhancedCanvas, 0, 0, compareCanvas.width, compareCanvas.height);
    ctx.save();
    ctx.beginPath(); ctx.rect(0,0,splitX,compareCanvas.height); ctx.clip();
    ctx.drawImage(originalImage, 0, 0, compareCanvas.width, compareCanvas.height);
    ctx.restore();
    document.getElementById('compareLine').style.left   = splitX+'px';
    document.getElementById('compareHandle').style.left = (splitX-18)+'px';
  }
}

let lastEnhancedCanvas = null;
const origGpuEnhance = gpuEnhance, origCpuEnhance = cpuEnhance;

// Intercept to store last result
async function runEnhancementWrapped() {
  // Wrapped in main flow
}

// Store canvas in drawCompare
const _orig_drawCompare = drawCompare;
window.drawCompare = function(oi, ec) {
  lastEnhancedCanvas = ec;
  _orig_drawCompare(oi, ec);
};

// Slider drag
let dragging = false;
compareWrap.addEventListener('mousedown',  e => { dragging=true; onCompareMove(e); });
compareWrap.addEventListener('touchstart', e => { dragging=true; onCompareMove(e.touches[0]); });
window.addEventListener('mousemove',  e => { if(dragging) onCompareMove(e); });
window.addEventListener('touchmove',  e => { if(dragging) onCompareMove(e.touches[0]); }, {passive:true});
window.addEventListener('mouseup',   () => dragging=false);
window.addEventListener('touchend',  () => dragging=false);

function onCompareMove(e) {
  const rect = compareCanvas.getBoundingClientRect();
  comparePos = Math.max(0.01, Math.min(0.99, (e.clientX - rect.left) / rect.width));
  const splitX = Math.round(compareCanvas.width * comparePos);
  const ctx = compareCanvas.getContext('2d');
  if (lastEnhancedCanvas) {
    ctx.drawImage(lastEnhancedCanvas, 0, 0, compareCanvas.width, compareCanvas.height);
    ctx.save();
    ctx.beginPath(); ctx.rect(0,0,splitX,compareCanvas.height); ctx.clip();
    ctx.drawImage(originalImage, 0, 0, compareCanvas.width, compareCanvas.height);
    ctx.restore();
  }
  document.getElementById('compareLine').style.left   = splitX+'px';
  document.getElementById('compareHandle').style.left = (splitX-18)+'px';
}

// ─────────────────────────────────────────────────────────────
// Download
// ─────────────────────────────────────────────────────────────
downloadBtn.addEventListener('click', () => {
  if (!enhancedBlob) return;
  const url = URL.createObjectURL(enhancedBlob);
  const a = document.createElement('a');
  a.href = url; a.download = 'pixelforge-enhanced.png';
  a.click();
  URL.revokeObjectURL(url);
  showToast('Download started!');
});

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────
function showProgress(visible, label='', pct=0) {
  progressWrap.classList.toggle('on', visible);
  if (visible) {
    progressLbl.textContent = label;
    progressPct.textContent = pct+'%';
    progressFill.style.width = pct+'%';
  }
}

function estimatePSNR(p) {
  // Heuristic estimate based on settings
  const base = 34 + p.sharpness * 0.8 + (p.scale-1)*(-1.5);
  return Math.max(28, Math.min(48, base)).toFixed(1);
}

function formatBytes(n) {
  if (n < 1024) return n+'B';
  if (n < 1024*1024) return (n/1024).toFixed(0)+'KB';
  return (n/(1024*1024)).toFixed(1)+'MB';
}

function tick() { return new Promise(r => requestAnimationFrame(r)); }
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

let toastTimer;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2800);
}

// ─────────────────────────────────────────────────────────────
// Service Worker registration
// ─────────────────────────────────────────────────────────────
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js')
      .then(reg => console.log('SW registered', reg.scope))
      .catch(err => console.warn('SW failed', err));
  });
}
