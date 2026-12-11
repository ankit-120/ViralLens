const net = require("net");

const HOST = "127.0.0.1";
const PORT = 5433;
const TIMEOUT_MS = 30000;
const start = Date.now();

function tryConnect() {
  const socket = net.createConnection(PORT, HOST);
  socket.on("connect", () => {
    socket.end();
    process.exit(0);
  });
  socket.on("error", () => {
    socket.destroy();
    if (Date.now() - start > TIMEOUT_MS) {
      console.error("Timed out waiting for Postgres on " + HOST + ":" + PORT);
      process.exit(1);
    }
    setTimeout(tryConnect, 500);
  });
}

console.log("Waiting for Postgres at " + HOST + ":" + PORT + "...");
tryConnect();
