const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
function container() {
  let source = '', ids = new Map();
  const makeElement = () => ({attributes:{},style:{setProperty(){}},setAttribute(key,value){this.attributes[key]=String(value);assert(!/NaN|Infinity/.test(String(value)),`${key}=${value}`);}});
  const svg = {...makeElement(),querySelector: selector=>ids.get(selector.slice(1))||null};
  return {set innerHTML(value){ source=value;ids=new Map([...value.matchAll(/\bid="([^"]+)"/g)].map(match=>[match[1],{...makeElement(), children:Array.from({length:6},makeElement)}]));},get innerHTML(){return source;},querySelector:selector=>selector==='svg'?svg:null};
}
let source = fs.readFileSync('web/js/avatar2d.js','utf8').replace(/^export /gm,'');
source+='\nglobalThis.Avatar=Avatar2D;globalThis.Characters=CHARACTERS_2D;';
const context={performance:{now:()=>0},requestAnimationFrame:()=>1,cancelAnimationFrame(){},console,Math};
vm.runInNewContext(source,context);
for(const key of Object.keys(context.Characters)) {
 const host=container();const avatar=new context.Avatar(host,key);let timestamp=0;
 for(const emotion of ['no_emotion','joy','sadness','fear','anger','surprise']) {
  avatar.setEmotion(emotion,true);
  for(const viseme of ['A','I','U','E','O']) {
   avatar.setViseme(viseme);avatar.setMouthOpen(.8);
   for(let frame=1;frame<=5;frame++)avatar.tick(timestamp+=16);
  }
 }
 assert(!host.innerHTML.includes('sp1'));
 assert(!host.innerHTML.includes('-star'));
 avatar.setMouthOpen(0);avatar.setEmotion('no_emotion',true);
 for(let i=0;i<30;i++)avatar.tick(timestamp+=16);
 assert(avatar.mouth.o<.01);
 avatar.setEmotion('surprise',true);
 for(let i=0;i<30;i++)avatar.tick(timestamp+=16);
 assert(avatar.mouth.o<.01,'surprise mouth must close without audio');
 avatar.setMouthOpen(.8);
 for(let i=0;i<30;i++)avatar.tick(timestamp+=16);
 assert(avatar.mouth.o>.1,'surprise mouth opens during audio');
 avatar.setMouthOpen(0);
 for(let i=0;i<60;i++)avatar.tick(timestamp+=16);
 assert(avatar.mouth.o<.01,'surprise mouth closes after audio');
 assert.equal(avatar.els.mark.attributes.opacity,'1.0','surprise exclamation mark must remain visible');
 avatar.setEmotion('sadness',true);avatar.setEmotion('fear');avatar.tick(timestamp+=16);
 for(const name of ['tearL','tearR','sweat'])assert.equal(avatar.els[name].attributes.opacity,'0.0','no droplets during fear, including transitions');
 avatar.setEmotion('surprise',true);
 avatar.setMouthOpen(.8);avatar.setViseme('O');
 const nextCharacter=Object.keys(context.Characters).find(id=>id!==key);
 avatar.setCharacter(nextCharacter);
 for(let i=0;i<30;i++)avatar.tick(timestamp+=16);
 assert.equal(avatar.els.mark.attributes.opacity,'1.0','changing the drawing preserves emotion');
 assert.equal(avatar.viseme,'O');
 assert(avatar.els.mcav.attributes.d,'changing the drawing preserves speaking animation');
 avatar.destroy();
}
console.log('Four 2D avatars × six emotions × five visemes: no missing SVG elements or invalid coordinates');

let source3D=fs.readFileSync('web/js/avatar3d.js','utf8').replace(/^import .*;$/gm,'').replace(/^export /gm,'');
source3D+='\nglobalThis.Avatar3DClass=Avatar3D;globalThis.Face3D=FACE_3D;';
const context3D={console,Math};vm.runInNewContext(source3D,context3D);
const avatar3D=Object.create(context3D.Avatar3DClass.prototype);
avatar3D.characterId='slime';
avatar3D.parts={brows:[{rotation:{z:0},position:{y:0}},{rotation:{z:0},position:{y:0}}]};
for(const emotion of ['anger','sadness']) {
 avatar3D.face=context3D.Face3D[emotion];avatar3D.applyFaceTransforms(1);
 const [left,right]=avatar3D.parts.brows;
 assert(emotion==='anger' ? left.rotation.z<0&&right.rotation.z>0 : left.rotation.z>0&&right.rotation.z<0,'smiley brow direction: '+emotion);
}
console.log('Surprise at rest, fear without droplets, smiley brow directions: OK');
