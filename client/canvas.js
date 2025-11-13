// canvas.js — polished canvas manager with smoothing & deterministic replay
(function(global) {
  const exports = {};
  const DPR = Math.max(1, window.devicePixelRatio || 1);

  function makeCanvas(canvasEl) {
    const ctx = canvasEl.getContext('2d');
    let ops = [];
    let active = new Set();
    let width = 0, height = 0;

    function resize() {
      const rect = canvasEl.getBoundingClientRect();
      width = Math.floor(rect.width * DPR);
      height = Math.floor(rect.height * DPR);
      canvasEl.width = width;
      canvasEl.height = height;
      canvasEl.style.width = rect.width + 'px';
      canvasEl.style.height = rect.height + 'px';
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      redraw();
    }

    function smoothPoints(points, tension = 0.45, segments = 4) {
      if (!points || points.length < 3) return points.slice();
      const out = [];
      for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[i === 0 ? i : i - 1];
        const p1 = points[i];
        const p2 = points[i + 1];
        const p3 = points[i + 2 < points.length ? i + 2 : i + 1];
        for (let t = 0; t < segments; t++) {
          const s = t / segments; const s2 = s*s; const s3 = s2*s;
          const b0 = -tension * s3 + 2 * tension * s2 - tension * s;
          const b1 = (2 - tension) * s3 + (tension - 3) * s2 + 1;
          const b2 = (tension - 2) * s3 + (3 - 2 * tension) * s2 + tension * s;
          const b3 = tension * s3 - tension * s2;
          const x = p0[0] * b0 + p1[0] * b1 + p2[0] * b2 + p3[0] * b3;
          const y = p0[1] * b0 + p1[1] * b1 + p2[1] * b2 + p3[1] * b3;
          out.push([x, y]);
        }
      }
      out.push(points[points.length - 1]);
      return out;
    }

    function drawStroke(stroke) {
      if (!stroke || !Array.isArray(stroke.points) || stroke.points.length === 0) return;
      const raw = stroke.points;
      const pts = raw.length > 3 ? smoothPoints(raw, 0.45, 4) : raw;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = stroke.width || 4;
      if (stroke.tool === 'eraser') { ctx.globalCompositeOperation = 'destination-out'; ctx.strokeStyle = 'rgba(0,0,0,1)'; }
      else { ctx.globalCompositeOperation = 'source-over'; ctx.strokeStyle = stroke.color || '#000'; }
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke(); ctx.closePath(); ctx.globalCompositeOperation = 'source-over';
    }

    function clearCanvasImmediate() { ctx.clearRect(0, 0, width / DPR, height / DPR); }

    function applyOp(op) {
      ops.push(op);
      if (op.type === 'stroke') active.add(op.opId);
      else if (op.type === 'clear') { active.clear(); active.add(op.opId); }
      else if (op.type === 'undo') { const t = op.payload && op.payload.targetOpId; if (t) active.delete(t); }
      else if (op.type === 'redo') { const t = op.payload && op.payload.targetOpId; if (t) active.add(t); }
    }

    function loadLog(log) { ops = []; active = new Set(); for (const op of log || []) applyOp(op); redraw(); }
    function receiveOp(op) { applyOp(op); if (op.type === 'stroke') drawStroke(op.payload); else if (op.type==='clear') clearCanvasImmediate(); else if (op.type==='undo'||op.type==='redo') redraw(); }

    function redraw() { clearCanvasImmediate(); for (const op of ops) { if (!active.has(op.opId)) continue; if (op.type === 'stroke') drawStroke(op.payload); else if (op.type === 'clear') clearCanvasImmediate(); } }

    function exportPNG() { return canvasEl.toDataURL('image/png'); }

    return { resize, loadLog, receiveOp, redraw, getCanvasEl: () => canvasEl, exportPNG, getState: () => ({ ops: ops.slice(), active: new Set(active) }) };
  }

  exports.makeCanvas = makeCanvas;
  global.CanvasManager = exports;
})(window);
