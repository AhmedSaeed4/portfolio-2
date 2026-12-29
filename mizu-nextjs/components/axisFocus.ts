import type { WinterAudio } from "./axisAudio"

// Integrate a smooth velocity ramp at both ends. Keeping a linear middle
// preserves the speed of the wave across the valley.
function scanPhase(t:number) {
  const edge=.14
  const u=Math.min(t,1-t)
  const x=u/edge
  const distance=u<edge ? edge*x*x*x*(1-.5*x) : u-.5*edge
  const phase=distance/(1-edge)
  return t<.5 ? phase : 1-phase
}

// A separate clock keeps the UI and camera responsive when the valley is still.
export function createFocus(stage:HTMLElement, canvas:HTMLCanvasElement, houses:HTMLButtonElement[],
  spin:()=>void, grabbed:()=>boolean, signal:AbortSignal,
  audio:Pick<WinterAudio,"scan"|"revealLabels">) {
  const ui=stage.querySelector<HTMLElement>("[data-focus-ui]")!
  const hold=ui.querySelector<HTMLButtonElement>("[data-scan-toggle]")!
  const status=ui.querySelector<HTMLElement>("[data-scan-status]")!
  const pins=Array.from(ui.querySelectorAll<HTMLElement>("[data-pin]"))
  const labels=Array.from(ui.querySelectorAll<HTMLButtonElement>("[data-subject]"))
  // The callouts and audio start from the same reveal, even on a slow scan.
  // Keep the visual timing independent of mute and audio decoding.
  const cueLeadMs=70
  ui.style.setProperty("--cue",cueLeadMs+"ms")
  const options={signal}
  const scan={value:0}, kick={value:0}, recoil={value:0}, selected={value:-1}
  let open=false, progress=0, pointer:number|undefined
  let releaseFrom=0, releaseTime=0
  const heldKeys=new Set<string>()
  const available=()=>stage.matches("[data-immersed][data-valley]:not([data-moving])") &&
    !stage.querySelector("[data-visit]") && !grabbed()
  function choose(index:number) {
    if (!open || selected.value===index) return
    selected.value=index
    ui.dataset.scan=String(index)
    pins.forEach((pin,i)=>pin.toggleAttribute("data-selected",index===i))
    status.textContent=labels[index].getAttribute("aria-label")
  }
  function close(release=true) {
    if(!open)return
    open=false
    releaseFrom=release ? progress : 0
    releaseTime=0
    audio.scan(false,release)
    heldKeys.clear()
    const id=pointer
    pointer=undefined
    if(id!==undefined && hold.hasPointerCapture(id))hold.releasePointerCapture(id)
    hold.setAttribute("aria-pressed","false")
    delete ui.dataset.scan
    delete ui.dataset.revealed
    status.textContent=""
    if(ui.contains(document.activeElement))canvas.focus({preventScroll:true})
  }
  function start() {
    if(open)return
    open=true
    audio.scan(true)
    hold.setAttribute("aria-pressed","true")
    selected.value=-1
    choose(0)
  }
  function activate(index:number) {
    if(!open || !available())return
    if(index<2)houses[index].click()
    else {
      close()
      spin()
    }
  }
  // Capture the initiating pointer so a release outside the button always
  // ends the hold. A slide to a label works with one finger or one mouse.
  const labelAt=(e:PointerEvent)=>{
    if(!ui.hasAttribute("data-revealed"))return -1
    const button=document.elementFromPoint(e.clientX,e.clientY)?.closest("[data-subject]")
    return labels.findIndex(label=>label===button)
  }
  hold.addEventListener("pointerdown",e=>{
    if(!e.isPrimary || e.button!==0 || pointer!==undefined || !available())return
    e.preventDefault()
    hold.setPointerCapture(e.pointerId)
    pointer=e.pointerId
    start()
  },options)
  hold.addEventListener("pointermove",e=>{
    if(e.pointerId!==pointer)return
    const index=labelAt(e)
    if(index>=0)choose(index)
  },options)
  function releasePointer(e:PointerEvent) {
    if(e.pointerId!==pointer)return
    pointer=undefined
    const index=e.type==="pointerup" ? labelAt(e) : -1
    if(index>=0)activate(index)
    if(!heldKeys.size)close(e.type==="pointerup")
  }
  for(const event of ["pointerup","pointercancel","lostpointercapture"] as const)
    hold.addEventListener(event,releasePointer,options)
  hold.addEventListener("contextmenu",e=>e.preventDefault(),options)
  labels.forEach((button,i)=>{
    button.addEventListener("click",()=>activate(i),options)
    button.addEventListener("focus",()=>choose(i),options)
    for(const target of [button,houses[i]]) {
      target?.addEventListener("pointerenter",e=>{if(e.pointerType==="mouse")choose(i)},options)
    }
  })
  document.addEventListener("keydown",e=>{
    if(e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.isComposing)return
    if(e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches("input,textarea,select")))return
    const key=e.key.toLowerCase()
    const holding=key==="q" || (e.target===hold && (key===" " || key==="enter"))
    if(!holding && !(open && (key==="w" || key==="e")))return
    if(!available())return
    e.preventDefault()
    if(holding){
      heldKeys.add(e.code || key)
      start()
    }else if(key==="w")choose((selected.value+1)%pins.length)
    else activate(selected.value)
  },options)
  document.addEventListener("keyup",e=>{
    if(heldKeys.delete(e.code || e.key.toLowerCase()) && !heldKeys.size && pointer===undefined)close()
  },{signal,capture:true})
  const cancel=()=>close(false)
  window.addEventListener("blur",cancel,options)
  document.addEventListener("visibilitychange",()=>{if(document.hidden)cancel()},options)
  stage.addEventListener("immersionchange",()=>{if(!stage.hasAttribute("data-immersed"))cancel()},options)
  signal.addEventListener("abort",cancel,{once:true})
  function update(dt:number) {
    if(!open && progress===0)return 1
    if(open){
      progress=Math.min(1,progress+dt/1.16)
      recoil.value*=Math.exp(-dt*28)
      if(recoil.value<.001)recoil.value=0
      const u=Math.min(1,progress/.066,Math.max(0,(.20-progress)/.134))
      kick.value=u*u*(3-2*u)
    }else{
      kick.value*=Math.exp(-dt*32)
      if(releaseFrom>0){
        // Follow the low hit into the rising sweep, then coast to rest.
        // A partial scan only travels back through the depth it covered.
        releaseTime+=dt
        const t=Math.min(1,releaseTime/(.56*Math.sqrt(releaseFrom)))
        progress=releaseFrom*(1-t*t*(2-t))
        const pulse=Math.min(t/.23,Math.max(0,(.72-t)/.49))
        recoil.value=scanPhase(releaseFrom)*pulse*pulse*(3-2*pulse)
      }else{
        progress=Math.max(0,progress-dt/.76)
        recoil.value=0
      }
    }
    scan.value=scanPhase(progress)
    if(open && scan.value>=.685 && !ui.hasAttribute("data-revealed")){
      ui.dataset.revealed=""
      audio.revealLabels(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : cueLeadMs/1000)
    }
    if(!progress){
      kick.value=0
      selected.value=-1
    }
    // Settle the world early. The pulse keeps travelling once time is frozen.
    const t=Math.min(1,scan.value/.23)
    return 1-t*t*(3-2*t)
  }
  function position(i:number,x:number,y:number) {
    if(!open)return
    pins[i].style.transform="translate("+Math.round(x)+"px,"+Math.round(y)+"px)"
  }
  return {scan,kick,recoil,selected,update,position,depart:close,choose,get active(){return open}}
}
