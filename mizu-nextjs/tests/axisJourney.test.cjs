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

test('the same video texture survives braking, the hold and the return',async t=>{
  const {video,journey,results}=await setup(t)
  assert.equal(journey.clock,0)
  assert.equal(journey.texture,undefined)
  video.present(172)
  const approach=journey.texture
  assert.ok(approach)
  assert.equal(journey.approaching,true)
  assert.ok(journey.clock<1)
  video.present(175) // a delayed frame callback in the short hold
  assert.equal(video.paused,true)
  assert.equal(journey.clock,1)
  assert.equal(journey.approaching,false)
  assert.equal(journey.texture,approach)
  journey.setVisible(false)
  journey.setVisible(true)
  assert.equal(video.paused,true)
  journey.back()
  assert.equal(video.currentTime,180/24)
  video.dispatchEvent(new Event('seeked'))
  assert.equal(video.paused,false)
  video.present(181)
  assert.equal(journey.texture,approach)
  assert.equal(journey.clock,172/173)
  video.present(353)
  assert.equal(journey.clock,0)
  video.dispatchEvent(new Event('ended'))
  assert.deepEqual(results,[false])
})

test('both rendered camera tracks start on the same overlook and include every frame',()=>{
  const tracks=['cottage','lodge'].map(name=>require('../public/axis/flight/'+name+'.json'))
  assert.deepEqual(tracks[0][0],tracks[1][0])
  for(const poses of tracks){
    assert.equal(poses.length,174)
    for(const pose of poses){
      assert.equal(pose.length,10)
      assert.ok(pose.every(Number.isFinite))
      assert.ok(Math.abs(Math.hypot(...pose.slice(3,7))-1)<1e-5)
      assert.ok(pose[7]>0)
    }
    const step=i=>Math.hypot(...poses[i].slice(0,3).map((v,k)=>v-poses[i-1][k]))
    // Accelerate from rest and brake continuously over the final second.
    const peak=Math.max(...poses.slice(1).map((_,i)=>step(i+1)))
    assert.ok(step(1)<peak*.01)
    assert.ok(step(173)<peak*.001)
    for(let i=2;i<=12;i++)assert.ok(step(i)>step(i-1))
    for(let i=151;i<=173;i++)assert.ok(step(i)<step(i-1))
  }
})

test('turning back uses the last presented frame and respects visibility',async t=>{
  const {video,journey}=await setup(t)
  video.present(65)
  video.currentTime=70/24
  journey.back()
  journey.back()
  assert.equal(journey.approaching,false)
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
