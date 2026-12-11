// Interface propria para permitir trocar de provedor de IA no futuro.

export type Part =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } }
  | { functionCall: { name: string; args: Record<string, unknown> } }
  | { functionResponse: { name: string; response: Record<string, unknown> } };

export interface Content {
  role: "user" | "model";
  parts: Part[];
}

export interface ToolDecl {
  name: string;
  description: string;
  parameters: Record<string, unknown>; // JSON Schema (subconjunto OpenAPI)
}

export interface GerarRequest {
  system: string;
  contents: Content[];
  tools: ToolDecl[];
}

export interface ModeloIA {
  /** Retorna o proximo turno do modelo (texto e/ou functionCalls). */
  gerar(req: GerarRequest): Promise<Content>;
}
