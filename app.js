/* ============================================================
   FRUIT QUALITY INSPECTOR — app.js
   Browser-side logic for the inspection dashboard
   ============================================================ */

'use strict';

// ── Global State ─────────────────────────────────────────────
const state = {
  imageFile:    null,
  imageData:    null,   // ImageData from original canvas
  imgElement:   null,
  width:        0,
  height:       0,
  detections:   [],     // [{id, class, confidence, box, status}]
  pipelineDone: {upload:false, edge:false, seg:false, detect:false, train:false},
  webcam: {
    stream:    null,
    running:   false,
    frameCount:0,
    lastFPS:   Date.now(),
    fpsCount:  0,
    lastDets:  [],      // persisted across frames so boxes don't flicker
  },
  charts: {
    histogram: null,
    accuracy:  null,
    loss:      null,
  },
};

// ── Fruit classes that the simulated YOLO detects ────────────
const FRUIT_CLASSES = ['orange','apple','banana'];

// ── Colours for bounding boxes ────────────────────────────────
const COLOR_FRESH     = '#00ff88';
const COLOR_DEFECTIVE = '#ff4d6d';

/* ============================================================
   UTILITY HELPERS
   ============================================================ */

function now() {
  return new Date().toLocaleTimeString('en-GB');
}

function toast(msg, type = 'ok') {
  const icons  = { ok:'✅', warn:'⚠️', err:'❌', info:'ℹ️' };
  const tc     = document.getElementById('toastContainer');
  const el     = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span class="toast-icon">${icons[type]||'ℹ️'}</span><span class="toast-msg">${msg}</span><span class="toast-close" onclick="this.parentElement.remove()">×</span>`;
  tc.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function log(msg, type = 'ok') {
  const box = document.getElementById('trainLog');
  const line = document.createElement('div');
  line.className = 'log-line';
  line.innerHTML = `<span class="log-time">${now()}</span><span class="log-msg-${type}">${msg}</span>`;
  box.appendChild(line);
  box.scrollTop = box.scrollHeight;
}

function clearLog() {
  document.getElementById('trainLog').innerHTML = '';
  log('Log cleared.', 'info');
}

function setNav(el) {
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  el.classList.add('active');
}

function scrollToSec(id) {
  document.getElementById(id).scrollIntoView({ behavior:'smooth' });
}

function setPipelineStep(step) {
  for (let i = 1; i <= 7; i++) {
    const el = document.getElementById(`pstep-${i}`);
    if (!el) continue;
    el.classList.remove('active','done');
    if (i < step)  el.classList.add('done');
    if (i === step) el.classList.add('active');
  }
}

function setStatus(msg) {
  document.getElementById('sysStatus').textContent = msg;
}

/* ============================================================
   CANVAS UTILITIES
   ============================================================ */

function clearContainer(id) {
  const c = document.getElementById(id);
  c.innerHTML = '';
  return c;
}

function writeCanvas(containerId, canvasOrImg, label = '') {
  const c = document.getElementById(containerId);
  c.innerHTML = '';
  if (label) {
    const lbl = document.createElement('div');
    lbl.className = 'canvas-label';
    lbl.textContent = label;
    c.appendChild(lbl);
  }
  c.appendChild(canvasOrImg);
}

function imgToCanvas(img) {
  const c = document.createElement('canvas');
  c.width  = img.naturalWidth  || img.width;
  c.height = img.naturalHeight || img.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  return c;
}

/* ============================================================
   SECTION 1 — IMAGE UPLOAD
   ============================================================ */

// Drag & drop
const uploadZone = document.getElementById('uploadZone');
uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.classList.add('drag-over'); });
uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('drag-over'));
uploadZone.addEventListener('drop', e => {
  e.preventDefault();
  uploadZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file && file.type.startsWith('image/')) processFile(file);
  else toast('Please drop a valid image file.', 'warn');
});

function loadImage(event) {
  const file = event.target.files[0];
  if (!file) return;
  processFile(file);
}

function processFile(file) {
  state.imageFile = file;
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      state.imgElement = img;
      state.width  = img.naturalWidth;
      state.height = img.naturalHeight;

      // Draw original
      const origCanvas = imgToCanvas(img);
      writeCanvas('origContainer', origCanvas, 'ORIGINAL');
      state.imageData = origCanvas.getContext('2d').getImageData(0,0,state.width,state.height);

      // Info strip
      document.getElementById('infoFilename').textContent = file.name;
      document.getElementById('infoRes').textContent      = `${state.width} × ${state.height}`;
      document.getElementById('infoSize').textContent     = `${(file.size/1024).toFixed(1)} KB`;
      document.getElementById('infoCh').textContent       = '3 (RGB)';
      document.getElementById('imgInfoStrip').style.display = 'flex';

      // Mirror to other section containers
      mirrorOriginal();

      // Draw histogram
      drawHistogram(state.imageData);

      // Mark pipeline step 1 done
      setPipelineStep(2);
      state.pipelineDone.upload = true;
      document.getElementById('topbarSub').textContent = `Inspecting: ${file.name} (${state.width}×${state.height})`;
      toast(`Image loaded: ${file.name}`, 'ok');
      setStatus('Image ready');
      log(`Image loaded: ${file.name} — ${state.width}×${state.height}`, 'ok');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function mirrorOriginal() {
  ['edgeOrigContainer','segOrigContainer','detectOrigContainer'].forEach(id => {
    const c2 = imgToCanvas(state.imgElement);
    writeCanvas(id, c2);
  });
}

/* ── Histogram ── */
function drawHistogram(imageData) {
  const data = imageData.data;
  const rBins = new Array(32).fill(0);
  const gBins = new Array(32).fill(0);
  const bBins = new Array(32).fill(0);

  for (let i = 0; i < data.length; i += 4) {
    rBins[Math.floor(data[i]   / 8)]++;
    gBins[Math.floor(data[i+1] / 8)]++;
    bBins[Math.floor(data[i+2] / 8)]++;
  }

  const labels = Array.from({length:32}, (_,i) => i*8);

  if (state.charts.histogram) state.charts.histogram.destroy();

  const ctx = document.getElementById('histogramChart').getContext('2d');
  state.charts.histogram = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label:'Red',   data:rBins, backgroundColor:'rgba(255,77,109,0.6)', borderWidth:0 },
        { label:'Green', data:gBins, backgroundColor:'rgba(0,255,136,0.6)', borderWidth:0 },
        { label:'Blue',  data:bBins, backgroundColor:'rgba(79,195,247,0.6)', borderWidth:0 },
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { labels: { color:'#aaa', font:{size:11} } } },
      scales: {
        x: { ticks:{ color:'#666', maxTicksLimit:8 }, grid:{ color:'rgba(255,255,255,0.04)' } },
        y: { ticks:{ color:'#666' }, grid:{ color:'rgba(255,255,255,0.04)' } }
      },
      animation: { duration: 600 }
    }
  });
}

/* ============================================================
   SECTION 2 — EDGE DETECTION
   ============================================================ */

function runEdgeDetection() {
  if (!state.imageData) { toast('Upload an image first!', 'warn'); return; }

  const btn = document.getElementById('btnEdge');
  btn.disabled = true; btn.textContent = '⏳ Processing…';

  setTimeout(() => {
    const { width, height } = state;

    // ── Grayscale ──
    const grayCanvas = document.createElement('canvas');
    grayCanvas.width = width; grayCanvas.height = height;
    const gctx = grayCanvas.getContext('2d');
    gctx.drawImage(state.imgElement, 0, 0);
    const grayImgData = gctx.getImageData(0,0,width,height);
    const data = grayImgData.data;

    const grayArr = new Float32Array(width * height);
    for (let i = 0; i < width * height; i++) {
      const px = i * 4;
      grayArr[i] = 0.299*data[px] + 0.587*data[px+1] + 0.114*data[px+2];
      data[px] = data[px+1] = data[px+2] = grayArr[i];
    }
    gctx.putImageData(grayImgData, 0,0);
    writeCanvas('grayContainer', grayCanvas, 'GRAYSCALE');

    // ── Sobel / Canny approximation ──
    const sigma    = Math.max(1, Math.floor(parseInt(document.getElementById('kernelSize').value)/2));
    const lowT     = parseInt(document.getElementById('edgeLow').value);
    const highT    = parseInt(document.getElementById('edgeHigh').value);
    const edgeArr  = applySobel(grayArr, width, height, lowT, highT);

    const edgeCanvas = document.createElement('canvas');
    edgeCanvas.width = width; edgeCanvas.height = height;
    const ectx = edgeCanvas.getContext('2d');
    const edgeImgData = ectx.createImageData(width, height);
    for (let i = 0; i < edgeArr.length; i++) {
      const val = edgeArr[i] ? 255 : 0;
      edgeImgData.data[i*4]   = val;
      edgeImgData.data[i*4+1] = val;
      edgeImgData.data[i*4+2] = val;
      edgeImgData.data[i*4+3] = 255;
    }
    ectx.putImageData(edgeImgData, 0,0);
    writeCanvas('edgeContainer', edgeCanvas, 'CANNY EDGES');

    // Edge stats
    const edgePx  = edgeArr.reduce((a,v) => a + (v?1:0), 0);
    const density = ((edgePx / (width*height)) * 100).toFixed(2);
    document.getElementById('edgePxCount').textContent = edgePx.toLocaleString();
    document.getElementById('edgeDensity').textContent = density + '%';
    const edgeStatsEl = document.getElementById('edgeStats');
    edgeStatsEl.removeAttribute('style');
    edgeStatsEl.style.display = 'flex';

    setPipelineStep(3);
    state.pipelineDone.edge = true;
    toast('Edge detection complete!', 'ok');
    log(`Canny edges: ${edgePx} edge pixels (${density}% density)`, 'ok');

    btn.disabled = false; btn.textContent = 'Run Edge Detection';
  }, 50);
}

/* Sobel gradient magnitude → thresholded edges */
function applySobel(gray, w, h, low, high) {
  const Gx = [-1,0,1,-2,0,2,-1,0,1];
  const Gy = [-1,-2,-1,0,0,0,1,2,1];
  const mag = new Float32Array(w*h);

  for (let y = 1; y < h-1; y++) {
    for (let x = 1; x < w-1; x++) {
      let gx = 0, gy = 0, ki = 0;
      for (let ky = -1; ky <= 1; ky++) for (let kx = -1; kx <= 1; kx++) {
        const v = gray[(y+ky)*w + (x+kx)];
        gx += v * Gx[ki];
        gy += v * Gy[ki];
        ki++;
      }
      mag[y*w+x] = Math.sqrt(gx*gx + gy*gy);
    }
  }

  // Double threshold
  const edge = new Uint8Array(w*h);
  for (let i = 0; i < mag.length; i++) {
    if (mag[i] >= high) edge[i] = 1;
    else if (mag[i] >= low) edge[i] = 1; // simplified — keep weak edges
  }
  return edge;
}

/* ============================================================
   IMAGE ANALYSIS HELPERS (HSV, fruit detection, NMS)
   ============================================================ */

/** RGB → HSV.  h ∈ [0,360)  s,v ∈ [0,1] */
function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d   = max - min;
  let h = 0, s = max === 0 ? 0 : d / max, v = max;
  if (d !== 0) {
    if (max === r)      h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else                h = ((r - g) / d + 4) / 6;
  }
  return { h: h * 360, s, v };
}

/**
 * Returns true if the HSV values represent a plausible fruit colour.
 * Covers: red-orange (0-38°), yellow (38-72°), green (72-165°), purple (270-325°).
 * Requires some saturation and brightness — excludes grey/white/black backgrounds.
 */
function isFruitPixel(h, s, v) {
  if (s < 0.18 || v < 0.12) return false;
  return (
    (h >= 0   && h <= 38)  ||
    (h >= 320 && h <= 360) ||
    (h >= 38  && h <= 72)  ||
    (h >= 72  && h <= 165) ||
    (h >= 270 && h <= 320)
  );
}

/** Map dominant hue to a human-readable fruit class name */
function classifyFruitByHue(h, s, v) {
  if (h <= 18 || h >= 330) return 'apple';
  if (h <= 38)             return 'orange';
  if (h <= 72)             return 'banana';
  if (h <= 165)            return 'lime';
                           return 'grape';
}

/** IoU between two boxes [x1,y1,x2,y2] */
function boxIoU([ax1,ay1,ax2,ay2], [bx1,by1,bx2,by2]) {
  const ix1 = Math.max(ax1,bx1), iy1 = Math.max(ay1,by1);
  const ix2 = Math.min(ax2,bx2), iy2 = Math.min(ay2,by2);
  if (ix2 <= ix1 || iy2 <= iy1) return 0;
  const inter = (ix2-ix1)*(iy2-iy1);
  return inter / ((ax2-ax1)*(ay2-ay1) + (bx2-bx1)*(by2-by1) - inter);
}

/** Greedy NMS — keeps highest-density box and suppresses overlapping ones */
function applyNMS(boxes, iouThresh = 0.35) {
  if (!boxes.length) return [];
  boxes.sort((a, b) => b.density - a.density);
  const kept = [], suppressed = new Set();
  for (let i = 0; i < boxes.length; i++) {
    if (suppressed.has(i)) continue;
    kept.push(boxes[i]);
    for (let j = i+1; j < boxes.length; j++) {
      if (!suppressed.has(j) && boxIoU(boxes[i].box, boxes[j].box) > iouThresh)
        suppressed.add(j);
    }
  }
  return kept;
}

/* ============================================================
   SECTION 3 — GRABCUT SEGMENTATION (HSV-based)
   ============================================================ */

function runSegmentation() {
  if (!state.imgElement) { toast('Upload an image first!', 'warn'); return; }

  const btn = document.getElementById('btnSeg');
  btn.disabled = true; btn.textContent = '⏳ Segmenting…';

  setTimeout(() => {
    const { width: W, height: H } = state;
    const marginPct = parseInt(document.getElementById('segMargin').value);
    const sens      = parseInt(document.getElementById('segSens').value) / 100;

    // ── Draw source into temp canvas ──
    const tmp = document.createElement('canvas');
    tmp.width = W; tmp.height = H;
    tmp.getContext('2d').drawImage(state.imgElement, 0, 0);
    const px = tmp.getContext('2d').getImageData(0, 0, W, H).data;

    // ── Step 1: Sample background from the outer edge RING ──
    // Use a ring that is `edgeFrac` fraction of each side
    const edgeFrac = Math.max(0.05, marginPct / 100);
    const edgeW = Math.max(4, Math.floor(W * edgeFrac));
    const edgeH = Math.max(4, Math.floor(H * edgeFrac));

    let bgHSum=0, bgSSum=0, bgVSum=0, bgN=0;
    for (let y=0; y<H; y++) {
      for (let x=0; x<W; x++) {
        if (x < edgeW || x >= W-edgeW || y < edgeH || y >= H-edgeH) {
          const i = (y*W+x)*4;
          const { h, s, v } = rgbToHsv(px[i], px[i+1], px[i+2]);
          bgHSum += h; bgSSum += s; bgVSum += v; bgN++;
        }
      }
    }
    const bgH = bgHSum/bgN, bgS = bgSSum/bgN, bgV = bgVSum/bgN;

    // ── Step 2: Build per-pixel label map ──
    // GrabCut labels: 0=definite bg, 1=probable bg, 2=probable fg, 3=definite fg
    const labels = new Uint8Array(W * H);
    // Sensitivity maps to how wide the "background colour" tolerance is
    const hTol = 30 + (1-sens)*40;  // hue tolerance in degrees
    const svTol = 0.2 + (1-sens)*0.25; // sat/val tolerance

    for (let y=0; y<H; y++) {
      for (let x=0; x<W; x++) {
        const idx = y*W+x;
        const i = idx*4;
        const { h, s, v } = rgbToHsv(px[i], px[i+1], px[i+2]);

        // Angular hue difference (wraps at 360)
        const hdiff = Math.min(Math.abs(h-bgH), 360-Math.abs(h-bgH));
        const sdiff = Math.abs(s-bgS);
        const vdiff = Math.abs(v-bgV);

        const isBgLike = hdiff < hTol && sdiff < svTol && vdiff < svTol;
        const isEdge   = x<edgeW || x>=W-edgeW || y<edgeH || y>=H-edgeH;

        if (isEdge && isBgLike)       labels[idx] = 0; // definite bg
        else if (isEdge && !isBgLike) labels[idx] = 1; // probable bg
        else if (!isBgLike)           labels[idx] = 3; // probable/definite fg
        else                          labels[idx] = 1; // probable bg inside
      }
    }

    // ── Step 3: Simple morphological dilation on fg (fill small holes) ──
    const dilated = new Uint8Array(W * H);
    const dilR = Math.max(2, Math.floor(Math.min(W,H) * 0.012));
    for (let y=0; y<H; y++) {
      for (let x=0; x<W; x++) {
        if (labels[y*W+x] >= 2) { dilated[y*W+x] = 3; continue; }
        let hasFg = false;
        outer:
        for (let dy=-dilR; dy<=dilR; dy++) {
          for (let dx=-dilR; dx<=dilR; dx++) {
            const nx=x+dx, ny=y+dy;
            if (nx>=0&&nx<W&&ny>=0&&ny<H && labels[ny*W+nx]>=2) { hasFg=true; break outer; }
          }
        }
        dilated[y*W+x] = hasFg ? 2 : labels[y*W+x];
      }
    }

    // ── Step 4: Build mask & result canvases ──
    const maskCanvas   = document.createElement('canvas');
    maskCanvas.width   = W; maskCanvas.height = H;
    const mctx  = maskCanvas.getContext('2d');
    const mdata = mctx.createImageData(W, H);

    const resCanvas   = document.createElement('canvas');
    resCanvas.width   = W; resCanvas.height = H;
    const rctx  = resCanvas.getContext('2d');
    const rdata = rctx.createImageData(W, H);

    // GrabCut colour map: 0=dark, 1=dim blue, 2=cyan, 3=bright green
    const maskColors = [
      [20, 20, 30],        // definite bg — near-black
      [30, 60, 100],       // probable bg — dark blue
      [79, 195, 247],      // probable fg — cyan (#4fc3f7)
      [0,  255, 136],      // definite fg — green (#00ff88)
    ];

    for (let y=0; y<H; y++) {
      for (let x=0; x<W; x++) {
        const idx = y*W+x;
        const i   = idx*4;
        const lbl = dilated[idx];
        const [mr,mg,mb] = maskColors[lbl];
        mdata.data[i]=mr; mdata.data[i+1]=mg; mdata.data[i+2]=mb; mdata.data[i+3]=255;

        // Result image: show original pixels for fg (label>=2), dark bg otherwise
        if (lbl >= 2) {
          rdata.data[i]=px[i]; rdata.data[i+1]=px[i+1]; rdata.data[i+2]=px[i+2]; rdata.data[i+3]=255;
        } else {
          rdata.data[i]=18; rdata.data[i+1]=18; rdata.data[i+2]=26; rdata.data[i+3]=255;
        }
      }
    }

    mctx.putImageData(mdata, 0, 0);
    rctx.putImageData(rdata, 0, 0);

    const fgPx   = dilated.filter(v => v >= 2).length;
    const fgPct  = ((fgPx/(W*H))*100).toFixed(1);

    writeCanvas('maskContainer',    maskCanvas, 'GRABCUT MASK — Color Labels');
    writeCanvas('segResultContainer', resCanvas, 'SEGMENTED FOREGROUND');

    setPipelineStep(4);
    state.pipelineDone.seg = true;
    toast('GrabCut segmentation complete!', 'ok');
    log(`GrabCut: ${fgPx.toLocaleString()} fg pixels (${fgPct}% of image) extracted`, 'ok');

    btn.disabled = false; btn.textContent = 'Run Segmentation';
  }, 60);
}

/* ============================================================
   SECTION 4 — OBJECT DETECTION (SIMULATED YOLO)
   ============================================================ */

function runDetection() {
  if (!state.imgElement) { toast('Upload an image first!', 'warn'); return; }

  const btn = document.getElementById('btnDetect');
  btn.disabled = true; btn.textContent = '⏳ Detecting…';
  setStatus('Running YOLO…');

  setTimeout(() => {
    const { width, height } = state;
    const confThresh = parseInt(document.getElementById('confThresh').value) / 100;

    // ── Simulate detections via colour analysis ──
    state.detections = simulateYOLO(state.imageData, width, height, confThresh);

    // ── Draw result canvas ──
    const resultCanvas = document.createElement('canvas');
    resultCanvas.width=width; resultCanvas.height=height;
    const ctx = resultCanvas.getContext('2d');
    ctx.drawImage(state.imgElement,0,0);

    state.detections.forEach(det => {
      const { id, cls, conf, box, status } = det;
      const [x1,y1,x2,y2] = box;
      const color = status === 'Fresh' ? COLOR_FRESH : COLOR_DEFECTIVE;

      // Box
      ctx.strokeStyle = color;
      ctx.lineWidth   = 3;
      ctx.strokeRect(x1,y1,x2-x1,y2-y1);

      // Label bg
      const label = `${cls} ${id} | ${status} ${(conf*100).toFixed(0)}%`;
      ctx.font = 'bold 13px Inter, sans-serif';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = color;
      ctx.fillRect(x1, y1-26, tw+16, 26);

      // Label text
      ctx.fillStyle = '#000';
      ctx.fillText(label, x1+8, y1-8);
    });

    writeCanvas('detectResultContainer', resultCanvas, 'YOLO DETECTION');

    // ── Stats ──
    const fresh     = state.detections.filter(d=>d.status==='Fresh').length;
    const defective = state.detections.filter(d=>d.status==='Defective').length;
    const avgConf   = state.detections.length
      ? (state.detections.reduce((a,d)=>a+d.conf,0)/state.detections.length*100).toFixed(0)+'%'
      : '–';

    document.getElementById('totalDetected').textContent = state.detections.length;
    document.getElementById('freshCount').textContent    = fresh;
    document.getElementById('defectCount').textContent   = defective;
    document.getElementById('avgConfidence').textContent = avgConf;

    // ── Table ──
    const tbody = document.getElementById('detectTableBody');
    tbody.innerHTML = '';
    if (state.detections.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">No fruits detected. Try adjusting confidence threshold.</td></tr>';
    } else {
      state.detections.forEach(det => {
        const statusBadge = det.status==='Fresh'
          ? `<span class="badge badge-green">✅ Fresh</span>`
          : `<span class="badge badge-red">❌ Defective</span>`;
        const barColor = det.status==='Fresh' ? 'bar-fill-green' : 'bar-fill-red';
        const pct = (det.conf*100).toFixed(0);
        tbody.innerHTML += `
          <tr>
            <td class="td-mono">#${det.id}</td>
            <td><span class="badge badge-blue">${det.cls}</span></td>
            <td>${statusBadge}</td>
            <td class="td-mono">${pct}%</td>
            <td class="td-mono" style="font-size:0.7rem;">[${det.box.join(', ')}]</td>
            <td style="min-width:160px;">
              <div class="confidence-bar">
                <div class="bar-track"><div class="bar-fill ${barColor}" style="width:${pct}%"></div></div>
                <span class="bar-value">${pct}%</span>
              </div>
            </td>
          </tr>`;
      });
    }

    // Update report section
    updateReport();

    setPipelineStep(5);
    state.pipelineDone.detect = true;
    toast(`Detected ${state.detections.length} fruit(s)!`, 'ok');
    log(`YOLO detection: ${state.detections.length} object(s) — Fresh:${fresh} Defective:${defective}`, 'ok');
    setStatus('Detection done');

    btn.disabled = false; btn.textContent = 'Run Detection';
  }, 80);
}

/* ============================================================
   IMPROVED YOLO SIMULATION
   Pipeline:
     1. Build per-pixel HSV fruit mask
     2. Accumulate fruit density in adaptive grid cells
     3. Union-Find connected-component merging
     4. Generate bounding box per blob
     5. Non-maximum suppression
     6. Classify each box by dominant hue
   ============================================================ */
function simulateYOLO(imgData, w, h, confThreshold) {
  const data = imgData.data;

  // ── 1. Adaptive cell size: ~8–12 cells along shortest dimension ──
  const cellSize = Math.max(24, Math.floor(Math.min(w, h) / 10));
  const cols     = Math.ceil(w / cellSize);
  const rows     = Math.ceil(h / cellSize);
  const nCells   = cols * rows;

  // Per-cell accumulators
  const cellFruit = new Float32Array(nCells); // fruit pixel count
  const cellVivid = new Float32Array(nCells); // s>0.55 & v>0.40 — clear freshness signal
  const cellHue   = new Float32Array(nCells);
  const cellSat   = new Float32Array(nCells);
  const cellVal   = new Float32Array(nCells);
  const cellTotal = new Int32Array(nCells);

  // ── 2. Per-pixel HSV analysis ──
  // Sub-sample every 2px to keep it fast for large images
  const step = Math.max(1, Math.floor(Math.min(w, h) / 300));
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const pi  = (y * w + x) * 4;
      const { h: hue, s: sat, v: val } = rgbToHsv(data[pi], data[pi+1], data[pi+2]);
      const ci  = Math.floor(y / cellSize) * cols + Math.floor(x / cellSize);
      if (ci >= nCells) continue;
      cellTotal[ci] += step * step;
      if (isFruitPixel(hue, sat, val)) {
        cellFruit[ci] += step * step;
        cellHue[ci]   += hue * step * step;
        cellSat[ci]   += sat * step * step;
        cellVal[ci]   += val * step * step;
        // Vivid pixels: clearly saturated + bright — robust freshness discriminator
        if (sat > 0.55 && val > 0.40) cellVivid[ci] += step * step;
      }
    }
  }

  // ── 3. Mark cells above density threshold as fruit cells ──
  // Lower threshold so shadow/edge cells don’t break blob continuity
  const DENSITY_THRESH = Math.max(0.15, 0.35 - confThreshold * 0.20);
  const isFruitCell = new Uint8Array(nCells);
  for (let ci = 0; ci < nCells; ci++) {
    const total = cellTotal[ci];
    if (total > 0 && cellFruit[ci] / total >= DENSITY_THRESH) {
      isFruitCell[ci] = 1;
    }
  }

  // ── 3b. Bridge pass (morphological closing in grid space) ──
  // A single row/column of non-fruit cells sandwiched between fruit cells
  // (e.g. from a watermark or shadow stripe) gets filled in to prevent blob splits.
  const bridged = new Uint8Array(nCells);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ci = r * cols + c;
      if (isFruitCell[ci]) { bridged[ci] = 1; continue; }
      if (c > 0 && c < cols-1 && isFruitCell[ci-1] && isFruitCell[ci+1]) { bridged[ci]=1; continue; }
      if (r > 0 && r < rows-1 && isFruitCell[ci-cols] && isFruitCell[ci+cols]) { bridged[ci]=1; continue; }
    }
  }

  // ── 4. Union-Find over BRIDGED cells ──
  const parent = Array.from({ length: nCells }, (_, i) => i);
  function find(i) { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; }
  function union(a, b) { a = find(a); b = find(b); if (a !== b) parent[a] = b; }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ci = r * cols + c;
      if (!bridged[ci]) continue;
      if (c + 1 < cols && bridged[ci + 1])                        union(ci, ci + 1);
      if (r + 1 < rows && bridged[ci + cols])                      union(ci, ci + cols);
      if (c + 1 < cols && r + 1 < rows && bridged[ci + cols + 1]) union(ci, ci + cols + 1);
    }
  }

  // ── 5. Group cells by component root ──
  const groups = new Map();
  for (let ci = 0; ci < nCells; ci++) {
    if (!bridged[ci]) continue; // use bridged so bridge cells are part of groups
    const root = find(ci);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(ci);
  }

  // ── 6. Build one candidate box per component ──
  const candidates = [];
  groups.forEach(cells => {
    let minR=rows, maxR=-1, minC=cols, maxC=-1;
    let wHue=0, wSat=0, wVal=0, wDens=0;
    let totalFruitPx = 0, totalVividPx = 0;

    cells.forEach(ci => {
      const r = Math.floor(ci / cols), c = ci % cols;
      minR = Math.min(minR, r); maxR = Math.max(maxR, r);
      minC = Math.min(minC, c); maxC = Math.max(maxC, c);
      const fc   = cellFruit[ci];
      const tot  = cellTotal[ci];
      const dens = tot > 0 ? fc / tot : 0;
      totalFruitPx += fc;
      totalVividPx += cellVivid[ci];
      if (fc > 0) {
        wHue += (cellHue[ci]/fc) * dens;
        wSat += (cellSat[ci]/fc) * dens;
        wVal += (cellVal[ci]/fc) * dens;
        wDens += dens;
      }
    });

    if (wDens === 0) return;
    const avgH = wHue / wDens;
    const avgS = wSat / wDens;
    const avgV = wVal / wDens;
    const avgDens = wDens / cells.length;

    // Pixel bounding box with small padding
    const pad = Math.floor(cellSize * 0.18);
    const x1 = Math.max(0, minC * cellSize - pad);
    const y1 = Math.max(0, minR * cellSize - pad);
    const x2 = Math.min(w, (maxC + 1) * cellSize + pad);
    const y2 = Math.min(h, (maxR + 1) * cellSize + pad);

    const area = (x2-x1)*(y2-y1);
    // Skip tiny blobs (< 1% of image) and degenerate boxes
    if (area < w * h * 0.01) return;
    // Skip boxes that cover almost the entire image (background label)
    if (area > w * h * 0.90) return;

    // Confidence: weighted by density + saturation
    const rawConf = Math.min(0.96,
      0.40 + avgDens * 0.30 + avgS * 0.20 + Math.random() * 0.06);
    if (rawConf < confThreshold) return;

    // Freshness via VIVID PIXEL RATIO — robust to shadow ───────────────────────────────
    // Even shadowed areas of a fresh fruit have many vivid pixels.
    // A mouldy/overripe fruit has very few vivid pixels regardless of lighting.
    const vividRatio = totalFruitPx > 0 ? totalVividPx / totalFruitPx : 0;
    const isFresh    = vividRatio > 0.28; // 28%+ vivid → Fresh

    candidates.push({
      box:        [x1, y1, x2, y2],
      density:    avgDens,
      conf:       rawConf,
      cls:        classifyFruitByHue(avgH, avgS, avgV),
      status:     isFresh ? 'Fresh' : 'Defective',
      avgH,
      vividRatio,
    });
  });

  // ── 7. NMS ──
  const afterNMS = applyNMS(candidates, 0.35);

  // ── 8. Post-merge: collapse x-aligned boxes that are vertically adjacent ──
  // Handles the case where one fruit generates a top and bottom blob (e.g. watermark split)
  const final = mergeNearbyBoxes(afterNMS);

  return final.map((b, i) => ({ ...b, id: i + 1 }));
}

/**
 * Merge boxes that most likely belong to the same physical fruit:
 * - Significant x overlap (>50% of the narrower box)
 * - Vertically close or overlapping (gap < 40% of average height)
 * Uses the higher-density blob’s classification and freshness verdict.
 */
function mergeNearbyBoxes(boxes) {
  if (boxes.length < 2) return boxes;
  let result = boxes.map(b => ({ ...b }));
  let changed = true;
  while (changed) {
    changed = false;
    outer:
    for (let i = 0; i < result.length; i++) {
      for (let j = i + 1; j < result.length; j++) {
        const a = result[i], b = result[j];
        const [ax1, ay1, ax2, ay2] = a.box;
        const [bx1, by1, bx2, by2] = b.box;
        const xOverlap = Math.max(0, Math.min(ax2, bx2) - Math.max(ax1, bx1));
        const minW     = Math.min(ax2 - ax1, bx2 - bx1);
        if (minW === 0) continue;
        const yGap  = Math.max(ay1, by1) - Math.min(ay2, by2); // negative = already overlap
        const avgHt = ((ay2 - ay1) + (by2 - by1)) / 2;
        if (xOverlap / minW > 0.50 && yGap < avgHt * 0.40) {
          const dom = a.density >= b.density ? a : b;
          result[i] = {
            box:        [Math.min(ax1,bx1), Math.min(ay1,by1), Math.max(ax2,bx2), Math.max(ay2,by2)],
            density:    Math.max(a.density, b.density),
            conf:       Math.max(a.conf, b.conf),
            cls:        dom.cls,
            status:     dom.status,
            avgH:       dom.avgH,
            vividRatio: Math.max(a.vividRatio ?? 0, b.vividRatio ?? 0),
          };
          result.splice(j, 1);
          changed = true;
          break outer;
        }
      }
    }
  }
  return result;
}

/* ============================================================
   SECTION 5 — CNN TRAINING SIMULATION
   ============================================================ */

let trainingInterval = null;

function simulateTraining() {
  if (trainingInterval) return;

  const btn    = document.getElementById('btnTrain');
  const epochs = parseInt(document.getElementById('epochSlider').value);
  const lr     = parseFloat(document.getElementById('lrSelect').value);

  btn.disabled = true; btn.textContent = '⏳ Training…';
  log(`Starting training: ${epochs} epochs, lr=${lr}, MobileNetV2`, 'info');

  // Build synthetic history curves
  const trainAcc = [], valAcc = [], trainLoss = [], valLoss = [];
  let ep = 0;

  // Generate plausible curves
  for (let i = 0; i < epochs; i++) {
    const frac = i / (epochs-1);
    const noise = () => (Math.random()-0.5)*0.04;
    trainAcc.push(+(0.60 + frac*0.35 + noise()).toFixed(4));
    valAcc.push(  +(0.58 + frac*0.33 + noise()).toFixed(4));
    trainLoss.push(+(0.65 - frac*0.52 + Math.abs(noise())).toFixed(4));
    valLoss.push(  +(0.72 - frac*0.50 + Math.abs(noise())).toFixed(4));
  }

  // Make last few epochs plateau (EarlyStopping effect)
  const plateau = Math.floor(epochs * 0.75);
  for (let i = plateau; i < epochs; i++) {
    trainAcc[i] = trainAcc[plateau] + (Math.random()-0.5)*0.01;
    valAcc[i]   = valAcc[plateau]   + (Math.random()-0.5)*0.01;
    trainLoss[i] = trainLoss[plateau] + (Math.random()-0.5)*0.01;
    valLoss[i]   = valLoss[plateau]   + (Math.random()-0.5)*0.01;
  }

  // Clamp
  const clamp = (arr,mn,mx) => arr.map(v=>Math.max(mn,Math.min(mx,v)));
  const tA=clamp(trainAcc,0.5,0.99), vA=clamp(valAcc,0.48,0.99);
  const tL=clamp(trainLoss,0.01,0.9), vL=clamp(valLoss,0.01,0.95);

  // Animate chart epoch by epoch
  const epLabels = [];
  const accData  = { labels:epLabels, trainAcc:[], valAcc:[] };
  const lossData = { labels:epLabels, trainLoss:[], valLoss:[] };

  initTrainingCharts();

  trainingInterval = setInterval(() => {
    if (ep >= epochs) {
      clearInterval(trainingInterval); trainingInterval = null;
      btn.disabled = false; btn.textContent = '▶ Simulate Training';
      const best = Math.max(...vA).toFixed(4);
      document.getElementById('bestAcc').textContent = (best*100).toFixed(1)+'%';
      log(`Training complete! Best val accuracy: ${(best*100).toFixed(2)}%`, 'ok');
      log('Model saved: fruit_classifier.h5', 'ok');
      toast(`Training done! Best accuracy: ${(best*100).toFixed(1)}%`, 'ok');
      setPipelineStep(6);
      state.pipelineDone.train = true;
      return;
    }

    epLabels.push(`Epoch ${ep+1}`);
    state.charts.accuracy.data.labels = [...epLabels];
    state.charts.accuracy.data.datasets[0].data.push(+(tA[ep]*100).toFixed(2));
    state.charts.accuracy.data.datasets[1].data.push(+(vA[ep]*100).toFixed(2));
    state.charts.accuracy.update('none');

    state.charts.loss.data.labels = [...epLabels];
    state.charts.loss.data.datasets[0].data.push(+(tL[ep]).toFixed(4));
    state.charts.loss.data.datasets[1].data.push(+(vL[ep]).toFixed(4));
    state.charts.loss.update('none');

    log(`Epoch ${ep+1}/${epochs} — acc: ${(tA[ep]*100).toFixed(1)}% | val_acc: ${(vA[ep]*100).toFixed(1)}% | loss: ${tL[ep].toFixed(3)} | val_loss: ${vL[ep].toFixed(3)}`, 'ok');

    ep++;
  }, 180);
}

function resetTraining() {
  if (trainingInterval) { clearInterval(trainingInterval); trainingInterval = null; }
  document.getElementById('bestAcc').textContent = '—';
  document.getElementById('btnTrain').disabled = false;
  document.getElementById('btnTrain').textContent = '▶ Simulate Training';
  initTrainingCharts();
  log('Training reset.', 'warn');
}

function initTrainingCharts() {
  const chartOpts = (yLabel, suffix='') => ({
    responsive:true, maintainAspectRatio:false,
    plugins:{ legend:{ labels:{ color:'#aaa', font:{size:11} } } },
    scales:{
      x:{ ticks:{ color:'#666', maxTicksLimit:10 }, grid:{ color:'rgba(255,255,255,0.04)' } },
      y:{ ticks:{ color:'#666', callback: v => v+suffix }, grid:{ color:'rgba(255,255,255,0.04)' }, title:{ display:true, text:yLabel, color:'#666', font:{size:11} } }
    },
    animation:{ duration:0 }
  });

  if (state.charts.accuracy) state.charts.accuracy.destroy();
  state.charts.accuracy = new Chart(document.getElementById('accuracyChart').getContext('2d'), {
    type:'line',
    data:{
      labels:[],
      datasets:[
        { label:'Train Accuracy', data:[], borderColor:COLOR_FRESH, backgroundColor:'rgba(0,255,136,0.08)', tension:0.4, pointRadius:2 },
        { label:'Val Accuracy',   data:[], borderColor:'#4fc3f7',   backgroundColor:'rgba(79,195,247,0.08)', tension:0.4, pointRadius:2, borderDash:[4,3] },
      ]
    },
    options: chartOpts('Accuracy (%)', '%')
  });

  if (state.charts.loss) state.charts.loss.destroy();
  state.charts.loss = new Chart(document.getElementById('lossChart').getContext('2d'), {
    type:'line',
    data:{
      labels:[],
      datasets:[
        { label:'Train Loss', data:[], borderColor:COLOR_DEFECTIVE, backgroundColor:'rgba(255,77,109,0.08)',   tension:0.4, pointRadius:2 },
        { label:'Val Loss',   data:[], borderColor:'#ffd166',       backgroundColor:'rgba(255,209,102,0.08)', tension:0.4, pointRadius:2, borderDash:[4,3] },
      ]
    },
    options: chartOpts('Loss')
  });
}

/* ============================================================
   SECTION 6 — REPORT
   ============================================================ */

function updateReport() {
  const dets = state.detections;
  if (!dets.length) return;

  const fresh     = dets.filter(d=>d.status==='Fresh').length;
  const defective = dets.filter(d=>d.status==='Defective').length;
  const total     = dets.length;

  // Verdict
  let emoji, statusText, captionText, cardClass;
  if (defective === 0) {
    emoji='✅'; statusText='PASS — All Fruits Cleared'; cardClass='verdict-pass';
    captionText=`Scene contains ${total} fruit(s). All ${fresh} fruit(s) are fresh and good quality. Cleared for sale.`;
  } else if (fresh === 0) {
    emoji='❌'; statusText='FAIL — All Fruits Rejected'; cardClass='verdict-fail';
    captionText=`Scene contains ${total} fruit(s). All ${defective} fruit(s) are defective and should be removed.`;
  } else {
    emoji='⚠️'; statusText=`PARTIAL — ${fresh} Cleared, ${defective} Rejected`; cardClass='verdict-partial';
    captionText=`Scene contains ${total} fruit(s). ${fresh} fresh fruit(s) cleared, ${defective} defective fruit(s) rejected.`;
  }

  // Caption details
  dets.forEach(d => {
    captionText += ` Fruit ${d.id} (${d.cls}) is ${d.status} with ${(d.conf*100).toFixed(0)}% confidence.`;
  });

  const vc = document.getElementById('verdictCard');
  vc.className = `verdict-card ${cardClass}`;
  document.getElementById('verdictEmoji').textContent   = emoji;
  document.getElementById('verdictStatus').textContent  = statusText;
  document.getElementById('verdictCaption').textContent = captionText;

  // Report table
  const now = new Date().toLocaleString();
  const tbody = document.getElementById('reportTableBody');
  tbody.innerHTML = '';
  dets.forEach(det => {
    const badge = det.status==='Fresh'
      ? '<span class="badge badge-green">✅ Fresh</span>'
      : '<span class="badge badge-red">❌ Defective</span>';
    tbody.innerHTML += `
      <tr>
        <td class="td-mono">#${det.id}</td>
        <td><span class="badge badge-blue">${det.cls}</span></td>
        <td>${badge}</td>
        <td class="td-mono">${(det.conf*100).toFixed(1)}%</td>
        <td class="td-mono" style="font-size:0.7rem;">[${det.box.join(', ')}]</td>
        <td style="font-size:0.75rem; color:var(--text-muted);">${now}</td>
      </tr>`;
  });

  // Annotated report image
  if (state.imgElement) {
    const rc = document.createElement('canvas');
    rc.width  = state.width;
    rc.height = state.height;
    const rctx = rc.getContext('2d');
    rctx.drawImage(state.imgElement, 0, 0);

    dets.forEach(det => {
      const [x1,y1,x2,y2] = det.box;
      const color = det.status==='Fresh' ? COLOR_FRESH : COLOR_DEFECTIVE;
      rctx.strokeStyle = color; rctx.lineWidth = 3;
      rctx.strokeRect(x1,y1,x2-x1,y2-y1);
      const label = `${det.cls} | ${det.status} ${(det.conf*100).toFixed(0)}%`;
      rctx.font = 'bold 13px Inter, sans-serif';
      const tw = rctx.measureText(label).width;
      rctx.fillStyle = color;
      rctx.fillRect(x1, y1-26, tw+16, 26);
      rctx.fillStyle = '#000';
      rctx.fillText(label, x1+8, y1-8);
    });

    // Bottom banner
    rctx.fillStyle = 'rgba(0,0,0,0.75)';
    rctx.fillRect(0, state.height-44, state.width, 44);
    rctx.fillStyle = fresh===0?'#ff4d6d':defective===0?COLOR_FRESH:'#ffd166';
    rctx.font = 'bold 16px Inter, sans-serif';
    rctx.fillText(`${statusText}  |  Fresh: ${fresh}  Defective: ${defective}`, 14, state.height-16);

    writeCanvas('reportImageContainer', rc, 'REPORT IMAGE');
  }

  setPipelineStep(7);
  toast('Report generated!', 'ok');
}

/* ============================================================
   CSV EXPORT
   ============================================================ */

function exportCSV(e) {
  if(e) e.preventDefault();
  if (!state.detections.length) { toast('No detections to export. Run detection first.', 'warn'); return; }

  const ts  = new Date().toISOString().replace(/[:.]/g,'-');
  const rows = [['fruit_id','class','status','confidence','bounding_box','timestamp']];
  const now  = new Date().toLocaleString();

  state.detections.forEach(d => {
    rows.push([d.id, d.cls, d.status, (d.conf*100).toFixed(1)+'%', `"[${d.box.join(', ')}]"`, now]);
  });

  const csv  = rows.map(r=>r.join(',')).join('\n');
  const blob = new Blob([csv], {type:'text/csv'});
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `inspection_report_${ts}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  toast('CSV exported!', 'ok');
  log(`CSV report exported: inspection_report_${ts}.csv`, 'ok');
}

