import test from "node:test";
import assert from "node:assert/strict";
import {playerFor,command, destination, firstVideo, naturalLine, quickTarget, transport, wakePhrase, website} from "../src/commands.ts";
import {voiceCommand} from "../src/transcript.ts";

test("typed and voice commands share the same local actions",()=>{
  for(const [line,action] of [
    ["TEC ơi, phát tiếp nhé","resume"],["Play.","resume"],["Could you pause please","pause"],
    ["Tạm dừng nhạc","pause"],["Bài tiếp theo","next"],["Bài trước","previous"],
    ["Mở AB","app"],["Vào Messenger đi","app"],["Bring up Messenger","app"],
  ]){
    const typed=command(line);
    const heard=command(voiceCommand(naturalLine(line),["Messenger","Apexbolt"],false,website));
    assert.equal(typed.target,action,line);
    assert.equal(heard.target,action,line);
    assert.equal(quickTarget(action),true);
    assert.equal(transport(action),action!=="app");
    if(action==="app")assert.equal(typed.query,line.includes("AB")?"Apexbolt":"Messenger");
  }
  for(const line of ["Đừng phát nhạc","Do not play","play and pause","không mở Messenger"])
    assert.equal(quickTarget(command(line).target),false);
});
test("explicit destinations, wake phrases and visible video requests are separate",()=>{
  assert.deepEqual(destination("Mở Chrome trên PC."),{line:"Mở Chrome",remote:true});
  assert.equal(destination("Mở Chrome").remote,false);
  assert.equal(firstVideo("Nhấn vào video đầu tiên."),true);
  assert.equal(firstVideo("Nhấn vào video đầu tiên và mua"),false);
  assert.equal(wakePhrase("TEC ơi"),"");
  assert.equal(wakePhrase("Hey TEC, open Chrome"),"open Chrome");
  assert.equal(wakePhrase("I said hey TEC"),undefined);
});

test("explicit music player overrides the default only for playback",()=>{
  assert.equal(playerFor("Phát nhạc trên Spotify","YouTube Music"),"Spotify");
  assert.equal(playerFor("Play","Zing MP3"),"Zing MP3");
  assert.equal(playerFor("Pause","Spotify"),"");
  assert.equal(playerFor("Play on unknown","Spotify"),"");
});

test("remote destinations survive whitespace and do not match ordinary app names",()=>{
  for(const suffix of ["trên PC","trên máy tính","on my computer","on PC"]){
    assert.deepEqual(destination("  Open Chrome "+suffix+".  "),{line:"Open Chrome",remote:true});
  }
  assert.equal(destination("Open PC Manager").remote,false);
  assert.equal(destination("Mở Chrome trên điện thoại").remote,false);
});

test("the wake phrase must be at the start and have a word boundary",()=>{
  assert.equal(wakePhrase("Hey TEC, play"),"play");
  assert.equal(wakePhrase("TEC ơi, mở AB".normalize("NFD")),"mở AB");
  assert.equal(wakePhrase("Hey technology"),undefined);
  assert.equal(wakePhrase("Đừng gọi TEC ơi"),undefined);
});

import {firstChat} from "../src/commands.ts";
test("stop playback, wake pronunciations and conversation intents",()=>{
  for(const phrase of ["Stop","Stop music.","Dừng nhạc","Tắt nhạc","Dừng"])assert.equal(command(phrase).target,"pause");
  for(const phrase of ["Hi Tét","Này Tét","Tét ơi","Hi TEC"])assert.equal(wakePhrase(phrase),"");
  for(const phrase of ["mở tin nhắn đầu tiên","mở phiên chat","mở phin chát","mở phiêu chát đầu tiên","open first chat"])assert.ok(firstChat(phrase));
  for(const phrase of ["mở tin nhắn của An","đừng mở phiên chat","mở phiên chat rồi gửi"])assert.ok(!firstChat(phrase));
  assert.notEqual(command("stop Chrome").target,"pause");
});
