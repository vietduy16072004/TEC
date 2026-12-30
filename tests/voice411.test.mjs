import test from "node:test";
import assert from "node:assert/strict";
import {command,naturalLine,selectionCommand} from "../src/commands.ts";
import {vietnameseLaunch, voiceCommand} from "../src/transcript.ts";

const installed=["Messenger","Zalo","TikTok","Messenger Lite"];
const exact=line=>installed.includes(command(line).query);
test("Vietnamese final hypotheses only correct a unique local app launch",()=>{
  assert.equal(vietnameseLaunch("Mở Mesenger",["Mở Messenger"],exact),"Mở Messenger");
  for(const line of ["Đừng mở Mesenger","Mở Mesenger và gọi Nam","Mở Mesenger trên PC","Mở tin nhắn Mesenger","Mở Messenger","Mở Mesenger rồi gửi tin","Mở không đúng"]){
    assert.equal(vietnameseLaunch(line,["Mở Messenger"],exact),line);
  }
  assert.equal(vietnameseLaunch("Mở Mesenger",[],exact),"Mở Mesenger");
  assert.equal(vietnameseLaunch("Mở Mesenger",["Mở Messenger","Mở Mesengerx"],()=>false),"Mở Mesenger");
  assert.equal(vietnameseLaunch("Mở Mesenger",["Mở Messenger","Mở Mesengerx"],s=>s!=="Mở Mesenger"),"Mở Mesenger");
});
test("desktop and Android normalize conversational app launches",()=>{
  for(const [input,name] of [["Vào Mess đi","Messenger"],["Bật Messenger lên giúp tôi","Messenger"],["Mở da lô","Zalo"],["Mở mét sen giơ","Messenger"]]){
    assert.equal(command(voiceCommand(naturalLine(input),installed)).query,name,input);
  }
  assert.equal(command(voiceCommand("Mở Mess",["Mess","Messenger"])).query,"Mess");
});
test("chain parsing preserves names, requested app and ordinal",()=>{
  for(const [input,query,contact] of [["Vào AB kiếm Nhóm Bơ","ab","Nhóm Bơ"],["Mở Mess... rồi tìm Lợi Nguyễn","messenger","Lợi Nguyễn"],["Mở Zalo tìm Lan","zalo","Lan"]]){
    assert.deepEqual(selectionCommand(input),{target:"firstChat",query,launch:true,position:1,contact});
  }
  assert.equal(selectionCommand("Mở Messenger rồi mở cái thứ hai")?.position,2);
  assert.equal(selectionCommand("Bật YouTube coi video đầu đi")?.target,"firstVideo");
  for(const input of ["Mở cái thứ hai","Đừng mở Mess rồi tìm Lan","Mở YouTube tìm Lan","Mở AB rồi tìm Lan và gửi tiền","Mở Messenger rồi mở tin nhắn đầu tiên trên Zalo","Vào Mess tìm video đầu tiên","Mở Messenger rồi mở video đầu tiên"]){
    assert.equal(selectionCommand(input),undefined,input);
  }
});
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import {quickTarget,playerFor,destination} from "../src/commands.ts";

test("panel waits for continued speech and cancels stale confirmations",()=>{
  const source=fs.readFileSync(new URL("../src/assistantPanel.ts",import.meta.url),"utf8");
  const timer=source.slice(source.indexOf("let countdown="),source.indexOf("const stop=()=>"));
  let now=10000,tick,stops=0,submits=0;
  const context=vm.createContext({
    Date:{now:()=>now},window:{setInterval(fn){tick=fn;return 1}},
    clearInterval(){tick=null},clearTimeout(){},localStorage:{},info:{},
    document:{hidden:false},id:1,sending:false,vi:true,timer:0,
    input:{value:"Mở Messenger"},request(){stops++},run(){submits++},
    selectionCommand,naturalLine,quickTarget,playerFor,destination,command
  });
  vm.runInContext(ts.transpile(timer,{target:ts.ScriptTarget.ES2022}),context);
  context.countVoice(1,false);
  now+=1200;
  vm.runInContext("lastVoice=Date.now()",context);
  tick();
  assert.equal(stops,0);
  context.input.value+=" và mở tin nhắn đầu tiên";
  context.countVoice(1,true);
  now+=1050;tick();
  assert.equal(submits,1);
  assert.equal(tick,null);
  context.input.value="Mở Zalo";
  context.countVoice(1,true);
  context.id=2;
  now+=1200;tick();
  assert.equal(submits,1);
  assert.equal(tick,null);
});
