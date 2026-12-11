export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  GEMINI_MODEL: string;
  GEMINI_TTS_MODEL?: string;
  GEMINI_TTS_VOICE?: string;
  APP_URL?: string; // URL publica da PWA (link nas notificacoes)
  TODOIST_TOKEN: string;
  GEMINI_API_KEY: string;
  NTFY_TOPIC: string;
  APP_TOKEN: string;
}
