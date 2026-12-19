// "Film them": a rock-star camera for filming a friend on the mic (phone page and the Oke Night app).
//
// Stage filters drawn over the phone's own camera, a music-video title card that knows who is singing, pyro that
// fires when the room gets loud, other phones' emoji reactions floating up, and an Oke Night tag. Record a clip
// (up to 60 s) or take a photo, then share it from the phone's own share sheet or save it.
// In the app, a finished video is re-encoded on the phone to a standard MP4 (H.264 + AAC, the OkeClip plugin in
// app/ios/App/App/OkeClipPlugin.swift and app/android/.../OkeClipPlugin.java) so every social app takes it, then shared
// with the Share plugin or saved to the photo library. On the website, the browser records MP4 where it can.
//
// Legal and privacy rules this file keeps on purpose (see privacy.html "Camera" and terms.html "Videos you make"):
// - Nothing leaves the phone. No upload, no server call, no analytics on what is filmed. The clip is a local blob
//   that only goes anywhere if the person taps Share or Save.
// - No face detection, face tracking or face geometry of any kind (Illinois BIPA). The effects are drawn over the
//   whole frame and never look at who is in it. Face filters, if ever added, need their own consent step and review.
// - The mic level is used live, on the phone, only to time the pyro. It's not recorded separately or kept.
// - First use shows a short notice: film only people who are OK with it, follow the bar's rules, and the person
//   who posts a clip is responsible for it, including the music in it.
// - No album covers, band names, band logos or real people's likenesses are drawn into the video. The title card
//   shows the singer's name and the song title and artist as text only (the same facts the page already shows).
// - No mention of the karaoke software anywhere.
//
//   OkeCam.supported()          -> true when this browser can open the camera and record
//   OkeCam.open({ now, venue }) -> opens the camera. now() returns { singer, title, artist } or null, read every frame
//                                  so the title card follows the song. venue = { name, url } for the tag.
//   OkeCam.react(emoji)         -> floats an emoji up while the camera is open (reactions from other phones)
(function () {
  const W = 720, H = 1280, MAX_S = 60, OK_KEY = "oke-cam-ok";
  const FILTERS = [
    { id: "arena", name: "Arena Lights", e: "🔦" },
    { id: "pyro", name: "Pyro", e: "🔥" },
    { id: "vhs", name: "VHS Tape", e: "📼" },
    { id: "mtv", name: "Music Video", e: "📺" },
    { id: "gold", name: "Gold Record", e: "💿" },
  ];
  const css = `
.okc { position: fixed; inset: 0; z-index: 200; background: #000; color: #fff; display: flex; flex-direction: column; font-family: "Figtree", system-ui, sans-serif;
  touch-action: manipulation; -webkit-user-select: none; user-select: none; }
.okc canvas, .okc .okc-prev { flex: 1; min-height: 0; width: 100%; object-fit: contain; background: #000; display: block; }
.okc video.okc-src { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.okc-top { position: absolute; top: 0; left: 0; right: 0; display: flex; justify-content: space-between; align-items: center; padding: calc(10px + env(safe-area-inset-top)) 12px 10px; gap: 8px; }
.okc-btn { min-width: 46px; height: 46px; border-radius: 999px; border: 0; background: rgba(0,0,0,.5); color: #fff; font: 700 17px/1 inherit; padding: 0 14px; cursor: pointer; }
.okc-time { font: 700 17px/1 "DM Mono", monospace; background: #e0245e; border-radius: 999px; padding: 8px 12px; }
.okc-time[hidden] { display: none; }
.okc-bot { padding: 10px 0 calc(14px + env(safe-area-inset-bottom)); background: linear-gradient(transparent, rgba(0,0,0,.85) 30%); display: grid; gap: 12px; position: absolute; left: 0; right: 0; bottom: 0; }
.okc-fl { display: flex; gap: 8px; overflow-x: auto; padding: 0 12px; scrollbar-width: none; }
.okc-fl::-webkit-scrollbar { display: none; }
.okc-f { flex: none; border: 2px solid rgba(255,255,255,.25); background: rgba(0,0,0,.45); color: #fff; border-radius: 999px; padding: 8px 14px; font: 700 16px/1 inherit; cursor: pointer; white-space: nowrap; }
.okc-f.on { border-color: #f5b84a; background: rgba(245,184,74,.25); }
.okc-row { display: flex; justify-content: center; align-items: center; gap: 28px; }
.okc-rec { width: 78px; height: 78px; border-radius: 50%; border: 5px solid #fff; background: #ff5c9d; cursor: pointer; }
.okc-rec.on { background: #e0245e; border-radius: 22px; transform: scale(.8); }
.okc-side { width: 54px; height: 54px; border-radius: 50%; border: 0; background: rgba(255,255,255,.18); color: #fff; font-size: 24px; cursor: pointer; }
.okc-msg { text-align: center; font-size: 15px; color: #f6ecf8; min-height: 18px; padding: 0 16px; }
.okc-sheet { position: absolute; inset: 0; display: grid; place-items: center; padding: 20px; background: rgba(23,13,28,.94); overflow-y: auto; }
.okc-card { max-width: 420px; display: grid; gap: 12px; text-align: left; }
.okc-card h2 { margin: 0; font: 400 26px/1.1 "Bungee", Impact, sans-serif; color: #ff5c9d; }
.okc-card p, .okc-card li { margin: 0; font-size: 17px; line-height: 1.4; color: #f6ecf8; }
.okc-card ul { margin: 0; padding-left: 20px; display: grid; gap: 8px; }
.okc-card a { color: #f5b84a; }
.okc-go { height: 52px; border-radius: 14px; border: 0; background: #ff5c9d; color: #fff; font: 800 18px/1 inherit; cursor: pointer; }
.okc-ghost { height: 48px; border-radius: 14px; border: 1px solid rgba(255,255,255,.3); background: transparent; color: #fff; font: 700 17px/1 inherit; cursor: pointer; }
.okc-acts { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding: 12px 12px calc(14px + env(safe-area-inset-bottom)); }
.okc-acts .okc-go { grid-column: 1 / -1; }
`;
  let st = null; // the open camera

  function supported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);
  }
  function mk(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function stored(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function mime() {
    const c = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
    return c.find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || "";
  }

  function open(opts) {
    if (st) return;
    if (!document.getElementById("okc-css")) { const s = mk("style"); s.id = "okc-css"; s.textContent = css; document.head.append(s); }
    const root = mk("div", "okc"); root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "Film them camera");
    document.body.append(root);
    document.documentElement.style.overflow = "hidden";
    st = { root, opts: opts || {}, filter: FILTERS[0].id, facing: "environment", parts: [], floats: [], pyroT: 0, level: 0, avg: 0, t0: performance.now() };
    if (stored(OK_KEY) === "1") start(); else notice();
  }

  function close() {
    if (!st) return;
    const s = st; st = null;
    cancelAnimationFrame(s.raf);
    try { if (s.rec && s.rec.state !== "inactive") s.rec.stop(); } catch (e) {}
    stopStream(s);
    if (s.audio) try { s.audio.close(); } catch (e) {}
    if (s.url) URL.revokeObjectURL(s.url);
    clearClips();
    s.root.remove();
    document.documentElement.style.overflow = "";
  }
  function stopStream(s) { if (s.stream) s.stream.getTracks().forEach((t) => t.stop()); s.stream = null; }

  // First use: what this does, and the rules for filming people.
  function notice() {
    const sh = mk("div", "okc-sheet"), c = mk("div", "okc-card");
    c.append(mk("h2", null, "Make them a rock star"));
    const ul = mk("ul");
    [
      "Only film people who are OK with it, and follow the bar’s rules.",
      "Your video stays on your phone. Oke Night doesn’t upload it, keep it or see it.",
      "The effects are drawn on your phone. Nothing scans or tracks faces.",
      "If you post it, it’s your post. You’re responsible for it, including the music playing in it.",
    ].forEach((t) => ul.append(mk("li", null, t)));
    const more = mk("p"); const a = mk("a", null, "Privacy"); a.href = "/privacy#camera"; a.target = "_blank"; a.rel = "noopener";
    const b = mk("a", null, "rules"); b.href = "/terms#videos"; b.target = "_blank"; b.rel = "noopener";
    more.append(document.createTextNode("More in our "), a, document.createTextNode(" and "), b, document.createTextNode("."));
    const go = mk("button", "okc-go", "Got it, open the camera"); go.type = "button";
    const no = mk("button", "okc-ghost", "Not now"); no.type = "button";
    go.addEventListener("click", () => { stored(OK_KEY, "1"); sh.remove(); start(); });
    no.addEventListener("click", close);
    c.append(ul, more, go, no); sh.append(c); st.root.append(sh); go.focus();
  }

  async function getStream(facing) {
    const video = { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } };
    try { return { s: await navigator.mediaDevices.getUserMedia({ video, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }), mic: true }; }
    catch (e) { if (e && (e.name === "NotAllowedError" || e.name === "SecurityError")) { try { return { s: await navigator.mediaDevices.getUserMedia({ video }), mic: false }; } catch (e2) { throw e2; } } throw e; }
  }

  async function start() {
    const s = st, root = s.root;
    const v = mk("video", "okc-src"); v.playsInline = true; v.muted = true; v.autoplay = true; v.setAttribute("playsinline", "");
    const cv = mk("canvas"); cv.width = W; cv.height = H; cv.setAttribute("aria-label", "Camera preview");
    const top = mk("div", "okc-top"), x = mk("button", "okc-btn", "✕"), time = mk("span", "okc-time", "0:00"), flip = mk("button", "okc-btn", "🔄");
    x.type = flip.type = "button"; x.setAttribute("aria-label", "Close camera"); flip.setAttribute("aria-label", "Switch camera"); time.hidden = true;
    top.append(x, time, flip);
    const bot = mk("div", "okc-bot"), fl = mk("div", "okc-fl"), row = mk("div", "okc-row"), msg = mk("div", "okc-msg");
    msg.setAttribute("role", "status"); msg.setAttribute("aria-live", "polite");
    FILTERS.forEach((f) => { const b = mk("button", "okc-f" + (f.id === s.filter ? " on" : ""), f.e + " " + f.name); b.type = "button"; b.dataset.f = f.id;
      b.addEventListener("click", () => { s.filter = f.id; fl.querySelectorAll(".okc-f").forEach((o) => o.classList.toggle("on", o === b)); }); fl.append(b); });
    const snap = mk("button", "okc-side", "📸"), rec = mk("button", "okc-rec"), boom = mk("button", "okc-side", "🔥");
    snap.type = rec.type = boom.type = "button"; snap.setAttribute("aria-label", "Take a photo"); rec.setAttribute("aria-label", "Record video"); boom.setAttribute("aria-label", "Fire the pyro");
    row.append(snap, rec, boom);
    bot.append(fl, row, msg);
    root.append(v, cv, top, bot);
    Object.assign(s, { v, cv, ctx: cv.getContext("2d"), time, msg, recBtn: rec });
    x.addEventListener("click", close);
    flip.addEventListener("click", async () => { if (s.rec) return; s.facing = s.facing === "user" ? "environment" : "user"; await camera(); });
    boom.addEventListener("click", () => pyro(s, 1));
    rec.addEventListener("click", () => (s.rec ? stopRec(s) : startRec(s)));
    snap.addEventListener("click", () => photo(s));
    await camera();
    if (st === s) loop();
  }

  async function camera() {
    const s = st; if (!s) return;
    stopStream(s);
    s.msg.textContent = "";
    try { const r = await getStream(s.facing); if (st !== s) { r.s.getTracks().forEach((t) => t.stop()); return; } s.stream = r.s; s.mic = r.mic; }
    catch (e) { s.msg.textContent = "The camera didn’t open. Allow camera access for this site in your browser settings, then try again."; return; }
    s.v.srcObject = s.stream;
    try { await s.v.play(); } catch (e) {}
    if (!s.mic) s.msg.textContent = "No mic access, so videos will be silent and the pyro won’t hear the crowd.";
    listen(s);
  }

  // The room's loudness, from the same mic stream, only to time the pyro. Nothing is kept.
  function listen(s) {
    if (!s.mic || !s.stream) return;
    try {
      if (!s.audio) s.audio = new (window.AudioContext || window.webkitAudioContext)();
      if (s.audio.state === "suspended") s.audio.resume();
      const src = s.audio.createMediaStreamSource(new MediaStream(s.stream.getAudioTracks()));
      const an = s.audio.createAnalyser(); an.fftSize = 512; src.connect(an);
      s.an = an; s.buf = new Uint8Array(an.fftSize);
    } catch (e) { s.an = null; }
  }
  function loudness(s) {
    if (!s.an) return 0;
    s.an.getByteTimeDomainData(s.buf);
    let sum = 0; for (let i = 0; i < s.buf.length; i++) { const d = (s.buf[i] - 128) / 128; sum += d * d; }
    return Math.sqrt(sum / s.buf.length);
  }

  // ---------- drawing ----------
  function loop() {
    const s = st; if (!s) return;
    s.raf = requestAnimationFrame(loop);
    const t = (performance.now() - s.t0) / 1000, c = s.ctx;
    const lv = loudness(s); s.level = s.level * 0.7 + lv * 0.3; s.avg = s.avg * 0.995 + lv * 0.005;
    if (s.an && s.level > 0.08 && s.level > s.avg * 2.2 && t - s.pyroT > 2.5) pyro(s, Math.min(1, s.level * 4));
    drawVideo(s, c);
    const f = s.filter;
    if (f === "arena") arena(c, t, s.level);
    if (f === "vhs") vhs(c, t);
    if (f === "gold") gold(c, t);
    sparks(s, c, f === "pyro" ? 1 : 0.35, t);
    if (f === "pyro") { const g = c.createLinearGradient(0, H * 0.6, 0, H); g.addColorStop(0, "rgba(255,90,0,0)"); g.addColorStop(1, "rgba(255,90,0," + (0.18 + s.level) + ")"); c.fillStyle = g; c.fillRect(0, H * 0.6, W, H * 0.4); }
    floats(s, c);
    title(s, c, f === "mtv", f === "vhs");
    tag(s, c);
    if (s.rec) { const el = (performance.now() - s.recT) / 1000; s.time.textContent = Math.floor(el / 60) + ":" + String(Math.floor(el % 60)).padStart(2, "0"); if (el >= MAX_S) stopRec(s); }
  }

  function drawVideo(s, c) {
    const v = s.v, vw = v.videoWidth, vh = v.videoHeight;
    c.fillStyle = "#000"; c.fillRect(0, 0, W, H);
    if (!vw || !vh) return;
    const k = Math.max(W / vw, H / vh), dw = vw * k, dh = vh * k;
    c.save();
    if (s.facing === "user") { c.translate(W, 0); c.scale(-1, 1); }
    c.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
    c.restore();
  }

  function arena(c, t, lv) {
    c.save();
    c.fillStyle = "rgba(20,0,40,.22)"; c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = "lighter";
    const cols = ["255,60,160", "60,140,255", "255,190,60", "140,80,255"];
    for (let i = 0; i < 4; i++) {
      const x0 = W * (0.12 + i * 0.25), a = Math.sin(t * (0.6 + i * 0.17) + i * 1.7) * 0.5, len = H * 1.1, w = 0.16 + lv * 0.4;
      const g = c.createLinearGradient(x0, 0, x0 + Math.sin(a) * len, Math.cos(a) * len);
      g.addColorStop(0, "rgba(" + cols[i] + ",.55)"); g.addColorStop(1, "rgba(" + cols[i] + ",0)");
      c.fillStyle = g; c.beginPath(); c.moveTo(x0, -10);
      c.lineTo(x0 + Math.sin(a - w) * len, Math.cos(a - w) * len); c.lineTo(x0 + Math.sin(a + w) * len, Math.cos(a + w) * len); c.closePath(); c.fill();
      c.fillStyle = "rgba(255,255,255,.9)"; c.beginPath(); c.arc(x0, 0, 14, 0, Math.PI * 2); c.fill();
    }
    // haze
    const hz = c.createRadialGradient(W / 2, H * 0.35, 50, W / 2, H * 0.35, H * 0.7); hz.addColorStop(0, "rgba(255,255,255,.08)"); hz.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = hz; c.fillRect(0, 0, W, H);
    c.restore();
    // a row of lighters along the bottom
    for (let i = 0; i < 9; i++) {
      const x = W * (0.06 + i * 0.11) + Math.sin(t * 0.8 + i) * 12, y = H - 150 - (i % 3) * 22 + Math.sin(t * 1.3 + i * 2) * 6;
      c.fillStyle = "#1a1a1a"; c.fillRect(x - 8, y, 16, 34);
      const fh = 26 + Math.sin(t * 12 + i * 3) * 5, g = c.createRadialGradient(x, y - fh / 2, 2, x, y - fh / 2, fh);
      g.addColorStop(0, "rgba(255,250,200,1)"); g.addColorStop(0.4, "rgba(255,170,40,.85)"); g.addColorStop(1, "rgba(255,90,0,0)");
      c.fillStyle = g; c.beginPath(); c.ellipse(x, y - fh / 2, 8, fh / 1.4, Math.sin(t * 3 + i) * 0.12, 0, Math.PI * 2); c.fill();
    }
  }

  function vhs(c, t) {
    c.save();
    // colour bleed: a red and a blue copy shifted a little
    c.globalCompositeOperation = "screen"; c.globalAlpha = 0.18;
    c.drawImage(c.canvas, 6, 0); c.drawImage(c.canvas, -6, 0);
    c.globalCompositeOperation = "source-over"; c.globalAlpha = 1;
    c.fillStyle = "rgba(255,220,180,.07)"; c.fillRect(0, 0, W, H);
    c.fillStyle = "rgba(0,0,0,.22)"; for (let y = 0; y < H; y += 4) c.fillRect(0, y, W, 1);
    const band = (t * 260) % (H + 200) - 100; c.fillStyle = "rgba(255,255,255,.08)"; c.fillRect(0, band, W, 26);
    c.drawImage(c.canvas, 0, band + 4, W, 14, 10, band + 4, W, 14);
    // 4:3 bars
    c.fillStyle = "#000"; c.fillRect(0, 0, W, 150); c.fillRect(0, H - 150, W, 150);
    c.font = "700 34px 'DM Mono', monospace"; c.fillStyle = "#fff"; c.textBaseline = "top";
    c.fillText("PLAY ▶", 40, 180);
    if (Math.floor(t * 2) % 2) { c.fillStyle = "#ff2a2a"; c.beginPath(); c.arc(W - 150, 196, 11, 0, Math.PI * 2); c.fill(); c.fillStyle = "#fff"; c.fillText("LIVE", W - 132, 180); }
    const d = new Date(), mo = d.toLocaleString("en-US", { month: "short" }).toUpperCase();
    c.fillText(mo + " " + String(d.getDate()).padStart(2, "0") + " " + d.getFullYear(), 40, H - 330);
    c.fillText(d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }), 40, H - 290);
    c.restore();
  }

  function gold(c, t) {
    c.save();
    const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#fff1b8"); g.addColorStop(0.35, "#d79b2b"); g.addColorStop(0.6, "#ffe08a"); g.addColorStop(1, "#a86b12");
    c.strokeStyle = g; c.lineWidth = 26; c.strokeRect(13, 13, W - 26, H - 26); c.lineWidth = 3; c.strokeRect(40, 40, W - 80, H - 80);
    // spinning gold record, top right
    const cx = W - 130, cy = 200, r = 92;
    c.translate(cx, cy); c.rotate(t * 2.2);
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = "rgba(120,70,0,.35)"; c.lineWidth = 1.5; for (let k = r - 8; k > 30; k -= 7) { c.beginPath(); c.arc(0, 0, k, 0, Math.PI * 2); c.stroke(); }
    c.fillStyle = "#ff5c9d"; c.beginPath(); c.arc(0, 0, 28, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#170d1c"; c.beginPath(); c.arc(0, 0, 5, 0, Math.PI * 2); c.fill();
    c.fillStyle = "rgba(255,255,255,.5)"; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, r, -0.3, 0.1); c.fill();
    c.restore();
    c.save();
    c.fillStyle = "rgba(20,10,0,.75)"; c.fillRect(W - 250, 310, 220, 54);
    c.strokeStyle = "#f5b84a"; c.lineWidth = 2; c.strokeRect(W - 250, 310, 220, 54);
    c.fillStyle = "#f5b84a"; c.font = "400 22px 'Bungee', Impact, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText("CERTIFIED OKE", W - 140, 338);
    // sparkle glints on the frame
    for (let i = 0; i < 6; i++) { const p = ((t * 0.15 + i / 6) % 1), x = p < 0.5 ? p * 2 * W : W, y = p < 0.5 ? 13 : (p - 0.5) * 2 * H; star(c, x, y, 10 + 6 * Math.sin(t * 6 + i)); }
    c.restore();
  }
  function star(c, x, y, r) { c.fillStyle = "#fff"; c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r * 0.25, y - r * 0.25); c.lineTo(x + r, y); c.lineTo(x + r * 0.25, y + r * 0.25); c.lineTo(x, y + r); c.lineTo(x - r * 0.25, y + r * 0.25); c.lineTo(x - r, y); c.lineTo(x - r * 0.25, y - r * 0.25); c.closePath(); c.fill(); }

  // Pyro: flame jets from the bottom corners and a burst of sparks.
  function pyro(s, power) {
    s.pyroT = (performance.now() - s.t0) / 1000;
    const n = Math.round(60 + 120 * power);
    for (let i = 0; i < n; i++) {
      const left = i % 2 === 0, x = left ? 40 : W - 40;
      s.parts.push({ x, y: H - 40, vx: (left ? 1 : -1) * (1 + Math.random() * 5), vy: -(14 + Math.random() * 18) * (0.6 + power * 0.6), life: 1, d: 0.012 + Math.random() * 0.018, r: 3 + Math.random() * 6, fire: i % 3 === 0 });
    }
  }
  function sparks(s, c, rate, t) {
    if (Math.random() < 0.5 * rate) s.parts.push({ x: Math.random() * W, y: H + 10, vx: (Math.random() - 0.5) * 1.5, vy: -(3 + Math.random() * 5), life: 1, d: 0.01 + Math.random() * 0.01, r: 1.5 + Math.random() * 2.5 });
    c.save(); c.globalCompositeOperation = "lighter";
    for (const p of s.parts) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.35; p.life -= p.d;
      const a = Math.max(0, p.life);
      if (p.fire) { const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 5); g.addColorStop(0, "rgba(255,220,120," + a + ")"); g.addColorStop(1, "rgba(255,60,0,0)"); c.fillStyle = g; c.beginPath(); c.arc(p.x, p.y, p.r * 5, 0, Math.PI * 2); c.fill(); }
      else { c.fillStyle = "rgba(255," + Math.round(180 + 70 * a) + ",90," + a + ")"; c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill(); }
    }
    c.restore();
    s.parts = s.parts.filter((p) => p.life > 0 && p.y < H + 40).slice(-500);
  }

  function floats(s, c) {
    if (!s.floats.length) return;
    c.save(); c.textAlign = "center"; c.textBaseline = "middle";
    for (const f of s.floats) { f.y -= 4; f.life -= 0.012; c.globalAlpha = Math.max(0, f.life); c.font = Math.round(64 + (1 - f.life) * 30) + "px system-ui, 'Apple Color Emoji', 'Noto Color Emoji', sans-serif"; c.fillText(f.e, f.x + Math.sin(f.life * 9) * 18, f.y); }
    c.restore();
    s.floats = s.floats.filter((f) => f.life > 0);
  }

  function fit(c, text, max, size, font) { let z = size; c.font = font.replace("%", z); while (z > 18 && c.measureText(text).width > max) { z -= 2; c.font = font.replace("%", z); } return z; }

  // The title card: singer, song, artist. Big music-video style on "Music Video", a small strip on the rest.
  function title(s, c, big, vhsOn) {
    let now = null; try { now = s.opts.now && s.opts.now(); } catch (e) {}
    if (!now || !now.singer) return;
    const song = now.title ? "“" + now.title + "”" : "", art = now.artist || "";
    c.save(); c.textBaseline = "alphabetic";
    if (big) {
      const x = 44, y = H - 560, w = W - 88; // above the Oke Night tag
      c.fillStyle = "rgba(0,0,0,.55)"; c.fillRect(x - 14, y - 70, w + 28, 230);
      c.fillStyle = "#ff5c9d"; c.fillRect(x - 14, y - 70, 10, 230);
      c.fillStyle = "#fff"; fit(c, now.singer, w, 60, "400 %px 'Bungee', Impact, sans-serif"); c.fillText(now.singer, x + 10, y);
      c.fillStyle = "#f5b84a"; fit(c, song, w, 40, "800 %px 'Figtree', system-ui, sans-serif"); c.fillText(song, x + 10, y + 58);
      c.fillStyle = "#e6d8ea"; fit(c, art, w, 32, "600 %px 'Figtree', system-ui, sans-serif"); c.fillText(art, x + 10, y + 104);
      c.fillStyle = "#fff"; c.font = "700 24px 'DM Mono', monospace"; c.fillText("LIVE AT " + ((s.opts.venue && s.opts.venue.name) || "OKE NIGHT").toUpperCase(), x + 10, y + 144);
    } else {
      const y = vhsOn ? 240 : 96 + (window.visualViewport ? 0 : 0), line = now.singer + (song ? "  ·  " + song : "");
      c.font = "800 30px 'Figtree', system-ui, sans-serif";
      const z = fit(c, line, W - 140, 30, "800 %px 'Figtree', system-ui, sans-serif"), tw = c.measureText(line).width;
      c.fillStyle = "rgba(0,0,0,.5)"; c.fillRect((W - tw) / 2 - 18, y - z - 6, tw + 36, z + 22);
      c.fillStyle = "#fff"; c.textAlign = "center"; c.fillText(line, W / 2, y + 4);
    }
    c.restore();
  }

  // The Oke Night tag, bottom right. Always drawn, so a shared clip says where it came from.
  function tag(s, c) {
    const url = (s.opts.venue && s.opts.venue.url) || "okenight.com";
    c.save(); c.textAlign = "right"; c.textBaseline = "alphabetic";
    c.shadowColor = "rgba(0,0,0,.8)"; c.shadowBlur = 8;
    c.fillStyle = "#ff5c9d"; c.font = "400 30px 'Bungee', Impact, sans-serif"; c.fillText("OKE NIGHT", W - 34, H - 290);
    c.fillStyle = "#fff"; c.font = "600 22px 'DM Mono', monospace"; c.fillText(url, W - 34, H - 260);
    c.restore();
  }

  // ---------- recording ----------
  function startRec(s) {
    const type = mime();
    const out = s.cv.captureStream(30);
    if (s.mic && s.stream) s.stream.getAudioTracks().forEach((tr) => out.addTrack(tr));
    let rec; try { rec = new MediaRecorder(out, type ? { mimeType: type, videoBitsPerSecond: 4000000 } : undefined); }
    catch (e) { s.msg.textContent = "This browser can’t record video. Try the 📸 photo button."; return; }
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => { if (st !== s) return; const b = new Blob(chunks, { type: rec.mimeType || type || "video/webm" }); s.rec = null; s.recBtn.classList.remove("on"); s.time.hidden = true; if (b.size) review(s, b, "video"); };
    rec.start(1000);
    s.rec = rec; s.recT = performance.now(); s.recBtn.classList.add("on"); s.recBtn.setAttribute("aria-label", "Stop recording"); s.time.hidden = false; s.time.textContent = "0:00";
    s.msg.textContent = "Recording. Tap again to stop (" + MAX_S + " seconds max).";
  }
  function stopRec(s) { if (s.rec && s.rec.state !== "inactive") s.rec.stop(); s.recBtn.setAttribute("aria-label", "Record video"); s.msg.textContent = ""; }
  function photo(s) { s.cv.toBlob((b) => { if (b && st === s) review(s, b, "photo"); }, "image/jpeg", 0.92); }

  function fileName(kind, type) {
    const d = new Date(), stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + "-" + String(d.getHours()).padStart(2, "0") + String(d.getMinutes()).padStart(2, "0") + String(d.getSeconds()).padStart(2, "0");
    return "oke-night-" + stamp + (kind === "photo" ? ".jpg" : /mp4/.test(type) ? ".mp4" : ".webm");
  }

  // ---------- in the app: native share, save and convert ----------
  function nativeApi() {
    try { const C = window.Capacitor; if (window.OKE_APP && C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.Filesystem && C.Plugins.Share) return C.Plugins; } catch (e) {}
    return null;
  }
  function b64(blob) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = no; r.readAsDataURL(blob); }); }
  // Writes the clip into the app's cache folder in pieces (a whole clip in one bridge call is too big), returns its file URI.
  async function toFile(P, blob, name) {
    const FS = P.Filesystem, path = "clips/" + name, CH = 3 * 262144; // a multiple of 3, so each piece is whole base64
    for (let i = 0; i < blob.size; i += CH) {
      const data = await b64(blob.slice(i, i + CH));
      if (i === 0) await FS.writeFile({ path, data, directory: "CACHE", recursive: true });
      else await FS.appendFile({ path, data, directory: "CACHE" });
    }
    return (await FS.getUri({ path, directory: "CACHE" })).uri;
  }
  function clearClips() { const P = nativeApi(); if (P) P.Filesystem.rmdir({ path: "clips", directory: "CACHE", recursive: true }).catch(() => {}); }

  // After recording: watch it back, then Share (the phone's share sheet) or Save. Nothing is sent anywhere by us.
  function review(s, blob, kind) {
    cancelAnimationFrame(s.raf);
    if (s.url) URL.revokeObjectURL(s.url);
    s.url = URL.createObjectURL(blob);
    const sh = mk("div", "okc-sheet"); sh.style.display = "flex"; sh.style.flexDirection = "column"; sh.style.padding = "0"; sh.style.background = "#000";
    const prev = kind === "photo" ? mk("img", "okc-prev") : mk("video", "okc-prev");
    prev.src = s.url; if (kind !== "photo") { prev.controls = true; prev.playsInline = true; prev.setAttribute("playsinline", ""); prev.loop = true; prev.autoplay = true; }
    prev.alt = "Your rock-star " + kind;
    const acts = mk("div", "okc-acts"), share = mk("button", "okc-go", "📲 Share"), save = mk("button", "okc-ghost", "⬇️ Save"), again = mk("button", "okc-ghost", "↩ Retake");
    const note = mk("div", "okc-msg"); note.setAttribute("role", "status"); note.setAttribute("aria-live", "polite"); note.style.gridColumn = "1 / -1";
    share.type = save.type = again.type = "button";
    const name = fileName(kind, blob.type);
    again.addEventListener("click", () => { sh.remove(); if (s.url) { URL.revokeObjectURL(s.url); s.url = null; } if (st === s) loop(); });
    acts.append(share, save, again, note);
    sh.append(prev, acts); s.root.append(sh);

    const P = nativeApi();
    if (P) {
      // App: write the clip to a file, make it a standard MP4, then use the phone's own share sheet and photo library.
      share.disabled = save.disabled = true; note.textContent = kind === "photo" ? "" : "Getting your clip ready for social…";
      let uri = null;
      const ready = (async () => {
        uri = await toFile(P, blob, name);
        if (kind !== "photo" && P.OkeClip) { try { uri = (await P.OkeClip.convert({ path: uri })).path || uri; } catch (e) {} }
        return uri;
      })();
      ready.then(() => { share.disabled = save.disabled = false; note.textContent = ""; }, () => { note.textContent = "Couldn’t get the clip ready. Try Retake."; });
      share.addEventListener("click", async () => { try { await ready; await P.Share.share({ files: [uri], dialogTitle: "Share your rock-star " + kind }); } catch (e) {} });
      save.addEventListener("click", async () => {
        try { await ready; } catch (e) { return; }
        if (!P.OkeClip) { P.Share.share({ files: [uri] }).catch(() => {}); return; }
        try { await P.OkeClip.save({ path: uri, kind }); note.textContent = kind === "photo" ? "Saved to your photos." : "Saved to your videos."; }
        catch (e) {
          if (e && e.code === "unsupported") { P.Share.share({ files: [uri] }).catch(() => {}); return; } // older Android: save from the share sheet
          note.textContent = (e && e.message) || "Couldn’t save it.";
        }
      });
      return;
    }

    // Website: the browser's share sheet with the file, or a plain download.
    const file = new File([blob], name, { type: blob.type });
    const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
    if (!canShare) { share.hidden = true; save.className = "okc-go"; }
    if (kind !== "photo" && !/mp4/.test(blob.type)) note.textContent = "This browser saves WebM video, which some social apps won’t take. Updating the browser, or the Oke Night app, saves MP4.";
    share.addEventListener("click", async () => { try { await navigator.share({ files: [file], title: "Oke Night" }); } catch (e) {} });
    save.addEventListener("click", () => { const a = mk("a"); a.href = s.url; a.download = name; document.body.append(a); a.click(); a.remove(); });
  }

  function react(emoji) {
    const s = st; if (!s || !emoji) return;
    if (s.floats.length > 25) return;
    s.floats.push({ e: String(emoji).slice(0, 8), x: 120 + Math.random() * (W - 240), y: H - 360, life: 1 });
  }

  document.addEventListener("keydown", (e) => { if (st && e.key === "Escape") close(); });
  window.OkeCam = { supported, open, close, react, FILTERS };
})();
