// Notificacoes via ntfy.sh. Nunca enviar dados sensiveis: so aviso curto + link.
export async function notificar(
  topic: string,
  appUrl: string | undefined,
  mensagem: string,
  titulo = "Kairo",
): Promise<void> {
  const headers: Record<string, string> = { Title: titulo }; // ASCII apenas em headers
  if (appUrl) headers.Click = appUrl;
  const res = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
    method: "POST",
    headers,
    body: mensagem,
  });
  if (!res.ok) console.error(`ntfy ${res.status}: ${await res.text()}`);
}
