(() => {
  "use strict";
  const API = "http://127.0.0.1:8875";
  const state = document.getElementById("state");
  let running = true;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function poll() {
    while (running) {
      try {
        const response = await fetch(API + "/canvas/next", { cache:"no-store" });
        const data = await response.json();
        if (data.request) {
          state.textContent = "Menghubungkan ke Google Canvas melalui Chrome DevTools: " + data.request.action;
          let result;
          try {
            const dispatched = await fetch(API + "/canvas/dispatch", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ id:data.request.id }) });
            const body = await dispatched.json();
            result = body.response || { ok:false, message:body.message || "Gagal meneruskan perintah ke Chrome." };
          } catch (error) { result = { ok:false, message:error.message || String(error) }; }
          await fetch(API + "/canvas/complete", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ id:data.request.id, response:result }) }).catch(()=>{});
          state.textContent = result?.ok === false ? "Perintah gagal: " + (result.message || "Tidak diketahui") : "Chrome Canvas Bridge aktif. Siap menerima storyboard.";
        } else {
          state.textContent = "Bridge lokal aktif — menunggu perintah dari VIDEO NARASI DESKTOP.";
          await sleep(650);
        }
      } catch (error) {
        state.textContent = "Menunggu Local Engine VND: " + (error.message || String(error));
        await sleep(1500);
      }
    }
  }
  poll();
  window.addEventListener("beforeunload", () => { running = false; });
})();