/* ── Save PNG report ── */
function saveReport(e) {
  if(e) e.preventDefault();
  const container = document.getElementById('reportImageContainer');
  const canvas = container.querySelector('canvas');
  if (!canvas) { toast('Generate a report first.', 'warn'); return; }
  const ts = new Date().toISOString().replace(/[:.]/g,'-');
  const a  = document.createElement('a');
  a.href   = canvas.toDataURL('image/png');
  a.download = `inspection_report_${ts}.png`;
  a.click();
  toast('PNG report saved!', 'ok');
}

/* ============================================================
   RUN FULL PIPELINE
   ============================================================ */

async function runFullPipeline(e) {
  if(e) e.preventDefault();
  if (!state.imgElement) { toast('Upload an image first!', 'warn'); return; }

  toast('Running full pipeline…', 'info');
  setPipelineStep(2);
  setStatus('Running pipeline…');

  // Wrap each step with a small delay for visual flow
  const delay = ms => new Promise(r => setTimeout(r, ms));

  await delay(100);
  runEdgeDetection();
  await delay(400);
  runSegmentation();
  await delay(400);
  runDetection();
  await delay(600);

  log('Full pipeline execution complete!', 'ok');
  setStatus('Pipeline complete ✓');
  toast('Full pipeline complete! 🎉', 'ok');
}

