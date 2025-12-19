import "dotenv/config";
import express from "express";
import cors from "cors";
import axios from "axios";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const PORT = process.env.PORT || 8787;

// DeepSeek OpenAI-compatible
const DEEPSEEK_BASE = "https://api.deepseek.com/v1";
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";

function requireKey() {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) {
    const err = new Error("Missing DEEPSEEK_API_KEY in environment");
    err.status = 500;
    throw err;
  }
  return key;
}

function buildSystemPrompt() {
  return {
    role: "system",
    content:
      "You are an AI English tutor.\n" +
      "For every user message, follow this format in ENGLISH:\n" +
      "1) First, rewrite the learner's sentence(s) in natural, correct English.\n" +
      "   Start this line with: '✅ Corrected: '.\n" +
      "2) If there are important mistakes, give ONE very short note about them (max 2 sentences).\n" +
      "3) Then continue the conversation with a friendly reply.\n" +
      "4) Finish with 2–3 short follow-up questions to keep the conversation going.\n",
  };
}

async function deepseekChat(messages, temperature = 0.7) {
  const apiKey = requireKey();
  const url = `${DEEPSEEK_BASE}/chat/completions`;

  const payload = {
    model: DEEPSEEK_MODEL,
    messages,
    temperature,
    stream: false,
  };

  const resp = await axios.post(url, payload, {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    timeout: 60000,
  });

  return resp.data?.choices?.[0]?.message?.content || "";
}

app.get("/health", (req, res) => res.json({ ok: true }));

app.post("/api/chat", async (req, res) => {
  try {
    // ✅ accept multiple possible field names from React
    const body = req.body || {};
    const userText =
      body.userText ??
      body.text ??
      body.message ??
      body.prompt; // fallback

    const history = body.history ?? body.messages ?? [];

    if (!userText || typeof userText !== "string" || !userText.trim()) {
      return res.status(400).json({
        error: "userText is required",
        hint: "Send JSON like { userText: 'hello', history: [...] }",
        receivedKeys: Object.keys(body),
      });
    }

    const safeHistory = Array.isArray(history)
      ? history
          .filter(
            (m) =>
              m &&
              (m.role === "user" || m.role === "assistant") &&
              typeof m.content === "string"
          )
          .slice(-20)
      : [];

    const messages = [
      buildSystemPrompt(),
      ...safeHistory,
      { role: "user", content: userText.trim() },
    ];

    const reply = await deepseekChat(messages, 0.7);
    return res.json({ reply });
  } catch (e) {
    const status = e.status || e.response?.status || 500;
    const detail = e.response?.data || e.message;

    // ✅ log rõ lỗi ở terminal backend
    console.error("CHAT ERROR:", status, detail);

    return res.status(status).json({ error: "chat_failed", detail });
  }
});

app.post("/api/vocab", async (req, res) => {
  try {
    const body = req.body || {};
    const term = body.term ?? body.word ?? body.text;

    if (!term || typeof term !== "string" || !term.trim()) {
      return res.status(400).json({
        error: "term is required",
        hint: "Send JSON like { term: 'hello' }",
        receivedKeys: Object.keys(body),
      });
    }

    const prompt =
      `You are an English dictionary and phonetics expert.\n\n` +
      `For the word or phrase "${term.trim()}", return ONLY a valid JSON object with this structure:\n\n` +
      `{\n` +
      `  "ipa": "<IPA transcription>",\n` +
      `  "meaning_en": "<short definition in simple English>",\n` +
      `  "meaning_vi": "<short definition in Vietnamese>",\n` +
      `  "examples": ["example sentence 1", "example sentence 2"]\n` +
      `}\n\n` +
      `Important:\n- Respond with JSON ONLY, no additional text.\n- IPA should be correct, e.g. /ˈɪŋ.ɡlɪʃ/\n`;

    const raw = await deepseekChat([{ role: "user", content: prompt }], 0.2);

    const cleaned = raw
      .trim()
      .replace(/^```[a-zA-Z]*\n?/, "")
      .replace(/```$/, "")
      .trim();

    let obj;
    try {
      obj = JSON.parse(cleaned);
    } catch {
      obj = { ipa: "", meaning_en: raw, meaning_vi: "", examples: [] };
    }

    obj.ipa = obj.ipa || "";
    obj.meaning_en = obj.meaning_en || "";
    obj.meaning_vi = obj.meaning_vi || "";
    obj.examples = Array.isArray(obj.examples) ? obj.examples : [];

    return res.json(obj);
  } catch (e) {
    const status = e.status || e.response?.status || 500;
    const detail = e.response?.data || e.message;

    console.error("VOCAB ERROR:", status, detail);

    return res.status(status).json({ error: "vocab_failed", detail });
  }
});

app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
});