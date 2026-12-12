// Authored in metres, ground at y=0, nose towards +Z. One vertex-colour mesh per moving assembly.
// Station values below describe the silhouette from tail to nose in half-lengths.
import * as THREE from 'three';
import { FleetSpecs as specs } from '../../../src/fleet/specs.js';
import * as FleetRoadster from './roadster.js';
import { passenger, intake, valance } from './passenger.js';
import * as FleetDetails from './details.js';
import * as FleetPoliceModel from './police-model.js';
const T = THREE;
const zShuttle = u => 10 * ((u - 1) / 1022 - 0.5);
const FleetShuttle = { gates: [[zShuttle(910), zShuttle(989)], [zShuttle(442), zShuttle(551)]], sill: 2.98 - (251 - 1) / 254 * (2.98 - 0.35), lintel: 2.98 - (39 - 1) / 254 * (2.98 - 0.35), share: () => {} };
const trim=0x20252b, glass=0x405e70, windowEdge=0x212e39, chrome=0xb7c4c9, lamp=0xe8faff, red=0xdd323c;
const profiles = FleetDetails.fleetExtra.profiles;
const white=0xe5e9ec;
const clamp=v=>Math.max(0,Math.min(1,v));
const colorCache=new Map();
function rgb(n){if(!colorCache.has(n))colorCache.set(n,new T.Color(n));return colorCache.get(n);}
const laminatedGlass=new T.MeshPhongMaterial({vertexColors:true,specular:0x7896a7,shininess:76,transparent:true,opacity:.73,depthWrite:false,side:T.DoubleSide});
const surface=new T.MeshStandardMaterial({vertexColors:true,metalness:.17,roughness:.43,side:T.DoubleSide});
const cache=new Map(),parkedCache=new Map(), localRigs=new WeakMap();
// Positions can be rounded on emission. Keep colors in double precision until
// each builder finishes tinting its panels and glass.
function shape(){return {p:new Float32Array(0),c:[]};}
function tri(s,col,a,b,c){
  const i=s.c.length;
  if(i===s.p.length){
    const p=new Float32Array(i?i*2:144);
    p.set(s.p);s.p=p;
  }
  const p=s.p,v=rgb(col);
  p[i]=a[0];p[i+1]=a[1];p[i+2]=a[2];
  p[i+3]=b[0];p[i+4]=b[1];p[i+5]=b[2];
  p[i+6]=c[0];p[i+7]=c[1];p[i+8]=c[2];
  s.c.push(v.r,v.g,v.b,v.r,v.g,v.b,v.r,v.g,v.b);
}
function quad(s,col,a,b,c,d){tri(s,col,a,b,c);tri(s,col,a,c,d);}
function box(s,col,x,y,z,w,h,d){
  const p=[];for(const i of [-1,1])for(const j of [-1,1])for(const k of [-1,1])p.push([x+i*w/2,y+j*h/2,z+k*d/2]);
  for(const [a,b,c,d] of [[0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]])quad(s,col,p[a],p[b],p[c],p[d]);
}
// Connect cross sections. Each ring is horizontal (x,y) at one longitudinal station.
function loft(s,col,rings,cap=true){
  for(let i=1;i<rings.length;i++){
    const a=rings[i-1],b=rings[i];
    for(let k=0;k<a.length;k++){const j=(k+1)%a.length;quad(s,col,a[k],b[k],b[j],a[j]);}
  }
  if(cap)for(const [i,reverse] of [[0,true],[rings.length-1,false]]){
    const r=rings[i];for(let k=1;k<r.length-1;k++)tri(s,col,r[0],r[reverse?k+1:k],r[reverse?k:k+1]);
  }
}
function beam(s,col,a,b,w){
  const u=new T.Vector3(...a),v=new T.Vector3(...b),axis=v.clone().sub(u).normalize();
  const n=new T.Vector3().crossVectors(axis,Math.abs(axis.y)>.92?new T.Vector3(1,0,0):new T.Vector3(0,1,0)).normalize().multiplyScalar(w/2);
  const m=new T.Vector3().crossVectors(axis,n);
  const ring=p=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>p.clone().addScaledVector(n,i).addScaledVector(m,j).toArray());
  loft(s,col,[ring(u),ring(v)]);
}
function geometry(s){
  const g=new T.BufferGeometry();g.setAttribute("position",new T.Float32BufferAttribute(s.p.subarray(0,s.c.length),3));g.setAttribute("color",new T.Float32BufferAttribute(s.c,3));g.computeVertexNormals();g.computeBoundingSphere();return g;
}
function part(g,name,s,pivot=[0,0,0]){
  if(!s.c.length)return null;
  const geom=geometry(s);geom.translate(-pivot[0],-pivot[1],-pivot[2]);
  const mesh=new T.Mesh(geom,surface);mesh.position.fromArray(pivot);mesh.name=name;mesh.castShadow=(name==="body");mesh.receiveShadow=true;g.add(mesh);return mesh;
}
// A recessed rim and separate tread shoulder preserve the tyre profile without individual lug meshes.
function wheel(s,x,y,z,r,thick,side,style){
  const n=style==="roadster"?20:style==="pickup_ev"?10:style==="sedan_l"?18:16,rx=x+side*(thick/2+.002), ring=(xx,rr,i)=>[xx,y+rr*Math.sin(i*Math.PI*2/n),z+rr*Math.cos(i*Math.PI*2/n)];
  for(let i=0;i<n;i++){
    const j=i+1,inner=x-side*thick/2,mid=rx-side*.025;
    quad(s,0x202328,ring(inner,r*.96,i),ring(inner,r*.96,j),ring(mid,r,j),ring(mid,r,i));
    quad(s,0x303238,ring(mid,r,i),ring(mid,r,j),ring(rx,r*.91,j),ring(rx,r*.91,i));
    quad(s,0x25282d,ring(rx,r*.91,i),ring(rx,r*.91,j),ring(rx,r*.66,j),ring(rx,r*.66,i));
    quad(s,0xb6bec3,ring(rx+side*.002,r*.675,i),ring(rx+side*.002,r*.675,j),ring(rx+side*.002,r*.63,j),ring(rx+side*.002,r*.63,i));
    const disk=style==="cab_2s"?0xb99a65:style==="pickup_ev"?0x30363b:style==="suv_ev"?0x343b41:0x40484e;
    tri(s,disk,[rx,y,z],ring(rx,r*.63,i),ring(rx,r*.63,j));
    if(style==="police_ev")continue; // The cut aero spokes are part of its dedicated wheel face.
    if(style==="roadster"){
      if(i%4===0){
        const face=rx+side*.013;
        quad(s,0xb3b7bc,ring(face,r*.16,i),ring(face,r*.80,i+.1),ring(face,r*.75,i+.98),ring(face,r*.23,i+.74));
        quad(s,0x505962,ring(face,r*.23,i+.74),ring(face,r*.75,i+.98),ring(face,r*.57,i+1.29),ring(face,r*.19,i+1.05));
      }
      continue;
    }
    if(style==="sedan_l"||style==="sedan_mid"||style==="kcar_box"){
      const split=style==="kcar_box"?2:1;
      if(i%split===0){
        quad(s,0xa6b1ba,ring(rx+side*.005,r*.21,i),ring(rx+side*.005,r*.61,i+.43),ring(rx+side*.005,r*.58,i+1.01),ring(rx+side*.005,r*.22,i+.41));
      }
      continue;
    }
    if(style!=="cab_2s"&&i%2===0){
      quad(s,style==="roadster"?0x777e83:style==="pickup_ev"?0x454b51:0x9da6ac,ring(rx+side*.003,r*.18,i),ring(rx+side*.003,r*.61,i-.15),ring(rx+side*.003,r*.62,i+(style==="suv_ev"?1.65:.82)),ring(rx+side*.003,r*.17,i+.47));
    }
  }
}
function cushion(s,x,y,z,w=.40){
  box(s,0x35373a,x,y,z,w,.105,.40);box(s,0x424347,x,y+.21,z-.16,w,.37,.10);
  box(s,0x383a3e,x,y+.45,z-.16,w*.62,.14,.095);
}
function human(s,x,y,z,i,bike){
  const shirt=[0x506c82,0xa36b5a,0x7c8070,0x5c6477][i%4];
  box(s,shirt,x,y+.23,z,.34,.4,.22);
  box(s,0xd0a282,x,y+.52,z+.014,.21,.23,.19);
  box(s,bike?0x394551:0x423a36,x,y+.64,z,.23,bike?.14:.074,.21);
  for(const d of [-1,1]){
    beam(s,shirt,[x+d*.16,y+.34,z],[x+d*.21,y+.20,z+.14],.10);
    beam(s,0xcc9c7b,[x+d*.21,y+.20,z+.14],[x+d*.19,y+.24,z+.28],.074);
    beam(s,0x394455,[x+d*.12,y+.04,z],[x+d*.13,y+.02,z+.26],.13);
    beam(s,0x394455,[x+d*.13,y+.02,z+.26],[x+d*.14,y-.26,z+.27],.11);
  }
}
function seatOrder(id,n,i){
  if(id==="scooter_125")return [0,i?-.32:.13];
  if(i===0||i===1)return [i?-1:1,0];
  if(id==="truck_1t")return [0,0];
  if(id==="shuttle")return [i%2?-1:1,Math.ceil((i-1)/2)];
  if(n===6)return [i%2?-1:1,Math.floor(i/2)];
  return [i===4?0:i===2?1:-1,1];
}
function seatList(id,spec,H,W,L){
  const n=spec.seats;
  return Array.from({length:n},(_,i)=>{
    const [side,row]=seatOrder(id,n,i);
    if(id==="roadster")return [side*W*.46,.29,-.005*L];
    if(id==="scooter_125")return [0,i?.83:.77,row];
    if(id==="shuttle")return [side*.56,.89, i===0?L-.8:i===1?L-2.15:L-1.62-row*.73];
    const front=id==="truck_1t"?.52:id==="roadster_open"?-.09:.135;
    const floor=id==="truck_1t"?.67:id==="roadster_open"?.29:H*.32;
    return [side*W*(id==="truck_1t"?.60:.48),floor,L*(front-(n===6?.35:.42)*row)];
  });
}
function shell(id,g,finish,spec){
  // finish "van": 중형 SUV 치수에 지붕을 뒤까지 높인 승합차(교통 전용 변형, 흰 차체), 단면은 박스형 경차처럼 짧은 보닛
  // finish "amb": 같은 승합차에 지붕 경광등(빨강,파랑: 교통 셰이더 경광등 색 판별 값)과 옆 빨간 띠를 단 구급차
  // finish "hatch"(kcar_box 키): 박스형 경차 치수(3.6 m)에 준중형 세단 얼굴,문을 쓰고 뒤를 짧게 깎은 소형 해치백(교통 전용 변형, 흰 차체)
  const hatch=finish==="hatch";if(hatch){id="sedan_c";spec={...spec,height:1.45,seats:4};finish=0xf2f4f7;}
  const amb=finish==="amb",van=amb||finish==="van";if(van)finish=0xf2f4f7;
  const [base,belt,tail,back,crown,front,hood,frontAxle,rearAxle,R,roofWidth,tip]=van?[0,.56,-.97,-.93,-.1,.38,.72,.64,-.62,.36,.9,.55]:hatch?[0,.6,-.97,-.76,-.04,.2,.6,.66,-.68,.31,.78,.5]:profiles[id];
  const L=spec.length/2,W=spec.width/2,H=id==="truck_1t"?2.0:van?1.96:spec.height,B=H*belt;
  // finish "open": 1톤 화물차 짐칸을 탑 대신 낮은 알루미늄 적재함(문짝 3면, 앞 보호대)으로 굽는다(교통 전용 변형, 흰 차체)
  // finish "pack": 쓰레기 압축 수거차(교통 전용 변형): 둥근 지붕 적재함과 뒤 투입구 문짝, 흰 차체
  const pack=finish==="pack",open=finish==="open",col=open||pack?0xf2f4f7:finish??base,s=shape(),windscreen=shape(),slots=seatList(id,spec,H,W,L);
  g.userData.wheelContact={front:frontAxle*L,rear:rearAxle*L,track:2*(W-.091)};
  const style={truck:id==="truck_1t",boxy:["kcar_box","suv_mid","suv_c"].includes(id)};
  const rocker=Math.max(.18,R*.64),frontDoor=hood-.025,rearDoor=id==="truck_1t"?tail+.025:Math.max(tail+.12,-.62);
  const split=id==="kcar_box"?-.12:id==="suv_mid"?-.04:-.035;
  const twoDoor=style.truck;
  // y/width at the waist and roof are sampled by fixed body and moving door panels.
  const rearCrown=H*.964,frontCrown=H*.977;
  const stations=[[tail,B,.947],[back,rearCrown,roofWidth],[crown,H,roofWidth+.014],[front,frontCrown,roofWidth],[hood,B,.947]];
  function cap(z){
    let i=1;while(i<stations.length-1&&stations[i][0]<z)i++;
    const a=stations[i-1],b=stations[i],f=clamp((z-a[0])/(b[0]-a[0]));
    let y=a[1]+(b[1]-a[1])*f;
    const topSection=i>1&&i<4;
    const arch=topSection||style.boxy ? .012 : design ? .067 : .045;
    y+=H*arch*Math.sin(f*Math.PI);
    return [y,width(z)*(a[2]+(b[2]-a[2])*f)];
  }
  const design=!van&&!style.truck&&passenger(id,{quad,tri,s,W,L,col,back,front,cap,top,boxy:style.boxy});
  const canopyCuts=[tail,back,crown,front,hood];
  for(let i=1;i<stations.length;i++)canopyCuts.push((stations[i-1][0]+stations[i][0])/2);
  canopyCuts.sort((a,b)=>a-b);
  for(let j=1;j<canopyCuts.length;j++){
    const a=canopyCuts[j-1],b=canopyCuts[j],i=stations.findIndex(p=>p[0]>=b),wind=i===1||i===4;
    const target=i===4?windscreen:s;
    const paint=wind?glass:id==="kcar_box"?0xc2c9bf:col;
    // Production windscreens wrap forward through the centre. The upper edge turns
    // into the roof header while the lower edge meets a curved, black cowl.
    const fractions=[-1,-.82,-.48,0,.48,.82,1];
    const row=z=>{
      const [h,w]=cap(z),sag=style.boxy?.052:.073;
      const f=i===4?(z-front)/(hood-front):i===1?(back-z)/(back-tail):0;
      const bow=wind?(i===4?1:-1)*(.024+.115*f):0;
      return fractions.map(x=>[x*w,h-sag*x*x,z*L+bow*(1-x*x)]);
    };
    const r=row(a),t=row(b);
    for(let k=0;k<r.length-1;k++){
      quad(target,design&&design.roof(k,a,b)?design.sunGlass:paint,r[k],r[k+1],t[k+1],t[k]);
      if(wind){
        const colors=target.c;
        for(let vertex=0;vertex<6;vertex++){
          const z=[a,a,b,a,b,b][vertex],f=(z-stations[i-1][0])/(stations[i][0]-stations[i-1][0]);
          const x=fractions[k+[0,1,1,0,1,0][vertex]];
          const brightness=1.10-(i===4?.31:.20)*f-.25*x*x+.11*x;
          for(let c=0;c<3;c++)colors[colors.length-18+vertex*3+c]*=brightness;
        }
      }
    }
    if(i===4&&b===hood){
      for(let k=0;k<t.length-1;k++){
        const lower=p=>[p[0],p[1]-.036,p[2]+.019];
        quad(s,windowEdge,t[k],t[k+1],lower(t[k+1]),lower(t[k]));
      }
    }
    for(const side of [-1,1]){
      const p=r[side<0?0:r.length-1],q=t[side<0?0:t.length-1];
      beam(i===4?s:target,wind?col:windowEdge,p,q,wind?.05:.032);
    }
  }
  function longitudinal(z,x=1){
    const f=Math.max(0,(Math.abs(z)-.83)/.17);
    return z*L-Math.sign(z)*(.095+(style.boxy?0:.065))*f*Math.abs(x)**3;
  }
  function width(z){
    const t=Math.max(0,(Math.abs(z)-.78)/.22);
    return W*(1-t*(style.boxy?.065:style.truck?.045:.107));
  }
  function top(z){if(z>hood)return B+(H*tip-B)*((z-hood)/(1-hood))**1.35;
    if(z<tail)return B+(B*(.89)-B)*((tail-z)/(tail+1));return B;}
  function low(z){
    for(const axle of [rearAxle,frontAxle]){
      const dx=Math.abs(z-axle)*L,rad=R+.048;if(dx<rad)return Math.max(rocker,R+Math.sqrt(rad*rad-dx*dx));
    }return rocker;
  }
  const cuts=[-1,tail,rearDoor,split,frontDoor,hood,1,-.90,-.78,.78,.90,...canopyCuts];
  for(const axle of [frontAxle,rearAxle])for(let i=0;i<=8;i++)
    cuts.push(axle+Math.cos(Math.PI*i/8)*(R+.05)/L);
  const zz=[...new Set(cuts.filter(z=>z>=-1&&z<=1))].sort((a,b)=>a-b);
  const doorData=[];
  for(const side of [1,-1]){
    const doors=(twoDoor?[[rearDoor,frontDoor]]:[[split,frontDoor],[rearDoor,split]]).map(([a,b],k)=>{
      const idx=k*2+(side<0?1:0),d={a,b,idx,side,panel:shape(),pivot:[side*width(b)*.98,B-.12,b*L]};
      doorData.push(d);return d;
    });
    for(let j=1;j<zz.length;j++){
      const a=zz[j-1],b=zz[j],mid=(a+b)/2,d=doors.find(d=>mid>d.a&&mid<d.b);
      const panel=d?d.panel:s;
      const coords=z=>{
        const w=width(z),h=top(z),bottom=Math.min(h-.07,low(z)),x=side*w;
        const p=longitudinal(z),sculpt=id==="sedan_c"||id==="suv_c";
        const crease=sculpt?Math.cos((z+.17)*6)*.18:0;
        const flare=.026*Math.max(...[rearAxle,frontAxle].map(a=>Math.exp(-((z-a)**2)/.030)));
        return [[x*(.913+flare),bottom,p],[x*.944+side*flare,bottom+(h-bottom)*(.40+crease),p],[x*(.965+flare),bottom+(h-bottom)*.66,p],[x*(.99+flare),h-.11,p],[x*.947,h,p]];
      };
      const v=coords(a),u=coords(b);
      if(style.truck&&mid<tail)continue;
      for(let k=0;k<v.length-1;k++){
        quad(panel,id===policeID&&k===3?0x235bbe:col,v[k],v[k+1],u[k+1],u[k]);
        if(id===policeID&&k===2)beam(panel,0xffcc29,v[3],u[3],.029);
        const light=[.68,.83,1.02,1.12][k];
        for(let c=panel.c.length-18;c<panel.c.length;c++)panel.c[c]*=light;
      }
      if(mid>tail&&mid<hood){
        const glassSide=(z,f)=>{const [h,w]=cap(z),sag=style.boxy?.047:.07;return [side*(W*.947*(1-f)+w*f),B*(1-f)+(Math.max(B+.013,h-sag))*f,z*L];};
        const pillar=mid<back-.10&&style.boxy||id==="kcar_box"&&mid<-.71||id==="truck_1t"&&mid<.265;
        quad(panel,pillar?col:glass,glassSide(a,.03),glassSide(a,.96),glassSide(b,.96),glassSide(b,.03));
        for(let k=0;k<6;k++){
          const f=[.56,1,1,.56,1,.56][k];
          for(let c=0;c<3;c++)panel.c[panel.c.length-18+k*3+c]*=f;
        }
        if(design&&!pillar)design.window(panel,side,a,b,glassSide);
        else {
          const pa=glassSide(a,.95),pb=glassSide(b,.95),qa=glassSide(a,.82),qb=glassSide(b,.82);
          for(const v of [pa,pb,qa,qb])v[0]+=side*.002;
          if(!pillar)quad(panel,0x49616e,pa,pb,qb,qa);
          const loA=glassSide(a,.02),loB=glassSide(b,.02),bot=p=>[p[0]+side*.007,p[1]-.024,p[2]];
          quad(panel,id==="suv_c"?chrome:windowEdge,loA,loB,bot(loB),bot(loA));
        }
        if(mid<back+.115&&mid>back-.04&&["sedan_l","suv_mid","suv_c"].includes(id))
          quad(panel,id==="suv_c"?chrome:col,glassSide(a,.015),glassSide(a,.968),glassSide(b,.968),glassSide(b,.015));
      }
      if(!d||mid<tail||mid>hood)continue;
      if(!twoDoor&&Math.abs(a-split)<.0001){
        const [h,w]=cap(a);beam(panel,windowEdge,[side*W*.95,B,a*L],[side*w,h-.026,a*L],.079);
      }
    }
    for(const d of doors){
      const z=d.a+.17*(d.b-d.a),w=width(z);
      box(d.panel,chrome,side*(w+.012),B-.140,z*L,.036,.031,.16);
      // Narrow shut lines remain with the door when it opens.
      for(const edge of [d.a,d.b]){
        const w=width(edge),hi=top(edge),lo=Math.min(hi-.07,low(edge)),p=edge*L;
        const pts=[[side*w*.951,hi,p],[side*(w*1.022),hi-.11,p],[side*(w*1.003),lo+(hi-lo)*.66,p],[side*(w*.973),lo+(hi-lo)*.40,p],[side*w*.949,lo,p]];
        for(let k=1;k<pts.length;k++){
          const a=pts[k-1],b=pts[k],off=v=>[v[0],v[1],v[2]+.012];
          quad(d.panel,0x42484c,a,b,off(b),off(a));
        }
      }
    }
    if(id==="kcar_box"&&side<0)beam(s,trim,[side*W, B-.084,rearDoor*L],[side*W,B-.084,tail*L+.04],.025);
    if(!["truck_1t","kcar_box"].includes(id)){
      const z=id==="sedan_l"?-.52:id==="suv_c"?-.61:back+.04,q=cap(z),to=[side*q[1],q[0]-.058,z*L],from=[side*width(z-.07)*.948,B+.018,(z-.07)*L];
      beam(s,id==="suv_c"?chrome:windowEdge,from,to,id==="sedan_l"?.065:.052);
    }
    if(id!=="truck_1t"){
      for(const d of doors){
        // A different stamped character line on each door, following the actual panel when opened.
        const pts=[];
        for(let i=0;i<5;i++){
          const z=d.a+(d.b-d.a)*i/4,y=top(z),v=low(z),x=side*width(z);
          const frac=id==="sedan_c"?.56+.23*(1-Math.abs(z+.08)*1.7):id==="suv_mid"||id==="suv_c"?.52:.72;
          pts.push([x*.991,v+(y-v)*frac,z*L]);
        }
        for(let i=1;i<pts.length;i++){
          const a=pts[i-1],b=pts[i],low=p=>[p[0]-side*.019,p[1]-.038,p[2]];
          quad(d.panel,col,a,b,low(b),low(a));
          for(let k=d.panel.c.length-18;k<d.panel.c.length;k++)d.panel.c[k]*=.79;
        }
      }
    }
    const mirror=doors[0].panel;
    beam(mirror,trim,[side*W*.96,B+.015,frontDoor*L-.035],[side*(W+.045),B+.07,frontDoor*L-.044],.043);
    const mx=side*(W+.089),mz=frontDoor*L-.065;
    loft(mirror,col,[-.094,.009,.088].map((off,i)=>{const w=i===1?.098:.073,h=i===1?.056:.033;return [[mx-w,B+.089-h,mz+off],[mx-w,B+.089+h,mz+off],[mx+w,B+.089+h,mz+off],[mx+w,B+.089-h,mz+off]];}));
    const archColor=style.boxy?trim:col;
    for(const axle of [rearAxle,frontAxle]){
      for(let i=0;i<8;i++){
        const point=t=>[side*(W+.008),R+(R+.062)*Math.sin(t),axle*L+(R+.062)*Math.cos(t)];
        beam(s,archColor,point(i*Math.PI/8),point((i+1)*Math.PI/8),style.boxy?.066:.040);
      }
      wheel(s,side*(W-.091),R,axle*L,R,.20,side,id);
    }
    if(style.truck)box(s,trim,side*W*.95,rocker+.05,.46*L,.086,.07,.66);
    else box(s,trim,side*W*.94,rocker,0,.065,.066,Math.max(.4,(frontAxle-rearAxle)*L-2*R));
  }
  for(const d of doorData){
    const mesh=part(g,"door-"+d.idx,d.panel,d.pivot);
    mesh.userData.side=d.side;
    mesh.userData.mode=id==="kcar_box"&&d.idx===3?"slide":"swing";
  }
  // Closed bonnet and boot sections stop at the cabin; an open door reveals the cabin floor.
  for(let i=1;i<zz.length;i++){
    const a=zz[i-1],b=zz[i],mid=(a+b)/2;
    if(mid>tail&&mid<hood||style.truck&&mid<tail)continue;
    const cross=z=>{const w=width(z),h=top(z);
      const camber=Math.min(1,(1-Math.abs(z))/.16),fall=.027;
      return [[-w*.947,h,longitudinal(z)],[-w*.69,h+.035*camber,longitudinal(z,.69)],[0,h+(.039+fall)*camber,longitudinal(z,0)],[w*.69,h+.035*camber,longitudinal(z,.69)],[w*.947,h,longitudinal(z)]];};
    const r=cross(a),t=cross(b);for(let k=0;k<r.length-1;k++)quad(s,col,r[k],r[k+1],t[k+1],t[k]);
  }
  for(const end of [-1,1]){
    if(style.truck&&end<0)continue;
    const w=width(end),h=top(end),sections=[-1,-.69,0,.69,1];
    const row=(x,y,scale,dz)=>[x*w*scale,y,longitudinal(end,x)+end*dz];
    for(let i=1;i<sections.length;i++){
      const a=sections[i-1],b=sections[i],rows=[[rocker,.913,0],[rocker+(h-rocker)*.4,.944,0],[rocker+(h-rocker)*.66,.965,.001],[h-.11,.990,.002],[h,.947,0]];
      for(let k=1;k<rows.length;k++)quad(s,k===1?trim:col,row(a,...rows[k-1]),row(b,...rows[k-1]),row(b,...rows[k]),row(a,...rows[k]));
    }
  }
  box(s,trim,0,rocker+.035,(frontDoor+rearDoor)*L/2,W*1.80,.07,(frontDoor-rearDoor+.12)*L);
  box(s,trim,0,B-.165,(hood-.105)*L,W*1.61,.125,.27);
  const panel=part(g,"windscreen",windscreen);panel.material=laminatedGlass;
  for(const side of [-1,1]){
    const [y,w]=cap(hood);
    beam(s,trim,[side*w*.86,y+.011,(hood-.013)*L],[side*w*.21,y+.026,(hood-.045)*L],.020);
  }
  slots.forEach(([x,y,z])=>cushion(s,x,y,z,spec.id==="truck_1t"?.34:W*.43));
  const [x,y,z]=slots[0];const radius=.148;
  for(let i=0;i<9;i++){
    const p=a=>[x+radius*Math.cos(a),y+.36+radius*Math.sin(a),z+.35+Math.sin(a)*.032];
    beam(s,trim,p(i*2*Math.PI/9),p((i+1)*2*Math.PI/9),.026);
  }
  if(style.boxy&&id!=="kcar_box")for(const side of [-1,1]){
    const x=side*W*.69,ends=[back+.063,crown,front-.075];
    for(let i=1;i<ends.length;i++){
      const a=ends[i-1],b=ends[i],roof=z=>cap(z)[0]-.026;
      const atop=[x,roof(a)+.031,a*L],btop=[x,roof(b)+.031,b*L];
      const foot=(p,dir)=>[p[0],p[1]-.037,p[2]+dir*.055];
      beam(s,chrome,atop,btop,.034);
      if(i===1)beam(s,trim,foot(atop,-1),atop,.040);
      if(i===ends.length-1)beam(s,trim,foot(btop,1),btop,.040);
    }
  }
  if(style.boxy){
    // A pressed lip follows the top of the tailgate, with curved corners flush against the roof.
    const colors=id==="kcar_box"?col:rgb(col).clone().multiplyScalar(.78).getHex();
    const xEnd=cap(back)[1]*.99,sag=.044,z=back*L;
    for(let i=0;i<6;i++){
      const a=-1+i/3,b=a+1/3;
      const p=(x,t)=>[x*xEnd,cap(back)[0]-.003-sag*x*x-.023*t,z+.029-(1-.37*x*x)*.094*t];
      quad(s,colors,p(a,0),p(b,0),p(b,1),p(a,1));
    }
  }
  if(id===policeID){
    for(const side of [-1,1]){
      const lens=shape(),color=side>0?0xde333d:0x2363c5;
      box(s,color,side*.35,1.735,.04,.68,.10,.26);
      box(lens,color,side*.35,1.735,.04,.684,.103,.264);
      part(g,side>0?"patrol-red":"patrol-blue",lens).visible=false;
    }
  }else koreanFascia(id,s,W,L,top(1),top(-1),col,!!design);
  if(design)design.deck();
  for(const side of [-1,1]){
    // Lamp lenses turn the corner onto the fender. The side surface bows out over the tyre.
    const tailZ=-.90;
    const tailFace=(z,y)=>[side*width(z)*.992,top(z)+y,longitudinal(z)];
    quad(s,0x932635,tailFace(-.99,-.08),tailFace(-.99,-.16),tailFace(tailZ,-.118),tailFace(tailZ+.015,-.056));
    if(!style.truck){
      const va=[side*W*.57,top(.94)+.048,.94*L],vb=[side*W*.69,top(hood)+.046,hood*L];
      beam(s,col,va,vb,.021);
    }
  }
  if(id==="truck_1t"){
    (open?openBed:pack?packer:cargo)(s,W,L,H);
    box(s,0x31383e,0,.51,-L*.32,W*1.2,.19,L*1.28);
    for(const side of [-1,1]){
      box(s,trim,side*W*.86,.60,-L*.60,.22,.10,.83);
      box(s,0x7d8284,side*W*.77,.46,-.38,.22,.29,.54);
    }
  }
  // 경광등은 칠하지 않는 부품("beacon"): "body"면 paintNormals 반사 배율(옆 0.8, 위 1.09)로 색이 교통 셰이더 경광등 판별 범위(±0.03) 밖으로 나가 밤에도 켜지지 않았음
  // [BLDG-A] V43 지붕 경광등을 지붕 폭 가까이(반쪽 .76 m, 높이 .16 m)로 키우고 뒤 윗모서리에 빨강,파랑 등 한 쌍을 더함: 밤에 약해 보였음(gpu-a 1212-y 1).
  // 셰이더는 그대로(켜진 쪽 색,밝기는 셰이더가 정함), 빛나는 면적만 약 2배(경광등 면 0.885 -> 1.893 ㎡, 폭 1.1 -> 1.76 m). 왼쪽 빨강, 오른쪽 파랑(셰이더가 옆으로 번갈아 켬)
  if(amb){const bc=shape();box(bc,0xcb1919,-.4,H+.09,.1,.76,.16,.3);box(bc,0x2759c4,.4,H+.09,.1,.76,.16,.3);box(bc,0xcb1919,-(W-.22),H-.12,-L+.03,.3,.16,.06);box(bc,0x2759c4,W-.22,H-.12,-L+.03,.3,.16,.06);part(g,"beacon",bc);for(const side of [-1,1])box(s,0xd52b2b,side*(W+.004),B-.05,-.3,.012,.14,3);}
  if(id==="sedan_mid"){box(s,0xf6df92,0,H+.072,-.04,.42,.135,.18);box(s,trim,0,H+.02,-.04,.46,.04,.21);}
  part(g,"body",s);return slots;
}
const koreanCars=new Set(["sedan_c","suv_c","sedan_l","suv_mid","kcar_box","sedan_mid","truck_1t"]);
// Each fascia is drawn in its own orthographic front elevation, then formed around the
// convex bumper. Thin lenses, radiator openings, intake vanes and the plated rims all
// have separate depths. This preserves the identity at oblique angles with a single material.
function koreanFascia(id,s,W,L,h,t,paint,design){
  const dark=0x161a1f, graphite=0x373d43, smoke=0x53616d, sil=0x9fadb6, ice=0xe5f4fd;
  const square=["kcar_box","suv_c","suv_mid"].includes(id);
  let back=false,depth=.043;
  const point=(x,y)=>{
    const sign=back?-1:1,top=back?t:h;
    const bow=(square?.095:.16)*Math.min(1,Math.abs(x)/(.947*(square?.935:id==="truck_1t"?.955:.893)))**3;
    return [x*W,y*top,sign*(L-bow+depth)];
  };
  function polygon(c,points){
    const v=points.map(([x,y])=>point(x,y));for(let i=1;i<v.length-1;i++)tri(s,c,v[0],v[i],v[i+1]);
  }
  // Ruled strips follow the bumper curve even when almost two metres wide.
  function band(c,x0,x1,bot,top,z=0){
    const previous=depth;depth+=z;
    const steps=Math.max(1,Math.ceil(Math.abs(x1-x0)/.115));
    for(let i=0;i<steps;i++){
      const a=x0+(x1-x0)*i/steps,b=x0+(x1-x0)*(i+1)/steps;
      const val=(v,x)=>typeof v==="function"?v(x):v;
      polygon(c,[[a,val(bot,a)],[b,val(bot,b)],[b,val(top,b)],[a,val(top,a)]]);
    }
    depth=previous;
  }
  function trace(c,points,thick,z=0){
    depth+=z;
    for(let i=1;i<points.length;i++){
      const [ax,ay]=points[i-1],[bx,by]=points[i],n=Math.max(1,Math.ceil(Math.abs(ax-bx)/.14));
      const dx=(bx-ax)*W,dy=(by-ay)*(back?t:h),len=Math.hypot(dx,dy)||1;
      const nx=-dy/len*thick*.5/W,ny=dx/len*thick*.5/(back?t:h);
      for(let j=0;j<n;j++){
        const x=ax+(bx-ax)*j/n,y=ay+(by-ay)*j/n,xx=ax+(bx-ax)*(j+1)/n,yy=ay+(by-ay)*(j+1)/n;
        quad(s,c,point(x-nx,y-ny),point(xx-nx,yy-ny),point(xx+nx,yy+ny),point(x+nx,y+ny));
      }
    }
    depth-=z;
  }
  function mirrored(fn){for(const side of [-1,1])fn(side);}
  function flank(k,c,points,z=0){depth+=z;polygon(c,points.map(([x,y])=>[k*x,y]));depth-=z;}
  function lamps(k,points,width=.026){
    trace(0x7b95a6,points.map(([x,y])=>[k*x,y]),width*1.6,.063);
    trace(ice,points.map(([x,y])=>[k*x,y]),width,.069);
  }
  function plate(y,taxi=false){
    const v=point(0,y),z=v[2]+(back?-.04:.04);
    box(s,trim,0,v[1],z,.385,.095,.018);
    box(s,taxi?0xf3ce6b:0xe0e4df,0,v[1],z+(back?-.012:.012),.36,.079,.014);
    if(design){
      // The embossed marks only need their visible front faces.
      for(let i=-3;i<=3;i++){
        const x=i*.036, w=i===-1?.013:.007, y=v[1], d=z+(back?-.025:.025);
        quad(s,0x34414a,[x-w,y-.018,d],[x+w,y-.018,d],[x+w,y+.018,d],[x-w,y+.018,d]);
      }
    }else for(let i=0;i<7;i++)box(s,0x34414a,(i-3)*.036,v[1],z+(back?-.022:.022),i===2?.026:.014,.035,.005);
  }
  function grille(w,low,high,pattern){
    const shrink=x=>(Math.max(0,Math.abs(x)/w-.80)/.20)**2;
    band(dark,-w,w,x=>low+.048*shrink(x),x=>high-.044*shrink(x),.007);
    depth+=.023;
    if(pattern==="mesh"){
      const dx=.095,dy=.056;
      for(let j=0;j<Math.floor((high-low-.06)/dy);j++){
        const y=low+.035+dy*j;
        for(let i=0;i<Math.floor(2*w/dx)-1;i++){
          const x=-w+.065+i*dx+(j%2)*dx*.46;
          if(y<low+.035+.045*shrink(x)||y>high-.035-.045*shrink(x))continue;
          polygon(j%2?0x87919a:0x6b7680,[[x,y+dy*.44],[x+dx*.45,y],[x+dx*.87,y+dy*.44],[x+dx*.44,y+dy*.22]]);
        }
      }
    }else if(pattern==="vanes"&&!(design&&id.startsWith("sedan"))){
      for(let j=1;j<=3;j++)band(graphite,-w*.92,w*.92,low+(high-low)*j/4,low+(high-low)*j/4+.014);
    }
    depth-=.023;
  }
  if(id==="sedan_c"){
    // Upper brow and dark corner pods read independently of the trapezoid below.
    band(0x253044,-.79,.79,.845,.881,.013);
    grille(.77,.30,.752,"vanes");
    mirrored(k=>{
      flank(k,graphite,[[.58,.75],[.79,.88],[.87,.73],[.83,.43],[.69,.44],[.57,.62]],.038);
      flank(k,0x141c29,[[.61,.728],[.79,.832],[.82,.77],[.79,.53],[.67,.54]],.042);
      lamps(k,[[.43,.866],[.705,.868],[.863,.952]],.024);
      lamps(k,[[.67,.708],[.752,.729]],.023);
      flank(k,paint,[[.56,.30],[.83,.31],[.84,.49],[.69,.49]],.042);
    });
    plate(.55);
  }else if(id==="sedan_l"){
    // Wide oval diamond intake, low bright lip and uninterrupted horizon lamp.
    const limit=x=>Math.max(0,(Math.abs(x)-.69)/.15)**2;
    band(sil,-.85,.85,x=>.26+.115*limit(x),x=>.751-.122*limit(x),.008);
    depth+=.018;grille(.828,.284,.73,"mesh");depth-=.018;
    band(dark,-.86,.86,x=>.852+.035*limit(x),x=>.896+.035*limit(x),.017);
    trace(ice,[[-.86,.912],[-.61,.866],[0,.858],[.61,.866],[.86,.912]],.021,.038);
    plate(.51);
  }else if(id==="sedan_mid"){
    trace(windowEdge,[[-.91,.97],[-.71,.91],[0,.873],[.71,.91],[.91,.97]],.037,.023);
    trace(ice,[[-.91,.97],[-.71,.91],[0,.873],[.71,.91],[.91,.97]],.018,.043);
    grille(.77,.29,.79,"vanes");
    mirrored(k=>{
      flank(k,0x293038,[[.55,.78],[.78,.841],[.88,.77],[.86,.52],[.74,.48]],.042);
      for(let n=0;n<3;n++)flank(k,smoke,[[.631+n*.047,.727],[.65+n*.046,.758],[.68+n*.046,.743],[.652+n*.046,.704]],.054);
      trace(sil,[[k*.57,.78],[k*.73,.45],[k*.835,.329]],.039,.063);
      flank(k,paint,[[.62,.314],[.85,.30],[.88,.35],[.72,.438]],.055);
    });plate(.57,true);
  }else if(id==="suv_c"){
    // Long body-colour plinth above the skid plate, DRLs turning vertically at the corners.
    band(0x453f38,-.85,.85,.844,.875,.015);
    band(0x605f58,-.81,.81,.740,.760,.017);
    grille(.84,.56,.698,"plain");
    grille(.69,.267,.449,"vanes");
    mirrored(k=>{
      flank(k,trim,[[.59,.695],[.77,.90],[.86,.944],[.88,.79],[.814,.48],[.726,.48]],.034);
      lamps(k,[[.12,.863],[.63,.866],[.806,.899],[.74,.672]],.025);
      flank(k,sil,[[.49,.56],[.77,.56],[.84,.337],[.69,.352],[.61,.462]],.048);
      flank(k,0x38434c,[[.72,.595],[.82,.642],[.806,.49],[.72,.484]],.058);
    });plate(.59);
  }else if(id==="suv_mid"){
    grille(.73,.59,.894,"mesh");
    grille(.63,.27,.47,"vanes");
    mirrored(k=>{
      flank(k,0x191f26,[[.604,.907],[.844,.931],[.856,.538],[.797,.456],[.64,.516]],.040);
      for(let j=0;j<3;j++)flank(k,smoke,[[.681,.827-j*.095],[.755,.844-j*.095],[.755,.775-j*.095],[.683,.764-j*.095]],.056);
      lamps(k,[[.43,.887],[.799,.898],[.793,.555],[.757,.494]],.030);
      flank(k,sil,[[.44,.28],[.78,.288],[.81,.416],[.70,.405],[.655,.344],[.47,.339]],.045);
    });plate(.52);
  }else if(id==="kcar_box"){
    // Rounded blank upper panel and two separate graphite, C-shaped lamp housings.
    const v=x=>Math.max(0,(Math.abs(x)-.46)/.18);
    band(0x373e40,-.67,.67,x=>.611+.038*v(x),x=>.898-.026*v(x),.015);
    band(paint,-.644,.644,x=>.631+.044*v(x),x=>.882-.039*v(x),.028);
    for(const y of [.686,.735,.782])band(0x7e8c87,-.48,.48,y,y+.011,.043);
    mirrored(k=>{
      flank(k,dark,[[.57,.895],[.759,.97],[.853,.912],[.855,.641],[.734,.571],[.572,.572],[.615,.712]],.038);
      flank(k,smoke,[[.642,.857],[.746,.914],[.795,.859],[.779,.727],[.654,.727]],.054);
      lamps(k,[[.605,.598],[.744,.622],[.808,.706],[.815,.849],[.763,.919]],.031);
      trace(chrome,[[k*.621,.665],[k*.749,.688]],.022,.061);
    });
    grille(.71,.28,.466,"mesh");plate(.535);
  }else{
    // The 1-ton truck's narrow cab face, tall wrapped lenses and full-width grey bumper.
    band(0x747a7c,-.88,.88,.29,.456,.02);
    grille(.49,.456,.61,"vanes");
    mirrored(k=>{
      flank(k,trim,[[.55,.91],[.72,.997],[.855,.908],[.826,.64],[.728,.55],[.587,.599]],.026);
      flank(k,chrome,[[.608,.883],[.728,.941],[.794,.864],[.762,.69],[.657,.636],[.59,.689]],.043);
      flank(k,ice,[[.618,.84],[.728,.915],[.76,.85],[.712,.723],[.627,.703]],.055);
      flank(k,0xe4a548,[[.603,.674],[.751,.73],[.73,.661],[.611,.633]],.059);
      lamps(k,[[.663,.371],[.788,.383]],.041);
    });plate(.47,true);
  }
  if(design)intake(id,{flank,trace,lamps});
  // No maker badges: real brand emblems are left off the stamped face.
  function badge(){}
  badge(id==="kcar_box"?.78:id==="truck_1t"?.80:.962);
  back=true;depth=.038;
  if(id==="truck_1t")return;
  if(id==="kcar_box"){
    mirrored(k=>{
      flank(k,0x292b31,[[.59,.99],[.81,.98],[.90,.90],[.89,.77],[.81,.60],[.60,.59]],.018);
      const hook=[[.61,.95],[.74,.95],[.781,.916],[.781,.669],[.744,.624],[.61,.624]];
      trace(red,hook.map(([x,y])=>[k*x,y]),.032,.047);
      for(const y of [.66,.826])flank(k,0xa82e35,[[.633,y],[.716,y],[.731,y+.081],[.638,y+.081]],.044);
      for(const y of [.757,.782])trace(sil,[[k*.603,y],[k*.81,y],[k*.856,y+.014]],.014,.052);
    });
  }else if(id==="suv_mid"){
    mirrored(k=>{
      flank(k,0x392c34,[[.56,.979],[.83,.968],[.858,.938],[.851,.61],[.76,.60],[.75,.872],[.686,.87],[.68,.591],[.59,.595]],.024);
      trace(red,[[k*.60,.945],[k*.676,.934],[k*.672,.619]],.032,.051);
      trace(red,[[k*.707,.944],[k*.81,.931],[k*.812,.626]],.034,.051);
    });
    band(0x3c4145,-.83,.83,.29,.37,.022);
    band(sil,-.72,.72,.295,.319,.035);
  }else if(id==="suv_c"||id==="sedan_c"){
    mirrored(k=>{
      const x=id==="sedan_c"?.70:.74;
      flank(k,0x452d33,[[x-.11,.94],[x+.10,.92],[x+.105,.66],[x+.015,.583],[x-.06,.65]],.012);
      trace(red,[[k*(x-.07),.92],[k*(x+.066),.904],[k*(x+.059),.641]],.037,.04);
    });
  }else{
    trace(0x482c32,[[-.84,.89],[-.72,.84],[0,.817],[.72,.84],[.84,.89]],.063,.018);
    trace(red,[[-.84,.89],[-.72,.84],[0,.817],[.72,.84],[.84,.89]],.026,.043);
    if(id==="sedan_mid")mirrored(k=>trace(red,[[k*.79,.868],[k*.79,.686]],.031,.04));
  }
  if(design)valance(id,{trace,flank});
  // The tailgate recess, low reflectors and badge should still read at a rear quarter angle.
  badge(id==="sedan_l"||id==="sedan_mid"?.739:.858);
  if(square)band(graphite,-.272,.272,.47,.641,.016);
  mirrored(k=>trace(0x9b3034,[[k*.66,.343],[k*.80,.350]],.020,.042));
  plate(.57,id==="sedan_mid");
}
function cargo(s,W,L,H){
  const front=.19*L,rear=-.985*L,low=.83,top=2.54,z=(front+rear)/2,d=front-rear;
  box(s,0xe2e4e2,0,(low+top)/2,z,W*1.99,top-low,d);
  for(const side of [-1,1]){
    for(let i=0;i<3;i++)box(s,0xc7ad68,side*(W+.012),low+.080,rear+(i+.55)*d/3,.018,.04,.19);
    for(const y of [low+.04,top-.04])box(s,chrome,side*W,y,z,.038,.065,d);
    for(const p of [front-.04,rear+.04])box(s,chrome,side*W,(low+top)/2,p,.04,top-low,.074);
    for(let j=0;j<4;j++)box(s,0xc4cccd,side*(W+.005),(low+top)/2,rear+d*(j+1)/5,.016,top-low-.13,.023);
    box(s,chrome,side*.35,(low+top)/2,rear-.025,.032,top-low-.125,.045);
    box(s,trim,side*.36,1.30,rear-.051,.18,.040,.038);
    box(s,red,side*.64,.65,rear-.015,.18,.105,.05);
  }
  box(s,trim,0,(low+top)/2,rear-.01,.015,top-low,.018);
}
// 1톤 화물차 낮은 적재함: 바닥판, 알루미늄 옆,뒷문(가로 골 2줄, 기둥 3개), 앞판과 운전석 뒤 보호대 틀
function openBed(s,W,L){
  const front=.19*L,rear=-.985*L,z=(front+rear)/2,d=front-rear,alu=0xc6cbcf,rib=0x8f969b,lo=.83,hi=1.27,m=(lo+hi)/2;
  box(s,0x55595c,0,lo+.03,z,W*1.99,.07,d);
  for(const side of [-1,1]){
    box(s,alu,side*(W-.02),m,z,.04,hi-lo,d);
    for(const y of [lo+.15,hi-.12])box(s,rib,side*(W+.004),y,z,.012,.028,d);
    for(let i=0;i<4;i++)box(s,rib,side*(W+.006),m,rear+.03+i*(d-.06)/3,.03,hi-lo+.02,.05);
    box(s,rib,side*W*.9,(hi+2.)/2,front-.05,.05,2.-hi,.05);
    box(s,red,side*.64,.65,rear-.015,.18,.105,.05);
  }
  box(s,alu,0,m,rear+.02,W*1.99,hi-lo,.04);
  for(const y of [lo+.15,hi-.12])box(s,rib,0,y,rear-.004,W*1.99,.028,.012);
  box(s,alu,0,(lo+1.62)/2,front-.03,W*1.99,1.62-lo,.05);
  box(s,rib,0,1.98,front-.05,W*1.84,.05,.05);
  for(let i=1;i<4;i++)box(s,rib,(i/2-1)*W*.9,(1.62+1.98)/2,front-.05,.03,.36,.03);
}
// 압축 수거차 적재함: 모서리를 깎은 단면을 앞뒤로 이은 몸통, 아래가 비스듬히 올라간 뒤 문짝, 어두운 투입구, 유압 실린더, 뒤 발판
function packer(s,W,L){
  const ring=(z,y0,y1,w=W*.99)=>[[-w,y0,z],[-w,y1-.22,z],[-w*.8,y1,z],[w*.8,y1,z],[w,y1-.22,z],[w,y0,z]].reverse();
  const f=.19*L,r=-.8*L,e=-1.05*L,body=0xf2f4f7,dk=0x1c1f22,mt=0x6c7378;
  loft(s,body,[ring(f,.83,2.18),ring(r,.83,2.24)]);
  loft(s,body,[ring(r,.83,2.3,W),ring(r-.25,.9,2.28,W),ring(e,1.25,2.12,W*.97)]);
  quad(s,dk,[-W*.7,1.0,e-.06],[W*.7,1.0,e-.06],[W*.72,1.5,e+.005],[-W*.72,1.5,e+.005]);
  box(s,mt,0,.86,r,W*2.02,.06,.06);
  for(const side of [-1,1]){
    box(s,mt,side*(W+.01),1.5,(f+r)/2,.02,.05,f-r);
    beam(s,0x9aa1a6,[side*(W+.04),1.0,r+.1],[side*(W+.04),2.05,r-.32],.07);
    box(s,red,side*.72,1.14,e+.02,.12,.18,.05);
  }
  box(s,mt,0,.6,e+.12,W*1.7,.05,.32);
}
// 고속,시외버스(교통 전용 변형, shuttle 키에 finish "coach"): 일반 하이데크 관광형 모양, 상표,회사 표시 없음, 치수 추정(길이 11.9 m, 폭 2.38 m, 높이 3.45 m).
// 흰 차체(인스턴스 색이 차체색), 짙은 틴트 유리(교통 셰이더의 버스 창 판정 c.b > .1을 피함), 앞 위 행선 표시판(셰이더 LED 띠 y 2.66),
// 오른쪽(-x) 앞문 하나, 축 사이 짐칸 문 줄눈, 앞 거울 2개. 폭 반 1.19 m라 옆면은 셰이더 버스 판정(|x| > 1.2) 밖.
function coach(g){
  const s=shape(),W=1.19,F=5.95,R=-5.95,H=3.45,wh=0xeef0f2,tg=0x1e262c,dk=0x23272b,gr=0x8c949c;
  for(const side of [-1,1]){
    const x=side*W;
    quad(s,wh,[x,.4,R],[x,.4,F],[x,1.78,F],[x,1.78,R]);
    quad(s,tg,[x,1.78,R+.25],[x,1.78,F-.35],[x,3.02,F-.55],[x,3.02,R+.25]);
    quad(s,wh,[x,3.02,R],[x,3.02,F-.55],[x,3.2,F-.6],[x,3.2,R]);
    box(s,gr,x+side*.006,1.28,(R+F)/2,.012,.16,F-R-.4);
    for(let z=R+.9;z<F-.8;z+=1.42)box(s,dk,x+side*.005,2.4,z,.012,1.24,.07);
    for(const z of [-1.6,.1,1.8])box(s,dk,x+side*.006,.98,z,.012,.95,.03);
    box(s,dk,x+side*.006,1.48,(-1.6+1.8)/2,.012,.03,3.4);
    for(const z of [4.3,-3.0])wheel(s,side*1.06,.52,z,.52,.3,side,"bus");
    beam(s,dk,[x,2.7,F-.2],[side*1.38,2.55,F+.25],.05);box(s,dk,side*1.4,2.25,F+.27,.08,.42,.16);
  }
  box(s,dk,-W-.006,1.62,5.0,.012,2.45,1.05);box(s,tg,-W-.01,2.15,5.0,.012,1.2,.9);
  quad(s,wh,[-W,3.2,R],[W,3.2,R],[W*.92,H,R+.2],[-W*.92,H,R+.2]);
  quad(s,wh,[W,3.2,F-.6],[-W,3.2,F-.6],[-W*.92,H,F-.8],[W*.92,H,F-.8]);
  for(const side of [-1,1])quad(s,wh,[side*W,3.2,R],[side*W,3.2,F-.6],[side*W*.92,H,F-.8],[side*W*.92,H,R+.2]);
  quad(s,wh,[-W*.92,H,R+.2],[W*.92,H,R+.2],[W*.92,H,F-.8],[-W*.92,H,F-.8]);
  quad(s,wh,[-W,.4,F],[W,.4,F],[W,1.3,F],[-W,1.3,F]);
  quad(s,tg,[-W,1.3,F],[W,1.3,F],[W,2.52,F-.22],[-W,2.52,F-.22]);
  quad(s,dk,[-W,2.52,F-.22],[W,2.52,F-.22],[W,2.82,F-.3],[-W,2.82,F-.3]);
  quad(s,wh,[-W,2.82,F-.3],[W,2.82,F-.3],[W,3.2,F-.6],[-W,3.2,F-.6]);
  for(const side of [-1,1])tri(s,wh,[side*W,1.78,F],[side*W,1.3,F],[side*W,2.52,F-.22]),quad(s,wh,[side*W,1.78,F],[side*W,2.52,F-.22],[side*W,3.2,F-.6],[side*W,3.02,F-.55]);
  box(s,dk,0,.62,F+.03,W*1.9,.4,.06);box(s,0x2c3136,0,.95,F+.02,1.2,.22,.04);
  for(const side of [-1,1]){box(s,lamp,side*.86,.95,F+.03,.36,.14,.04);box(s,red,side*1.0,1.05,R-.03,.16,.36,.04);box(s,0xf0a020,side*1.0,.8,R-.03,.16,.12,.04);}
  quad(s,wh,[W,.4,R],[-W,.4,R],[-W,3.2,R],[W,3.2,R]);
  box(s,tg,0,2.45,R-.02,1.7,.75,.03);box(s,dk,0,2.95,R-.02,1.2,.28,.03);box(s,dk,0,.95,R-.02,1.5,.55,.03);box(s,dk,0,.55,R-.03,W*1.9,.3,.06);
  box(s,0x2a2d31,0,.42,0,W*1.9,.08,F-R-.3);
  part(g,"body",s);return [];
}
function shuttle(g,spec){
  const W=1.25,L=5,H=3.10,slots=seatList("shuttle",spec,H,W,L);
  g.userData.wheelContact={front:2.9,rear:-2.8,track:2.16};
  const {gates,sill,lintel,share}=FleetShuttle;
  // If the atlas is still downloading, these inexpensive buffers preserve the body, glass and door openings.
  // FleetShuttle fills the same five GPU geometries from the original textured mesh when it is ready.
  const shell=shape(),interior=shape(),white=0xe7e8e2,blue=0x304d8e;
  const top=(x,z)=>[x,2.89,z],base=(x,z)=>[x,.35,z];
  for(const side of [-1,1]){
    const x=side*W,bounds=[-4.92,-.75,...(side<0?gates.flat():[]),4.83].sort((a,b)=>a-b);
    for(let i=1;i<bounds.length;i++){
      const a=bounds[i-1],b=bounds[i],mid=(a+b)/2;
      if(side<0&&gates.some(([lo,hi])=>mid>lo&&mid<hi))continue;
      quad(shell,mid<-.75?blue:white,base(x,a),base(x,b),[x,1.65,b],[x,1.65,a]);
      quad(shell,glass,[x,1.65,a],[x,1.65,b],[x,2.75,b],[x,2.75,a]);
      quad(shell,white,[x,2.75,a],[x,2.75,b],top(x,b),top(x,a));
    }
    for(const a of [-2.8,2.9])wheel(shell,side*1.12,.49,a,.49,.24,side,"bus");
  }
  for(const end of [-1,1]){
    const z=end*4.88;
    quad(shell,end>0?white:blue,base(-W,z),base(W,z),[W,1.45,z],[-W,1.45,z]);
    quad(shell,glass,[-W,1.45,z],[W,1.45,z],top(W,z),top(-W,z));
  }
  quad(shell,white,top(-W,-4.92),top(W,-4.92),top(W,4.83),top(-W,4.83));
  share(part(g,"body",shell));
  for(const [gate,[a,b]] of gates.entries()){
    const center=(a+b)/2;
    for(const side of [-1,1]){
      const panel=shape(),hinge=side<0?a:b;
      box(panel,trim,-W+.023,(sill+lintel)/2,(hinge+center)/2,.046,lintel-sill,Math.abs(center-hinge));
      share(part(g,"bus-door-"+gate+"-"+side,panel,[-W,sill,hinge]));
    }
    for(let j=0;j<3;j++)box(interior,j?0x737c79:0xb8ae71,-W+.09+.14*j,.38+.10*j,center,.18,.07,b-a);
    beam(interior,0xcdaf64,[-W+.21,.54,a+.04],[-W+.21,2.16,a+.04],.036);
  }
  box(interior,0x464b4a,.12,.61,-.13,1.86,.10,9.28);
  slots.forEach(([x,y,z])=>cushion(interior,x,y,z,.46));
  part(g,"shuttle-interior",interior);
  return slots;
}
function scooter(g,spec,finish){
  g.userData.wheelContact={front:.655,rear:-.66,track:0};
  // finish "dlv": 배달 스쿠터(교통 전용 변형): 뒤 짐받이 위 배달통, 흰 차체라 인스턴스 색이 통,차체 색이 된다
  // finish "cub" (2026-12-12): 지방 읍,면의 오래된 125cc 출퇴근,농사용 오토바이(교통 전용 일반 모델): 짙은 빨강 차체, 굵은 철제 뒤 짐받이와 플라스틱 상자,
  // 앞 철망 바구니, 앉은 사람. 인스턴스 색은 사람까지 물들이므로 색을 구워 넣고 흰색(무색)으로 그린다. 상표,글자 없음
  // cub 차체 0x8e2a14: 파랑 성분이 초록의 0.6배 아래라 교통 셰이더 미등 색 판별(r > 3g, b > 0.6g)에 걸리지 않는다
  const dl=finish==="dlv",cub=finish==="cub",s=shape(),col=dl?0xf2f4f7:cub?0x8e2a14:finish??0xe6e8e6;
  const pod=(paint,rows)=>{
    const sections=rows.map(([z,w,y,h])=>[[-w*.64,y,z],[-w,y+h*.44,z],[-w*.8,y+h*.85,z],[0,y+h,z],[w*.8,y+h*.85,z],[w,y+h*.44,z],[w*.64,y,z]]);
    loft(s,paint,sections);
  };
  for(const z of [-.66,.655]){
    for(const side of [-1,1])wheel(s,side*.036,.252,z,.252,.08,side,"scooter_125");
  }
  pod(col,[[-.89,.10,.47,.18],[-.64,.216,.40,.31],[-.23,.221,.30,.39],[.04,.17,.22,.21],[.38,.20,.23,.26],[.55,.185,.40,.43],[.69,.13,.58,.24]]);
  pod(trim,[[-.77,.12,.73,.07],[-.56,.184,.76,.092],[-.32,.193,.71,.096],[-.18,.171,.66,.10],[.07,.14,.67,.075]]);
  pod(col,[[.33,.22,.43,.54],[.52,.239,.49,.53],[.69,.18,.63,.32],[.75,.08,.68,.17]]);
  pod(glass,[[.42,.15,.96,.155],[.57,.17,.91,.084]]);
  for(const side of [-1,1]){
    const panel=(color,p)=>{const v=p.map(([x,y,z])=>[side*x,y,z]);for(let j=1;j<v.length-1;j++)tri(s,color,v[0],v[j],v[j+1]);};
    panel(col,[[.17,.80,.65],[.241,.78,.53],[.237,.59,.36],[.18,.41,.12],[.164,.56,.42]]);
    panel(trim,[[.183,.535,.39],[.168,.33,.26],[.169,.29,-.24],[.188,.37,-.28]]);
    beam(s,0x34383d,[side*.18,.342,.22],[side*.20,.35,-.24],.044);
    // The 125cc scooter's pair of swept lamp buckets is proud of the front cowl, with a
    // dark rim around each reflector, a divided projector and a two-stroke DRL.
    const nose=(x,y,d=0)=>[x,y,.808-.148*(x/.23)**2+d];
    const lens=(color,coords,d)=>panel(color,coords.map(([x,y])=>nose(x,y,d)));
    const brow=[[.014,.803],[.055,.852],[.130,.891],[.222,.918],[.210,.853],[.148,.778],[.045,.748]];
    lens(0x202c36,brow,.002);
    lens(0x758a9b,[[.030,.803],[.073,.842],[.154,.865],[.198,.883],[.176,.829],[.122,.791],[.053,.769]],.012);
    lens(0x31404c,[[.071,.824],[.108,.838],[.148,.84],[.137,.804],[.086,.79]],.017);
    lens(0xc2d4df,[[.083,.818],[.108,.830],[.131,.827],[.121,.807],[.094,.799]],.020);
    const strip=(a,b,w,color)=>{
      const v=nose(a[0],a[1],.029),q=nose(b[0],b[1],.029);
      v[0]*=side;q[0]*=side;beam(s,color,v,q,w);
    };
    strip([.022,.807],[.070,.856],.019,lamp);
    strip([.070,.856],[.197,.897],.018,lamp);
    strip([.052,.759],[.127,.783],.011,0xafc9d9);
    beam(s,chrome,[side*.081,.26,.65],[side*.084,.74,.48],.048);
    beam(s,trim,[side*.075,.95,.44],[side*.31,1.02,.34],.04);
    beam(s,trim,[side*.24,1.0,.36],[side*.31,1.12,.44],.018);
    box(s,trim,side*.33,1.13,.45,.105,.054,.051);

    beam(s,red,[side*.016,.63,-.90],[side*.14,.64,-.83],.035);
  }
  beam(s,0x64686c,[-.121,.25,-.67],[-.123,.40,-.19],.156);
  beam(s,trim,[.147,.44,-.78],[.15,.31,-.38],.102);
  beam(s,chrome,[.156,.45,-.75],[.161,.366,-.52],.073);
  pod(0x34383e,[[-.87,.077,.30,.075],[-.39,.085,.25,.14],[-.25,.04,.29,.065]]);
  if(cub){
    const steel=0x2e3236;
    box(s,steel,0,.80,-.70,.44,.035,.50);
    for(const side of [-1,1]){beam(s,steel,[side*.20,.80,-.47],[side*.15,.56,-.76],.03);beam(s,steel,[side*.21,.815,-.95],[side*.21,.815,-.46],.024);beam(s,steel,[side*.21,.815,-.95],[0,.815,-.95],.024);}
    box(s,0x3f6e46,0,.975,-.71,.40,.32,.40);box(s,0x2c5233,0,1.14,-.71,.42,.025,.42);
    box(s,0x50565c,0,.99,.72,.30,.17,.22);box(s,0x3a3e42,0,1.08,.72,.32,.02,.24);
    human(s,0,.77,.13,2,true);
  }
  if(dl){box(s,0x3a3e42,0,.83,-.74,.32,.04,.36);for(const side of [-1,1])beam(s,0x3a3e42,[side*.14,.83,-.58],[side*.13,.62,-.78],.025);box(s,col,0,1.05,-.76,.44,.40,.42);box(s,trim,0,1.26,-.76,.46,.03,.44);box(s,0xe9d36a,0,1.06,-.972,.30,.08,.006);}
  part(g,"body",s);return seatList("scooter_125",spec,spec.height,spec.width/2,spec.length/2);
}
// Smooth small changes of panel curvature while retaining the stamped creases. Shared
// vertices are grouped once per vehicle; frames and narrow lamp strips keep sharp normals.
function paintNormals(model){
  const threshold=Math.cos(Math.PI/5.6);
  for(const part of model.children){
    const g=part.geometry;if(!g?.attributes.normal||!g.attributes.color)continue;
    const pos=g.attributes.position,norm=g.attributes.normal,rgb=g.attributes.color,pool=new Map();
    const next=new Int32Array(pos.count);
    // Three signed 17-bit quantized coordinates fit exactly in a JS number. Keep
    // the original keys for any future part exceeding this local coordinate range.
    for(let i=pos.count-1;i>=0;i--){
      const x=Math.round(pos.getX(i)*5000),y=Math.round(pos.getY(i)*5000),z=Math.round(pos.getZ(i)*5000);
      const key=x>=-65536&&x<65536&&y>=-65536&&y<65536&&z>=-65536&&z<65536
        ? ((x+65536)*131072+y+65536)*131072+z+65536 : x+","+y+","+z;
      next[i]=pool.get(key)??-1;pool.set(key,i);
    }
    const dst=new Float32Array(norm.count*3),paint=part.name==="body"||part.name.startsWith("door-");
    for(const first of pool.values()){
      for(let i=first;i>=0;i=next[i]){
        const ax=norm.getX(i),ay=norm.getY(i),az=norm.getZ(i);
        let x=ax,y=ay,z=az;
        for(let j=first;j>=0;j=next[j]){
          if(j===i)continue;
          const bx=norm.getX(j),by=norm.getY(j),bz=norm.getZ(j);
          if(ax*bx+ay*by+az*bz>threshold){x+=bx;y+=by;z+=bz;}
        }
        const inv=1/(Math.sqrt(x*x+y*y+z*z)||1);
        dst[3*i]=x*inv;dst[3*i+1]=y*inv;dst[3*i+2]=z*inv;
        // Soft sky and pavement reflection on broad painted panels, even for distant instancing.
        if(paint){
          const slope=Math.abs(y*inv),reflect=.80+.29*Math.min(1,slope*2.2)+.075*Math.exp(-((slope-.12)**2)/.002);
          rgb.setXYZ(i,rgb.getX(i)*reflect,rgb.getY(i)*reflect,rgb.getZ(i)*(reflect+.018));
        }
      }
    }
    g.setAttribute("normal",new T.BufferAttribute(dst,3));
  }
}
// 2026-12-10 구급차, 소방차 (public/carjack 출동 임무). 같은 절차 도구(box, beam, wheel)로 만든 일반형 차량이며 특정 제조사 모델을 본뜨지 않는다.
// 경광등은 em-red, em-blue 이름의 별도 부품이라 런타임이 번갈아 켜고 끈다.
const emRed=0xff2a2a,emBlue=0x2a6bff;
// 공사장 차량(교통 주차 전용 변형, truck_1t 키에 finish "dump"/"excav"): 일반 모양, 상표 없음, 치수 추정
// 덤프트럭: 앞 축 1개 + 뒤 2축, 앞판이 운전석 위로 나온 열린 적재함, 흰 차체(인스턴스 색이 운전석,적재함 색)
function siteDump(g){
  const s=shape(),W=1.2,ck=0x2b2e33,col=0xeef0f2,bed=0xe2e4e6;
  box(s,ck,0,.95,-.2,1.0,.32,7.4);
  box(s,col,0,2.05,3.0,W*2-.04,2.0,1.85);box(s,glass,0,2.5,3.93,W*1.8,.78,.03);
  for(const side of [-1,1]){box(s,glass,side*(W-.01),2.5,3.25,.02,.7,1.0);box(s,0x3a3f45,side*.95,1.25,1.9,.5,.5,1.1);box(s,ck,side*(W-.15),.95,-3.75,.3,.55,.04);}
  box(s,0x30343a,0,1.55,3.94,1.6,.5,.03);box(s,ck,0,.8,4.0,W*2,.32,.18);
  for(const side of [-1,1]){box(s,lamp,side*.92,1.05,4.0,.3,.16,.05);box(s,red,side*1.0,1.05,-3.82,.2,.14,.04);}
  const z0=-3.85,z1=1.95,zc=(z0+z1)/2,d=z1-z0,y0=1.25,y1=2.7;
  box(s,bed,0,y0,zc,W*2,.12,d);
  for(const side of [-1,1]){box(s,bed,side*(W-.03),(y0+y1)/2,zc,.06,y1-y0,d);for(let i=0;i<5;i++)box(s,0xb9bdc1,side*(W+.01),(y0+y1)/2,z0+.2+i*(d-.4)/4,.04,y1-y0,.08);}
  box(s,bed,0,(y0+y1)/2,z0+.03,W*2,y1-y0,.06);box(s,bed,0,(y0+3.15)/2,z1-.03,W*2,3.15-y0,.06);box(s,bed,0,3.15,z1+.35,W*2,.06,.75);
  for(const z of [3.0,-1.55,-2.95])for(const side of [-1,1])wheel(s,side*.98,.52,z,.52,z>0?.36:.6,side,"truck");
  part(g,"body",s);return [];
}
// 소형 굴착기: 고무 궤도 2줄, 앞 배토판, 노란 상부(운전석 유리, 뒤 평형추), 붐,암,버킷과 유압 실린더
function siteExcav(g){
  const s=shape(),y=0xf2b705,dk=0x2a2c2f,trk=0x1d1f22;
  for(const side of [-1,1]){box(s,trk,side*.72,.28,0,.42,.55,2.3);box(s,0x55595e,side*.72,.28,0,.44,.2,1.7);for(const z of [-1.0,1.0])box(s,dk,side*.72,.28,z,.46,.4,.3);}
  box(s,dk,0,.6,0,1.2,.22,1.5);box(s,y,0,.36,1.42,1.9,.42,.12);for(const side of [-1,1])beam(s,dk,[side*.5,.45,1.36],[side*.5,.6,.7],.08);
  box(s,y,0,1.08,-.05,1.72,.72,1.9);box(s,0xdba204,0,1.12,-1.02,1.72,.66,.34);
  box(s,glass,.35,1.95,.25,.86,1.0,1.0);box(s,dk,.35,2.5,.22,.98,.08,1.14);
  for(const [x,z] of [[-.08,-.26],[.78,-.26],[-.08,.76],[.78,.76]])box(s,dk,x,1.95,z,.05,1.0,.05);
  const b0=[-.35,1.3,.92],b1=[-.35,2.55,2.0],a1=[-.35,1.15,2.95];
  beam(s,y,b0,b1,.22);beam(s,y,b1,a1,.17);beam(s,chrome,[-.35,1.05,.9],[-.35,2.1,1.55],.07);beam(s,chrome,[-.35,2.62,1.75],[-.35,1.85,2.6],.06);
  box(s,dk,-.35,.78,3.02,.62,.5,.48);box(s,0x6d7176,-.35,.5,3.26,.6,.08,.12);
  part(g,"body",s);return [];
}
// 2026-12-12 지방 화물(교통 종류 container, mixer; truck_1t 키에 finish "container"/"mixer"): 일반 모양, 상표,글자 없음, 치수 추정.
// 정점색은 흰,회색,검정만 쓰고 차 색은 인스턴스 색이 칠한다(교통 셰이더의 버스 창,꼬리등 판정 색을 피함: 유리는 짙은 무채색).
const fGlass=0x2c3338;
function cabOver(s,z0,col){
  // 캡오버 운전석(앞 = +z, z0 = 운전석 뒷면), 폭 2.4 m, 높이 3.1 m
  const W=1.2,ck=0x2b2e33;
  box(s,col,0,1.15,z0+1.15,W*2,1.95,2.3);box(s,col,0,3.1,z0+1.0,W*2-.1,.12,2.0);
  box(s,fGlass,0,2.45,z0+2.31,W*1.85,.95,.03);for(const side of [-1,1]){box(s,fGlass,side*(W-.01),2.45,z0+1.55,.02,.75,1.0);box(s,0x6d7176,side*(W+.12),2.3,z0+2.05,.05,.45,.2);}
  box(s,0x30343a,0,1.55,z0+2.31,1.9,.45,.03);box(s,ck,0,.75,z0+2.33,W*2,.35,.14);
  for(const side of [-1,1]){box(s,lamp,side*.92,1.0,z0+2.38,.32,.18,.05);box(s,0x55595e,side*(W-.25),.55,z0+1.25,.5,.25,.9);}
}
// 컨테이너 트럭(약 16.5 m): 캡오버 트랙터 + 골격 트레일러 + 40피트 컨테이너(12.2 x 2.4 x 2.6 m, 세로 골), 바퀴 앞 1축, 구동 2축, 트레일러 2축
function containerTruck(g){
  const s=shape(),ck=0x2b2e33,W=1.2,cw=0xeef0f2,cn=0xe6e8ea,rib=0xc6c9cc;
  cabOver(s,5.9,cw);
  box(s,ck,0,.9,-1.2,1.0,.28,14.0);box(s,ck,0,1.1,4.6,2.2,.12,2.4);
  const z0=-8.15,z1=4.05,zc=(z0+z1)/2,d=z1-z0,y0=1.32,y1=3.92;
  box(s,cn,0,y0,zc,W*2,y1-y0,d);
  for(const side of [-1,1])for(let i=0;i<=12;i++)box(s,rib,side*(W+.005),(y0+y1)/2,z0+.2+i*(d-.4)/12,.02,y1-y0-.1,.1);
  for(const x of [-.6,.6])box(s,0x9a9ea2,x,(y0+y1)/2,z0-.02,.05,y1-y0-.1,.04);box(s,0xb8bcc0,0,(y0+y1)/2,z0-.01,W*2-.1,y1-y0-.1,.02);
  for(const side of [-1,1]){box(s,red,side*1.0,1.0,z0-.08,.22,.14,.04);box(s,ck,side*(W-.2),.75,z0+.1,.3,.5,.04);box(s,0x55595e,side*(W-.05),.85,-2.0,.08,.3,3.0);}
  for(const z of [7.15,4.95,3.75,-5.75,-7.0])for(const side of [-1,1])wheel(s,side*.98,.52,z,.52,z>6?.36:.6,side,"truck");
  part(g,"body",s);return [];
}
// 레미콘(콘크리트 믹서 트럭, 약 9.2 m): 캡오버 운전석, 기울어진 회전 드럼(8각, 앞이 낮음), 뒤 투입구,배출 홈통, 바퀴 앞 1축 + 뒤 2축
function mixerTruck(g){
  const s=shape(),ck=0x2b2e33,W=1.2,cw=0xeef0f2,dr=0xe4e6e8,dk=0x9fa3a7;
  cabOver(s,2.3,cw);
  box(s,ck,0,.9,-1.1,1.0,.3,7.0);box(s,dk,0,1.15,-1.2,2.2,.15,6.6);
  // 드럼: 축은 (z 1.6, y 2.25) 에서 (z -3.9, y 2.9), 반지름 1.15 -> .65, 8각 고리 4개 사이를 사각형으로
  const N=8,rings=[[1.7,2.2,.75],[0.6,2.35,1.15],[-2.3,2.7,1.15],[-3.9,2.95,.6]];
  const ring=([z,y,r])=>Array.from({length:N},(_,i)=>[r*Math.sin((i+.5)/N*2*Math.PI),y+r*Math.cos((i+.5)/N*2*Math.PI),z]);
  for(let k=0;k+1<rings.length;k++){const A=ring(rings[k]),B=ring(rings[k+1]);for(let i=0;i<N;i++){const j=(i+1)%N;quad(s,(k+i)%2?dr:0xd2d5d8,A[i],A[j],B[j],B[i]);}}
  {const A=ring(rings[0]);for(let i=1;i+1<N;i++)tri(s,dr,A[0],A[i+1],A[i]);const B=ring(rings[3]);for(let i=1;i+1<N;i++)tri(s,dk,B[0],B[i],B[i+1]);}
  for(const z of [.9,-3.0])for(const side of [-1,1])beam(s,dk,[side*.85,1.25,z],[side*.75,2.0,z],.1);
  box(s,dk,0,3.25,-4.1,.9,.5,.6);beam(s,dk,[0,2.6,-4.3],[0,1.7,-4.75],.18);box(s,dk,0,1.25,-4.4,1.4,.2,.4);
  for(const side of [-1,1]){box(s,red,side*1.0,1.05,-4.62,.2,.14,.04);box(s,0x55595e,side*(W-.05),.8,-1.0,.08,.3,2.4);}
  for(const z of [3.55,-1.7,-3.0])for(const side of [-1,1])wheel(s,side*.98,.52,z,.52,z>0?.36:.6,side,"truck");
  part(g,"body",s);return [];
}
// [BLDG-A] V42 견인차(교통 종류 tow; truck_1t 키에 finish "tow"): 일반 모양, 상표,글자 없음, 치수 추정(약 7.6 m).
// 캡오버 운전석 + 평판 적재대(옆 난간, 뒤 경사 끝) + 뒤 견인 붐(A자 기둥, 갈고리 가로대, 아래 들어올림 팔) + 지붕 황색 경광등.
// 경광등 색 0xcd931e는 교통 셰이더 황색등 판정(class 9: 1.5 m 위, 선형 (.62, .3, <.03))이라 비상등(깜빡이 3)일 때 깜빡이고 평소엔 어둡다.
// 나머지 정점색은 흰,회색,검정이고 차 색은 인스턴스 색이 칠한다.
function towTruck(g){
  const s=shape(),ck=0x2b2e33,W=1.2,cw=0xeef0f2,dk=0x9fa3a7,rail=0xc6c9cc,z0=1.2;
  cabOver(s,z0,cw);
  box(s,ck,0,.9,-.9,1.0,.28,5.0);
  const d0=-3.25,d1=1.0;box(s,dk,0,1.32,(d0+d1)/2,W*2-.1,.12,d1-d0);
  for(const side of [-1,1])box(s,rail,side*(W-.08),1.48,(d0+d1)/2,.06,.2,d1-d0);
  box(s,rail,0,1.6,d1-.05,W*2-.1,.45,.08);
  quad(s,dk,[-W+.05,1.26,d0],[W-.05,1.26,d0],[W-.05,.95,d0-.5],[-W+.05,.95,d0-.5]);
  for(const side of [-1,1])beam(s,ck,[side*.55,1.38,-2.6],[side*.2,2.55,-3.15],.1);
  beam(s,ck,[0,2.55,-3.15],[0,2.3,-3.75],.12);beam(s,0x6d7176,[0,2.3,-3.75],[0,1.25,-3.8],.03);box(s,ck,0,1.18,-3.8,.25,.14,.1);
  beam(s,ck,[0,.85,-3.1],[0,.6,-3.9],.12);box(s,ck,0,.55,-3.95,1.7,.12,.16);
  for(const side of [-1,1]){box(s,red,side*1.0,1.0,d0-.04,.2,.14,.04);box(s,0x55595e,side*(W-.05),.8,-.6,.08,.3,2.2);}
  for(const z of [z0+1.25,-1.9])for(const side of [-1,1])wheel(s,side*.98,.52,z,.52,z>0?.36:.6,side,"truck");
  // 경광등은 칠하지 않는 부품("beacon", 구급차와 같음): "body"의 반사 배율이면 황색등 판별 범위 밖으로 나감
  // [BLDG-A] V45 경광등을 지붕에서 띄운 막대 모양으로(gpu-a 1212-z 3: 납작한 판이 노란 운전석 색과 한 덩어리로 보였음):
  // 검은 받침대(다리 2개, 판) 위에 황색 렌즈 4칸(둥근 윗면 겹), 칸 사이 검은 틈. 받침,틈은 짙은 색이라 인스턴스 색(노랑)을 곱해도 짙음.
  // 렌즈는 그대로 class 9(평소 x.6 어둡고 비상등 때 주황으로 깜빡임), 폭 1.36 m, 지붕(3.16 m) 위 .10 m 띄움.
  const bc=shape(),bk=0x1c1f22,zb=z0+1.55;
  for(const side of [-1,1])box(s,bk,side*.52,3.2,zb,.1,.08,.18);
  box(s,bk,0,3.27,zb,1.46,.06,.34);
  for(const x of [-.51,-.17,.17,.51]){box(bc,0xcd931e,x,3.37,zb,.3,.14,.26);box(bc,0xcd931e,x,3.455,zb,.24,.03,.2);}
  for(const x of [-.34,0,.34])box(s,bk,x,3.36,zb,.04,.12,.24);
  part(g,"body",s);part(g,"beacon",bc);return [];
}
// [BLDG-A] V44 이동식 크레인 트럭(공사장 주차 전용 종류 crane; truck_1t 키에 finish "crane"): 일반 모양, 상표,글자 없음, 치수 추정.
// 3축 운반차(길이 9.6 m) + 앞 운전석(캡오버) + 아웃리거 4개(높이 1.3 m 아래) + 뒤 회전체(운전실, 평형추) + 높이 세운 2단 붐(노랑 정점색, 끝 높이 약 12.4 m) + 줄,갈고리.
// 교통 셰이더는 (|x| > 1.2 또는 |z| > 4.8)이고 y > 2.7인 면을 버스 행선판(6번 판정)으로 보므로, 2.7 m 위는 모두 |x| <= 1.2, |z| <= 4.8 안에 둠(tests/site-big-vehicles.mjs가 정점마다 확인). 붐은 beam(모서리 x = ±폭/2, 가운데 줄 정점 없음:
// 택시 지붕등 판정(|x| < .25) 피함). 정점색이 최종 색(인스턴스 색 흰색).
function craneTruck(g){
  const s=shape(),ck=0x2b2e33,cw=0xeef0f2,dk=0x6d7176,yl=0xf2c230,W=1.2;
  cabOver(s,2.25,cw);
  box(s,ck,0,.95,-.9,1.1,.32,7.6);box(s,cw,0,1.42,-1.35,W*2,.62,6.0);
  for(const z of [1.7,-4.2])for(const side of [-1,1]){box(s,dk,side*1.75,1.15,z,1.1,.18,.3);box(s,dk,side*2.25,.55,z,.22,1.0,.22);box(s,ck,side*2.25,.05,z,.6,.1,.6);}
  box(s,dk,0,1.86,-2.6,1.8,.26,1.8);
  box(s,cw,-.7,2.55,-2.0,.9,1.1,1.5);box(s,fGlass,-.7,2.7,-1.24,.8,.55,.03);box(s,fGlass,-1.16,2.7,-2.0,.03,.55,1.1);
  box(s,ck,.15,2.45,-4.25,1.9,.95,1.0);
  const p0=[0,2.95,-3.0],p1=[0,7.6,0.0],p2=[0,12.4,3.9];
  box(s,dk,0,2.7,-3.0,.9,.5,.9);beam(s,yl,p0,p1,.72);beam(s,yl,p1,p2,.56);beam(s,ck,[.0,2.4,-.6],[0,5.2,.2],.26);
  beam(s,dk,[.3,12.2,4.0],[.3,5.4,4.0],.05);box(s,ck,.3,5.1,4.0,.6,.6,.4);box(s,dk,.3,4.65,4.0,.3,.3,.2);
  for(const side of [-1,1]){box(s,red,side*1.0,1.0,-4.78,.2,.14,.04);box(s,0x55595e,side*(W-.05),.8,-.9,.08,.3,2.4);}
  for(const z of [3.5,-1.8,-3.15])for(const side of [-1,1])wheel(s,side*.98,.52,z,.52,z>0?.36:.6,side,"truck");
  part(g,"body",s);return [];
}
function ambulance(g,spec){
  const slots=shell("truck_1t",g,0xf4f5f6,specs.truck_1t);
  const L=specs.truck_1t.length/2,W=specs.truck_1t.width/2,s=shape(),r=shape(),b=shape();
  const front=.19*L,rear=-.985*L,z=(front+rear)/2,d=front-rear;
  for(const side of [-1,1]){
    box(s,0xd7262e,side*(W+.016),1.42,z,.02,.20,d*.98);                 // 빨간 띠
    box(s,0x1f9d55,side*(W+.016),1.17,z,.02,.08,d*.98);                 // 초록 가는 띠
    box(s,0xd7262e,side*(W+.02),1.95,z-.2,.02,.44,.13);box(s,0xd7262e,side*(W+.02),1.95,z-.2,.02,.13,.44); // 십자
  }
  box(s,0xd7262e,0,1.95,rear-.03,.44,.13,.02);box(s,0xd7262e,0,1.95,rear-.03,.13,.44,.02);
  box(s,0x22262b,0,2.06,.62*L,1.25,.08,.32);                             // 지붕 경광등 받침
  box(r,emRed,-.34,2.15,.62*L,.52,.12,.26);box(b,emBlue,.34,2.15,.62*L,.52,.12,.26);
  for(const side of [-1,1]){box(side<0?r:b,side<0?emRed:emBlue,side*W*.9,2.6,front-.05,.16,.10,.10);box(side<0?b:r,side<0?emBlue:emRed,side*W*.9,2.6,rear+.05,.16,.10,.10);}
  part(g,"ambulance-kit",s);part(g,"em-red",r);part(g,"em-blue",b);
  return slots;
}
// finish "tr"(교통 전용): 경광등을 교통 셰이더 경광등 판별 색(0xcb1919, 칠하지 않는 부품)으로, 차체 빨강은 파랑 성분을 낮춰(0xc42008) 뒤쪽 차체가 미등으로 판별되지 않게
function firetruck(g,spec,finish){
  const tr=finish==="tr",em=tr?0xcb1919:emRed;
  const L=spec.length/2,W=spec.width/2,s=shape(),win=shape(),r=shape(),b=shape(),R=.52,red2=tr?0xc42008:0xc4141c,dark=0x23272c;
  g.userData.wheelContact={front:.66*L,rear:-.62*L,track:2*(W-.12)};
  const cabF=L,cabR=.46*L,bodyR=-L;
  // 운전실: 앞이 약간 기운 상자, 큰 앞유리와 옆창
  box(s,red2,0,1.45,(cabF+cabR)/2,W*2,1.9,cabF-cabR);
  box(s,0xf2f2f2,0,2.42,(cabF+cabR)/2,W*2-.02,.06,cabF-cabR);
  box(win,0x2d4250,0,1.95,cabF+.012,W*1.8,.78,.02);
  for(const side of [-1,1]){box(win,0x2d4250,side*(W+.01),1.95,cabR+(cabF-cabR)*.62,.02,.7,(cabF-cabR)*.62);box(s,dark,side*(W+.012),1.2,cabR+(cabF-cabR)*.5,.02,.04,(cabF-cabR)*.9);}
  box(s,chrome,0,.62,cabF+.05,W*2.05,.28,.12);                           // 범퍼
  for(const side of [-1,1]){box(s,lamp,side*W*.72,.98,cabF+.02,.32,.16,.03);box(s,0xffb52e,side*W*.93,.98,cabF+.02,.1,.12,.03);}
  box(s,0xf2f2f2,0,1.0,cabF+.016,W*1.4,.1,.02);
  // 장비 차체: 옆 수납함 셔터, 흰 띠, 뒤 계단
  const z=(cabR+bodyR)/2,d=cabR-bodyR;
  box(s,red2,0,1.55,z-.02,W*2,2.1,d-.04);
  for(const side of [-1,1]){
    for(let i=0;i<4;i++){const zc=bodyR+.25+(i+.5)*(d-.5)/4;box(s,0xb9c0c6,side*(W+.012),1.55,zc,.02,1.5,(d-.5)/4-.12);for(let k=0;k<4;k++)box(s,0x8f979e,side*(W+.022),.95+k*.33,zc,.01,.025,(d-.5)/4-.14);}
    box(s,0xf2f2f2,side*(W+.03),.66,z,.02,.1,d);box(s,0xffe14d,side*(W+.03),.56,z,.02,.06,d);
    box(s,dark,side*(W-.02),.38,z,.06,.3,d*.98);
  }
  box(s,dark,0,.45,bodyR-.15,W*1.6,.12,.3);box(s,red,0,1.0,bodyR-.02,W*1.8,.12,.03);
  // 사다리: 두 레일과 가로대, 회전대
  box(s,0x9aa3aa,0,2.75,cabR-.6,.9,.2,.9);
  for(const side of [-1,1])beam(s,0xd9dde0,[side*.36,2.95,bodyR-.3],[side*.36,2.95,cabF-.2],.08);
  for(let zc=bodyR-.2;zc<cabF-.3;zc+=.42)box(s,0xd9dde0,0,2.95,zc,.72,.05,.05);
  box(s,0x9aa3aa,0,2.8,cabF-.25,.5,.3,.12);
  // 경광등: 운전실 지붕, 차체 뒤
  box(s,dark,0,2.47,cabF-.5,W*1.7,.07,.3);
  box(r,em,-.45,2.56,cabF-.5,.7,.12,.26);box(b,em,.45,2.56,cabF-.5,.7,.12,.26);
  for(const side of [-1,1])box(side<0?r:b,em,side*W*.8,2.68,bodyR+.08,.18,.12,.1);
  // 바퀴 3축
  for(const side of [-1,1])for(const a of [.66,-.42,-.62])wheel(s,side*(W-.12),R,a*L,R,.3,side,"truck");
  part(g,"body",s);part(g,"glass",win);part(g,"em-red",r);part(g,"em-blue",b);
  return [[-W*.5,.95,(cabF+cabR)/2+.1],[W*.5,.95,(cabF+cabR)/2+.1]];
}
// Keep the patrol, doors and beacons usable while the detailed exterior downloads.
const policeID="police_ev",pendingPolice=new Set(),fleetScript=globalThis.document?.currentScript?.src;
let loadingPolice=false,retryDelay=1000;
function template(id,finish){
  const spec=specs[id];if(!spec)throw new RangeError("Unknown campus vehicle "+id);
  const key=id+":"+(id===policeID?"default":finish??"default");let root=cache.get(key);if(root)return root;
  root=new T.Group();root.name=id;root.userData.fleetId=id;
  let slots;
  if(id==="shuttle"&&finish==="coach")slots=coach(root);
  else if(id==="shuttle")slots=shuttle(root,spec,finish);
  else if(id==="scooter_125")slots=scooter(root,spec,finish);
  else if(finish==="dump")slots=siteDump(root);
  else if(finish==="excav")slots=siteExcav(root);
  else if(finish==="container")slots=containerTruck(root);
  else if(finish==="mixer")slots=mixerTruck(root);
  else if(finish==="tow")slots=towTruck(root);
  else if(finish==="crane")slots=craneTruck(root);
  else if(id==="ambulance")slots=ambulance(root,spec);
  else if(id==="firetruck")slots=firetruck(root,spec,finish);
  else if(id===policeID)slots=FleetPoliceModel.build(root,spec,{shape,tri,quad,beam,box,part,wheel,cushion,seatList});
  else if(koreanCars.has(id))slots=shell(id,root,finish,spec);
  else slots=FleetDetails.build(id,root,spec,finish,{shape,tri,quad,beam,box,part,wheel,cushion,seatList});
  root.userData.seats=slots;
  if(id!=="shuttle"&&id!=="pickup_ev")paintNormals(root);
  root.traverse(o=>{if(o.isMesh)o.userData.sharedGeo=true;});
  cache.set(key,root);return root;
}
let prepareDoorBatch;
const waitingDoors=[];
function enableDoorBatches(prepare){
  prepareDoorBatch=prepare;
  return waitingDoors.splice(0);
}
function batchDoorDamage(root,damaged){
  const r=localRigs.get(root);
  if(!r?.restModel||r.damaged===damaged)return;
  r.damaged=damaged;r.refreshDoors?.(r);
}
function create(id,finish,batchDoors=false){
  const source=template(id,finish),model=source.clone(true);
  // Police door decals move on their named parent and the patrol can upgrade in flight.
  if(batchDoors&&id!==policeID&&id!=="scooter_125"){
    const r=rig(model);r.restModel=source;
    if(prepareDoorBatch)prepareDoorBatch(r);
    else if(typeof WeakRef==="function")waitingDoors.push(new WeakRef(r));
  }
  return model;
}
function parkedGeometry(id,finish){
  const key=id+":"+(id===policeID?"default":finish??"default");if(parkedCache.has(key))return parkedCache.get(key);
  const model=template(id,finish),meshes=[],v=new T.Vector3(),rotation=new T.Matrix3();
  let count=0;
  model.updateMatrixWorld();
  model.traverseVisible(o=>{
    if(!o.isMesh||!o.geometry.attributes.color)return;
    meshes.push(o);count+=o.geometry.index?.count??o.geometry.attributes.position.count;
  });
  // The distant parking index addresses this exact expanded vertex order.
  const positions=new Float32Array(count*3),colors=new Float32Array(count*3),normals=new Float32Array(count*3);
  let offset=0;
  for(const mesh of meshes){
    const {index,attributes}=mesh.geometry,{position,color,normal}=attributes;
    rotation.getNormalMatrix(mesh.matrixWorld);
    const vertices=index?.count??position.count;
    for(let j=0;j<vertices;j++,offset+=3){
      const i=index?index.getX(j):j;
      v.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
      positions[offset]=v.x;positions[offset+1]=v.y;positions[offset+2]=v.z;
      colors[offset]=color.getX(i);colors[offset+1]=color.getY(i);colors[offset+2]=color.getZ(i);
      v.fromBufferAttribute(normal,i).applyNormalMatrix(rotation);
      normals[offset]=v.x;normals[offset+1]=v.y;normals[offset+2]=v.z;
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.BufferAttribute(positions,3));geo.setAttribute("color",new T.BufferAttribute(colors,3));
  geo.setAttribute("normal",new T.BufferAttribute(normals,3));geo.computeBoundingSphere();
  parkedCache.set(key,geo);return geo;
}
function parked(id,finish){
  const m=new T.Mesh(parkedGeometry(id,finish),surface);m.name=id;m.userData.fleetId=id;m.castShadow=true;m.receiveShadow=true;return m;
}
function rig(root){
  if(!root)return null;
  let record=localRigs.get(root);if(record)return record;
  const model=root.userData.fleetId?root:root.getObjectByProperty?.("name",root.userData.model);
  if(!model||!specs[model.userData.fleetId]||!model.userData.seats)return null;
  record=localRigs.get(model);
  if(!record){
    record={model,id:model.userData.fleetId,parts:new Map(model.children.map(o=>[o.name,o]))};
    localRigs.set(model,record);
  }
  if(root!==model)localRigs.set(root,record);
  return record;
}
function doorIndex(id,index){
  if(id==="truck_1t"&&index===2)return 1;
  if(id==="roadster_open"||id==="roadster"||id==="cab_2s")return index%2;
  if(id==="suv_mid"&&index>=4)return 2+index%2;
  return index>3?3:index;
}
// Different seats can share a physical door, particularly in the shuttle and the 1-ton truck.
function doorKey(root,index){
  const r=rig(root);if(!r||r.id==="scooter_125")return null;
  return r.id==="shuttle"?Number(index>=10):doorIndex(r.id,index);
}
// A dihedral hinge rotates about a fixed, tilted pin at the foot of the A-pillar.
const wingAxes={
  cab_2s:[1,-1].map(side=>new T.Vector3(.71,-side*.58,side*.13).normalize()),
  roadster:[1,-1].map(side=>new T.Vector3(.91,-side*.46,side*.15).normalize())
};
function door(root,index,fraction){
  const r=rig(root);if(!r)return;const f=clamp(fraction);
  const bus=r.id==="shuttle",key=bus?Number(index>=10):doorIndex(r.id,index);
  const p=bus?null:r.parts.get("door-"+key);
  if(!bus&&!p)return;
  if(r.restModel){
    const open=r.openDoors||0,bit=1<<key;
    r.openDoors=f?open|bit:open&~bit;
    if(r.openDoors!==open)r.refreshDoors?.(r);
  }
  if(bus){
    for(const side of [-1,1])r.parts.get("bus-door-"+key+"-"+side).rotation.y=-side*f*1.33;
    return;
  }
  const side=p.userData.side;
  if(p.userData.mode==="slide"){
    p.userData.rest??=p.position.toArray();p.position.x=p.userData.rest[0]+side*Math.min(1,f*5)*.077;
    p.position.z=p.userData.rest[2]-.83*f;
  }else if(p.userData.mode==="butterfly"){
    p.quaternion.setFromAxisAngle(wingAxes[r.id][side>0?0:1],f*(r.id==="cab_2s"?1.30:1.36));
  }else p.rotation.y=-side*f*1.12;
}
function seat(root,index=0){
  const r=rig(root),p=r?.model.userData.seats[index];return p?new T.Vector3(...p):null;
}
function entry(root,index=0){
  const r=rig(root);if(!r)return null;
  const spec=specs[r.id],w=spec.width/2;
  if(r.id==="shuttle"){const [a,b]=FleetShuttle.gates[index>=10?1:0];return new T.Vector3(-1.47,.29,(a+b)/2);}
  if(r.id==="scooter_125")return new T.Vector3(w+.21,0,index?-.30:.11);
  const p=r.parts.get("door-"+doorIndex(r.id,index));if(!p)return null;
  if(p.userData.mode==="butterfly")return new T.Vector3(p.userData.side*(w+.33),0,seat(root,index).z);
  const hinge=p.userData.rest||template(r.id).getObjectByName(p.name).position.toArray();
  return new T.Vector3(p.userData.side*(w+.24),0,hinge[2]-(r.id==="truck_1t"?.52:.61));
}
function roof(root,fraction){
  const r=rig(root),p=r?.parts.get("soft-top");if(!p)return;
  const f=clamp(fraction);p.userData.rest??=p.position.toArray();
  p.rotation.x=.42*Math.sin(f*Math.PI);p.scale.y=1-.97*f;p.scale.z=1-.90*f;
  p.position.z=p.userData.rest[2]-.16*f;p.position.y=p.userData.rest[1]-.12*f;p.visible=f<.996;
}
function thrust(root,liftPower,boost=false,dt){
  const r=rig(root),assembly=r?.parts.get("thrusters");if(!assembly)return;
  const now=performance.now(),elapsed=dt??Math.min(.10,(now-(r.thrusterTime??now-16))/1000);
  r.thrusterTime=now;
  FleetRoadster.fans(r.model,liftPower,elapsed);
  const target=liftPower>0?1:0;
  r.deploy=clamp((r.deploy||0)+Math.sign(target-(r.deploy||0))*Math.min(Math.abs(target-(r.deploy||0)),elapsed*3.4));
  assembly.visible=r.deploy>0;
  for(const bell of assembly.children){
    const side=bell.userData.side;
    bell.rotation.z=side*(-1.47+1.82*r.deploy);
    const jet=bell.children[0];jet.visible=liftPower>0&&r.deploy>.15;
    jet.scale.y=(.30+.85*liftPower)*r.deploy;
  }
  for(const bell of r.parts.get("boost-nozzles").children){
    const jet=bell.children[0];jet.visible=boost;jet.scale.y=1.75;
  }
}
const occupantModels=new Map();
function occupant(root,index,visible){
  const r=rig(root),p=seat(root,index);if(!r||!p)return;
  const key="occupant-"+index;let m=r.parts.get(key);
  if(!m&&visible){
    const typ=(r.id==="scooter_125"?"bike":"car")+":"+index%4;
    if(!occupantModels.has(typ)){
      const s=shape();human(s,0,0,0,index,r.id==="scooter_125");occupantModels.set(typ,geometry(s));
    }
    m=new T.Mesh(occupantModels.get(typ),surface);m.name=key;m.position.copy(p);m.castShadow=true;m.userData.pillion=true;
    r.model.add(m);r.parts.set(key,m);
  }
  if(m)m.visible=!!visible;
}
export { specs, create, parked, parkedGeometry, enableDoorBatches, batchDoorDamage, door, doorKey, roof, thrust, occupant, seat, entry };
export default { specs, create, parked, parkedGeometry, enableDoorBatches, batchDoorDamage, door, doorKey, roof, thrust, occupant, seat, entry };
