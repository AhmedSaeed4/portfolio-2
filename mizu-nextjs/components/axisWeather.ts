import * as T from "three"

// The texture is evaluated on the moving glass. Only the amount of frost
// changes with exposure, so the crystal pattern never swims as the arms turn.
export const frostShader = `
  uniform float chill;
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
    return chill * (.042+.11*patches+frozen*(.19+.21*dust)) * (1.-.39*rim);
  }
`

// Fine windborne powder occupies the air close to the rotor. Each gust
// carries both soft, diffuse powder and individual, faster specks of ice.
export function createSpindrift(time:T.IUniform<number>, winter:T.IUniform<number>, mobile:boolean) {
  const count=mobile ? 1040 : 2150
  const geometry=new T.BufferGeometry()
  const seeds=new Float32Array(count*3)
  for(let i=0;i<seeds.length;i++) seeds[i]=Math.random()
  geometry.setAttribute("position",new T.BufferAttribute(seeds,3))
  const material=new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms:{time,winter,pixels:{value:1}},
    vertexShader:`
      uniform float time, pixels, winter;
      varying float opacity, mist;
      varying vec2 trail;

      // Integrate the wind speed analytically. The packet and its wake
      // travel together, with small eddies changing across the depth.
      vec3 flow(float t, out float intensity) {
        float layer = position.z * 2. - 1.;
        float phase = position.y * 6.283185;
        float speed = 4.8 + .72*layer;
        float x = mod(position.x*30. + speed*t - 1.35*cos(t*1.51),30.)-15.;
        float arrival = t - x/5.6;
        float pulse = .5+.5*sin(1.51*arrival+.85*sin(.67*arrival)+.32*layer);
        float gust = smoothstep(.27,.96,pulse);
        float bend = sin(.55*x-1.24*t+layer*1.3);
        float swirl = sin(1.04*x-2.7*t+phase*.23+layer*3.);
        float y = 2.4*sin(.83*arrival+layer*2.3)+.69*bend+.26*swirl;
        y += (.36+.85*position.x)*cos(phase) + .14*sin(phase*23.+t);
        float z = 4.*layer + .28*sin(phase+1.4*t);
        float deflect = exp(-.094*x*x);
        // Split the flow in front of and behind the glass, curl it back
        // together on the lee side. Depth testing hides the far stream.
        float side = layer<0. ? -1. : 1.;
        z = mix(z,side*(2.25+abs(z)*.65),deflect);
        y += deflect*(.85*tanh(y)+.33*swirl);
        float wake = smoothstep(0.,3.,x)*exp(-.034*x*x);
        y += wake*.75*cos(t*2.34-layer*4.-x*.83);
        intensity = (.09+.91*gust)*(.66+.34*bend)* (1.-smoothstep(6.,14.,abs(x)));
        return vec3(x,y,z);
      }
      void main() {
        float power, previous;
        vec3 p = flow(time,power);
        vec3 delta = p-flow(time-.016,previous);
        mist = step(.82,fract(position.x*347.));
        float seed = fract(position.y*51.31);
        float size = mix(max(1.35,(.033+.047*seed)*pixels),(1.16+1.86*seed)*pixels,mist);
        gl_PointSize = ceil(size+min(length(delta.xy),.3)*pixels);
        trail = (1.-mist)*delta.xy*vec2(1.,-1.)*pixels/gl_PointSize;
        opacity = winter*power*mix(.19+.4*seed,.024+.026*seed,mist);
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
  return wind
}
