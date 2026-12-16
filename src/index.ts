import crypto from "node:crypto";

export interface PostPugClientOptions {
  /** Sending token (`pps_...`), Inbox API key (`ppk_...`), or User JWT */
  token: string;
  /** Defaults to https://api.postpug.io */
  baseUrl?: string;
  /** Request timeout in milliseconds (defaults to 30000) */
  timeoutMs?: number;
}

export interface SendEmailInput {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject?: string;
  html?: string;
  text?: string;
  templateId?: string;
  templateVariables?: Record<string, unknown>;
  category?: string;
  headers?: Record<string, string>;
  customVariables?: Record<string, string>;
  autoBcc?: string;
  unsubscribeUrl?: string;
  async?: boolean;
}

export interface SandboxListQuery {
  search?: string;
  recipient?: string;
  subject?: string;
  limit?: number;
  offset?: number;
}

export interface SubscribeDOIInput {
  email: string;
  firstName?: string;
  lastName?: string;
  listIds?: string[];
  tags?: string[];
  confirmUrl?: string;
}

export class PostPugError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, message: string, body: unknown) {
    super(message);
    this.name = "PostPugError";
    this.status = status;
    this.body = body;
  }
}

export class PostPugClient {
  private readonly token: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(options: PostPugClientOptions) {
    if (!options.token) {
      throw new Error("PostPugClient requires a non-empty token");
    }
    this.token = options.token;
    this.baseUrl = (options.baseUrl ?? "https://api.postpug.io").replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>
  ): Promise<T> {
    const isInboxKey = this.token.startsWith("ppk_");
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(isInboxKey ? { "X-API-Key": this.token } : { Authorization: `Bearer ${this.token}` }),
      ...extraHeaders,
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      // keep raw text
    }

