import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import fs from 'node:fs'

const source = fs.readFileSync(new URL('../extension/worker.js', import.meta.url), 'utf8')
const origin = 'https://example.org'
const job = { origin, id: 'request', pick: { role: 'link', label: 'News' } }

test('worker survives transport errors, waits for stable destination and never repeats clicks', async () => {
  let clicks = 0, scans = 0, calls = 0
  const context = vm.createContext({
    chrome: {
      permissions: {contains:async()=>true},
      runtime: { onMessage: { addListener() {} } },
      tabs: { get: async () => ({active: true, url: origin}) },
      scripting: { executeScript: async ({args: [request]}) => {
        if (request.inspectOnly) return [{result: {href: origin + '/news'}}]
        if (request.expected) {
          clicks++
          throw Error('navigation discarded context')
        }
        scans++
        return [{result:{verified:scans > 1, scope:scans < 3 ? 'loading' : 'ready'}}]
      }},
    },
    URL, TextEncoder, AbortSignal, setTimeout: fn => fn(),
    fetch: async (_, {body}) => {
      calls++
      if (calls === 1) return {ok:true,json:async()=>job}
      if (calls === 2) throw Error('connection reset')
      const reply = JSON.parse(body)
      if (reply.id === job.id && reply.result?.scope === 'ready') context.delivered = true
      return {ok:true,json:async()=>({remainingMs:0})}
    }
  })
  await vm.runInContext(source + '\nsession = {id:1};chrome.tabs.query=async()=>[{id:1,url:"https://example.org"}];exchange=async(s,data)=>{const response=await fetch("",{body:JSON.stringify(data)});if(deliveredCheck())session=null;return {...await response.json(),automation:true,tab:1}};function deliveredCheck(){return globalThis.delivered}; poll(session)',context)
  assert.equal(context.delivered,true)
  assert.equal(clicks,1)
  assert.equal(scans,4)
  assert.equal(calls,3)
})

test('a same-origin route change while waiting for YouTube aborts discovery',async()=>{
  const url='https://www.youtube.com';
  const location={origin:url,href:url+'/'};
  let waits=0;
  const context=vm.createContext({
    location,performance:{timeOrigin:1},innerHeight:800,scrollY:0,
    document:{visibilityState:'visible',querySelectorAll:()=>[],documentElement:{scrollHeight:500}},
    setTimeout(fn){waits++;location.href=url+'/watch?v=abcdefghijk';fn()}
  });
  const body=source.slice(source.indexOf('async function operate(job)'));
  const operate=vm.runInContext(body.slice(0,body.indexOf('\n}')+2)+';operate',context);
  await assert.rejects(operate({origin:url,firstVideo:true}));
  assert.equal(waits,1);
});