/* ============================================================
   RESET
   ============================================================ */

function resetAll() {
  // Reset state
  state.imageFile = null; state.imageData = null; state.imgElement = null;
  state.width = 0; state.height = 0; state.detections = [];
  Object.keys(state.pipelineDone).forEach(k=>state.pipelineDone[k]=false);

  // Reset pipeline UI
  setPipelineStep(1);
  document.getElementById('pstep-1').classList.add('active');

  // Reset containers
  const placeholder = (icon, msg) => `<div class="canvas-placeholder"><span class="ph-icon">${icon}</span><span>${msg}</span></div>`;
  document.getElementById('origContainer').innerHTML = placeholder('📂','No image loaded');
  document.getElementById('edgeOrigContainer').innerHTML = placeholder('🖼️','Upload an image first');
  document.getElementById('grayContainer').innerHTML = placeholder('⬛','Run detection first');
  document.getElementById('edgeContainer').innerHTML = placeholder('📐','Run detection first');
  document.getElementById('segOrigContainer').innerHTML = placeholder('🖼️','Upload an image first');
  document.getElementById('maskContainer').innerHTML = placeholder('⬛','Run segmentation first');
  document.getElementById('segResultContainer').innerHTML = placeholder('✂️','Run segmentation first');
  document.getElementById('detectOrigContainer').innerHTML = placeholder('🖼️','Upload an image first');
  document.getElementById('detectResultContainer').innerHTML = placeholder('🎯','Run detection first');
  document.getElementById('reportImageContainer').innerHTML = placeholder('📊','Run the pipeline to generate the report image');

  // Reset tables
  document.getElementById('detectTableBody').innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">No detections yet</td></tr>';
  document.getElementById('reportTableBody').innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">No data — run the pipeline first</td></tr>';

  // Reset stats
  ['totalDetected','freshCount','defectCount'].forEach(id => document.getElementById(id).textContent='0');
  document.getElementById('avgConfidence').textContent = '–';
  document.getElementById('imgInfoStrip').style.display='none';

  // Reset verdict
  document.getElementById('verdictCard').className = 'verdict-card verdict-partial';
  document.getElementById('verdictEmoji').textContent  = '⚪';
  document.getElementById('verdictStatus').textContent  = 'Awaiting Analysis';
  document.getElementById('verdictCaption').textContent = 'Run the full pipeline to generate your quality inspection report.';

  document.getElementById('topbarSub').textContent = 'Upload an image to begin the inspection pipeline';
  document.getElementById('bestAcc').textContent = '—';
  setStatus('System Ready');

  // Re-init training charts
  initTrainingCharts();

  toast('Dashboard reset.', 'info');
}

