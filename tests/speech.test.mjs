import test from "node:test";
import assert from "node:assert/strict";
import {cleanSpeech,speechPreview,voiceCommand} from "../src/transcript.ts";
const apps=["Spotify - Music and Podcasts","Google Chrome","Zalo","Discord","ABC","Visual Studio Code","Zoom","Telegram"];
test("captions and noise are not commands",()=>{
 for(const s of ["[Âm nhạc]","*Cõi chết*","(Music)","♪"]) assert.equal(cleanSpeech(s),"");
});
test("voice resolves installed labels across languages",()=>{
 for(const [input,want] of [
 ["[Music] Open Spotify.","Open Spotify"],["Mở sở Spotify.","Mở Spotify"],["Mở sợ bọc tí phi.","Mở Spotify"],["Mở sờ pót ti phai","Mở Spotify"],
 ["Hello? I'm on Spotify.","Open Spotify"],["Mà sbọt tìm phang.","Mở Spotify"],
 ["On Zoom","Open Zoom"],["pon zalo","Open Zalo"],["ô pần ABC","Open ABC"],
 ["Oh pen dis cord","Open Discord"],["o pen Visual Studio Code","Open Visual Studio Code"],
 ["Mở cho tôi ứng dụng telegram","Mở Telegram"],["pon Chrome","Open Google Chrome"],
 ["Hello, I'm on Discord","Open Discord"],["Open Telegam","Open Telegram"]
 ])assert.equal(voiceCommand(input,apps),want,input);
 assert.equal(voiceCommand("pon Altair",["Altair"]),"Open Altair");
});
test("unmatched or ambiguous speech stays intact",()=>{
 for(const s of ["Hello? I'm on Spotify today.", "I am on Spotify.","Don't open Spotify","on Sunday","Mở Facebook","On Zoom then close","on my way"]) assert.equal(voiceCommand(s,apps),s);
 assert.equal(voiceCommand("pon Office",["Office Home","Office Work"]),"pon Office");
});
test("preview displays first words immediately and rejects caption loops",()=>{
 assert.equal(speechPreview("[Âm nhạc]"),"");
 assert.equal(speechPreview("Hello? Hello?"),"Hello? Hello?");
 assert.equal(speechPreview("Mở Spotify"),"Mở Spotify");
 assert.equal(speechPreview("Hello Hello Hello Hello Hello"),"");
});
import {command,website} from "../src/commands.ts";
import {task} from "../src/tasks.ts";
test("open arbitrary HTTPS hosts and dispatch generic navigation",()=>{
 for(const [s,h] of [["on example dot org","example.org"],["mở trang web demo chấm vn","demo.vn"],["visit docs.example.ai","docs.example.ai"],["pon new-project.net","new-project.net"]]){
   const c=command(voiceCommand(s,[],false,website));
   assert.equal(c.target,"site");assert.equal(c.query,"https://"+h);
 }
 for (const bad of ["open bad.exe","open https://foo.com@bar.net","open abc.com/file","open foo.com & delete"]) assert.notEqual(command(bad).target,"site");
 assert.deepEqual(task("Open demo.org then click Issues"),{name:"https://demo.org",goals:["click Issues"]});
 assert.deepEqual(task("Mở ứng dụng Altair rồi chọn Home"),{name:"Altair",goals:["chọn Home"]});
});
test("general actions use the same target resolver",()=>{
 assert.equal(voiceCommand("Đóng dis cord",apps),"Đóng Discord");
 assert.equal(command("Tra cứu vé xe hôm nay").target,"web");
 assert.deepEqual(task(voiceCommand("pon example dot org then click Issues",apps,false,website)),{name:"https://example.org",goals:["click Issues"]});
 assert.deepEqual(task(voiceCommand("pon Altair then select Folders",["Altair"])),{name:"Altair",goals:["select Folders"]});
});
test("leading acknowledgements apply across targets",()=>{
 for (const [line,target,query] of [
   ["OK. Open Spotify.","app","Spotify"],
   ["Okay, please open Altair!","app","Altair"],
   ["OK. Mở cho tôi Zalo.","app","Zalo"],
   ["OK, visit example.org","site","https://example.org"],
   ["OK. Do not open Spotify.","draft","OK. Do not open Spotify."],
   ["Okay, that's fine.","draft","Okay, that's fine."]
 ]) {
   const action=command(line);
   assert.equal(action.target,target,line);
   assert.equal(action.query,query,line);
 }
});
import {corroborateOpen} from "../src/transcript.ts";
test("accented open works in previews and final results with a unique installed target",()=>{
  for(const prefix of ["Arbonne,","Allbun,","Arbon","Oben,","Allbon"]){
    for(const name of ["Spotify","Discord","Visual Studio Code","Altair"]){
      const launch=voiceCommand(prefix+" "+name+".",[...apps,"Altair"]);
      assert.equal(launch,"Open "+name);
      assert.equal(command(launch).target,"app");
    }
  }
  for(const phrase of ["Arbonne, Tomorrow.","Allbun, Office.","Album Spotify.","Arbonne, Spotify tomorrow.","I said Arbonne, Spotify.","Don't open Spotify.","Allbun, do not open Spotify."]){
    assert.equal(voiceCommand(phrase,[...apps,"Office Work","Office Home"]),phrase);
  }
  assert.equal(voiceCommand("Allbun, Spotify.",[]),"Allbun, Spotify.");
  assert.equal(voiceCommand("Arbonne, Discord.",["Discord","Discord"]),"Arbonne, Discord.");
  assert.equal(command("Allbun, Spotify.").target,"draft");
});
test("require an independent exact command for uncertain pronunciation",()=>{
  assert.equal(speechPreview("Open Telegram. Open Telegram. Open Tel"),"Open Telegram.");
  const exact=s=>s==="Open Discord";
  assert.equal(corroborateOpen("Opan, Discord.",["Open Discord"],exact),"Open Discord");
  for(const phrase of ["Opan, Telegram.","Don't open Discord","Opan, Discord today","Album Discord","Not Discord"]){
    assert.equal(corroborateOpen(phrase,["Open Discord"],exact),phrase);
  }
});

