// Página da unidade: entrar ou cadastrar, ver os requisitos e enviar.
(function () {
  'use strict';
  const { api, upload, toast, br, brDateTime, fmtPts, esc, compress, KIND, accepts } = window.DP;
  const $ = (id) => document.getElementById(id);
  const KEY = 'dp_unit_token';
  const store = { get: () => { try { return localStorage.getItem(KEY); } catch { return null; } }, set: (v) => { try { localStorage.setItem(KEY, v); } catch { /* sem armazenamento */ } }, del: () => { try { localStorage.removeItem(KEY); } catch { /* idem */ } } };
  let token = store.get();
  let info = null;
  let me = null;
  const show = (id) => ['v-loading', 'v-auth', 'v-home'].forEach((v) => $(v).classList.toggle('hidden', v !== id));

  // ---------- Entrar / cadastrar ----------
  function tab(signup) {
    $('t-login').classList.toggle('on', !signup); $('t-signup').classList.toggle('on', signup);
    $('f-login').classList.toggle('hidden', signup); $('f-signup').classList.toggle('hidden', !signup);
  }
  $('t-login').addEventListener('click', () => tab(false));
  $('t-signup').addEventListener('click', () => tab(true));
  const fillClubs = (sel) => { sel.innerHTML = '<option value="">Escolha o clube</option>' + info.clubes.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join(''); };
  const err = (id, msg) => { $(id).textContent = msg; $(id).classList.toggle('hidden', !msg); };
  async function enter(t) { token = t; store.set(t); await loadMe(); }
  $('l-btn').addEventListener('click', async () => {
    err('l-err', '');
    if (!$('l-club').value || !$('l-unit').value.trim() || !$('l-pass').value) return err('l-err', 'Preencha o clube, a unidade e a senha.');
    try { const r = await api('/login', { method: 'POST', body: { club_id: $('l-club').value, unidade: $('l-unit').value, senha: $('l-pass').value } }); $('l-pass').value = ''; await enter(r.token); } catch (e) { err('l-err', e.message); }
  });
  $('l-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('l-btn').click(); });
  $('s-btn').addEventListener('click', async () => {
    err('s-err', '');
    if (!$('s-club').value) return err('s-err', 'Escolha o clube.');
    if (!$('s-unit').value.trim()) return err('s-err', 'Escreva o nome da unidade.');
    if ($('s-pass').value.length < 4) return err('s-err', 'A senha precisa ter pelo menos 4 caracteres.');
    if ($('s-pass').value !== $('s-pass2').value) return err('s-err', 'As duas senhas não são iguais.');
    try {
      const r = await api('/cadastro', { method: 'POST', body: { club_id: $('s-club').value, unidade: $('s-unit').value, senha: $('s-pass').value, senha2: $('s-pass2').value } });
      toast('Unidade cadastrada! Bem-vindos ao Distripori.');
      await enter(r.token);
    } catch (e) { err('s-err', e.message); if (e.status === 409 && /Vagas/.test(e.message)) loadInfo(); }
  });

  // ---------- Conta da unidade ----------
  function status(r) {
    const e = r.envios;
    if (r.modo === 'multiplo') {
      if (e.some((x) => x.status === 'enviado')) return 'enviado';
      if (e.some((x) => x.status === 'recusado') && !r.encerrado) return 'recusado';
      if (e.some((x) => x.status === 'aprovado')) return 'aprovado';
      return r.encerrado ? 'encerrado' : 'pendente';
    }
    if (e[0]) return e[0].status === 'recusado' && r.encerrado ? 'encerrado' : e[0].status;
    return r.encerrado ? 'encerrado' : 'pendente';
  }
  const ST = { pendente: 'Pendente', enviado: 'Enviado', aprovado: 'Aprovado', recusado: 'Recusado', encerrado: 'Prazo encerrado' };
  function card(r, n) {
    const st = status(r);
    const one = r.envios[0];
    const canSend = !r.encerrado && (r.modo === 'multiplo' || !one || one.status === 'recusado');
    const files = `${r.qtd_arquivos} ${r.qtd_arquivos === 1 ? 'arquivo' : 'arquivos'}`;
    let body = `<p>${esc(r.descricao)}</p>`;
    if (r.modo === 'multiplo') {
      const ok = r.envios.filter((x) => x.status === 'aprovado').length;
      body += r.envios.length ? `<div class="hint" style="margin-bottom:4px"><b>${r.envios.length}</b> ${r.envios.length === 1 ? 'inscrição enviada' : 'inscrições enviadas'} · <b>${ok}</b> aprovada(s) = <b>${fmtPts(ok * r.pontos)} pts</b></div>` + r.envios.map((x) => `
        <div class="entry"><div><b>${esc(x.membro)}</b><small>Enviado em ${brDateTime(x.enviado_em)}</small>${x.status === 'recusado' ? `<div class="motivo">Recusado: ${esc(x.motivo)}</div>` : ''}</div>
          <div style="text-align:right"><span class="st ${x.status}">${ST[x.status]}</span>${x.status === 'recusado' && !r.encerrado ? `<br><button class="btn btn-soft btn-sm" style="margin-top:6px" data-send="${r.id}" data-sub="${x.id}">Reenviar</button>` : ''}</div></div>`).join('') : '';
    } else if (one) {
      body += `<div class="hint">Enviado em ${brDateTime(one.enviado_em)}${one.texto ? ` · ${esc(one.texto)}` : ''}</div>`;
      if (one.status === 'recusado') body += `<div class="motivo">Recusado: ${esc(one.motivo)}</div>`;
    }
    const btn = r.encerrado ? '<button class="btn btn-soft btn-block" disabled>Prazo encerrado</button>'
      : r.modo === 'multiplo' ? `<button class="btn btn-main btn-block" data-send="${r.id}">+ Enviar inscrição</button>`
        : canSend ? `<button class="btn btn-main btn-block" data-send="${r.id}" ${one ? `data-sub="${one.id}"` : ''}>${one ? 'Reenviar requisito' : 'Enviar requisito'}</button>` : '';
    return `<div class="req${r.encerrado && st !== 'aprovado' ? ' locked' : ''}">
      <div class="req-head"><span class="req-num">${n}</span><div style="flex:1"><h3>${esc(r.titulo)}</h3>
        <div class="req-meta"><span class="chip pts">${fmtPts(r.pontos)} pts${r.modo === 'multiplo' ? ' por inscrição' : ''}</span><span class="chip">Prazo ${br(r.prazo)}</span><span class="chip">${accepts(r)}</span><span class="chip">${files}</span></div></div>
        <span class="st ${st}">${ST[st]}</span></div>
      <div class="req-body">${body}${btn}</div></div>`;
  }
  function render() {
    $('who').innerHTML = `${esc(me.unidade.nome)} · ${esc(me.unidade.clube)}`;
    $('who').classList.remove('hidden');
    $('pts').textContent = fmtPts(me.pontos);
    $('pos').textContent = me.posicao && me.pontos > 0 ? `${me.posicao}º` : '—';
    $('c-name').value = me.unidade.conselheiro || '';
    $('c-wa').value = me.unidade.whatsapp || '';
    contactMode(!!(me.unidade.conselheiro && me.unidade.whatsapp));
    $('reqs').innerHTML = me.requisitos.map((r, i) => card(r, i + 1)).join('');
  }
  async function loadMe() {
    try { me = await api('/eu', { token }); render(); show('v-home'); } catch (e) {
      if (e.status === 401) { token = null; store.del(); await loadInfo(); show('v-auth'); } else { toast(e.message, true); }
    }
  }
  $('reqs').addEventListener('click', (e) => { const b = e.target.closest('[data-send]'); if (b) openSend(Number(b.dataset.send), b.dataset.sub ? Number(b.dataset.sub) : null); });
  // Contato preenchido: mostra só o resumo (com Editar).
  function contactMode(done) {
    $('contact').querySelectorAll('.field, #c-save, .hint').forEach((el) => el.classList.toggle('hidden', done));
    let sum = $('c-sum');
    if (!sum) { sum = document.createElement('div'); sum.id = 'c-sum'; $('contact').appendChild(sum); }
    sum.classList.toggle('hidden', !done);
    if (done) sum.innerHTML = `<p style="margin:6px 0 0"><b>${esc($('c-name').value)}</b> · ${esc($('c-wa').value)}</p><button class="btn btn-soft btn-sm" style="margin-top:8px" id="c-edit">Editar</button>`;
  }
  $('contact').addEventListener('click', (e) => { if (e.target.id === 'c-edit') contactMode(false); });
  $('c-save').addEventListener('click', async () => {
    try {
      await api('/eu/contato', { method: 'PUT', token, body: { conselheiro: $('c-name').value, whatsapp: $('c-wa').value } });
      toast('Contato salvo.');
      contactMode(!!($('c-name').value.trim() && $('c-wa').value.trim()));
    } catch (e) { toast(e.message, true); }
  });
  $('logout').addEventListener('click', async () => {
    try { await api('/sair', { method: 'POST', token }); } catch { /* já saiu */ }
    token = null; store.del(); $('who').classList.add('hidden'); await loadInfo(); show('v-auth');
  });

  // ---------- Enviar ----------
  let cur = null; // { r, sub, slots: [{ kind, file, url, data }], busy }
  function openSend(reqId, subId) {
    const r = me.requisitos.find((x) => x.id === reqId);
    cur = { r, sub: subId, slots: Array.from({ length: r.qtd_arquivos }, () => ({ kind: null, file: null, url: '', data: '' })), busy: false };
    $('m-title').textContent = r.titulo;
    $('m-desc').textContent = r.descricao;
    $('m-fields').innerHTML = (r.modo === 'multiplo' ? '<label class="field"><span>Nome do membro inscrito</span><input id="m-member" maxlength="80" placeholder="Nome e sobrenome"></label>' : '')
      + (r.campo_texto ? `<label class="field"><span>${esc(r.campo_texto)}</span><input id="m-text" maxlength="120" placeholder="${/@/.test(r.campo_texto) ? '@suaunidade' : ''}"></label>` : '');
    $('m-pts').textContent = `${fmtPts(r.pontos)} pts`;
    ['m-bar', 'm-barlbl', 'm-err'].forEach((id) => $(id).classList.add('hidden'));
    drawSlots();
    $('m-send').classList.remove('hidden');
  }
  const fileKinds = () => cur.r.aceita.filter((k) => k !== 'link');
  const ACCEPT = { foto: 'image/jpeg,image/png,image/webp', video: 'video/mp4,video/quicktime,video/*', pdf: 'application/pdf' };
  function drawSlots() {
    const r = cur.r;
    $('m-slots').innerHTML = cur.slots.map((s, i) => {
      const done = slotDone(s);
      const label = r.qtd_arquivos > 1 ? `${r.aceita.includes('video') ? 'Vídeo' : r.aceita.includes('foto') ? 'Foto' : 'Arquivo'} ${i + 1}` : 'Arquivo';
      let inner = `<div class="slot-pick">${fileKinds().map((k) => `<label class="btn btn-soft btn-sm">${s.kind === k ? 'Trocar ' + KIND[k].toLowerCase() : KIND[k]}<input type="file" hidden accept="${ACCEPT[k]}" data-i="${i}" data-k="${k}"></label>`).join('')}${r.aceita.includes('link') ? `<button type="button" class="btn btn-soft btn-sm" data-link="${i}">Link do post</button>` : ''}</div>`;
      if (s.kind === 'link') inner += `<input type="url" placeholder="https://..." value="${esc(s.url)}" data-url="${i}">`;
      if (s.file) {
        const u = URL.createObjectURL(s.file);
        inner += `<div class="preview">${s.kind === 'foto' ? `<img src="${u}" alt="">` : s.kind === 'video' ? `<video src="${u}" muted playsinline></video>` : ''}<span class="file">${esc(s.file.name)}<br><small class="hint">${(s.file.size / 1048576).toFixed(1)} MB</small></span></div>`;
      }
      if (r.data_por_arquivo) inner += `<label class="hint" style="display:block;margin-top:8px;font-weight:800">Data da reunião ${i + 1}<input type="date" value="${s.data}" data-date="${i}"></label>`;
      const hasFile = s.kind === 'link' ? !!s.url.trim() : !!s.file;
      const state = done ? '✔ Anexado' : hasFile && r.data_por_arquivo && !s.data ? 'Falta a data' : 'Falta anexar';
      return `<div class="slot${done ? ' ok' : ''}"><div class="slot-top"><span>${label}</span><span>${state}</span></div>${inner}</div>`;
    }).join('');
    check();
  }
  const slotDone = (s) => (s.kind === 'link' ? /^https?:\/\/\S+\.\S+/.test(s.url.trim()) : !!s.file) && (!cur.r.data_por_arquivo || !!s.data);
  function check() {
    const n = cur.slots.filter(slotDone).length;
    $('m-count').textContent = `${n} de ${cur.slots.length}`;
    const member = !$('m-member') || $('m-member').value.trim().length >= 3;
    const text = !$('m-text') || $('m-text').value.trim().length >= 2;
    $('m-send-btn').disabled = cur.busy || n < cur.slots.length || !member || !text;
  }
  $('m-slots').addEventListener('change', async (e) => {
    const el = e.target;
    if (el.type === 'file' && el.files[0]) {
      const i = Number(el.dataset.i);
      let f = el.files[0];
      if (el.dataset.k === 'video' && f.size > 200 * 1048576) { toast('Vídeo maior que 200 MB. Mande o link do post.', true); return; }
      if (el.dataset.k === 'foto') f = await compress(f);
      Object.assign(cur.slots[i], { kind: el.dataset.k, file: f, url: '' });
      drawSlots();
    }
    if (el.dataset.date != null) { cur.slots[Number(el.dataset.date)].data = el.value; drawSlots(); }
  });
  $('m-slots').addEventListener('input', (e) => { if (e.target.dataset.url != null) { cur.slots[Number(e.target.dataset.url)].url = e.target.value; const s = e.target.closest('.slot'); s.classList.toggle('ok', slotDone(cur.slots[Number(e.target.dataset.url)])); check(); } });
  $('m-slots').addEventListener('click', (e) => {
    const b = e.target.closest('[data-link]');
    if (!b) return;
    Object.assign(cur.slots[Number(b.dataset.link)], { kind: 'link', file: null });
    drawSlots();
    const inp = $('m-slots').querySelector(`[data-url="${b.dataset.link}"]`); if (inp) inp.focus();
  });
  $('m-fields').addEventListener('input', () => cur && check());
  $('m-close').addEventListener('click', () => { if (!cur.busy) $('m-send').classList.add('hidden'); });
  $('m-send-btn').addEventListener('click', async () => {
    const fd = new FormData();
    const itens = cur.slots.map((s, i) => {
      if (s.kind === 'link') return { tipo: 'link', url: s.url.trim(), data: s.data || undefined };
      fd.append(`f${i}`, s.file, s.file.name);
      return { tipo: 'arquivo', campo: `f${i}`, data: s.data || undefined };
    });
    fd.append('itens', JSON.stringify(itens));
    if ($('m-member')) fd.append('membro', $('m-member').value);
    if ($('m-text')) fd.append('texto', $('m-text').value);
    if (cur.sub) fd.append('substitui', String(cur.sub));
    cur.busy = true; check();
    $('m-err').classList.add('hidden');
    $('m-bar').classList.remove('hidden'); $('m-barlbl').classList.remove('hidden');
    const bar = $('m-bar').firstElementChild;
    try {
      await upload(`/envio/${cur.r.id}`, fd, token, (p) => { bar.style.width = `${Math.round(p * 100)}%`; $('m-barlbl').textContent = p < 1 ? `Enviando... ${Math.round(p * 100)}%` : 'Quase lá...'; });
      $('m-send').classList.add('hidden');
      toast('Requisito enviado! Agora é só aguardar a avaliação da organização.');
      await loadMe();
    } catch (e) {
      err('m-err', e.message);
      bar.style.width = '0'; $('m-barlbl').classList.add('hidden');
    } finally { cur.busy = false; check(); }
  });

  // ---------- Começo ----------
  async function loadInfo() {
    info = await api('/info');
    if (info.logo) $('logo-box').innerHTML = `<img class="logo" src="${info.logo}" alt="I Distripori Palmares">`;
    fillClubs($('l-club')); fillClubs($('s-club'));
    $('s-vagas').textContent = info.vagas;
    $('s-full').classList.toggle('hidden', info.vagas > 0); $('s-form').classList.toggle('hidden', info.vagas <= 0);
    if (!token && info.unidades === 0) tab(true);
  }
  (async function boot() {
    try { await loadInfo(); } catch { toast('Sem conexão. Tente de novo em instantes.', true); }
    if (token) await loadMe(); else show('v-auth');
  })();
})();
