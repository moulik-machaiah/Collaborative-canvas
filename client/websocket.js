// websocket.js - lightweight socket wrapper with meta
(function(global) {
  const socket = io();

  const handlers = { onSnapshot: null, onOp: null, onBatch: null, onUsers: null, onCursor: null };

  function _meta() {
    return { clientTs: Date.now(), appTag: 'mouli-canvas-v0.1' };
  }

  socket.on('connect', () => console.log('ws:connected', socket.id));
  socket.on('snapshot', payload => { if (handlers.onSnapshot) handlers.onSnapshot(payload.log || []); });
  socket.on('op', op => { if (handlers.onOp) handlers.onOp(op); });
  socket.on('batch', ops => { if (handlers.onBatch) handlers.onBatch(ops); });
  socket.on('users', users => { if (handlers.onUsers) handlers.onUsers(users); });
  socket.on('cursor', c => { if (handlers.onCursor) handlers.onCursor(c); });

  function join(roomId, name) { socket.emit('join', { roomId, userName: name, meta: _meta() }); }
  function sendCursor(roomId, x, y) { socket.emit('cursor', { roomId, x, y, meta: _meta() }); }
  function sendStroke(roomId, stroke) { socket.emit('stroke', { roomId, stroke, meta: _meta() }); }
  function sendBatch(roomId, strokes) { socket.emit('batch', { roomId, strokes, meta: _meta() }); }
  function sendUndo(roomId, targetOpId) { socket.emit('undo', { roomId, targetOpId, meta: _meta() }); }
  function sendRedo(roomId, targetOpId) { socket.emit('redo', { roomId, targetOpId, meta: _meta() }); }
  function sendClear(roomId) { socket.emit('clear', { roomId, meta: _meta() }); }

  global.WS = { join, sendCursor, sendStroke, sendBatch, sendUndo, sendRedo, sendClear, handlers };
})(window);
