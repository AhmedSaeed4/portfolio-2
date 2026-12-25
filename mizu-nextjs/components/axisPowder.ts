import * as T from "three"

// World units match the winter Blender scene. A grain represents a small
// aggregate of flakes. It keeps its position and momentum across impacts.
const gravity = 9.81 / .392
const step = 1 / 120
const { abs, sin, cos, sqrt } = Math
const { clamp, smoothstep } = T.MathUtils

function powderMaterial() {
  return new T.ShaderMaterial({
    vertexShader: `
      varying vec3 surface;
      varying float shade;
      void main(){
        vec3 scale = vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        surface=mat3(instanceMatrix)*(normal/max(scale*scale,vec3(.000001)));
        shade=1.-smoothstep(-11.7,-8.5,instanceMatrix[3].y);
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 surface;
      varying float shade;
      void main(){
        vec3 n=normalize(surface);
        float sky=smoothstep(-.8,1.,dot(n,normalize(vec3(-.26,.94,.30))));
        vec3 light=mix(vec3(.48,.56,.67),vec3(.705,.775,.875),sky);
        light+=vec3(.045,.024,.01)*max(0.,-n.x);
        vec3 bank=mix(vec3(.29,.362,.47),vec3(.368,.455,.58),sky);
        gl_FragColor=vec4(mix(light,bank,shade),1.);
      }`,
  })
}

function grain() {
  return {
    p:new T.Vector3(), v:new T.Vector3(), radius:0, inverseMass:0,
    surface:new T.Vector3(), friction:0, age:0, displaced:false, touched:false, settled:false,
  }
}
type Grain = ReturnType<typeof grain>

// Coulomb impulse in the contact frame. Static friction can only cancel
// motion when the normal load supports it. Sliding friction is weaker.
function impulse(relative:T.Vector3, normal:T.Vector3, friction:number, bond:number) {
  const vn = relative.dot(normal)
  if (vn >= bond) return false
  relative.addScaledVector(normal,-vn)
  const tangent = relative.length()
  const grip = (bond-vn)*friction
  const fraction = tangent <= grip ? 1 : .81*grip/tangent
  relative.multiplyScalar(-fraction).addScaledVector(normal,-vn)
  return true
}

