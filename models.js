export const MODELS = {
  "Q0.5B": "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
  "Q1.5B": "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
  "Q3B": "Qwen2.5-3B-Instruct-q4f16_1-MLC",
  "Q7B": "Qwen2.5-7B-Instruct-q4f16_1-MLC",
  "Sm135M": "SmolLM2-135M-Instruct-q0f16-MLC",
  "Llama1B": "Llama-3.2-1B-Instruct-q4f16_1-MLC",
  "Llama3B": "Llama-3.2-3B-Instruct-q4f16_1-MLC",
  "G2B-jpn": "gemma-2-2b-jpn-it-q4f16_1-MLC",
  "G2B-jpnHv": "gemma-2-2b-jpn-it-q4f32_1-MLC",
  "Smollm-135M": "https://huggingface.co/unsloth/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf",
  "Qwen-0.5B": "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf",
  "Qwen3-0.6B": "https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q8_0.gguf",
  "DeepSeek-1.5B": "https://huggingface.co/unsloth/DeepSeek-R1-Distill-Qwen-1.5B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf",
  "llm-jp-3-1.8B": "https://huggingface.co/mmnga/llm-jp-3-1.8b-instruct3-gguf/resolve/main/llm-jp-3-1.8b-instruct3-Q4_K_M.gguf",
  "LFM-3-1.7B": "https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/resolve/main/LFM3-1.7B-Q4_K_M.gguf",
  "LFM-1.2BJP": "https://huggingface.co/LiquidAI/LFM2.5-1.2B-JP-GGUF/resolve/main/LFM2.5-1.2B-JP-Q4_K_M.gguf",
  "LFM-350M": "https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/resolve/main/LFM2.5-350M-Q8_0.gguf",
  "LFM-VL-450M": "https://huggingface.co/LiquidAI/LFM2.5-VL-450M-GGUF/resolve/main/LFM2.5-VL-450M-Q4_0.gguf",
  "FalconH1-1.5B": "https://huggingface.co/tiiuae/Falcon-H1-1.5B-Instruct-GGUF/resolve/main/Falcon-H1-1.5B-Instruct-Q8_0.gguf",
  //"Serow-0.5B": "https://huggingface.co/WebAIPocket/Serow-Qwen2.5-0.5B-Instruct-gguf/resolve/main/Serow-0.5B.Q4_K_M.gguf",
  "Diffenion-Mk.1": "https://huggingface.co/WebAIPocket/Diffenion-Mk.1-Qwen2.5-1.5B-gguf/resolve/main/Diffenion-Mk1v6-1.5B.Q6_K.gguf",
  //ここからLiteRT（GPU専用・WebGPU必須。約2.3GB）
  "Gemma4-E2B": "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it-gpu.litertlm",
  "Gemma4-E4B": "https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm/resolve/main/gemma-4-E4B-it-gpu.litertlm",
};

// VLモデルの mmproj（画像エンコーダ）のURL。本体のキーと対応させる
export const MMPROJ = {
"LFM-VL-450M": "https://huggingface.co/LiquidAI/LFM2.5-VL-450M-GGUF/resolve/main/mmproj-LFM2.5-VL-450m-Q8_0.gguf",
};

export function isGGUFModel(modelId) {
  if (!modelId) return false;
  const s = modelId.toLowerCase();
  // ★ s.startsWith('blob:') を追加
  return s.endsWith('.gguf') || s.includes('.gguf') || s.startsWith('http') || s.startsWith('blob:');
}

export function isLiteRTModel(modelId) {
  if (!modelId) return false;
  return modelId.toLowerCase().includes('.litertlm');
}

