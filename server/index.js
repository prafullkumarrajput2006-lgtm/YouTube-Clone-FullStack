require("dotenv").config();
const http = require("http");
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const { Server } = require("socket.io");
const videoRoutes = require("./routes/videoRoutes");
const authRoutes = require("./routes/authRoutes");
const subscriptionRoutes = require("./routes/subscriptionRoutes");
const downloadRoutes = require("./routes/downloadRoutes");

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.get("/", (req, res) => {
  res.json({
    status: "OK",
    message: "VideoHub Backend + WebRTC Signaling Server Running",
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/videos", videoRoutes);
app.use("/api/subscriptions", subscriptionRoutes);
app.use("/api/downloads", downloadRoutes);

const MAX_ROOM_PARTICIPANTS = 8;
const callRooms = new Map();

function serializeRoom(roomId) {
  const room = callRooms.get(roomId);
  if (!room) return null;
  return {
    roomId,
    hostSocketId: room.hostSocketId,
    locked: room.locked,
    hasPasscode: Boolean(room.passcode),
    maxParticipants: MAX_ROOM_PARTICIPANTS,
    permissions: room.permissions,
    participants: Array.from(room.participants.values()),
  };
}

io.on("connection", (socket) => {
  socket.on("call:join", ({ roomId, userName, passcode, audioEnabled = true, videoEnabled = true }) => {
    const cleanRoom = String(roomId || "").trim();
    if (!cleanRoom) {
      socket.emit("call:error", { message: "Room ID is required" });
      return;
    }

    let room = callRooms.get(cleanRoom);
    if (!room) {
      room = {
        hostSocketId: socket.id,
        locked: false,
        passcode: passcode ? String(passcode).trim() : "",
        permissions: { allowScreenShare: true, allowChat: true },
        participants: new Map(),
      };
      callRooms.set(cleanRoom, room);
    } else {
      if (room.locked) {
        socket.emit("call:error", { message: "Meeting is locked by the host." });
        return;
      }
      if (room.passcode && room.passcode !== String(passcode || "").trim()) {
        socket.emit("call:error", { message: "Incorrect meeting passcode." });
        return;
      }
      if (room.participants.size >= MAX_ROOM_PARTICIPANTS) {
        socket.emit("call:error", {
          message: `Maximum participant limit (${MAX_ROOM_PARTICIPANTS}) reached.`,
        });
        return;
      }
    }

    const participant = {
      socketId: socket.id,
      name: String(userName || "Guest").trim() || "Guest",
      isHost: room.hostSocketId === socket.id,
      isCoHost: false,
      audioEnabled: Boolean(audioEnabled),
      videoEnabled: Boolean(videoEnabled),
      handRaised: false,
      screenSharing: false,
    };

    const existingPeers = Array.from(room.participants.values());
    room.participants.set(socket.id, participant);
    socket.join(cleanRoom);
    socket.data.roomId = cleanRoom;

    socket.emit("call:joined", {
      selfSocketId: socket.id,
      existingPeers,
      roomState: serializeRoom(cleanRoom),
    });

    socket.to(cleanRoom).emit("call:peer-joined", {
      peer: participant,
      roomState: serializeRoom(cleanRoom),
    });
  });

  socket.on("call:signal", ({ targetSocketId, signal }) => {
    if (!targetSocketId || !signal) return;
    io.to(targetSocketId).emit("call:signal", {
      fromSocketId: socket.id,
      signal,
    });
  });

  socket.on("call:media-state", (updates) => {
    const roomId = socket.data.roomId;
    const room = roomId ? callRooms.get(roomId) : null;
    if (!room) return;
    const p = room.participants.get(socket.id);
    if (!p) return;

    if (typeof updates.audioEnabled === "boolean") p.audioEnabled = updates.audioEnabled;
    if (typeof updates.videoEnabled === "boolean") p.videoEnabled = updates.videoEnabled;
    if (typeof updates.handRaised === "boolean") p.handRaised = updates.handRaised;
    if (typeof updates.screenSharing === "boolean") {
      if (updates.screenSharing && !room.permissions.allowScreenShare && !p.isHost && !p.isCoHost) {
        socket.emit("call:error", { message: "Host disabled screen sharing for participants." });
        return;
      }
      p.screenSharing = updates.screenSharing;
    }

    io.to(roomId).emit("call:room-updated", serializeRoom(roomId));
  });

  socket.on("call:chat", ({ message, fileMeta }) => {
    const roomId = socket.data.roomId;
    const room = roomId ? callRooms.get(roomId) : null;
    if (!room) return;
    const p = room.participants.get(socket.id);
    if (!p) return;
    if (!room.permissions.allowChat && !p.isHost && !p.isCoHost) {
      socket.emit("call:error", { message: "Chat is restricted by the host." });
      return;
    }

    io.to(roomId).emit("call:chat", {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      senderName: p.name,
      senderSocketId: socket.id,
      message: String(message || "").slice(0, 1000),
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

    if (action === "toggle-lock") {
      room.locked = !room.locked;
      io.to(roomId).emit("call:room-updated", serializeRoom(roomId));
    } else if (action === "update-permissions" && permissions) {
      room.permissions = { ...room.permissions, ...permissions };
      io.to(roomId).emit("call:room-updated", serializeRoom(roomId));
    } else if (action === "mute-user" && targetSocketId) {
      const target = room.participants.get(targetSocketId);
      if (target) {
        target.audioEnabled = false;
        io.to(targetSocketId).emit("call:force-mute");
        io.to(roomId).emit("call:room-updated", serializeRoom(roomId));
      }
    } else if (action === "toggle-cohost" && targetSocketId && actor.isHost) {
      const target = room.participants.get(targetSocketId);
      if (target) {
        target.isCoHost = !target.isCoHost;
        io.to(roomId).emit("call:room-updated", serializeRoom(roomId));
      }
    } else if (action === "kick-user" && targetSocketId) {
      const targetSocket = io.sockets.sockets.get(targetSocketId);
      if (targetSocket) {
        targetSocket.emit("call:kicked");
        targetSocket.leave(roomId);
        targetSocket.data.roomId = null;
      }
      room.participants.delete(targetSocketId);
      io.to(roomId).emit("call:peer-left", {
        socketId: targetSocketId,
        roomState: serializeRoom(roomId),
      });
    }
  });

  const leaveCurrentRoom = () => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = callRooms.get(roomId);
    socket.leave(roomId);
    socket.data.roomId = null;
    if (!room) return;

    room.participants.delete(socket.id);
    if (room.participants.size === 0) {
      callRooms.delete(roomId);
      return;
    }
    if (room.hostSocketId === socket.id) {
      const nextHost = room.participants.values().next().value;
      if (nextHost) {
        nextHost.isHost = true;
        room.hostSocketId = nextHost.socketId;
      }
    }
    io.to(roomId).emit("call:peer-left", {
      socketId: socket.id,
      roomState: serializeRoom(roomId),
    });
  };

  socket.on("call:leave", leaveCurrentRoom);
  socket.on("disconnect", leaveCurrentRoom);
});

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => {
    console.log("MongoDB connected");
    server.listen(PORT, () => console.log(`Server + Socket.io running on port ${PORT}`));
  })
  .catch((err) => {
    console.error("MongoDB connection error:", err.message);
    process.exit(1);
  });
