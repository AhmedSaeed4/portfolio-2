// Local coordinates in the rotating enclosure. Blender's bead radius is 0.121.
const diameter = .242
const width = 30
const layer = width * width
const rows = [-layer, 0, layer].flatMap(z => [z-width,z,z+width])

export function createBeads(positions: Float32Array) {
  const previous = positions.slice()
  const heads = new Int32Array(layer * 14)
  const next = new Int32Array(positions.length)
  const limit = .879
  function constrain(i: number) {
    const x = positions[i], y = positions[i+1]
    const horizontal = Math.abs(x) > Math.abs(y)
    const long = horizontal ? i : i+1
    const short = horizontal ? i+1 : i
    // Rounded inside corners where the two arms meet.
    const inset = Math.max(0, 1.21 - Math.abs(positions[long]))
    const edge = limit + .33 - Math.sqrt(Math.max(0,.33**2-inset**2))
    positions[long] = Math.max(-2.879, Math.min(2.879, positions[long]))
    positions[short] = Math.max(-edge, Math.min(edge, positions[short]))
    positions[i+2] = Math.max(-limit, Math.min(limit, positions[i+2]))
  }
  return function step(angle: number, dt: number) {
    const gx = -Math.sin(angle)*32*dt*dt
    const gy = -Math.cos(angle)*32*dt*dt
    for (let i=0;i<positions.length;i++) {
      const p = positions[i]
      positions[i] += (p-previous[i])*.983 + (i%3===0 ? gx : i%3===1 ? gy : 0)
      previous[i] = p
    }
    // Rebuild a spatial grid each solver pass to avoid all-pairs collisions.
    for(let pass=0; pass<3; pass++) {
      heads.fill(-1)
      for(let i=0; i<positions.length; i+=3) {
        constrain(i)
        const cell = Math.floor(positions[i]*4+15) + width*Math.floor(positions[i+1]*4+15)
          + layer*Math.floor(positions[i+2]*4+7)
        // Visit the same 27 neighbours in the same order, three at a
        // time per row. Collision order matters for the packed beads.
        for(let row=0;row<rows.length;row++) {
          const mid=cell+rows[row]
          for(let c=mid-1;c<=mid+1;c++) {
            for(let j=heads[c]; j>=0; j=next[j]) {
              const x=positions[i]-positions[j], y=positions[i+1]-positions[j+1], z=positions[i+2]-positions[j+2]
              const d=x*x+y*y+z*z
              if(d>=diameter*diameter || !d) continue
              const k=.5*(diameter/Math.sqrt(d)-1)
              positions[i]+=x*k; positions[i+1]+=y*k; positions[i+2]+=z*k
              positions[j]-=x*k; positions[j+1]-=y*k; positions[j+2]-=z*k
            }
          }
        }
        next[i]=heads[cell]
        heads[cell]=i
      }
    }
    for(let i=0;i<positions.length;i+=3) constrain(i)
  }
}
