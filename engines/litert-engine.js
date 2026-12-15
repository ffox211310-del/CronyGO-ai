// engines/litert-engine.js
// LiteRT-LM.js エンジン（GPU専用・WebGPU必須、Chrome系）
// 既存エンジンと同じ形: id / supportsHotStop / isReady / load /
// async *chat が {type:"think"|"text", text} を yield / interrupt /
// unload / loadFromFile
// 履歴は CronyGO 側が正。Conversation は生成のたびに作り直す
// （cancel した Conversation は再利用できないため、その対策も兼ねる）。
import { MODELS } from "../models.js";

// CDN は load 時に動的 import する。
// LiteRT を使わない人・WebGPU の無いブラウザで、
// アプリ全体が import 失敗で死なないようにするため。
const LITERT_CDN =
  "https://cdn.jsdelivr.net/npm/@litert-lm/core@0.20.1/+esm";

export class LiteRTEngine {
  id = "litert";
  supportsHotStop = true;
  engine = null;
  localFile = null;
  visionEnabled = false;
  _lib = null;
  _conversation = null;
  _stopRequested = false;

  isReady() { return !!this.engine; }

  // 2GB超を落とす前に、WebGPU が本当に使えるか確かめる
  async assertWebGpu() {
    if (!navigator.gpu) {
      throw new Error(
        "WebGPU is not available in this browser. " +
        "LiteRT needs Chrome (Firefox for Android has no WebGPU)."
      );
    }
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      throw new Error("WebGPU adapter is not available on this device.");
    }
  }

  async loadLib() {
    if (!this._lib) this._lib = await import(LITERT_CDN);
    return this._lib;
  }

  async createEngine(model, opts) {
    const lib = await this.loadLib();
    const contextSize = opts.context_size || 4096;
    console.log("[LiteRT] context:", contextSize);
    // backend は公式サンプル通り省略（GPU専用モデルが相手）。
    // 画像入力は visionBackend を指定しないと無効（公式型定義）。
    // maxNumImages は GPU_ARTISAN モデルで必須。会話は毎ターン作り直しで
    // 画像は最後の1枚だけなので 1 で足りる（増やすと埋め込み領域を
    // 先に確保する分メモリを食う）。
    try {
      const engine = await lib.Engine.create({
        model: model,
        visionBackend: lib.Backend.GPU,
        mainExecutorSettings: { maxNumTokens: contextSize, maxNumImages: 1 },
      });
      this.visionEnabled = true;
      return engine;
    } catch (e) {
      // 画像エンコーダを持たない .litertlm（ローカルファイル等）は
      // ここで落ちる可能性がある。テキスト専用で読み直す。
      console.warn("[LiteRT] vision enable failed, retry text-only:", e);
      this.visionEnabled = false;
      return lib.Engine.create({
        model: model,
        mainExecutorSettings: { maxNumTokens: contextSize },
      });
    }
  }

  async load(modelKeyOrUrl, onProgress, opts = {}) {
    await this.assertWebGpu();
    const model = MODELS[modelKeyOrUrl] || modelKeyOrUrl;
    if (!model) throw new Error("Unknown model key: " + modelKeyOrUrl);
    await this.unload();
    // Engine.create に進捗コールバックは無い。% は出せない。
    if (onProgress) onProgress(0, "LiteRT loading (no progress %)");
    console.log("[LiteRT] loading:", modelKeyOrUrl, "->", model);
    this.engine = await this.createEngine(model, opts);
    this.localFile = null;
    if (onProgress) onProgress(100, "done");
  }

  async loadFromFile(file, onProgress, opts = {}) {
    await this.assertWebGpu();
    await this.unload();
    const sizeMB = (file.size / 1024 / 1024).toFixed(1);
    if (onProgress) onProgress(0, sizeMB + "MB loading");
    // blob: URL にせず File を直接渡す
    // （2GB超の blob: URL は Chrome で落ちる報告あり）
    this.engine = await this.createEngine(file, opts);
    this.localFile = file;
    if (onProgress) onProgress(100, "done");
  }

  // content が配列（画像part混じり）の時はテキストだけ抜く。
  // 履歴（preface）はテキストのみで送る設計なので、ここで画像は落とす。
  textOf(content) {
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      return content
        .filter(p => p && p.type === "text")
        .map(p => p.text || "")
        .join("");
    }
    return "";
  }

  // 最後のメッセージ用: CronyGO の part 形式 {type:"text",text} /
  // {type:"image",data:ArrayBuffer} は LiteRT-LM.js の ContentPart と
  // 同じ形なので、そのまま通す（公式型定義 ImageContentPart）。
  partsOf(content) {
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      const parts = content.filter(p => p && (p.type === "text" || p.type === "image"));
      // 公式例・Gemma推奨は画像→テキストの順。CronyGOはテキスト→画像で
      // 作るので、ここで並べ替える。
      return [...parts.filter(p => p.type === "image"),
              ...parts.filter(p => p.type === "text")];
    }
    return "";
  }

  async *chat(messages, opts = {}) {
    if (!this.engine) throw new Error("LiteRT engine not loaded");
    this._stopRequested = false;
    const lib = await this.loadLib();

    console.log("[LiteRT] generation settings:", {
      temperature: opts.temperature,
      max_tokens: opts.max_tokens,
      thinking: opts.thinking,
      context_size: "load-time"
    });

    const last = messages[messages.length - 1];
    const prefaceMessages = messages.slice(0, -1).map(m => ({
      role: m.role,
      content: this.textOf(m.content),
    }));

    // Think の ON/OFF は送信時ではなくここで決まる。
    // CronyGO 側の opts 名は thinking（wllama と同じ）。
    // repeat_penalty に相当する項目は公式に無いので渡さない。
    const conversation = await this.engine.createConversation({
      preface: {
        messages: prefaceMessages,
        extra_context: { enable_thinking: opts.thinking !== false },
      },
      sessionConfig: {
        maxOutputTokens: opts.max_tokens || 1024,
        samplerParams: {
          type: lib.SamplerType.TOP_P,
          temperature: opts.temperature === undefined ? 0.7 : opts.temperature,
          p: opts.top_p === undefined ? 0.9 : opts.top_p,
          k: opts.top_k === undefined ? 40 : opts.top_k,
        },
      },
      filterChannelContentFromKvCache: true,
    });
    this._conversation = conversation;

    try {
      const prompt = this.partsOf(last ? last.content : "");
      const outgoing = Array.isArray(prompt)
        ? { role: last ? last.role : "user", content: prompt }
        : prompt;
      for await (const chunk of conversation.sendMessageStreaming(outgoing)) {
        if (this._stopRequested) break;
        // 思考が channels.thought で届くかは未確認（実機の最初の確認項目）。
        // 届いた分は wllama と同じ型付きチャンクで返す。
        const thought = chunk && chunk.channels
          ? chunk.channels.thought : "";
        if (thought) yield { type: "think", text: thought };
        const items = chunk && chunk.content ? chunk.content : [];
        for (const item of items) {
          if (item.type !== "text" || !item.text) continue;
          yield { type: "text", text: item.text };
        }
      }
    } catch (e) {
      if (this._stopRequested) return;
      throw e;
    } finally {
      if (this._conversation === conversation) this._conversation = null;
    }
  }

  async interrupt() {
    this._stopRequested = true;
    // この Conversation は捨てる。モデルは積んだまま、次ターンは作り直し。
    try {
      if (this._conversation) this._conversation.cancel();
    } catch {}
  }

  async unload() {
    this.visionEnabled = false;
    if (this.engine) {
      try { await this.engine.delete(); } catch {}
      this.engine = null;
    }
  }
}
