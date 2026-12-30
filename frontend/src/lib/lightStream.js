// Project a ribbon of threads behind the globe. The paths are decorative.
export function lightStream(canvas) {
  const ctx = canvas.getContext('2d');
  const dots = Array.from({length: 130}, (_,i) => ({
    x: (i * 0.618034) % 1,
    y: (i * 0.363834 + 0.26) % 1,
    size: i % 11 ? .8 : 1.45,
  }));
  let width, height, pixel;
  return {
    resize() {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      pixel = Math.min(1.5,window.devicePixelRatio);
      canvas.width = Math.round(width*pixel);
      canvas.height = Math.round(height*pixel);
    },
    draw(time, tilt, dark) {
      if (!width || !height) return;
      ctx.setTransform(pixel,0,0,pixel,0,0);
      ctx.clearRect(0,0,width,height);
      const small = width < 900;
      const t = time * .32;
      ctx.fillStyle = dark ? '#91ffe4' : '#009380';
      for (let i = 0; i < dots.length; i++) {
        const { x, y, size } = dots[i];
        ctx.globalAlpha = (.33 + .2 * Math.sin(i + t * 3)) * (x < .5 && !small ? .38 : 1);
        ctx.beginPath();
        ctx.arc(x*width + 6*Math.sin(t+i) + tilt.x*size*5, y*height + 4*Math.cos(t+i) + tilt.y*size*5, size, 0, 2*Math.PI);
        ctx.fill();
      }

      const wave = (x, layer) => {
        const a = Math.sin(11*x + layer*2.5 + .7*Math.sin(t));
        const b = Math.sin(18*x + t + layer);
        return height * ((small ? .57 : .855) - (small ? .23 : .54) * Math.pow(x,3)
          - .065*a + .035*b + layer*.07 + tilt.y*.025);
      };
      const strands = small ? 14 : 23;
      ctx.lineWidth = .8;
      ctx.strokeStyle = dark ? '#36e3b3' : '#138e83';
      const samples = small ? 70 : 150;
      for (let i=0; i<strands; i++) {
        const layer = i / strands;
        ctx.globalAlpha = (.09 + .12 * (1-layer)) * (dark ? 1 : .85);
        ctx.beginPath();
        for (let j=0; j<=samples; j++) {
          const x = j / samples;
          ctx.lineTo(x*width, wave(x, layer));
        }
        ctx.stroke();
        if (i % 2) continue;
        const x = (layer * 5.2 + t * .14) % 1;
        const y = wave(x, layer);
        ctx.globalAlpha = .76;
        ctx.beginPath();
        ctx.arc(x*width, y, 1.5, 0, 2*Math.PI);
        ctx.fill();
        ctx.globalAlpha = .09;
        ctx.beginPath();
        ctx.arc(x*width, y, 6, 0, 2*Math.PI);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };
}
