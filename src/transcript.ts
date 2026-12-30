export function cleanSpeech(raw:string) {
  const text=raw.replace(/\[[^\]\n]{1,90}\]|\*[^*\n]{1,80}\*|\((?:music|âm nhạc|nhạc|silence|noise|applause|tiếng ồn)\)|[♪♫]+/giu," ")
    .replace(/\s+/gu," ").trim();
  return /[\p{L}\p{N}]/u.test(text) ? text : "";
}

const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase()
  .replaceAll("đ","d").replace(/[’']/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const compact=(s:string)=>s.replaceAll(" ","");
// Common Vietnamese syllable boundaries and English consonant substitutions.
function sounds(s:string) {
  return compact(s.replace(/\bso (?=s?[bp])/g,"s").replace(/\btim (?=ph|f)/g,"ti ")
    .replace(/(ph|f)(?:ai|ay|ang)\b/g,"fy"))
    .replace(/sb/g,"sp").replace(/ph/g,"f").replace(/y/g,"i").replace(/(.)\1+/g,"$1");
}
function distance(a:string,b:string) {
  if(Math.abs(a.length-b.length)>2)return 3;
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=0;i<a.length;i++){
    const next=[i+1];
    for(let j=0;j<b.length;j++)
      next.push(Math.min(row[j]+Number(a[i]!==b[j]),next[j]+1,row[j+1]+1));
    row=next;
  }
  return row[b.length];
}

// A weak verb match must never be combined with a guessed app name.
// Fold vowel shifts, doubled consonants and voiced p/b in short speech only.
export function launchCandidate(text:string) {
  const phrase=text.trim().match(/^(?:(?:ok(?:ay)?|hey tec|please)[,.!?\s]+)?([a-z]{4,9})[,\s]+(?:the app |app )?([^,!?;:/\\]+?)[.!?]*$/i);
  if(!phrase || text.length>130)return;
  const verb=phrase[1].toLowerCase();
  if(/^(?:open|oppen|opon)$/.test(verb))return;
  const sound=verb.replace(/([lnpbr])\1+/g,"$1").replace(/^a[lr]/,"o")
    .replace(/^oh?/,"o").replace(/b/,"p").replace(/[aeiou]ne?$/,"en");
  if(sound!=="open")return;
  return phrase[2].trim();
}

function exactTarget(name:string,apps:string[]){
  const key=fold(name);
  if(!key || key.length<2 || /\b(?:and|then|not|dont|never|roi|khong)\b/u.test(key))return;
  const matches=apps.filter(a=>fold(a)===key);
  if(matches.length)return matches.length===1?matches[0]:undefined;
  const short=apps.map(a=>a.split(/\s+[-–—·]\s+/)[0]).filter(a=>fold(a)===key);
  if(short.length===1)return short[0];
  const suffix=apps.filter(a=>key.length>=4 && fold(a).endsWith(" "+key));
  return suffix.length===1?suffix[0]:undefined;
}


// Spoken names are matched only inside a launch/close command, never free dictation.
export const profiles = [
  {names:["Messenger"], aliases:["mess","mét sen giơ","mét sen gơ","mét sên giơ","mes sen ger","mesenger"]},
  {names:["YouTube"], aliases:["you tube","du túp","iu túp","diu túp","yu túp"]},
  {names:["Google Chrome","Chrome"], aliases:["crome","krome","crowm","crôm","cờ rôm","gô gồ crôm","google crome","google krome","gô gồ cờ rôm","crowme"]},
  {names:["Zalo"], aliases:["xalo","dalo","nalow","za low","taro","gia lô","za lô","xa lô","da lô","zallow","zalo app"]},
  {names:["LinkedIn"], aliases:["linked in","link in","link tin","link it in","link din","linh đin","lin ken in","linkden","linkedin app"]},
  {names:["TikTok"], aliases:["tik tok","tick tock","tic toc","tick tok","tích tóc","tích tốc","tiktok app"]},
  {names:["File Explorer"], aliases:["file explore","file exploer","files explorer","file xplorer","phai ích plo rơ","file ex plorer","file explorer app","trình quản lý tệp","windows explorer"]},
  {names:["Excel","Microsoft Excel"], aliases:["ex cell","exel","ex sell","x cell","x l","xl","ích seo","éc xen","éc xeo","microsoft exel"]},
  {names:["Word","Microsoft Word"], aliases:["world","ward","wurd","guộc","microsoft world","ms word"]},
  {names:["Apexbolt"], aliases:["apex bolt","ây bi","a bê"]},
  {names:["Apexbolt Communications","Apexbolt Communication"], aliases:["apex bolt communications","apex bolt communication","apex bold communications","apex boat communications","a b communications","apex bolt comm","apex ball communications"]},
  {names:["Spotify"], aliases:["spot ify","spotty five","spot a fy","sờ pót ti phai","sờ bọt ti phai","sbọt tìm phang"]},
];
export function profileFor(label:string){
  const key=fold(label.split(/\s+[-–—·]\s+/)[0]);
  return profiles.find(p=>p.names.some(n=>fold(n)===key));
}
export const aliasKey=(alias:string)=>"tec.voice.disabled."+fold(alias);
export const aliasEnabled=(alias:string)=>typeof localStorage==="undefined" || localStorage.getItem(aliasKey(alias))!=="1";
const customKey="tec.voice.custom.v1";
type Alias={target:string; phrase:string};
function savedAliases():Alias[]{
  try{
    const rows=JSON.parse(localStorage.getItem(customKey)||"[]");
    return Array.isArray(rows)?rows.filter(r=>typeof r?.target==="string" && typeof r.phrase==="string"):[];
  }catch{return []}
}
export const customAliases=(target:string)=>savedAliases().filter(r=>r.target===target).map(r=>r.phrase);
export function hasCustomAlias(name:string){
  const key=fold(name);
  return aliasEnabled(name) && savedAliases().some(r=>fold(r.phrase)===key);
}
export function saveAlias(target:string,raw:string,apps:string[]){
  const phrase=raw.normalize("NFC").trim().replace(/\s+/gu," ");
  const key=fold(phrase);
  if(!key || phrase.length>64 || !/^[\p{L}\p{M}\p{N} '-]+$/u.test(phrase) ||
    /^(?:open|launch|mo|bat|close|dong|app|application|ung dung|the app)\b|\b(?:and|then|roi|va|playlist|playlists)\b| (?:please|nhe|nha|for me|giup toi|cho toi)$/.test(key))return "invalid";
  const rows=savedAliases();
  if(["ab","a b"].includes(key) || rows.some(r=>fold(r.phrase)===key) || apps.some(a=>fold(a)===key)
    || profiles.some(p=>[...p.aliases,...p.names].some(a=>fold(a)===key)))return "duplicate";
  localStorage.setItem(customKey,JSON.stringify([...rows,{target,phrase}]));
  localStorage.removeItem(aliasKey(phrase));
}
export function removeAlias(target:string,phrase:string){
  localStorage.setItem(customKey,JSON.stringify(savedAliases().filter(r=>r.target!==target || r.phrase!==phrase)));
  localStorage.removeItem(aliasKey(phrase));
}
function resolveAlias(name:string,apps:string[],remote:boolean){
  const profile=profiles.find(p=>p.aliases.some(a=>fold(a)===name));
  if(!profile)return;
  if(!aliasEnabled(name))return null;
  if(remote)return profile.names[0];
  const matches=apps.filter(label=>profileFor(label)===profile);
  return matches.length===1?matches[0].split(/\s+[-–—·]\s+/)[0]:null;
}


export function voiceCommand(raw:string,apps:string[],remote=false,site?:(s:string)=>string|undefined):string {
  const text=cleanSpeech(raw);
  // Resolve the target independently from the requested operation.
  const chain=text.match(/^(.+?)\s*,?\s+(then|rồi|sau đó|and|và)\s+((?:click|select|scroll|type|fill|nhấn|bấm|chọn|cuộn|nhập|điền)\s+.+)$/iu);
  if(chain)return voiceCommand(chain[1],apps,remote,site)+" "+chain[2]+" "+chain[3];
  const closing=text.match(/^(close|quit|exit|tắt|đóng|thoát)\s+(.+)$/iu);
  if(closing){
    const name=voiceCommand("Open "+closing[2],apps,remote).replace(/^Open /i,"");
    return closing[1]+" "+name;
  }
  const possible=launchCandidate(text);
  if(possible){
    const target=remote?undefined:exactTarget(possible,apps);
    return target ? "Open "+target : text;
  }
  const ab=text.match(/^(open|launch|mở|bật|on|pon|op en|opon|oppen|oh? pen)[,\s]+(?:cho tôi |giúp tôi |app |ứng dụng )*a[\s.]*b[.!?]*$/iu);
  if(ab)return (/^(mở|bật)$/iu.test(ab[1])?"Mở ":"Open ")+"Apexbolt";
  const spoken=text.replace(/^(?:(?:hello|hi|hey)[?,! ]+i(?:['’]m| am) on|on|pon|op en|oh? pen|ô p[ầâăa]n|o pan|o pon|opon|oppen|opem)\s+/iu,"Open ");
  const host=site?.(spoken);
  if(host)return (/^(?:truy cập|vào|mở)/iu.test(spoken)?"Mở ":"Open ")+host;
  const line=fold(text);
  const match=line.match(/^(?:(?:hey tec|tec oi|tec|please|can you|could you|hay|vui long) )?(open|launch|on|pon|op en|oh? pen|o pan|o pon|open up|opon|oppen|opem|(?:hello|hey|hi) (?:im|i am) on|mo|ma|mu|bat) (.+)$/u);
  if(!match || text.length>150 || /[/:;|<>\\]/.test(text))return text;
  const vi=/^(mo|ma|mu|bat)$/.test(match[1]);
  const verb=vi?"Mở ":"Open ";
  const name=match[2].replace(/^(?:(?:cho toi|giup toi|cho minh|giup minh|ung dung|phan mem|the app|application|app|up) )+/,"")
    .replace(/ (?:please|for me|nhe|nha|giup toi|cho toi|len giup toi|len giup minh|di)$/,"");
  if(!name || /\b(and|then|roi|va|playlist|playlists)\b/.test(name))return text;
  // An actual installed name always wins over a similar-sounding alias.
  const literal=apps.filter(a=>fold(a)===name);
  if(literal.length>1)return text;
  if(!literal.length){
    const custom=!remote && savedAliases().find(r=>fold(r.phrase)===name);
    if(custom){
      if(!aliasEnabled(name))return text;
      if(custom.target.startsWith("https://")){
        const domain=site?.("Open "+custom.target);
        return domain?verb+domain:text;
      }
      return apps.filter(a=>a===custom.target).length===1?verb+custom.target:text;
    }
    const resolved=resolveAlias(name,apps,remote);
    if(resolved!==undefined)return resolved?verb+resolved:text;
  }
  // Paired PCs resolve exact names against their own catalog without exporting it.
  if(remote) return /^(on|pon|op en|oh? pen|o pan|o pon|opon|oppen|opem|(?:hello|hey|hi) (?:im|i am) on)$/.test(match[1]) ? verb+name : text;
  // Never expand the short app name into a different, longer product.
  if(name==="apexbolt")return verb+"Apexbolt";
  const key=compact(name), sound=sounds(name);
  let best=Infinity,second=Infinity,winner="";
  for(const app of apps){
    if(!app || app.length>120 || /[<>;|\\/\r\n]/.test(app))continue;
    const label=fold(app),full=compact(label);
    let score=Infinity;
    if(full===key)score=0;
    else if(key.length>=3 && label.startsWith(name+" "))score=1;
    else if(key.length>=4 && label.endsWith(" "+name))score=2;
    else if(sound.length>=5){
      const short=fold(app.split(/\s+[-–—·]\s+/)[0]);
      const target=sounds(short);
      const delta=distance(sound,target);
      if(delta<=Math.min(2,Math.floor(Math.min(sound.length,target.length)/6)))score=4+delta;
    }
    if(score<best){second=best;best=score;winner=app}
    else second=Math.min(second,score);
  }
  if(!winner || best===second || (best>=4 && second-best<2))return text;
  const short=winner.split(/\s+[-–—·]\s+/)[0];
  if(short!==winner && apps.filter(a=>fold(a).startsWith(fold(short))).length===1)return verb+short;
  return verb+winner;
}

// Preview is provisional. Only a final transcript may execute an action.
export function speechPreview(raw:string){
  // A short padded audio window can decode the same command many times.
  const line=cleanSpeech(raw);
  const loop=line.match(/^((?:open|launch) [^.!?]{1,60}[.!?])(?:\s+\1)+(?:\s+([^.!?]+))?$/i);
  if(loop && (!loop[2] || loop[1].startsWith(loop[2])))return loop[1];
  return /(?:^|\s)(.{1,65}?)(?:\s+\1){3,}(?:\s|$)/iu.test(line) ? "" : line;
}

// Only resolve a weak verb when the independent reading names the exact same
// installed target. Never borrow missing words from a partial transcript.
export function corroborateOpen(raw:string, alternatives:string[], exact:(s:string)=>boolean) {
  const top=raw.trim().match(/^([a-z]{3,9})[,\s]+([^,;!?.]+?)[.!?]*$/i);
  if(!top || !/^(?:oh?|a[lr])[bpv]/i.test(top[1]) || /^(?:open|album|above|about|over)$/i.test(top[1]))return raw;
  const target=fold(top[2]);
  if(!target || /\b(no|not|dont|never|and|then|without)\b/.test(target))return raw;
  for(const option of alternatives) {
    const alt=option.trim().match(/^open\s+(.+?)\s*[.!?]*$/i);
    if(alt && fold(alt[1])===target && exact(option))return option;
  }
  return raw;
}

// Correct only a simple local launch. A second hypothesis must independently
// name exactly one installed target and sound like the first reading.
export function vietnameseLaunch(raw:string, alternatives:string[], exact:(line:string)=>boolean){
  function target(line:string){
    const name=line.trim().match(/^(?:mở|bật|vào)\s+([\p{L}\p{M}\d -]{2,48})[.!?…]*$/iu)?.[1];
    if(!name || /\b(?:khong|dung|cho|gui|tin nhan|chat|voi|va|roi|sau do|xoa|tren|goi|tim|dong|thu|may tinh|video|nhac)\b/.test(fold(name)))return "";
    return compact(fold(name));
  }
  const key=target(raw);
  if(key.length<5 || exact(raw) || hasCustomAlias(raw.trim().replace(/^\S+\s+/u,"")))return raw;
  const hits=new Map<string,string>();
  for(const line of alternatives.slice(0,4)){
    const next=target(line);
    if(next && key[0]===next[0] && distance(key,next)<=Math.min(2,Math.floor(key.length/5)) && exact(line))
      hits.set(line.trim().replace(/^\S+\s+/u,"").toLowerCase(),line);
  }
  return hits.size===1 ? [...hits.values()][0] : raw;
}
