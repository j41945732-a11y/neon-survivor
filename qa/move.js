() => { const g=window.__ns.game, p=g.p;
  let vx=0, vy=0, n=0;
  for (const e of g.enemies) { if (e.dead) continue;
    const dx=p.x-e.x, dy=p.y-e.y, d=Math.hypot(dx,dy)||1;
    if (d<300) { const w=Math.pow((300-d)/300,1.6); vx+=dx/d*w; vy+=dy/d*w; n++; } }
  let gx=0, gy=0, gd=1e9;
  for (const gm of g.gems) { const d=Math.hypot(p.x-gm.x,p.y-gm.y); if (d<gd){gd=d;gx=gm.x;gy=gm.y;} }
  if (n < 0.4 && gd < 420) { const dx=gx-p.x, dy=gy-p.y, d=Math.hypot(dx,dy)||1; vx+=dx/d*0.9; vy+=dy/d*0.9; }
  if (n === 0 && gd >= 420) { vx = Math.cos(g.t*0.7); vy = Math.sin(g.t*0.7); }
  return {vx, vy}; }
