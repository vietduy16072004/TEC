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
  assert.equal(wakePhrase("Hey technology"),undefined);
});

import {firstChat,chatSelection} from "../src/commands.ts";
test("stop playback, wake pronunciations and conversation intents",()=>{
  for(const phrase of ["Stop","Stop music.","Dừng nhạc","Tắt nhạc","Dừng"])assert.equal(command(phrase).target,"pause");
  for(const phrase of ["mở tin nhắn đầu tiên","mở phiên chat","mở phin chát","mở tin nhắn đầu tiên trên AB","mở phiên chat đầu tiên của Messenger","mở phiêu chát đầu tiên","open first chat"])assert.ok(firstChat(phrase));
  for(const phrase of ["mở tin nhắn thứ 0","đừng mở phiên chat","mở phiên chat rồi gửi"])assert.ok(!firstChat(phrase));
  assert.notEqual(command("stop Chrome").target,"pause");
});

test("Hi Tét is a standalone wake phrase",()=>{
  assert.equal(wakePhrase("HI TÉT!".normalize("NFD")),"");
  for(const phrase of ["Hi TEC","Hi Téc","TÉT","TÉC","T-A-C","T-E-C","tê e xê","T A C"])assert.equal(wakePhrase(phrase),"");
  for(const phrase of ["Này Tét","Tét ơi","Tết","Tét mở app","Hey TEC, play","Hi Tét mở AB","Hi Tết"])assert.equal(wakePhrase(phrase),undefined);
});

test("chat positions and explicit names survive app qualifiers",()=>{
  for(const [line,n] of [["Mở tin nhắn thứ hai",2],["mở tin nhắn 3",3],["mở phiên chat thứ tư",4],["mở tin nhắn số 5 trên AB",5],["open the second chat",2]]){
    assert.equal(chatSelection(line)?.position,n);
  }
  assert.equal(chatSelection("Cuộn xuống mở tin nhắn của An Nguyễn trên Messenger")?.contact,"An Nguyễn");
  assert.equal(chatSelection("Mở tin nhắn thứ hai rồi gửi"),undefined);
});

test("chat names work without a preposition and never absorb extra actions",()=>{
  assert.deepEqual(chatSelection("Mở tin nhắn Lợi Nguyễn"),{position:1,contact:"Lợi Nguyễn"});
  assert.equal(chatSelection("Mở phiên chat An Trần trên AB.")?.contact,"An Trần");
  for(const tail of ["thứ 0","số 100","An rồi gửi","An và xóa","của"])assert.equal(chatSelection("Mở tin nhắn "+tail),undefined);
});

import {selectionCommand} from "../src/commands.ts";
test("launch and select only compatible app and item pairs",()=>{
  assert.deepEqual(selectionCommand("Mở YouTube và mở video đầu tiên."),{target:"firstVideo",query:"youtube",launch:true});
  assert.equal(selectionCommand("Mở Messenger và mở tin nhắn đầu tiên")?.position,1);
  assert.equal(selectionCommand("Mở Messenger và mở tin nhắn Văn Thiên Trần")?.contact,"Văn Thiên Trần");
  assert.equal(selectionCommand("Tìm tin nhắn Nhóm Bơ")?.contact,"Nhóm Bơ");
  assert.equal(selectionCommand("Tìm kiếm tin nhắn NB")?.contact,"NB");
  assert.equal(selectionCommand("Mở AB rồi mở tin nhắn Nhóm Bơ")?.query,"ab");
  assert.equal(selectionCommand("Mở Zalo và mở tin nhắn Hộ Khẩu Chơi Lẻ")?.query,"zalo");
  assert.equal(selectionCommand("Mở tin nhắn 2 trên Zalo")?.launch,false);
  for(const line of ["Mở YouTube và mở tin nhắn 1","Mở Messenger và mở video đầu tiên","Mở AB và mở tin nhắn 1 trên Zalo","Mở Zalo rồi mở tin nhắn Bơ và gửi"])assert.equal(selectionCommand(line),undefined);
});
