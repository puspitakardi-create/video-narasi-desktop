"use strict";
const CANVAS_URL = "https://share.gemini.google/1p05SGetOek8";
const CANVAS_MATCHES = ["https://gemini.google.com/*","https://share.gemini.google/*","https://accounts.google.com/*"];
const TARGET = "VND_GEMINI_CONTENT";
let activeTabId = null;
let activeFrameId = null;
let busy = false;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function sendFrame(tabId, action, payload = {}, frameId = null) {
  return new Promise((resolve, reject) => {
    const msg = {target:TARGET, action, ...payload};
    const cb = response => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(response || {});
    };
    if (Number.isInteger(frameId)) chrome.tabs.sendMessage(tabId,msg,{frameId},cb);
    else chrome.tabs.sendMessage(tabId,msg,cb);
  });
}
async function waitTab(tabId, timeout=45000) {
  const started=Date.now();
  while(Date.now()-started<timeout){
    const tab=await chrome.tabs.get(tabId).catch(()=>null);
    if(!tab) throw new Error("Tab Gemini tidak ditemukan.");
    const url=String(tab.url||"");
    if(tab.status==="complete" && (url.startsWith("https://gemini.google.com/") || url.startsWith("https://share.gemini.google/") || url.startsWith("https://accounts.google.com/"))) return tab;
    await delay(400);
  }
  throw new Error("Gemini belum selesai dimuat. Coba lagi sebentar.");
}
async function findCanvasFrame(tabId) {
  let frames=[], match=null;
  for(let i=0;i<24;i++){
    try{
      frames=await chrome.scripting.executeScript({target:{tabId,allFrames:true},func:()=>({title:document.title||"",url:location.href||""})});
    }catch(error){if(i===23) throw new Error("Tidak dapat memeriksa frame Canvas Gemini: "+error.message);}
    match=frames.find(x=>String(x.result?.title||"").trim()==="ANIMACUAN Image Generator" && String(x.result?.url||"").includes(".scf.usercontent.goog/"));
    if(match && Number.isInteger(match.frameId)) break;
    await delay(500);
  }
  if(!match || !Number.isInteger(match.frameId)) throw new Error("Aplikasi Canvas yang dipakai belum terdeteksi. Buka Canvas dan tunggu aplikasi tampil.");
  const frameId=match.frameId;
  let status=null;
  try{status=await sendFrame(tabId,"PING",{},frameId);}catch{}
  if(!status?.ok || !status?.ready){
    await chrome.scripting.executeScript({target:{tabId,frameIds:[frameId]},files:["gemini-content.js"]});
    for(let i=0;i<24;i++){await delay(500);try{status=await sendFrame(tabId,"PING",{},frameId);if(status?.ok&&status?.ready)break;}catch{}}
  }
  if(!status?.ok || !status?.ready) throw new Error("Bridge di dalam Canvas belum siap. Muat ulang tab Canvas lalu coba lagi.");
  return {frameId,status};
}
async function ensureCanvas(open=true) {
  const tabs=await chrome.tabs.query({url:CANVAS_MATCHES});
  let tab=tabs.find(x=>String(x.url||"").startsWith("https://accounts.google.com/") || String(x.url||"").startsWith("https://share.gemini.google/1p05SGetOek8") || String(x.url||"").startsWith("https://gemini.google.com/share/"))||null;
  if(!tab && open) tab=await chrome.tabs.create({url:CANVAS_URL,active:true});
  else if(tab && open) tab=await chrome.tabs.update(tab.id,{active:true});
  if(!tab) return {ok:true,ready:false,loggedIn:false,message:"Tab Gemini Canvas belum dibuka."};
  if(open && tab.windowId!=null) await chrome.windows.update(tab.windowId,{focused:true}).catch(()=>{});
  const loaded=await waitTab(tab.id);
  if(String(loaded.url||"").startsWith("https://accounts.google.com/")) return {ok:true,ready:false,loggedIn:false,tabId:tab.id,message:"Login Google diperlukan pada tab Chrome."};
  const found=await findCanvasFrame(tab.id);
  return {ok:true,ready:true,loggedIn:true,tabId:tab.id,frameId:found.frameId,message:"Gemini Canvas siap digunakan."};
}
async function dispatch(action,payload={}) {
  if(action==="OPEN_GEMINI_IMAGE_CANVAS" || action==="CHECK_GEMINI_IMAGE_SESSION"){
    if(action==="OPEN_GEMINI_IMAGE_CANVAS"){
      const tabs=await chrome.tabs.query({url:CANVAS_MATCHES});
      let tab=tabs.find(x=>String(x.url||"").startsWith("https://accounts.google.com/")||String(x.url||"").startsWith("https://share.gemini.google/1p05SGetOek8")||String(x.url||"").startsWith("https://gemini.google.com/share/"))||null;
      if(!tab) tab=await chrome.tabs.create({url:CANVAS_URL,active:true});
      else tab=await chrome.tabs.update(tab.id,{active:true});
      if(tab.windowId!=null) await chrome.windows.update(tab.windowId,{focused:true}).catch(()=>{});
      const loaded=await waitTab(tab.id);
      if(String(loaded.url||"").startsWith("https://accounts.google.com/")) return {ok:true,ready:false,loggedIn:false,tabId:tab.id,message:"Login Google diperlukan pada tab Chrome."};
    }
    return await ensureCanvas(true);
  }
  if(action==="CANCEL_STORYBOARD_IMAGE"){
    if(activeTabId===null) return {ok:true,cancelled:false,message:"Tidak ada proses gambar aktif."};
    try{return await sendFrame(activeTabId,"CANCEL_GENERATION",{},activeFrameId);}catch(e){return {ok:false,message:e.message};}
  }
  if(action==="GENERATE_STORYBOARD_IMAGE"){
    if(busy) throw new Error("Masih ada proses generate gambar yang berjalan.");
    if(!String(payload.prompt||"").trim()) throw new Error("Prompt gambar kosong.");
    busy=true;
    try{
      const session=await ensureCanvas(true);
      if(!session.ready) throw new Error(session.message||"Gemini Canvas belum siap.");
      activeTabId=session.tabId; activeFrameId=session.frameId;
      const result=await sendFrame(session.tabId,"GENERATE_IMAGE",{
        prompt:String(payload.prompt).trim(),
        sceneNumber:Number(payload.sceneNumber)||undefined,
        ratio:["9:16","16:9","4:3","1:1","3:4"].includes(payload.ratio)?payload.ratio:"9:16"
      },session.frameId);
      if(!result?.ok || !result.dataUrl) throw new Error(result?.message||"Canvas tidak mengembalikan gambar.");
      return {ok:true,dataUrl:result.dataUrl,mimeType:result.mimeType||"image/png",tabId:session.tabId};
    }finally{activeTabId=null;activeFrameId=null;busy=false;}
  }
  throw new Error("Aksi Canvas tidak dikenal: "+String(action));
}
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  if(message?.target!=="VND_CANVAS_BRIDGE") return false;
  dispatch(String(message.action||""),message.payload||{}).then(sendResponse).catch(error=>sendResponse({ok:false,message:error.message||String(error)}));
  return true;
});
console.log("[VND] Chrome Canvas Bridge service worker aktif.");
