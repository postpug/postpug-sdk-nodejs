# PostPug Node.js / TypeScript SDK (`@postpug/sdk`)

Official zero-dependency TypeScript & Node.js SDK for **[PostPug](https://postpug.io)** — EU-hosted SMTP Delivery, Email Sandbox, Signed Webhooks & MCP.

## Requirements

- Node.js `>= 20.0.0`

## Installation

```bash
npm install @postpug/sdk
```

## Quickstart

### Send a Transactional Email

```ts
import { PostPugClient } from "@postpug/sdk";

const client = new PostPugClient({
  token: process.env.POSTPUG_SENDING_TOKEN!, // pps_...
});

const result = await client.send({
  from: "Acme App <no-reply@acme.example>",
  to: ["customer@example.org"],
  subject: "Welcome to Acme",
  html: "<h1>Hello!</h1><p>Your account is ready.</p>",
  text: "Hello! Your account is ready.",
  category: "welcome",
});

console.log(result);
```

### E2E Testing with Email Sandbox

```ts
import { PostPugClient } from "@postpug/sdk";

const sandbox = new PostPugClient({
  token: process.env.POSTPUG_INBOX_KEY!, // ppk_...
});

await sandbox.clearSandboxInbox("inb_123");
const { messages } = await sandbox.listSandboxMessages<{ messages: Array<{ id: string }> }>("inb_123", {
  recipient: "qa@example.org",
});
```

### Verify Webhook Signatures

```ts
import { verifyWebhookSignature } from "@postpug/sdk";

const isValid = verifyWebhookSignature(
  rawBody,
  req.headers["x-postpug-signature"] as string,
  process.env.POSTPUG_WEBHOOK_SECRET!
);
```

### Invoke MCP Tools

```ts
const quality = await sandbox.mcpCall("inspect_email_quality", {
  messageId: "msg_01j8x9k2m7",
});
```

## Documentation

- [PostPug Developer Guide](https://docs.postpug.io/developer-guide/)
- [Sending API Reference](https://docs.postpug.io/developer-guide/sending-api/)
- [Sandbox Testing API](https://docs.postpug.io/developer-guide/sandbox-testing-api/)
- [Webhooks & Events](https://docs.postpug.io/developer-guide/webhooks-and-events/)
- [MCP AI Integration](https://docs.postpug.io/developer-guide/mcp-ai-integration/)

## License

MIT © PostPug (Shopiqo UG)
