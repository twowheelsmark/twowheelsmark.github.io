/* Talks to the Sheet. The link's "c" is sent as "t", because Apps Script reserves "c" and "sid". */
(function(){
"use strict";
var URL_ = window.TWM_SCRIPT_URL, token = (new URLSearchParams(location.search).get("c") || "").trim().toLowerCase();
if (!/^[a-z0-9]{8,32}$/.test(token)) token = "";
function json(r){ return r.json(); }
function post(p){
  p.t = token;
  return fetch(URL_, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(p) }).then(json)
    .then(function(r){ if (!r || !r.ok) throw new Error(r && r.error || "failed"); return r; });
}
function base64(blob){ return new Promise(function(ok, no){ var f = new FileReader(); f.onload = function(){ ok(String(f.result).split(",")[1]); }; f.onerror = no; f.readAsDataURL(blob); }); }
window.TWM_BACKEND = {
  token: token,
  load: function(){ return fetch(URL_ + "?t=" + encodeURIComponent(token)).then(json); },
  save: function(city, a){ return post({ action: "save", city: city, name: a.name, text: a.text, done: a.done, base: a.base }); },
  upload: function(city, rid, blob){ return base64(blob).then(function(d){ return post({ action: "upload", city: city, rid: rid, data: d }); }).then(function(r){ return r.key; }); },
  transcribe: function(key){ return post({ action: "transcribe", key: key }); }
};
})();
