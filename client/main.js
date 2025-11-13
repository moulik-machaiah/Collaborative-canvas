// main.js - UI glue for the updated interface (join modal + top actions + proper cursors)
(function() {
  // DOM
  const canvasEl = document.getElementById('canvas');
  const mdl = document.getElementById('joinModal');
  const mdlName = document.getElementById('mdl-name');
  const mdlRoom = document.getElementById('mdl-room');
  const mdlJoinBtn = document.getElementById('mdl-join');
  const statusEl = document.getElementById('status');
  const roomNameEl = document.getElementById('roomName');
  const opCountEl = document.getElementById('opCount');

  const undoTop = document.getElementById('undoTop');
  const redoTop = document.getElementById('redoTop');
  const clearTop = document.getElementById('clearTop');
  const exportTop = document.getElementById('exportTop');

  const toolButtons = document.querySelectorAll('.tool');
  const colorPicker = document.getElementById('colorPicker');
  const widthRange = document.getElementById('width');
  const widthPreview = document.getElementById('widthPreview');

  const usersList = document.getElementById('users');
  const toast = document.getElementById('toast');

  // Get color preview elements
  const colorPreview = document.querySelector('.color-preview');
  const previewCircle = document.querySelector('.preview-circle');

  // canvas manager & layout
  function fitCanvas() {
    const wrap = document.getElementById('canvas-wrap');
    canvasEl.style.width = wrap.clientWidth + 'px';
    canvasEl.style.height = wrap.clientHeight + 'px';
  }
  fitCanvas();
  window.addEventListener('resize', () => { fitCanvas(); setTimeout(()=>cm.resize(), 120); });

  const cm = CanvasManager.makeCanvas(canvasEl);
  cm.resize();

  // app state
  let myName = null;
  let roomId = null;
  let currentTool = 'brush';
  let currentColor = '#000000';
  let opLog = [];
  const usersMap = new Map(); // userId -> {name,color}

  // cursors layer
  const cursorLayer = document.createElement('div');
  cursorLayer.style.position = 'absolute'; cursorLayer.style.left = '0'; cursorLayer.style.top = '0';
  cursorLayer.style.right = '0'; cursorLayer.style.bottom = '0'; cursorLayer.style.pointerEvents = 'none';
  document.getElementById('canvas-wrap').appendChild(cursorLayer);
  const remoteCursors = {}; // userId -> elem

  // toast helper
  let toastTimer = null;
  function showToast(msg, t=1500) {
    clearTimeout(toastTimer);
    const toastMessage = toast.querySelector('.toast-message');
    if (toastMessage) {
      toastMessage.textContent = msg;
    } else {
      toast.textContent = msg;
    }
    toast.classList.add('show');
    toastTimer = setTimeout(()=> toast.classList.remove('show'), t);
  }

  // join modal flow
  mdlJoinBtn.addEventListener('click', () => {
    const name = (mdlName.value || '').trim();
    const room = (mdlRoom.value || '').trim() || 'default';
    if (!name) { alert('Please enter your name'); return; }
    myName = name; roomId = room;
    // hide modal
    mdl.style.display = 'none';
    // UI updates
    statusEl.textContent = `Connected as ${myName}`;
    statusEl.classList.remove('disconnected');
    statusEl.classList.add('connected');
    roomNameEl.textContent = roomId;
    showToast(`Joined ${roomId} as ${myName}`);
    // send join to server
    WS.join(roomId, myName);
  });

  // tool selection
  function setTool(tool) { currentTool = tool; toolButtons.forEach(b => b.classList.toggle('active', b.dataset.tool===tool)); }
  toolButtons.forEach(b => b.addEventListener('click', ()=> setTool(b.dataset.tool)));
  setTool('brush');

  // Color preview update function
  function updateColorPreview() {
    if (colorPreview) {
      colorPreview.style.background = currentColor;
    }
    if (previewCircle) {
      previewCircle.style.background = currentColor;
    }
  }

  // Width preview update function
  function updateWidthPreview() {
    const widthValue = widthRange.value;
    if (previewCircle) {
      const size = Math.min(widthValue, 40);
      previewCircle.style.width = size + 'px';
      previewCircle.style.height = size + 'px';
      previewCircle.style.background = currentColor;
    }
  }

  // color & width
  colorPicker.addEventListener('input', (e)=> { 
    currentColor = e.target.value;
    updateColorPreview();
    updateWidthPreview();
  });
  
  colorPicker.addEventListener('change', (e)=> { 
    currentColor = e.target.value;
    updateColorPreview();
    updateWidthPreview();
  });

  widthRange.addEventListener('input', ()=> { 
    updateWidthPreview();
  });

  // Initialize previews
  updateColorPreview();
  updateWidthPreview();

  // socket handlers
  WS.handlers.onSnapshot = (log) => { opLog = log.slice(); cm.loadLog(opLog); opCountEl.textContent = `Ops: ${opLog.length}`; };
  WS.handlers.onOp = (op) => { opLog.push(op); cm.receiveOp(op); opCountEl.textContent = `Ops: ${opLog.length}`; };
  WS.handlers.onBatch = (ops) => { for (const op of ops) { opLog.push(op); cm.receiveOp(op); } opCountEl.textContent = `Ops: ${opLog.length}`; };

  WS.handlers.onUsers = (users) => {
    usersList.innerHTML = '';
    usersMap.clear();
    users.forEach(u => {
      usersMap.set(u.userId, { name: u.name, color: u.color });
      const li = document.createElement('li'); li.className='user-item';
      const avatar = document.createElement('div'); avatar.className='user-avatar'; avatar.style.background = u.color; avatar.textContent = initials(u.name);
      const meta = document.createElement('div'); meta.innerHTML = `<div class="user-name">${u.name}</div><div class="muted">id: ${shortId(u.userId)}</div>`;
      li.appendChild(avatar); li.appendChild(meta); usersList.appendChild(li);
    });
  };

  // cursor handler: server sends {userId, x, y}
  WS.handlers.onCursor = ({ userId, x, y }) => {
    if (!userId) return;
    const info = usersMap.get(userId) || { name: 'User', color: '#444' };
    let el = remoteCursors[userId];
    if (!el) {
      el = document.createElement('div'); el.className = 'remote-cursor';
      const bubble = document.createElement('div'); bubble.className = 'remote-bubble'; bubble.textContent = info.name;
      const dot = document.createElement('div'); dot.className = 'remote-dot'; dot.style.background = info.color;
      el.appendChild(bubble); el.appendChild(dot);
      cursorLayer.appendChild(el); remoteCursors[userId] = el;
    }
    // update bubble text/color if changed
    const bubble = el.querySelector('.remote-bubble'); bubble.textContent = info.name;
    el.querySelector('.remote-dot').style.background = info.color;
    el.style.left = x + 'px'; el.style.top = y + 'px';
  };

  // drawing pointer handling
  let drawing = false; 
  let curStroke = null;
  let previewCtx = null;
  
  function getPos(e) {
    const r = canvasEl.getBoundingClientRect();
    const x = (e.clientX ?? (e.touches && e.touches[0].clientX)) - r.left;
    const y = (e.clientY ?? (e.touches && e.touches[0].clientY)) - r.top;
    return [x, y];
  }

  canvasEl.addEventListener('pointerdown', (e) => {
    if (!myName) { showToast('Join a room first'); return; }
    canvasEl.setPointerCapture(e.pointerId);
    drawing = true;
    const [x,y] = getPos(e);
    curStroke = { 
      color: currentTool==='eraser' ? '#000000' : currentColor, 
      width: parseInt(widthRange.value,10)||6, 
      tool: currentTool, 
      points: [[x,y]] 
    };
    previewCtx = canvasEl.getContext('2d');
  });

  canvasEl.addEventListener('pointermove', (e) => {
    const [x,y] = getPos(e);
    
    if (drawing && curStroke && previewCtx) {
      const prevLen = curStroke.points.length;
      curStroke.points.push([x,y]);
      
      // Draw the latest segment immediately for real-time feedback
      if (prevLen >= 1) {
        const prev = curStroke.points[prevLen - 1];
        const curr = curStroke.points[prevLen];
        
        previewCtx.lineCap = 'round';
        previewCtx.lineJoin = 'round';
        previewCtx.lineWidth = curStroke.width;
        
        if (curStroke.tool === 'eraser') {
          previewCtx.globalCompositeOperation = 'destination-out';
          previewCtx.strokeStyle = 'rgba(0,0,0,1)';
        } else {
          previewCtx.globalCompositeOperation = 'source-over';
          previewCtx.strokeStyle = curStroke.color;
        }
        
        previewCtx.beginPath();
        previewCtx.moveTo(prev[0], prev[1]);
        previewCtx.lineTo(curr[0], curr[1]);
        previewCtx.stroke();
        previewCtx.closePath();
        
        // Reset composite operation
        previewCtx.globalCompositeOperation = 'source-over';
      }
    }
    
    // always send cursor update
    if (myName && roomId) WS.sendCursor(roomId, x, y);
  });

  canvasEl.addEventListener('pointerup', (e) => {
    canvasEl.releasePointerCapture(e.pointerId);
    if (!drawing || !curStroke) return;
    drawing = false;
    previewCtx = null;
    WS.sendBatch(roomId, [curStroke]);
    curStroke = null;
  });
  
  canvasEl.addEventListener('pointercancel', ()=> { 
    drawing = false; 
    curStroke = null; 
    previewCtx = null;
  });

  // Undo / Redo / Clear / Export top actions
  undoTop.addEventListener('click', () => {
    for (let i = opLog.length-1; i>=0; i--) { 
      const op=opLog[i]; 
      if (op.type==='stroke' && isOpActive(op.opId)) { 
        WS.sendUndo(roomId, op.opId); 
        showToast('Undo'); 
        return; 
      } 
    }
    showToast('Nothing to undo');
  });
  
  redoTop.addEventListener('click', () => {
    for (let i = opLog.length-1; i>=0; i--) { 
      const op=opLog[i]; 
      if (op.type==='undo') { 
        const t=op.payload&&op.payload.targetOpId; 
        if (t && !isOpActive(t)) { 
          WS.sendRedo(roomId,t); 
          showToast('Redo'); 
          return; 
        } 
      } 
    }
    showToast('Nothing to redo');
  });
  
  clearTop.addEventListener('click', () => { 
    if (!confirm('Clear canvas for everyone?')) return; 
    WS.sendClear(roomId); 
    showToast('Cleared'); 
  });
  
  exportTop.addEventListener('click', () => { 
    const data = cm.exportPNG(); 
    const a=document.createElement('a'); 
    a.href=data; 
    a.download=`canvas-${Date.now()}.png`; 
    document.body.appendChild(a); 
    a.click(); 
    a.remove(); 
    showToast('Exported'); 
  });

  // helper to determine if op active
  function isOpActive(opId) {
    const active = new Set();
    for (const op of opLog) {
      if (op.type === 'stroke') active.add(op.opId);
      else if (op.type === 'clear') { active.clear(); active.add(op.opId); }
      else if (op.type === 'undo') { const t=op.payload&&op.payload.targetOpId; if (t) active.delete(t); }
      else if (op.type === 'redo') { const t=op.payload&&op.payload.targetOpId; if (t) active.add(t); }
    }
    return active.has(opId);
  }

  // some helpers
  function initials(name){ return (name||'').split(' ').map(s=>s[0]||'').slice(0,2).join('').toUpperCase(); }
  function shortId(id){ return (id||'').slice(0,6); }

  // expose debug dump
  window.__dumpState = () => { const s = cm.getState(); console.log('state', s.ops? s.ops.length:0); return s; };

  // initial UI
  setTimeout(()=> cm.resize(), 200);
})();