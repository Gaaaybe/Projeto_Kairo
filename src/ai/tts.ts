import { GeminiError } from "./gemini";

/** Limpa markdown, simbolos (@, #, *) e emojis para leitura natural em voz alta. */
function limparTexto(texto: string): string {
  return texto
    .replace(/^🎤\s*["“]?.*["”]?\s*\n+/u, "")
    .replace(/\*\*\*(.*?)\*\*\*/g, "$1")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^[-*•]\s+/gm, "")
    .replace(/^---+$/gm, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/@([a-zA-ZÀ-ÿ0-9_-]+)/g, "$1")
    .replace(/\p{Extended_Pictographic}|\uFE0F/gu, "")
    .replace(/\(\s*(?:Se precisar|Qualquer coisa|D[aá] para desfazer)[^)]*\)/gi, "")
    .replace(/\n{2,}/g, ". ")
    .replace(/\n/g, ", ")
    .replace(/\s{2,}/g, " ")
    .replace(/\.\s*\./g, ".")
    .trim()
    .slice(0, 900);
}

export async function sintetizarVoz(
  apiKey: string,
  modelo: string,
  voz: string,
  textoBruto: string,
): Promise<{ audio: string; mime: string }> {
  const texto = limparTexto(textoBruto);
  if (!texto) throw new GeminiError(400, "Nada para ler em voz alta.");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      // O modelo TTS le literalmente o texto enviado em contents
      contents: [{ role: "user", parts: [{ text: texto }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: voz } },
        },
      },
    }),
  });

  if (!res.ok) {
    console.error(`Gemini TTS ${res.status}: ${await res.text()}`);
    throw new GeminiError(res.status === 503 || res.status === 429 ? 503 : 502, "Não foi possível gerar a voz agora.");
  }

  const json = (await res.json()) as {
    candidates?: { content?: { parts?: { inlineData?: { mimeType: string; data: string } }[] } }[];
  };
  const inline = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
  if (!inline?.data) throw new GeminiError(502, "Resposta de áudio vazia.");
  return { audio: inline.data, mime: inline.mimeType || "audio/wav" };
}
