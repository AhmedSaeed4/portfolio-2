const {test}=require("node:test")
const assert=require("node:assert/strict")
const fs=require("node:fs")
const ts=require("typescript")
const js=ts.transpileModule(fs.readFileSync("components/axisAudio.ts","utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText

function setup(initial){
  const timers=new Set(),contexts=[],audioFiles=[],storage=new Map()
  const stage=new EventTarget(),document=new EventTarget()
  let immersed=false
  stage.hasAttribute=name=>name==="data-immersed" && immersed
  function expand(value){
    immersed=value
    stage.dispatchEvent(new Event("immersionchange"))
  }
  const key="mizu.winter.muted.v1"
  storage.set(key,initial)
  const param=()=>({value:0,setTargetAtTime(value){this.value=value}})
  const node=()=>({connect(next){return next},disconnect(){}})
  class AudioContext{
    gains=[]
    pans=[]
    sources=[]
    currentTime=0
    state="running"
    constructor(){contexts.push(this)}
    createGain(){const gain=param();this.gains.push(gain);return {...node(),gain}}
    createStereoPanner(){const pan=param();this.pans.push(pan);return {...node(),pan}}
    createBufferSource(){
      const source={...node(),playbackRate:param(),start(time,offset){this.startTime=time;this.offset=offset},stop(time){this.stopped=true;this.stopTime=time}}
      this.sources.push(source)
      return source
    }
    async decodeAudioData(){return {numberOfChannels:1,sampleRate:10,getChannelData:()=>new Float32Array(40)}}
    async suspend(){this.state="suspended"}
    async resume(){this.state="running"}
    async close(){this.state="closed"}
  }
  const api={},win={AudioContext,setTimeout(fn){timers.add(fn);return fn}}
  class Observer{
    constructor(cb){this.update=cb}
    observe(){this.update([{isIntersecting:true}])}
    disconnect(){}
  }
  const fetch=async url=>{audioFiles.push(url);return {ok:true,arrayBuffer:async()=>new ArrayBuffer(16)}}
  const session={setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)}
  new Function("exports","AudioContext","window","document","IntersectionObserver","sessionStorage","fetch","clearTimeout",js)(
    api,AudioContext,win,document,Observer,session,fetch,fn=>timers.delete(fn)
  )
  function finishFade(){
    for(const fn of timers)fn()
    timers.clear()
  }
  function hide(hidden){
    document.hidden=hidden
    document.dispatchEvent(new Event("visibilitychange"))
    finishFade()
  }
  return {contexts,audioFiles,hide,expand,finishFade,mixer:api.createWinterAudio(stage),preference:api.winterMuted}
}

test("the winter preview is silent before entry, on exit and after a tab switch",async()=>{
  const {mixer,contexts,audioFiles,expand,finishFade,hide}=setup()
  mixer.enable(true)
  mixer.mix(1,0)
  hide(true)
  hide(false)
  assert.equal(contexts.length,0)
  assert.deepEqual(audioFiles,[])
  expand(true)
  assert.equal(contexts.length,1)
  await new Promise(resolve=>setImmediate(resolve))
  const [ctx]=contexts
  assert.equal(ctx.gains[0].value,1)
  assert.equal(ctx.sources.length,2)
  expand(false)
  assert.equal(ctx.gains[0].value,0)
  mixer.play("latch")
  finishFade()
  assert.equal(ctx.state,"suspended")
  hide(true)
  hide(false)
  assert.equal(ctx.state,"suspended")
  expand(true)
  assert.equal(ctx.state,"running")
  assert.equal(ctx.sources.length,2)
  assert.equal(contexts.length,1)
  mixer.dispose()
})

test("winter audio loads on demand, respects mute and never stacks loops on resume",async()=>{
  const {mixer,contexts,audioFiles,hide,preference,expand}=setup("1")
  expand(true)
  mixer.enable(true)
  assert.equal(contexts.length,0)
  mixer.mute(false)
  await new Promise(resolve=>setImmediate(resolve))
  const [ctx]=contexts
  assert.equal(audioFiles.length,5)
  assert.ok(audioFiles.includes("/axis/audio/scan.mp3"))
  assert.ok(audioFiles.includes("/axis/audio/labels.mp3"))
  assert.equal(ctx.sources.length,2)
  mixer.play("on")
  assert.equal(ctx.sources.length,3)
  hide(true)
  assert.equal(ctx.state,"suspended")
  assert.equal(ctx.sources[2].stopped,true)
  mixer.play("off")
  hide(false)
  assert.equal(ctx.state,"running")
  mixer.enable(false)
  mixer.enable(true)
  mixer.mute(true)
  expand(false)
  expand(true)
  mixer.play("latch")
  assert.equal(ctx.gains[0].value,0)
  assert.equal(preference(),true)
  assert.equal(ctx.sources.length,3)
  assert.equal(contexts.length,1)
  mixer.dispose()
  assert.equal(ctx.state,"closed")
})

test("scan rolls from a single attack into the sustain and releases exactly once",async()=>{
  const {mixer,contexts,expand}=setup()
  expand(true)
  mixer.enable(true)
  await new Promise(resolve=>setImmediate(resolve))
  const [ctx]=contexts
  const base=ctx.sources.length
  mixer.scan(true)
  mixer.scan(true)
  assert.equal(ctx.sources.length,base+1)
  const hold=ctx.sources.at(-1)
  assert.ok(hold.offset<.1)
  assert.equal(hold.loop,true)
  assert.equal(hold.loopStart,1.6)
  assert.equal(hold.loopEnd,7.1)
  ctx.currentTime=65
  mixer.scan(false)
  mixer.scan(false)
  const release=ctx.sources.at(-1)
  assert.equal(ctx.sources.length,base+2)
  assert.equal(hold.stopTime,65.14)
  assert.equal(release.buffer,hold.buffer)
  assert.equal(release.offset,7.5)
  assert.ok(!release.loop)
  mixer.scan(true)
  assert.ok(release.stopped)
  hold.onended()
  release.onended()
  const next=ctx.sources.at(-1)
  mixer.scan(false,false)
  assert.ok(next.stopped)
  assert.equal(ctx.sources.length,base+3)
  mixer.dispose()
})

test("early release, mute and hidden tabs do not leave a scan running or queue a stale hit",async()=>{
  const {mixer,contexts,expand,hide}=setup()
  expand(true)
  mixer.enable(true)
  mixer.scan(true)
  mixer.scan(false)
  await new Promise(resolve=>setImmediate(resolve))
  const [ctx]=contexts
  assert.equal(ctx.sources.length,2)
  mixer.scan(true)
  mixer.mute(true)
  assert.ok(ctx.sources.at(-1).stopped)
  mixer.mute(false)
  const resumed=ctx.sources.at(-1)
  assert.ok(resumed.loop && !resumed.stopped)
  hide(true)
  assert.ok(resumed.stopped)
  mixer.scan(false)
  hide(false)
  assert.equal(ctx.sources.length,4)
  mixer.dispose()
})

test("the layered label cue plays once and fades on release, mute or hiding",async()=>{
  const {mixer,contexts,expand,hide}=setup()
  expand(true)
  mixer.enable(true)
  await new Promise(resolve=>setImmediate(resolve))
  const [ctx]=contexts
  const base=ctx.sources.length
  mixer.revealLabels(.07)
  assert.equal(ctx.sources.length,base)
  mixer.scan(true)
  ctx.currentTime=2
  mixer.revealLabels(.07)
  mixer.revealLabels(.07)
  const reveal=ctx.sources.at(-1)
  const level=ctx.gains.at(-1)
  assert.equal(ctx.sources.length,base+2)
  assert.equal(reveal.startTime,2.07)
  assert.ok(level.value>0 && !reveal.loop)
  ctx.currentTime=2.45
  mixer.scan(false)
  assert.equal(level.value,0)
  assert.equal(reveal.stopTime,ctx.currentTime+.018)
  assert.equal(ctx.sources.at(-1).offset,7.5)
  mixer.scan(true)
  mixer.revealLabels(0)
  const instant=ctx.sources.at(-1)
  assert.equal(instant.startTime,ctx.currentTime)
  mixer.mute(true)
  assert.ok(instant.stopped)
  mixer.mute(false)
  assert.ok(ctx.sources.at(-1).loop)
  mixer.scan(false,false)
  mixer.scan(true)
  mixer.revealLabels(.07)
  const last=ctx.sources.at(-1)
  hide(true)
  assert.ok(last.stopped)
  const count=ctx.sources.length
  mixer.revealLabels(.07)
  mixer.scan(false)
  hide(false)
  assert.equal(ctx.sources.length,count)
  mixer.dispose()
})

test("scan lowers only the wind and restores it on release or cancellation",()=>{
  const {mixer,contexts,expand}=setup()
  expand(true)
  mixer.enable(true)
  mixer.mix(1,1)
  const [master,bed,air,wind]=contexts[0].gains
  const normal=[master.value,bed.value,air.value]
  assert.equal(wind.value,1)
  for(const release of [true,false]){
    mixer.scan(true)
    mixer.mix(1,1)
    assert.equal(wind.value,.63)
    assert.deepEqual([master.value,bed.value,air.value],normal)
    mixer.scan(false,release)
    assert.equal(wind.value,1)
  }
  mixer.dispose()
})

test("air follows each camera path and falls quiet at the porch and valley",()=>{
  const {mixer,contexts,expand}=setup()
  expand(true)
  assert.equal(contexts.length,0)
  mixer.enable(true)
  const [ctx]=contexts
  for(const name of ["lodge","cottage"]){
    const path=require("../public/axis/flight/"+name+".json")
    const update=(i,inbound=true)=>{mixer.flight(path,i,inbound,name==="cottage");mixer.mix(1,1)}
    update(0)
    const valley=ctx.gains[1].value
    assert.equal(ctx.gains[2].value,0)
    update(40)
    assert(ctx.gains[2].value>.3)
    const pan=ctx.pans[0].value
    assert.equal(pan<0,name==="cottage")
    update(path.length-1)
    assert.equal(ctx.gains[2].value,0)
    assert(ctx.gains[1].value<valley)
    update(40,false)
    assert(ctx.pans[0].value*pan<0)
    update(0,false)
    assert.equal(ctx.gains[2].value,0)
  }
  mixer.dispose()
})
