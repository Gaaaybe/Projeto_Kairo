const TZ = "America/Fortaleza";

export interface Agora {
  data: string; // YYYY-MM-DD (local)
  hora: string; // HH:mm (local)
  diaSemana: string;
  texto: string;
}

export function agora(d: Date = new Date()): Agora {
  const data = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
  const hora = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  const diaSemana = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, weekday: "long" }).format(d);
  return { data, hora, diaSemana, texto: `${diaSemana}, ${data}, ${hora} (${TZ})` };
}

/** Soma dias a uma data YYYY-MM-DD (aritmetica pura de calendario). */
export function somarDias(data: string, dias: number): string {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Timestamp para gravar no D1 (UTC ISO). */
export function agoraIso(): string {
  return new Date().toISOString();
}

/** Converte due.date da API do Todoist (que vem em UTC quando tem hora, ex. ...T21:00:00Z) para America/Fortaleza. */
export function formatarDueLocal(dueDate?: string | null): string | null {
  if (!dueDate) return null;
  if (!dueDate.includes("T")) return dueDate;
  const d = new Date(dueDate);
  if (Number.isNaN(d.getTime())) return dueDate;
  const data = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
  const hora = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  return `${data}T${hora}`;
}
