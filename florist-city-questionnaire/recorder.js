/* Records straight to MP3 as the florist talks. Pausing just stops feeding the encoder, so however many
   times they pause, the result is one continuous MP3. Pieces are kept on the device every second or so. */
(function(){
"use strict";
var KBPS = 64;
var WORKLET = "registerProcessor('tap',class extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(2048);this.n=0}process(i){var c=i[0][0];if(c){this.b.set(c,this.n);this.n+=c.length;if(this.n>=2048){this.port.postMessage(this.b.slice(0));this.n=0}}return true}})";

/* Device storage, so a refresh or a dropped call doesn't lose the recording */
var Store = (function(){
  var dbp;
  function db(){ return dbp || (dbp = new Promise(function(ok, no){
    var r = indexedDB.open("twm-florist-" + (window.TWM_BACKEND.token || "none"), 1);
    r.onupgradeneeded = function(){ r.result.createObjectStore("parts", { autoIncrement: true }); r.result.createObjectStore("meta"); };
    r.onsuccess = function(){ ok(r.result); }; r.onerror = function(){ no(r.error); };
  })); }
  function run(stores, mode, fn){ return db().then(function(d){ return new Promise(function(ok, no){ var t = d.transaction(stores, mode), out = fn(t); t.oncomplete = function(){ ok(out && out.result); }; t.onerror = t.onabort = function(){ no(t.error); }; }); }); }
  return {
    add: function(part, meta){ return run(["parts", "meta"], "readwrite", function(t){ t.objectStore("parts").add(part); t.objectStore("meta").put(meta, "current"); }).catch(function(){}); },
    load: function(){ return Promise.all([run(["meta"], "readonly", function(t){ return t.objectStore("meta").get("current"); }), run(["parts"], "readonly", function(t){ return t.objectStore("parts").getAll(); })]).then(function(r){ return r[0] && r[1].length ? { meta: r[0], parts: r[1] } : null; }).catch(function(){ return null; }); },
    clear: function(){ return run(["parts", "meta"], "readwrite", function(t){ t.objectStore("parts").clear(); t.objectStore("meta").clear(); }).catch(function(){}); }
  };
})();

function Recorder(tag, limit, on){
  var self = this, ctx, stream, src, node, enc, wake, parts = [], queue = [], queued = 0, samples = 0, rate = 48000, base = 0, sinceSave = [], lastTick = 0;
  self.secs = 0; self.mode = "idle"; self.tag = tag; self.rid = "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function level(b){ var s = 0; for (var i = 0; i < b.length; i++) s += b[i] * b[i]; return Math.min(1, Math.sqrt(s / b.length) * 5); }
  function encode(){
    if (!queued) return;
    var pcm = new Int16Array(queued), o = 0;
    queue.forEach(function(b){ for (var i = 0; i < b.length; i++){ var v = Math.max(-1, Math.min(1, b[i])); pcm[o++] = v < 0 ? v * 32768 : v * 32767; } });
    queue = []; queued = 0;
    for (var p = 0; p < pcm.length; p += 1152) keep(enc.encodeBuffer(pcm.subarray(p, p + 1152)));
  }
  function keep(b){ if (b.length) sinceSave.push(new Uint8Array(b)); }
  function store(){
    if (!sinceSave.length) return;
    var blob = new Blob(sinceSave, { type: "audio/mpeg" }); sinceSave = [];
    parts.push(blob);
    blob.arrayBuffer().then(function(a){ Store.add(a, { tag: self.tag, rid: self.rid, secs: self.secs }); });
  }
  function take(b){
    if (self.mode !== "live") return;
    queue.push(b); queued += b.length; samples += b.length;
    self.secs = base + samples / rate;
    if (queued >= 4608) encode();
    var now = Date.now();
    if (now - lastTick > 90){ lastTick = now; on.tick(self, level(b)); }
    if (sinceSave.length && samples % (rate * 2) < b.length) store();
    if (self.secs >= limit) self.pause("limit");
  }
  function open(){
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !(window.AudioContext || window.webkitAudioContext) || !window.AudioWorkletNode) return Promise.reject(new Error("unsupported"));
    return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function(s){
      stream = s;
      var AC = window.AudioContext || window.webkitAudioContext;
      try { ctx = new AC({ sampleRate: 44100 }); src = ctx.createMediaStreamSource(stream); }
      catch (e) { if (ctx) ctx.close(); ctx = new AC(); src = ctx.createMediaStreamSource(stream); }
      rate = ctx.sampleRate;
      var url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
      return ctx.audioWorklet.addModule(url);
    }).then(function(){
      node = new AudioWorkletNode(ctx, "tap");
      node.port.onmessage = function(e){ take(e.data); };
      src.connect(node); node.connect(ctx.destination); // the node outputs silence; connecting keeps it running
      // A phone call or another app taking the microphone pauses us instead of recording silence
      var tr = stream.getAudioTracks()[0];
      tr.onended = tr.onmute = function(){ if (self.mode === "live") self.pause("interrupted"); };
      ctx.onstatechange = function(){ if (self.mode === "live" && ctx.state !== "running") self.pause("interrupted"); };
      enc = new lamejs.Mp3Encoder(1, rate, KBPS); base = self.secs; samples = 0;
      return ctx.state === "running" ? null : ctx.resume();
    });
  }
  function close(){
    if (enc){ encode(); keep(enc.flush()); store(); enc = null; }
    if (stream) stream.getTracks().forEach(function(t){ t.onended = t.onmute = null; t.stop(); });
    if (ctx){ ctx.onstatechange = null; ctx.close(); }
    stream = ctx = null;
    if (wake){ wake.release().catch(function(){}); wake = null; }
  }
  self.start = function(){
    return open().then(function(){
      self.mode = "live"; self.why = ""; on.change(self);
      if (navigator.wakeLock) navigator.wakeLock.request("screen").then(function(w){ wake = w; if (self.mode !== "live") close(); }, function(){});
    });
  };
  // Pausing releases the microphone, so playback is loud on iPhone and the mic light goes off
  self.pause = function(why){ if (self.mode !== "live") return; self.mode = "paused"; self.why = why || ""; close(); on.change(self); };
  self.file = function(){ return new Blob(parts, { type: "audio/mpeg" }); };
  self.restore = function(saved){ parts = saved.parts.map(function(a){ return new Blob([a], { type: "audio/mpeg" }); }); self.secs = saved.meta.secs; self.rid = saved.meta.rid || self.rid; self.mode = "paused"; self.why = "restored"; };
  self.discard = function(){ if (self.mode === "live"){ self.mode = "idle"; close(); } parts = []; self.secs = 0; self.mode = "idle"; return Store.clear(); };
}
window.TWM_REC = { Recorder: Recorder, load: Store.load };
})();
