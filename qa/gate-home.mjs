// Home page gate: node qa/gate-home.mjs  (loads /index.html at 400/768/1280 + form validation checks)
// Checks each looks/<name>.html at 400/768/1280: page overflow, off-screen elements, invisible text,
// broken images, console errors + copy lint (em-dash, banned words). Screenshots -> qa/shots/.
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
const CHROME = "C:/Users/pouya/syntheticm2m-video/node_modules/.remotion/chrome-headless-shell/win64/chrome-headless-shell-win64/chrome-headless-shell.exe";
const ROOT = "C:/Users/pouya/syntheticm2m-site-v3";
const PORT = 8000 + Math.floor(Math.random() * 900) + 60, CDP = 9400 + Math.floor(Math.random() * 500);
const names = ["index"];
const fails = [];
// ---- copy lint (visible text only, roughly: strip tags/scripts/styles)
const BANNED = /\b(claude|anthropic|openai|gpt-?\d|gemini|llama|sonnet|haiku|opus|aws|lambda|cloudflare|vercel|supabase|github|react|remotion|capacitor|electron|testflight|in review|coming soon|lorem|peter|marvasti|medell[ií]n|colombia|dealership)\b/i;
for (const n of names) {
  const html = readFileSync(`${ROOT}/index.html`, "utf8");
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");
  if (text.includes("\u2014")) fails.push(`${n}: em-dash in copy`);
  const m = text.match(BANNED); if (m) fails.push(`${n}: banned word in copy: "${m[0]}"`);
  if (/https?:\/\/(?!fonts\.googleapis\.com|fonts\.gstatic\.com|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com)[^"' )]+\.(js|css)/i.test(html)) fails.push(`${n}: external js/css from a non-allowed host`);
}
// ---- server + browser
const server = spawn(process.execPath, ["C:/Users/pouya/syntheticm2m-remake/qa/serve.mjs", ROOT, String(PORT)], { stdio: "ignore" });
const proc = spawn(CHROME, [`--remote-debugging-port=${CDP}`, "--no-first-run", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tabs; for (let i = 0; i < 60; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json(); break; } catch { await sleep(250); } }
const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === "Runtime.exceptionThrown") errors.push("EXC " + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 200));
  if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push("console.error " + JSON.stringify((d.params.args || []).map((a) => a.value ?? a.description)).slice(0, 200));
  if (d.method === "Log.entryAdded" && d.params.entry.level === "error" && !/favicon/.test(d.params.entry.url || "")) errors.push("log " + d.params.entry.text.slice(0, 160) + " " + (d.params.entry.url || ""));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send("Runtime.enable"); await send("Page.enable"); await send("Log.enable");
const SHOTS = process.env.TEMP + "/gate-home-shots"; mkdirSync(SHOTS, { recursive: true });
const PROBE = `(()=>{const W=innerWidth;const out={overflow:document.documentElement.scrollWidth-W,off:[],inv:[],img:[]};
const scrollAnc=e=>{for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const o=getComputedStyle(p).overflowX;if(o!=='visible')return true}return false};
document.querySelectorAll('body *').forEach(e=>{if(e.closest('[hidden],[aria-hidden="true"]')||/^(SCRIPT|STYLE|TEMPLATE)$/.test(e.tagName))return;const r=e.getBoundingClientRect();if(!r.width||!r.height)return;
 if((r.right>W+1||r.left<-1)&&!scrollAnc(e)&&getComputedStyle(e).position!=='fixed')out.off.push(e.tagName+'.'+String(e.className).slice(0,30)+' '+(e.textContent||'').trim().slice(0,30));
 const t=[...e.childNodes].find(n=>n.nodeType===3&&n.textContent.trim().length>2);if(t){let op=1;for(let p=e;p;p=p.parentElement)op*=+getComputedStyle(p).opacity;if(op<0.05||getComputedStyle(e).visibility==='hidden')out.inv.push(e.tagName+' '+t.textContent.trim().slice(0,30))}});
document.querySelectorAll('img').forEach(i=>{if(i.complete&&i.naturalWidth===0)out.img.push(i.getAttribute('src'))});
out.off=out.off.slice(0,8);out.inv=out.inv.slice(0,8);return out})()`;
const rows = [];
for (const n of names) for (const w of [400, 768, 1280]) {
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 700 });
  await send("Page.navigate", { url: "about:blank" }); await sleep(150); errors.length = 0;
  await send("Page.navigate", { url: `http://127.0.0.1:${PORT}/index.html` });
  for (let i = 0; i < 60; i++) { if (await ev(`document.readyState==="complete"`)) break; await sleep(250); }
  await ev(`(async()=>{for(let y=0;y<document.body.scrollHeight;y+=600){scrollTo(0,y);await new Promise(r=>setTimeout(r,60))}scrollTo(0,0);return 1})()`);
  await sleep(1800);
  const r = await ev(PROBE);
  const met = await send("Page.getLayoutMetrics", {}); const h = Math.min(met.result.cssContentSize.height, 14000);
  const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 70, captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
  writeFileSync(`${SHOTS}/${n}-${w}.jpg`, Buffer.from(shot.result.data, "base64"));
  rows.push({ look: n, w, overflow: r.overflow, off: r.off.length, inv: r.inv.length, img: r.img.length, err: errors.length, height: Math.round(met.result.cssContentSize.height) });
  if (r.overflow > 0) fails.push(`${n}@${w}: page overflows by ${r.overflow}px`);
  if (r.off.length) fails.push(`${n}@${w}: off-screen ${JSON.stringify(r.off)}`);
  if (r.inv.length) fails.push(`${n}@${w}: invisible text ${JSON.stringify(r.inv)}`);
  if (r.img.length) fails.push(`${n}@${w}: broken images ${JSON.stringify(r.img)}`);
  if (errors.length) fails.push(`${n}@${w}: errors ${errors.join(" | ").slice(0, 300)}`);
}
// ---- form validation (empty submit) at 400
await send("Emulation.setDeviceMetricsOverride", { width: 400, height: 900, deviceScaleFactor: 1, mobile: true });
await send("Page.navigate", { url: `http://127.0.0.1:${PORT}/index.html` });
for (let i = 0; i < 60; i++) { if (await ev(`document.readyState==="complete"`)) break; await sleep(250); }
const fv = await ev(`(()=>{const f=document.getElementById('cf');const b=document.getElementById('fsend');let posted=0;const of=window.fetch;window.fetch=function(){posted++;return of.apply(this,arguments)};
 f.requestSubmit();const errs=[...f.querySelectorAll('.err')].map(e=>e.textContent.trim()).filter(Boolean);
 const hp=document.getElementById('f-website');const r=hp.getBoundingClientRect();const cs=getComputedStyle(hp.parentElement);
 return {errs,posted,btnDisabled:b.disabled,hpOff:r.right<0||r.left<-100,hpTab:hp.tabIndex,hpAc:hp.autocomplete,fs:[...f.querySelectorAll('input,select,textarea')].filter(e=>!e.closest('.hp')).map(e=>parseFloat(getComputedStyle(e).fontSize)).every(x=>x>=16)}})()`);
console.log("form:", JSON.stringify(fv));
if (!fv || fv.errs.length !== 4) fails.push("form: expected 4 inline errors on empty submit, got " + JSON.stringify(fv));
if (fv && fv.posted) fails.push("form: empty submit posted to network");
if (fv && fv.btnDisabled) fails.push("form: button disabled after failed validation");
if (fv && (!fv.hpOff || fv.hpTab !== -1)) fails.push("form: honeypot not hidden/tabindex -1");
if (fv && !fv.fs) fails.push("form: input font-size under 16px");
// pre-select via product panel
const ps = await ev(`(()=>{document.querySelector('.wk').click();document.getElementById('mpj').click();return document.getElementById('f-service').value})()`);
console.log("preselect:", ps); if (ps !== "AI chat app") fails.push("panel button did not preselect service: " + ps);
console.table(rows);
console.log(fails.length ? "GATE FAIL\n - " + fails.join("\n - ") : "GATE PASS");
ws.close(); proc.kill(); server.kill();
process.exit(fails.length ? 1 : 0);
