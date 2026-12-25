const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

const js = ts.transpileModule(fs.readFileSync('components/axisJourney.ts','utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText

async function setup(t, ready = true) {
  const video = Object.assign(new EventTarget(), {
    HAVE_FUTURE_DATA:3, readyState:ready ? 3 : 0, paused:true,
    play(){ this.paused=false; return Promise.resolve() },
    pause(){ this.paused=true },
    removeAttribute(){}, load(){},
    requestVideoFrameCallback(fn){ this.next=fn; return 1 },
    cancelVideoFrameCallback(){ this.next=undefined },
    present(frame){ this.next(0,{mediaTime:frame/24}) },
  })
  const three = {
    TextureLoader:class { async loadAsync(src){ return {src,dispose(){}} } },
    VideoTexture:class { dispose(){} },
  }
  const api={}
  new Function('exports','require','document','window',js)(api,()=>three,{createElement:()=>video},globalThis)
  const results=[]
  const journey=api.createJourney('lodge',failed=>{
    journey.dispose()
    results.push(failed)
  })
  t.after(()=>{ if(!results.length) journey.dispose() })
  await Promise.resolve()
  return {video,journey,results}
}

test('flight holds the high-resolution view until the visitor returns',async t=>{
  const {video,journey,results}=await setup(t)
  assert.equal(journey.clock,0)
  assert.equal(journey.texture,undefined)
  video.present(172)
  assert.ok(journey.clock<1)
  video.present(175) // a delayed frame callback in the short hold
  assert.equal(video.paused,true)
  assert.equal(journey.clock,1)
  assert.equal(journey.texture.src,'/axis/flight/lodge-still.webp')
  journey.setVisible(false)
  journey.setVisible(true)
  assert.equal(video.paused,true)
  journey.back()
  assert.equal(video.currentTime,180/24)
  video.dispatchEvent(new Event('seeked'))
  assert.equal(video.paused,false)
  video.present(181)
  assert.equal(journey.clock,172/173)
  video.present(353)
  assert.equal(journey.clock,0)
  video.dispatchEvent(new Event('ended'))
  assert.deepEqual(results,[false])
})

test('turning back uses the last presented frame and respects visibility',async t=>{
  const {video,journey}=await setup(t)
  video.present(65)
  video.currentTime=70/24
  journey.back()
  journey.back()
  assert.equal(video.currentTime,(353-65)/24)
  journey.setVisible(false)
  video.dispatchEvent(new Event('seeked'))
  assert.equal(video.paused,true)
  journey.setVisible(true)
  assert.equal(video.paused,false)
  video.present(353-65)
  assert.equal(journey.clock,65/173)
  video.present(353-60)
  assert.equal(journey.clock,60/173)
})

test('cancelling a pending route prevents late media events from starting playback',async t=>{
  const {video,journey,results}=await setup(t,false)
  assert.equal(journey.loading,true)
  journey.back()
  video.dispatchEvent(new Event('canplay'))
  video.dispatchEvent(new Event('error'))
  assert.equal(video.paused,true)
  assert.deepEqual(results,[false])
})