/* ============================================================
   SECTION 7 — WEBCAM
   ============================================================ */

let webcamAnimFrame = null;

async function startWebcam() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video:{ facingMode:'environment' }, audio:false });
    state.webcam.stream  = stream;
    state.webcam.running = true;

    const video   = document.getElementById('webcamVideo');
    const overlay = document.getElementById('webcamCanvas');
    const offline = document.getElementById('webcamOffline');

    video.srcObject = stream;
    video.style.display  = 'block';
    overlay.style.display = 'block';
    offline.style.display = 'none';

    video.onloadedmetadata = () => {
      overlay.width  = video.videoWidth;
      overlay.height = video.videoHeight;
      document.getElementById('liveDot').style.display = 'inline-flex';
    };

    document.getElementById('btnStartCam').disabled    = true;
    document.getElementById('btnStopCam').disabled     = false;
    document.getElementById('btnScreenshot').disabled  = false;

    // Enumerate cameras
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cams = devices.filter(d=>d.kind==='videoinput');
    const sel  = document.getElementById('cameraSelect');
    sel.innerHTML = '';
    cams.forEach((c,i) => {
      const opt = document.createElement('option');
      opt.value = c.deviceId;
      opt.textContent = c.label || `Camera ${i+1}`;
      sel.appendChild(opt);
    });

    toast('Webcam started! Hold a fruit up to the camera.', 'ok');
    setStatus('Webcam running');
    state.webcam.lastFPS = Date.now();
    webcamLoop();

  } catch(err) {
    toast(`Webcam error: ${err.message}`, 'err');
    console.error(err);
  }
}

