// Web Audio starts on entry to an expanded winter scene. No media elements, playback
// promises, or network round trips are on the critical path for a visit.
const preference="mizu.winter.muted.v1"
export function winterMuted(){
  try {return sessionStorage.getItem(preference)==="1"} catch {return false}
}

// Offset, length and gain for the close-miked cuts in foley.mp3.
const cues={
  on:[.095,.17,.32], off:[.345,.19,.31],
  latch:[3.23,.13,.32], wood:[.59,.4,.24], hinge:[1.09,.72,.13],
  shut:[1.89,.72,.42],
} as const
type Cue=keyof typeof cues
type Layer="valley"|"air"|"foley"|"scan"|"labels"
export type WinterAudio=ReturnType<typeof createWinterAudio>

// scan.mp3 has a single attack mixed into the R2 sustain. Only the
// sustain wraps. The release is a separate cut after the loop guard.
const scanLoopStart=1.6, scanLoopEnd=7.1, scanOut=7.5
const scanWind=.63 // About 4 dB below the normal valley ambience.

// Crossfade a second of overlapping wind after decoding. The loop point
// now joins consecutive source samples even with MP3 padding.
function windLoop(buffer:AudioBuffer){
  const n=buffer.sampleRate
  for(let channel=0;channel<buffer.numberOfChannels;channel++){
    const samples=buffer.getChannelData(channel)
    const end=samples.length-n
    for(let i=0;i<n;i++){
      const t=i/(n-1)*Math.PI/2
      samples[end+i]=samples[end+i]*Math.cos(t)+samples[i]*Math.sin(t)
    }
  }
}

