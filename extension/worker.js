let session = null, statusText = "Offline";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const live = s => session === s;
const enc = new TextEncoder();
async function sign(secret, text) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), {name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(text))), b=>b.toString(16).padStart(2,"0")).join("");
}
async function exchange(s, data) {
  const nonce = crypto.randomUUID();
  const payload = JSON.stringify({...data, nonce, time:Date.now()});
  const mac = await sign(s.key,s.client+"|"+payload);
  const res = await fetch("http://127.0.0.1:48209/tec", {
    method:"POST",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(3000),
    body:JSON.stringify({client:s.client,payload,mac})
  });
  const reply=await res.json();
  if(!reply.mac || reply.mac!==await sign(s.key,"reply|"+reply.payload)) throw Error("Pair again");
  const job=JSON.parse(reply.payload);
  if(job.nonce!==nonce) throw Error("Invalid response");
  return job;
}
async function approved(tab) {
  if(!tab?.url?.startsWith("https://") || tab.incognito) return "";
  const url=new URL(tab.url);
  if(url.port || (chrome.storage && !(await chrome.storage.local.get("sites")).sites?.includes(url.origin)) || !await chrome.permissions.contains({origins:[url.origin+"/*"]})) return "";
  return url.origin;
}
async function poll(s) {
  let pending={};
  while(live(s)) {
    try {
      const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
      s.origin=await approved(tab);
      s.id=tab?.id;
      if(!live(s)) return;
      const job=await exchange(s,{...pending,origin:s.origin,tab:s.id});
      if(!live(s)) return;
      pending={};
      statusText=job.paused?"Paused on PC":job.automation?"Connected":"Automation off";
      if(job.id && job.automation && !job.paused && job.tab===s.id && s.origin) {
        let result=null;
        try { result=await execute(s,job); } catch {}
        pending={id:job.id,result};
      } else await delay(850);
    } catch(e) {
      if(!live(s)) return;
      statusText=e.message==="Pair again"?"Pair again":"Waiting for TEC";
      if(statusText==="Pair again") {session=null; return;}
      await delay(2600);
    }
  }
}
async function resume() {
  const {device,auto=true}=await chrome.storage.local.get(["device","auto"]);
  const {enabled}=await chrome.storage.session.get("enabled");
  if(device && !session && (enabled??auto)) {
    statusText="Connecting";
    session={...device};
    void poll(session);
  }
}
async function handle(m) {
  await ready;
  if(m.op==="pair"){
    if(!/^[0-9a-f]{32}$/.test(m.code)) throw Error();
    const client=crypto.randomUUID();
    await exchange({client,key:m.code},{pairing:true,browser:navigator.userAgent.includes("Edg/")?"Edge":"Chrome"});
    await chrome.storage.local.set({device:{client,key:await sign(m.code,"device|"+client)},auto:true});
    await chrome.storage.session.set({enabled:true});
    session=null;
  }
  if(m.op==="auto") await chrome.storage.local.set({auto:m.auto});
  if(m.op==="disconnect" || m.op==="forget") {
    await chrome.storage.session.set({enabled:false});
    session=null;statusText="Disconnected";
    if(m.op==="forget") {
      await chrome.storage.local.remove(["device","sites"]);
      const {origins}=await chrome.permissions.getAll();
      for(const site of origins.filter(x=>x.startsWith("https://"))) await chrome.permissions.remove({origins:[site]});
    }
  }
  if(m.op==="connect") await chrome.storage.session.set({enabled:true});
  if(["pair","connect"].includes(m.op)) await resume();
  const {device,auto=true}=await chrome.storage.local.get(["device","auto"]);
  return {paired:!!device,auto,active:!!session,statusText};
}
if(chrome.storage){
  const readyLocal=chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"});
  var ready=readyLocal.then(resume);
  chrome.alarms.create("tec",{periodInMinutes:1});
  chrome.alarms.onAlarm.addListener(()=>resume());
  chrome.runtime.onStartup.addListener(()=>resume());
  chrome.runtime.onMessage.addListener((m,sender,reply)=>{
    if(sender.url!==chrome.runtime.getURL("popup.html")) return;
    handle(m).then(reply).catch(()=>reply({error:true}));
    return true;
  });
}

async function inject(s, job) {
  const tab = await chrome.tabs.get(s.id);
  const [active]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
  if (!live(s) || active?.id!==s.id || !tab.active || await approved(tab) !== s.origin || !live(s)) return null;
  const [run] = await chrome.scripting.executeScript({
    target: { tabId: s.id }, func: operate, args: [job],
  });
  return run?.result;
}

async function execute(s, job) {
  if (job.origin !== s.origin) return null;
  if (job.pick?.role !== "link") return inject(s, job);
  // Capture the destination before a full document navigation destroys the context.
  const target = await inject(s, { ...job, inspectOnly: true });
  if (!target?.href) return { beforeStale: true };
  const deadline = Date.now() + 5200;
  try {
    if (!await inject(s, { ...job, expected: target.href })) return { uncertain: true };
  } catch { /* The old document may have been unloaded. Never repeat the click. */ }
  let previous;
  while (live(s) && Date.now() < deadline) {
    await delay(220);
    try {
      const page = await inject(s, { origin: s.origin, verify: target });
      if (page?.verified && previous === page.scope) return page;
      previous = page?.verified ? page.scope : undefined;
    } catch { /* Retry observations while the document loads. */ }
  }
  return { uncertain: true };
}

