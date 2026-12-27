import * as T from "three"

// The texture is evaluated on the moving glass. Only the amount of frost
// changes with exposure, so the crystal pattern never swims as the arms turn.
export const iceNoise = `
  float hashIce(vec2 p) {
    vec3 h = fract(p.xyx * vec3(.1031,.1030,.0973));
    h += dot(h, h.yzx + 33.33);
    return fract((h.x + h.y)*h.z);
  }
  float grain(vec2 p) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    f = f*f*(3.-2.*f);
    return mix(mix(hashIce(cell), hashIce(cell+vec2(1,0)), f.x),
               mix(hashIce(cell+vec2(0,1)), hashIce(cell+vec2(1)), f.x), f.y);
  }
`
export const frostShader = `
  uniform float chill;
  ${iceNoise}
  float rime(vec3 p, float rim) {
    vec2 pos = abs(p.xy);
    float edge = min(3.1-max(pos.x,pos.y),1.1-min(pos.x,pos.y));
    vec2 st = p.xy + vec2(.62,-.53)*(p.z-1.1);
    mat2 turn = mat2(.8,.6,-.6,.8);
    float cloud = grain(st*1.7);
    vec2 uv = turn * st * 4.7 + cloud*1.75;
    float patches = .57*cloud+.28*grain(uv)+.15*grain(turn*uv*2.6);
    float lip = 1.-smoothstep(.02,.48,edge+.49*(patches-.5));
    float veins = abs(grain(turn*uv*vec2(1.6,4.2))-.5);
    float dust = grain(st*18.);
    float crystal = smoothstep(.24,.47,veins)*.19 + (dust-.5)*.29;
    float front = .56*lip + .82*patches + .16*rim;
    float frozen = smoothstep(.92-.5*chill,1.39-.5*chill,front+crystal);
    return .79 * chill * (.042+.11*patches+frozen*(.19+.21*dust)) * (1.-.39*rim);
  }
`

// Track signed angular speed briefly so a single pixel of jitter or a
// direction toggle can't clear the glass. A flick can finish between frames.
export function createFrost() {
  const chill={value:0}
  let velocity=0, clearing=0, thawed=false
  function update(dt:number, winter:number, rotation:number) {
    if(winter<=0) {
      chill.value=velocity=clearing=0
      thawed=false
      return
    }
    if(dt<=0) return
    velocity+=(rotation/dt-velocity)*(1-Math.exp(-dt/.09))
    if(Math.abs(velocity)>3.2) {
      clearing=.55
      thawed=true
    }
    if(clearing>0) {
      chill.value*=Math.exp(-dt*14)
      clearing=Math.max(0,clearing-dt)
    } else {
      const rate=thawed ? .26 : .68
      chill.value+=(winter-chill.value)*(1-Math.exp(-dt*rate))
    }
  }
  return {chill,update}
}

