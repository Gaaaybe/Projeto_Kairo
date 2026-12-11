(() => {
  const $ = (id) => document.getElementById(id);
  const chat = $("chat"), texto = $("texto"), form = $("form"), mic = $("mic");
  const MAX_GRAVACAO_MS = 2 * 60 * 1000;

  // ---------- token ----------
  function token() {
    let t = localStorage.getItem("kairo_token");
    if (!t) {
      t = (prompt("Token de acesso (APP_TOKEN):") || "").trim();
      if (t) localStorage.setItem("kairo_token", t);
    }
    return t;
  }
  $("sair").onclick = () => {
    localStorage.removeItem("kairo_token");
    location.reload();
  };

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: { "content-type": "application/json", authorization: `Bearer ${token()}` },
    });
    if (res.status === 401) {
      localStorage.removeItem("kairo_token");
      throw new Error("Token inválido. Recarregue e informe o token novamente.");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.erro || `Erro ${res.status}`);
    return data;
  }

  // ---------- chat ----------
  function addMsg(role, conteudo, extra = "") {
    const d = document.createElement("div");
    d.className = `msg ${role} ${extra}`.trim();
    // texto puro + negrito simples (**x**), sem innerHTML de conteudo externo
    const partes = String(conteudo).split(/(\*\*[^*]+\*\*)/g);
    for (const p of partes) {
      if (/^\*\*[^*]+\*\*$/.test(p)) {
        const b = document.createElement("strong");
        b.textContent = p.slice(2, -2);
        d.appendChild(b);
      } else d.appendChild(document.createTextNode(p));
    }
    chat.appendChild(d);
    chat.scrollTop = chat.scrollHeight;
    return d;
  }

  async function enviar(corpo, rotuloUsuario) {
    addMsg("user", rotuloUsuario);
    const pensando = addMsg("assistant", "Pensando…", "pensando");
    form.querySelectorAll("button, input").forEach((e) => (e.disabled = true));
    try {
      const r = await api("/api/chat", { method: "POST", body: JSON.stringify(corpo) });
      pensando.remove();
      addMsg("assistant", r.resposta);
      falar(r.resposta);
      carregarTop3();
    } catch (e) {
      pensando.remove();
      addMsg("erro", e.message, "erro");
    } finally {
      form.querySelectorAll("button, input").forEach((e) => (e.disabled = false));
      texto.focus();
    }
  }

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const t = texto.value.trim();
    if (!t) return;
    texto.value = "";
    enviar({ texto: t }, t);
  });

  // ---------- fala (opcional) ----------
  $("falar").checked = localStorage.getItem("kairo_falar") === "1";
  $("falar").onchange = (e) => {
    localStorage.setItem("kairo_falar", e.target.checked ? "1" : "0");
    if (!e.target.checked) speechSynthesis.cancel();
  };
  function falar(msg) {
    if (!$("falar").checked || !("speechSynthesis" in window)) return;
    const limpo = msg.replace(/\*\*/g, "").replace(/^🎤.*\n?/, "");
    const u = new SpeechSynthesisUtterance(limpo);
    u.lang = "pt-BR";
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  // ---------- audio ----------
  let rec = null, chunks = [], timer = null, stream = null, inicioGravacao = 0;

  function aBase64(blob) {
    return new Promise((ok, err) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(",")[1]);
      r.onerror = err;
      r.readAsDataURL(blob);
    });
  }

  async function iniciarGravacao() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      addMsg("erro", "Sem acesso ao microfone: " + e.message, "erro");
      return;
    }
    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
    rec = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: 24000 });
    chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      mic.classList.remove("gravando");
      clearTimeout(timer);
      const duracao = Date.now() - inicioGravacao;
      const blob = new Blob(chunks, { type: "audio/webm" });
      rec = null;
      if (duracao < 700 || blob.size < 1000) {
        addMsg("erro", "Áudio muito curto, não enviado.", "erro");
        return;
      }
      enviar({ audio: await aBase64(blob), mime: "audio/webm" }, "🎤 (áudio)");
    };
    inicioGravacao = Date.now();
    rec.start();
    mic.classList.add("gravando");
    timer = setTimeout(pararGravacao, MAX_GRAVACAO_MS);
  }
  function pararGravacao() {
    if (rec && rec.state !== "inactive") rec.stop();
  }
  mic.onclick = () => (rec ? pararGravacao() : iniciarGravacao());

  // Atalho /?gravar=1: botao grande, 1 toque para comecar (exige gesto do usuario)
  if (new URLSearchParams(location.search).get("gravar") === "1") {
    $("gravar-overlay").hidden = false;
    $("gravar-grande").onclick = () => {
      $("gravar-overlay").hidden = true;
      iniciarGravacao();
    };
  }

  // ---------- Top 3 ----------
  async function carregarTop3() {
    try {
      const { tarefas } = await api("/api/hoje");
      const ul = $("top3-lista");
      ul.replaceChildren();
      $("top3").hidden = !tarefas.length;
      for (const t of tarefas) {
        const li = document.createElement("li");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.onchange = async () => {
          cb.disabled = true;
          try {
            await api("/api/concluir", { method: "POST", body: JSON.stringify({ id: t.id }) });
            li.classList.add("feita");
          } catch (e) {
            cb.checked = false;
            cb.disabled = false;
            addMsg("erro", e.message, "erro");
          }
        };
        const s = document.createElement("span");
        s.textContent = t.conteudo;
        li.append(cb, s);
        if (t.labels.includes("pesado")) {
          const tag = document.createElement("span");
          tag.className = "tag";
          tag.textContent = "pesado";
          li.append(tag);
        }
        ul.appendChild(li);
      }
    } catch (_) {
      $("top3").hidden = true;
    }
  }

  // ---------- init ----------
  (async () => {
    if (!token()) return;
    try {
      const { mensagens } = await api("/api/messages");
      for (const m of mensagens) addMsg(m.role, m.conteudo);
    } catch (e) {
      addMsg("erro", e.message, "erro");
    }
    carregarTop3();
  })();

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
})();
