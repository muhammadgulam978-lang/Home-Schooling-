const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { scanFile } = require("../clamav");

async function createScannerServer(result) {
  const server = net.createServer((socket) => {
    let buffer = Buffer.alloc(0);
    let offset = -1;
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (offset < 0) {
        const marker = buffer.indexOf(Buffer.from("zINSTREAM\0"));
        if (marker < 0) return;
        offset = marker + Buffer.byteLength("zINSTREAM\0");
      }
      while (buffer.length >= offset + 4) {
        const size = buffer.readUInt32BE(offset);
        if (buffer.length < offset + 4 + size) return;
        offset += 4 + size;
        if (size === 0) {
          socket.end(Buffer.from(`stream: ${result}\0`));
          return;
        }
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, port: server.address().port };
}

test("ClamAV stream scanning accepts only a clean response", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "edupilot-clamav-"));
  const filePath = path.join(directory, "upload.bin");
  fs.writeFileSync(filePath, Buffer.from("safe upload payload"));
  const scanner = await createScannerServer("OK");
  t.after(() => {
    scanner.server.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  assert.equal(await scanFile(filePath, { host: "127.0.0.1", port: scanner.port }), "clean");
});

test("ClamAV stream scanning reports infected responses", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "edupilot-clamav-"));
  const filePath = path.join(directory, "upload.bin");
  fs.writeFileSync(filePath, Buffer.from("test payload"));
  const scanner = await createScannerServer("Eicar-Test-Signature FOUND");
  t.after(() => {
    scanner.server.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  assert.equal(await scanFile(filePath, { host: "127.0.0.1", port: scanner.port }), "infected");
});

test("ClamAV connection failures are surfaced", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "edupilot-clamav-"));
  const filePath = path.join(directory, "upload.bin");
  fs.writeFileSync(filePath, Buffer.from("test payload"));
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  await assert.rejects(scanFile(filePath, { host: "127.0.0.1", port }), /ClamAV is unavailable/);
});
