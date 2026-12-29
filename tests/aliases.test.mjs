import test from "node:test";
import assert from "node:assert/strict";
import {saveAlias,removeAlias,customAliases,voiceCommand,aliasKey} from "../src/transcript.ts";
import {command,website} from "../src/commands.ts";

test("local aliases are explicit, unique, removable and limited to launch targets",()=>{
  const data=new Map();
  const old=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{
    getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)
  }});
  try{
    const apps=["Messenger","Messages","Chrome"];
    const run=line=>command(voiceCommand(line,apps,false,website));
    assert.equal(run("Mở Messenger").query,"Messenger");
    assert.equal(saveAlias("Messenger","tin nhắn",apps),undefined);
    assert.equal(run("Mở tin nhắn").query,"Messenger");
    assert.equal(run("Open tin nhan").query,"Messenger");
    assert.equal(saveAlias("Chrome","TIN NHAN",apps),"duplicate");
    assert.equal(saveAlias("Chrome","Messenger",apps),"duplicate");
    assert.equal(saveAlias("Chrome","crome",apps),"duplicate");
    assert.equal(saveAlias("Chrome","Open abc",apps),"invalid");
    assert.equal(voiceCommand("Send tin nhan",apps),"Send tin nhan");
    assert.notEqual(voiceCommand("Open tin nhan",[],true),"Open Messenger");
    data.set(aliasKey("tin nhắn"),"1");
    assert.notEqual(run("Open tin nhan").query,"Messenger");
    removeAlias("Messenger","tin nhắn");
    assert.deepEqual(customAliases("Messenger"),[]);
    saveAlias("https://example.com","my site",apps);
    assert.equal(run("Open my site").query,"https://example.com");
  }finally{if(old)Object.defineProperty(globalThis,"localStorage",old);else delete globalThis.localStorage}
});
