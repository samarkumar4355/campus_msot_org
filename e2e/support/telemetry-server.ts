import { createServer } from "node:http";

// Local test collector only. Never forwards envelopes to an external provider.
const envelopes: string[] = [];
createServer((request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "http://localhost:3200");
  response.setHeader("Access-Control-Allow-Headers", "content-type,x-sentry-auth");
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method === "GET") {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(envelopes));
    return;
  }
  let size = 0;
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => {
    size += chunk.length;
    if (size > 1_000_000) request.destroy();
    else chunks.push(chunk);
  });
  request.on("end", () => {
    envelopes.push(Buffer.concat(chunks).toString("utf8"));
    if (envelopes.length > 100) envelopes.shift();
    response.end("{}");
  });
}).listen(3311, "localhost");
