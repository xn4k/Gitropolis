// All colors in the night scene are authored in display space. Batching the
// architecture lets thousands of windows share a single draw call.
export const vertex = /*glsl*/ `
  attribute vec4 spec;
  attribute vec4 paint;
  varying vec3 vN, vP, vWorld, vSize;
  varying vec4 vSpec, vPaint;
  void main(){
    vP = position; vN=normal;
    vSize=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
    vSpec=spec;
    vPaint=paint;
    vec4 world=modelMatrix*instanceMatrix*vec4(position,1.);
    vWorld=world.xyz;
    gl_Position=projectionMatrix*viewMatrix*world;
  }
`
export const fragment = /*glsl*/ `
  varying vec3 vN,vP,vWorld,vSize;
  varying vec4 vSpec,vPaint;
  uniform float t;
  uniform float night,wet,mirrorPass;
  uniform vec2 resolution;
  uniform sampler2D reflection;
  float noise21(vec2 p){
    vec3 u=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
    u+=dot(u,u.yzx+33.33);
    return fract((u.x+u.y)*u.z);
  }
  float stripe(float v,float width){
    float aa=clamp(fwidth(v)*.46,.0002,.48);
    return 1.-smoothstep(width-aa,width+aa,abs(v));
  }
  float band(float v,float w){return stripe(fract(v)-.5,w);}
  void main(){
    float key=floor(vSpec.x+.5);
    float kind=floor(vSpec.y+.5);
    if(mirrorPass>.5 && kind>2.5)discard;
    float focus=vSpec.z;
    float dim=vSpec.w;
    vec3 hue=vPaint.rgb;
    if(night>.5){
      hue=mix(hue,mix(vec3(.08,.81,1.),vec3(1.,.09,.49),step(.51,fract(key*.3121))),.45);
    }
    bool repair=vPaint.a<-.5;
    float aspect=max(0.,vPaint.a);
    vec3 ink=vec3(.032,.054,.096);
    vec3 rgb=ink;
    vec2 distEdge=(.5-abs(vP.xz))*vSize.xz;
    float edge=min(distEdge.x,distEdge.y);
    float side= vN.x!=0. ? vN.x*.28+.73 : .55-vN.z*.08;
    float along=abs(vN.x)>.5 ? vP.z : vP.x;
    float width=abs(vN.x)>.5 ? vSize.z : vSize.x;
    float y=(vP.y+.5)*vSize.y;
    float top=vSize.y-y;
    float u=along+.5;
    float rim=(.5-abs(along))*width;
    if(kind<.5){
      // Towers: glass corners, illuminated floors, panels, and crown lights.
      float style=mod(key,6.);
      float intensity=.16+aspect*.17;
      if(vN.y>.5){
        float border=stripe(edge-.024,.009);
        rgb=ink*1.35+hue*(.18+aspect*.19);
        rgb+=hue*border*.57;
        rgb+=hue*.12*band(vP.x*6.,.025);
        if(style<2.){
          rgb+=hue*.12*band(vP.z*5.,.04);
        }
        if(focus>0.)rgb+=vec3(.62,.95,1.)*stripe(edge-.014,.019);
      }else{
        float across=floor(width*(style<2.?10.:8.)+.4);
        float floors=max(2.,floor(vSize.y*(style==3.?7.:9.5)));
        vec2 st=vec2(u*across,(vP.y+.5)*floors);
        vec2 id=floor(st);
        float block=noise21(vec2(floor(id.x*.37)+key,id.y+key*.67));
        float rnd=noise21(id+key+side);
        float row=noise21(vec2(key,id.y));
        float lit=smoothstep(.36,.65,rnd*.41+block*.39+row*.2);
        float panes=band(st.x,(style==3.||style==4.)?.416:.322);
        float paneY=band(st.y,style==1.?.32:.247);
        float windowLight=panes*paneY;
        float cap=stripe(top-.038,.014);
        float gradient=.72+.31*vP.y+.17*sin(along*6.+key);
        rgb=(ink+hue*.078)*side*gradient;
        rgb+=hue*intensity*side*(.35+panes*.22+vP.y*.32);
        rgb+=hue*(.058+aspect*.08)*paneY;
        rgb+=hue*stripe(rim-.014,.012)*(.33+aspect*.25);
        float glow=.13+lit*.91;
        if(style==2.)glow*=.74;
        vec3 windowColor=mix(hue,vec3(1.),step(.94,rnd)*.45);
        rgb+=windowColor*glow*windowLight*(.46+.76*side);
        rgb+=hue*lit*.10;
        if(style==2.||style==5.){
           float trim=band(u*(style==2.?4.:2.),.051);
           rgb+=hue*trim*(.48+aspect*.33);
        }
        if(style==4.)rgb+=hue*band(st.y*.20,.042)*.44;
        rgb+=hue*(cap*.93+stripe(top-.085,.009)*.31+exp(-top*11.)*.24);
        rgb+=hue*.44*stripe(y-.04,.012);
        rgb*=.68+.32*smoothstep(0.,.39,y);
        if(focus>0.)rgb+=vec3(.75,1.,1.)*max(stripe(rim,.018),stripe(top,.019));
      }
      if(repair){
        float hazard=band((along+vP.z+vP.x)*5.+y*4.,.23);
        if(vN.y>.5?edge<.09:top<.094)rgb=mix(vec3(.11,.08,.04),vec3(1.,.68,.17),hazard);
        else if(vN.y<.5&&noise21(floor(vec2(u*5.,y*3.))+key)<.32)rgb*=.29;
      }
      rgb=mix(rgb, rgb*1.28+vec3(.14,.17,.19),focus);
    }else if(kind<1.5){
      // Mechanical floors and rooftop equipment
      rgb=(ink+hue*(vN.y>.5?.34:.145))*(vN.y>.5?1.:side);
      if(vN.y>.5){
        rgb+=hue*.16*band(vP.z*5.,.2);
        rgb+=hue*.28*stripe(edge-.016,.008);
      }else{
        rgb+=hue*stripe(top-.014,.012)*.59;
        rgb+=hue*band(u*5.,.31)*band(y*13.,.22)*.45;
      }
    }else if(kind<2.5){
      rgb=vec3(.38,.47,.58)*side+hue*.21;
      if(top<.05)rgb=vec3(1.,.34,.32);
    }else if(kind<3.5){
      // Raised stone sidewalk, textured pavers and curb.
      rgb=vec3(.069,.103,.155)*(.65+.4*side);
      if(vN.y>.5){
        rgb=vec3(.105,.142,.199);
        rgb+=vec3(.044,.059,.077)*(band(vWorld.x*4.,.02)+band(vWorld.z*4.,.02));
        rgb-=vec3(.054,.065,.09)*smoothstep(.06,.27,edge);
        rgb+=vec3(.21,.32,.4)*stripe(edge-.028,.012);
        rgb+=vec3(.04,.087,.13)*stripe(edge-.12,.01);
      }
    }else{
      // Asphalt, road paint and inset perimeter.
      rgb=vec3(.044,.071,.11);
      if(vN.y>.5){
        rgb+=vec3(.16,.21,.25)*stripe(edge-.31,.008);
        rgb+=vec3(.081,.109,.145)*stripe(edge-.21,.008);
        rgb+=vec3(.22,.25,.24)*stripe(edge-.012,.009)*band((vWorld.x+vWorld.z)*3.3,.24);
        rgb+=vec3(.04,.059,.11)*stripe(edge-.21,.18);
      }else{
        rgb=vec3(.047,.075,.113)*side;
        rgb+=vec3(.045,.15,.21)*stripe(top-.055,.014);
      }
    }
    if(kind<2.5)rgb=mix(rgb,ink*.6+rgb*.12,dim);
    if(night>.5){
      float distanceToCar=length(vWorld-cameraPosition);
      if(kind<.5 && vN.y<.5){
        vec3 neon=mix(vec3(.05,.88,1.),vec3(1.,.06,.42),step(.45,fract(key*.47)));
        rgb*=.46;
        if(y<.265){
          rgb*=.22+.42*band(u*7.,.45);
          rgb+=hue*.12*band(u*7.,.44);
        }
        float margin=abs(y-.26);
        rgb+=neon*(stripe(margin,.009)*1.25+.46*exp(-margin*24.));
        if(mod(key,3.)<1.)rgb+=neon*(stripe(rim-.04,.006)+.35*exp(-abs(rim-.04)*40.));
      }
      if(kind>2.5&&kind<3.5)rgb=rgb*.51+stripe(edge-.02,.008)*vec3(.11,.38,.55);
      if(kind>3.5&&vN.y>.5){
        vec2 p=vWorld.xz;
        vec2 tex=gl_FragCoord.xy/resolution;
        tex.y=1.-tex.y;
        float rough=noise21(floor(p*vec2(460.,330.)));
        float puddle=sin(p.x*21.+3.*sin(p.y*18.))*sin(p.y*34.+sin(p.x*43.));
        float jitter=(rough-.5)*.028+.009*puddle;
        tex.y+=jitter;
        tex.x+=jitter*.34;
        vec3 refl=texture2D(reflection,tex).rgb*.4;
        refl+=texture2D(reflection,tex+vec2(.004,.027)).rgb*.33;
        refl+=texture2D(reflection,tex-vec2(.003,.023)).rgb*.27;
        float lamp=exp(-distanceToCar*.65)*.065;
        rgb=rgb*.83+refl*(.12+wet*1.03+rough*.26)+vec3(.1,.32,.52)*lamp*7.;
        rgb+=.04*rough;
        rgb+=vec3(.55,.45,.18)*stripe(edge-.013,.003);
        rgb+=vec3(.32,.43,.55)*stripe(edge-.265,.006);
        float acrossRoad=max(distEdge.x,distEdge.y);
        if(acrossRoad>.42&&acrossRoad<.58&&edge<.264)rgb+=vec3(.34,.38,.41)*band(edge*17.,.31);
      }
      float fog=1.-exp(-distanceToCar*.098);
      rgb=mix(rgb,vec3(.105,.108,.223),fog);
    }
    gl_FragColor=vec4(rgb,1.);
  }
`
export const floorVertex = /*glsl*/ `
 varying vec3 p;
 void main(){
   vec4 world = modelMatrix * vec4(position,1.);
   p=world.xyz;
   gl_Position=projectionMatrix*viewMatrix*world;
 }
`
export const floorFragment = /*glsl*/ `
 varying vec3 p;
 uniform float span;
 float rnd(vec2 p){
   vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
   q+=dot(q,q.yzx+33.33);
   return fract((q.x+q.y)*q.z);
 }
 float line(float v,float width){
   float px=max(fwidth(v),.0001);
   return (1.-smoothstep(-.1,width,abs(fract(v-.5)-.5)/px))*(1.-smoothstep(.18,.7,px));
 }
 void main(){
   vec2 pt=p.xz*15./span;
   float r=length(pt);
   float fall=1.-smoothstep(6.,30.,r);
   float inner=1.-smoothstep(3.,16.,r);
   float grid=max(line(pt.x,.95),line(pt.y,.95));
   float major=max(line(pt.x*.25,1.3),line(pt.y*.25,1.3));
   float dotty=line(pt.x,1.55)*line(pt.y,1.55);
   vec3 col=vec3(.019,.032,.066);
   col+=vec3(.016,.038,.061)*fall+vec3(.003,.051,.080)*inner;
   col+=fall*(vec3(.032,.065,.105)*grid+vec3(.015,.031,.047)*major);
   col+=vec3(.19,.32,.49)*dotty*(.2+.65*rnd(floor(pt+.5)))*fall;
   col+=vec3(.045,.109,.16)*fall*pow(rnd(floor(pt)),18.)*.25;
   gl_FragColor=vec4(col,1.);
 }
`
export const sparksVertex = /*glsl*/ `
  attribute float size;
  attribute vec3 tint;
  varying vec3 star;
  uniform float screen;
  void main(){
    vec4 eye=modelViewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*eye;
    gl_PointSize=clamp(size*screen/max(1.,-eye.z),1.,200.);
    star=tint;
  }
`
export const sparksFragment = /*glsl*/ `
  varying vec3 star;
  void main(){
    float d=length(gl_PointCoord-.5)*2.;
    if(d>1.) discard;
    float g=exp(-d*d*5.)*.46+exp(-d*d*55.)*.86;
    gl_FragColor=vec4(star*g,1.);
  }
`
