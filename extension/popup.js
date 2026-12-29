const $=s=>document.querySelector(s);
let site,allowed,active;
async function update(op="status",data={}) {
 const state=await chrome.runtime.sendMessage({op,...data});
 if(state?.error){$("#error").textContent="Check TEC Desktop and create a fresh code.";return}
 if(op!=="status") $("#error").textContent="";
 $("form").hidden=state.paired;
 $("#paired").hidden=!state.paired;
 if(!state.paired)return;
 $("#status").textContent=state.statusText;
 active=state.active;
 $("#connect").textContent=active?"Disconnect for this session":"Connect now";
 $("input[type=checkbox]").checked=state.auto;
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
 const url=tab?.url?.startsWith("https://")&&!tab.incognito?new URL(tab.url):null;
 site=url&&!url.port?url.origin+"/*":null;
 $("#site").textContent=site?url.hostname:"Open an HTTPS website to grant access.";
 $("#grant").hidden=!site;
 allowed=site&&(await chrome.storage.local.get("sites")).sites?.includes(url.origin)&&await chrome.permissions.contains({origins:[site]});
 $("#grant").textContent=allowed?"Remove access":"Allow on this site";
}
$("form").onsubmit=async e=>{e.preventDefault();const input=$("input");const code=input.value.trim();input.value="";await update("pair",{code})};
$("#connect").onclick=()=>update(active?"disconnect":"connect");
$("#forget").onclick=()=>update("forget");
$("input[type=checkbox]").onchange=e=>update("auto",{auto:e.target.checked});
$("#grant").onclick=async()=>{
  if(!site)return;
  const pattern=site,origin=new URL(site).origin,remove=allowed;
  if(remove) await chrome.permissions.remove({origins:[pattern]});
  else if(!await chrome.permissions.request({origins:[pattern]}))return;
  const sites=new Set((await chrome.storage.local.get("sites")).sites);
  if(remove) sites.delete(origin); else sites.add(origin);
  await chrome.storage.local.set({sites:[...sites]});
  await update();
};
update();setInterval(()=>update(),1600);