export function createWinterAudio(stage:HTMLElement){
  const events=new AbortController()
  const {signal}=events
  let muted=winterMuted(),winter=false,visible=false
  let context:AudioContext|undefined, master:GainNode|undefined
  let bed:GainNode|undefined, air:GainNode|undefined, wind:GainNode|undefined, pan:StereoPannerNode|undefined
  let effects:AudioBuffer|undefined
  let scanBuffer:AudioBuffer|undefined, scanStarted:number|undefined
  let labelBuffer:AudioBuffer|undefined
  type Voice={source:AudioBufferSourceNode,gain:GainNode}
  let scanVoice:(Voice & {labels?:Voice})|undefined
  let sleep:number|undefined
  let lastFrame=-1, lastChange=0, speed=0, shelter=0, side=0
  let lastWind=-1, lastAir=-1
  const live=new Set<AudioBufferSourceNode>()
  const enabled=()=>winter && !muted && stage.hasAttribute("data-immersed") && !signal.aborted
  const audible=()=>enabled() && visible && !document.hidden

  function fadeScan(){
    if(!scanVoice || !context)return
    const {source,gain,labels}=scanVoice
    scanVoice=undefined
    if(labels){
      // A release can land halfway through the electronic sound.
      labels.gain.gain.setTargetAtTime(0,context.currentTime,.003)
      labels.source.stop(context.currentTime+.018)
    }
    gain.gain.setTargetAtTime(0,context.currentTime,.023)
    source.stop(context.currentTime+.14)
  }

  function revealLabels(delay:number){
    const ctx=context
    if(!ctx || ctx.state!=="running" || !audible() || !labelBuffer ||
      scanStarted===undefined || !scanVoice || scanVoice.labels)return
    // The pulses, click and sweep are mixed at their original offsets.
    // Start them together on the audio clock, outside the scan loop.
    const source=ctx.createBufferSource(), gain=ctx.createGain()
    scanVoice.labels={source,gain}
    source.buffer=labelBuffer
    gain.gain.value=.34
    source.connect(gain).connect(scanVoice.gain)
    source.onended=()=>{source.disconnect();gain.disconnect()}
    source.start(ctx.currentTime+delay)
  }

  function playScan(release=false){
    const ctx=context
    if(!ctx || !master || !scanBuffer || scanVoice || !audible())return
    if(!release && scanStarted===undefined)return
    const source=ctx.createBufferSource(), gain=ctx.createGain()
    source.buffer=scanBuffer
    source.connect(gain).connect(master)
    scanVoice={source,gain}
    source.onended=()=>{
      if(scanVoice?.source===source)scanVoice=undefined
      source.disconnect()
      gain.disconnect()
    }
    if(release){
      gain.gain.value=.32
      source.start(0,scanOut)
      return
    }
    source.loop=true
    source.loopStart=scanLoopStart
    source.loopEnd=scanLoopEnd
    // A slow decode or unmute joins the current hold without replaying the hit.
    const elapsed=(performance.now()-scanStarted!)/1000
    const offset=elapsed<scanLoopEnd ? elapsed :
      scanLoopStart+(elapsed-scanLoopStart)%(scanLoopEnd-scanLoopStart)
    gain.gain.value=0
    gain.gain.setTargetAtTime(.32,ctx.currentTime,.008)
    source.start(0,offset)
  }

  function scan(held:boolean,release=true){
    if(held===(scanStarted!==undefined))return
    scanStarted=held ? performance.now() : undefined
    // Keep the existing camera mix intact under the scan and ease it back
    // as colour returns, even if the scan clip hasn't decoded yet.
    if(context && wind)wind.gain.setTargetAtTime(held ? scanWind : 1,context.currentTime,held ? .12 : .17)
    const wasPlaying=!!scanVoice
    fadeScan()
    if(held)playScan()
    else if(release && wasPlaying)playScan(true)
  }

  async function load(ctx:AudioContext,layer:Layer,output:AudioNode){
    const response=await fetch("/axis/audio/"+layer+".mp3",{signal})
    if(!response.ok)return
    const buffer=await ctx.decodeAudioData(await response.arrayBuffer())
    if(signal.aborted)return
    if(layer==="foley"){effects=buffer;return}
    if(layer==="scan"){scanBuffer=buffer;playScan();return}
    if(layer==="labels"){labelBuffer=buffer;return}
    windLoop(buffer)
    const source=ctx.createBufferSource()
    source.buffer=buffer
    source.loop=true
    source.loopStart=1
    // The first decoded sample can arrive after the master fade has
    // finished, especially when the winter geometry loads concurrently.
    const fade=ctx.createGain()
    fade.gain.value=0
    fade.gain.setTargetAtTime(1,ctx.currentTime,.055)
    source.connect(fade).connect(output)
    source.start(0,1)
  }

  function init(){
    if(context || !window.AudioContext)return
    const ctx=new AudioContext()
    context=ctx
    master=ctx.createGain()
    master.gain.value=0
    master.connect(ctx.destination)
    bed=ctx.createGain()
    bed.gain.value=.17
    air=ctx.createGain()
    air.gain.value=0
    wind=ctx.createGain()
    wind.gain.value=scanStarted===undefined ? 1 : scanWind
    wind.connect(master)
    bed.connect(wind)
    pan=ctx.createStereoPanner()
    air.connect(pan).connect(wind)
    // Fetch independently so a missing clip can't take away the other sounds.
    void Promise.allSettled([
      load(ctx,"foley",master),load(ctx,"air",air),load(ctx,"valley",bed),
      load(ctx,"scan",master),load(ctx,"labels",master)
    ])
  }

  function sync(){
    if(!context && enabled()){
      try{init()}catch{/* Winter remains interactive without Web Audio. */}
    }
    const ctx=context
    if(!ctx || !master || signal.aborted)return
    clearTimeout(sleep)
    if(audible()){
      if(ctx.state!=="running")void ctx.resume().catch(()=>{})
      master.gain.setTargetAtTime(1,ctx.currentTime,.095)
      playScan()
    }else{
      fadeScan()
      // Stop queued one-shots so a latch can't replay after unmuting.
      const fade=document.hidden ? .008 : .055
      master.gain.setTargetAtTime(0,ctx.currentTime,fade)
      for(const source of live)source.stop(ctx.currentTime+fade*3)
      live.clear()
      sleep=window.setTimeout(()=>{
        if(!audible() && ctx.state==="running")void ctx.suspend().catch(()=>{})
      },fade*6000)
    }
  }
  function enable(value:boolean){
    winter=value
    sync()
  }
  function mute(value:boolean){
    muted=value
    try{sessionStorage.setItem(preference,value?"1":"0")}catch{/* Private browsing. */}
    sync()
  }

  function play(cue:Cue,x=0,rate=1){
    const ctx=context
    if(!ctx || !master || !effects || !audible() || ctx.state!=="running")return
    const [offset,duration,level]=cues[cue]
    const source=ctx.createBufferSource()
    source.buffer=effects
    source.playbackRate.value=rate
    const gain=ctx.createGain(),position=ctx.createStereoPanner()
    gain.gain.value=level
    position.pan.value=Math.max(-.72,Math.min(.72,x))
    source.connect(gain).connect(position).connect(master)
    live.add(source)
    source.onended=()=>{live.delete(source);source.disconnect();gain.disconnect();position.disconnect()}
    source.start(0,offset,duration)
  }

  // Measure local speed from the original Blender path. Returning plays
  // the same path faster. Hold the envelope between 24 fps movie frames.
  function flight(path:number[][],frame:number,approaching:boolean,left:boolean){
    if(frame===lastFrame)return
    lastFrame=frame
    lastChange=performance.now()
    const a=path[Math.max(frame-3,0)],b=path[Math.min(path.length-1,frame+3)]
    const speedAtFrame=Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])/12
    speed=frame===0 || frame===path.length-1?0:Math.min(1,speedAtFrame*(approaching?1:1.28))
    shelter=frame/(path.length-1)
    side=(left?-1:1)*(approaching?1:-1)
  }
  function mix(season:number,immersion:number){
    if(!air || !bed || !pan || !context || !audible())return
    const moving=performance.now()-lastChange<170?speed:0
    const breeze=(.155+.06*immersion)*(1-.49*shelter)
    // Force an exact zero at the end so sin(pi) rounding cannot keep
    // scheduling AudioParam changes on every stationary frame.
    const pullback=season===1 ? 0 : Math.sin(Math.PI*season)
    const zoom=immersion===1 ? 0 : Math.sin(Math.PI*immersion)
    const rush=Math.max(.28*pullback,.22*zoom,.39*Math.pow(moving,.74))
    const now=context.currentTime
    if(Math.abs(lastWind-breeze)>.002){
      bed.gain.setTargetAtTime(breeze,now,.22)
      lastWind=breeze
    }
    if(Math.abs(lastAir-rush)>.002 || (rush===0 && lastAir>0)){
      air.gain.setTargetAtTime(rush,now,.105)
      pan.pan.setTargetAtTime(side*moving*.25,now,.16)
      lastAir=rush
    }
  }

  // Returning to a visible tab must never unmute the embedded preview.
  const observer=new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting
    sync()
  })
  observer.observe(stage)
  // Mobile fullscreen is revealed after a fade. Unlock audio on the tap
  // while the master is still silent, then let immersionchange raise it.
  stage.addEventListener("sceneopening",()=>{
    if(!winter || muted)return
    try{
      init()
      if(context?.state==="suspended")void context.resume().catch(()=>{})
    }catch{/* Winter remains interactive without Web Audio. */}
  },{signal})
  stage.addEventListener("immersionchange",sync,{signal})
  document.addEventListener("visibilitychange",sync,{signal})
  stage.addEventListener("pointerup",()=>{
    if(context && context.state!=="running" && audible())sync()
  },{signal,capture:true})
  function dispose(){
    events.abort()
    observer.disconnect()
    clearTimeout(sleep)
    if(context)void context.close().catch(()=>{})
  }
  return {enable,mute,play,scan,revealLabels,flight,mix,dispose}
}
