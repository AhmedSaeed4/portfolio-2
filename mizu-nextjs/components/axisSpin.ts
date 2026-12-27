// Only manual movement in a single grab contributes. Use a rolling time
// window so a slow turn, a long hold or an oscillating hand cannot charge it.
export function createSpinGesture(){
  const samples:{time:number, angle:number, x:number, y:number}[]=[]
  let turn=0, touch=false
  function begin(time:number,x:number,y:number,onTouch=false){
    turn=0
    touch=onTouch
    samples.length=0
    samples.push({time,angle:0,x,y})
  }
  function move(time:number,x:number,y:number,delta:number){
    turn+=delta
    samples.push({time,angle:turn,x,y})
    while(samples[0].time<time-190)samples.shift()
    const first=samples[0]
    const arc=turn-first.angle
    // A few pixels across the centre can produce a very large angular
    // delta. Require real pointer displacement as well as a quick turn.
    const distance=Math.hypot(x-first.x,y-first.y)
    return Math.sign(arc)*Math.min(1,Math.abs(arc)/(touch ? .48 : .68),distance/(touch ? 36 : 44))
  }
  return {begin,move}
}
