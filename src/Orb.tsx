import React, { useEffect, useRef } from "react";
const mobile = /Android/i.test(navigator.userAgent);
export function Orb({
  dark,
  level,
  active,
}: {
  dark: boolean;
  level: React.RefObject<number>;
  active: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const { sin, cos, PI } = Math;
    let frame = 0,
      last = -100;
    const stars = Array.from({ length: 380 }, (_, i) => [
      sin(i * 42.4) * 400,
      cos(i * 1.32) * 135,
      i % 7,
    ]);
    function draw(ms: number) {
      if (!reduced || active) frame = requestAnimationFrame(draw);
      if (ms - last < 50 || (ms > 0 && document.hidden)) return;
      last = ms;
      const t = reduced ? 0 : ms * 0.00052;
      const scale = canvas.width / 900;
      ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
      ctx.clearRect(-450, -160, 900, 320);
      const c = ctx.createLinearGradient(-115, -80, 115, 70);
      const colors = dark
        ? ["#5af9ff", "#309dff", "#8672ff", "#eb96ff"]
        : ["#009fcd", "#116ef2", "#7049fa", "#c24ede"];
      colors.forEach((color, i) => c.addColorStop(i / 3, color));
      ctx.fillStyle = c;
      for (const [x, y, i] of stars) {
        ctx.globalAlpha =
          (0.18 + 0.15 * sin(t * 3 + x)) * (1 - Math.abs(y) / 140);
        ctx.fillRect(x, y, i * 0.23, i * 0.23);
      }
      ctx.strokeStyle = c;
      // Faint ripples extending beyond the core
      for (let i = 0; i < 34; i++) {
        ctx.globalAlpha = 0.095;
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        for (let x = -450; x <= 450; x += mobile ? 6 : 3) {
          const v = i / 34,
            amp = 1 - Math.abs(x) / 450;
          const y =
            amp *
            (sin(x / 66 + v * 3 + t) * 37 +
              cos(x / 43 - v * 2 + t) * 23 +
              (v - 0.5) * 96);
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.save();
      const size = 1 + 0.022 * sin(t * 3) + level.current * 0.12;
      ctx.scale(size, size);
      const glow = ctx.createRadialGradient(0, 0, 10, 0, 0, 154);
      glow.addColorStop(0, dark ? "#070e29" : "#f9faff");
      glow.addColorStop(0.55, dark ? "#202c78" : "#b6cfff");
      glow.addColorStop(1, dark ? "rgba(32,44,120,0)" : "rgba(182,207,255,0)");
      ctx.globalAlpha = 0.89;
      ctx.fillStyle = glow;
      ctx.fillRect(-160, -160, 320, 320);
      ctx.globalCompositeOperation = dark ? "lighter" : "source-over";
      // Each thread follows a different curved section through the sphere.
      for (let j = 0; j < 3; j++) {
        for (let i = 0; i <= 66; i += mobile ? 2 : 1) {
          const f = i / 66,
            phase = t * (j === 1 ? -1 : 1) + j * 2.094;
          ctx.beginPath();
          for (let k = 0; k <= 240; k += mobile ? 3 : 1) {
            const a = (k / 240) * PI * 2;
            const r =
              104 +
              9 * sin(3 * a + phase + f * 2) +
              5 * cos(5 * a - phase + f * 3);
            const x = r * cos(a),
              y = r * sin(a);
            const fold = sin(2 * a + phase * 0.83 + f * 1.5);
            const depth = 0.5 + 0.5 * cos(a + phase + 1.2 * f);
            ctx.lineTo(
              x * (1 - 0.4 * f * depth) + f * 10 * fold,
              y * (1 - f * (0.97 + 0.23 * fold)) +
                f * 36 * sin(2.5 * cos(a) + phase),
            );
          }
          ctx.closePath();
          ctx.globalAlpha = (dark ? 0.18 : 0.26) * (1.2 - 0.55 * f);
          ctx.lineWidth = i % 11 === 0 ? 1.25 : mobile ? 1.1 : 0.66;
          ctx.stroke();
        }
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    draw(0);
    return () => cancelAnimationFrame(frame);
  }, [dark, active, level]);
  return <canvas ref={ref} aria-hidden width={mobile ? 900 : 1800} height={mobile ? 320 : 640} />;
}
