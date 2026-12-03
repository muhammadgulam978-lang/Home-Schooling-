const fs = require("node:fs");
const net = require("node:net");

function uploadedFiles(req) {
  if (req.file) return [req.file];
  if (Array.isArray(req.files)) return req.files;
  return Object.values(req.files || {}).flat();
}

function scanFile(filePath, {
  host = process.env.CLAMAV_HOST || "127.0.0.1",
  port = Number(process.env.CLAMAV_PORT || 3310),
  timeoutMs = 30000,
} = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.reject(new Error("CLAMAV_PORT must be a valid TCP port."));
  }
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const file = fs.createReadStream(filePath);
    let response = "";
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      file.destroy();
      socket.destroy();
      if (error) reject(error);
      else resolve(result);
    };

    socket.setTimeout(timeoutMs, () => finish(new Error("ClamAV scan timed out.")));
    socket.on("error", (error) => finish(new Error(`ClamAV is unavailable: ${error.message}`)));
    socket.on("data", (chunk) => {
      response += chunk.toString("utf8");
      if (!response.includes("\0")) return;
      const result = response.replace(/\0.*$/s, "").trim();
      if (result.endsWith(": OK")) return finish(null, "clean");
      if (result.endsWith(" FOUND")) return finish(null, "infected");
      finish(new Error(`ClamAV returned an error: ${result || "empty response"}`));
    });
    file.on("error", (error) => finish(new Error(`Unable to read uploaded file for scanning: ${error.message}`)));
    socket.on("connect", () => {
      socket.write(Buffer.from("zINSTREAM\0", "ascii"));
      file.on("data", (chunk) => {
        const header = Buffer.alloc(4);
        header.writeUInt32BE(chunk.length);
        if (!socket.write(Buffer.concat([header, chunk]))) {
          file.pause();
          socket.once("drain", () => file.resume());
        }
      });
      file.on("end", () => {
        const endOfStream = Buffer.alloc(4);
        socket.write(endOfStream);
      });
    });
  });
}

async function removeTemporaryUploads(files) {
  await Promise.all(files.map(async (file) => {
    try {
      await fs.promises.rm(file.path, { force: true });
    } catch (error) {
      console.error("Unable to remove a temporary upload after antivirus scanning.", error);
    }
  }));
}

function scanUploadedFiles(req, res, next) {
  const files = uploadedFiles(req);
  if (!files.length) return next();
  (async () => {
    try {
      for (const file of files) {
        const status = await scanFile(file.path);
        if (status === "infected") {
          await removeTemporaryUploads(files);
          return res.status(400).json({ error: "The uploaded file was rejected by the malware scanner." });
        }
        file.scanStatus = status;
      }
      next();
    } catch (error) {
      await removeTemporaryUploads(files);
      console.error("Upload blocked because antivirus scanning did not complete.", error);
      return res.status(503).json({ error: "Uploads are unavailable because the malware scanner could not verify the file." });
    }
  })();
}

module.exports = { scanFile, scanUploadedFiles };