import {profiles,aliasKey} from "../src/transcript.ts";
test("voice aliases use installed names only and respect disabled matches",()=>{
  const labels=profiles.map(p=>p.names[0]);
  for(const profile of profiles)for(const alias of profile.aliases){
    for(const verb of ["Open","Mở","Close"]){
      assert.equal(voiceCommand(verb+" "+alias,labels),verb+" "+profile.names[0],alias);
    }
  }
  assert.equal(voiceCommand("Open world",["Word","World"]),"Open World");
  assert.equal(voiceCommand("Open world",["Word","Microsoft Word"]),"Open world");
  assert.equal(voiceCommand("Open NaLow.",labels),"Open Zalo");
  assert.equal(voiceCommand("Mở xalo",[]),"Mở xalo");
  assert.equal(voiceCommand("search for world",labels),"search for world");
  assert.equal(voiceCommand("Don't open dalo",labels),"Don't open dalo");
  const prev=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  try{
    Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:k=>k===aliasKey("xalo")?"1":null}});
    assert.equal(voiceCommand("Mở xalo",labels),"Mở xalo");
    assert.equal(voiceCommand("Mở dalo",labels),"Mở Zalo");
  }finally{if(prev)Object.defineProperty(globalThis,"localStorage",prev);else delete globalThis.localStorage;}
});
test("Chrome extension navigation and playlist shortcuts",()=>{
  for(const text of ["add extensions","thêm tiện ích vào Chrome","Add Chrome extensions"])assert.equal(command(text).target,"chrome_store");
  for(const text of ["Open Chrome Extensions","Quản lý tiện ích Chrome"])assert.equal(command(text).target,"chrome_extensions");
  assert.equal(command("Prev on Spotify").target,"previous");
  assert.equal(command("Play playlist").target,"playList");
});

test("fixed AB shortcut works with dictation, typed commands and remote launch",()=>{
  for(const line of ["Open AB","Mở AB","Open A B","Open A.B.","mở cho tôi ứng dụng AB"]){
    for(const value of [line,voiceCommand(line,["AB"]),voiceCommand(line,[],true)]){
      assert.equal(command(value).query,"Apexbolt",value);
    }
  }
  for(const names of [["Apexbolt"],["Apexbolt Communications"],["Apexbolt Communications","Apexbolt"]]){
    assert.equal(voiceCommand("Mở AB",names),"Mở Apexbolt");
    assert.equal(voiceCommand("Mở Apexbolt",names),"Mở Apexbolt");
  }
  assert.equal(command("Open ABC").query,"ABC");
  assert.equal(command("Open ab.com").target,"site");
  assert.equal(command("Search for AB").query,"AB");
});
