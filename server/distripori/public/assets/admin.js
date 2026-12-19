// Painel da organização: envios (aprovar/recusar), pontos das unidades, unidades, requisitos e configurações.
(function () {
  'use strict';
  const { api, toast, br, brDateTime, fmtPts, esc, KIND } = window.DP;
  const $ = (id) => document.getElementById(id);
  const KEY = 'dp_admin_token';
  let token = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
  let D = null;
  const fileUrl = (name) => `/api/distripori/arquivo/${encodeURIComponent(name)}?t=${token}`;
  const ST = { enviado: 'Aguardando', aprovado: 'Aprovado', recusado: 'Recusado' };

  async function call(path, opts = {}) {
    try { return await api(path, { ...opts, token }); } catch (e) {
      if (e.status === 401) { logoutLocal(); toast('Entre de novo no painel.', true); }
      throw e;
    }
  }
  function logoutLocal() { token = null; try { localStorage.removeItem(KEY); } catch { /* idem */ } $('v-panel').classList.add('hidden'); $('v-login').classList.remove('hidden'); }

  // ---------- Login ----------
  $('a-btn').addEventListener('click', async () => {
    $('a-err').classList.add('hidden');
    try {
      const r = await api('/admin/login', { method: 'POST', body: { senha: $('a-pass').value } });
      token = r.token; try { localStorage.setItem(KEY, token); } catch { /* idem */ }
      $('a-pass').value = '';
      open();
    } catch (e) { $('a-err').textContent = e.message; $('a-err').classList.remove('hidden'); }
  });
  $('a-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('a-btn').click(); });
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('hidden', p.id !== 'p-' + b.dataset.t));
  }));

  async function load() {
    D = await call('/admin/painel');
    if (D.logo) $('logo-box').innerHTML = `<img class="logo" src="${D.logo}" alt="I Distripori Palmares">`;
    const wait = D.envios.filter((s) => s.status === 'enviado').length;
    $('b-wait').textContent = wait || '';
    const keepU = $('f-unit').value; const keepR = $('f-req').value;
    $('f-unit').innerHTML = '<option value="">Todas as unidades</option>' + D.unidades.map((u) => `<option value="${u.id}">${esc(u.nome)} (${esc(u.clube)})</option>`).join('');
    $('f-req').innerHTML = '<option value="">Todos os requisitos</option>' + D.requisitos.map((r) => `<option value="${r.id}">${esc(r.titulo)}</option>`).join('');
    $('f-unit').value = keepU; $('f-req').value = keepR;
    if (document.activeElement !== $('aviso-in')) $('aviso-in').value = D.aviso || '';
    renderEnvios(); renderRanking(); renderUnits(); renderReqs(); renderClubs();
  }

  // ---------- Envios ----------
  const filtered = () => D.envios.filter((s) => (!$('f-unit').value || s.unit_id === Number($('f-unit').value))
    && (!$('f-req').value || s.req_id === Number($('f-req').value)) && (!$('f-st').value || s.status === $('f-st').value));
  function media(s) {
    return `<div class="media">${s.itens.map((it, i) => {
      const cap = `${it.data ? `Data: ${br(it.data)}` : ''}`;
      if (it.tipo === 'link') return `<figure><a class="doc" href="${esc(it.url)}" target="_blank" rel="noopener">Abrir link</a><figcaption>${esc(it.url)}${cap ? `<br>${cap}` : ''}</figcaption></figure>`;
      const u = fileUrl(it.arquivo);
      const el = it.tipo === 'foto' ? `<img src="${u}" alt="Arquivo ${i + 1}" loading="lazy" data-view="${u}" data-kind="foto">`
        : it.tipo === 'video' ? `<video src="${u}#t=0.1" preload="metadata" muted playsinline data-view="${u}" data-kind="video"></video>`
          : `<a class="doc" href="${u}" target="_blank" rel="noopener">Abrir PDF</a>`;
      return `<figure>${el}<figcaption>${KIND[it.tipo]}${cap ? ` · ${cap}` : ''}</figcaption></figure>`;
    }).join('')}</div>`;
  }
  function renderEnvios() {
    const list = filtered();
    $('envios').innerHTML = list.length ? list.map((s) => `
      <div class="sub" data-id="${s.id}">
        <div class="sub-head"><div><b>${esc(s.requisito)}</b><div class="hint">${esc(s.unidade)} · ${esc(s.clube)} · enviado em ${brDateTime(s.enviado_em)}</div>
          ${s.membro ? `<div><b style="font:inherit">Participante:</b> ${esc(s.membro)}</div>` : ''}${s.texto ? `<div><b style="font:inherit">Informado:</b> ${esc(s.texto)}</div>` : ''}</div>
          <div><span class="st ${s.status}">${ST[s.status]}</span>${s.status === 'aprovado' ? ` <span class="chip pts">+${fmtPts(s.pontos)} pts</span>` : s.status === 'enviado' && s.pontos ? ` <span class="chip pts">+${fmtPts(s.pontos)} pts (já contando)</span>` : ''}</div></div>
        ${s.status === 'recusado' ? `<div class="motivo">Motivo: ${esc(s.motivo)}</div>` : ''}
        ${media(s)}
        <div class="sub-actions">${s.status === 'enviado'
          ? '<button class="btn btn-green btn-sm" data-act="aprovar">Aprovar</button><button class="btn btn-red btn-sm" data-act="recusar">Recusar</button>'
          : '<button class="btn btn-soft btn-sm" data-act="reabrir">Voltar para avaliação</button>'}</div>
      </div>`).join('') : '<p class="hint" style="margin-top:16px">Nenhum envio com esses filtros.</p>';
  }
  ['f-unit', 'f-req', 'f-st'].forEach((id) => $(id).addEventListener('change', renderEnvios));
  $('envios').addEventListener('click', async (e) => {
    const v = e.target.closest('[data-view]');
    if (v) return viewer(v.dataset.view, v.dataset.kind);
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = Number(b.closest('.sub').dataset.id);
    if (b.dataset.act === 'recusar') return refuse(id);
    try { await call(`/admin/envio/${id}`, { method: 'POST', body: { acao: b.dataset.act } }); toast(b.dataset.act === 'aprovar' ? 'Aprovado: pontos somados.' : 'Voltou para avaliação.'); load(); } catch (er) { toast(er.message, true); }
  });
  function modal(html) { $('m-in').innerHTML = html; $('m-box').classList.remove('hidden'); }
  const closeModal = () => $('m-box').classList.add('hidden');
  $('m-box').addEventListener('click', (e) => { if (e.target.id === 'm-box' || e.target.closest('[data-close]')) closeModal(); });
  function refuse(id) {
    modal(`<div class="modal-head"><h2>Recusar envio</h2><button class="x" data-close aria-label="Fechar">×</button></div>
      <label class="field"><span>Motivo (a unidade vai ver)</span><textarea id="rf-m" rows="3" maxlength="300" placeholder="Ex.: a foto não mostra o conselheiro no evento"></textarea></label>
      <button class="btn btn-red btn-block" id="rf-ok">Recusar</button>`);
    $('rf-m').focus();
    $('rf-ok').addEventListener('click', async () => {
      try { await call(`/admin/envio/${id}`, { method: 'POST', body: { acao: 'recusar', motivo: $('rf-m').value } }); closeModal(); toast('Recusado. A unidade já pode reenviar.'); load(); } catch (er) { toast(er.message, true); }
    });
  }
  function viewer(url, kind) {
    const v = document.createElement('div');
    v.className = 'viewer';
    v.innerHTML = kind === 'video' ? `<video src="${url}" controls autoplay playsinline></video>` : `<img src="${url}" alt="">`;
    v.addEventListener('click', (e) => { if (e.target === v) v.remove(); });
    document.body.appendChild(v);
  }

  // ---------- Pontos (sem posições: cada unidade e o que acumulou) ----------
  const byName = () => [...D.unidades].sort((a, b) => a.clube.localeCompare(b.clube, 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR'));
  function renderRanking() {
    $('t-rank').innerHTML = `<thead><tr><th>Unidade</th><th>Clube</th><th>Pontos</th><th>Aprovados</th><th>Aguardando</th></tr></thead><tbody>${
      byName().map((u) => `<tr><td><b>${esc(u.nome)}</b></td><td>${esc(u.clube)}</td><td><b>${fmtPts(u.pontos)}</b></td><td>${u.aprovados}</td><td>${u.aguardando}</td></tr>`).join('')
        || '<tr><td colspan="5">Nenhuma unidade cadastrada ainda.</td></tr>'}</tbody>`;
  }
  function csv(name, head, rows) {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const blob = new Blob(['\ufeff' + [head, ...rows].map((r) => r.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  $('csv-rank').addEventListener('click', () => csv('distripori-pontos', ['Unidade', 'Clube', 'Pontos', 'Envios aprovados', 'Aguardando'],
    byName().map((u) => [u.nome, u.clube, u.pontos, u.aprovados, u.aguardando])));
  $('csv-envios').addEventListener('click', () => csv('distripori-envios', ['Enviado em', 'Unidade', 'Clube', 'Requisito', 'Participante', 'Informado', 'Status', 'Pontos', 'Motivo', 'Arquivos/links'],
    filtered().map((s) => [brDateTime(s.enviado_em), s.unidade, s.clube, s.requisito, s.membro || '', s.texto || '', ST[s.status], s.pontos ?? '', s.motivo || '',
      s.itens.map((it) => (it.tipo === 'link' ? it.url : `${KIND[it.tipo]}: ${it.nome || it.arquivo}`) + (it.data ? ` (${br(it.data)})` : '')).join(' | ')])));

  // ---------- Unidades ----------
  function renderUnits() {
    $('u-count').textContent = `${D.unidades.length} ${D.unidades.length === 1 ? 'unidade cadastrada' : 'unidades cadastradas'}.`;
    $('unidades').innerHTML = D.unidades.map((u) => `<div class="unit" data-id="${u.id}">
      <div><b>${esc(u.nome)}</b> · ${esc(u.clube)}<small>Senha: <b style="font:inherit;color:var(--rust);letter-spacing:.1em">${esc(u.senha || '—')}</b> · ${fmtPts(u.pontos)} pts</small></div>
      <div class="row-btns" style="margin:0"><button class="btn btn-soft btn-sm" data-u="senha">Nova senha</button><button class="btn btn-red btn-sm" data-u="apagar">Apagar</button></div></div>`).join('')
      || '<p class="hint">Nenhuma unidade cadastrada ainda.</p>';
  }
  $('unidades').addEventListener('click', (e) => {
    const b = e.target.closest('[data-u]');
    if (!b) return;
    const u = D.unidades.find((x) => x.id === Number(b.closest('.unit').dataset.id));
    if (b.dataset.u === 'senha') {
      modal(`<div class="modal-head"><h2>Nova senha: ${esc(u.nome)}</h2><button class="x" data-close aria-label="Fechar">×</button></div>
        <p>O sistema sorteia uma nova senha de 4 números e a unidade sai dos aparelhos conectados. A senha atual (${esc(u.senha || '—')}) deixa de valer.</p>
        <button class="btn btn-wood btn-block" id="ns-ok">Sortear nova senha</button>`);
      $('ns-ok').addEventListener('click', async () => {
        try { const r = await call(`/admin/unidade/${u.id}/senha`, { method: 'POST' }); $('m-in').innerHTML = `<div class="modal-head"><h2>Nova senha</h2><button class="x" data-close aria-label="Fechar">×</button></div><p>Passe para a unidade ${esc(u.nome)}:</p><div class="pin" style="font:400 56px var(--title);letter-spacing:.25em;text-align:center;color:var(--rust)">${r.senha}</div>`; load(); } catch (er) { toast(er.message, true); }
      });
    } else {
      modal(`<div class="modal-head"><h2>Apagar ${esc(u.nome)}?</h2><button class="x" data-close aria-label="Fechar">×</button></div>
        <p>Apaga a unidade, todos os envios e os pontos dela, e libera a vaga. Não dá para desfazer.</p>
        <div class="row-btns"><button class="btn btn-soft" data-close>Cancelar</button><button class="btn btn-red" id="del-ok">Apagar unidade</button></div>`);
      $('del-ok').addEventListener('click', async () => { try { await call(`/admin/unidade/${u.id}`, { method: 'DELETE' }); closeModal(); toast('Unidade apagada.'); load(); } catch (er) { toast(er.message, true); } });
    }
  });

  // ---------- Requisitos ----------
  function reqForm(r) {
    const v = (k, d = '') => esc(r ? r[k] : d);
    const has = (k) => (r ? r.aceita.includes(k) : k === 'foto');
    return `<div class="redit${r && !r.ativo ? ' off' : ''}" data-id="${r ? r.id : ''}">
      <label class="field"><span>Nome do requisito</span><input data-k="titulo" value="${v('titulo')}"></label>
      <label class="field"><span>Como fazer (a unidade vê)</span><textarea data-k="descricao" rows="2">${v('descricao')}</textarea></label>
      <div class="grid">
        <label class="field"><span>Pontos</span><input type="number" min="0" data-k="pontos" value="${v('pontos', '100')}"></label>
        <label class="field"><span>Prazo</span><input type="date" data-k="prazo" value="${v('prazo')}"></label>
        <label class="field"><span>Arquivos exigidos</span><input type="number" min="1" max="5" data-k="qtd_arquivos" value="${v('qtd_arquivos', '1')}"></label>
        <label class="field"><span>Como pontua</span><select data-k="modo"><option value="unico"${r && r.modo === 'multiplo' ? '' : ' selected'}>Um envio por unidade</option><option value="multiplo"${r && r.modo === 'multiplo' ? ' selected' : ''}>Por inscrição (várias, com nome do membro)</option></select></label>
      </div>
      <div class="checks"><span>Aceita:</span>${['foto', 'video', 'pdf', 'link'].map((k) => `<label><input type="checkbox" data-a="${k}"${has(k) ? ' checked' : ''}> ${KIND[k]}</label>`).join('')}</div>
      <div class="grid">
        <label class="field"><span>Campo de texto (opcional)</span><input data-k="campo_texto" value="${v('campo_texto')}" placeholder="Ex.: @ do Instagram"></label>
        <label class="field"><span>Chave Pix (opcional)</span><input data-k="pix_chave" value="${v('pix_chave')}" placeholder="Para pagar a inscrição"></label>
        <label class="field"><span>Valor da inscrição (R$)</span><input data-k="valor" inputmode="decimal" value="${r && r.valor_centavos != null ? (r.valor_centavos / 100).toFixed(2).replace('.', ',') : ''}" placeholder="Ex.: 20,00"></label>
        <label class="field"><span>Máximo de inscrições</span><input type="number" min="0" data-k="max_envios" value="${r && r.max_envios ? r.max_envios : ''}" placeholder="Sem limite"></label>
      </div>
      <div class="checks"><label><input type="checkbox" data-k2="data_por_arquivo"${r && r.data_por_arquivo ? ' checked' : ''}> Pedir a data de cada arquivo</label><label><input type="checkbox" data-k2="ativo"${!r || r.ativo ? ' checked' : ''}> Aparece para as unidades</label><label><input type="checkbox" data-k2="conta_ao_enviar"${r && r.conta_ao_enviar ? ' checked' : ''}> Pontos contam ao enviar (sem esperar aprovar)</label></div>
      <div class="row-btns"><button class="btn btn-wood btn-sm" data-r="salvar">Salvar</button>${r ? '' : '<button class="btn btn-soft btn-sm" data-r="cancelar">Cancelar</button>'}</div></div>`;
  }
  function renderReqs() { $('requisitos').innerHTML = D.requisitos.map((r, i) => reqForm(r).replace('<label class="field"><span>Nome do requisito', `<b style="font:400 18px var(--title);color:var(--rust)">Requisito ${i + 1}${r.ativo ? '' : ' · escondido'}</b><label class="field"><span>Nome do requisito`)).join(''); }
  $('r-add').addEventListener('click', () => { $('requisitos').insertAdjacentHTML('afterbegin', reqForm(null)); $('requisitos').querySelector('input').focus(); });
  $('requisitos').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-r]');
    if (!b) return;
    const box = b.closest('.redit');
    if (b.dataset.r === 'cancelar') return box.remove();
    const g = (k) => box.querySelector(`[data-k="${k}"]`).value;
    const body = {
      id: box.dataset.id ? Number(box.dataset.id) : undefined, titulo: g('titulo'), descricao: g('descricao'), pontos: Number(g('pontos')), prazo: g('prazo'),
      qtd_arquivos: Number(g('qtd_arquivos')), modo: g('modo'), campo_texto: g('campo_texto'), pix_chave: g('pix_chave'), valor: g('valor'), max_envios: g('max_envios'),
      aceita: [...box.querySelectorAll('[data-a]')].filter((c) => c.checked).map((c) => c.dataset.a),
      data_por_arquivo: box.querySelector('[data-k2="data_por_arquivo"]').checked, ativo: box.querySelector('[data-k2="ativo"]').checked, conta_ao_enviar: box.querySelector('[data-k2="conta_ao_enviar"]').checked,
    };
    try { await call('/admin/requisito', { method: 'POST', body }); toast('Requisito salvo.'); load(); } catch (er) { toast(er.message, true); }
  });

  // ---------- Configurações ----------
  function renderClubs() {
    $('clubes').innerHTML = D.clubes.map((c) => `<div class="club-row" data-id="${c.id}"><input type="checkbox"${c.ativo ? ' checked' : ''} title="Aparece na lista"><input type="text" value="${esc(c.nome)}"><span class="hint">${c.unidades} un.</span></div>`).join('');
  }
  $('cl-add').addEventListener('click', () => { $('clubes').insertAdjacentHTML('beforeend', '<div class="club-row"><input type="checkbox" checked><input type="text" placeholder="Nome do clube"></div>'); $('clubes').lastElementChild.querySelector('input[type=text]').focus(); });
  $('cl-save').addEventListener('click', async () => {
    const clubes = [...$('clubes').querySelectorAll('.club-row')].map((row) => ({ id: row.dataset.id ? Number(row.dataset.id) : undefined, nome: row.querySelector('input[type=text]').value, ativo: row.querySelector('input[type=checkbox]').checked }));
    try { await call('/admin/clubes', { method: 'PUT', body: { clubes } }); toast('Clubes salvos.'); load(); } catch (er) { toast(er.message, true); }
  });
  $('aviso-save').addEventListener('click', async () => {
    try { await call('/admin/aviso', { method: 'PUT', body: { aviso: $('aviso-in').value } }); toast('Aviso salvo.'); load(); } catch (er) { toast(er.message, true); }
  });
  $('logo-in').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const fd = new FormData(); fd.append('logo', f);
    try { await call('/admin/logo', { method: 'POST', body: fd }); toast('Logo atualizada.'); load(); } catch (er) { toast(er.message, true); }
    e.target.value = '';
  });
  $('pw-btn').addEventListener('click', async () => {
    try { await call('/admin/senha', { method: 'POST', body: { atual: $('pw-cur').value, nova: $('pw-new').value } }); $('pw-cur').value = ''; $('pw-new').value = ''; toast('Senha trocada.'); } catch (er) { toast(er.message, true); }
  });
  $('a-logout').addEventListener('click', async () => { try { await call('/admin/sair', { method: 'POST' }); } catch { /* já saiu */ } logoutLocal(); });

  function open() { $('v-login').classList.add('hidden'); $('v-panel').classList.remove('hidden'); load().catch(() => {}); }
  (async function boot() {
    try { const i = await api('/info'); if (i.logo) $('logo-box').innerHTML = `<img class="logo" src="${i.logo}" alt="I Distripori Palmares">`; } catch { /* sem logo */ }
    if (token) open(); else $('v-login').classList.remove('hidden');
  })();
})();