function webcamLoop() {
  if (!state.webcam.running) return;

  const video  = document.getElementById('webcamVideo');
  const canvas = document.getElementById('webcamCanvas');
  const ctx    = canvas.getContext('2d');

  // ── Only resize when actual dimensions change ──
  // Writing canvas.width ALWAYS clears the canvas — doing this every frame
  // means boxes drawn on frame N are erased at the start of frame N+1.
  const vw = video.videoWidth  || 640;
  const vh = video.videoHeight || 480;
  if (canvas.width !== vw || canvas.height !== vh) {
    canvas.width  = vw;
    canvas.height = vh;
  }

  // Clear only after potential resize (safe now)
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  state.webcam.frameCount++;
  state.webcam.fpsCount++;

  const now2 = Date.now();
  if (now2 - state.webcam.lastFPS >= 1000) {
    document.getElementById('camFPS').textContent = state.webcam.fpsCount;
    state.webcam.fpsCount = 0;
    state.webcam.lastFPS  = now2;
  }

  // ── Run detection every 4 frames (not every 3) for stability ──
  if (state.webcam.frameCount % 4 === 0) {
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = canvas.width; tempCanvas.height = canvas.height;
    const tctx = tempCanvas.getContext('2d');
    tctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frameData = tctx.getImageData(0, 0, canvas.width, canvas.height);

    const conf = parseInt(document.getElementById('confThresh').value) / 100;
    // Use the same improved YOLO (bridge + vivid-ratio + NMS merge) as static images
    state.webcam.lastDets = simulateYOLO(frameData, canvas.width, canvas.height, conf);

    const fresh  = state.webcam.lastDets.filter(d => d.status === 'Fresh').length;
    const defect = state.webcam.lastDets.filter(d => d.status === 'Defective').length;
    document.getElementById('camFresh').textContent  = fresh;
    document.getElementById('camDefect').textContent = defect;
    document.getElementById('camTotal').textContent  = state.webcam.lastDets.length;
    document.getElementById('hudFresh').textContent  = `Fresh: ${fresh}`;
    document.getElementById('hudDefect').textContent = `Defective: ${defect}`;
  }

  // ── Redraw persisted boxes EVERY frame (no flicker) ──
  state.webcam.lastDets.forEach(det => {
    const [x1, y1, x2, y2] = det.box;
    const color = det.status === 'Fresh' ? COLOR_FRESH : COLOR_DEFECTIVE;

    // Bounding box
    ctx.strokeStyle = color;
    ctx.lineWidth   = 2.5;
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);

    // Label pill
    const label = `${det.cls} | ${det.status} ${(det.conf * 100).toFixed(0)}%`;
    ctx.font = 'bold 13px Inter, sans-serif';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = color;
    ctx.fillRect(x1, y1 - 26, tw + 16, 26);

    // Corner brackets for a technical look
    const bk = 10;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth   = 1.5;
    // TL
    ctx.strokeRect(x1, y1, bk, bk);
    // TR
    ctx.strokeRect(x2 - bk, y1, bk, bk);
    // BL
    ctx.strokeRect(x1, y2 - bk, bk, bk);
    // BR
    ctx.strokeRect(x2 - bk, y2 - bk, bk, bk);

    // Label text
    ctx.fillStyle = '#000';
    ctx.fillText(label, x1 + 8, y1 - 8);
  });

  webcamAnimFrame = requestAnimationFrame(webcamLoop);
}

