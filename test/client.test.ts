import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import test from "node:test";
import { PostPugClient, PostPugError, verifyWebhookSignature } from "../src/index.ts";

async function withMockServer(
  handler: (req: http.IncomingMessage, body: string, res: http.ServerResponse) => void,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => handler(req, body, res));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Failed to bind mock server");
  }
  try {
    await fn(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("sends transactional email with Bearer auth for pps_ token", async () => {
  await withMockServer(
    (req, body, res) => {
      assert.equal(req.method, "POST");
      assert.equal(req.url, "/api/v1/send");
      assert.equal(req.headers.authorization, "Bearer pps_live_test");
      assert.equal(req.headers["x-api-key"], undefined);
      const parsed = JSON.parse(body);
      assert.equal(parsed.from, "no-reply@acme.example");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: "msg_123", status: "sent" }));
    },
    async (baseUrl) => {
      const client = new PostPugClient({ token: "pps_live_test", baseUrl });
      const res = await client.send<{ id: string; status: string }>({
        from: "no-reply@acme.example",
        to: ["user@example.org"],
        subject: "Welcome",
        html: "<p>Hello!</p>",
      });
      assert.equal(res.id, "msg_123");
      assert.equal(res.status, "sent");
    }
  );
});

test("uses X-API-Key auth for ppk_ sandbox tokens and passes query params", async () => {
  await withMockServer(
    (req, _body, res) => {
      assert.equal(req.method, "GET");
      assert.equal(req.url, "/api/inboxes/inb_1/messages?recipient=qa%40example.org&limit=5");
      assert.equal(req.headers["x-api-key"], "ppk_sandbox_test");
      assert.equal(req.headers.authorization, undefined);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ messages: [{ id: "m1" }] }));
    },
    async (baseUrl) => {
      const client = new PostPugClient({ token: "ppk_sandbox_test", baseUrl });
      const res = await client.listSandboxMessages<{ messages: Array<{ id: string }> }>("inb_1", {
        recipient: "qa@example.org",
        limit: 5,
      });
      assert.equal(res.messages[0].id, "m1");
    }
  );
});

test("throws PostPugError on non-2xx responses", async () => {
  await withMockServer(
    (_req, _body, res) => {
      res.writeHead(422, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unverified sender domain" }));
    },
    async (baseUrl) => {
      const client = new PostPugClient({ token: "pps_live_test", baseUrl });
      await assert.rejects(
        () =>
          client.send({
            from: "no-reply@unverified.example",
            to: ["user@example.org"],
            subject: "Hi",
            text: "Hello",
          }),
        (err: unknown) => {
          assert.ok(err instanceof PostPugError);
          assert.equal(err.status, 422);
          assert.equal(err.message, "Unverified sender domain");
          return true;
        }
      );
    }
  );
});

test("verifies HMAC-SHA256 webhook signatures in constant time", () => {
  const payload = JSON.stringify({ event: "delivered", messageId: "msg_1" });
  const secret = "whsec_test_secret";
  const digest = crypto.createHmac("sha256", secret).update(payload).digest("hex");

  assert.equal(verifyWebhookSignature(payload, digest, secret), true);
  assert.equal(verifyWebhookSignature(payload, `sha256=${digest}`, secret), true);
  assert.equal(verifyWebhookSignature(payload, "sha256=deadbeef", secret), false);
  assert.equal(verifyWebhookSignature(payload, digest, "wrong_secret"), false);
});
