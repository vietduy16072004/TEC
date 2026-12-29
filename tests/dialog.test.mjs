import test from 'node:test'
import assert from 'node:assert/strict'
import {greet,mediaPlan} from '../src/dialog.ts'
import {command} from '../src/commands.ts'
test("spoken microphone checks with transcription punctuation",()=>{
 for(const input of ["Hello, do you hear me?", "Hello! Is anyone there?", "Hey TEC, can you hear me now?", "Hello.Do you hear me"]) assert.match(greet(input,false), /I can hear you/)
 assert.match(greet("Alo, bạn có nghe thấy tôi nói không?",true),/Mình nghe/)
 assert.equal(greet("Hello, do you hear me? Open Spotify",false),undefined)
})
test("conversation",()=>{
 assert.match(greet("Hello!",true),/^Chào/)
 assert.match(greet("Chào bạn",false),/^Hi/)
 assert.equal(command("Mở cho tôi Spotify").target,"app")
 assert.equal(greet("Hello world",true),undefined)
})
test("learned media context",()=>{
 for (const q of ["Mở YouTube và mở video bài hát Dấu Mưa","Play Dấu Mưa on YouTube"])assert.deepEqual(mediaPlan(q),{name:"YouTube",action:"video",query:"Dấu Mưa"})
 for(const [q,a] of Object.entries({"play":"play","stop":"pause","tua 5s":"forward","lùi 5 giây":"back","chuyển bài":"next","bài trước":"previous"})) assert.equal(mediaPlan(q,"YouTube").action,a)
 assert.equal(mediaPlan("play trên VLC").name,"VLC")
 assert.equal(mediaPlan("next"),undefined)
 assert.equal(mediaPlan("delete on YouTube"),undefined)
})
