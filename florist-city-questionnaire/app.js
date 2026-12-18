(function(){
"use strict";
var CONTACT = "mark@twowheelsmarketing.com", MAX_CITIES = 30, SHOW_FIRST = 6, LIMIT = 600;

/* What helps most. "names" is which list of real nearby places to show beside it. */
var HELPS = [
  { title: "Your stories and people", ask: "A delivery or wedding you still talk about, a personal tie to the city, local businesses you recommend.", eg: "Our lead designer grew up here and did the flowers for her old high school's 50th reunion." },
  { title: "How often you deliver there", ask: "How often your drivers go, and the neighborhoods they visit most, using the names locals use.", eg: "Our drivers make it there daily, and it's usually one of their first stops in the morning.", names: "neighborhoods" },
  { title: "Wedding and event venues", ask: "Setup, parking, lighting, which flowers hold up there.", eg: "The ceremony lawn has no shade, so for summer weddings we skip hydrangeas and use roses instead.", names: "venues" },
  { title: "Hospitals, senior living and funeral homes", ask: "Where deliveries go, who to call, what they won't accept.", eg: "Deliveries go to the front desk on the first floor. The ICU doesn't accept flowers, so we call the family first.", names: "care" },
  { title: "Restaurants, parks, schools and hotels", ask: "The spots people send flowers to, propose at or take photos in.", eg: "Couples take photos by the old fountain, but it gets windy after lunch, so we wire boutonnieres tighter.", names: "spots" },
  { title: "Local events and traditions", ask: "Festivals, school events and holidays that bring in orders.", eg: "The week before the river festival, every shop on Main Street wants planters out front." }
];
var ICON = {
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5v3M8.5 21.5h7"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>'
};
var app = document.getElementById("app"), bar = document.getElementById("bar");
var S = { cfg: null, cities: [], a: {}, cur: "", voice: {}, unsure: {} }, backend = window.TWM_BACKEND, rec = null, stage = "", audioUrl = "";

function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
function $(q, el){ return (el || app).querySelector(q); }
function A(id){ return S.a[id] || (S.a[id] = { text: "" }); }
function city(id){ return S.cities.filter(function(c){ return c.id === id; })[0]; }
function name(id){ var n = A(id).name; return (n === undefined ? city(id).name : n).trim(); }
function say(id){ return name(id) || "this city"; }
function clock(s){ return Math.floor(s / 60) + ":" + ("0" + Math.floor(s % 60)).slice(-2); }

/* ---------- Saving ---------- */
// "base" is the last text we know the Sheet has. If someone else on the same link changed it, both versions are kept.
var timers = {}, busy = {}, again = {}, erased = {};
function tell(id, c, t){ var el = $("#saved"); if (id === S.cur && el){ el.className = "save-state " + c; el.textContent = t; } }
function merge(base, mine, theirs){
  if (mine === base || mine === theirs) return theirs;
  var extra = mine.indexOf(base) === 0 ? mine.slice(base.length) : mine;
  return [theirs.trim(), extra.trim()].filter(String).join("\n\n");
}
function setText(id, t){ A(id).text = t; var x = $("#box"); if (id === S.cur && x && x.value !== t){ x.value = t; grow(x); } if (id === S.cur) quick(); }
function draft(id, on){
  try { if (on) localStorage.setItem("fq." + backend.token + "." + id, JSON.stringify({ text: A(id).text, name: A(id).name, done: !!A(id).done, base: A(id).base || "" })); else localStorage.removeItem("fq." + backend.token + "." + id); } catch (e) {}
}
function save(id, now){ draft(id, true); clearTimeout(timers[id]); tell(id, "", "Saving"); timers[id] = setTimeout(function(){ push(id); }, now ? 0 : 900); }
function push(id){
  if (busy[id]){ again[id] = true; return; }
  var a = A(id), sent = a.text, done = !!a.done, nm = a.name; busy[id] = true; again[id] = false;
  backend.save(id, { text: sent, name: name(id), done: done, base: a.base || "" }).then(function(r){
    busy[id] = false;
    if (r.conflict){ setText(id, merge(a.base || "", a.text, r.text)); a.base = r.text; return push(id); }
    a.base = sent;
    if (again[id] || a.text !== sent || !!a.done !== done || a.name !== nm) return push(id);
    draft(id, false); tell(id, "ok", "Saved");
  }).catch(function(){ busy[id] = false; tell(id, "err", "Couldn't save. Check your connection. We'll keep trying."); clearTimeout(timers[id]); timers[id] = setTimeout(function(){ push(id); }, 5000); });
}

/* ---------- Page ---------- */
function render(){
  var c = S.cfg;
  document.title = c.client + ": your cities | Two Wheels Marketing";
  if (c.logo) document.getElementById("brands").insertAdjacentHTML("beforeend", '<span class="brand-sep" aria-hidden="true"></span><img class="client-logo' + (c.logo_style === "chip" ? " chip" : "") + '" src="' + esc(c.logo) + '" alt="' + esc(c.client) + '">');
  document.getElementById("h1").innerHTML = esc(c.client) + ",<br>tell us about your cities";
  document.getElementById("lede").textContent = "You know things about the cities you deliver to that we can't find online. Your answers help us write city pages that sound like a real local florist, not a national flower website.";
  app.innerHTML = (S.cities.length > 3 ? '<p class="pick">Start with the cities you know best. You don\'t have to do them all.</p>' : "") + '<div class="cities" id="tabs" role="group" aria-label="Choose a city"></div><div id="city"></div><footer><p>Questions? Email <a href="mailto:' + CONTACT + '">' + CONTACT + '</a>.</p></footer>';
  openCity(S.cities[0].id);
}
var showAll = true; // every city shows by default (Ryan, Dec 18). Set false to go back to the first few plus "See all N cities"
function tabs(){
  var el = document.getElementById("tabs"), long = S.cities.length > SHOW_FIRST + 2 && !showAll;
  var list = S.cities.filter(function(c, i){ return !long || i < SHOW_FIRST || c.id === S.cur || A(c.id).done || (A(c.id).text || "").trim(); });
  long = long && list.length < S.cities.length;
  el.innerHTML = list.map(function(c){ return '<button type="button" class="city-tab" data-c="' + c.id + '" aria-selected="' + (c.id === S.cur) + '">' + (A(c.id).done ? "&#10003; " : "") + esc(name(c.id) || "New city") + "</button>"; }).join("") +
    (long ? '<button type="button" class="city-tab add" id="all">See all ' + S.cities.length + " cities</button>" : S.cities.length < MAX_CITIES ? '<button type="button" class="city-tab add" id="add">Add a city</button>' : "");
  el.querySelectorAll("[data-c]").forEach(function(b){ b.addEventListener("click", function(){ openCity(b.dataset.c); }); });
  var add = document.getElementById("add"), all = document.getElementById("all");
  if (all) all.addEventListener("click", function(){ showAll = true; tabs(); });
  if (add) add.addEventListener("click", function(){ var id = "c" + (Math.max.apply(null, S.cities.map(function(c){ return +c.id.slice(1); })) + 1); S.cities.push({ id: id, name: "", names: {} }); openCity(id); });
}
function openCity(id, top){
  if (rec && rec.mode === "live" && id !== S.cur) rec.pause();
  S.cur = id; tabs(); draw();
  if (top) document.getElementById("tabs").scrollIntoView({ block: "start" });
}
function draw(){
  var id = S.cur, c = city(id), n = esc(say(id)), known = c.name && name(id).toLowerCase() === c.name.toLowerCase(), blank = !c.name;
  document.getElementById("city").innerHTML = '<section class="card">' +
    (blank ? '<label class="or" style="margin-top:0" for="cname">Which city?</label><input type="text" id="cname" maxlength="80" autocomplete="off" value="' + esc(name(id)) + '"><div style="height:22px"></div>' : "") +
    '<h2>What do you know about <span id="cn">' + n + "</span> that's personal and not already found online?</h2>" +
    '<p class="easy">Talk or type, whichever is easier. Quick notes are perfect, and we\'ll do the writing.</p><div id="voice"></div>' +
    '<label class="or" for="box" id="boxlabel">Or type it here</label><textarea id="box" maxlength="20000" placeholder="Anything that comes to mind">' + esc(A(id).text) + '</textarea><p class="save-state" id="saved" aria-live="polite"></p><div class="quick" id="quick"></div>' +
    '<div class="helps" id="helps"><h2>What helps us most</h2><p>Skip anything that doesn\'t apply. The examples are made up.</p><ul>' +
    HELPS.map(function(h){
      var near = known && h.names ? ((c.names || {})[h.names] || []) : [];
      return "<li><h3>" + h.title + "</h3><p>" + h.ask + '</p><p class="eg"><b>For example</b>' + h.eg + "</p>" + (near.length ? '<p class="know"><b>Know any of these?</b> ' + near.map(esc).join(", ") + "</p>" : "") + "</li>";
    }).join("") + '</ul></div><div class="finish" id="finish"></div></section>';
  var box = $("#box"); grow(box);
  box.addEventListener("input", function(){ A(id).text = box.value; grow(box); save(id); quick(); });
  var cn = $("#cname");
  if (cn){ cn.addEventListener("input", function(){ A(id).name = cn.value; $("#cn").textContent = say(id); tabs(); finish(); save(id); }); if (!name(id)) cn.focus(); }
  voice(); finish();
}
function grow(t){ t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; }

function markDone(id){
  if (rec && rec.tag === id && stage !== "sending"){ rec.pause(); bar.querySelector(".what").textContent = "Submit your recording first"; return; }
  A(id).done = true; delete erased[id]; save(id, true); tabs(); finish();
}
// A done button right under the answer, once there is something to finish
function quick(){
  var id = S.cur, el = $("#quick"); if (!el) return;
  var n = esc(say(id)), a = A(id), next = S.cities.filter(function(c){ return c.id !== id && !A(c.id).done; })[0];
  var has = (a.text || "").trim() || a.recordings;
  el.innerHTML = a.done
    ? '<div class="qd"><span class="tick">&#10003; ' + n + ' is done</span>' + (next ? '<button type="button" class="btn slim" data-qnext>Next: ' + esc(say(next.id)) + "</button>" : "") + '<button type="button" class="link" data-qreopen>Mark as not done</button></div>'
    : has ? '<button type="button" class="btn done slim" data-qdone>&#10003; I\'m done with ' + n + "</button>" : "";
  var q = $("[data-qdone]", el), x = $("[data-qnext]", el), r = $("[data-qreopen]", el);
  if (q) q.addEventListener("click", function(){ markDone(id); });
  if (x) x.addEventListener("click", function(){ openCity(next.id, true); });
  if (r) r.addEventListener("click", function(){ A(id).done = false; save(id, true); tabs(); finish(); });
}
function finish(){
  var id = S.cur, n = esc(say(id)), el = $("#finish"), next = S.cities.filter(function(c){ return c.id !== id && !A(c.id).done; })[0];
  el.innerHTML = (A(id).done
    ? '<div class="panel good"><h3>' + n + " is done. Thank you!</h3><p>You can still add or change anything.</p>" + (next ? '<button type="button" class="btn" data-next>Go to ' + esc(say(next.id)) + "</button>" : "") + '<div class="redo"><button type="button" class="link" data-reopen>Mark as not done</button><button type="button" class="link" data-restart>Start over</button></div></div>'
    : (erased[id] ? '<div class="panel"><p>Your earlier answer was erased. <button type="button" class="link" data-undo>Bring it back</button></p></div>' : "") + '<button type="button" class="btn done" data-done>I\'m done with ' + n + "</button>") +
    '<p class="small">Please only share names and stories you have permission to use, and tell us about anything we should keep off the website.</p>';
  var d = $("[data-done]", el), x = $("[data-next]", el);
  if (d) d.addEventListener("click", function(){ markDone(id); });
  if (x) x.addEventListener("click", function(){ openCity(next.id, true); });
  var ro = $("[data-reopen]", el), rs = $("[data-restart]", el), un = $("[data-undo]", el);
  if (ro) ro.addEventListener("click", function(){ A(id).done = false; save(id, true); tabs(); finish(); });
  quick();
  if (rs) rs.addEventListener("click", function(){
    if (!rs.dataset.sure && A(id).text.trim()){ rs.dataset.sure = "1"; rs.textContent = "Tap again to erase your answer"; setTimeout(function(){ if (rs.isConnected){ delete rs.dataset.sure; rs.textContent = "Start over"; } }, 5000); return; }
    erased[id] = A(id).text; A(id).done = false; setText(id, ""); S.voice[id] = ""; S.unsure[id] = []; save(id, true); tabs(); voice(); finish();
    document.getElementById("tabs").scrollIntoView({ block: "start" });
  });
  if (un) un.addEventListener("click", function(){ setText(id, [erased[id], A(id).text.trim()].filter(String).join("\n\n")); delete erased[id]; save(id, true); voice(); finish(); });
}

/* ---------- Voice: the button in the card ---------- */
function voice(){
  var id = S.cur, v = S.voice[id], mine = rec && rec.tag === id, el = $("#voice"), h;
  var btn = '<button type="button" class="btn mic" data-rec>' + ICON.mic + (v || (A(id).recordings && A(id).text.trim()) ? "Record more" : "Record your answer") + "</button>";
  var priv = '<p class="allow">If you\'re asked to use the microphone, tap <strong>Allow</strong>.</p><p class="privacy">Recordings are saved to Two Wheels Marketing\'s private files and turned into text so we can write your pages.</p>';
  if (v === "blocked") h = '<div class="panel warn"><h3>We can\'t reach your microphone</h3><p><strong>If you opened this link inside another app</strong>, such as Facebook or Gmail, open it in Safari or Chrome instead.</p><p><strong>If you tapped "Don\'t allow"</strong>, open your browser\'s settings for this website, switch Microphone to Allow, then reload.</p><p>Typing always works too.</p><button type="button" class="btn" data-rec>' + ICON.mic + "Try again</button></div>";
  else if (mine && rec.mode === "idle") h = '<div class="panel ask"><h3>Tap "Allow" to start</h3><p>Your phone or computer is asking if this page can use the microphone. That\'s how we hear your answer.</p></div>';
  else if (mine && stage !== "sending") h = '<div class="panel"><h3>' + (rec.mode === "live" ? "We're listening" : "Your recording is paused") + "</h3><p>Scroll down for ideas. The buttons stay at the bottom of your screen.</p></div>";
  else if (rec && stage !== "sending") h = '<div class="panel"><p>Submit your ' + esc(say(rec.tag)) + " recording first, then you can record this one.</p></div>";
  else if (v === "working") h = '<div class="panel good"><h3>Your recording is saved</h3><p>We\'re turning it into text now. It will show up in the box below.</p></div>';
  else if (v === "later") h = '<div class="panel good" style="margin-bottom:14px"><h3>Your recording is saved. We\'ll take it from here.</h3></div>' + btn;
  else if (v === "heard") h = '<div class="panel good" style="margin-bottom:14px"><h3>Here\'s what we heard</h3><p>It\'s in the box below. Fix anything that\'s off, or leave it as is.</p>' + ((S.unsure[id] || []).length ? "<p>We weren't sure about: <strong>" + S.unsure[id].map(esc).join(", ") + "</strong></p>" : "") + "</div>" + btn;
  else h = btn + priv;
  el.innerHTML = h;
  $("#boxlabel").textContent = v === "heard" ? "Your answer" : "Or type it here";
  var b = $("[data-rec]", el); if (b) b.addEventListener("click", start);
}
function start(){
  var id = S.cur;
  rec = new window.TWM_REC.Recorder(id, LIMIT, { change: changed, tick: tick }); stage = "";
  var asking = setTimeout(function(){ if (rec && rec.mode === "idle") voice(); }, 400); // only shows if the device is actually asking
  rec.start().then(function(){
    clearTimeout(asking); S.voice[id] = "";
    var t = $("#helps").getBoundingClientRect().top + scrollY - 14;
    window.scrollTo({ top: t, behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
  }, function(){ clearTimeout(asking); rec = null; S.voice[id] = "blocked"; voice(); drawBar(); });
}
function changed(){ if (stage !== "sending") stage = ""; drawBar(); if ($("#voice")) voice(); }

/* ---------- Voice: the bar that follows the florist down the page ---------- */
function b(act, cls, label, icon){ return '<button type="button" class="btn ' + cls + '" data-b="' + act + '">' + (icon ? ICON[icon] : "") + label + "</button>"; }
function drawBar(){
  document.body.classList.toggle("has-bar", !!rec); bar.hidden = !rec;
  if (audioUrl){ URL.revokeObjectURL(audioUrl); audioUrl = ""; }
  if (!rec) return;
  var live = rec.mode === "live", full = rec.secs >= LIMIT, h = '<div class="wrap' + (live ? "" : " still") + '"><div class="line"><span class="dot"></span><span class="timer" role="timer">' + clock(rec.secs) + "</span>";
  if (stage === "sending") h += '<span class="what">Sending. Keep this page open.</span></div>';
  else if (live) h += '<div class="level" aria-hidden="true">' + new Array(25).join("<i></i>") + '</div></div><p class="note" id="left" hidden></p><div class="acts">' + b("pause", "line2", "Pause", "pause") + b("stop", "", "Stop", "stop") + "</div>";
  else if (stage === "review" || stage === "retry" || full){
    audioUrl = URL.createObjectURL(rec.file());
    h += '<span class="what">' + (stage === "retry" ? "That didn't send" : full ? "You've reached 10 minutes" : "Ready to submit") + "</span></div>" +
      (stage === "retry" ? '<p class="note warn">Your recording is safe on this device. Check your connection and try again.</p>' : "") + '<audio controls src="' + audioUrl + '"></audio><div class="acts">' + (full ? "" : b("resume", "line2", "Keep recording")) + b("send", "go", stage === "retry" ? "Try again" : "Submit") + '</div><button type="button" class="link" data-b="over">Start over</button>';
  }
  else h += '<span class="what">' + (rec.why === "interrupted" ? "Paused by your phone" : rec.why === "restored" ? "You have an unsent recording" : "Paused") + '</span></div><div class="acts">' + b("resume", "line2", "Keep recording", "mic") + b("send", "go", "Submit") + '</div><button type="button" class="link" data-b="stop">Listen back or start over</button>';
  bar.innerHTML = h + "</div>";
  bar.querySelectorAll("[data-b]").forEach(function(x){ x.addEventListener("click", function(){ act(x.dataset.b, x); }); });
}
var lv = [];
function tick(r, v){
  var t = bar.querySelector(".timer"), L = bar.querySelectorAll(".level i"), left = $("#left", bar); if (!t) return;
  t.textContent = clock(r.secs); lv.push(v); lv = lv.slice(-L.length);
  L.forEach(function(i, k){ i.style.height = Math.max(12, Math.round((lv[lv.length - L.length + k] || 0) * 100)) + "%"; });
  if (LIMIT - r.secs <= 60 && left){ left.hidden = false; left.className = "note warn"; left.textContent = "Less than a minute left"; }
}
function act(what, el){
  var id = rec.tag, r = rec;
  if (what === "pause") return r.pause();
  if (what === "stop"){ r.pause(); stage = "review"; return drawBar(); }
  if (what === "resume"){ stage = ""; if (S.cur !== id) openCity(id); return r.start().catch(function(){ S.voice[id] = "blocked"; voice(); }); }
  if (what === "over"){
    if (!el.dataset.sure){ el.dataset.sure = "1"; el.textContent = "Tap again to delete this recording"; return; }
    return r.discard().then(function(){ rec = null; drawBar(); voice(); });
  }
  stage = "sending"; drawBar();
  backend.upload(id, r.rid, r.file()).then(function(key){
    return r.discard().then(function(){
      rec = null; stage = ""; A(id).recordings = (A(id).recordings || 0) + 1; S.voice[id] = "working"; drawBar(); voice(); quick(); $("#voice").scrollIntoView({ block: "center" });
      return backend.transcribe(key).then(function(x){
        var a = A(id);
        if (x.answer === undefined){ S.voice[id] = "later"; return; }
        S.unsure[id] = x.unsure || []; S.voice[id] = x.text ? "heard" : "later";
        setText(id, merge(a.base || "", a.text, x.answer)); a.base = x.answer;
        if (a.text !== x.answer) save(id, true);
      }).catch(function(){ S.voice[id] = "later"; });
    }).then(function(){ voice(); });
  }, function(){ stage = "retry"; drawBar(); });
}

function notice(title, text){ document.getElementById("lede").textContent = ""; app.innerHTML = '<div class="notice"><h2>' + title + "</h2><p>" + text + ' Questions? Email <a href="mailto:' + CONTACT + '">' + CONTACT + "</a>.</p></div>"; }
if (!backend.token){ notice("Use the link we sent you", "This page is personalized for each florist, so it only opens from your own link."); return; }
backend.load().then(function(r){
  if (!r || !r.ok) return notice("This link isn't active", "It may have been mistyped. We're happy to send a fresh one.");
  S.cfg = r.config; S.cities = r.config.cities.map(function(c, i){ return Object.assign({ id: "c" + (i + 1) }, c); }); S.a = r.answers || {};
  Object.keys(S.a).sort(function(x, y){ return x.slice(1) - y.slice(1); }).forEach(function(id){ if (!city(id)) S.cities.push({ id: id, name: "", names: {} }); });
  S.cities.forEach(function(c){
    var a = A(c.id), d = null; a.base = a.text;
    try { d = JSON.parse(localStorage.getItem("fq." + backend.token + "." + c.id)); } catch (e) {}
    if (d && typeof d.text === "string"){ a.base = d.base || ""; a.text = d.text; a.name = d.name; a.done = d.done; a.resend = true; } // typed before, but never reached us
  });
  render();
  S.cities.forEach(function(c){ if (A(c.id).resend) save(c.id, true); });
  window.TWM_REC.load().then(function(saved){
    if (!saved || !city(saved.meta.tag)) return;
    rec = new window.TWM_REC.Recorder(saved.meta.tag, LIMIT, { change: changed, tick: tick }); rec.restore(saved); openCity(saved.meta.tag); drawBar();
  });
}).catch(function(){ notice("Couldn't load your page", "Check your connection and refresh."); });
})();