// Four independent packets share a draw. Two pass near the sculpture and
// the others skim different parts of the valley. Reposition only at zero
// opacity, including when a frame straddles the end of a gust.
export function createSpindrift(time:T.IUniform<number>, winter:T.IUniform<number>, mobile:boolean) {
  const count=mobile ? 680 : 1400
  const packets=Array.from({length:4},()=>new T.Vector4())
  const paths=Array.from({length:4},()=>new T.Vector4())
  function update() {
    for(let i=0;i<packets.length;i++) {
      const packet=packets[i]
      if(time.value<packet.x+packet.y) continue
      const near=i<2
      const initial=packet.y===0
      const duration=3.2+Math.random()*2.1
      const delay=initial ? i*.83-.9 : .8+Math.random()*4.2
      const offset=near ? Math.random()*6-3 : Math.random()*49-43
      const height=near ? Math.random()*7-3.5 : Math.random()*17-9
      packet.set(time.value+delay,duration,offset,height)
      paths[i].set(4.1+Math.random()*2.7,Math.random()*.38-.19,
        Math.random()*6.28,(near ? .8 : .38)*(.76+Math.random()*.44))
    }
  }
  const geometry=new T.BufferGeometry()
  const seeds=new Float32Array(count*3)
  for(let i=0;i<seeds.length;i++) seeds[i]=Math.random()
  geometry.setAttribute("position",new T.BufferAttribute(seeds,3))
  const material=new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms:{time,winter,packets:{value:packets},paths:{value:paths},pixels:{value:1}},
    vertexShader:`
      uniform float time, pixels, winter;
      uniform vec4 packets[4], paths[4];
      varying float opacity, mist;
      varying vec2 trail;

      vec3 flow(float t,vec4 packet,vec4 path,out float intensity) {
        float layer = position.z * 2. - 1.;
        float phase = position.y * 6.283185;
        float age = (t-packet.x)/packet.y;
        float seed = path.z;
        float along = (fract(position.x*4.)-.5)*13.;
        float x = packet.z + (age-.5)*packet.y*(path.x+.78*layer) + along;
        float bend = sin(.55*x-1.24*t+layer*1.3+seed);
        float swirl = sin(1.04*x-2.7*t+phase*.23+layer*3.+seed);
        float y = packet.w + (x-packet.z)*path.y + 1.25*layer + .78*bend+.32*swirl;
        y += (.6+.7*age)*cos(phase) + .15*sin(phase*23.+t);
        float z = 4.*layer + .28*sin(phase+1.4*t);
        float deflect = exp(-.094*x*x-.055*y*y);
        float side = layer<0. ? -1. : 1.;
        z = mix(z,side*(2.25+abs(z)*.65),deflect);
        y += deflect*(.85*tanh(y)+.33*swirl);
        float wake = smoothstep(0.,3.,x)*exp(-.034*x*x-.05*y*y);
        y += wake*.75*cos(t*2.34-layer*4.-x*.83);
        float envelope = smoothstep(0.,.31,age)*(1.-smoothstep(.62,1.,age));
        intensity = path.w*envelope*(.67+.33*bend)*(1.-smoothstep(3.,6.5,abs(along)));
        return vec3(x,y,z);
      }
      void main() {
        int id = int(position.x*4.);
        vec4 packet=packets[id], path=paths[id];
        float power, previous;
        vec3 p = flow(time,packet,path,power);
        vec3 delta = p-flow(time-.016,packet,path,previous);
        mist = step(.86,fract(position.x*347.));
        float seed = fract(position.y*51.31);
        float size = mix(max(1.35,(.033+.047*seed)*pixels),(1.08+1.45*seed)*pixels,mist);
        gl_PointSize = ceil(size+min(length(delta.xy),.3)*pixels);
        trail = (1.-mist)*delta.xy*vec2(1.,-1.)*pixels/gl_PointSize;
        opacity = winter*power*mix(.17+.37*seed,.014+.018*seed,mist);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying float opacity, mist;
      varying vec2 trail;
      void main(){
        vec2 p = gl_PointCoord*2.-1.;
        vec2 end = trail*clamp(dot(p,trail)/max(dot(trail,trail),.0001),-1.,1.);
        float r = length(p-end)/max(.15,1.-length(trail));
        float alpha = 1.-smoothstep(0.,1.,r);
        alpha *= mix(1.-.65*dot(p,p),alpha,mist);
        gl_FragColor = vec4(.79,.862,.952,opacity*alpha);
      }`,
  })
  const wind=new T.Points(geometry,material)
  wind.frustumCulled=false
  return {wind, update}
}

// These are the chimney mouths in the Blender camera's Z-up coordinate system.
// A warm wisp rises through the diffuse smoke already lit in the Cycles pass.
// Its age comes from the weather clock so it keeps moving on the held frame.
export function createWoodsmoke(time:T.IUniform<number>) {
  const geometry = new T.InstancedBufferGeometry()
  const plane = new T.PlaneGeometry(2,2)
  geometry.setIndex(plane.index)
  geometry.setAttribute("position",plane.getAttribute("position"))
  const count = 18
  geometry.instanceCount = count*2
  const material = new T.ShaderMaterial({
    transparent:true, depthWrite:false, depthTest:false,
    uniforms:{time},
    vertexShader:`
      uniform float time;
      varying vec2 p;
      varying float opacity, phase;
      void main() {
        bool east = gl_InstanceID >= 18;
        float id = float(gl_InstanceID);
        float seed = fract(id*.618034);
        float age = fract(id/18. + time*(east ? .168 : .194) + (east ? .31 : 0.));
        float wind = time*1.42-4.6*age;
        vec3 source = east ? vec3(-115.6705,-11.2439,-7.8175)
                           : vec3(-141.3123,-35.2563,-6.7286);
        // Follow the same local drift as each differently oriented roof.
        vec2 drift = vec2(.091*age+.17*age*age,.286*age*age+.045*sin(8.*age));
        mat2 roof = east ? mat2(.7966,-.7959,.7959,.7966)
                         : mat2(.7906,1.0319,-1.0319,.7906);
        vec2 breeze = .085*age*vec2(sin(wind),cos(wind*1.6));
        vec3 centre = source + vec3(roof*drift+breeze,age*(east ? .91 : 1.053));
        vec4 view = viewMatrix*vec4(centre,1.);
        float radius = (.056+.26*age)*(.8+.32*seed);
        view.xy += position.xy*radius;
        gl_Position = projectionMatrix*view;
        phase = seed*6.283+time*.85;
        p = position.xy;
        opacity = .061*smoothstep(.02,.21,age)*(1.-smoothstep(.29,1.,age));
      }`,
    fragmentShader:`
      varying vec2 p;
      varying float opacity, phase;
      void main() {
        vec2 q=p+.135*sin(p.yx*4.+phase)+.054*cos(p.xy*8.-phase);
        float density = exp(-4.*dot(q,q))*(1.-smoothstep(.42,1.,dot(p,p)));
        gl_FragColor = vec4(.78,.81,.88,opacity*density);
      }`,
  })
  const smoke = new T.Mesh(geometry,material)
  smoke.frustumCulled = false
  smoke.renderOrder = -2
  return smoke
}
