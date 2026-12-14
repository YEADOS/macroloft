import type { AiConfig } from "./config";
import { openAiProvider } from "./openai";
import { anthropicProvider } from "./anthropic";

export interface VisionImage {
  base64: string; // raw base64, no data: prefix
  mimeType: string; // image/jpeg | image/png | image/webp
}

export interface AudioClip {
  base64: string; // raw base64, no data: prefix
  /** Container name the provider expects: "webm", "mp4", "wav", "mp3", "ogg", ... */
  format: string;
}

export interface VisionRequest {
  images?: VisionImage[]; // omit/empty for a text-only ask; multiple = same subject, many angles
  /** One spoken clip (dictation). Only the openai-compatible adapter can send it. */
  audio?: AudioClip;
  prompt: string;
  timeoutMs: number;
  /** Output cap; defaults to 1024. */
  maxTokens?: number;
}

export interface AiProvider {
  /** Send prompt + image(s) and/or audio, return the model's raw text (JSON not guaranteed). */
  complete(req: VisionRequest): Promise<string>;
}

export function getProvider(cfg: AiConfig): AiProvider {
  switch (cfg.provider) {
    case "anthropic":
      return anthropicProvider(cfg);
    case "openai-compatible":
      return openAiProvider(cfg);
    default:
      throw new Error(`unknown AI provider: ${cfg.provider}`);
  }
}