async function operate(job) {
  function scan() {
    if (
      location.origin !== job.origin ||
      document.visibilityState !== "visible"
    )
      throw Error();
    const nodes = [],
      controls = [];
    for (const el of document.querySelectorAll(
      job.firstChat || job.firstVideo ? "a[href]" : "a[href],button,input,textarea,[role=button],[role=tab]",
    )) {
      if (controls.length >= 150) break;
      if (
        el.matches(":disabled,[aria-disabled=true]") ||
        el.closest("[hidden],[inert],[aria-hidden=true]")
      )
        continue;
      const r = el.getBoundingClientRect();
      if (
        !r.width ||
        !r.height ||
        getComputedStyle(el).visibility !== "visible" ||
        getComputedStyle(el).opacity === "0" ||
        !el.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        )
      )
        continue;
      let role = el.matches("a[href]")
        ? "link"
        : el.matches("[role=tab]")
          ? "tab"
          : "button";
      if (el.matches("input,textarea")) {
        if (
          !["text", "search", "textarea"].includes(el.type) ||
          el.readOnly ||
          /password|cc-|one-time|username/.test(el.autocomplete)
        )
          continue;
        role = "input";
      }
      const label = (
        el.getAttribute("aria-label") ||
        el.labels?.[0]?.innerText ||
        el.placeholder ||
        el.innerText ||
        el.title ||
        ""
      ).trim();
      if (!label || (label.length > 120 && !job.firstChat && !job.firstVideo)) continue;
      nodes.push(el);
      controls.push({ role, label:label.slice(0,120) });
    }
    if (job.firstVideo || job.firstChat) {
      if (location.origin !== (job.firstChat ? "https://www.messenger.com" : "https://www.youtube.com")) throw Error();
      const candidates = nodes.filter((el,i) => {
        if (controls[i].role !== "link" || el.hasAttribute("download") ||
            (el.target && el.target !== "_self") ||
            el.closest("ytd-ad-slot-renderer,ytd-promoted-video-renderer")) return false;
        const url = new URL(el.href);
        if(job.firstChat)return url.origin===location.origin &&
          /^\/(?:e2ee\/)?t\/\d+\/?$/.test(url.pathname) &&
          !url.search && !url.hash && !!el.closest('[role="grid"],[role="list"],[role="navigation"],nav');
        if (url.origin !== location.origin) return false;
        if (url.pathname === "/playlist")
          return /^[\w-]{2,128}$/.test(url.searchParams.get("list") || "") &&
            !el.closest("nav,[role=navigation],ytd-guide-renderer,ytd-mini-guide-renderer");
        return url.pathname === "/watch" &&
          /^[\w-]{11}$/.test(url.searchParams.get("v") || "");
      }).sort((a,b) => {
        const x=a.getBoundingClientRect(), y=b.getBoundingClientRect();
        return x.top-y.top || x.left-y.left;
      });
      const unique = candidates.filter((el,i)=>candidates.findIndex(x=>x.href===el.href)===i);
      const normalize = s=>s.normalize("NFD").replace(/\p{M}/gu,"").trim()
        .toLowerCase().replace(/đ/g,"d").replace(/\s+/g," ");
      const matches = job.firstChat && job.contact ? unique.filter(el=>
        normalize((el.innerText || el.getAttribute("aria-label") || "").split(/[\n\r,•·|]|\s+\d{1,2}:\d{2}\b/)[0])===normalize(job.contact)) : [];
      const first = job.contact ? (matches.length===1?matches[0]:null) : unique[(job.position||1)-1];
      const index=nodes.indexOf(first);
      const choice=controls[index];
      nodes.length=controls.length=0;
      if (first) { nodes.push(first); controls.push(choice); }
    }
    if (document.documentElement.scrollHeight > innerHeight)
      for (const label of ["Scroll up", "Scroll down"]) {
        controls.push({ role: "scroll", label });
        nodes.push(null);
      }
    const scope =
      (job.firstChat && (job.position>1 || job.contact)?"selected-chat|":job.firstChat?"first-chat|":job.firstVideo?"first-video|":"") + location.origin +
      "|" +
      performance.timeOrigin +
      "|" +
      location.href +
      "|" +
      scrollY +
      "|" +
      JSON.stringify(controls.map((c,i) => c.role === "link" ? [c,nodes[i].href] : c));
    return { scope, controls, nodes };
  }
  let { scope, controls, nodes } = scan(),
    verified = false;
  if (job.verify) {
    verified = location.href === job.verify.href &&
      (location.href !== job.verify.from || performance.timeOrigin !== job.verify.time) &&
      document.readyState === "complete" && controls.length > 0;
  }
  if (job.pick) {
    if (job.scope !== scope) return null;
    const hits = controls
      .map((c, i) =>
        c.role === job.pick.role && c.label === job.pick.label ? i : -1,
      )
      .filter((i) => i >= 0);
    if (hits.length !== 1) return null;
    const el = nodes[hits[0]];
    if (job.pick.role === "scroll")
      window.scrollBy(
        0,
        innerHeight * 0.7 * (job.pick.label === "Scroll up" ? -1 : 1),
      );
    else if (job.pick.role === "input") {
      Object.getOwnPropertyDescriptor(
        el instanceof HTMLInputElement
          ? HTMLInputElement.prototype
          : HTMLTextAreaElement.prototype,
        "value",
      ).set.call(el, job.value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      verified = el.value === job.value;
    } else {
      if (
        el.closest("a") &&
        new URL(el.closest("a").href).origin !== job.origin
      )
        return null;
      if (job.pick.role === "link") {
        if (el.target && el.target !== "_self" || el.hasAttribute("download")) return null;
        if (job.inspectOnly) return {href:el.href,from:location.href,time:performance.timeOrigin};
        if (job.expected !== el.href) return null;
        el.click();
        return { dispatched: true };
      }
      el.click();
    }
    await new Promise((r) => setTimeout(r, 500));
    ({ scope, controls } = scan());
  }
  return { scope, controls, verified };
}
