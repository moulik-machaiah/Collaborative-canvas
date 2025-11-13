const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'client');
app.use(express.static(PUBLIC_DIR));

// Simple persistent storage for last snapshot (optional)
const SNAPSHOT_FILE = path.join(__dirname, 'last_snapshot.json');

// In-memory rooms: { roomId: { users: Map(socketId->user), log: [], snapshot: null, seq: 0 } }
const rooms = {};

function ensureRoom(roomId) {
  if (!rooms[roomId]) {
    rooms[roomId] = {
      users: new Map(),
      log: [],       // array of ops {opId, seq, type, payload, userId}
      seq: 0,
      snapshot: null
    };
    // try to load from file (single-room)
    try {
      if (fs.existsSync(SNAPSHOT_FILE)) {
        const data = JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8'));
        if (data.roomId === roomId && Array.isArray(data.log)) {
          rooms[roomId].log = data.log;
          rooms[roomId].seq = data.seq || data.log.length;
        }
      }
    } catch (e) { console.error('snapshot load error', e); }
  }
  return rooms[roomId];
}

function persistSnapshot(roomId) {
  // for demo simply write the op log to file
  try {
    fs.writeFileSync(SNAPSHOT_FILE, JSON.stringify({
      roomId,
      seq: rooms[roomId].seq,
      log: rooms[roomId].log
    }));
  } catch (e) {
    console.error('persist error', e);
  }
}

// Apply op: push to room log with server seq
function appendOp(room, op) {
  room.seq += 1;
  const serverOp = Object.assign({}, op, { seq: room.seq });
  room.log.push(serverOp);
  // (optional) keep a trimmed log to avoid memory growth in demo
  if (room.log.length > 2000) room.log.splice(0, room.log.length - 1000);
  return serverOp;
}

// On client connection
io.on('connection', (socket) => {
  let currentRoom = null;
  let user = null;

  socket.on('join', ({ roomId = 'default', userName }) => {
    currentRoom = roomId;
    const room = ensureRoom(roomId);

    user = {
      socketId: socket.id,
      userId: uuidv4(),
      name: userName || 'Anonymous',
      color: '#' + Math.floor(Math.random()*16777215).toString(16).padStart(6, '0')
    };

    room.users.set(socket.id, user);
    socket.join(roomId);

    // Send snapshot (op log) and current users
    socket.emit('snapshot', { log: room.log });

    // Broadcast user list
    const userList = Array.from(room.users.values()).map(u => ({ userId: u.userId, name: u.name, color: u.color }));
    io.to(roomId).emit('users', userList);

    // announce
    io.to(roomId).emit('user-joined', { userId: user.userId, name: user.name, color: user.color });
    console.log(`${user.name} joined ${roomId}`);
  });

  socket.on('cursor', ({ roomId, x, y }) => {
    if (!roomId) return;
    const room = rooms[roomId];
    if (!room) return;
    const u = room.users.get(socket.id);
    if (!u) return;
    // broadcast cursor to others
    socket.to(roomId).emit('cursor', { userId: u.userId, x, y });
  });

  socket.on('stroke', ({ roomId, stroke }) => {
    if (!roomId || !stroke) return;
    const room = ensureRoom(roomId);
    const u = room.users.get(socket.id);
    if (!u) return;
    const op = {
      opId: uuidv4(),
      type: 'stroke',
      payload: stroke,
      userId: u.userId,
      timestamp: Date.now()
    };
    const serverOp = appendOp(room, op);
    io.to(roomId).emit('op', serverOp);
  });

  // allow batching
  socket.on('batch', ({ roomId, strokes }) => {
    if (!roomId || !Array.isArray(strokes)) return;
    const room = ensureRoom(roomId);
    const u = room.users.get(socket.id);
    if (!u) return;
    const ops = strokes.map(s => ({
      opId: uuidv4(),
      type: 'stroke',
      payload: s,
      userId: u.userId,
      timestamp: Date.now()
    }));
    const serverOps = ops.map(op => appendOp(room, op));
    // Emit a batch
    io.to(roomId).emit('batch', serverOps);
  });

  socket.on('undo', ({ roomId, targetOpId }) => {
    if (!roomId || !targetOpId) return;
    const room = ensureRoom(roomId);
    const u = room.users.get(socket.id);
    if (!u) return;
    const op = {
      opId: uuidv4(),
      type: 'undo',
      payload: { targetOpId },
      userId: u.userId,
      timestamp: Date.now()
    };
    const serverOp = appendOp(room, op);
    io.to(roomId).emit('op', serverOp);
  });

  socket.on('redo', ({ roomId, targetOpId }) => {
    if (!roomId || !targetOpId) return;
    const room = ensureRoom(roomId);
    const u = room.users.get(socket.id);
    if (!u) return;
    const op = {
      opId: uuidv4(),
      type: 'redo',
      payload: { targetOpId },
      userId: u.userId,
      timestamp: Date.now()
    };
    const serverOp = appendOp(room, op);
    io.to(roomId).emit('op', serverOp);
  });

  socket.on('clear', ({ roomId }) => {
    if (!roomId) return;
    const room = ensureRoom(roomId);
    const u = room.users.get(socket.id);
    if (!u) return;
    const op = {
      opId: uuidv4(),
      type: 'clear',
      payload: {},
      userId: u.userId,
      timestamp: Date.now()
    };
    const serverOp = appendOp(room, op);
    io.to(roomId).emit('op', serverOp);
  });

  socket.on('disconnect', () => {
    if (!currentRoom) return;
    const room = rooms[currentRoom];
    if (!room) return;
    room.users.delete(socket.id);
    // broadcast user list
    const userList = Array.from(room.users.values()).map(u => ({ userId: u.userId, name: u.name, color: u.color }));
    io.to(currentRoom).emit('users', userList);
    io.to(currentRoom).emit('user-left', { socketId: socket.id });
    console.log(`socket disconnected ${socket.id}`);
    // persist snapshot to disk (simple)
    try {
      persistSnapshot(currentRoom);
    } catch (e) { console.error('persist err', e); }
  });
});

server.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
  console.log(`Open http://localhost:${PORT}`);
});
