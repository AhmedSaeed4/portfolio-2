const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

const js = ts.transpileModule(fs.readFileSync('components/axisJourney.ts','utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText

async function setup(t, ready = true, fetchMovie = () => { throw Error("unexpected download") }, playback = {}, streamJourney = () => undefined, env = {}) {
  const video = Object.assign(new EventTarget(), {
    src:"",
    ...playback,
    HAVE_FUTURE_DATA:3, readyState:ready ? 3 : 0, paused:true,
    buffered:{length:1,end:()=>2},
    seekable:{length:1,start:()=>0,end:()=>14.75},
    play(){ this.paused=false; return Promise.resolve() },
    pause(){ this.paused=true },
    removeAttribute(){}, load(){},
    requestVideoFrameCallback(fn){ this.next=fn; return 1 },
    cancelVideoFrameCallback(){ this.next=undefined },
    present(frame){ this.next(0,{mediaTime:frame/24}) },
  })
  const three = {
    VideoFrameTexture:class {
      setFrame(image){this.image=image}
      dispose(){}
    },
    VideoTexture:class {
      version=0
      set needsUpdate(value){if(value)this.version++}
      dispose(){}
    },
  }
  const api={}
  const modules = {three, "./axisStream":{streamJourney}}
  new Function('exports','require','document','window','fetch','VideoFrame','performance',js)(
    api,id=>modules[id],{createElement:()=>video},globalThis,fetchMovie,env.VideoFrame,env.performance)
  const results=[]
  const journey=api.createJourney('lodge',failed=>{
    journey.dispose()
    results.push(failed)
  })
  t.after(()=>{ if(!results.length) journey.dispose() })
  await Promise.resolve()
  return {video,journey,results}
}

test('Firefox draws the presented image once, even when a callback is early or missing',async t=>{
  let count=0
  const {video,journey}=await setup(t,true,undefined,{
    mozPresentedFrames:0,currentTime:0,getVideoPlaybackQuality:()=>({totalVideoFrames:count})
  })
  function draw(i){
    count=i
    video.currentTime=i/24
    return journey.clock
  }
  assert.equal(draw(39),39/173)
  const film=journey.texture
  const version=film.version
  video.present(40)
  film.needsUpdate=true
  assert.equal(journey.clock,39/173)
  assert.equal(film.version,version)
  assert.equal(draw(40),40/173)
  assert.equal(draw(41),41/173)
  assert.equal(film.version,version+2)
  journey.setVisible(false)
  assert.equal(draw(42),41/173)
  journey.setVisible(true)
  assert.equal(draw(173),1)
  assert.equal(journey.arrived,true)
  assert.equal(draw(179),1)
  assert.equal(video.paused,true)
  journey.back()
  assert.equal(draw(181),172/173)
  assert.equal(draw(213),140/173)
})

test('a masked counter or mid-flight seek restores normal video callbacks',async t=>{
  for(const seek of [false,true]){
    let count=54
    const {video,journey}=await setup(t,true,undefined,{
      mozPresentedFrames:0,currentTime:54/24,getVideoPlaybackQuality:()=>({totalVideoFrames:count})
    })
    assert.equal(journey.clock,54/173)
    if(seek){
      journey.back()
      assert.equal(video.currentTime,(353-54)/24)
      video.dispatchEvent(new Event('seeked'))
    }else{
      count=0
      assert.equal(journey.clock,54/173)
    }
    video.present(seek?353-52:56)
    assert.equal(journey.clock,(seek?52:56)/173)
  }
})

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
  assert.equal(journey.arrived,true)
  assert.equal(journey.clock,1)
  assert.equal(journey.approaching,false)
  assert.equal(journey.texture,approach)
  video.present(179)
  assert.equal(video.paused,true)
  journey.setVisible(false)
  journey.setVisible(true)
  assert.equal(video.paused,true)
  journey.back()
  assert.equal(video.currentTime,undefined,"a normal return must never seek")
  assert.equal(video.playbackRate,173/(24*4.6))
  assert.equal(video.paused,false)
  video.present(181)
  assert.equal(journey.texture,approach)
  assert.equal(journey.clock,172/173)
  video.present(353)
  assert.equal(journey.clock,0)
  video.dispatchEvent(new Event('ended'))
  assert.deepEqual(results,[false])
})

test('a quick return during the hold plays through without jumping or re-parking',async t=>{
  const {video,journey}=await setup(t)
  video.seekable={length:0}
  video.present(173)
  journey.back()
  video.present(179)
  assert.equal(video.paused,false)
  assert.equal(video.currentTime,undefined)
  assert.equal(journey.clock,1)
  video.present(184)
  assert.equal(journey.clock,169/173)
})

test('a few frames of buffered video do not trigger a premature start',async t=>{
  const {video,journey}=await setup(t,false)
  video.readyState=3
  video.buffered.end=()=>.3
  video.dispatchEvent(new Event('canplay'))
  assert.equal(journey.loading,true)
  assert.equal(video.paused,true)
  video.buffered.end=()=>1.3
  video.dispatchEvent(new Event('progress'))
  assert.equal(video.paused,false)
  assert.equal(journey.loading,false)
})

// Blob reads can take more than one event loop turn on newer Node releases.
async function waitForSource(video) {
  const { setTimeout: wait } = require('node:timers/promises')
  for (let i=0; i<100 && !video.src.startsWith('blob:'); i++) await wait(5)
  assert.match(video.src,/^blob:/)
}

