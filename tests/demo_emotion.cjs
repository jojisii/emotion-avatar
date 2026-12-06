const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function element() {
 return {value:'',checked:true,textContent:'',style:{setProperty(){}},dataset:{},handlers:{},classList:{toggle(){},add(){},remove(){}},
 addEventListener(name,fn){this.handlers[name]=fn;},querySelectorAll(){return [];},querySelector(){return element();},focus(){}};
}
async function run(name) {
 const nodes=new Map(),get=(id)=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);};
 const calls=[],avatars=[];
 class Avatar {constructor(){avatars.push(this);}setEmotion(e){this.emotion=e;}setCharacter(){}setMouthOpen(){}setViseme(){}}
 class Player {stop(){}async play(){}}
 const window={};window.parent=window;
 const context={console:{warn(){},log(){}},window,location:{origin:'http://localhost',search:''},URLSearchParams,
 document:{querySelector:get,documentElement:{style:{setProperty(){}}},addEventListener(){}},
 Avatar2D:Avatar,Avatar3D:class{constructor(){throw new Error('no WebGL in test');}},CHARACTERS_2D:{mika:{id:'mika',name:'Мика'}},CHARACTERS_3D:{robot:{id:'robot',name:'Робот'}},SpeechPlayer:Player,
 setupPersonalVoice(){},setTimeout:()=>1,clearTimeout(){},
 fetch:async(url,opts)=>{
  const body=opts?JSON.parse(opts.body):null;calls.push({url,body});
  const detection={emotion:'no_emotion',raw_emotion:'surprise',confidence:.06,raw_confidence:.38,threshold_applied:true,probabilities:{surprise:.38,no_emotion:.06}};
  const data=url.endsWith('/config')?{}:{emotion:body.emotion||'no_emotion',emotion_source:body.emotion?'explicit':'model',confidence:body.emotion?null:.8,raw_emotion:'surprise',raw_confidence:.38,threshold_applied:true,probabilities:{surprise:.38,no_emotion:.06},detection,audio_url:'/audio/test.wav',duration:1,latency:.1,engine:'edge',voice:'female'};
  return {ok:true,text:async()=>JSON.stringify(data)};
 }};
 let source=fs.readFileSync(`web/js/${name}.js`,'utf8').replace(/^import .*;$/gm,'');
 vm.runInNewContext(source,context);
 const chip={dataset:{text:'Не может быть! Вот это неожиданность!',emotion:'surprise'}};
 get('#examples').handlers.click({target:{closest:()=>chip}});
 assert.equal(avatars[0].emotion,'surprise',name+': example preview');
 assert.equal(get('#emotionSelect').value,'surprise');
 await new Promise(resolve=>setImmediate(resolve));
 if(name==='app'){assert.equal(get('#confidenceValue').textContent,'38%');assert(get('#modelEmotion').textContent.includes('Удивление'));}
 await get('#speakBtn').handlers.click();
 assert.equal(calls.find(c=>c.url.endsWith('/speak')).body.emotion,'surprise',name+': TTS must receive explicit surprise');
 assert.equal(avatars[0].emotion,'surprise',name+': surprise survives response');
 assert(get('#emotionBadge').textContent.includes('задано'));
 if(name==='app')assert.equal(get('#confidenceValue').textContent,'38%','manual TTS must retain the model analysis');
 await get('#analyzeBtn').handlers.click();
 assert.equal(get('#emotionSelect').value,'auto');
 assert.equal(avatars[0].emotion,'no_emotion',name+': explicit model analysis remains automatic');
 console.log(name+': surprise preview, explicit synthesis, automatic analysis OK');
}
(async()=>{await run('app');await run('embed');})().catch(e=>{console.error(e);process.exitCode=1;});
