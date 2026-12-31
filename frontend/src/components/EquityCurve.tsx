"use client";

import { useEffect, useRef } from "react";
import { Empty, number } from "@/src/components/ui";

export type CurvePoint = { timestamp: string; equity: number; drawdown: number };

export default function EquityCurve({ points, mode = "equity" }: { points: CurvePoint[]; mode?: "equity" | "drawdown" }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const plotted = (p: CurvePoint) => mode === "drawdown" ? p.drawdown : p.equity;
  const valid = points.filter(p => Number.isFinite(plotted(p)));
  useEffect(() => {
    const plotted = (p: CurvePoint) => mode === "drawdown" ? p.drawdown : p.equity;
    const canvas = canvasRef.current;
    if (!canvas || points.filter(p => Number.isFinite(plotted(p))).length < 2) return;
    const values = points.filter(p => Number.isFinite(plotted(p)));
    function draw() {
      if (!canvas) return;
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height) return;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.scale(scale, scale);
      const style = getComputedStyle(document.documentElement);
      const color = (name: string) => style.getPropertyValue(name).trim();
      const left = width < 400 ? 62 : 80, right = 10, top = 12, bottom = 25;
      const w = width - left - right, h = height - top - bottom;
      if (w <= 0 || h <= 0) return;
      let min = plotted(values[0]), max = min;
      for (const p of values) { min = Math.min(min, plotted(p)); max = Math.max(max, plotted(p)); }
      const pad = Math.max((max - min) * .08, Math.abs(max) * .001, .01);
      min -= pad; max += pad;
      const x = (i: number) => left + i / (values.length - 1) * w;
      const y = (equity: number) => top + (max - equity) / (max - min) * h;
      ctx.font = "11px sans-serif"; ctx.lineWidth = 1; ctx.textAlign = "right"; ctx.textBaseline = "middle";
      for (let i = 0; i <= 4; i++) {
        const value = max - (max - min) * i / 4, yy = y(value);
        ctx.strokeStyle = color("--border"); ctx.beginPath(); ctx.moveTo(left, yy); ctx.lineTo(width-right, yy); ctx.stroke();
        ctx.fillStyle = color("--muted"); ctx.fillText(number(value, 0), left-8, yy, left-12);
      }
      ctx.beginPath(); values.forEach((p, i) => i ? ctx.lineTo(x(i), y(plotted(p))) : ctx.moveTo(x(i), y(plotted(p))));
      ctx.strokeStyle = color(mode === "drawdown" ? "--negative" : "--accent"); ctx.lineWidth = 2.5; ctx.stroke();
      ctx.fillStyle = color("--muted"); ctx.textBaseline = "top"; ctx.textAlign = "left";
      ctx.fillText(values[0].timestamp.slice(0,10), left, height-bottom+8);
      ctx.textAlign = "right"; ctx.fillText(values.at(-1)!.timestamp.slice(0,10), width-right, height-bottom+8);
    }
    draw();
    const resize = new ResizeObserver(draw); resize.observe(canvas);
    const theme = new MutationObserver(draw); theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const media = window.matchMedia("(prefers-color-scheme: dark)"); media.addEventListener("change", draw);
    return () => { resize.disconnect(); theme.disconnect(); media.removeEventListener("change", draw); };
  }, [points,mode]);
  if (valid.length < 2) return <Empty title="Insufficient equity observations" description="At least two reported equity points are needed to draw a curve." />;
  return <div className="au-stack">
    <canvas ref={canvasRef} role="img" aria-label={`Simulated ${mode} curve, first value ${number(plotted(valid[0]))}, final value ${number(plotted(valid.at(-1)!))}`} style={{width:"100%",height:270,display:"block"}} />
    <details><summary className="au-small" style={{cursor:"pointer",fontWeight:650}}>View equity data ({valid.length} points)</summary><div className="au-table-wrap" style={{maxHeight:300,overflow:"auto", marginTop:12}}><table className="au-table"><thead><tr><th>Timestamp</th><th className="au-numeric">Equity</th><th className="au-numeric">Drawdown</th></tr></thead><tbody>{valid.map((p,i) => <tr key={p.timestamp+"-"+i}><td>{p.timestamp}</td><td className="au-numeric">{number(p.equity)}</td><td className="au-numeric">{number(p.drawdown)}%</td></tr>)}</tbody></table></div></details>
  </div>;
}
