const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('../extension/worker.js','utf8');
const context=vm.createContext({TextEncoder,URL,crypto,AbortSignal,setTimeout,chrome:{},fetch:(url,opts)=>fetch(url,{...opts,headers:{Origin:'chrome-extension://test'}})});
const {exchange,sign,delay}=vm.runInContext(source+';({exchange,sign,delay})',context);
process.stdin.once('data',async x=>{
 const client=crypto.randomUUID(),code=x.toString().trim();
 await exchange({client,key:code},{pairing:true});
 const s={client,key:await sign(code,'device|'+client)};
 const frame={origin:'https://example.org',tab:123};
 for(let i=0;i<60;i++){
   const job=await exchange(s,frame);
   if(job.id) {
     if(job.tab!==123||job.origin!==frame.origin)throw Error('bad target');
     await exchange(s,{...frame,id:job.id,result:{scope:frame.origin+'|42',verified:false,controls:[]}});
     return;
   }
   await delay(80);
 }
 throw Error('timeout');
});
