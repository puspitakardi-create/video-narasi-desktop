(() => {
  "use strict";
  if (location.origin !== "http://127.0.0.1:8876" || !location.pathname.endsWith("/chrome-canvas-bridge.html")) return;
  const ORIGIN = location.origin;
  window.addEventListener("message", event => {
    if (event.source !== window || event.origin !== ORIGIN) return;
    const message = event.data;
    if (!message || message.type !== "VND_CANVAS_BRIDGE_REQUEST" || typeof message.requestId !== "string") return;
    const request = message.request || {};
    try {
      chrome.runtime.sendMessage({
        target: "VND_CANVAS_BRIDGE",
        action: request.action,
        payload: request.payload && typeof request.payload === "object" ? request.payload : {}
      }, response => {
        const error = chrome.runtime.lastError;
        window.postMessage({
          type: "VND_CANVAS_BRIDGE_RESPONSE",
          requestId: message.requestId,
          response: error ? { ok:false, message:error.message } : (response || {ok:false,message:"VND Bridge tidak memberi respons."})
        }, ORIGIN);
      });
    } catch (error) {
      window.postMessage({type:"VND_CANVAS_BRIDGE_RESPONSE",requestId:message.requestId,response:{ok:false,message:error.message || String(error)}},ORIGIN);
    }
  });
  const announce = () => window.postMessage({type:"VND_CANVAS_BRIDGE_CONTENT_READY",runtimeAvailable:!!chrome?.runtime?.sendMessage},ORIGIN);
  window.addEventListener("DOMContentLoaded", announce, {once:true});
  setTimeout(announce, 900);
})();