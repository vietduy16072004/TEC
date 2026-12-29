export function animateWave(canvas: HTMLCanvasElement, level:()=>number) {
  const ctx=canvas.getContext("2d")!;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  let frame=0,last=-100,amp=0;
  function paint(now:number){
    frame=requestAnimationFrame(paint);
    if(document.hidden || now-last<(reduced.matches?200:40))return;
    last=now;
    const scale=Math.min(devicePixelRatio,1.5);
    const w=Math.round(canvas.clientWidth*scale),h=Math.round(canvas.clientHeight*scale);
    if(!w||!h)return;
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    ctx.clearRect(0,0,w,h);
    const ink=ctx.createLinearGradient(0,0,w,0);
    ["#07cfea00","#06dafa","#5084ff","#a362ff","#ef82ff00"].forEach((c,i)=>ink.addColorStop(i/4,c));
    ctx.strokeStyle=ink;ctx.lineWidth=scale*1.2;
    amp+=(Math.min(1,level())-amp)*.25;
    const t=reduced.matches?0:now*.0016;
    for(let i=0;i<28;i++){
      ctx.globalAlpha=.13+.24*Math.pow(Math.cos(i*.12),4);
      ctx.beginPath();
      for(let j=0;j<=144;j++){
        const x=j/144, phase=i/27;
        const envelope=Math.sin(Math.PI*x)**2;
        const y=Math.sin(x*12+t+phase*3)*.68+Math.sin(x*21-t*1.3-phase*4)*.32;
        ctx.lineTo(w*x,h*(.5+y*envelope*(.32+amp*.17)));
      }
      ctx.stroke();
    }
  }
  paint(0);
  return ()=>cancelAnimationFrame(frame);
}
