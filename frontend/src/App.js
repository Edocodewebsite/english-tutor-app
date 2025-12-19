import React, { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";

// ===========================
// Config
// ===========================
const API_BASE = "http://localhost:8787";

// ===========================
// Helpers
// ===========================
function isWordToken(s) {
  return /^[A-Za-z]+(?:'[A-Za-z]+)*$/.test(s || "");
}
function splitIntoWordPieces(text) {
  const re = /([A-Za-z]+(?:'[A-Za-z]+)*)/g;
  return (text || "").split(re).filter((p) => p !== "");
}
function normalizeTerm(t) {
  return (t || "").trim().toLowerCase();
}
function pickEnglishVoice() {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  const en = voices.filter((v) => /en-/i.test(v.lang) || /English/i.test(v.name));
  return en[0] || voices[0] || null;
}

export default function App() {
  // Chat
  const [input, setInput] = useState("");
  const [chat, setChat] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Refs (avoid stale state)
  const inputRef = useRef("");
  const chatRef = useRef([]);
  const loadingRef = useRef(false);

  useEffect(() => {
    inputRef.current = input;
  }, [input]);
  useEffect(() => {
    chatRef.current = chat;
  }, [chat]);
  useEffect(() => {
    loadingRef.current = loading;
  }, [loading]);

  // Auto mode (IMPORTANT: use refs)
  const [autoMode, setAutoMode] = useState(false);
  const autoModeRef = useRef(false);

  // Mic / STT
  const [listening, setListening] = useState(false);
  const listeningRef = useRef(false);
  const recognitionRef = useRef(null);
  const finalTranscriptRef = useRef("");

  // Auto-send timers
  const autoTimerRef = useRef(null);
  const lastChangeAtRef = useRef(0);
  const lastAutoSentRef = useRef("");

  // Hover vocab cache
  const [vocabCache, setVocabCache] = useState({});
  const hoverTimerRef = useRef(null);

  // Quick vocab
  const [term, setTerm] = useState("");
  const [termResult, setTermResult] = useState(null);
  const [termLoading, setTermLoading] = useState(false);

  // UI hover highlight
  const [hoveredKey, setHoveredKey] = useState("");

  // keep refs synced
  useEffect(() => {
    autoModeRef.current = autoMode;
  }, [autoMode]);

  useEffect(() => {
    listeningRef.current = listening;
  }, [listening]);

  // voices init
  useEffect(() => {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.getVoices();
    const handler = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = handler;
    return () => (window.speechSynthesis.onvoiceschanged = null);
  }, []);

  // cleanup
  useEffect(() => {
    return () => {
      if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    };
  }, []);

  // ===========================
  // TTS
  // ===========================
  function speak(text) {
    try {
      if (!window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const v = pickEnglishVoice();
      if (v) u.voice = v;
      u.lang = (v && v.lang) || "en-US";
      u.rate = 1.0;
      u.pitch = 1.0;
      window.speechSynthesis.speak(u);
    } catch {}
  }

  // ===========================
  // Vocab API
  // ===========================
  async function fetchVocab(termRaw) {
    const t = normalizeTerm(termRaw);
    if (!t) return null;
    if (vocabCache[t]) return vocabCache[t];

    const resp = await axios.post(`${API_BASE}/api/vocab`, { term: t });
    const obj = resp.data || {};
    const normalized = {
      ipa: obj.ipa || "",
      meaning_vi: obj.meaning_vi || "",
      meaning_en: obj.meaning_en || "",
      examples: Array.isArray(obj.examples) ? obj.examples : [],
    };
    setVocabCache((prev) => ({ ...prev, [t]: normalized }));
    return normalized;
  }

  function buildTooltip(word) {
    const t = normalizeTerm(word);
    const info = vocabCache[t];
    if (!info) return "Hover to load meaning…";
    const vi = info.meaning_vi ? `VI: ${info.meaning_vi}` : "";
    const ipa = info.ipa ? `IPA: /${info.ipa}/` : "";
    const en = info.meaning_en ? `EN: ${info.meaning_en}` : "";
    return [vi, ipa, en].filter(Boolean).join("\n");
  }

  function onWordHover(word) {
    const t = normalizeTerm(word);
    if (!t || !isWordToken(word)) return;
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      fetchVocab(t).catch(() => {});
    }, 250);
  }

  // ===========================
  // Chat API
  // ===========================
  async function sendToAI(forcedText) {
    const text = (forcedText ?? inputRef.current ?? "").trim();
    if (!text) return;
    if (loadingRef.current) return;

    setError("");
    setLoading(true);

    setChat((prev) => [...prev, { role: "user", content: text }]);

    try {
      const historyToSend = chatRef.current.slice(-20);
      const resp = await axios.post(`${API_BASE}/api/chat`, {
        userText: text,
        history: historyToSend,
      });
      const reply = resp.data?.reply || "";

      setChat((prev) => [...prev, { role: "assistant", content: reply }]);

      setInput("");
      inputRef.current = "";
      finalTranscriptRef.current = "";
      lastAutoSentRef.current = "";
    } catch {
      setError("Backend error – check server.js");
    } finally {
      setLoading(false);
    }
  }

  function clearAll() {
    setChat([]);
    chatRef.current = [];
    setInput("");
    inputRef.current = "";
    setError("");
    setTerm("");
    setTermResult(null);
    finalTranscriptRef.current = "";
    lastAutoSentRef.current = "";
    if (autoTimerRef.current) clearTimeout(autoTimerRef.current);
    try {
      window.speechSynthesis?.cancel?.();
    } catch {}
  }

  // ===========================
  // Auto-send (pause 1s)
  // ===========================
  function scheduleAutoSend() {
    // dùng ref => không bị “state trễ”
    if (!autoModeRef.current) return;

    if (autoTimerRef.current) clearTimeout(autoTimerRef.current);

    autoTimerRef.current = setTimeout(() => {
      if (!autoModeRef.current) return;
      if (loadingRef.current) return;

      const now = Date.now();
      if (now - lastChangeAtRef.current < 1000) return;

      const t = (inputRef.current || "").trim();
      if (!t) return;
      if (t === lastAutoSentRef.current) return;

      lastAutoSentRef.current = t;
      sendToAI(t);
    }, 1050);
  }

  // ===========================
  // STT
  // ===========================
  const supportsSTT = useMemo(() => {
    return (
      typeof window !== "undefined" &&
      (window.SpeechRecognition || window.webkitSpeechRecognition)
    );
  }, []);

  function startMic() {
    setError("");
    if (!supportsSTT) {
      setError("Trình duyệt không hỗ trợ Web Speech API (SpeechRecognition). Dùng Chrome.");
      return;
    }
    if (listeningRef.current) return;

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    recognitionRef.current = rec;

    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";

    finalTranscriptRef.current = "";
    lastAutoSentRef.current = "";

    rec.onstart = () => {
      listeningRef.current = true;
      setListening(true);
    };

    rec.onresult = (event) => {
      let interim = "";
      let finalChunk = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript || "";
        if (res.isFinal) finalChunk += transcript;
        else interim += transcript;
      }

      if (finalChunk) {
        finalTranscriptRef.current = (finalTranscriptRef.current + " " + finalChunk).trim();
      }

      const combined = (finalTranscriptRef.current + " " + interim).trim();

      setInput(combined);
      inputRef.current = combined;

      lastChangeAtRef.current = Date.now();
      scheduleAutoSend();
    };

    // silence-ish callbacks (some browsers)
    rec.onspeechend = () => {
      lastChangeAtRef.current = Date.now();
      scheduleAutoSend();
    };

    rec.onerror = () => {
      listeningRef.current = false;
      setListening(false);
      setError("Mic error. Kiểm tra quyền microphone của Chrome.");
      // vẫn schedule thử lần cuối
      scheduleAutoSend();
    };

    rec.onend = () => {
      listeningRef.current = false;
      setListening(false);

      // IMPORTANT: nhiều máy Chrome sẽ end ngay sau khi bạn ngưng nói
      // => schedule gửi lần cuối dựa trên input hiện tại
      scheduleAutoSend();

      if (autoTimerRef.current) {
        // giữ timer để nó kịp gửi
      }
    };

    try {
      rec.start();
    } catch {
      listeningRef.current = false;
      setListening(false);
      setError("Không thể start mic (có thể đang bị bật ở tab khác).");
    }
  }

  function stopMic() {
    try {
      recognitionRef.current?.stop?.();
    } catch {}
    listeningRef.current = false;
    setListening(false);
    // vẫn schedule gửi lần cuối nếu auto mode bật
    scheduleAutoSend();
  }

  // ===========================
  // Quick vocab
  // ===========================
  async function lookupTerm() {
    const t = normalizeTerm(term);
    if (!t) return;
    setTermLoading(true);
    setError("");
    try {
      const info = await fetchVocab(t);
      setTermResult({ term: t, info });
    } catch {
      setError("Vocab lookup failed – check backend /api/vocab");
    } finally {
      setTermLoading(false);
    }
  }

  // ===========================
  // UI styles
  // ===========================
  const styles = {
    page: { padding: 18, fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Arial" },
    title: { fontSize: 42, fontWeight: 900, margin: "0 0 10px 0" },
    subtitle: { margin: "0 0 14px 0", color: "#333", fontSize: 16 },
    layout: { display: "grid", gridTemplateColumns: "2fr 1fr", gap: 16, alignItems: "start" },
    card: {
      border: "1px solid #e5e7eb",
      borderRadius: 14,
      padding: 14,
      background: "#fff",
      boxShadow: "0 1px 6px rgba(0,0,0,0.06)",
    },
    row: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" },
    btn: {
      border: "1px solid #cbd5e1",
      background: "#f8fafc",
      padding: "7px 10px",
      borderRadius: 10,
      cursor: "pointer",
      fontWeight: 700,
    },
    btnPrimary: {
      border: "1px solid #2563eb",
      background: "#2563eb",
      color: "#fff",
      padding: "8px 12px",
      borderRadius: 10,
      cursor: "pointer",
      fontWeight: 800,
    },
    btnDanger: {
      border: "1px solid #ef4444",
      background: "#fff5f5",
      color: "#b91c1c",
      padding: "8px 12px",
      borderRadius: 10,
      cursor: "pointer",
      fontWeight: 800,
    },
    textarea: {
      width: "100%",
      minHeight: 110,
      resize: "vertical",
      padding: 10,
      borderRadius: 12,
      border: "1px solid #cbd5e1",
      fontSize: 16,
      outline: "none",
    },
    sectionTitle: { fontSize: 18, fontWeight: 900, margin: "4px 0 10px" },
    small: { color: "#444", fontSize: 14 },
    bubbleUser: { border: "1px solid #e5e7eb", borderRadius: 14, padding: 12, background: "#f9fafb" },
    bubbleAI: { border: "1px solid #bbf7d0", borderRadius: 14, padding: 12, background: "#f0fdf4" },
    chatWrap: { display: "flex", flexDirection: "column", gap: 12, maxHeight: 520, overflow: "auto", paddingRight: 6 },
    msgMeta: { fontWeight: 900, marginBottom: 6, display: "flex", alignItems: "center", gap: 10 },
    msgText: { fontSize: 18, lineHeight: "1.7", color: "#111", whiteSpace: "pre-wrap", wordBreak: "break-word" },
    word: { cursor: "pointer", padding: "1px 3px", borderRadius: 6, transition: "background 120ms ease" },
    wordHover: { background: "#fff3bf", textDecoration: "underline dotted", textUnderlineOffset: "3px" },
    error: { marginTop: 10, padding: 10, borderRadius: 12, border: "1px solid #fecaca", background: "#fff1f2", color: "#9f1239", fontWeight: 700 },
    inputRow: { display: "flex", gap: 10, marginTop: 10 },
    termBox: { width: "100%", padding: 10, borderRadius: 12, border: "1px solid #cbd5e1", fontSize: 16, outline: "none" },
    pill: { display: "inline-block", padding: "3px 8px", borderRadius: 999, border: "1px solid #e5e7eb", background: "#f8fafc", fontWeight: 800, fontSize: 13, marginRight: 6 },
    toggleWrap: { display: "flex", alignItems: "center", gap: 8, marginLeft: 6 },
  };

  return (
    <div style={styles.page}>
      <div style={styles.title}>🗣️ AI English Speaking Tutor</div>
      <div style={styles.subtitle}>
        Mic → STT realtime → chỉnh text → Send / Auto mode → AI sửa câu + phản hồi → Hover từ = nghĩa+IPA, Click từ = phát âm.
      </div>

      <div style={styles.layout}>
        {/* LEFT */}
        <div style={styles.card}>
          <div style={styles.sectionTitle}>🎙 Voice + Chat</div>

          <div style={styles.row}>
            <button style={styles.btn} onClick={startMic} disabled={listening}>
              🎤 {listening ? "Listening..." : "Start Mic"}
            </button>
            <button style={styles.btn} onClick={stopMic} disabled={!listening}>
              ⏹ Stop
            </button>

            <label style={styles.toggleWrap}>
              <input
                type="checkbox"
                checked={autoMode}
                onChange={(e) => {
                  setAutoMode(e.target.checked);
                  autoModeRef.current = e.target.checked;
                  lastAutoSentRef.current = "";
                  lastChangeAtRef.current = Date.now();
                  scheduleAutoSend();
                }}
              />
              <b>Auto mode</b> <span style={styles.small}>(pause 1s → auto send)</span>
            </label>

            {!supportsSTT && <span style={styles.small}>(Không hỗ trợ STT — dùng Chrome)</span>}
          </div>

          <div style={{ marginTop: 10 }}>
            <textarea
              style={styles.textarea}
              value={input}
              onChange={(e) => {
                const v = e.target.value;
                setInput(v);
                inputRef.current = v;
                if (autoModeRef.current) {
                  lastChangeAtRef.current = Date.now();
                  scheduleAutoSend();
                }
              }}
              placeholder="Speak or type your sentence…"
            />
          </div>

          <div style={styles.row}>
            <button style={styles.btnPrimary} onClick={() => sendToAI()} disabled={loading}>
              📩 {loading ? "Sending..." : "Send to AI"}
            </button>
            <button style={styles.btnDanger} onClick={clearAll}>
              🗑 Clear
            </button>
          </div>

          {error ? <div style={styles.error}>{error}</div> : null}

          <div style={{ marginTop: 16 }}>
            <div style={styles.sectionTitle}>💬 Conversation</div>

            {chat.length === 0 ? (
              <div style={styles.small}>Chưa có hội thoại.</div>
            ) : (
              <div style={styles.chatWrap}>
                {chat.map((m, idx) => {
                  const isUser = m.role === "user";
                  const pieces = splitIntoWordPieces(m.content);

                  return (
                    <div key={idx} style={isUser ? styles.bubbleUser : styles.bubbleAI}>
                      <div style={styles.msgMeta}>
                        <span>{isUser ? "🧑 You" : "🤖 Tutor"}</span>
                        {!isUser && (
                          <button style={styles.btn} onClick={() => speak(m.content)}>
                            🔊 Speak sentence
                          </button>
                        )}
                      </div>

                      <div style={styles.msgText}>
                        {pieces.map((p, i) => {
                          if (!isWordToken(p)) return <span key={i}>{p}</span>;

                          const key = `${idx}-${i}`;
                          const title = buildTooltip(p);
                          const isHover = hoveredKey === key;

                          return (
                            <span
                              key={i}
                              title={title}
                              style={{ ...styles.word, ...(isHover ? styles.wordHover : null) }}
                              onMouseEnter={() => {
                                setHoveredKey(key);
                                onWordHover(p);
                              }}
                              onMouseLeave={() => setHoveredKey("")}
                              onClick={() => speak(p)}
                            >
                              {p}
                            </span>
                          );
                        })}
                      </div>

                      {!isUser && (
                        <div style={{ marginTop: 8, color: "#166534", fontSize: 13 }}>
                          <span style={styles.pill}>Hover</span> nghĩa + IPA &nbsp;&nbsp;
                          <span style={styles.pill}>Click</span> phát âm từ
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT */}
        <div style={styles.card}>
          <div style={styles.sectionTitle}>📚 Quick Vocab</div>
          <div style={styles.small}>
            Nhập từ/cụm từ để tra nhanh (hoặc hover/click trực tiếp trong hội thoại).
          </div>

          <div style={styles.inputRow}>
            <input
              style={styles.termBox}
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Type a word/phrase…"
            />
          </div>

          <div style={styles.row}>
            <button style={styles.btnPrimary} onClick={lookupTerm} disabled={termLoading}>
              🔎 {termLoading ? "Looking..." : "Lookup"}
            </button>
            <button
              style={styles.btn}
              onClick={() => {
                setTerm("");
                setTermResult(null);
              }}
            >
              ✖ Clear
            </button>
          </div>

          {termResult?.info ? (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontWeight: 900, fontSize: 18 }}>
                {termResult.term}{" "}
                <button style={styles.btn} onClick={() => speak(termResult.term)}>
                  🔊 Speak
                </button>
              </div>

              <div style={{ marginTop: 8 }}>
                <div>
                  <b>IPA:</b> {termResult.info.ipa ? `/${termResult.info.ipa}/` : "(none)"}
                </div>
                {termResult.info.meaning_vi ? (
                  <div style={{ marginTop: 6 }}>
                    <b>VI:</b> {termResult.info.meaning_vi}
                  </div>
                ) : null}
                {termResult.info.meaning_en ? (
                  <div style={{ marginTop: 6 }}>
                    <b>EN:</b> {termResult.info.meaning_en}
                  </div>
                ) : null}
                {termResult.info.examples?.length ? (
                  <div style={{ marginTop: 10 }}>
                    <b>Examples:</b>
                    <ul style={{ marginTop: 6 }}>
                      {termResult.info.examples.slice(0, 3).map((ex, i) => (
                        <li key={i}>{ex}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}