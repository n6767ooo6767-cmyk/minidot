export interface Env {
  DB: D1Database;
  JOBS: Queue;
  OPENROUTER_API_KEY: string;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  ALLOWED_TELEGRAM_USER_ID: string;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return json({
        ok: true,
        service: "MiniDot Developer",
        githubConfigured: false,
        codeExecution: "not-configured",
      });
    }

    if (request.method === "POST" && url.pathname === "/telegram") {
      const secret = request.headers.get(
        "X-Telegram-Bot-Api-Secret-Token",
      );
      if (!secret || secret !== env.TELEGRAM_WEBHOOK_SECRET) {
        return json({ error: "unauthorized" }, 401);
      }

      const update = (await request.json()) as {
        message?: {
          from?: { id?: number };
          chat?: { id?: number };
          text?: string;
        };
      };

      const message = update.message;
      if (
        !message?.chat?.id ||
        !message.from?.id ||
        String(message.from.id) !== env.ALLOWED_TELEGRAM_USER_ID
      ) {
        return new Response("ok");
      }

      // This scaffold intentionally does not execute generated code.
      // Add the bounded planner/repository workflow in a later milestone.
      return new Response("ok");
    }

    return json({ service: "MiniDot Developer", status: "ready" });
  },
};
