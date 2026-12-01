// Painel do administrador: login, dashboard, tentativas, detalhe, estatísticas, perguntas, conta,
// reiniciar, PDF (jsPDF + AutoTable guardados no site) e CSV.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }) : '—');
  const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('pt-BR') : '—');
  const dur = (s) => (s == null ? '—' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
  const ord = (n) => `${n}ª`;
  const TOKEN_KEY = 'nr22_admin';
  let token = sessionStorage.getItem(TOKEN_KEY) || '';
  let data = null;
  let questions = [];
  let sortPctDir = 0;
  let detail = null;

  function toast(msg, bad) {
    const t = $('toast');
    t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : '');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3200);
  }
  async function call(fn, args = {}) {
    try { return await rpc(fn, { p_token: token, ...args }); } catch (e) {
      if (e.code === 'nao_autorizado') { logoutLocal(); toast('Sessão encerrada. Entre de novo.', true); }
      throw e;
    }
  }
  function logoutLocal() { token = ''; sessionStorage.removeItem(TOKEN_KEY); $('v-panel').classList.add('hidden'); $('v-login').classList.remove('hidden'); }

  // ---------- Login ----------
  async function login() {
    const err = $('lg-err');
    err.classList.add('hidden');
    try {
      const r = await rpc('admin_login', { p_usuario: $('lg-user').value, p_senha: $('lg-pass').value });
      token = r.token; sessionStorage.setItem(TOKEN_KEY, token);
      $('lg-pass').value = '';
      openPanel();
    } catch (e) {
      const [code, n] = String(e.code).split(':');
      err.textContent = code === 'bloqueado' ? `Muitas senhas erradas. Tente de novo em ${n} minuto(s).`
        : code === 'login_invalido' ? `Usuário ou senha incorretos.${n ? ` Restam ${n} tentativa(s) antes do bloqueio de 5 minutos.` : ''}` : 'Não deu para entrar. Tente de novo.';
      err.classList.remove('hidden');
    }
  }
  $('lg-btn').addEventListener('click', login);
  $('lg-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });

  // ---------- Abas ----------
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('hidden', p.id !== 'p-' + b.dataset.tab));
    if (b.dataset.tab === 'qs') loadQuestions();
  }));

  function statusTag(a) {
    const cls = a.status === 'anulada_cola' ? 'cola' : a.status === 'em_andamento' ? 'run' : a.aprovado ? 'ok' : 'no';
    return `<span class="st ${cls}">${esc(a.status_label)}</span>`;
  }
  const hits = (a) => (a.acertos == null ? '—' : `${a.acertos}/${a.total}`);
  const pct = (a) => (a.porcentagem == null ? '—' : `${a.porcentagem}%`);

  async function load() {
    data = await call('admin_overview');
    $('cfg-warn').classList.toggle('hidden', data.configurado);
    const c = data.cards;
    $('cards').innerHTML = [
      ['Total de alunos', c.alunos, 'navy'], ['Tentativas', c.tentativas, 'navy'], ['Aprovados', c.aprovados, 'teal'], ['Reprovados', c.reprovados, 'red'],
      ['Anulados por cola', c.anulados, 'red'], ['Média geral', `${c.media}%`, ''], ['Maior nota', `${c.maior}%`, 'teal'], ['Menor nota', `${c.menor}%`, ''],
    ].map(([l, v, k]) => `<div class="kpi ${k}"><small>${l}</small><b>${v}</b></div>`).join('');
    $('t-last').innerHTML = `<thead><tr><th>Nome</th><th>Tentativa</th><th>Data/hora</th><th>Acertos</th><th>%</th><th>Status</th></tr></thead><tbody>${
      data.tentativas.slice(0, 8).map((a) => `<tr data-id="${a.id}"><td>${esc(a.nome)}</td><td>${ord(a.numero)} de ${a.vezes}</td><td>${fmtDate(a.inicio)}</td><td>${hits(a)}</td><td>${pct(a)}</td><td>${statusTag(a)}</td></tr>`).join('')
        || '<tr><td colspan="6">Nenhuma tentativa ainda.</td></tr>'}</tbody>`;
    renderAttempts();
    renderStats();
  }

  // ---------- Tentativas ----------
  function filtered() {
    if (!data) return [];
    const q = norm($('f-q').value);
    const st = $('f-st').value;
    const de = $('f-de').value; const ate = $('f-ate').value;
    const day = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    let rows = data.tentativas.filter((a) => {
      if (q && !norm(a.nome).includes(q)) return false;
      const done = a.status === 'finalizada' || a.status === 'tempo_esgotado';
      if (st === 'aprovado' && !(done && a.aprovado)) return false;
      if (st === 'reprovado' && !(done && !a.aprovado)) return false;
      if (['anulada_cola', 'tempo_esgotado', 'em_andamento'].includes(st) && a.status !== st) return false;
      if (de && day(a.inicio) < de) return false;
      if (ate && day(a.inicio) > ate) return false;
      return true;
    });
    const o = sortPctDir ? (sortPctDir > 0 ? 'maior' : 'menor') : $('f-ord').value;
    const p = (a) => (a.porcentagem == null ? -1 : a.porcentagem);
    rows = [...rows].sort(o === 'maior' ? (x, y) => p(y) - p(x) : o === 'menor' ? (x, y) => p(x) - p(y) : o === 'nome' ? (x, y) => x.nome.localeCompare(y.nome, 'pt-BR') : (x, y) => y.inicio.localeCompare(x.inicio));
    return rows;
  }
  function renderAttempts() {
    const rows = filtered();
    $('t-att').innerHTML = `<thead><tr><th>Nome</th><th>Tentativa</th><th>Data/hora</th><th>Duração</th><th>Acertos</th><th class="sortable" id="th-pct">%${sortPctDir > 0 ? ' ▼' : sortPctDir < 0 ? ' ▲' : ''}</th><th>Status</th><th>Motivo da anulação</th></tr></thead><tbody>${
      rows.map((a) => `<tr data-id="${a.id}"><td>${esc(a.nome)}</td><td>${ord(a.numero)} de ${a.vezes}</td><td>${fmtDate(a.inicio)}</td><td>${dur(a.duracao_s)}</td><td>${hits(a)}</td><td>${pct(a)}</td><td>${statusTag(a)}</td><td>${esc(a.motivo || '')}</td></tr>`).join('')
        || '<tr><td colspan="8">Nenhuma tentativa com esses filtros.</td></tr>'}</tbody>`;
    $('th-pct').addEventListener('click', () => { sortPctDir = sortPctDir > 0 ? -1 : 1; renderAttempts(); });
  }
  ['f-q', 'f-st', 'f-de', 'f-ate'].forEach((id) => $(id).addEventListener('input', renderAttempts));
  $('f-ord').addEventListener('change', () => { sortPctDir = 0; renderAttempts(); });
  ['t-att', 't-last'].forEach((id) => $(id).addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) openDetail(tr.dataset.id); }));

  // ---------- Detalhe ----------
  async function openDetail(id) {
    try { detail = await call('admin_attempt_detail', { p_id: id }); } catch { return toast('Não deu para abrir a tentativa.', true); }
    const t = detail.tentativa;
    $('d-body').innerHTML = `<h2>${esc(t.nome)} · ${ord(t.numero)} de ${t.vezes}</h2>
      <div class="dl">
        <div><small>Status</small>${statusTag(t)}</div><div><small>Nota</small><b>${t.porcentagem ?? '—'}${t.porcentagem != null ? '%' : ''}</b></div>
        <div><small>Acertos</small><b>${hits(t)}</b></div><div><small>Início</small>${fmtDate(t.inicio)}</div><div><small>Fim</small>${fmtDate(t.fim)}</div>
        <div><small>Duração</small>${dur(t.duracao_s)}</div>${t.motivo_anulacao ? `<div style="grid-column:1/-1"><small>Motivo da anulação</small><b style="color:var(--red)">${esc(t.motivo_anulacao)}</b></div>` : ''}
      </div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nº</th><th>Enunciado</th><th>Marcada</th><th>Correta</th><th>Resultado</th><th>Horário</th></tr></thead><tbody>${
        detail.questoes.map((q) => `<tr><td>${q.num}</td><td>${esc(q.enunciado)}</td><td>${q.marcada ? `<b>${q.marcada})</b> ${esc(q.marcada_texto)}` : 'Sem resposta'}</td><td><b>${q.correta || '?'})</b> ${esc(q.correta_texto || '')}</td><td>${q.acertou ? '<span class="st ok">✔ Acertou</span>' : '<span class="st no">✘ Errou</span>'}</td><td>${fmtTime(q.horario)}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint">As letras são as do banco de perguntas. Cada aluno viu as alternativas em outra ordem.</p>
      <h3 class="sec" style="font-size:17px">Eventos de cola</h3>
      ${detail.eventos.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Horário</th><th>Tipo</th><th>Detalhe</th></tr></thead><tbody>${detail.eventos.map((ev) => `<tr><td>${fmtDate(ev.horario)}</td><td>${esc(ev.tipo)}</td><td>${esc(ev.detalhe)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hint">Nenhum.</p>'}`;
    $('m-detail').classList.remove('hidden');
  }
  $('d-close').addEventListener('click', () => $('m-detail').classList.add('hidden'));
  $('d-pdf').addEventListener('click', () => detail && pdfIndividual(detail));

  // ---------- Estatísticas ----------
  function renderStats() {
    $('stats').innerHTML = data.estatisticas.map((q, i) => {
      const max = Math.max(1, ...Object.values(q.counts));
      return `<div class="qstat"><h3>${i + 1}. ${esc(q.enunciado)}${q.ativa ? '' : ' <span class="st run">desativada</span>'}</h3>
        <div class="pbar"><i style="width:${q.pct}%"></i></div>
        <p class="hint" style="margin:6px 0 0"><b>${q.pct}% de acerto</b> · ${q.certos} de ${q.total} alunos</p>
        <div class="abars">${['A', 'B', 'C', 'D'].map((l) => `<div class="abar${l === q.correta ? ' right' : ''}"><span>${l}${l === q.correta ? ' ✔' : ''}</span><i style="width:${(q.counts[l] / max) * 100}%"></i><span>${q.counts[l]}</span></div>`).join('')}</div></div>`;
    }).join('') || '<p class="hint">Sem perguntas.</p>';
  }

  // ---------- Perguntas ----------
  async function loadQuestions() {
    try { questions = await call('admin_questions'); } catch { return; }
    $('qs').innerHTML = questions.map((q, i) => qForm(q, i + 1)).join('');
  }
  function qForm(q, n) {
    const v = (k) => esc(q ? q[k] : '');
    return `<div class="qedit${q && !q.ativa ? ' off' : ''}" data-id="${q ? q.id : ''}">
      <div class="qhead"><span>${q ? `Pergunta ${n}` : 'Nova pergunta'}${q && !q.ativa ? ' · desativada' : ''}</span>
        ${q ? `<button class="btn btn-sm ${q.ativa ? 'btn-ghost' : 'btn-teal'}" data-act="toggle">${q.ativa ? 'Desativar' : 'Ativar'}</button>` : ''}</div>
      <textarea data-k="enunciado" placeholder="Enunciado">${v('enunciado')}</textarea>
      ${['a', 'b', 'c', 'd'].map((l) => `<div class="alt"><b>${l.toUpperCase()}</b><input type="text" data-k="alt_${l}" value="${v('alt_' + l)}" placeholder="Alternativa ${l.toUpperCase()}"></div>`).join('')}
      <div class="row"><label><b>Correta:</b> <select data-k="correta"><option value="">—</option>${['A', 'B', 'C', 'D'].map((l) => `<option${q && q.correta === l ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <button class="btn btn-sm btn-yellow" data-act="save">Salvar</button>${q ? '' : '<button class="btn btn-sm btn-ghost" data-act="cancel">Cancelar</button>'}</div>
    </div>`;
  }
  $('q-add').addEventListener('click', () => { $('qs').insertAdjacentHTML('afterbegin', qForm(null)); $('qs').querySelector('textarea').focus(); });
  $('qs').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const box = b.closest('.qedit');
    const id = box.dataset.id ? Number(box.dataset.id) : null;
    if (b.dataset.act === 'cancel') return box.remove();
    if (b.dataset.act === 'toggle') {
      const q = questions.find((x) => x.id === id);
      await call('admin_question_active', { p_id: id, p_ativa: !q.ativa });
      toast(q.ativa ? 'Pergunta desativada' : 'Pergunta ativada');
      loadQuestions(); load();
      return;
    }
    const get = (k) => box.querySelector(`[data-k="${k}"]`).value.trim();
    const f = { e: get('enunciado'), a: get('alt_a'), b: get('alt_b'), c: get('alt_c'), d: get('alt_d'), correta: get('correta') };
    if (!f.e) return toast('Escreva o enunciado.', true);
    if (![f.a, f.b, f.c, f.d].every(Boolean)) return toast('Preencha as 4 alternativas.', true);
    if (!['A', 'B', 'C', 'D'].includes(f.correta)) return toast('Escolha a alternativa correta (A a D).', true);
    const q = questions.find((x) => x.id === id);
    try {
      await call('admin_question_save', { p_id: id, p_enunciado: f.e, p_a: f.a, p_b: f.b, p_c: f.c, p_d: f.d, p_correta: f.correta, p_ativa: q ? q.ativa : true });
      toast('Pergunta salva');
      loadQuestions(); load();
    } catch { toast('Não deu para salvar.', true); }
  });

  // ---------- Conta ----------
  $('pw-btn').addEventListener('click', async () => {
    const m = $('pw-msg');
    const show = (t, ok) => { m.textContent = t; m.style.color = ok ? 'var(--teal-dark)' : ''; m.classList.remove('hidden'); };
    if ($('pw-new').value.length < 6) return show('A nova senha precisa ter pelo menos 6 caracteres.');
    if ($('pw-new').value !== $('pw-rep').value) return show('As duas senhas novas não são iguais.');
    try {
      await call('admin_change_password', { p_atual: $('pw-cur').value, p_nova: $('pw-new').value });
      ['pw-cur', 'pw-new', 'pw-rep'].forEach((id) => { $(id).value = ''; });
      show('Senha alterada.', true);
    } catch (e) { show(e.code === 'senha_atual_errada' ? 'A senha atual está errada.' : 'Não deu para alterar.'); }
  });
  $('a-logout').addEventListener('click', async () => { try { await call('admin_logout'); } catch { /* já saiu */ } logoutLocal(); });

  // ---------- Reiniciar ----------
  $('a-reset').addEventListener('click', () => {
    const n = data ? data.cards.tentativas : 0;
    $('c-text').textContent = `Isso apaga TODAS as ${n} tentativas (notas, respostas e registros de cola) e a contagem começa do zero. As perguntas continuam salvas. Não dá para desfazer.`;
    $('m-confirm').classList.remove('hidden');
  });
  $('c-no').addEventListener('click', () => $('m-confirm').classList.add('hidden'));
  $('c-yes').addEventListener('click', async () => {
    try {
      const r = await call('admin_reset');
      $('m-confirm').classList.add('hidden');
      toast(`${r.apagadas} tentativa(s) apagada(s).`);
      load();
    } catch { toast('Não deu para reiniciar.', true); }
  });
  $('a-refresh').addEventListener('click', () => load().then(() => toast('Atualizado')).catch(() => {}));

  // ---------- CSV ----------
  $('a-csv').addEventListener('click', () => {
    const rows = filtered();
    const head = ['Nome', 'Tentativa', 'Data/hora', 'Duração', 'Acertos', 'Total', '%', 'Status', 'Motivo da anulação'];
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = rows.map((a) => [a.nome, `${a.numero} de ${a.vezes}`, fmtDate(a.inicio), dur(a.duracao_s), a.acertos ?? '', a.total, a.porcentagem ?? '', a.status_label, a.motivo || ''].map(q).join(';'));
    const blob = new Blob(['﻿' + [head.map(q).join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob); link.download = `avaliacao-nr22-${new Date().toISOString().slice(0, 10)}.csv`; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  });

  // ---------- PDF ----------
  const NAVY = [14, 42, 59]; const YEL = [242, 183, 5]; const TEAL = [0, 131, 126];
  function imgData(src) {
    return new Promise((resolve) => {
      const i = new Image();
      i.onload = () => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); resolve({ url: c.toDataURL('image/png'), w: i.naturalWidth, h: i.naturalHeight }); };
      i.onerror = () => resolve(null);
      i.src = src;
    });
  }
  async function header(doc, title) {
    const W = doc.internal.pageSize.getWidth();
    doc.setFillColor(...NAVY); doc.rect(0, 0, W, 30, 'F');
    doc.setFillColor(...YEL); doc.rect(0, 0, 3, 30, 'F');
    // Selo branco com as logos.
    doc.setFillColor(255, 255, 255); doc.roundedRect(8, 6, 58, 18, 2, 2, 'F');
    const [vale, senai] = await Promise.all([imgData('../logos/vale.png'), imgData('../logos/senai.png')]);
    const put = (img, x, label, color) => {
      if (img) { let h = 11; let w = (img.w / img.h) * h; if (w > 23) { w = 23; h = (img.h / img.w) * w; } doc.addImage(img.url, 'PNG', x, 15 - h / 2, w, h); } else { doc.setTextColor(...color); doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(label, x + 2, 17); }
    };
    put(vale, 11, 'VALE', TEAL);
    doc.setDrawColor(217, 213, 203); doc.line(37, 9, 37, 21);
    put(senai, 40, 'SENAI', [29, 79, 145]);
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    doc.text(title, 72, 14, { maxWidth: W - 80 });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(`Gerado em ${new Date().toLocaleString('pt-BR')}`, 72, 23);
    doc.setTextColor(14, 42, 59);
  }
  const tableStyle = { headStyles: { fillColor: NAVY, textColor: 255 }, styles: { fontSize: 8, cellPadding: 1.6 }, alternateRowStyles: { fillColor: [245, 243, 238] }, margin: { left: 10, right: 10 } };
  $('a-pdf').addEventListener('click', async () => {
    if (!data) return;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    await header(doc, 'Relatório – Avaliação Marcação Topográfica e Cristas (NR-22)');
    const c = data.cards;
    doc.autoTable({ ...tableStyle, startY: 36, head: [['Alunos', 'Tentativas', 'Aprovados', 'Reprovados', 'Anulados', 'Média', 'Maior', 'Menor']],
      body: [[c.alunos, c.tentativas, c.aprovados, c.reprovados, c.anulados, `${c.media}%`, `${c.maior}%`, `${c.menor}%`]] });
    doc.autoTable({ ...tableStyle, startY: doc.lastAutoTable.finalY + 6, head: [['Nome', 'Tentativa', 'Data/hora', 'Duração', 'Acertos', '%', 'Status', 'Motivo']],
      body: data.tentativas.map((a) => [a.nome, `${ord(a.numero)} de ${a.vezes}`, fmtDate(a.inicio), dur(a.duracao_s), hits(a), pct(a), a.status_label, a.motivo || '']) });
    doc.autoTable({ ...tableStyle, startY: doc.lastAutoTable.finalY + 6, head: [['Nº', 'Questão', 'Correta', '% de acerto', 'A', 'B', 'C', 'D']],
      body: data.estatisticas.map((q, i) => [i + 1, q.enunciado, q.correta || '—', `${q.pct}% (${q.certos}/${q.total})`, q.counts.A, q.counts.B, q.counts.C, q.counts.D]),
      columnStyles: { 1: { cellWidth: 150 } } });
    doc.save(`relatorio-nr22-${new Date().toISOString().slice(0, 10)}.pdf`);
  });
  async function pdfIndividual(d) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const t = d.tentativa;
    await header(doc, 'Avaliação NR-22 – Resultado individual');
    doc.autoTable({ ...tableStyle, startY: 36, head: [['Nome', 'Tentativa', 'Status', 'Nota', 'Acertos']], body: [[t.nome, `${ord(t.numero)} de ${t.vezes}`, t.status_label, t.porcentagem != null ? `${t.porcentagem}%` : '—', hits(t)]] });
    doc.autoTable({ ...tableStyle, startY: doc.lastAutoTable.finalY + 4, head: [['Início', 'Fim', 'Duração', 'Motivo da anulação']], body: [[fmtDate(t.inicio), fmtDate(t.fim), dur(t.duracao_s), t.motivo_anulacao || '—']] });
    doc.autoTable({ ...tableStyle, startY: doc.lastAutoTable.finalY + 6, head: [['Nº', 'Questão', 'Marcada', 'Correta', 'Resultado', 'Horário']],
      body: d.questoes.map((q) => [q.num, q.enunciado, q.marcada || 'Sem resposta', q.correta || '—', q.acertou ? 'Acertou' : 'Errou', fmtTime(q.horario)]), columnStyles: { 1: { cellWidth: 90 } } });
    doc.autoTable({ ...tableStyle, startY: doc.lastAutoTable.finalY + 6, head: [['Eventos de cola: horário', 'Tipo', 'Detalhe']],
      body: d.eventos.length ? d.eventos.map((ev) => [fmtDate(ev.horario), ev.tipo, ev.detalhe]) : [['Nenhum', '', '']] });
    doc.setFontSize(8); doc.text('As letras são as do banco de perguntas. Cada aluno viu as alternativas em outra ordem.', 10, doc.lastAutoTable.finalY + 6);
    doc.save(`nr22-${norm(t.nome).replace(/\s+/g, '-')}-${t.numero}.pdf`);
  }

  // ---------- Começo ----------
  function openPanel() {
    $('v-login').classList.add('hidden');
    $('v-panel').classList.remove('hidden');
    load().catch(() => {});
  }
  if (token) openPanel(); else $('v-login').classList.remove('hidden');
})();
