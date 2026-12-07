// Loaded into the AudioWorkletGlobalScope before the DeepFilterNet processor
// (@lofcz/deepfilternet-web/worklet). Its wasm-bindgen glue builds a
// TextDecoder at module scope and imports crypto.getRandomValues; Chromium
// exposes neither to audio worklets, so without these the module throws
// before it registers its processor.

if (typeof globalThis.TextDecoder === 'undefined') {
  // only decodes the (ASCII) messages of errors thrown by the Wasm
  globalThis.TextDecoder = class {
    decode(bytes) {
      if (!bytes) return '';

      let text = '';

      for (let i = 0; i < bytes.length; i++) {
        text += String.fromCharCode(bytes[i]);
      }

      return text;
    }
  };
}

if (typeof globalThis.crypto === 'undefined') {
  // seeds hash maps, nothing security-sensitive
  globalThis.crypto = {
    getRandomValues(view) {
      for (let i = 0; i < view.length; i++) {
        view[i] = Math.floor(Math.random() * 256);
      }

      return view;
    }
  };
}

//# sourceURL=deepfilternet-globals-shim.js