export function createPowder(shell:T.BufferGeometry, random=Math.random, mobile=false) {
  const mesh=new T.Group()
  mesh.visible=false
  shell.computeBoundingBox()
  const tip=shell.boundingBox!.max.y
  const half=shell.boundingBox!.max.z
  const capacity=mobile ? 1550 : 2800
  const pieces=Array.from({length:capacity},grain)
  const rough=new T.IcosahedronGeometry(1,0)
  const vertices=rough.getAttribute("position")
  for(let i=0;i<vertices.count;i++){
    const x=vertices.getX(i),y=vertices.getY(i),z=vertices.getZ(i)
    const r=1+.13*sin(x*13+y*4)*cos(z*7-y*9)+.08*sin(z*12+x*3)
    vertices.setXYZ(i,x*r,y*r,z*r)
  }
  rough.computeVertexNormals()
  const debris=new T.InstancedMesh(rough,powderMaterial(),capacity)
  debris.instanceMatrix.setUsage(T.DynamicDrawUsage)
  debris.frustumCulled=false
  mesh.add(debris)
  const matrix=new T.Matrix4(), scale=new T.Vector3()
  const orientation=new T.Quaternion(), up=new T.Vector3(0,1,0)
  const center=new T.Vector3()
  const deposits=new Float32Array(129*129)
  let heights:Int16Array | undefined
  let cursor=0, used=0, snowfall=0, windTime=0

  // Bilinear contact against the Blender snowbank and local compaction.
  function ground(x:number,z:number) {
    const u=clamp(64+x/.1875,0,127.999)
    const v=clamp(64+z/.1875,0,127.999)
    const a=Math.floor(u), b=Math.floor(v), k=b*129+a
    const near=deposits[k]+(deposits[k+1]-deposits[k])*(u-a)
    const far=deposits[k+129]+(deposits[k+130]-deposits[k+129])*(u-a)
    const pile=near+(far-near)*(v-b)
    if (!heights) return -12+pile
    const row=heights[k]+(heights[k+1]-heights[k])*(u-a)
    const next=heights[k+129]+(heights[k+130]-heights[k+129])*(u-a)
    return (row+(next-row)*(v-b))*.001+pile
  }

  const pivot=new T.Vector3(), prevPivot=new T.Vector3()
  const angles=new T.Euler(), lastRotation=new T.Euler()
  const rotor=new T.Matrix4(), previous=new T.Matrix4(), inverse=new T.Matrix4()
  const local=new T.Vector3(), normal=new T.Vector3(), relative=new T.Vector3()
  const contact=new T.Vector3(), oldContact=new T.Vector3()

  function emit() {
    // Compressed snow remains in the height field when its slot is reused.
    let i=cursor
    while(i<used && !pieces[i].settled && pieces[i].radius) {
      i=(i+1)%capacity
      if(i===cursor) return
    }
    used=Math.max(used,i+1)
    cursor=(i+1)%capacity
    const f=pieces[i]
    // Advect uneven pockets of snowfall across the entire rotor. The
    // source is in world space and independent of the arm orientation.
    const x=(random()-.5)*7.7
    const drift=.61*sin(x*1.04-windTime*.32)+.1*sin(x*2.1-windTime*.75)
    f.p.set(pivot.x+x+drift,4.1+random()*2.5,(random()-.5)*2.6)
    f.v.set(random()*.44-.16,-2.3-random()*1.5,random()*.3-.15)
    f.radius=(.022+.017*random())*(mobile ? 1.15 : 1)
    f.inverseMass=(.03/f.radius)**3
    f.friction=.32+.21*random()
    f.age=0
    f.touched=f.settled=false
  }

  // Rounded extruded cross in the moving frame. A smooth union at the
  // inner elbows gives grains a continuous normal between adjacent arms.
  function glass(f:Grain,dt:number,correctDrift=true) {
    const {p,v,radius}=f
    local.copy(p).applyMatrix4(inverse)
    const x=abs(local.x),y=abs(local.y),z=abs(local.z)
    if(z>half+radius || Math.max(x,y)>tip+radius || Math.min(x,y)>half+.2) return
    const bevel=.30
    const dx=x-(tip-bevel),dy=y-(tip-bevel)
    const sx=x-(half-bevel),sy=y-(half-bevel),sz=z-(half-bevel)
    const ax=Math.max(dx,0),ay=Math.max(sy,0),az=Math.max(sz,0)
    const bx=Math.max(sx,0),by=Math.max(dy,0)
    const la=sqrt(ax*ax+ay*ay+az*az),lb=sqrt(bx*bx+by*by+az*az)
    const da=la+Math.min(0,Math.max(dx,sy,sz))-bevel
    const db=lb+Math.min(0,Math.max(sx,dy,sz))-bevel
    // Blend only the concave corner, never the shared front or back.
    const blend=.35*smoothstep(Math.min(x,y),.8,1.09)*(1-smoothstep(z,.78,1.08))
    const w=blend>0 ? clamp(.5+.5*(db-da)/blend,0,1) : da<db ? 1 : 0
    const distance=da*w+db*(1-w)-blend*w*(1-w)
    if(distance>radius+.00001) return
    const a=w/Math.max(la,1e-8),b=(1-w)/Math.max(lb,1e-8)
    normal.set(Math.sign(local.x)*(a*ax+b*bx),Math.sign(local.y)*(a*ay+b*by),Math.sign(local.z)*(a+b)*az)
    normal.normalize()
    contact.copy(local).addScaledVector(normal,-distance)
    oldContact.copy(contact).addScaledVector(normal,radius).applyMatrix4(previous)
    contact.applyMatrix4(rotor)
    normal.transformDirection(rotor)
    p.copy(contact).addScaledVector(normal,radius)
    relative.subVectors(oldContact,p).divideScalar(dt).add(v)
    // Local surface roughness stays on the glass through a turn.
    const grip=f.friction*(1+.21*sin(local.x*3+local.z*4)*cos(local.y*4-local.z))
    const approach=-relative.dot(normal)
    if(impulse(relative,normal,grip,0)) {
      // Integration already moved the grain downhill. Cancel the part of
      // that displacement resisted by friction after the instant of impact.
      if(correctDrift && approach>1e-8) {
        const duration=clamp((radius-distance)/approach,0,dt)
        p.addScaledVector(relative,duration).addScaledVector(normal,-approach*duration)
      }
      v.add(relative)
    }
    f.surface.copy(normal)
    f.touched=true
  }

  // Spatial grid around the glass. A cell is wider than twice the largest
  // interaction diameter, so only the nearer half of each axis is searched.
  const heads=new Int32Array(44*44*20)
  const next=new Int32Array(capacity)
  const links=new Int32Array(capacity)
  const range=.098
  function neighbours(i:number,dt:number) {
    const f=pieces[i], {p,v}=f
    const x=p.x*5+22, y=p.y*5+22, z=p.z*5+10
    const ix=Math.floor(x),iy=Math.floor(y),iz=Math.floor(z)
    if(ix<1 || ix>42 || iy<1 || iy>42 || iz<1 || iz>18) return
    const center=ix+44*iy+1936*iz
    const dx=x-ix<.5 ? -1 : 1,dy=y-iy<.5 ? -44 : 44,dz=z-iz<.5 ? -1936 : 1936
    for(let n=0;n<8;n++) {
      const k=center+(n&1 ? dx:0)+(n&2 ? dy:0)+(n&4 ? dz:0)
      for(let j=heads[k]-1;j>=0;j=next[j]) {
        const g=pieces[j]
        const sq=normal.subVectors(p,g.p).lengthSq()
        if(sq>=range*range || sq<1e-14) continue
        const distance=sqrt(sq), gap=distance-f.radius-g.radius
        if(gap>.005 || (gap>0 && !(f.touched && g.touched))) continue
        normal.divideScalar(distance)
        const share=f.inverseMass/(f.inverseMass+g.inverseMass)
        if(gap<0) {
          f.displaced=g.displaced=true
          p.addScaledVector(normal,-gap*share)
          g.p.addScaledVector(normal,gap*(1-share))
        }
        // Weak cohesion between touching snow grains only. A disturbance
        // can break the contact or propagate through the pile.
        relative.subVectors(v,g.v)
        const bond=f.touched && g.touched ? dt*gravity*.16*(1-smoothstep(gap,0,.005)) : 0
        if(impulse(relative,normal,.54,bond)) {
          v.addScaledVector(relative,share)
          g.v.addScaledVector(relative,share-1)
        }
        if(f.touched || g.touched) f.touched=g.touched=true
      }
    }
    links[i]=center
    next[i]=heads[center]-1
    heads[center]=i+1
  }

  function advance(dt:number,winter:number) {
    windTime+=dt
    snowfall+=dt*winter*(mobile ? 51 : 91)
    while(snowfall>=1) {
      snowfall--
      emit()
    }
    const wind=.18+.26*sin(windTime*.93)
    for(let i=0;i<used;i++) {
      const f=pieces[i]
      if(f.settled || !f.radius) continue
      const {p,v}=f
      f.age+=dt
      f.surface.set(0,0,0)
      // Loose aggregates have less drag per unit mass than fresh flakes.
      const drag=(f.touched ? 2.8 : 7.5)*(.03/f.radius)
      v.x+=(wind+.19*sin(p.z*3+p.y*.8+windTime*1.6)-v.x)*dt*drag
      v.y=(v.y-gravity*dt)*(1-drag*dt)
      v.z+=(.15*cos(windTime+p.x)-v.z)*dt*drag
      p.addScaledVector(v,dt)
      if(p.y>4 || p.y< -4) {
        if(p.y> -8) continue
        const floor=ground(p.x,p.z)
        if(p.y-f.radius>floor) continue
        if(!f.touched) { f.radius=0; continue }
        const u=clamp(Math.round(64+p.x/.1875),1,127)
        const w=clamp(Math.round(64+p.z/.1875),1,127)
        const k=w*129+u
        const volume=4*Math.PI*f.radius**3/3
        deposits[k]+=volume*.52/(.1875**2)*(1-clamp(deposits[k]/.24,0,1))
        f.settled=true
        p.y=floor+f.radius*.08
        v.set(0,0,0)
        continue
      }
      glass(f,dt)
      neighbours(i,dt)
    }
    for(let i=0;i<used;i++) {
      if(!links[i]) continue
      heads[links[i]]=links[i]=0
      // Neighbours can press a grain back into the glass.
      if(pieces[i].displaced) {
        glass(pieces[i],dt,false)
        pieces[i].displaced=false
      }
    }
  }

  function update(body:T.Mesh,winter:number,dt:number) {
    if(winter<=0) {
      if(mesh.visible) {
        for(const f of pieces) f.radius=0
        deposits.fill(0)
        used=cursor=snowfall=windTime=debris.count=0
        mesh.visible=false
      }
      return
    }
    if(!mesh.visible) {
      lastRotation.copy(body.rotation)
      prevPivot.copy(body.position)
      rotor.makeRotationFromEuler(lastRotation).setPosition(prevPivot)
      mesh.visible=true
    }
    const rotation=body.rotation
    const delta=rotation.z-lastRotation.z
    const steps=Math.max(Math.ceil(dt/step),Math.ceil(abs(delta)/.035))
    if(dt>0) {
      for(let i=1;i<=steps;i++) {
        const t=i/steps
        previous.copy(rotor)
        pivot.lerpVectors(prevPivot,body.position,t)
        angles.set(T.MathUtils.lerp(lastRotation.x,rotation.x,t),
          T.MathUtils.lerp(lastRotation.y,rotation.y,t),lastRotation.z+delta*t)
        rotor.makeRotationFromEuler(angles).setPosition(pivot)
        inverse.copy(rotor).invert()
        advance(dt/steps,winter)
      }
      lastRotation.copy(rotation)
      prevPivot.copy(body.position)
    }
    let count=0
    for(let i=0;i<used;i++) {
      const f=pieces[i]
      if(!f.radius) continue
      const {p,radius,settled}=f
      // Reproject through the Blender lens near the snowbank.
      const ratio=1+(44.35854/(44.35854-.392*p.z)-1)*(1-smoothstep(p.y,-9,-3.7))
      const r=radius*ratio*winter
      center.set(p.x*ratio,(p.y-.82/.392)*ratio+.82/.392,Math.max(-2,p.z))
      if(!settled && f.surface.lengthSq()>.5) {
        // Spread soft powder into a thin irregular patch, aligned with
        // the actual contact plane even while the rotor is moving.
        orientation.setFromUnitVectors(up,f.surface)
        scale.set(1.65*r,.64*r,1.49*r)
        center.addScaledVector(f.surface,-.46*r)
        matrix.compose(center,orientation,scale)
      } else {
        const loose=f.touched ? .68 : .08+.54*smoothstep(f.age,0,.45)
        if(settled) scale.set(1.65*r,.44*r,1.5*r)
        else scale.setScalar(loose*r)
        matrix.makeScale(scale.x,scale.y,scale.z).setPosition(center)
      }
      debris.setMatrixAt(count++,matrix)
    }
    debris.count=count
    debris.instanceMatrix.needsUpdate=true
  }

  return {
    mesh,update,
    setTerrain(grid:Int16Array){ heights=grid },
    dispose(){
      rough.dispose()
      debris.material.dispose()
      debris.dispose()
    },
  }
}
