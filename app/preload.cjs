const { contextBridge } = require('electron');

// Keep the privileged bridge deliberately small. The compatibility shim that
// emulates the subset of chrome.* used by the renderer lives in desktop-shim.js.
contextBridge.exposeInMainWorld('animacuanDesktop', {
  isDesktop: true,
  version: '0.2.4',
  capabilities: {
    gemini: true,
    singleVoiceTts: true,
    soundza: true,
    projects: true,
    mp4Render: 'requires Windows runtime verification',
    storyboardGeminiCanvas: false,
    chatgptWebFallback: false,
    desktopFullPage: true,
    editableMasterVoiceProfile: true,
    subtitleFontMax: 150
  }
});
