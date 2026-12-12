// Two low beams on the road plane per moving vehicle. One transparent batch,
// nearest first, no point lights or shadow maps. Vehicle local forward is +Z.
export function headlamps(T, root, low, uNight) {
  const cap = low ? 4 : 12, range2 = low ? 900 : 2500;
  const near = new Array(cap), dist = new Float32Array(cap);
  const geo = new T.PlaneGeometry(6, 1).rotateX(-Math.PI / 2).translate(0, 0, .5);
  const mat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uNight },
    vertexShader: `
      varying vec2 v;
      void main(){
        v=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform float uNight;
      varying vec2 v;
      void main(){
        float t=v.y,x=v.x+.28*t;
        float dx=abs(abs(x)-.67-.24*t);
        float spread=.26+1.62*t;
        float beam=1.-smoothstep(.0,spread,dx);
        float spill=1.-smoothstep(.68,1.2+1.75*t,abs(x));
        float cutoff=mix(.82,1.,1.-smoothstep(-.5,.5,x));
        float fade=smoothstep(.0,.23,t)*(1.-smoothstep(.35,cutoff,t));
        gl_FragColor=vec4(.8,.90,1.,uNight*fade*(.24*beam+.08*spill));
      }`
  });
  const mesh = new T.InstancedMesh(geo, mat, cap), pose = new T.Object3D();
  mesh.frustumCulled = mesh.visible = false;
  root.add(mesh);
  return {
    update(agents, x, z) {
      mesh.visible = false;
      if (uNight.value < .05) return;
      let n = 0;
      for (let i = 0; i < agents.length; i++) {
        const a = agents[i], m = a.motion;
        if (!a.active || a.wid < 1) continue;
        const d = (m[4] - x) ** 2 + (m[6] - z) ** 2;
        if (d >= range2 || n === cap && d >= dist[n - 1]) continue;
        let j = Math.min(n, cap - 1);
        while (j && dist[j - 1] > d) {
          near[j] = near[j - 1]; dist[j] = dist[j - 1]; j--;
        }
        near[j] = a; dist[j] = d;
        if (n < cap) n++;
      }
      mesh.count = n;
      for (let i = 0; i < n; i++) {
        const a = near[i], m = a.motion, o = a._who === 0 && a._wr;
        let reach = 12;
        if (o?.active) {
          const q = o.motion;
          reach = Math.min(reach, Math.max(.1, (q[4]-m[4])*m[7] + (q[6]-m[6])*m[8] - (o.len+a.len)*.5));
        }
        pose.position.set(m[4], m[5] + .045, m[6]);
        pose.rotation.set(m[10], m[9], 0, 'YXZ');
        pose.translateZ(a.len * .5);
        pose.scale.set(Math.min(1.35, a.wid * .55), 1, reach);
        pose.updateMatrix();
        mesh.setMatrixAt(i, pose.matrix);
      }
      if (n) mesh.visible = mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() { root.remove(mesh); mesh.dispose(); geo.dispose(); mat.dispose(); }
  };
}
