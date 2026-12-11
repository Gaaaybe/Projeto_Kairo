import type { Content, GerarRequest, ModeloIA } from "./model";

const RETRY_STATUS = new Set([429, 503]);
const RETRY_DELAYS_MS = [1500, 3000];

export class GeminiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Gemini implements ModeloIA {
  constructor(
    private apiKey: string,
    private modelo: string,
  ) {}

  async gerar(req: GerarRequest): Promise<Content> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.modelo}:generateContent`;
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: req.contents,
    };
    if (req.tools.length) body.tools = [{ functionDeclarations: req.tools }];
    const payload = JSON.stringify(body);

    let lastStatus = 0;
    let lastText = "";

    for (let tentativa = 0; tentativa <= RETRY_DELAYS_MS.length; tentativa++) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
        body: payload,
      });

      if (res.ok) {
        const json = (await res.json()) as { candidates?: { content?: Content }[] };
        const content = json.candidates?.[0]?.content;
        if (!content || !content.parts?.length) return { role: "model", parts: [{ text: "" }] };
        return { role: "model", parts: content.parts };
      }

      lastStatus = res.status;
      lastText = await res.text();
      if (RETRY_STATUS.has(res.status) && tentativa < RETRY_DELAYS_MS.length) {
        await esperar(RETRY_DELAYS_MS[tentativa]);
        continue;
      }
      break;
    }

    console.error(`Gemini ${lastStatus}: ${lastText}`);
    if (lastStatus === 503 || lastStatus === 429) {
      throw new GeminiError(503, "A IA está temporariamente sobrecarregada. Tente novamente em alguns segundos.");
    }
    throw new GeminiError(502, "Não foi possível obter resposta da IA no momento.");
  }
}
