// Prova do aluno: início, prova (tempo do servidor, respostas salvas na hora, anti-cola) e resultado.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const SCREENS = ['s-loading', 's-start', 's-exam', 's-result', 's-annul'];
  const show = (id) => SCREENS.forEach((s) => $(s).classList.toggle('hidden', s !== id));

  // ---------- Aparelho e tentativa (localStorage + cookie) ----------
  const getCookie = (k) => (document.cookie.split('; ').find((c) => c.startsWith(k + '=')) || '').split('=').slice(1).join('=');
  const setCookie = (k, v, days) => { document.cookie = `${k}=${encodeURIComponent(v)}; max-age=${days * 86400}; path=/; SameSite=Lax`; };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* sem armazenamento */ } },
  };
  function deviceId() {
    let d = store.get('nr22_device') || decodeURIComponent(getCookie('nr22_device') || '');
    if (!d) d = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
    store.set('nr22_device', d); setCookie('nr22_device', d, 400);
    return d;
  }
  const DEVICE = deviceId();
  function savedAttempt() {
    try { return JSON.parse(store.get('nr22_attempt') || decodeURIComponent(getCookie('nr22_attempt') || '') || 'null'); } catch { return null; }
  }
  const saveAttempt = (a) => { const v = JSON.stringify(a); store.set('nr22_attempt', v); setCookie('nr22_attempt', v, 400); };
  const clearAttempt = () => { store.del('nr22_attempt'); setCookie('nr22_attempt', '', 0); };

  // ---------- Início ----------
  const NAME_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ' -]+$/;
  function nameError(raw) {
    const n = raw.trim().replace(/\s+/g, ' ');
    if (!n) return 'Escreva o seu nome completo.';
    if (/\d/.test(n)) return 'O nome não pode ter números.';
    if (!NAME_RE.test(n)) return 'Use só letras, espaço, hífen e apóstrofo.';
    const parts = n.split(' ');
    if (parts.length < 2) return 'Escreva o nome e o sobrenome.';
    if (parts[0].replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '').length < 2) return 'O primeiro nome precisa ter pelo menos 2 letras.';
    return '';
  }
  let configured = false;
  function refreshStart() {
    $('btn-start').disabled = !configured || !$('aceito').checked;
  }
  $('aceito').addEventListener('change', refreshStart);
  $('nome').addEventListener('input', () => { $('nome-err').classList.add('hidden'); $('nome').classList.remove('bad'); });

  function goStart(name = '') {
    $('nome').value = name;
    $('aceito').checked = false;
    $('start-err').classList.add('hidden');
    refreshStart();
    show('s-start');
    window.scrollTo(0, 0);
  }

  // ---------- Prova ----------
  let A = null; // { id, token, nome, numero, questoes, cur, answers: {qid: letra}, offset, prazo }
  let tick = null; let pinger = null; let armed = false; let ending = false; let fsOn = false;
  const pending = new Map(); // respostas que ainda não chegaram no servidor

  function fmt(ms) { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
  const serverNow = () => Date.now() + (A ? A.offset : 0);
  function syncClock(r) { if (r && r.agora) { A.offset = Date.parse(r.agora) - Date.now(); A.prazo = Date.parse(r.prazo); } }

  function render() {
    const q = A.questoes[A.cur];
    const n = A.questoes.length;
    $('bar-q').textContent = `Questão ${A.cur + 1} de ${n}`;
    $('bar-p').style.width = `${((A.cur + 1) / n) * 100}%`;
    $('q-num').textContent = `Questão ${A.cur + 1}`;
    $('q-text').textContent = q.enunciado;
    const box = $('q-opts');
    box.innerHTML = '';
    q.opcoes.forEach((o) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'opt' + (A.answers[q.qid] === o.letra ? ' on' : '');
      b.innerHTML = '<span class="l"></span><span class="t"></span>';
      b.querySelector('.l').textContent = o.letra;
      b.querySelector('.t').textContent = o.texto;
      b.addEventListener('click', () => answer(q.qid, o.letra));
      box.appendChild(b);
    });
    $('btn-prev').disabled = A.cur === 0;
    const last = A.cur === n - 1;
    $('btn-next').classList.toggle('hidden', last);
    $('btn-finish').classList.toggle('hidden', !last);
    const dots = $('dots');
    dots.innerHTML = '';
    A.questoes.forEach((qq, i) => {
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'dot' + (A.answers[qq.qid] ? ' done' : '') + (i === A.cur ? ' cur' : '');
      d.textContent = i + 1;
      d.setAttribute('aria-label', `Ir para a questão ${i + 1}`);
      d.addEventListener('click', () => { A.cur = i; render(); });
      dots.appendChild(d);
    });
  }
  const setSave = (t) => { $('save').textContent = t; };

  async function sendAnswer(qid, letra) {
    try {
      const r = await rpc('quiz_answer', { p_attempt: A.id, p_token: A.token, p_qid: qid, p_letra: letra });
      if (r.encerrada) return finishWith(r.resultado);
      if (pending.get(qid) === letra) pending.delete(qid);
      syncClock(r);
      setSave(pending.size ? 'Salvando…' : 'Resposta salva ✓');
    } catch (e) {
      if (e.status === 403) return finishWith(null);
      setSave('Sem internet: vamos tentar de novo…');
    }
  }
  function answer(qid, letra) {
    if (ending) return;
    A.answers[qid] = letra;
    pending.set(qid, letra);
    setSave('Salvando…');
    render();
    sendAnswer(qid, letra);
  }
  async function flushPending() {
    for (const [qid, letra] of [...pending]) await sendAnswer(qid, letra);
  }

  function updateTimer() {
    const left = A.prazo - serverNow();
    const t = $('timer');
    t.textContent = fmt(left);
    t.classList.toggle('last', left <= 60e3 && left > 30e3);
    t.classList.toggle('end', left <= 30e3);
    if (left <= 0 && !ending) finish(true);
  }

  async function ping() {
    if (!A || ending) return;
    try {
      const r = await rpc('quiz_ping', { p_attempt: A.id, p_token: A.token });
      if (r && r.encerrada) return finishWith(r.resultado);
      syncClock(r);
      if (pending.size) flushPending();
    } catch (e) { if (e.status === 403) finishWith(null); }
  }

  function stopExam() {
    clearInterval(tick); clearInterval(pinger);
    armed = false;
    document.body.classList.remove('exam', 'blurred');
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen || (() => {})).call(document);
    }
  }
  function finishWith(result) {
    ending = true;
    stopExam();
    $('modal').classList.add('hidden');
    if (result) showResult(result);
    else checkSaved();
  }

  async function finish(byTime) {
    if (ending) return;
    ending = true;
    $('modal').classList.add('hidden');
    try { await flushPending(); } catch { /* segue */ }
    try {
      const r = await rpc('quiz_finish', { p_attempt: A.id, p_token: A.token, p_tempo: !!byTime });
      finishWith(r);
    } catch { finishWith(null); }
  }

  // ---------- Anti-cola ----------
  function cheat(tipo, motivo) {
    if (!armed || ending || !A) return;
    ending = true;
    const body = { p_attempt: A.id, p_token: A.token, p_tipo: tipo, p_motivo: motivo };
    rpc('quiz_cheat', body, { keepalive: true }).then(finishWith).catch(() => finishWith({ status: 'anulada_cola', motivo, nome: A.nome, numero: A.numero }));
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) cheat('aba', 'Troca de aba, de aplicativo ou minimização detectada'); });
  window.addEventListener('blur', () => {
    if (!armed) return;
    document.body.classList.add('blurred');
    cheat('janela', 'Saída da página detectada');
  });
  window.addEventListener('focus', () => document.body.classList.remove('blurred'));
  const onFs = () => {
    const el = document.fullscreenElement || document.webkitFullscreenElement;
    if (el) fsOn = true;
    else if (fsOn) cheat('tela_cheia', 'Saída da tela cheia detectada');
  };
  document.addEventListener('fullscreenchange', onFs);
  document.addEventListener('webkitfullscreenchange', onFs);
  function onKey(e) {
    if (!document.body.classList.contains('exam')) return;
    const k = (e.key || '').toLowerCase();
    if (k === 'printscreen') {
      try { navigator.clipboard && navigator.clipboard.writeText(' '); } catch { /* sem permissão */ }
      e.preventDefault(); cheat('print', 'Tentativa de captura de tela (Print Screen)'); return;
    }
    if (e.metaKey && e.shiftKey && ['s', '3', '4', '5'].includes(k)) { e.preventDefault(); cheat('atalho_print', 'Atalho de captura de tela detectado'); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'p') { e.preventDefault(); cheat('imprimir', 'Tentativa de imprimir a página'); return; }
    // Ferramentas do navegador e código-fonte: só bloqueia.
    if (k === 'f12' || ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c'].includes(k)) || ((e.ctrlKey || e.metaKey) && ['u', 's'].includes(k))) e.preventDefault();
  }
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('keyup', (e) => { if ((e.key || '').toLowerCase() === 'printscreen') onKey(e); }, true);
  const block = (e) => { if (document.body.classList.contains('exam')) e.preventDefault(); };
  ['contextmenu', 'copy', 'paste', 'cut', 'dragstart', 'drop', 'selectstart'].forEach((ev) => document.addEventListener(ev, block, true));
  const onLeave = () => {
    if (!armed || ending || !A) return;
    ending = true;
    rpc('quiz_cheat', { p_attempt: A.id, p_token: A.token, p_tipo: 'fechou', p_motivo: 'Página fechada ou recarregada durante a prova' }, { keepalive: true }).catch(() => {});
  };
  window.addEventListener('pagehide', onLeave);
  window.addEventListener('beforeunload', onLeave);

  // ---------- Começar ----------
  $('btn-start').addEventListener('click', async () => {
    const err = nameError($('nome').value);
    if (err) { $('nome-err').textContent = err; $('nome-err').classList.remove('hidden'); $('nome').classList.add('bad'); $('nome').focus(); return; }
    // Tela cheia direto no clique (no iPhone não existe: a prova segue sem ela).
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) { try { const p = req.call(el); if (p && p.catch) p.catch(() => {}); } catch { /* sem tela cheia */ } }
    $('btn-start').disabled = true;
    try {
      const r = await rpc('quiz_start', { p_nome: $('nome').value, p_device: DEVICE });
      A = { id: r.id, token: r.token, nome: r.nome, numero: r.numero, questoes: r.questoes, cur: 0, answers: {}, offset: 0, prazo: 0 };
      syncClock(r);
      saveAttempt({ id: r.id, token: r.token, nome: r.nome });
      ending = false; pending.clear();
      document.body.classList.add('exam');
      show('s-exam');
      setSave('');
      render();
      updateTimer();
      tick = setInterval(updateTimer, 250);
      pinger = setInterval(ping, 5000);
      // O anti-cola liga 1,2 s depois (a entrada na tela cheia não conta).
      setTimeout(() => { armed = true; }, 1200);
    } catch (e) {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      const msg = { nome_invalido: 'Nome inválido. Use nome e sobrenome, sem números.', nao_configurado: 'O sistema ainda não foi configurado. Avise o professor.' }[e.code] || 'Não deu para iniciar. Confira a internet e tente de novo.';
      $('start-err').textContent = msg; $('start-err').classList.remove('hidden');
      refreshStart();
    }
  });
  $('btn-prev').addEventListener('click', () => { if (A.cur > 0) { A.cur--; render(); } });
  $('btn-next').addEventListener('click', () => { if (A.cur < A.questoes.length - 1) { A.cur++; render(); } });
  $('btn-finish').addEventListener('click', () => {
    const blank = A.questoes.filter((q) => !A.answers[q.qid]).length;
    $('m-text').textContent = blank
      ? `Você ainda tem ${blank} ${blank === 1 ? 'questão sem resposta' : 'questões sem resposta'}. Elas contam como erro. Quer finalizar mesmo assim?`
      : 'Todas as questões estão respondidas. Depois de finalizar não dá para mudar as respostas.';
    $('modal').classList.remove('hidden');
  });
  $('m-no').addEventListener('click', () => $('modal').classList.add('hidden'));
  $('m-yes').addEventListener('click', () => finish(false));

  // ---------- Resultado ----------
  const nth = (n) => (n > 1 ? ` · ${n}ª tentativa` : '');
  function showResult(r) {
    window.scrollTo(0, 0);
    if (r.status === 'anulada_cola') {
      $('an-why').textContent = r.motivo || 'Cola detectada';
      $('an-name').textContent = (r.nome || '') + nth(r.numero);
      show('s-annul');
      return;
    }
    $('res-name').textContent = r.nome + nth(r.numero);
    $('res-pct').textContent = `${r.porcentagem}%`;
    $('res-hits').textContent = `${r.acertos} de ${r.total} acertos`;
    const seal = $('res-seal');
    seal.textContent = r.aprovado ? 'APROVADO' : 'REPROVADO';
    seal.className = 'seal ' + (r.aprovado ? 'ok' : 'no');
    $('res-note').classList.toggle('hidden', r.status !== 'tempo_esgotado');
    const list = $('res-list');
    list.innerHTML = '';
    (r.questoes || []).forEach((q) => {
      const d = document.createElement('div');
      d.className = 'rq' + (q.acertou ? '' : ' wrong');
      const tag = document.createElement('div');
      tag.className = 'rq-tag ' + (q.acertou ? 'ok' : 'no');
      tag.textContent = `${q.acertou ? '✔ Acertou' : '✘ Errou'} · Questão ${q.num}`;
      const p = (cls, label, text) => { const e = document.createElement('p'); if (cls) e.className = cls; if (label) { const s = document.createElement('small'); s.textContent = label + ' '; e.appendChild(s); } e.appendChild(document.createTextNode(text)); return e; };
      d.append(tag, p('q', '', q.enunciado),
        p('', 'Sua resposta:', q.sua ? `${q.sua.letra}) ${q.sua.texto}` : 'Sem resposta'),
        p('', 'Resposta correta:', `${q.correta.letra}) ${q.correta.texto}`));
      list.appendChild(d);
    });
    show('s-result');
  }
  document.querySelectorAll('.js-again').forEach((b) => b.addEventListener('click', () => {
    const name = (savedAttempt() || {}).nome || (A && A.nome) || '';
    clearAttempt();
    A = null;
    goStart(name);
  }));

  // ---------- Abrir o site ----------
  async function checkSaved() {
    const s = savedAttempt();
    // Sem tentativa guardada neste aparelho (ou depois de "Fazer de novo"): começa do início.
    if (!s || !s.id) return goStart('');
    try {
      const r = await rpc('quiz_lookup', { p_device: DEVICE, p_attempt: s && s.id, p_token: s && s.token });
      if (r) { if (!s || s.id !== r.id) saveAttempt({ id: r.id, token: (s && s.token) || '', nome: r.nome }); return showResult(r); }
    } catch { /* sem tentativa */ }
    goStart(s ? s.nome : '');
  }
  (async function boot() {
    try {
      const info = await rpc('quiz_info');
      configured = !!info.configurado && info.total > 0;
      $('r-total').textContent = info.total;
      $('r-dur').textContent = info.duracao;
      $('r-min').textContent = info.minimo;
      $('not-configured').classList.toggle('hidden', configured);
    } catch { configured = false; $('not-configured').classList.remove('hidden'); }
    await checkSaved();
  })();
})();
