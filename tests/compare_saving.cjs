const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const storage=new Map([['emotion-avatar-mos-v2',JSON.stringify({ratings:{'f5:joy':4},comment:'Старый комментарий'})]]);
function element(){return {value:'',textContent:'',innerHTML:'',dataset:{},handlers:{},classList:{toggle(){}},addEventListener(event,fn){this.handlers[event]=fn;},querySelectorAll(){return [];}};}
const nodes=new Map(),get=(id)=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);};
const group={...element(),dataset:{engine:'f5',emotion:'joy'}};
const events={},requests=[];let fail=false;
const context={console,confirm:()=>true,window:{addEventListener:(event,fn)=>events[event]=fn},document:{getElementById:get,querySelectorAll:(selector)=>selector==='.rating'?[group]:[]},
localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},setTimeout:()=>1,clearTimeout(){},
fetch:async(url,opts)=>{requests.push({url,body:JSON.parse(opts.body)});return {ok:!fail,status:fail?503:200};}};
const code=fs.readFileSync('web/compare.html','utf8').match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const flush=async()=>{for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));};
(async()=>{
vm.runInNewContext(code,context);await flush();
assert.equal(requests[0].body.ratings['f5:joy'],4,'existing browser ratings migrate');
assert.equal(requests[0].body.comment,'Старый комментарий');
assert(get('saveStatus').textContent.includes('сохранены на сервере'));
group.handlers.click({target:{closest:()=>({dataset:{value:'5'}})}});
fail=true;get('saveServerBtn').handlers.click();await flush();
assert(get('saveStatus').textContent.includes('не подтвердил'));
const failed=requests.at(-1).body;
assert.equal(JSON.parse(storage.get('emotion-avatar-mos-v2')).ratings['f5:joy'],5,'failed request retains local copy');
fail=false;events.online();await flush();
assert.deepEqual(requests.at(-1).body,failed,'retry uses same revision');
get('resetBtn').handlers.click();get('saveServerBtn').handlers.click();await flush();
assert.equal(Object.keys(requests.at(-1).body.ratings).length,0,'clear also syncs');
assert(requests.at(-1).body.revision>failed.revision);
console.log('Comparison: migration, server save, failed request recovery and clear OK');
})().catch(error=>{console.error(error);process.exitCode=1;});
