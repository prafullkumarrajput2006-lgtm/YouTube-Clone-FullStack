require("dotenv").config();
const http = require("http");
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const { Server } = require("socket.io");

const authRoutes = require("./routes/authRoutes");
const videoRoutes = require("./routes/videoRoutes");
const subscriptionRoutes = require("./routes/subscriptionRoutes");
const downloadRoutes = require("./routes/downloadRoutes");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/videos", videoRoutes);
app.use("/api/subscriptions", subscriptionRoutes);
app.use("/api/downloads", downloadRoutes);

app.get("/", (req, res) => {
  res.json({ status: "ok", service: "VideoHub API" });
});

// In-memory video call rooms state
const callRooms = new Map();

function sanitizeRoomState(room) {
  return {
    roomId: room.roomId,
    hostSocketId: room.hostSocketId,
    locked: room.locked,
    permissions: room.permissions,
    participants: Array.from(room.participants.values()),
  };
}

io.on("connection", (socket) => {
  socket.on("call:join", ({ roomId, userName, audioEnabled = true, videoEnabled = true }) => {
    const cleanRoomId = String(roomId || "").trim().slice(0, 64);
    if (!cleanRoomId) return;

    let room = callRooms.get(cleanRoomId);
    if (!room) {
      room = {
        roomId: cleanRoomId,
        hostSocketId: socket.id,
        locked: false,
        permissions: {
          allowScreenShare: true,
          allowChat: true,
        },
        participants: new Map(),
      };
      callRooms.set(cleanRoomId, room);
    }

    if (room.locked && room.hostSocketId !== socket.id) {
      socket.emit("call:error", { message: "Meeting room is locked by the host." });
      return;
    }

    if (room.participants.size >= 12) {
      socket.emit("call:error", { message: "Room reached maximum participant limit (12)." });
      return;
    }

    socket.join(cleanRoomId);
    socket.data.roomId = cleanRoomId;

    const isHost = room.hostSocketId === socket.id;
    const participant = {
      socketId: socket.id,
      name: String(userName || "Guest").trim().slice(0, 40) || "Guest",
      isHost,
      isCoHost: false,
      audioEnabled: Boolean(audioEnabled),
      videoEnabled: Boolean(videoEnabled),
      handRaised: false,
      screenSharing: false,
    };

    room.participants.set(socket.id, participant);

    socket.emit("call:joined", {
      roomId: cleanRoomId,
      selfSocketId: socket.id,
      existingPeers: Array.from(room.participants.values()).filter((p) => p.socketId !== socket.id),
      roomState: sanitizeRoomState(room),
    });

    socket.to(cleanRoomId).emit("call:peer-joined", {
      peer: participant,
      roomState: sanitizeRoomState(room),
    });

    io.to(cleanRoomId).emit("call:room-updated", sanitizeRoomState(room));
  });

  socket.on("call:signal", ({ targetSocketId, signal }) => {
    if (!targetSocketId || !signal) return;
    io.to(targetSocketId).emit("call:signal", {
      fromSocketId: socket.id,
      signal,
    });
  });

  socket.on("call:media-state", ({ audioEnabled, videoEnabled, screenSharing, handRaised }) => {
    const roomId = socket.data.roomId;
    const room = roomId ? callRooms.get(roomId) : null;
    const p = room?.participants.get(socket.id);
    if (!room || !p) return;

    if (typeof audioEnabled === "boolean") p.audioEnabled = audioEnabled;
    if (typeof videoEnabled === "boolean") p.videoEnabled = videoEnabled;
    if (typeof screenSharing === "boolean") {
      if (screenSharing && !room.permissions.allowScreenShare && !p.isHost && !p.isCoHost) {
        socket.emit("call:error", { message: "Screen sharing is restricted by host." });
        return;
      }
      p.screenSharing = screenSharing;
    }
    if (typeof handRaised === "boolean") p.handRaised = handRaised;

    io.to(roomId).emit("call:room-updated", sanitizeRoomState(room));
  });

  socket.on("call:chat", ({ message, fileMeta }) => {
    const roomId = socket.data.roomId;
    const room = roomId ? callRooms.get(roomId) : null;
    const sender = room?.participants.get(socket.id);
    if (!room || !sender) return;

    if (!room.permissions.allowChat && !sender.isHost && !sender.isCoHost) {
      socket.emit("call:error", { message: "In-call chat is disabled by host." });
      return;
    }

    const cleanText = String(message || "").trim().slice(0, 500);
    if (!cleanText && !fileMeta) return;

    io.to(roomId).emit("call:chat", {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      senderName: sender.name,
      senderSocketId: socket.id,
      message: cleanText,
      fileMeta: fileMeta || null,
      timestamp: new Date().toISOString(),
    });
  });

  socket.on("call:moderate", ({ action, targetSocketId, permissions }) => {
    const roomId = socket.data.roomId;
    const room = roomId ? callRooms.get(roomId) : null;
    if (!room) return;

    const actor = room.participants.get(socket.id);
    if (!actor || (!actor.isHost && !actor.isCoHost)) return;

    if (action === "mute-user" && targetSocketId) {
      const target = room.participants.get(targetSocketId);
      if (target) {
        target.audioEnabled = false;
        io.to(targetSocketId).emit("call:force-mute");
      }
    } else if (action === "kick-user" && targetSocketId && targetSocketId !== room.hostSocketId) {
      const target = room.participants.get(targetSocketId);
      if (target) {
        room.participants.delete(targetSocketId);
        io.to(targetSocketId).emit("call:kicked");
        const targetSock = io.sockets.sockets.get(targetSocketId);
        if (targetSock) {
          targetSock.leave(roomId);
          targetSock.data.roomId = null;
        }
        socket.to(roomId).emit("call:peer-left", { socketId: targetSocketId });
      }
    } else if (action === "toggle-lock" && actor.isHost) {
      room.locked = !room.locked;
    } else if (action === "toggle-cohost" && targetSocketId && actor.isHost) {
      const target = room.participants.get(targetSocketId);
      if (target && !target.isHost) {
        target.isCoHost = !target.isCoHost;
      }
    } else if (action === "update-permissions" && permissions) {
      room.permissions = {
        allowScreenShare:
          typeof permissions.allowScreenShare === "boolean"
            ? permissions.allowScreenShare
            : room.permissions.allowScreenShare,
        allowChat:
          typeof permissions.allowChat === "boolean"
            ? permissions.allowChat
            : room.permissions.allowChat,
      };
    }

    io.to(roomId).emit("call:room-updated", sanitizeRoomState(room));
  });

  socket.on("call:leave", () => {
    handlePeerLeave(socket);
  });

  socket.on("disconnect", () => {
    handlePeerLeave(socket);
  });

  function handlePeerLeave(sock) {
    const roomId = sock.data.roomId;
    if (!roomId) return;
    const room = callRooms.get(roomId);
    sock.leave(roomId);
    sock.data.roomId = null;
    if (!room) return;

    room.participants.delete(sock.id);
    sock.to(roomId).emit("call:peer-left", { socketId: sock.id });

    if (room.participants.size === 0) {
      callRooms.delete(roomId);
      return;
    }

    if (room.hostSocketId === sock.id) {
      const nextHost = room.participants.values().next().value;
      if (nextHost) {
        room.hostSocketId = nextHost.socketId;
        nextHost.isHost = true;
        nextHost.isCoHost = false;
      }
    }

    io.to(roomId).emit("call:room-updated", sanitizeRoomState(room));
  }
});

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => {
    console.log("MongoDB connected");
    server.listen(PORT, () => console.log(`Server + Socket.io running on port ${PORT}`));
  })
  .catch((err) => {
    console.error("MongoDB connection error:", err.message);
  });