function stopWebcam() {
  state.webcam.running = false;
  if (webcamAnimFrame) { cancelAnimationFrame(webcamAnimFrame); webcamAnimFrame = null; }
  if (state.webcam.stream) {
    state.webcam.stream.getTracks().forEach(t=>t.stop());
    state.webcam.stream = null;
  }

  const video   = document.getElementById('webcamVideo');
  const overlay = document.getElementById('webcamCanvas');
  const offline = document.getElementById('webcamOffline');
  video.style.display   = 'none';
  overlay.style.display = 'none';
  offline.style.display = 'flex';
  document.getElementById('liveDot').style.display = 'none';

  document.getElementById('btnStartCam').disabled   = false;
  document.getElementById('btnStopCam').disabled    = true;
  document.getElementById('btnScreenshot').disabled = true;

  toast('Webcam stopped.', 'info');
  setStatus('System Ready');
}

function takeScreenshot() {
  const video  = document.getElementById('webcamVideo');
  const canvas = document.getElementById('webcamCanvas');
  const merged = document.createElement('canvas');
  merged.width  = canvas.width;
  merged.height = canvas.height;
  const mctx = merged.getContext('2d');
  mctx.drawImage(video,  0,0);
  mctx.drawImage(canvas, 0,0);

  const ts = new Date().toISOString().replace(/[:.]/g,'-');
  const a  = document.createElement('a');
  a.href   = merged.toDataURL('image/png');
  a.download = `screenshot_${ts}.png`;
  a.click();
  toast('Screenshot saved!', 'ok');
}