    if (!res.ok) {
      const msg =
        typeof parsed === "object" && parsed !== null && "error" in parsed
          ? String((parsed as { error: unknown }).error)
          : `PostPug API error (${res.status})`;
      throw new PostPugError(res.status, msg, parsed);
    }
    return parsed as T;
  }

  /** Send a transactional email via POST /api/v1/send */
  send<T = Record<string, unknown>>(payload: SendEmailInput): Promise<T> {
    return this.request<T>("POST", "/api/v1/send", payload);
  }

  /** Enqueue a transactional email asynchronously via POST /api/v1/send/queue */
  sendQueue<T = Record<string, unknown>>(payload: SendEmailInput): Promise<T> {
    return this.request<T>("POST", "/api/v1/send/queue", payload);
  }

  /** Send a bulk email via POST /api/v1/bulk */
  sendBulk<T = Record<string, unknown>>(payload: SendEmailInput): Promise<T> {
    return this.request<T>("POST", "/api/v1/bulk", payload);
  }

  /** Enqueue a bulk email asynchronously via POST /api/v1/bulk/queue */
  sendBulkQueue<T = Record<string, unknown>>(payload: SendEmailInput): Promise<T> {
    return this.request<T>("POST", "/api/v1/bulk/queue", payload);
  }

  /** Inspect an async send job status via GET /api/v1/send/jobs/{jobId} */
  getSendJob<T = Record<string, unknown>>(jobId: string): Promise<T> {
    return this.request<T>("GET", `/api/v1/send/jobs/${encodeURIComponent(jobId)}`);
  }

  /** Retry a failed async send job via POST /api/v1/send/jobs/{jobId}/retry */
  retrySendJob<T = Record<string, unknown>>(jobId: string): Promise<T> {
    return this.request<T>("POST", `/api/v1/send/jobs/${encodeURIComponent(jobId)}/retry`);
  }

  /** List captured sandbox messages for E2E testing */
  listSandboxMessages<T = Record<string, unknown>>(
    inboxId: string,
    query?: SandboxListQuery
  ): Promise<T> {
    const params = new URLSearchParams();
    if (query?.search) params.set("search", query.search);
    if (query?.recipient) params.set("recipient", query.recipient);
    if (query?.subject) params.set("subject", query.subject);
    if (query?.limit !== undefined) params.set("limit", String(query.limit));
    if (query?.offset !== undefined) params.set("offset", String(query.offset));
    const qs = params.toString() ? `?${params.toString()}` : "";
    return this.request<T>("GET", `/api/inboxes/${encodeURIComponent(inboxId)}/messages${qs}`);
  }

  /** Fetch a single captured sandbox message including HTML Check & Spam Report */
  getSandboxMessage<T = Record<string, unknown>>(inboxId: string, messageId: string): Promise<T> {
    return this.request<T>(
      "GET",
      `/api/inboxes/${encodeURIComponent(inboxId)}/messages/${encodeURIComponent(messageId)}`
    );
  }

  /** Forward a captured sandbox message to a whitelisted real recipient */
  forwardSandboxMessage<T = Record<string, unknown>>(
    inboxId: string,
    messageId: string,
    recipient: string
  ): Promise<T> {
    return this.request<T>(
      "POST",
      `/api/inboxes/${encodeURIComponent(inboxId)}/messages/${encodeURIComponent(messageId)}/forward`,
      { recipient }
    );
  }

  /** Delete a single captured sandbox message */
  deleteSandboxMessage<T = Record<string, unknown>>(messageId: string): Promise<T> {
    return this.request<T>("DELETE", `/api/messages/${encodeURIComponent(messageId)}`);
  }

  /** Clear all messages in a sandbox inbox before a test suite */
  clearSandboxInbox<T = Record<string, unknown>>(inboxId: string): Promise<T> {
    return this.request<T>("DELETE", `/api/inboxes/${encodeURIComponent(inboxId)}/messages`);
  }

  /** List Handlebars templates in a workspace */
  listTemplates<T = Record<string, unknown>>(workspaceId: string): Promise<T> {
    return this.request<T>("GET", `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/templates`);
  }

  /** Render a live preview of a Handlebars template */
  previewTemplate<T = Record<string, unknown>>(
    templateId: string,
    variables: Record<string, unknown> = {}
  ): Promise<T> {
    return this.request<T>("POST", `/api/v1/templates/${encodeURIComponent(templateId)}/preview`, {
      variables,
    });
  }

  /** List suppressed email addresses in a workspace */
  listSuppressions<T = Record<string, unknown>>(workspaceId: string): Promise<T> {
    return this.request<T>("GET", `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/suppressions`);
  }

  /** Add an email address to the workspace suppression list */
  addSuppression<T = Record<string, unknown>>(
    workspaceId: string,
    email: string,
    reason = "manual"
  ): Promise<T> {
    return this.request<T>("POST", `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/suppressions`, {
      email,
      reason,
    });
  }

  /** Remove an email address or suppression ID from the workspace suppression list */
  removeSuppression<T = Record<string, unknown>>(
    workspaceId: string,
    idOrEmail: string
  ): Promise<T> {
    return this.request<T>(
      "DELETE",
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/suppressions/${encodeURIComponent(idOrEmail)}`
    );
  }

  /** Start a GDPR Double Opt-In subscription flow */
  subscribeDOI<T = Record<string, unknown>>(
    workspaceId: string,
    payload: SubscribeDOIInput
  ): Promise<T> {
    return this.request<T>(
      "POST",
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/doi/subscribe`,
      payload
    );
  }

  /** Discover available PostPug MCP JSON-RPC 2.0 tools */
  mcpListTools<T = Record<string, unknown>>(): Promise<T> {
    return this.request<T>("POST", "/api/v1/mcp", {
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/list",
    });
  }

  /** Invoke a PostPug MCP JSON-RPC 2.0 tool */
  mcpCall<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    return this.request<T>("POST", "/api/v1/mcp", {
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args },
    });
  }
}

/** Verify a PostPug HMAC-SHA256 webhook signature (`X-PostPug-Signature`) in constant time. */
export function verifyWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string,
  secret: string
): boolean {
  if (!secret || !signatureHeader) {
    return false;
  }
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const provided = signatureHeader.replace(/^sha256=/, "");
  if (provided.length !== expected.length || !/^[0-9a-fA-F]+$/.test(provided)) {
    return false;
  }
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(provided, "hex");
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}
