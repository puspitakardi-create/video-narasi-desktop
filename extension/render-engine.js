/* ANIMACUAN local MP4 renderer.
 * Independent implementation using locally bundled Mediabunny + WebCodecs.
 * Based on the rendering approach audited in Tuyul Konten; no runtime dependency.
 */
import {
  Output, Mp4OutputFormat, BufferTarget, StreamTarget, CanvasSource, AudioBufferSource,
  getFirstEncodableVideoCodec, getFirstEncodableAudioCodec
} from "./vendor/mediabunny.min.mjs";

const AUDIO_PROXY = "/audio/file";
const DB_NAME = "animacuan_storyboard_images_v1";
const DB_STORE = "images";
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, Number(v) || 0));

function openImageDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Database gambar storyboard tidak bisa dibuka."));
  });
}
async function readSceneImage(key) {
  const db = await openImageDb();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction(DB_STORE, "readonly").objectStore(DB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || "");
      req.onerror = () => reject(req.error || new Error("Gambar scene gagal dibaca."));
    });
  } finally { db.close(); }
}
async function sceneBitmap(scene) {
  const label = "Scene " + (scene.sceneNumber || "?"), key = scene.imageKey || "";
  if (!key) throw new Error(label + " belum memiliki gambar.");
  const stored = await readSceneImage(key);
  if (!stored) throw new Error("Gambar " + label + " tidak ditemukan di penyimpanan lokal.");
  try {
    let blob;
    if (stored instanceof Blob) blob = stored;
    else if (typeof stored === "string" && stored.startsWith("data:")) {
      const comma=stored.indexOf(",");if(comma<0)throw new Error("Format data gambar tidak valid.");
      const header=stored.slice(0,comma),payload=stored.slice(comma+1),mime=(header.match(/^data:([^;]+)/i)||[])[1]||"image/png";
      if(/;base64/i.test(header)){const binary=atob(payload),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);blob=new Blob([bytes],{type:mime});}
      else blob=new Blob([decodeURIComponent(payload)],{type:mime});
    } else if(typeof stored==="string"&&/^(blob:|https?:)/i.test(stored)){const response=await fetch(stored);if(!response.ok)throw new Error("HTTP "+response.status);blob=await response.blob();}
    else throw new Error("Jenis data gambar tidak dikenali ("+typeof stored+").");
    if(!blob||!blob.size)throw new Error("Data gambar kosong.");
    return await createImageBitmap(blob);
  } catch(error){throw new Error("Gambar "+label+" gagal dibaca dari penyimpanan lokal. "+(error?.message||error));}
}
function coverRect(iw, ih, w, h) {
  const scale = Math.max(w / iw, h / ih);
  return { w: iw * scale, h: ih * scale };
}
function drawScene(ctx, bitmap, scene, progress, index, W, H) {
  const { w, h } = coverRect(bitmap.width, bitmap.height, W, H);
  const p = clamp(progress, 0, 1);
  const ease = p * p * (3 - 2 * p);
  const narration = String(scene?.narration || '').toLowerCase();
  const motion = scene?.promptJson?.motion_storytelling || scene?.motion_storytelling || {};
  const cameraText = String(motion.camera_motion || '').toLowerCase();
  const horror = /horor|horror|mencekam|menyeramkan|ketakutan|teror|bayangan|menghantui|misteri/.test(narration);
  const shock = /terkejut|tersentak|tiba.tiba|mendadak|menjerit|muncul dari/.test(narration);
  const emotional = /menangis|sedih|kecewa|kehilangan|rindu|menyesal|memeluk|perpisahan|terharu/.test(narration);
  const action = /berlari|mengejar|berkelahi|bertarung|memukul|mendorong|melarikan diri|menyerbu/.test(narration);
  const mode = index % 6;
  let zoom = 1 + (mode % 2 ? 0.075 * (1 - ease) : 0.075 * ease);
  let panX = mode === 2 ? (-0.035 + 0.07 * ease) * W : mode === 3 ? (0.035 - 0.07 * ease) * W : 0;
  let panY = mode === 4 ? (-0.025 + 0.05 * ease) * H : 0;
  let rotation = 0;
  let shakeX = 0, shakeY = 0;
  let blur = 0;

  if (emotional) {
    zoom = 1 + 0.045 * ease;
    panX = Math.sin(p * Math.PI) * W * 0.006;
  } else if (action) {
    zoom = 1.045 + 0.045 * ease;
    panX += Math.sin(p * Math.PI * 2) * W * 0.012;
    shakeX = Math.sin(p * 52) * 2.2;
    shakeY = Math.cos(p * 47) * 1.8;
    blur = Math.max(0, Math.sin(p * Math.PI * 4)) * 1.1;
  } else if (horror) {
    zoom = 1.055 + 0.055 * ease;
    rotation = Math.sin(p * Math.PI) * 0.018;
    const burst = Math.pow(Math.max(0, Math.sin(p * Math.PI * 7)), 8);
    shakeX = Math.sin(p * 95) * (2.5 + burst * 10);
    shakeY = Math.cos(p * 83) * (2 + burst * 8);
    panX += Math.sin(p * Math.PI * 2.4) * W * 0.009;
    blur = burst * 2.2;
  } else if (shock) {
    const snap = p < 0.42 ? 0 : 1 - Math.exp(-(p - 0.42) * 24);
    zoom = 1.02 + 0.13 * snap;
    shakeX = p > 0.42 && p < 0.56 ? Math.sin(p * 125) * 5 : 0;
    blur = p > 0.42 && p < 0.52 ? 2.4 * (1 - (p - 0.42) / 0.1) : 0;
  } else if (cameraText.includes('dolly-out')) {
    zoom = 1.12 - 0.09 * ease;
  } else if (cameraText.includes('pan') || cameraText.includes('tracking')) {
    panX += (index % 2 ? -1 : 1) * W * 0.035 * ease;
  } else if (cameraText.includes('tilt')) {
    panY += H * 0.025 * ease;
  }

  // Aksen gerak singkat pada momen intens; bukan getaran konstan.
  const time = p * 2 * Math.PI;
  ctx.save();
  ctx.translate(W / 2 + shakeX, H / 2 + shakeY);
  ctx.rotate(rotation);
  ctx.translate(-W / 2, -H / 2);
  if ('filter' in ctx && blur > 0.05) ctx.filter = `blur(${Math.min(3, blur).toFixed(2)}px)`;
  ctx.drawImage(bitmap, (W - w * zoom) / 2 + panX, (H - h * zoom) / 2 + panY, w * zoom, h * zoom);
  if ('filter' in ctx) ctx.filter = 'none';

  if (horror || shock) {
    const vignette = ctx.createRadialGradient(W * 0.5, H * 0.48, Math.min(W, H) * 0.18, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, `rgba(0,0,0,${horror ? 0.34 : 0.18})`);
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);
  }
  if (horror && /lampu|lilin|api|senter|kilat|petir/.test(narration)) {
    const flicker = Math.max(0, Math.sin(p * 41 + index) - 0.72) * 0.16;
    if (flicker > 0.01) {
      ctx.fillStyle = `rgba(255,238,190,${flicker.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }
  ctx.restore();
}
function drawSubtitle(ctx, cue, style, W, H, t) {
  if (!style.subtitleEnabled || !cue) return;
  const raw = Array.isArray(cue.wordTimings) ? cue.wordTimings : [];
  const words = raw.length ? raw : (() => {
    const list = String(cue.text || "").trim().split(/\s+/).filter(Boolean);
    const start = Number(cue.start) || 0, end = Math.max(start + 0.1, Number(cue.end) || start + 1);
    const weights = list.map(word => Math.max(1, (word.toLocaleLowerCase("id-ID").replace(/[^a-zà-ÿ]/g, "").match(/[aiueo]+/g) || []).length));
    const total = weights.reduce((a,b)=>a+b,0) || 1;
    let cursor = start;
    return list.map((text,i)=>{const s=cursor;cursor+=((end-start)*weights[i]/total);return {text,start:s,end:i===list.length-1?end:cursor};});
  })();
  if (!words.length) return;
  const base = Math.min(W,H);
  const size = Math.max(12, clamp(style.fontSize,18,96) * (W / (style.ratio === "16:9" ? 1920 : 1080)));
  const maxW = W * 0.9;
  const per = clamp(style.wordsPerLine,3,5);
  const chunks = [];
  for (let i=0;i<words.length;i+=per) chunks.push(words.slice(i,i+per));
  const chunk = chunks.find(part => t >= Number(part[0].start) && t <= Number(part[part.length-1].end)) ||
    (t < Number(words[0].start) ? null : chunks[chunks.length-1]);
  if (!chunk) return;
  ctx.save();
  ctx.font = "700 " + size + "px " + (style.font || "Arial") + ", sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.lineJoin = "round";
  const space = ctx.measureText(" ").width;
  const measured = chunk.map(word => ctx.measureText(String(word.text || "")).width);
  const lines = [];
  let line = [];
  let lineWidth = 0;
  chunk.forEach((word,i) => {
    const next = measured[i] + (line.length ? space : 0);
    if (line.length && lineWidth + next > maxW) { lines.push(line); line=[]; lineWidth=0; }
    line.push(i); lineWidth += measured[i] + (line.length > 1 ? space : 0);
  });
  if (line.length) lines.push(line);
  const widths = lines.map(indices => indices.reduce((sum,i,n)=>sum+measured[i]+(n?space:0),0));
  const blockW = Math.max(1,...widths);
  const fit = Math.min(1,maxW/blockW);
  const lineH = size*1.2, pad=size*.28;
  const boxW=(blockW+pad*2)*fit,boxH=(lines.length*lineH+pad*2)*fit;
  const xPct=clamp(style.subtitleX ?? 50,5,95)/100,yPct=clamp(style.subtitleY ?? 82,5,95)/100;
  const cx=Math.min(W-boxW/2,Math.max(boxW/2,xPct*W));
  const cy=Math.min(H-boxH/2,Math.max(boxH/2,yPct*H));
  ctx.translate(cx,cy);
  ctx.scale(fit,fit);
  const bgAlpha=clamp(style.subtitleBgOpacity ?? 15,0,100)/100;
  if(bgAlpha>0){
    ctx.globalAlpha=bgAlpha;
    ctx.fillStyle=style.subtitleBgColor||"#000000";
    ctx.beginPath();
    ctx.roundRect(-blockW/2-pad,-(lines.length*lineH)/2-pad,blockW+pad*2,lines.length*lineH+pad*2,size*.28);
    ctx.fill();
    ctx.globalAlpha=1;
  }
  lines.forEach((indices,row)=>{
    let xx=-widths[row]/2;
    const yy=(row-(lines.length-1)/2)*lineH;
    indices.forEach((index,n)=>{
      const word=chunk[index],label=String(word.text||"");
      const active=!!style.karaokeEnabled && t>=Number(word.start) && t<Math.max(Number(word.end),Number(word.start)+.08);
      const bump=active?1.08:1;
      ctx.save();
      ctx.translate(xx+measured[index]/2,yy);
      ctx.scale(bump,bump);
      ctx.lineWidth=Math.max(2,size*.12);
      ctx.strokeStyle=style.outlineColor||"#000000";
      ctx.strokeText(label,-measured[index]/2,0);
      ctx.fillStyle=active?(style.karaokeColor||"#F5D76E"):(style.textColor||"#FFFFFF");
      ctx.fillText(label,-measured[index]/2,0);
      ctx.restore();
      xx+=measured[index]+space;
    });
  });
  ctx.restore();
}

function drawWatermark(ctx, style, W, H, logo) {
  if (!style.watermarkEnabled) return;
  const text = style.textEnabled ? String(style.watermarkText || "").trim().slice(0,60) : "";
  const hasLogo = !!(style.logoEnabled && logo);
  if (!text && !hasLogo) return;
  const short = Math.min(W,H);
  const size = Math.max(8, short * clamp(style.watermarkSize ?? 15,5,35) / 100 * .18);
  ctx.save();
  ctx.font = "700 " + size + "px Arial, sans-serif";
  const gap = hasLogo && text ? Math.max(8,size*.45) : 0;
  const logoW = hasLogo ? Math.min(W*.22, W*clamp(style.watermarkSize ?? 15,5,35)/100*.95) : 0;
  const logoH = hasLogo ? Math.min(H*.12, logoW * logo.height / Math.max(1,logo.width)) : 0;
  const textW = text ? Math.min(W*.78,ctx.measureText(text).width) : 0;
  const totalW = logoW + gap + textW;
  const totalH = Math.max(logoH,size*1.35);
  const margin = Math.min(W,H)*.015;
  const centerX = W*clamp(style.watermarkX ?? 84,5,95)/100;
  const centerY = H*clamp(style.watermarkY ?? 15,5,95)/100;
  const left = Math.min(W-margin-totalW,Math.max(margin,centerX-totalW/2));
  const top = Math.min(H-margin-totalH,Math.max(margin,centerY-totalH/2));
  ctx.globalAlpha=clamp(style.watermarkOpacity ?? 75,10,100)/100;
  if(hasLogo) ctx.drawImage(logo,left,top+(totalH-logoH)/2,logoW,logoH);
  if(text){
    const tx=left+(hasLogo?logoW+gap:totalW/2);
    ctx.fillStyle=style.watermarkColor||"#FFFFFF";
    ctx.textAlign=hasLogo?"left":"center";
    ctx.textBaseline="middle";
    ctx.shadowColor="rgba(0,0,0,.65)";
    ctx.shadowBlur=size*.25;
    ctx.fillText(text,tx,top+totalH/2,hasLogo?textW:totalW);
  }
  ctx.restore();
}

function getCue(cues, time) {
  return (cues || []).find(c => time >= Number(c.start) && time <= Number(c.end)) || null;
}
async function createWritableTarget(fileHandle) {
  const writable = await fileHandle.createWritable();
  let failed = false;
  const stream = new WritableStream({
    write: chunk => writable.write(chunk).catch(error => { failed = true; throw error; }),
    close: () => (failed ? writable.abort() : writable.close()),
    abort: () => writable.abort().catch(() => {})
  });
  return { target: new StreamTarget(stream, { chunked: true }), abort: () => stream.abort?.() };
}
function sceneRange(item, scenes, total, type) {
  const hint=String(item.placement||item.scene||item.action||"").toLowerCase();
  const m=hint.match(/(?:scene|sc|adegan)\s*(\d+)(?:\s*(?:-|–|sampai|hingga)\s*(\d+))?/i);
  let first=m?Number(m[1]):Number(item.sceneNumber)||null,last=m&&m[2]?Number(m[2]):first;
  if(first==null){const words=hint.split(/[^\p{L}\p{N}]+/u).filter(x=>x.length>=4);let best=-1,score=0;scenes.forEach((s,i)=>{const n=words.filter(w=>String(s.narration||"").toLowerCase().includes(w)).length;if(n>score){score=n;best=i;}});if(best>=0)first=best+1;}
  if(first==null&&type==="music")return {start:0,end:total};
  if(!first||first<1||first>scenes.length)first=1;
  if(!last||last<first||last>scenes.length)last=first;
  const start=Math.max(0,Number(scenes[first-1].startSeconds)||0);
  const end=Math.min(total,Math.max(start+.1,Number(scenes[last-1].endSeconds)||total));
  return {start,end};
}
async function loadLibraryAudio(type,name){
  const url=AUDIO_PROXY+"?type="+encodeURIComponent(type)+"&name="+encodeURIComponent(name);
  let response;
  try { response=await fetch(url,{cache:"no-store"}); }
  catch(error) { throw new Error("Local Engine VND tidak dapat dihubungi untuk membaca file "+type+" \""+name+"\" pada port 8875. Pastikan VND masih berjalan. Detail: "+(error?.message||error)); }
  if(!response.ok){
    let detail="";
    try{const data=await response.clone().json();detail=data.message||data.error||"";}catch{}
    throw new Error("File "+type+" Library tidak dapat dibaca: "+name+(detail?" · "+detail:" · HTTP "+response.status));
  }
  // Chromium/Electron can fail while converting a large proxied response with response.blob(),
  // even when the complete response body is readable through arrayBuffer().
  // Read the bytes first, then construct the Blob locally.
  let audioBytes;
  try { audioBytes=await response.arrayBuffer(); }
  catch(error) { throw new Error("Data audio "+type+" gagal dibaca: "+name+" · "+(error?.message||error)); }
  if(!audioBytes.byteLength)throw new Error("File "+type+" Library kosong: "+name);
  const mime=response.headers.get("content-type")||(/\.wav$/i.test(name)?"audio/wav":"application/octet-stream");
  const blob=new Blob([audioBytes],{type:mime});
  if(!blob.size)throw new Error("File "+type+" Library kosong: "+name);
  return blob;
}
async function mixProjectAudio(voice,plan,scenes,onStatus){
  const context=new AudioContext({sampleRate:voice.sampleRate});
  try{
    const channels=Array.from({length:voice.numberOfChannels},(_,i)=>voice.getChannelData(i));
    const total=Math.max(voice.duration,Number(scenes[scenes.length-1]?.endSeconds)||0);
    // Detect narrator speech in 20 ms blocks and smoothly duck background audio.
    const blockSize=Math.max(1,Math.round(voice.sampleRate*.02));
    const blockCount=Math.ceil(channels[0].length/blockSize);
    const duckMusic=new Float32Array(blockCount),duckSfx=new Float32Array(blockCount);
    let musicState=1,sfxState=1;
    for(let block=0;block<blockCount;block++){
      const start=block*blockSize,end=Math.min(channels[0].length,start+blockSize);
      let energy=0,count=0;
      for(let frame=start;frame<end;frame++)for(let c=0;c<channels.length;c++){const v=channels[c][frame];energy+=v*v;count++;}
      const speaking=Math.sqrt(energy/Math.max(1,count))>=.012;
      const musicTarget=speaking?.28:1,sfxTarget=speaking?.68:1;
      musicState+=(musicTarget-musicState)*(speaking?.72:.14);
      sfxState+=(sfxTarget-sfxState)*(speaking?.58:.18);
      duckMusic[block]=musicState;duckSfx[block]=sfxState;
    }
    const items=[...(plan.music||[]).filter(x=>x.applied&&x.libraryFile).map(x=>({...x,kind:"music"})),...(plan.sfx||[]).filter(x=>x.applied&&x.libraryFile).map(x=>({...x,kind:"sfx"}))];
    for(let i=0;i<items.length;i++){
      const item=items[i];onStatus?.("Memuat "+(item.kind==="music"?"musik":"SFX")+" Library "+(i+1)+"/"+items.length+"...");
      const blob=await loadLibraryAudio(item.kind,item.libraryFile);
      let decoded;
      try{decoded=await context.decodeAudioData(await blob.arrayBuffer());}
      catch(error){throw new Error("File "+item.kind+" Library berhasil ditemukan tetapi format audionya tidak dapat dibaca: "+item.libraryFile+". Detail: "+(error?.message||error));}
      const range=sceneRange(item,scenes,total,item.kind),startFrame=Math.floor(range.start*voice.sampleRate),endFrame=Math.min(channels[0].length,Math.floor(range.end*voice.sampleRate));
      // Music is at least -8 dB; event SFX is at least -5 dB.
      const floorDb=item.kind==="music"?-8:-5,requestedDb=Number(item.volumeDb);
      const volumeDb=Number.isFinite(requestedDb)?Math.max(floorDb,requestedDb):floorDb;
      const linearGain=Math.pow(10,clamp(volumeDb,-18,0)/20);
      const fadeIn=Math.max(0,Number(item.fadeInSeconds)||(item.kind==="music"?1.5:0));
      const fadeOut=Math.max(0,Number(item.fadeOutSeconds)||(item.kind==="music"?1.5:0));
      for(let frame=startFrame;frame<endFrame;frame++){
        const elapsed=frame/voice.sampleRate-range.start;
        const sourceFrame=item.kind==="music"?Math.floor((elapsed*decoded.sampleRate)%Math.max(1,decoded.length)):Math.floor(elapsed*decoded.sampleRate);
        if(sourceFrame<0||sourceFrame>=decoded.length)continue;
        const fade=Math.max(0,Math.min(1,fadeIn?elapsed/fadeIn:1,fadeOut?(range.end-frame/voice.sampleRate)/fadeOut:1));
        const block=Math.min(blockCount-1,Math.floor(frame/blockSize));
        const duck=item.kind==="music"?duckMusic[block]:duckSfx[block];
        const level=linearGain*fade*duck;
        for(let c=0;c<channels.length;c++)channels[c][frame]+=decoded.getChannelData(Math.min(c,decoded.numberOfChannels-1))[sourceFrame]*level;
      }
    }
    // Soft limiting avoids harsh clipping after the volume increase.
    const limiter=Math.tanh(1.08);
    for(const channel of channels)for(let i=0;i<channel.length;i++)channel[i]=Math.tanh(channel[i]*1.08)/limiter;
    return voice;
  }finally{await context.close();}
}

async function renderAttempt({ scenes, audioBuffer, style, fileHandle, width, height, fps, onProgress, signal, logo }, hardwareAcceleration) {
  const videoCodec = await getFirstEncodableVideoCodec(["avc", "vp9", "av1"], { width, height, hardwareAcceleration });
  if (!videoCodec) throw new Error("Browser ini tidak menyediakan encoder video WebCodecs yang cocok.");
  const audioCodec = await getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: audioBuffer.numberOfChannels, sampleRate: audioBuffer.sampleRate });
  let target;
  if (fileHandle) target = (await createWritableTarget(fileHandle)).target;
  else target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: fileHandle ? false : "in-memory" }), target });
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("RAM tidak cukup untuk membuat kanvas render.");
  const video = new CanvasSource(canvas, { codec: videoCodec, bitrate: Math.round(width * height * 2), keyFrameInterval: 4, hardwareAcceleration });
  output.addVideoTrack(video, { frameRate: fps });
  const audio = audioCodec ? new AudioBufferSource({ codec: audioCodec, bitrate: 128000 }) : null;
  if (audio) output.addAudioTrack(audio);
  const bitmaps = [];
  try {
    await output.start();
    if (audio) { await audio.add(audioBuffer); audio.close(); }
    const timeline = scenes.map((scene, i) => ({
      scene, start: Math.max(0, Number(scene.startSeconds) || 0),
      end: Math.max(0.1, Number(scene.endSeconds) || ((Number(scene.startSeconds) || 0) + (Number(scene.durationSeconds) || 5))), i
    }));
    const last = timeline[timeline.length - 1];
    const duration = Math.max(audioBuffer.duration, last.end) + .8;
    const frames = Math.ceil(duration * fps);
    let activeIndex = 0;
    let activeBitmap = null;
    for (let frame = 0; frame < frames; frame++) {
      if (signal?.aborted) throw new Error("Render dibatalkan.");
      const t = frame / fps;
      while (activeIndex < timeline.length - 1 && t >= timeline[activeIndex].end) {
        if (activeBitmap) { activeBitmap.close(); bitmaps.splice(bitmaps.indexOf(activeBitmap), 1); activeBitmap = null; }
        activeIndex++;
      }
      const item = timeline[activeIndex];
      if (!activeBitmap) {
        activeBitmap = await sceneBitmap(item.scene);
        bitmaps.push(activeBitmap);
      }
      const span = Math.max(.1, item.end - item.start);
      const p = clamp((t - item.start) / span, 0, 1);
      ctx.fillStyle = "#101010"; ctx.fillRect(0, 0, width, height);
      drawScene(ctx, activeBitmap, item.scene, p, item.i, width, height);
      const cue = getCue(style.cues, t);
      drawSubtitle(ctx, cue, style, width, height, t);
      drawWatermark(ctx, style, width, height, logo);
      await video.add(t, 1 / fps);
      if (frame % fps === 0) onProgress?.(frame / frames);
    }
    video.close();
    await output.finalize();
    onProgress?.(1);
    return fileHandle ? null : new Blob([target.buffer], { type: "video/mp4" });
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  } finally {
    bitmaps.forEach(bitmap => { try { bitmap.close(); } catch {} });
  }
}
async function renderMp4(options) {
  let lastError;
  const attempts = [
    { width: options.width, height: options.height, hw: "no-preference" },
    { width: options.width, height: options.height, hw: "prefer-software" },
    { width: options.width > options.height ? 960 : 540, height: options.width > options.height ? 540 : 960, hw: "prefer-software" }
  ];
  for (let i = 0; i < attempts.length; i++) {
    const a = attempts[i];
    if (i) options.onStatus?.("Percobaan sebelumnya gagal. Mencoba encoder alternatif " + a.width + "×" + a.height + "...");
    try {
      return await renderAttempt({ ...options, width: a.width, height: a.height }, a.hw);
    } catch (error) {
      lastError = error;
      if (options.signal?.aborted) throw error;
      console.warn("[ANIMACUAN RENDER] attempt", i + 1, error);
      if (/disk|file|permission/i.test(String(error.message || ""))) break;
    }
  }
  throw new Error("Render gagal: " + (lastError?.message || "kesalahan tidak diketahui") + ". Tutup tab lain dan coba kembali; jika masih gagal, renderer akan mencoba 540p.");
}
async function decodeAudio(blob) {
  const context = new AudioContext();
  try { return await context.decodeAudioData(await blob.arrayBuffer()); }
  finally { await context.close(); }
}
async function getRenderSource(requestedKey) {
  if (typeof window.ANIMACUAN_RENDER_SOURCE !== "function") throw new Error("Data Voice Over belum tersambung ke renderer.");
  const source = window.ANIMACUAN_RENDER_SOURCE(requestedKey);
  if (!source?.audioBlob) throw new Error("Audio Voice Over belum tersedia. Generate atau impor audio terlebih dahulu.");
  if (!source?.key) throw new Error("Episode aktif tidak ditemukan.");
  const key = "animacuan_storyboard_v2_" + String(source.key).replace(/[^a-zA-Z0-9_-]/g, "_");
  const saved = JSON.parse(localStorage.getItem(key) || "null");
  if (!saved?.scenes?.length) throw new Error("Storyboard belum tersedia untuk episode ini.");
  const missing = saved.scenes.filter(scene => !scene.imageKey);
  if (missing.length) throw new Error("Ada " + missing.length + " scene yang belum memiliki gambar.");
  return { source, scenes: saved.scenes };
}
function safeOutputBaseName(value) {
  const name = String(value || "Video Narasi").normalize("NFKC")
    .replace(/[\\\/:*?"<>|\u0000-\u001F]/g, " ")
    .replace(/\s+/g, " ").trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 110);
  return name || "Video Narasi";
}
async function startRender(requestedKey, episodeTitle, triggerButton) {
  const button=triggerButton||$("exportButton"),message=$("exportMessage");
  const track=$("renderProgressTrack"),bar=$("renderProgressBar");
  if(!button||button.dataset.busy==="1")return;
  let logo=null,fileHandle=null,completed=false,currentStage='memulai render';
  window.__VND_RENDER_ACTIVE=true;
  window.__VND_RENDER_STATUS_LOCKED=false;
  const progress=(value,mode="determinate")=>{
    if(!track||!bar)return;
    track.hidden=false;
    track.classList.toggle("is-indeterminate",mode==="indeterminate");
    track.classList.remove("is-error","is-complete");
    const pct=Math.max(0,Math.min(100,Number(value)||0));
    bar.style.width=pct+"%";
    track.setAttribute("aria-valuenow",String(Math.round(pct)));
  };
  const status=t=>{
    currentStage=String(t||currentStage);
    if(message)message.textContent=String(t||"");
    const match=String(t||"").match(/(\d+(?:\.\d+)?)%/);
    if(match)progress(Number(match[1]));
    else if(/Memeriksa|Menyiapkan|Memuat|Percobaan|Mencampur/i.test(String(t||"")))progress(0,"indeterminate");
  };
  try{
    button.dataset.busy="1";button.disabled=true;
    progress(0,"indeterminate");
    status("Memeriksa Voice Over dan storyboard...");
    if(window.__ANIMACUAN_VIDEO_MODE==="animation")throw new Error("Mesin ini khusus Video Narasi. Renderer Video Animasi dibuat terpisah.");
    const {source,scenes}=await getRenderSource(requestedKey);
    const outputTitle=safeOutputBaseName(episodeTitle||source.title||"Video Narasi");
    const outputFileName=outputTitle+".mp4";
    // Render langsung menjadi Blob lalu unduh otomatis; tidak meminta dialog simpan VO/MP4.
    status("Membaca audio Voice Over...");
    const voiceBuffer=await decodeAudio(source.audioBlob);
    const sw=window.ANIMACUAN_SUBTITLE_WATERMARK?.getState?.()||{};
    const ratio=document.querySelector('input[name="format"]:checked')?.value||"9:16";
    const width=ratio==="16:9"?1280:720,height=ratio==="16:9"?720:1280;
    const style={...sw,ratio,cues:window.ANIMACUAN_SUBTITLE_WATERMARK?.getCues?.()||[]};
    const plan=window.ANIMACUAN_AUDIO?.getPlan?.(source.key)||{music:[],sfx:[]};
    const missing=[...(plan.music||[]),...(plan.sfx||[])].filter(x=>x.applied&&!x.libraryFile);
    if(missing.length)throw new Error("Ada "+missing.length+" musik/SFX yang sudah diterapkan tetapi file Library tidak ditemukan. Buka Studio Audio, unduh ulang file yang hilang, lalu terapkan kembali.");
    status("Menyiapkan audio Voice Over dan Musik/SFX...");
    const audioBuffer=await mixProjectAudio(voiceBuffer,plan,scenes,status);
    const logoSource=window.ANIMACUAN_SUBTITLE_WATERMARK?.getLogoUrl?.()||style.logoDataUrl||"";
    if(style.watermarkEnabled&&style.logoEnabled&&logoSource){
      try{const logoResponse=await fetch(logoSource);if(!logoResponse.ok)throw new Error("HTTP "+logoResponse.status);logo=await createImageBitmap(await logoResponse.blob());}
      catch(error){throw new Error("Logo watermark tidak dapat dibaca untuk render. Pilih ulang file logo di tahap Subtitle & Watermark. Detail: "+(error?.message||error));}
    }
    status("Menyiapkan "+scenes.length+" scene · "+Math.round(audioBuffer.duration)+" detik...");
    const rendered=await renderMp4({scenes,audioBuffer,style,logo,fileHandle,width,height,fps:24,
      onProgress:p=>status("Merender MP4... "+Math.round(p*100)+"%"),onStatus:status});
    if(fileHandle)status("Render MP4 selesai. File disimpan sebagai "+outputFileName+".");
    else if(rendered){
      const url=URL.createObjectURL(rendered),link=document.createElement("a");
      link.href=url;link.download=outputFileName;document.body.appendChild(link);link.click();link.remove();
      await new Promise(r=>setTimeout(r,1000));URL.revokeObjectURL(url);
      status("Render selesai. Unduhan "+outputFileName+" sudah dimulai.");
    }else throw new Error("Browser tidak mengembalikan file MP4.");
    completed=true;window.__VND_RENDER_STATUS_LOCKED=true;progress(100);track?.classList.add("is-complete");
  }catch(error){
    let detail=error?.message||error?.name||String(error)||"Kesalahan tidak diketahui.";
    if(detail==='Failed to fetch'||detail==='TypeError: Failed to fetch')detail += ' (Tahap: '+currentStage+').';
    if(message)message.textContent=detail.startsWith("Render gagal:")?detail:"Render gagal: "+detail;
    window.__VND_RENDER_STATUS_LOCKED=true;
    if(track){track.hidden=false;track.classList.remove("is-indeterminate","is-complete");track.classList.add("is-error");bar&&(bar.style.width="100%");}
    console.error("[ANIMACUAN RENDER]",error);
  }finally{
    if(logo)try{logo.close();}catch{}
    if(button){button.dataset.busy="0";button.disabled=false;}
    window.__VND_RENDER_ACTIVE=false;
    if(!completed&&track&&!track.classList.contains("is-error"))track.hidden=true;
  }
}

function initRenderEngine() {
  const button = $("exportButton"), message = $("exportMessage");
  if (!button) return;
  button.disabled = false;
  button.querySelector("small")?.remove();
  button.addEventListener("click", () => startRender());
  window.ANIMACUAN_RENDER_EPISODE = (key, title, trigger) => startRender(key, title, trigger);
  if (message) message.textContent = "Renderer lokal siap. Video Narasi akan disimpan sebagai MP4.";
}
initRenderEngine();