for(const noRanges of [true,false])test(noRanges?'unseekable mid-flight return uses a local copy':'seeked at zero cannot expose the approach again',async t=>{
  const urls=[]
  const {video,journey}=await setup(t,true,async url=>{
    urls.push(url)
    if(url.endsWith('.json'))return new Response(null,{status:404})
    return new Response(new Blob(['mp4']))
  })
  if(noRanges)video.seekable.end=()=>0
  video.present(99)
  const film=journey.texture
  journey.back()
  if(!noRanges){
    video.currentTime=0
    video.dispatchEvent(new Event('seeked'))
  }else assert.equal(video.currentTime,undefined)
  await waitForSource(video)
  assert.deepEqual(urls,['/axis/flight/lodge-returns.json','/axis/flight/lodge.mp4'])
  video.present(0)
  film.needsUpdate=true
  assert.equal(film.version,0)
  assert.equal(journey.clock,99/173)
  assert.equal(video.paused,true)
  video.dispatchEvent(new Event('loadedmetadata'))
  assert.equal(video.currentTime,(353-99)/24)
  video.dispatchEvent(new Event('seeked'))
  assert.equal(video.paused,false)
  assert.equal(film.version,1)
  video.present(353-95)
  assert.equal(journey.clock,95/173)
})

test('the shortest matching return clip drives the original timeline',async t=>{
  const urls=[]
  const {video,journey}=await setup(t,true,async url=>{
    urls.push(url)
    if(url.endsWith('.json'))return Response.json([180,228,260,307])
    return new Response('clip',{headers:{'content-type':'video/mp4'}})
  })
  video.seekable.end=()=>0
  video.present(57)
  journey.back()
  await waitForSource(video)
  assert.deepEqual(urls,['/axis/flight/lodge-returns.json','/axis/flight/lodge-from-260.mp4'])
  video.dispatchEvent(new Event('loadedmetadata'))
  assert.ok(Math.abs(video.currentTime-36/24)<1e-6)
  video.dispatchEvent(new Event('seeked'))
  video.present(36)
  assert.equal(journey.clock,57/173)
  video.present(44)
  assert.equal(journey.clock,49/173)
  video.present(93)
  assert.equal(journey.clock,0)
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

test("an unsupported stream falls back to the original movie and cancels preparation", async t => {
  let stopped = 0
  const {video,journey} = await setup(t,true,undefined,{},()=>({canStart:false,stop(){stopped++}}))
  video.dispatchEvent(new Event("canplay"))
  assert(journey.loading)
  video.dispatchEvent(new Event("error"))
  assert.equal(stopped,1)
  assert.equal(video.src,"/axis/flight/lodge.mp4")
  video.dispatchEvent(new Event("canplay"))
  assert(journey.approaching)
})

test("Firefox reverses on the original frames while seeking, pauses when hidden and releases the images", async t=>{
  let count=0, now=0, live=0, target
  const env={performance:{now:()=>now}, VideoFrame:class {
    constructor(){this.index=count;live++}
    close(){live--}
  }}
  const {video,journey}=await setup(t,true,undefined,{
    mozPresentedFrames:0,getVideoPlaybackQuality:()=>({totalVideoFrames:count})
  },()=>({canStart:true,stop(){},nextKey:()=>276,reverse:i=>{target=i}}),env)
  video.dispatchEvent(new Event("canplay"))
  for(count=1;count<=85;count++){
    video.currentTime=count/24
    assert.equal(journey.clock,count/173)
    assert(live<=17)
  }
  const movie=journey.texture
  journey.back()
  assert.equal(target,276)
  assert(video.currentTime*24>=276 && video.currentTime*24<277)
  const step=4600/173
  now=step
  assert.equal(journey.clock,84/173)
  assert.equal(journey.texture.image.index,84)
  journey.setVisible(false)
  now+=1000
  assert.equal(journey.clock,84/173)
  video.dispatchEvent(new Event("seeked"))
  assert(video.paused)
  journey.setVisible(true)
  for(let i=2;i<8;i++){
    now+=step
    assert.equal(journey.clock,(85-i)/173)
    assert.equal(journey.texture.image.index,85-i)
  }
  now+=step
  assert.equal(journey.clock,77/173)
  assert.equal(journey.texture,movie)
  assert.equal(live,0)
  assert(!video.paused)
  video.present(277)
  assert.equal(journey.clock,76/173)
})

for (const when of ["before","during","after"]) test("Back "+when+" fragment recovery keeps the same pose",async t=>{
  const reverse=[]
  const {video,journey,results}=await setup(t,true,async url=>url.endsWith(".json")
    ? new Response(null,{status:404}) : new Response("movie"),{},
    ()=>({canStart:true,stop(){},nextKey:()=>354,reverse:target=>reverse.push(target)}))
  video.dispatchEvent(new Event("canplay"))
  video.present(84)
  const texture=journey.texture
  if(when==="before")journey.back()
  video.dispatchEvent(new Event("error"))
  assert(texture.held)
  if(when==="during")journey.back()
  await waitForSource(video)
  video.dispatchEvent(new Event("loadedmetadata"))
  if(when==="after"){
    assert.equal(video.currentTime,84/24)
    journey.back()
    video.dispatchEvent(new Event("seeked"))
  }
  assert.equal(video.currentTime,269/24)
  video.dispatchEvent(new Event("seeked"))
  assert.equal(texture.held,false)
  assert.equal(journey.texture,texture)
  assert.equal(video.paused,false)
  assert.deepEqual(reverse,when==="before"?[269]:[])
  video.present(270)
  assert.equal(journey.clock,83/173)
  video.dispatchEvent(new Event("ended"))
  assert.deepEqual(results,[false])
})