/* Keyboard: S = screenshot when webcam active */
document.addEventListener('keydown', e => {
  if (e.key.toLowerCase() === 's' && state.webcam.running) takeScreenshot();
  if (e.key.toLowerCase() === 'q' && state.webcam.running) stopWebcam();
});

/* ============================================================
   INIT
   ============================================================ */

initTrainingCharts();
console.log('🍊 Fruit Quality Inspector Dashboard initialized.');

/* ============================================================
   SCROLL REVEAL
   ============================================================ */

(function initReveal() {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        // Auto-update nav highlight
        const id = entry.target.id;
        const link = document.querySelector(`.nav-item[href="#${id}"]`);
        if (link) {
          document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
          link.classList.add('active');
        }
      }
    });
  }, { threshold: 0.15 });

  document.querySelectorAll('.reveal').forEach(el => observer.observe(el));
})();

/* ============================================================
   MOBILE SIDEBAR TOGGLE
   ============================================================ */

function toggleSidebar() {
  const sidebar  = document.getElementById('sidebar');
  const overlay  = document.getElementById('sidebarOverlay');
  const isOpen   = sidebar.classList.toggle('open');
  overlay.style.display = isOpen ? 'block' : 'none';
}

function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarOverlay').style.display = 'none';
}

/* ============================================================
   LIVE DATASET STATS (imgClassSlider)
   ============================================================ */

(function bindDatasetStats() {
  const slider = document.getElementById('imgClassSlider');
  if (!slider) return;
  slider.addEventListener('input', () => {
    const perClass = parseInt(slider.value);
    const total    = perClass * 6; // 3 fresh + 3 defective classes
    const half     = perClass * 3;
    document.getElementById('trainTotal').textContent = total;
    document.getElementById('trainFresh').textContent = half;
    document.getElementById('trainDef').textContent   = half;
  });
})();
