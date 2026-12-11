(() => {
  const $ = (id) => document.getElementById(id);
  const chat = $("chat"), texto = $("texto"), form = $("form"), mic = $("mic");
  const MAX_GRAVACAO_MS = 2 * 60 * 1000;

  // Icones SVG monocromaticos (sem emojis coloridos na UI)
  const SVG = {
    mic: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg>',
    vol: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>',
    spin: '<svg class="spin" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>',
    undo: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    repeat: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>',
    wave: '<span class="mini-wave" aria-hidden="true"><i></i><i></i><i></i></span>',
  };

  function setBtn(btn, iconHtml, label) {
    btn.innerHTML = `${iconHtml}<span>${label}</span>`;
  }

  // Estado visual global do Kairo (idle | listening | thinking | speaking)
  const STATUS_TXT = { idle: "online", listening: "ouvindo…", thinking: "pensando…", speaking: "falando…" };
  function setEstado(st) {
    document.body.dataset.state = st;
    $("status-label").textContent = STATUS_TXT[st] || "online";
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 3000);
  }

  // ---------- Token ----------
  function token() {
    let t = localStorage.getItem("kairo_token");
    if (!t) {
      t = (prompt("Token de acesso (APP_TOKEN):") || "").trim();
      if (t) localStorage.setItem("kairo_token", t);
    }
    return t;
  }
  $("sair").onclick = () => {
    if (confirm("Trocar o token de acesso?")) {
      localStorage.removeItem("kairo_token");
      location.reload();
    }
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

  // ---------- Navegacao ----------
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.onclick = () => {
      const alvo = btn.dataset.tab;
      document.querySelectorAll(".tab").forEach((b) => {
        b.classList.toggle("active", b === btn);
        b.setAttribute("aria-selected", String(b === btn));
      });
      document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== `view-${alvo}`));
      if (alvo === "kanban") carregarKanban();
      if (alvo === "regras") carregarRegras();
    };
  });

  // ---------- Voz natural (Gemini TTS) ----------
  let vozAuto = localStorage.getItem("kairo_voz") === "1";
  const btnVoz = $("btn-voz");
  const atualizarBotaoVoz = () => btnVoz.setAttribute("aria-pressed", String(vozAuto));
  atualizarBotaoVoz();

  let audioAtual = null;
  let botaoTocando = null;
  let wrapTocando = null;
  function pararAudio() {
    if (audioAtual) {
      audioAtual.pause();
      audioAtual = null;
    }
    if (botaoTocando) {
      botaoTocando.classList.remove("playing");
      setBtn(botaoTocando, SVG.vol, "Ouvir");
      botaoTocando = null;
    }
    if (wrapTocando) {
      wrapTocando.classList.remove("speaking");
      wrapTocando = null;
    }
    if (document.body.dataset.state === "speaking") setEstado("idle");
  }

  btnVoz.onclick = () => {
    vozAuto = !vozAuto;
    localStorage.setItem("kairo_voz", vozAuto ? "1" : "0");
    atualizarBotaoVoz();
    if (!vozAuto) pararAudio();
    toast(vozAuto ? "Resposta falada ativada" : "Resposta falada desativada");
  };

  async function tocarTTS(msg, btn, wrap) {
    if (botaoTocando && botaoTocando === btn) {
      pararAudio();
      return;
    }
    pararAudio();
    if (btn) {
      botaoTocando = btn;
      btn.classList.add("playing");
      setBtn(btn, SVG.spin, "Gerando");
    }
    if (wrap) {
      wrapTocando = wrap;
      wrap.classList.add("speaking");
    }
    setEstado("speaking");
    try {
      const { audio, mime } = await api("/api/tts", { method: "POST", body: JSON.stringify({ texto: msg }) });
      const el = new Audio(`data:${mime};base64,${audio}`);
      audioAtual = el;
      if (btn) setBtn(btn, SVG.wave, "Parar");
      el.onended = () => pararAudio();
      el.onerror = () => {
        pararAudio();
        toast("Não foi possível reproduzir o áudio");
      };
      await el.play();
    } catch (e) {
      pararAudio();
      toast(e.message || "Erro ao gerar voz");
    }
  }

  // ---------- Renderizacao Markdown segura (sem emojis coloridos) ----------
  function limparEmojisTexto(s) {
    return s.replace(/\p{Extended_Pictographic}|\uFE0F/gu, "").replace(/\s{2,}/g, " ");
  }

  function appendInline(el, txt) {
    const regex = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g;
    let last = 0;
    for (const m of txt.matchAll(regex)) {
      if (m.index > last) el.appendChild(document.createTextNode(txt.slice(last, m.index)));
      const tok = m[0];
      if (tok.startsWith("**")) {
        const s = document.createElement("strong");
        s.textContent = tok.slice(2, -2);
        el.appendChild(s);
      } else if (tok.startsWith("*")) {
        const em = document.createElement("em");
        em.textContent = tok.slice(1, -1);
        el.appendChild(em);
      } else if (tok.startsWith("`")) {
        const c = document.createElement("code");
        c.textContent = tok.slice(1, -1);
        el.appendChild(c);
      }
      last = m.index + tok.length;
    }
    if (last < txt.length) el.appendChild(document.createTextNode(txt.slice(last)));
  }

  function renderMarkdown(container, raw) {
    const linhas = String(raw).split("\n");
    let lista = null;
    let listaTag = null;
    const fecharLista = () => {
      lista = null;
      listaTag = null;
    };

    for (const linha of linhas) {
      const l = linha.trimEnd();
      if (!l.trim()) {
        fecharLista();
        continue;
      }
      if (/^---+$/.test(l.trim())) {
        fecharLista();
        container.appendChild(document.createElement("hr"));
        continue;
      }
      if (/^🎤\s*/.test(l)) {
        fecharLista();
        const box = document.createElement("span");
        box.className = "transcricao";
        box.innerHTML = SVG.mic;
        const t = document.createElement("span");
        t.textContent = l.replace(/^🎤\s*/, "");
        box.appendChild(t);
        container.appendChild(box);
        continue;
      }
      const clean = limparEmojisTexto(l).trim();
      if (!clean) continue;

      const h = clean.match(/^(#{1,4})\s+(.+)$/);
      if (h) {
        fecharLista();
        const el = document.createElement(h[1].length <= 3 ? "h3" : "h4");
        appendInline(el, h[2]);
        container.appendChild(el);
        continue;
      }
      const ul = clean.match(/^\s*[-*•]\s+(.+)$/);
      const ol = clean.match(/^\s*\d+\.\s+(.+)$/);
      if (ul || ol) {
        const tag = ul ? "ul" : "ol";
        if (!lista || listaTag !== tag) {
          lista = document.createElement(tag);
          listaTag = tag;
          container.appendChild(lista);
        }
        const li = document.createElement("li");
        appendInline(li, (ul || ol)[1]);
        lista.appendChild(li);
        continue;
      }
      fecharLista();
      const p = document.createElement("p");
      appendInline(p, clean);
      container.appendChild(p);
    }
  }

  function horaCurta(iso) {
    try {
      const d = iso ? new Date(iso) : new Date();
      return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "";
    }
  }

  // ---------- Chat ----------
  function addMsg(role, conteudo, opts = {}) {
    const wrap = document.createElement("div");
    wrap.className = `msg-wrap ${role}`;

    const bubble = document.createElement("div");
    bubble.className = `msg ${opts.extra || ""}`.trim();
    if (opts.extra === "pensando") {
      bubble.innerHTML = '<span class="dots"><i></i><i></i><i></i></span><span>Pensando</span>';
    } else if (role === "assistant") {
      renderMarkdown(bubble, conteudo);
    } else if (opts.isAudioUser) {
      bubble.innerHTML = `${SVG.mic} <span style="margin-left:4px">Mensagem de voz</span>`;
      bubble.style.display = "inline-flex";
      bubble.style.alignItems = "center";
    } else {
      bubble.textContent = conteudo;
    }
    wrap.appendChild(bubble);

    if (!opts.extra && role !== "erro") {
      const meta = document.createElement("div");
      meta.className = "msg-meta";

      if (role === "assistant") {
        const btnOuvir = document.createElement("button");
        btnOuvir.type = "button";
        btnOuvir.className = "msg-action";
        setBtn(btnOuvir, SVG.vol, "Ouvir");
        btnOuvir.onclick = () => tocarTTS(conteudo, btnOuvir, wrap);
        meta.appendChild(btnOuvir);

        if (opts.batchId && opts.alteracoes > 0) {
          const btnUndo = document.createElement("button");
          btnUndo.type = "button";
          btnUndo.className = "msg-action";
          setBtn(btnUndo, SVG.undo, "Desfazer");
          btnUndo.onclick = async () => {
            btnUndo.disabled = true;
            setBtn(btnUndo, SVG.spin, "Desfazendo");
            try {
              const r = await api("/api/desfazer", { method: "POST", body: JSON.stringify({ batch_id: opts.batchId }) });
              btnUndo.classList.add("done");
              setBtn(btnUndo, SVG.check, `Desfeito (${r.revertidas ?? 0})`);
              toast("Alterações desfeitas");
              carregarTop3();
            } catch (e) {
              btnUndo.disabled = false;
              setBtn(btnUndo, SVG.undo, "Desfazer");
              toast(e.message);
            }
          };
          meta.appendChild(btnUndo);
        }
      }

      const tm = document.createElement("span");
      tm.className = "msg-time";
      tm.textContent = horaCurta(opts.criadoEm);
      meta.appendChild(tm);
      wrap.appendChild(meta);
    }

    chat.appendChild(wrap);
    chat.scrollTop = chat.scrollHeight;
    return wrap;
  }

  async function enviar(corpo, rotuloUsuario, isAudioUser = false) {
    addMsg("user", rotuloUsuario, { isAudioUser });
    const pensando = addMsg("assistant", "", { extra: "pensando" });
    setEstado("thinking");
    form.querySelectorAll("button, input").forEach((e) => (e.disabled = true));
    try {
      const r = await api("/api/chat", { method: "POST", body: JSON.stringify(corpo) });
      pensando.remove();
      setEstado("idle");
      const wrap = addMsg("assistant", r.resposta, { batchId: r.batch_id, alteracoes: r.alteracoes });
      if (vozAuto) {
        const btn = wrap.querySelector(".msg-action");
        tocarTTS(r.resposta, btn, wrap);
      }
      carregarTop3();
    } catch (e) {
      pensando.remove();
      setEstado("idle");
      addMsg("erro", e.message);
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

  // ---------- Gravacao de audio ----------
  let rec = null, chunks = [], timer = null, tick = null, stream = null, inicioGravacao = 0, cancelado = false;

  function aBase64(blob) {
    return new Promise((ok, err) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(",")[1]);
      r.onerror = err;
      r.readAsDataURL(blob);
    });
  }

  function mostrarBarraRec(ativa) {
    form.hidden = ativa;
    $("rec-bar").hidden = !ativa;
  }

  async function iniciarGravacao() {
    pararAudio();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      addMsg("erro", "Sem acesso ao microfone: " + e.message);
      return;
    }
    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
    rec = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: 24000 });
    chunks = [];
    cancelado = false;
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      clearTimeout(timer);
      clearInterval(tick);
      mostrarBarraRec(false);
      setEstado("idle");
      const duracao = Date.now() - inicioGravacao;
      const blob = new Blob(chunks, { type: "audio/webm" });
      rec = null;
      if (cancelado) {
        toast("Gravação cancelada");
        return;
      }
      if (duracao < 700 || blob.size < 1000) {
        toast("Áudio muito curto, não enviado");
        return;
      }
      enviar({ audio: await aBase64(blob), mime: "audio/webm" }, "", true);
    };
    inicioGravacao = Date.now();
    $("rec-tempo").textContent = "0:00";
    mostrarBarraRec(true);
    setEstado("listening");
    rec.start();
    tick = setInterval(() => {
      const s = Math.floor((Date.now() - inicioGravacao) / 1000);
      $("rec-tempo").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    }, 300);
    timer = setTimeout(() => finalizarGravacao(false), MAX_GRAVACAO_MS);
  }

  function finalizarGravacao(descartar) {
    cancelado = descartar;
    if (rec && rec.state !== "inactive") rec.stop();
  }

  mic.onclick = () => iniciarGravacao();
  $("rec-cancel").onclick = () => finalizarGravacao(true);
  $("rec-send").onclick = () => finalizarGravacao(false);

  if (new URLSearchParams(location.search).get("gravar") === "1") {
    $("gravar-overlay").hidden = false;
    $("gravar-grande").onclick = () => {
      $("gravar-overlay").hidden = true;
      iniciarGravacao();
    };
    $("gravar-fechar").onclick = () => ($("gravar-overlay").hidden = true);
  }

  // ---------- Top 3 recolhivel ----------
  $("top3-toggle").onclick = () => {
    const btn = $("top3-toggle");
    const aberto = btn.getAttribute("aria-expanded") === "true";
    btn.setAttribute("aria-expanded", String(!aberto));
    $("top3-lista").hidden = aberto;
  };

  async function carregarTop3() {
    try {
      const { tarefas } = await api("/api/hoje");
      const ul = $("top3-lista");
      ul.replaceChildren();
      $("top3-count").textContent = String(tarefas.length);
      $("top3").hidden = !tarefas.length;
      for (const t of tarefas) {
        const li = document.createElement("li");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.className = "chk";
        cb.onchange = async () => {
          cb.disabled = true;
          try {
            await api("/api/concluir", { method: "POST", body: JSON.stringify({ id: t.id }) });
            li.classList.add("feita");
            toast("Tarefa concluída");
          } catch (e) {
            cb.checked = false;
            cb.disabled = false;
            toast(e.message);
          }
        };
        const s = document.createElement("span");
        s.className = "item-txt";
        s.textContent = t.conteudo;
        li.append(cb, s);
        for (const l of t.labels) {
          const tag = document.createElement("span");
          tag.className = `badge ${l}`;
          tag.textContent = l;
          li.appendChild(tag);
        }
        ul.appendChild(li);
      }
    } catch {
      $("top3").hidden = true;
    }
  }

  // ---------- Mini-Kanban ----------
  async function moverCard(id, destino) {
    try {
      await api("/api/kanban/mover", { method: "POST", body: JSON.stringify({ id, destino }) });
      toast(`Movida para ${destino}`);
      carregarKanban();
      carregarTop3();
    } catch (e) {
      toast(e.message);
    }
  }

  function criarCardKanban(t, col) {
    const card = document.createElement("div");
    card.className = "k-card";

    const top = document.createElement("div");
    top.className = "k-top";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "chk";
    cb.onchange = async () => {
      cb.disabled = true;
      try {
        await api("/api/concluir", { method: "POST", body: JSON.stringify({ id: t.id }) });
        card.remove();
        toast("Tarefa concluída");
        carregarTop3();
      } catch (e) {
        cb.checked = false;
        cb.disabled = false;
        toast(e.message);
      }
    };
    const title = document.createElement("div");
    title.className = "k-title";
    const titleSpan = document.createElement("span");
    titleSpan.textContent = t.conteudo;
    title.appendChild(titleSpan);
    if (t.recorrente) {
      const rep = document.createElement("span");
      rep.title = "Recorrente";
      rep.innerHTML = SVG.repeat;
      title.appendChild(rep);
    }
    top.append(cb, title);
    card.appendChild(top);

    if (t.description) {
      const desc = document.createElement("div");
      desc.className = "k-desc";
      desc.textContent = t.description;
      card.appendChild(desc);
    }

    const tags = document.createElement("div");
    tags.className = "k-tags";
    if (t.projeto) {
      const b = document.createElement("span");
      b.className = "badge";
      b.textContent = t.projeto;
      tags.appendChild(b);
    }
    if (t.due) {
      const b = document.createElement("span");
      b.className = "badge";
      b.textContent = t.due.includes("T") ? t.due.slice(5, 16).replace("T", " ") : t.due.slice(5);
      tags.appendChild(b);
    }
    if (t.duracao_min) {
      const b = document.createElement("span");
      b.className = "badge";
      b.textContent = `${t.duracao_min} min`;
      tags.appendChild(b);
    }
    if (t.deadline) {
      const b = document.createElement("span");
      b.className = "badge deadline";
      b.textContent = `prazo ${t.deadline.slice(5)}`;
      tags.appendChild(b);
    }
    if (t.subtarefas > 0) {
      const b = document.createElement("span");
      b.className = "badge";
      b.textContent = `${t.subtarefas} sub`;
      tags.appendChild(b);
    }
    for (const l of t.labels) {
      const b = document.createElement("span");
      b.className = `badge ${l}`;
      b.textContent = l;
      tags.appendChild(b);
    }
    card.appendChild(tags);

    const moves = document.createElement("div");
    moves.className = "k-moves";
    const opcoes = [
      ["hoje", "Hoje"],
      ["semana", "Semana"],
      ["backlog", "Backlog"],
    ].filter(([dest]) => dest !== col && !(dest === "backlog" && t.recorrente));

    for (const [dest, label] of opcoes) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.innerHTML = `${SVG.arrow}<span>${label}</span>`;
      btn.onclick = () => moverCard(t.id, dest);
      moves.appendChild(btn);
    }
    card.appendChild(moves);
    return card;
  }

  async function carregarKanban() {
    for (const c of ["hoje", "semana", "backlog"]) {
      $(`col-${c}`).innerHTML = '<div class="empty">Carregando…</div>';
    }
    try {
      const data = await api("/api/kanban");
      for (const c of ["hoje", "semana", "backlog"]) {
        const box = $(`col-${c}`);
        box.replaceChildren();
        const lista = data[c] || [];
        $(`cnt-${c}`).textContent = String(lista.length);
        if (!lista.length) {
          const e = document.createElement("div");
          e.className = "empty";
          e.textContent = "Vazio";
          box.appendChild(e);
        } else {
          for (const t of lista) box.appendChild(criarCardKanban(t, c));
        }
      }
    } catch (e) {
      toast(e.message);
    }
  }
  $("kanban-refresh").onclick = () => carregarKanban();

  // ---------- Regras ----------
  function abrirModalRegra(r) {
    $("modal-regra-titulo").textContent = r ? `Editar regra: ${r.id}` : "Nova regra";
    $("r-id").value = r ? r.id : "";
    $("r-id").disabled = Boolean(r);
    $("r-cat").value = r ? r.categoria : "geral";
    try {
      $("r-val").value = r ? JSON.stringify(JSON.parse(r.valor), null, 2) : '{\n  "regra": ""\n}';
    } catch {
      $("r-val").value = r ? r.valor : "{}";
    }
    $("modal-regra").hidden = false;
  }

  $("regra-nova").onclick = () => abrirModalRegra(null);
  $("r-cancel").onclick = () => ($("modal-regra").hidden = true);
  $("form-regra").onsubmit = async (ev) => {
    ev.preventDefault();
    const id = $("r-id").value.trim();
    const categoria = $("r-cat").value;
    let valor;
    try {
      valor = JSON.parse($("r-val").value);
    } catch {
      toast("JSON inválido no campo Valor");
      return;
    }
    try {
      await api(`/api/rules/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify({ categoria, valor }),
      });
      $("modal-regra").hidden = true;
      toast("Regra salva");
      carregarRegras();
    } catch (e) {
      toast(e.message);
    }
  };

  async function carregarRegras() {
    const box = $("regras-lista");
    box.innerHTML = '<div class="empty">Carregando…</div>';
    try {
      const { regras } = await api("/api/rules");
      box.replaceChildren();
      if (!regras.length) {
        box.innerHTML = '<div class="empty">Nenhuma regra cadastrada</div>';
        return;
      }
      for (const r of regras) {
        const card = document.createElement("div");
        card.className = "r-card";

        const head = document.createElement("div");
        head.className = "r-head";
        const idEl = document.createElement("span");
        idEl.className = "r-id";
        idEl.textContent = r.id;
        const catEl = document.createElement("span");
        catEl.className = "badge";
        catEl.textContent = r.categoria;
        head.append(idEl, catEl);

        const pre = document.createElement("pre");
        pre.className = "r-json";
        try {
          pre.textContent = JSON.stringify(JSON.parse(r.valor), null, 2);
        } catch {
          pre.textContent = r.valor;
        }

        const acts = document.createElement("div");
        acts.className = "r-actions";
        const bEdit = document.createElement("button");
        bEdit.className = "btn-ghost";
        bEdit.textContent = "Editar";
        bEdit.onclick = () => abrirModalRegra(r);
        const bDel = document.createElement("button");
        bDel.className = "btn-ghost danger";
        bDel.textContent = "Remover";
        bDel.onclick = async () => {
          if (!confirm(`Remover a regra "${r.id}"?`)) return;
          try {
            await api(`/api/rules/${encodeURIComponent(r.id)}`, { method: "DELETE" });
            toast("Regra removida");
            carregarRegras();
          } catch (e) {
            toast(e.message);
          }
        };
        acts.append(bEdit, bDel);

        card.append(head, pre, acts);
        box.appendChild(card);
      }
    } catch (e) {
      toast(e.message);
    }
  }

  // ---------- Init ----------
  (async () => {
    if (!token()) return;
    try {
      const { mensagens } = await api("/api/messages");
      for (const m of mensagens) addMsg(m.role, m.conteudo, { criadoEm: m.criado_em });
    } catch (e) {
      addMsg("erro", e.message);
    }
    carregarTop3();
  })();

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
})();
