const TELEGRAM_API_BASE = "https://api.telegram.org";

function getBotToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    throw new Error("TELEGRAM_BOT_TOKEN belum disetel di environment variables.");
  }
  return token;
}

export function escapeTelegramHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function isAuthorizedTelegramChat(chatId: number | string | undefined): boolean {
  const allowed = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!allowed || chatId === undefined || chatId === null) {
    return false;
  }
  return String(chatId).trim() === allowed;
}

export function isValidTelegramSecret(headerValue: string | null): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!expected) {
    // Jika secret tidak diatur, lewati pemeriksaan header (tetap dilindungi oleh TELEGRAM_CHAT_ID)
    return true;
  }
  return headerValue === expected;
}

export async function sendTelegramMessage(
  chatId: number | string,
  htmlText: string
): Promise<void> {
  const token = getBotToken();
  const res = await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: htmlText,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Telegram sendMessage gagal (${res.status}): ${errText}`);
  }
}

export async function downloadTelegramFile(
  fileId: string,
  fallbackFileName?: string,
  fallbackMimeType?: string
): Promise<{
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}> {
  const token = getBotToken();
  const fileMetaRes = await fetch(
    `${TELEGRAM_API_BASE}/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`
  );
  if (!fileMetaRes.ok) {
    throw new Error(`Telegram getFile gagal (${fileMetaRes.status})`);
  }

  const metaJson = (await fileMetaRes.json()) as {
    ok: boolean;
    result?: { file_path?: string };
  };

  const filePath = metaJson.result?.file_path;
  if (!metaJson.ok || !filePath) {
    throw new Error("Path file Telegram tidak ditemukan.");
  }

  const fileRes = await fetch(`${TELEGRAM_API_BASE}/file/bot${token}/${filePath}`);
  if (!fileRes.ok) {
    throw new Error(`Gagal mengunduh file Telegram (${fileRes.status})`);
  }

  const arrayBuffer = await fileRes.arrayBuffer();
  const fileName = fallbackFileName || filePath.split("/").pop() || "file";
  const ext = fileName.split(".").pop()?.toLowerCase();

  let mimeType =
    fallbackMimeType || fileRes.headers.get("content-type") || "application/octet-stream";
  if (ext === "png") mimeType = "image/png";
  else if (ext === "webp") mimeType = "image/webp";
  else if (ext === "jpg" || ext === "jpeg") mimeType = "image/jpeg";
  else if (ext === "pdf") mimeType = "application/pdf";
  else if (ext === "pptx") {
    mimeType =
      "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  } else if (ext === "ppt") {
    mimeType = "application/vnd.ms-powerpoint";
  } else if (ext === "docx") {
    mimeType =
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }

  return {
    buffer: Buffer.from(arrayBuffer),
    mimeType,
    fileName,
  };
}
