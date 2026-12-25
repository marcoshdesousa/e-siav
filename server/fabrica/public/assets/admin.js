// Painel do administrador da Fábrica de Líderes.
(function () {
  const API = '/api/fabrica';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (c) => 'R$ ' + (Number(c || 0) / 100).toFixed(2).replace('.', ',');
  const reais = (c) => (Number(c || 0) / 100).toFixed(2).replace('.', ',');
  const phone = (d) => (d && d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}` : d || '');
  const dt = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Belem', dateStyle: 'short', timeStyle: 'short' });
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MESL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const mesTxt = (m, long) => { const [y, mm] = m.split('-').map(Number); return long ? `${MESL[mm - 1]} de ${y}` : `${MES[mm - 1]}/${String(y).slice(2)}`; };
  const CARGO = { lideranca: 'Liderança', conselheiro: 'Conselheiro' };
  const STATUS = { pendente: 'Pendente', pago: 'Pago', cancelado: 'Cancelado' };
  let token = null;
  try { token = localStorage.getItem('fl_admin'); } catch { token = null; }
  let D = null;

  async function call(path, { method = 'GET', body } = {}) {
    const headers = { Authorization: 'Bearer ' + token };
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    const r = await fetch(API + path, { method, headers, body: body && !(body instanceof FormData) ? JSON.stringify(body) : body });
    const d = await r.json().catch(() => null);
    if (r.status === 401 && path !== '/admin/login') { logout(true); throw new Error('Entre de novo no painel.'); }
    if (!r.ok) throw new Error((d && d.error) || 'Não deu certo. Tente de novo.');
    return d;
  }
  function toast(msg, bad) {
    const t = $('toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : '');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3500);
  }

  // ---------- Entrar / sair ----------
  function showLogin() { $('v-login').classList.remove('hidden'); $('v-panel').classList.add('hidden'); $('logout').classList.add('hidden'); $('pw').focus(); }
  function logout(silent) {
    if (!silent && token) fetch(API + '/admin/sair', { method: 'POST', headers: { Authorization: 'Bearer ' + token } }).catch(() => {});
    token = null; try { localStorage.removeItem('fl_admin'); } catch { /* ok */ }
    showLogin();
  }
  async function login() {
    $('login-err').classList.add('hidden');
    try {
      const r = await fetch(API + '/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha: $('pw').value }) });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error((d && d.error) || 'Não deu certo.');
      token = d.token; try { localStorage.setItem('fl_admin', token); } catch { /* ok */ }
      $('pw').value = '';
      load();
    } catch (e) { $('login-err').textContent = e.message; $('login-err').classList.remove('hidden'); }
  }
  $('login').addEventListener('click', login);
  $('pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
  $('logout').addEventListener('click', () => logout());

  // ---------- Carregar ----------
  async function load() {
    try { D = await call('/admin/painel'); } catch (e) { if (token) toast(e.message, true); if ($('v-panel').classList.contains('hidden')) showLogin(); return; }
    $('v-login').classList.add('hidden'); $('v-panel').classList.remove('hidden'); $('logout').classList.remove('hidden');
    if (D.config.logo) $('alogo').src = D.config.logo;
    fillSelect($('fc'), 'Clube: todos', clubsAll());
    fillSelect($('mc'), 'Clube: todos', clubsAll());
    const mm = $('mm'); const keep = mm.value;
    mm.innerHTML = D.meses.map((m) => `<option value="${m}">${mesTxt(m, true)}</option>`).join('');
    mm.value = keep && D.meses.includes(keep) ? keep : (D.meses.includes(D.mes_atual) ? D.mes_atual : D.meses[0]);
    renderStats(); renderList(); renderMen(); fillConfig();
  }
  const clubsAll = () => [...new Set([...D.config.clubes, ...D.inscricoes.map((i) => i.clube)])];
  function fillSelect(sel, first, items) {
    const v = sel.value;
    sel.innerHTML = `<option value="">${first}</option>` + items.map((c) => `<option>${esc(c)}</option>`).join('');
    sel.value = items.includes(v) ? v : '';
  }

  // ---------- Abas ----------
  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
    ['ins', 'men', 'cfg'].forEach((t) => $('t-' + t).classList.toggle('hidden', t !== b.dataset.tab));
  });

  // ---------- Inscritos ----------
  function renderStats() {
    const r = D.resumo;
    $('stats').innerHTML = `
      <div class="stat"><small>Inscritos</small><b>${r.total}</b></div>
      <div class="stat g"><small>Pagos</small><b>${r.pagos}</b></div>
      <div class="stat y"><small>Pendentes</small><b>${r.pendentes}</b></div>
      <div class="stat g"><small>Valor confirmado</small><b>${money(r.confirmado)}</b></div>`;
    const pc = Object.entries(r.por_clube).sort((a, b) => b[1] - a[1]);
    $('by-club').innerHTML = pc.length ? pc.map(([c, n]) => `<span>${esc(c)}: <b>${n}</b></span>`).join('') : '';
  }
  function filtered() {
    const q = $('q').value.trim().toLowerCase();
    const qd = q.replace(/\D/g, '');
    return D.inscricoes.filter((i) => (!$('fc').value || i.clube === $('fc').value)
      && (!$('fg').value || i.cargo === $('fg').value)
      && (!$('fs').value || i.status === $('fs').value)
      && (!$('ft').value || i.treinamento === ($('ft').value === 'sim'))
      && (!q || i.nome.toLowerCase().includes(q) || i.codigo.toLowerCase().includes(q) || (qd.length >= 3 && (i.whatsapp.includes(qd)))));
  }
  const classesTxt = (i) => (i.todas_classes ? 'Todas as regulares' : i.classes.length ? i.classes.join(', ') : 'Nenhuma');
  const zap = (d, msg) => `https://wa.me/55${d}${msg ? '?text=' + encodeURIComponent(msg) : ''}`;
  function renderList() {
    const L = filtered();
    $('count').textContent = `${L.length} ${L.length === 1 ? 'inscrição' : 'inscrições'}`;
    $('list').innerHTML = L.length ? L.map((i) => `
      <div class="it ${i.status}" data-id="${i.id}">
        <div class="it-top">
          <div><b>${esc(i.nome)}</b><small>${i.codigo} · ${dt(i.criado_em)}</small></div>
          <select data-status class="st-${i.status}">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${k === i.status ? ' selected' : ''}>${v}</option>`).join('')}</select>
        </div>
        <div class="it-grid">
          <div><span>Idade</span><b>${i.idade} anos${i.nascimento ? ` <small>(${i.nascimento.split('-').reverse().join('/')})</small>` : ''}</b></div>
          <div><span>WhatsApp</span><b><a href="${zap(i.whatsapp)}" target="_blank" rel="noopener">${phone(i.whatsapp)}</a></b></div>
          <div><span>Clube</span><b>${esc(i.clube)}</b></div>
          <div><span>Cargo</span><b>${CARGO[i.cargo]}</b></div>
          <div class="full"><span>Classes</span><b>${esc(classesTxt(i))}</b></div>
          <div><span>Treinamento</span><b>${i.treinamento ? '<span class="tag">Comprou</span>' : 'Não'}</b></div>
          <div><span>Total do Pix</span><b>${money(i.total_centavos)}</b></div>
          <div class="full"><span>Pagamento</span><b class="px px-${i.pix_status || 'nenhum'}">${esc(i.pix)}${i.pix_status === 'aguardando' ? ' · confira no extrato e marque como Pago' : ''}</b></div>
          <div class="full"><span>Mensalidades pagas</span><b>${i.meses_pagos.length ? i.meses_pagos.map((m) => mesTxt(m)).join(', ') : 'Nenhuma ainda'}</b></div>
        </div>
        <div class="it-acts">
          <a class="btn btn-green btn-sm" href="${zap(i.whatsapp, `Olá, ${i.nome.split(' ')[0]}! Aqui é da Fábrica de Líderes. Sua inscrição ${i.codigo} `)}" target="_blank" rel="noopener">WhatsApp</a>
        </div>
      </div>`).join('') : '<p class="empty">Nenhuma inscrição encontrada.</p>';
  }
  ['q', 'fc', 'fg', 'fs', 'ft'].forEach((id) => $(id).addEventListener('input', renderList));
  $('list').addEventListener('change', async (e) => {
    const s = e.target.closest('[data-status]');
    if (!s) return;
    const id = s.closest('[data-id]').dataset.id;
    try { await call(`/admin/inscricao/${id}/status`, { method: 'PUT', body: { status: s.value } }); toast('Status salvo: ' + STATUS[s.value] + '.'); load(); } catch (er) { toast(er.message, true); load(); }
  });

  // Planilha (CSV que abre no Excel e no Google Planilhas).
  function csv(rows, name) {
    const cell = (v) => { const t = String(v ?? ''); return /[";\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const blob = new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  $('export').addEventListener('click', () => {
    const rows = [['Número', 'Data', 'Nome', 'Nascimento', 'Idade', 'WhatsApp', 'Clube', 'Cargo', 'Classes', 'Treinamento', 'Total do Pix (R$)', 'Pagamento', 'Status', 'Mensalidades pagas']];
    for (const i of filtered()) rows.push([i.codigo, dt(i.criado_em), i.nome, (i.nascimento || '').split('-').reverse().join('/'), i.idade, phone(i.whatsapp), i.clube, CARGO[i.cargo], classesTxt(i), i.treinamento ? 'Sim' : 'Não', reais(i.total_centavos), i.pix, STATUS[i.status], i.meses_pagos.map((m) => mesTxt(m)).join(', ')]);
    csv(rows, 'inscritos-fabrica-de-lideres.csv');
  });

  // ---------- Mensalidades ----------
  function menList() {
    const m = $('mm').value;
    return D.inscricoes.filter((i) => i.status !== 'cancelado' && i.primeiro_mes <= m && (!$('mc').value || i.clube === $('mc').value))
      .map((i) => ({ ...i, pagou: i.meses_pagos.includes(m) }))
      .sort((a, b) => a.clube.localeCompare(b.clube) || a.nome.localeCompare(b.nome));
  }
  function renderMen() {
    const m = $('mm').value;
    if (!m) return;
    const all = menList();
    const L = all.filter((i) => !$('mf').value || ($('mf').value === 'pago' ? i.pagou : !i.pagou));
    const pagos = all.filter((i) => i.pagou).length;
    $('mcount').textContent = `${mesTxt(m, true)}: ${pagos} pagaram · ${all.length - pagos} faltam`;
    $('mlist').innerHTML = L.length ? L.map((i) => `
      <div class="mrow" data-id="${i.id}">
        <div class="who"><b>${esc(i.nome)}</b><small>${esc(i.clube)} · ${i.codigo}${i.status === 'pendente' ? ' · inscrição pendente' : ''}</small></div>
        ${i.pagou ? '' : `<a class="cob" href="${zap(i.whatsapp, `Olá, ${i.nome.split(' ')[0]}! Lembrete da Fábrica de Líderes: a mensalidade de ${money(D.config.mensal)} de ${mesTxt(m, true)} vence no dia 10.`)}" target="_blank" rel="noopener">Cobrar</a>`}
        <button class="tg${i.pagou ? ' on' : ''}" data-pay="${i.pagou ? '0' : '1'}">${i.pagou ? 'Pagou' : 'Falta'}</button>
      </div>`).join('') : '<p class="empty">Ninguém nesta lista.</p>';
  }
  ['mm', 'mc', 'mf'].forEach((id) => $(id).addEventListener('input', renderMen));
  $('mlist').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pay]');
    if (!b) return;
    b.disabled = true;
    try { await call('/admin/mensalidade', { method: 'PUT', body: { id: Number(b.closest('[data-id]').dataset.id), mes: $('mm').value, pago: b.dataset.pay === '1' } }); await load(); } catch (er) { toast(er.message, true); b.disabled = false; }
  });
  $('mexport').addEventListener('click', () => {
    const m = $('mm').value;
    const rows = [['Número', 'Nome', 'Clube', 'WhatsApp', `Mensalidade ${mesTxt(m, true)}`]];
    for (const i of menList()) rows.push([i.codigo, i.nome, i.clube, phone(i.whatsapp), i.pagou ? 'Pagou' : 'Falta']);
    csv(rows, `mensalidades-${m}.csv`);
  });

  // ---------- Configurações ----------
  function fillConfig() {
    const c = D.config;
    $('c-pagto').textContent = c.pagamento === 'syncpay'
      ? 'Usa o mesmo Pix do App do DBV, automático: quando o Pix cai, a inscrição fica Paga sozinha.'
      : c.pagamento === 'manual'
        ? 'Usa a chave Pix do App do DBV. Quem paga toca em "Já paguei"; confira no extrato e marque como Pago.'
        : 'O Pix do App do DBV ainda não está configurado. Configure no painel da equipe do App do DBV (Pagamentos).';
    $('c-taxa').value = reais(c.taxa);
    $('c-mensal').value = reais(c.mensal); $('c-treino').value = reais(c.treino); $('c-treinode').value = reais(c.treino_de);
    $('c-prazo').value = c.prazo; $('c-mes').value = c.mes_inicio; $('c-zap').value = phone(c.whatsapp); $('c-grupo').value = c.grupo || '';
    $('c-clubes').value = c.clubes.join('\n');
    $('i-logo').src = c.logo || '../assets/logo.webp';
    $('i-boneco').src = c.boneco || '../assets/boneco.webp';
  }
  $('c-save').addEventListener('click', async () => {
    try {
      await call('/admin/config', { method: 'PUT', body: {
        mensal: $('c-mensal').value, treino: $('c-treino').value, treino_de: $('c-treinode').value, taxa: $('c-taxa').value,
        prazo: $('c-prazo').value, mes_inicio: $('c-mes').value, whatsapp: $('c-zap').value, grupo: $('c-grupo').value,
        clubes: $('c-clubes').value.split('\n'),
      } });
      toast('Configurações salvas.'); load();
    } catch (e) { toast(e.message, true); }
  });
  document.querySelectorAll('[data-img]').forEach((inp) => inp.addEventListener('change', async () => {
    const f = inp.files[0];
    if (!f) return;
    const fd = new FormData(); fd.append('imagem', f);
    try { await call('/admin/imagem/' + inp.dataset.img, { method: 'POST', body: fd }); toast('Imagem trocada.'); load(); } catch (e) { toast(e.message, true); }
    inp.value = '';
  }));
  document.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', async () => {
    try { await call('/admin/imagem/' + b.dataset.reset, { method: 'DELETE' }); toast('Voltou para a original.'); load(); } catch (e) { toast(e.message, true); }
  }));
  $('pw-save').addEventListener('click', async () => {
    try { await call('/admin/senha', { method: 'POST', body: { atual: $('pw-old').value, nova: $('pw-new').value } }); $('pw-old').value = ''; $('pw-new').value = ''; toast('Senha trocada.'); } catch (e) { toast(e.message, true); }
  });

  if (token) load(); else showLogin();
})();
