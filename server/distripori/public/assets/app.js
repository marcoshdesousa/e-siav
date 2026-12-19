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
    try {
      const r = await api('/cadastro', { method: 'POST', body: { club_id: $('s-club').value, unidade: $('s-unit').value } });
      await enter(r.token);
      $('pin').textContent = r.senha;
      $('m-pin').classList.remove('hidden');
    } catch (e) { err('s-err', e.message); }
  });

  $('pin-ok').addEventListener('click', () => $('m-pin').classList.add('hidden'));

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
  const open = new Set();
  const money = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  /** Pagamento da inscrição no Pix: valor e chave com o botão de copiar. */
  function pixBox(r) {
    if (!r.pix_chave) return '';
    return `<div class="pix">${r.valor_centavos ? `<div class="pix-val"><small>Valor da inscrição</small><b>${money(r.valor_centavos)}</b><small>por participante</small></div>` : ''}
      <div class="pix-key"><small>Chave Pix</small><b>${esc(r.pix_chave)}</b></div>
      <button type="button" class="btn btn-wood btn-sm" data-copy="${esc(r.pix_chave)}">Copiar chave Pix</button></div>`;
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]');
    if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('Chave Pix copiada! Cole no app do seu banco.'); } catch { toast('Não deu para copiar. Selecione a chave e copie.', true); }
  });
  function card(r, n) {
    const st = status(r);
    const one = r.envios[0];
    const canSend = !r.encerrado && (r.modo === 'multiplo' || !one || one.status !== 'aprovado');
    const files = `${r.qtd_arquivos} ${r.qtd_arquivos === 1 ? 'arquivo' : 'arquivos'}`;
    const ok = r.envios.filter((x) => x.status === 'aprovado').length;
    const extra = r.modo === 'multiplo' && r.envios.length ? ` · ${r.envios.length} ${r.envios.length === 1 ? 'inscrição' : 'inscrições'}` : '';
    const usados = r.envios.filter((x) => x.status !== 'recusado').length;
    const cheio = r.modo === 'multiplo' && r.max_envios && usados >= r.max_envios;
    let body = `<p>${esc(r.descricao)}</p><div class="req-meta" style="margin-bottom:8px"><span class="chip">${accepts(r)}</span><span class="chip">${files}</span>${r.max_envios ? `<span class="chip">${r.max_envios === 1 ? '1 por unidade' : `Até ${r.max_envios} por unidade`}</span>` : ''}</div>`;
    if (r.modo === 'multiplo') {
      const valem = r.envios.filter((x) => x.status === 'aprovado' || (r.conta_ao_enviar && x.status === 'enviado')).length;
      body += r.envios.length ? `<div class="hint" style="margin-bottom:4px">${r.conta_ao_enviar ? `<b>${valem}</b> inscrito(s) = <b>${fmtPts(valem * r.pontos)} pts</b>` : `<b>${ok}</b> aprovada(s) = <b>${fmtPts(ok * r.pontos)} pts</b>`}</div>` + r.envios.map((x) => `
        <div class="entry"><div><b>${esc(x.membro)}</b><small>Enviado em ${brDateTime(x.enviado_em)}</small>${x.status === 'recusado' ? `<div class="motivo">Recusado: ${esc(x.motivo)}</div>` : ''}</div>
          <div style="text-align:right"><span class="st ${x.status}">${x.status === 'enviado' && r.conta_ao_enviar ? 'Inscrito' : ST[x.status]}</span>${x.status !== 'aprovado' && !r.encerrado ? `<br><button class="btn btn-soft btn-sm" style="margin-top:6px" data-send="${r.id}" data-sub="${x.id}">${x.status === 'recusado' ? 'Reenviar' : 'Alterar'}</button>` : ''}</div></div>`).join('') : '';
    } else if (one) {
      if (one.status === 'enviado' && !r.encerrado) body += '<div class="hint" style="margin-bottom:4px">Aguardando a avaliação da organização. Até lá, dá para alterar o envio.</div>';
      body += `<div class="hint">Enviado em ${brDateTime(one.enviado_em)}${one.texto ? ` · ${esc(one.texto)}` : ''}</div>`;
      if (one.status === 'recusado') body += `<div class="motivo">Recusado: ${esc(one.motivo)}</div>`;
    }
    const btn = r.encerrado ? '<button class="btn btn-soft btn-block" disabled>Prazo encerrado</button>'
      : r.modo === 'multiplo' ? (cheio ? `<p class="hint" style="text-align:center;margin-top:10px">${r.max_envios === 1 ? 'Inscrição feita (1 por unidade).' : `<b>${usados} de ${r.max_envios}</b> inscrições feitas (o máximo).`}</p>` : `<button class="btn btn-main btn-block" data-send="${r.id}">${r.pix_chave ? 'Inscrever membro' : '+ Enviar inscrição'}${r.max_envios > 1 ? ` (${usados} de ${r.max_envios})` : ''}</button>`)
        : canSend ? `<button class="btn btn-main btn-block" data-send="${r.id}" ${one ? `data-sub="${one.id}"` : ''}>${!one ? 'Enviar requisito' : one.status === 'recusado' ? 'Reenviar requisito' : 'Alterar envio'}</button>` : '';
    const isOpen = open.has(r.id);
    return `<div class="req${r.encerrado && st !== 'aprovado' ? ' locked' : ''}${isOpen ? ' open' : ''}" data-req="${r.id}">
      <button type="button" class="req-head" data-toggle="${r.id}" aria-expanded="${isOpen}">
        <span class="req-num">${n}</span>
        <span class="req-main"><b>${esc(r.titulo)}</b><small><span class="pts">${fmtPts(r.pontos)} pts${r.modo === 'multiplo' ? '/inscrição' : ''}</span> · até ${br(r.prazo).slice(0, 5)}${extra}</small></span>
        <span class="st ${st}">${st === 'enviado' && r.conta_ao_enviar ? 'Inscrito' : ST[st]}</span>
      </button>
      ${isOpen ? `<div class="req-body">${body}${btn}</div>` : ''}</div>`;
  }
  function render() {
    $('who').innerHTML = `${esc(me.unidade.nome)} · ${esc(me.unidade.clube)}`;
    $('who').classList.remove('hidden');
    $('pts').textContent = fmtPts(me.pontos);
    $('reqs').innerHTML = me.requisitos.map((r, i) => card(r, i + 1)).join('');
  }
  async function loadMe() {
    try { me = await api('/eu', { token }); render(); show('v-home'); } catch (e) {
      if (e.status === 401) { token = null; store.del(); await loadInfo(); show('v-auth'); } else { toast(e.message, true); }
    }
  }
  $('reqs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-send]');
    if (b) return openSend(Number(b.dataset.send), b.dataset.sub ? Number(b.dataset.sub) : null);
    const t = e.target.closest('[data-toggle]');
    if (t) { const id = Number(t.dataset.toggle); if (open.has(id)) open.delete(id); else open.add(id); render(); }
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
    const insc = !!r.pix_chave;
    $('m-send').classList.toggle('page', insc);
    $('m-close').textContent = insc ? '←' : '×';
    $('m-close').setAttribute('aria-label', insc ? 'Voltar' : 'Fechar');
    $('m-title').textContent = insc ? 'Inscrever membro' : r.titulo;
    $('m-desc').innerHTML = insc ? `<b style="color:var(--rust)">${esc(r.titulo)}</b> · ${fmtPts(r.pontos)} pontos por inscrição` : esc(r.descricao);
    $('m-fields').innerHTML = (insc ? `<div class="step"><span>1</span><b>Pague a inscrição no Pix</b></div>${pixBox(r)}<div class="step"><span>2</span><b>Escreva o nome do participante</b></div>` : '')
      + (r.modo === 'multiplo' ? `<label class="field"${insc ? ' style="margin-top:8px"' : ''}>${insc ? '' : '<span>Nome do participante</span>'}<input id="m-member" maxlength="80" placeholder="Nome e sobrenome do participante" aria-label="Nome do participante"></label>` : '')
      + (insc ? '<div class="step"><span>3</span><b>Anexe o comprovante de pagamento</b></div>' : '')
      + (r.campo_texto ? `<label class="field"><span>${esc(r.campo_texto)}</span><input id="m-text" maxlength="120" placeholder="${/@/.test(r.campo_texto) ? '@suaunidade' : ''}"></label>` : '');
    $('m-pts').textContent = `${fmtPts(r.pontos)} pts`;
    ['m-bar', 'm-barlbl', 'm-err'].forEach((id) => $(id).classList.add('hidden'));
    drawSlots();
    $('m-send').classList.remove('hidden');
    $('m-send-btn').textContent = insc ? 'Concluir inscrição' : 'Enviar requisito';
    if (insc) { window.scrollTo(0, 0); $('m-send').scrollTop = 0; history.pushState({ insc: true }, ''); }
  }
  const fileKinds = () => cur.r.aceita.filter((k) => k !== 'link');
  const ACCEPT = { foto: 'image/jpeg,image/png,image/webp', video: 'video/mp4,video/quicktime,video/*', pdf: 'application/pdf' };
  function drawSlots() {
    const r = cur.r;
    $('m-slots').innerHTML = cur.slots.map((s, i) => {
      const done = slotDone(s);
      const label = r.qtd_arquivos > 1 ? `${r.aceita.includes('video') ? 'Vídeo' : r.aceita.includes('foto') ? 'Foto' : 'Arquivo'} ${i + 1}` : r.pix_chave ? 'Comprovante de pagamento' : 'Arquivo';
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
  const closeSend = () => { if (!cur.busy) $('m-send').classList.add('hidden'); };
  $('m-close').addEventListener('click', () => { if ($('m-send').classList.contains('page') && history.state && history.state.insc) history.back(); else closeSend(); });
  // Botão "voltar" do celular fecha a página de inscrição.
  window.addEventListener('popstate', () => { if (!$('m-send').classList.contains('hidden')) closeSend(); });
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
      const wasInsc = !!cur.r.pix_chave;
      $('m-send').classList.add('hidden');
      if (wasInsc && history.state && history.state.insc) history.back();
      toast(wasInsc ? `Inscrição feita! +${fmtPts(cur.r.pontos)} pontos para a unidade.` : 'Requisito enviado! Agora é só aguardar a avaliação da organização.');
      await loadMe();
    } catch (e) {
      err('m-err', e.message);
      bar.style.width = '0'; $('m-barlbl').classList.add('hidden');
    } finally { cur.busy = false; check(); }
  });

  // ---------- Começo ----------
  async function loadInfo() {
    info = await api('/info');
    if (info.logo && !info.logo.endsWith('assets/logo.webp')) $('logo-box').innerHTML = `<img class="logo" src="${info.logo}" alt="I Distripori Palmares">`;
    fillClubs($('l-club')); fillClubs($('s-club'));
    if (!token && info.unidades === 0) tab(true);
  }
  (async function boot() {
    try { await loadInfo(); } catch { toast('Sem conexão. Tente de novo em instantes.', true); }
    if (token) await loadMe(); else show('v-auth');
  })();
})();
