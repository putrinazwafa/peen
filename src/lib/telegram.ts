const TELEGRAM_API_BASE = "https://api.telegram.org";

export interface InlineKeyboardButton {
  text: string;
  callback_data: string;
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

export interface ReplyKeyboardMarkup {
  keyboard: Array<Array<{ text: string }>>;
  resize_keyboard?: boolean;
  is_persistent?: boolean;
}

export type TelegramReplyMarkup = InlineKeyboardMarkup | ReplyKeyboardMarkup;

export const BTN_MATERI = "📚 Simpan Materi";
export const BTN_STUDY = "🧠 Study Buddy AI";
export const BTN_DEADLINE = "⏰ Cek Deadline";
export const BTN_TUGAS_SELESAI = "✅ Tugas Selesai";
export const BTN_TAMBAH_PENGINGAT = "➕ Tambah Pengingat";
export const BTN_JADWAL = "📅 Jadwal Kuliah";

export const MAIN_MENU_KEYBOARD: ReplyKeyboardMarkup = {
  keyboard: [
    [{ text: BTN_MATERI }, { text: BTN_STUDY }],
    [{ text: BTN_DEADLINE }, { text: BTN_TUGAS_SELESAI }],
    [{ text: BTN_TAMBAH_PENGINGAT }, { text: BTN_JADWAL }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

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
    return true;
  }
  return headerValue === expected;
}

export async function sendTelegramMessage(
  chatId: number | string,
  htmlText: string,
  replyMarkup?: TelegramReplyMarkup
): Promise<void> {
  const token = getBotToken();
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text: htmlText,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  if (replyMarkup) {
    payload.reply_markup = replyMarkup;
  }

  const res = await fetch(`${TELEGRAM_API_BASE}/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Telegram sendMessage gagal (${res.status}): ${errText}`);
  }
}

export async function editTelegramMessage(
  chatId: number | string,
  messageId: number,
  htmlText: string,
  replyMarkup?: InlineKeyboardMarkup
): Promise<void> {
  const token = getBotToken();
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    message_id: messageId,
    text: htmlText,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  if (replyMarkup) {
    payload.reply_markup = replyMarkup;
  }

  await fetch(`${TELEGRAM_API_BASE}/bot${token}/editMessageText`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string
): Promise<void> {
  const token = getBotToken();
  await fetch(`${TELEGRAM_API_BASE}/bot${token}/answerCallbackQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      callback_query_id: callbackQueryId,
      text: text || undefined,
    }),
  });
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
