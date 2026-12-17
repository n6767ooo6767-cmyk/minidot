
export interface Env {
  DB: D1Database;
  JOBS: Queue;

  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  ALLOWED_TELEGRAM_USER_ID: string;

  OPENROUTER_API_KEY: string;
  GITHUB_TOKEN: string;
  GITHUB_REPO: string;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
    },
  });

async function telegram(
  env: Env,
  method: string,
  body: unknown,
) {
  const response = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );

  const data = await response.json() as any;

  if (!response.ok || !data.ok) {
    throw new Error("Telegram API error");
  }

  return data;
}

async function send(
  env: Env,
  chatId: number,
  text: string,
) {
  await telegram(env, "sendMessage", {
    chat_id: chatId,
    text: text.slice(0, 3900),
  });
}

async function askAI(env: Env, task: string) {
  const response = await fetch(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "openrouter/free",
        temperature: 0.2,
        max_tokens: 6000,
        messages: [
          {
            role: "system",
            content: `
You are MiniDot Developer.

Return ONLY valid JSON:
{
  "title": "Short title",
  "summary": "Description",
  "files": [
    {
      "path": "src/example.ts",
      "content": "complete file content"
    }
  ]
}

Rules:
- Maximum 5 files.
- Maximum 20 KB per file.
- Only src/, docs/, tests/.
- Never modify secrets or deployment settings.
- Never execute generated code.
`,
          },
          {
            role: "user",
            content: task,
          },
        ],
      }),
    },
  );

  if (!response.ok) {
    throw new Error(`OpenRouter error: ${response.status}`);
  }

  const data = await response.json() as any;

  return data.choices?.[0]?.message?.content || "";
}

async function github(
  env: Env,
  path: string,
  options: RequestInit = {},
) {
  const response = await fetch(
    `https://api.github.com${path}`,
    {
      ...options,
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        ...options.headers,
      },
    },
  );

  const data = await response.json() as any;

  if (!response.ok) {
    throw new Error(
      `GitHub API error: ${data.message || response.status}`,
    );
  }

  return data;
}

function validateFiles(files: any[]) {
  if (!Array.isArray(files) || files.length < 1 || files.length > 5) {
    throw new Error("Invalid file count");
  }

  const seen = new Set<string>();

  for (const file of files) {
    if (
      typeof file.path !== "string" ||
      typeof file.content !== "string"
    ) {
      throw new Error("Invalid file");
    }

    if (
      !/^(src|docs|tests)\/[A-Za-z0-9._/-]+\.(ts|tsx|js|jsx|md|json|css|html)$/.test(file.path) ||
      file.path.includes("..") ||
      file.path.includes("\\") ||
      file.content.length > 20000 ||
      seen.has(file.path)
    ) {
      throw new Error("Blocked file: " + file.path);
    }

    seen.add(file.path);
  }

  return files;
}

async function createPullRequest(
  env: Env,
  task: string,
) {
  const [owner, repo] = env.GITHUB_REPO.split("/");

  if (!owner || !repo) {
    throw new Error("Invalid GITHUB_REPO");
  }

  const base = await github(
    env,
    `/repos/${owner}/${repo}/git/ref/heads/main`,
  );

  const branch = `minidot/task-${Date.now()}`;

  await github(
    env,
    `/repos/${owner}/${repo}/git/refs`,
    {
      method: "POST",
      body: JSON.stringify({
        ref: `refs/heads/${branch}`,
        sha: base.object.sha,
      }),
    },
  );

  const raw = await askAI(env, task);

  const proposal = JSON.parse(
    raw.replace(/^```json\s*/, "").replace(/\s*```$/, ""),
  );

  const files = validateFiles(proposal.files);

  for (const file of files) {
    let sha: string | undefined;

    try {
      const current = await github(
        env,
        `/repos/${owner}/${repo}/contents/${file.path}?ref=${branch}`,
      );

      sha = current.sha;
    } catch {
      // New file.
    }

    await github(
      env,
      `/repos/${owner}/${repo}/contents/${file.path}`,
      {
        method: "PUT",
        body: JSON.stringify({
          message: "MiniDot: " + proposal.title,
          branch,
          content: btoa(
            unescape(encodeURIComponent(file.content)),
          ),
          ...(sha ? { sha } : {}),
        }),
      },
    );
  }

  return github(
    env,
    `/repos/${owner}/${repo}/pulls`,
    {
      method: "POST",
      body: JSON.stringify({
        title: proposal.title,
        head: branch,
        base: "main",
        body:
          proposal.summary +
          "\n\nGenerated by MiniDot. Review before merging.",
      }),
    },
  );
}

async function handleUpdate(
  update: any,
  env: Env,
) {
  const message = update.message;

  if (!message?.from?.id || !message.chat?.id) {
    return;
  }

  if (
    String(message.from.id) !==
    env.ALLOWED_TELEGRAM_USER_ID
  ) {
    return;
  }

  const text = String(message.text || "").trim();

  if (text === "/start" || text === "/help") {
    await send(
      env,
      message.chat.id,
      "Привет! Я MiniDot Developer.\n\n" +
      "/code <задача> — создать Pull Request\n" +
      "/status — проверить подключение\n" +
      "/help — помощь",
    );
    return;
  }

  if (text === "/status") {
    await send(
      env,
      message.chat.id,
      "MiniDot работает.\nGitHub: " +
      (env.GITHUB_TOKEN ? "подключён" : "не подключён"),
    );
    return;
  }

  if (text.startsWith("/code ")) {
    await send(
      env,
      message.chat.id,
      "Принял задачу. Генерирую изменения...",
    );

    try {
      const pr = await createPullRequest(
        env,
        text.slice(6),
      );

      await send(
        env,
        message.chat.id,
        `Готово!\nPull Request #${pr.number}\n${pr.html_url}\n\nПроверь изменения перед объединением.`,
      );
    } catch (error) {
      await send(
        env,
        message.chat.id,
        "Ошибка: " +
        (error instanceof Error
          ? error.message
          : "Unknown error"),
      );
    }
  }
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);

    if (
      request.method === "GET" &&
      url.pathname === "/health"
    ) {
      return json({
        ok: true,
        service: "MiniDot Developer",
        github: Boolean(env.GITHUB_TOKEN),
      });
    }

    if (
      request.method === "POST" &&
      url.pathname === "/setup"
    ) {
      if (
        request.headers.get("Authorization") !==
        `Bearer ${env.TELEGRAM_WEBHOOK_SECRET}`
      ) {
        return json({ error: "Unauthorized" }, 401);
      }

      const result = await telegram(
        env,
        "setWebhook",
        {
          url: `${url.origin}/telegram`,
          secret_token: env.TELEGRAM_WEBHOOK_SECRET,
          allowed_updates: ["message"],
        },
      );

      return json({
        ok: true,
        webhook: result.result,
      });
    }

    if (
      request.method === "POST" &&
      url.pathname === "/telegram"
    ) {
      if (
        request.headers.get(
          "X-Telegram-Bot-Api-Secret-Token",
        ) !== env.TELEGRAM_WEBHOOK_SECRET
      ) {
        return json({ error: "Unauthorized" }, 401);
      }

      await handleUpdate(
        await request.json(),
        env,
      );

      return new Response("ok");
    }

    return json({
      service: "MiniDot Developer",
      status: "ready",
    });
  },
};
