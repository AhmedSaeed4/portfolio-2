// Geometry is expressed in pixels measured from the top-left of the sensor.
// Hold the original movie through the entire journey. Sample the V55 Cycles
// passes only where the user can change the room, a hinge or its illumination.
export const houseShader = `
  uniform vec4 frames[18], restPose[18], valleyPose[18], pivot;
  uniform vec4 fixtureRegions[4];
  uniform mat3 toArrival;
  uniform vec3 arrivalOffset;
  uniform float nearPorch;
  uniform float power[9], swing, blendIn, closeUp, hovered;
  uniform bool leftHouse;
  uniform sampler2D rooms, doors, depths, groundPass;
  uniform vec2 moveEye, eyeTravel;
  const vec2 gate=vec2(2560.,1440.);
  const vec2 sheet=vec2(1536.,960.);
  vec2 sensor(vec2 uv) {return vec2(uv.x,1.-uv.y);}
  vec3 room(vec2 p,float layer) {
    return texture2D(rooms,sensor((clamp(p-pivot.xy,vec2(.5),sheet-.5)+vec2(0.,layer*sheet.y))/vec2(1536.,2880.))).rgb;
  }
  vec3 doorCell(vec2 uv,float n){
    vec2 cell=vec2(mod(n,10.),floor(n/10.));
    return texture2D(doors,sensor((cell+uv)/vec2(10.,8.))).rgb;
  }
  // Each group of 20 is the same swing in a different lighting state.
  // Mix only matching angles. A fully open mask cannot track the free
  // edge of a half-closed door or the shadows cast by the moving panel.
  vec3 hinge(vec2 uv,float frame,float lantern,float inside) {
    float n=max(0.,frame-1.);
    vec3 roomOn=mix(doorCell(uv,n+20.),doorCell(uv,n),lantern);
    vec3 roomOff=mix(doorCell(uv,n+60.),doorCell(uv,n+40.),lantern);
    return mix(roomOff,roomOn,inside);
  }
  float feather(vec2 p,vec2 bounds,float blur){
    vec2 d=min(p,bounds-p);
    return smoothstep(0.,blur,min(d.x,d.y));
  }
  // The three Cycles passes include light reflected on unlit glass and
  // trim. Keep this composition identical in motion and at the door.
  vec3 surface(vec3 lit,vec3 dusk,vec3 dark,float lantern,float roomDim){
    return mix(dusk,lit,lantern)+roomDim*(dark-dusk);
  }
  float paneCoverage(vec2 p,int i){
    vec4 centre=restPose[2*i];
    vec2 diff=abs(p-centre.xy)-abs(vec2(centre.z,restPose[2*i+1].y));
    // The cottage attic leaks a sliver of light above its top rail.
    if(i==3 && p.y<centre.y)diff.y-=46.;
    return 1.-smoothstep(6.,38.,max(diff.x,diff.y));
  }
  // The indoor-only pass also contains light baked into the snow. Below
  // the sills use the unlit ground plus just the lantern's contribution.
  // These sensor heights follow the lower edge of each house's trim.
  float exteriorFloor(vec2 p) {
    float sill=leftHouse?965.:mix(996.,1030.,smoothstep(1200.,1500.,p.x));
    return smoothstep(sill,sill+24.,p.y);
  }
  // The movie and the overscan outside the Cycles tiles contain a warm
  // reflection under the cottage's side windows, beyond the lantern's
  // reach. Track that wall even when the other house is the destination.
  vec3 sideSnow(vec3 base,vec2 p){
    vec4 a=frames[2],b=frames[4];
    float height=length(frames[3].xy);
    if(height<1.)return base;
    vec2 d=(p-mix(a.xy,b.xy,.4))/height;
    float ground=1.-smoothstep(3.,5.,abs(d.x));
    ground*=smoothstep(1.48,1.95,d.y)*(1.-smoothstep(3.8,5.,d.y));
    // Retain the detail of the passing undergrowth and stone foundation.
    float snow=smoothstep(.23,.39,base.b);
    return mix(base,min(base,vec3(.612,.796,1.)*base.b),ground*snow);
  }
  vec3 facade(vec3 base,vec2 p,bool moving) {
    float coverage=feather(p-pivot.xy,sheet,42.);
    if(coverage<=0.)return base;
    float lamp=leftHouse?power[4]:power[8];
    float inside=leftHouse?power[0]:power[5];
    vec3 lit=room(p,0.);
    vec3 dusk=room(p,1.);
    // Accumulate independent window contributions. The room behind the
    // doorway belongs to the front reading room or the dining room.
    vec3 dark=room(p,2.);
    float floorMask=exteriorFloor(p);
    float dim=floorMask,windowArea=0.;
    for(int j=0;j<4;j++) {
      if(!leftHouse && j==3)break;
      int i=leftHouse?j:j+5;
      float mask=paneCoverage(p,i);
      // Stop protecting the plane at the sill. The snow on the firewood
      // just below it has its own depth and catches both light sources.
      vec2 bounds=abs(vec2(restPose[2*i].z,restPose[2*i+1].y));
      vec2 q=abs(p-restPose[2*i].xy)/max(bounds,vec2(1.));
      windowArea=max(windowArea,1.-smoothstep(.98,1.20,max(q.x,q.y)));
      dim=max(dim,mask*(1.-power[i]));
    }
    if(moving){
      // Glass uses a single plane tracked in lightTrack. Sampling depth
      // behind the panes would bend mullions as the viewpoint changes.
      float bounce=max((lit.r-dusk.r)*(1.-lamp),(dusk.r-dark.r)*dim);
      // The travel estimate can cool even unlit snow at the eaves.
      // Keep the measured lights-off pass while the cameras still line
      // up, then release it with distance as depth projection loses accuracy.
      float aligned=1.-smoothstep(.002,.08,abs(arrivalOffset.z));
      // A large blue difference puts the snow on a different surface
      // (for example, a tree behind the roof). Keep the video edge there.
      float match=1.-smoothstep(.035,.10,abs(base.b-dusk.b));
      float measured=max(smoothstep(.012,.055,bounce),(1.-lamp)*aligned*match);
      coverage*=max(floorMask,measured)*(1.-windowArea);
      if(coverage<=0.)return base;
    }
    vec3 result=surface(lit,dusk,dark,lamp,dim);
    if(swing>.001) {
      // V59 removes the unused margins of the old door tiles. Keep the
      // same frame of reference as the room, sills and entrance steps.
      vec2 size=leftHouse?vec2(320.,352.):vec2(304.,384.);
      vec2 pixel=p-pivot.zw-vec2(leftHouse?64.:144.,0.);
      float edge=feather(pixel,size,13.);
      if(edge>0.){
        vec2 uv=clamp(pixel,vec2(.5),size-.5)/size;
        float low=floor(swing);
        vec3 leaf=mix(low<1.?result:hinge(uv,low,lamp,inside),
                      hinge(uv,min(20.,low+1.),lamp,inside),fract(swing));
        // The larger lodge crop reaches the edge of a separate window.
        float entry=leftHouse?smoothstep(944.,988.,p.x):smoothstep(1143.,1153.,p.x);
        // Door tiles include part of the steps. Only animate to the
        // threshold so opening a door cannot relight the snow.
        float threshold=leftHouse?1016.:1056.;
        result=mix(result,leaf,edge*entry*(1.-smoothstep(threshold,threshold+10.,p.y)));
      }
    }
    return mix(base,result,coverage);
  }
  // The light tiles end in the middle of the pool of light on the snow.
  // V58 covers the entire sensor below the sills. Both passes were rendered
  // with the indoor lights off, including the snow outside either wall.
  vec3 entrance(vec3 base,vec2 p,bool moving){
    vec3 wall=facade(base,p,moving);
    float mask=exteriorFloor(p);
    if(mask<=0.)return wall;
    // Keep the animated door up to its threshold, including the bottom
    // of the opening when its interior is visible.
    float threshold=leftHouse?1026.:1066.;
    float entry=feather(p-pivot.zw,vec2(leftHouse?384.:448.,480.),13.);
    mask*=1.-entry*(1.-smoothstep(threshold,threshold+14.,p.y));
    vec2 at=clamp(p-vec2(0.,896.),vec2(.5),vec2(2559.5,543.5))/vec2(2560.,1088.);
    vec3 dark=texture2D(groundPass,sensor(at)).rgb;
    vec3 lit=texture2D(groundPass,sensor(at+vec2(0.,.5))).rgb;
    vec3 snow=mix(dark,lit,leftHouse?power[4]:power[8]);
    if(moving){
      // A foreground branch or rail may cross the projected snow. Reject
      // mismatches until the two views line up to avoid doubled silhouettes.
      float aligned=1.-smoothstep(.002,.05,abs(arrivalOffset.z));
      float matchSnow=1.-smoothstep(.035,.115,abs(base.b-snow.b));
      mask*=max(aligned,matchSnow)*feather(p,gate,8.);
    }
    return mix(wall,snow,mask);
  }
  // Project reflected window and lantern light into the close-up. A ray at
  // a depth discontinuity can alternate between foreground and background
  // samples. Keep the tracked film there instead of copying a second edge.
  vec3 approach(vec3 tracked,vec2 p){
    vec3 ray=toArrival*vec3(p,1.);
    vec2 origin=ray.xy/ray.z;
    vec2 shift=arrivalOffset.xy-origin*arrivalOffset.z;
    vec2 at=origin+shift*(leftHouse?.8:.86);
    vec2 previous=at;
    for(int j=0;j<5;j++){
      previous=at;
      float depth=texture2D(depths,sensor(at/gate)).r;
      at=origin+shift*depth;
    }
    float stable=(1.-smoothstep(1.,4.,distance(at,previous)))*
                 smoothstep(.58,.70,texture2D(depths,sensor(at/gate)).r);
    if(stable<=0.)return tracked;
    return mix(tracked,entrance(tracked,at,true),nearPorch*stable);
  }
  // V57 packs two 192 x 128 crops across, in three rows: unlit,
  // indoor lights only, and lantern only. All use the original valley lens.
  uniform sampler2D valleyLighting;
  vec3 overlook(vec3 base,vec2 p){
    bool west=p.x<1512.;
    vec2 local=p-(west?vec2(1216.,1104.):vec2(1792.,1176.));
    float coverage=feather(local,vec2(192.,128.),10.);
    if(coverage<=0.)return base;
    int porch=west?4:8;
    float hover=west?lights.x:lights.y;
    float ground=west?smoothstep(91.,96.,local.y):smoothstep(84.,90.,local.y);
    float dim=ground;
    vec3 glow=vec3(0.);
    for(int i=west?0:5;i<=porch;i++){
      vec4 a=frames[2*i];
      vec2 size=abs(vec2(a.z,frames[2*i+1].y));
      if(i!=porch && power[i]<1.){
        vec2 d=abs(p-a.xy)-size;
        dim=max(dim,(1.-power[i])*(1.-smoothstep(3.,7.,max(d.x,d.y))));
      }
      if(hover>0. && power[i]>0.)
        glow+=power[i]*hover*pane(p,a.xy,max(vec2(1.3,2.),size*.76));
    }
    if(power[porch]<1. || dim>0.){
      vec2 at=(local+vec2(west?0.:192.,0.))/384.;
      vec3 dark=texture2D(valleyLighting,sensor(at)).rgb;
      vec3 indoor=texture2D(valleyLighting,sensor(at+vec2(0.,1./3.))).rgb;
      vec3 outdoor=texture2D(valleyLighting,sensor(at+vec2(0.,2./3.))).rgb;
      vec3 off=mix(indoor,dark,dim);
      vec3 on=mix(base,outdoor,dim);
      base=mix(base,mix(off,on,power[porch]),coverage);
    }
    return base+glow*(1.-ground);
  }
  // Sample the actual dark panes and unlit entrance from the valley render
  // while the buildings are still too small to use the close-up textures.
  vec3 distantLight(vec3 base,int i,vec2 coord,float row,float amount) {
    if(amount<=0.)return base;
    vec4 a=valleyPose[2*i];
    vec2 at=a.xy+mat2(a.zw,valleyPose[2*i+1].xy)*coord;
    vec2 local=at-(i<5?vec2(1216.,1104.):vec2(1792.,1176.));
    float coverage=feather(local,vec2(192.,128.),10.);
    if(coverage<=0.)return base;
    vec2 uv=(local+vec2(i<5?0.:192.,128.*row))/384.;
    return mix(base,texture2D(valleyLighting,sensor(uv)).rgb,coverage*amount);
  }
  // In the film the lamp, its bounce on the wood and the pool of light
  // on the steps are all baked in. Suppress the warm component at every
  // distance, using the blue channel to retain the snow and passing branches.
  vec3 darkPorch(vec3 base,int i,vec2 coord,float radius,float detail){
    // Work in the projected lantern's axes. Its bounce reaches the lip of
    // the eave, with a higher peak over the cottage's pitched porch.
    float eave=i==4 ? max(3.,6.5-.26*abs(coord.x+1.)) : 5.1;
    float spill=1.-smoothstep(eave-.6,eave+.8,coord.y);
    // The pool on the snow reaches further to the side than the doorway,
    // especially along the lodge fence. Keep the upper limit at the eave.
    float ground=smoothstep(5.,9.,-coord.y);
    float side=abs(coord.x+(i==4?-3.:6.)*ground);
    spill*=1.-smoothstep(24.+9.*ground,35.+10.*ground,side);
    spill*=1.-smoothstep(13.,19.,-coord.y);
    if(spill<=0.)return base;
    float haze=1.-smoothstep(2.,33.,radius);
    float red=base.r-base.b;
    // Remove the excess brightness in snow, not only its orange tint.
    // The little gable and log pile both catch light from below.
    float warm=smoothstep(-.008,.07,red+.255*base.b);
    float blue=base.b/(1.+max(0.,base.b-.36)*1.05);
    vec3 cold=vec3(.68,.80,1.)*blue;
    float bulb=1.-smoothstep(1.+1.5/radius,1.7+3./radius,max(abs(coord.x),abs(coord.y)));
    float core=bulb*smoothstep(.01,.14,red);
    cold=mix(cold,vec3(.65,.79,1.)*mix(.12,.30,haze),core);
    vec3 result=mix(base,cold,warm);
    // Near the porch, only cool roof snow that actually carries warm light.
    // Keep the full correction on the ground and at valley distances.
    float snowLine=smoothstep(.8,2.6,coord.y)*mix(1.,warm,detail*nearPorch);
    float powder=max(ground,snowLine)*smoothstep(.27,.45,base.b);
    vec3 ambient=min(base,vec3(.655,.805,1.)*base.b);
    result=mix(result,min(result,ambient),powder);
    if(detail>0.){
      vec4 lamp=restPose[2*i];
      vec2 at=lamp.xy+mat2(lamp.zw,restPose[2*i+1].xy)*coord;
      float weight=feather(at-pivot.xy,sheet,36.);
      vec3 on=room(at,0.), off=mix(room(at,1.),room(at,2.),exteriorFloor(at));
      vec3 ratio=clamp((off+.009)/(on+.009),.06,1.);
      vec3 shaded=base*ratio;
      // Only use the full measured ratio as the viewing angles converge.
      // A beam in the arrival pass can project onto snow during the turn.
      vec3 toned=clamp(shaded,cold*.83,cold+vec3(.025,.018,.018));
      result=mix(result,toned,detail*weight*warm);
      // The lamp also tints the underside of the snow. Follow the rendered
      // light difference there as the camera lines up with the final pose.
      // Reject mismatched surfaces at the edge of the roof and on branches.
      float snow=smoothstep(.24,.46,min(base.b,on.b));
      float matchSnow=1.-smoothstep(.045,.15,abs(base.b-on.b));
      float bounce=smoothstep(.012,.055,on.r-off.r);
      result=mix(result,mix(shaded,min(shaded,ambient),powder),
                 detail*weight*snow*matchSnow*bounce*(1.-bulb));
    }
    // At distance the light reflected off the snow can be almost blue.
    // Keep the same dark doorstep on both sides of the valley handoff.
    float distant=1.-smoothstep(2.6,8.,radius);
    float doorway=1.-smoothstep(6.,10.,abs(coord.x));
    result=distantLight(result,i,coord,0.,distant*max(doorway,ground));
    return mix(base,result,spill);
  }
  bool inRegion(vec2 p,vec4 bounds){
    return all(greaterThanEqual(p,bounds.xy)) && all(lessThanEqual(p,bounds.zw));
  }
  vec3 fixtures(vec3 base,vec2 p) {
    // Process the windows first and protect lit panes from the broader
    // lantern falloff. The other house may be visible along either route.
    bool west=inRegion(p,power[4]>=.9999?fixtureRegions[0]:fixtureRegions[1]);
    bool east=inRegion(p,power[8]>=.9999?fixtureRegions[2]:fixtureRegions[3]);
    if(!west && !east)return base;
    float glassMask=0.;
    for(int i=0;i<9;i++){
      if(i<5 ? !west : !east)continue;
      bool selected=leftHouse==(i<5);
      bool lamp=i==4 || i==8;
      float porch= i<5 ? power[4]:power[8];
      if(i==5)glassMask=0.;
      if(lamp && porch>=.9999)continue;
      if(!lamp && power[i]>=.9999 && porch>=.9999 && (!selected || blendIn<=0.))continue;
      vec4 centre=frames[2*i];
      vec2 d=p-centre.xy;
      vec2 vertical=frames[2*i+1].xy;
      mat2 axes=mat2(centre.zw,vertical);
      float radius=max(length(centre.zw),length(vertical));
      if(radius<.01)continue;
      if(max(abs(d.x),abs(d.y))>radius*(lamp?34.:1.85)+9.)continue;
      if(abs(determinant(axes))<.02)continue;
      vec2 coord=inverse(axes)*d;
      if(lamp){
        vec3 cold=darkPorch(base,i,coord,radius,selected?blendIn:0.);
        base=mix(base,cold,(1.-porch)*(1.-glassMask));
        continue;
      }
      vec2 q=abs(coord);
      // V52's emissive panes were recessed behind the new jambs.
      bool side=i==1 || i==2 || i==7;
      float edge=max(q.x*(side ? .54 : 1.),q.y);
      float shape=1.-smoothstep(1.+1.5/radius,1.32+3.5/radius,edge);
      glassMask=max(glassMask,shape*power[i]);
      float warmth=smoothstep(-.095,.005,base.r-base.b);
      float haze=1.-smoothstep(2.,35.,radius);
      vec3 night=mix(vec3(.65,.8,1.)*clamp(base.b*.7,.065,.21),vec3(.12,.15,.20),haze);
      if(power[i]<1.){
        vec3 unlit=mix(base,night,warmth);
        float distant=1.-smoothstep(7.,24.,radius);
        unlit=distantLight(unlit,i,coord,porch>.5?2.:0.,distant);
        base=mix(base,unlit,(1.-power[i])*shape);
      }
      if(selected && blendIn>0. && edge<2.6){
        vec4 anchor=restPose[2*i];
        vec2 still=anchor.xy+mat2(anchor.zw,restPose[2*i+1].xy)*coord;
        float frameMask=1.-smoothstep(1.,1.55,edge);
        if(i==3 && coord.y>1.)frameMask=max(frameMask,paneCoverage(still,i));
        float area=max((1.-power[i])*paneCoverage(still,i),exteriorFloor(still));
        vec3 glass=surface(room(still,0.),room(still,1.),room(still,2.),
                           porch,area);
        base=mix(base,glass,frameMask*blendIn);
        // The trim already contains the correct porch contribution.
        glassMask=max(glassMask,frameMask*blendIn);
      }
    }
    return base;
  }
  vec3 lightTrack(vec3 base,vec2 p) {
    base=fixtures(sideSnow(base,p),p);
    if(nearPorch>0. && (p.y>820. || feather(p-pivot.xy+vec2(120.),sheet+vec2(240.),1.)>0.))
      return approach(base,p);
    return base;
  }
  vec3 visitColor(vec2 uv){
    vec2 p=sensor(uv)*(valley?vec2(3024.,2217.):gate);
    if(!valley && any(notEqual(moveEye,vec2(0.)))){
      // Keep the chimney, eaves and their silhouettes on the same
      // continuous surface. Red retains sharp depth for light projection.
      float depth=texture2D(depths,uv).g;
      p+=moveEye*eyeTravel*depth*feather(p,gate,92.);
      uv=sensor(p/gate);
    }
    vec3 base=texture2D(image,uv).rgb;
    if(valley)return overlook(base,p);
    if(closeUp>0.) {
      vec3 held=entrance(sideSnow(base,p),p,false);
      if(hovered>=0.){
        vec2 delta=(p-restPose[int(hovered)*2].xy)/vec2(64.,88.);
        held+=power[int(hovered)]*vec3(.058,.036,.014)*exp(-dot(delta,delta));
      }
      if(closeUp>=1.)return held;
      return mix(lightTrack(base,p),held,closeUp);
    }
    return lightTrack(base,p);
  }
`
