// Inscrição da Fábrica de Líderes: tela inicial, 4 etapas e tela final.
(function () {
  const API = '/api/fabrica';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (c) => 'R$ ' + (c / 100).toFixed(2).replace('.', ',');
  const digits = (s) => String(s || '').replace(/\D/g, '');
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* sem armazenamento */ } },
  };
  async function api(path, opts = {}) {
    const r = await fetch(API + path, opts);
    const d = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error((d && d.error) || 'Não deu certo. Confira a internet e tente de novo.'); e.status = r.status; throw e; }
    return d;
  }
  function toast(msg, bad) {
    const t = $('toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : '');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3800);
  }

  let info = null;
  // Respostas (o rascunho fica no aparelho até finalizar).
  const F = Object.assign({ nome: '', nasc: '', whatsapp: '',
    clube: '', cargo: '', todas_classes: '', classes: [], treinamento: '' }, store.get('fl_rascunho') || {});
  F.treinamento = ''; // a oferta nunca vem marcada sozinha
  let insc = store.get('fl_insc'); // inscrição criada, esperando o Pix: { token, ...situação }
  const save = () => store.set('fl_rascunho', { ...F, treinamento: '' });

  // ---------- Navegação ----------
  const TITLES = { 1: 'Seus dados', 2: 'No clube', 3: 'Oferta opcional', 4: 'Resumo', pay: 'Pagamento' };
  let cur = 'home';
  function show(view, { push = true, back = false } = {}) {
    if (view === 4 && !F.treinamento) view = 3;
    document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
    if (view === 'pay' && !insc) view = 4;
    const el = $(view === 'home' ? 'v-home' : view === 'done' ? 'v-done' : 'v-' + view);
    el.classList.remove('hidden', 'enter', 'enter-back');
    void el.offsetWidth;
    el.classList.add(back ? 'enter-back' : 'enter');
    const step = typeof view === 'number' || view === 'pay';
    $('bar').classList.toggle('hidden', !step);
    if (step) {
      const n = view === 'pay' ? 4 : view;
      $('bar-title').textContent = TITLES[view];
      $('bar-step').textContent = `Etapa ${n} de 4`;
      $('prog').style.width = (view === 'pay' ? 100 : (n - 0.5) / 4 * 100) + '%';
    }
    if (view === 4) renderSummary();
    if (view === 'pay') renderPay(); else stopPoll();
    if (push) history.pushState({ v: view }, '');
    cur = view;
    window.scrollTo(0, 0);
  }
  window.addEventListener('popstate', (e) => {
    const v = e.state?.v ?? 'home';
    if (cur === 'done' && v !== 'home') { history.pushState({ v: 'done' }, ''); return; }
    const ord = (x) => (typeof x === 'number' ? x : x === 'pay' ? 5 : x === 'home' ? 0 : 9);
    const back = ord(v) < ord(cur);
    show(v, { push: false, back });
  });
  $('back').addEventListener('click', () => history.back());

  // ---------- Máscaras ----------
  function maskPhone(v) {
    let d = digits(v);
    if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
    d = d.slice(0, 11);
    if (d.length <= 2) return d ? `(${d}` : '';
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }
  const phoneOk = (v) => /^[1-9]{2}9?\d{8}$/.test(digits(v));
  const nameOk = (n) => { const t = n.trim().replace(/\s+/g, ' '); return !/\d/.test(t) && t.split(' ').filter((p) => /\p{L}{2,}/u.test(p)).length >= 2; };

  function setErr(id, msg) {
    const box = $('f-' + id);
    if (!box) return;
    box.classList.toggle('bad', !!msg);
    const em = box.querySelector(':scope > em');
    if (em) em.textContent = msg || '';
  }
  const firstBad = () => { const b = document.querySelector('.view:not(.hidden) .bad'); if (b) b.scrollIntoView({ behavior: 'smooth', block: 'center' }); };

  // ---------- Etapa 1 ----------
  const ids1 = ['nome', 'nasc', 'whatsapp'];
  for (const id of ids1) {
    const el = $(id);
    el.value = F[id] || '';
    el.addEventListener('input', () => {
      if (id === 'nasc') el.value = maskDate(el.value);
      if (id === 'whatsapp') el.value = maskPhone(el.value);
      F[id] = el.value; save(); setErr(id, '');
      if (id === 'nasc') showAge();
      if (id === 'whatsapp') $('dup').classList.add('hidden');
    });
  }
  const MIN = () => info?.idade_min || 16;
  function maskDate(v) {
    const d = digits(v).slice(0, 8);
    return d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
  }
  /** 'dd/mm/aaaa' -> 'aaaa-mm-dd' (ou '' se a data não existe). */
  function isoDate(v) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v || '');
    if (!m) return '';
    const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const t = new Date(Date.UTC(y, mo - 1, d));
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || y < 1920) return '';
    return `${m[3]}-${m[2]}-${m[1]}`;
  }
  /** Idade completa hoje, no horário de Belém. */
  function ageOf(v) {
    const iso = isoDate(v);
    if (!iso) return null;
    const [y, mo, d] = iso.split('-').map(Number);
    const h = new Date(Date.now() - 3 * 3600e3);
    const [hy, hm, hd] = [h.getUTCFullYear(), h.getUTCMonth() + 1, h.getUTCDate()];
    const a = hy - y - (hm < mo || (hm === mo && hd < d) ? 1 : 0);
    return a >= 0 && a <= 100 ? a : null;
  }
  function showAge() { const a = ageOf(F.nasc); $('age').textContent = a != null ? `${a} ${a === 1 ? 'ano' : 'anos'}` : ''; }
  showAge();

  $('next1').addEventListener('click', async () => {
    const err = {};
    if (!nameOk(F.nome)) err.nome = 'Escreva nome e sobrenome.';
    const idade = ageOf(F.nasc);
    if (!F.nasc) err.nasc = 'Escreva a data.';
    else if (idade == null) err.nasc = 'Confira a data (dd/mm/aaaa).';
    else if (idade < MIN()) err.nasc = `Só a partir de ${MIN()} anos.`;
    if (!phoneOk(F.whatsapp)) err.whatsapp = 'Escreva o DDD e o número.';
    ['nome', 'nasc', 'whatsapp'].forEach((k) => setErr(k, err[k]));
    if (Object.keys(err).length) return firstBad();
    const btn = $('next1'); btn.disabled = true;
    try {
      const r = await api('/whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ whatsapp: F.whatsapp }) });
      if (r.existe) {
        $('dup').innerHTML = `Este WhatsApp já tem uma inscrição. Se precisar mudar algo, <a href="${zapLink('Olá! Já fiz minha inscrição na Fábrica de Líderes e preciso de ajuda.')}" target="_blank" rel="noopener">fale com a gente no WhatsApp</a>.`;
        $('dup').classList.remove('hidden');
        $('dup').scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    } catch { /* sem internet agora: o servidor confere de novo no fim */ } finally { btn.disabled = false; }
    show(2);
  });

  // ---------- Etapa 2 ----------
  const CLS_COLOR = { Amigo: '#2d6fd6', Companheiro: '#d63a2d', Pesquisador: '#2f9a4f', Pioneiro: '#9aa3ab', Excursionista: '#8a2846', Guia: '#f2c230' };
  function renderStep2() {
    $('clubes').innerHTML = info.clubes.map((c) => `<button type="button" class="chip${F.clube === c ? ' on' : ''}" data-clube="${esc(c)}">${esc(c)}</button>`).join('');
    document.querySelectorAll('[data-cargo]').forEach((b) => b.classList.toggle('on', b.dataset.cargo === F.cargo));
    document.querySelectorAll('[data-todas]').forEach((b) => b.classList.toggle('on', b.dataset.todas === F.todas_classes));
    $('classes-box').classList.toggle('hidden', F.todas_classes !== 'nao');
    $('classes').innerHTML = info.classes.map((c) => `<button type="button" class="cl${F.classes.includes(c) ? ' on' : ''}" data-cl="${esc(c)}"><i style="background:${CLS_COLOR[c] || '#999'}"></i>${esc(c)}</button>`).join('');
  }
  $('v-2').addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.clube) { F.clube = t.dataset.clube; setErr('clube', ''); }
    else if (t.dataset.cargo) { F.cargo = t.dataset.cargo; setErr('cargo', ''); }
    else if (t.dataset.todas) { F.todas_classes = t.dataset.todas; setErr('todas', ''); }
    else if (t.dataset.cl) { const c = t.dataset.cl; F.classes = F.classes.includes(c) ? F.classes.filter((x) => x !== c) : [...F.classes, c]; }
    else return;
    save(); renderStep2();
  });
  $('next2').addEventListener('click', () => {
    const err = {};
    if (!F.clube) err.clube = 'Escolha o seu clube.';
    if (!F.cargo) err.cargo = 'Escolha Liderança ou Conselheiro.';
    if (!F.todas_classes) err.todas = 'Responda Sim ou Não.';
    ['clube', 'cargo', 'todas'].forEach((k) => setErr(k, err[k]));
    if (Object.keys(err).length) return firstBad();
    show(3);
  });

  // ---------- Etapa 3 ----------
  document.querySelectorAll('[data-treino]').forEach((b) => b.addEventListener('click', () => { F.treinamento = b.dataset.treino; show(4); }));

  // ---------- Etapa 4 ----------
  const CARGO = { lideranca: 'Liderança', conselheiro: 'Conselheiro' };
  const row = (k, v) => `<div class="sum-row"><span>${k}</span><b>${esc(v)}</b></div>`;
  function renderSummary() {
    const classes = F.todas_classes === 'sim' ? 'Todas as regulares' : (F.classes.length ? F.classes.join(', ') : 'Nenhuma ainda');
    $('sum').innerHTML = `
      <div class="sum-sec"><div class="sum-head"><b>Seus dados</b><button class="edit" data-edit="1">Editar</button></div>
        ${row('Nome', F.nome.trim())}${row('Nascimento', `${F.nasc} (${ageOf(F.nasc)} anos)`)}${row('WhatsApp', F.whatsapp)}</div>
      <div class="sum-sec"><div class="sum-head"><b>No clube</b><button class="edit" data-edit="2">Editar</button></div>
        ${row('Clube', F.clube)}${row('Cargo', CARGO[F.cargo])}${row('Classes', classes)}</div>
      <div class="sum-sec"><div class="sum-head"><b>Oferta</b><button class="edit" data-edit="3">Editar</button></div>
        ${row('Treinamento', F.treinamento === 'sim' ? 'Adicionado' : 'Não quis')}</div>`;
    const total = info.mensal + (F.treinamento === 'sim' ? info.treino : 0) + info.taxa;
    $('vals').innerHTML = `
      <div class="v"><span>Fábrica de Líderes<small>1ª mensalidade</small></span><span>${money(info.mensal)}</span></div>
      ${F.treinamento === 'sim' ? `<div class="v"><span>Treinamento de Diretoria Básica</span><span>${money(info.treino)}</span></div>` : ''}
      ${info.taxa ? `<div class="v mini"><span>Taxa de pagamento e impostos</span><span>${money(info.taxa)}</span></div>` : ''}
      <div class="tot"><span>Total</span><b>${money(total)}</b></div>`;
    $('send-err').classList.add('hidden');
  }
  $('sum').addEventListener('click', (e) => { const b = e.target.closest('[data-edit]'); if (b) show(Number(b.dataset.edit)); });
  const syncFin = () => $('finish').classList.toggle('hidden', !$('consentimento').checked);
  $('consentimento').addEventListener('change', () => { setErr('consentimento', ''); syncFin(); });
  syncFin();

  const fin = $('finish');
  const finTxt = (t) => { fin.querySelector('span').textContent = t; };
  fin.addEventListener('click', async () => {
    $('send-err').classList.add('hidden');
    if (!$('consentimento').checked) { setErr('consentimento', 'Marque para concordar.'); return firstBad(); }
    const body = { nome: F.nome, nascimento: isoDate(F.nasc), whatsapp: F.whatsapp, clube: F.clube, cargo: F.cargo, todas_classes: F.todas_classes,
      classes: F.todas_classes === 'nao' ? F.classes : [], treinamento: F.treinamento, consentimento: true };
    fin.disabled = true; finTxt('Gerando o Pix...');
    try {
      const d = await api('/inscricao', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      insc = d; store.set('fl_insc', insc);
      show('pay');
    } catch (e) {
      $('send-err').textContent = e.message;
      $('send-err').classList.remove('hidden');
      $('send-err').scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (e.status === 403) setTimeout(() => location.reload(), 2500);
    } finally { fin.disabled = false; finTxt('Gerar Pix e finalizar'); }
  });

  // ---------- Pagamento ----------
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {
      const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
      t.remove(); return ok;
    }
  }
  function renderPay() {
    const p = insc.pagamento || {};
    $('p-total').textContent = money(insc.total);
    $('qr').innerHTML = p.qr ? `<img src="${p.qr}" alt="QR Code do Pix">` : '<span class="hint center">Não deu para gerar o QR Code. Use o copia e cola.</span>';
    $('p-recv').classList.toggle('hidden', !p.receiver);
    $('p-name').textContent = p.receiver || '';
    $('p-auto').classList.toggle('hidden', !p.auto);
    $('p-manual').classList.toggle('hidden', !!p.auto);
    startPoll();
  }
  $('copy-code').addEventListener('click', async () => {
    const code = insc?.pagamento?.pix;
    const b = $('copy-code'); const s = b.querySelector('span');
    if (code && await copy(code)) {
      s.textContent = 'Código copiado!'; b.classList.add('ok');
      clearTimeout(b.t); b.t = setTimeout(() => { s.textContent = 'Copiar Pix copia e cola'; b.classList.remove('ok'); }, 2400);
    } else toast('Não deu para copiar. Tente ler o QR Code.', true);
  });
  // Confere o pagamento a cada 4 s enquanto a tela do Pix está aberta.
  let poll = null;
  function stopPoll() { clearInterval(poll); poll = null; }
  function startPoll() {
    stopPoll();
    const tick = async () => {
      if (document.hidden || !insc) return;
      try {
        const d = await api('/inscricao/' + encodeURIComponent(insc.token));
        insc = { ...insc, ...d }; store.set('fl_insc', insc);
        if (d.status === 'pago') finish(true);
        else if (d.status === 'cancelado') { forget(); toast('Esta inscrição foi cancelada. Fale com a gente no WhatsApp.', true); show(4, { push: false }); }
      } catch (e) { if (e.status === 404) { forget(); show(4, { push: false }); } }
    };
    poll = setInterval(tick, 4000);
    tick();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && cur === 'pay') startPoll(); });
  $('paguei').addEventListener('click', async () => {
    const b = $('paguei'); b.disabled = true;
    try {
      await api('/inscricao/' + encodeURIComponent(insc.token) + '/paguei', { method: 'POST' });
      finish(false);
    } catch (e) { toast(e.message, true); } finally { b.disabled = false; }
  });
  const forget = () => { insc = null; store.del('fl_insc'); };
  function finish(pago) {
    stopPoll();
    const feita = { codigo: insc.codigo, nome: F.nome.trim(), mensal: insc.mensal, proximo: insc.proximo, pago, grupo: insc.grupo || null };
    forget();
    store.del('fl_rascunho');
    store.set('fl_feita', feita);
    done(feita);
    history.replaceState({ v: 'done' }, '');
  }

  // ---------- Final ----------
  const zapLink = (msg) => `https://wa.me/55${digits(info?.whatsapp)}?text=${encodeURIComponent(msg)}`;
  function done({ nome, mensal, proximo, pago, grupo }) {
    $('d-title').textContent = pago ? 'Parabéns!' : 'Inscrição recebida!';
    $('d-msg').textContent = pago ? 'Pagamento aprovado. Sua inscrição na Fábrica de Líderes está confirmada. Agora entre no grupo do WhatsApp.' : 'Vamos conferir seu pagamento e confirmar pelo WhatsApp.';
    $('d-grupo').classList.toggle('hidden', !(pago && grupo));
    if (grupo) $('d-grupo').href = grupo;
    $('d-mensal').textContent = money(mensal || info.mensal);
    $('d-venc').textContent = proximo || '';
    $('d-venc').parentElement.parentElement.classList.toggle('hidden', !proximo);
    $('d-zap').href = zapLink(`Olá! Fiz minha inscrição na Fábrica de Líderes. ${nome ? `Meu nome é ${nome}.` : ''}`);
    show('done', { push: false });
  }
  $('again').addEventListener('click', () => {
    store.del('fl_feita');
    Object.assign(F, { nome: '', nasc: '', whatsapp: '', clube: '', cargo: '', todas_classes: '', classes: [], treinamento: '' });
    ids1.forEach((id) => { $(id).value = ''; });
    $('consentimento').checked = false; syncFin(); showAge();
    renderStep2();
    history.replaceState({ v: 'home' }, '');
    show('home', { push: false, back: true });
  });

  $('start').addEventListener('click', () => show(1));

  // ---------- Início ----------
  function dataLonga(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const M = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
    return `${d} de ${M[m - 1]} de ${y}`;
  }
  async function init() {
    try { info = await api('/info'); } catch (e) {
      $('v-load').innerHTML = `<p class="loading">${esc(e.message)}</p>`; return;
    }
    if (info.logo) { $('logo').src = info.logo; document.querySelector('.bar-logo').src = info.logo; }
    if (info.boneco) $('boneco').src = info.boneco;
    const [reais, cent] = (info.mensal / 100).toFixed(2).split('.');
    $('h-price').textContent = reais; $('h-cents').textContent = ',' + cent;
    $('h-until').querySelector('b').textContent = dataLonga(info.prazo);
    $('o-de').textContent = money(info.treino_de); $('o-por').textContent = money(info.treino);
    const pct = info.treino_de > info.treino ? Math.round((1 - info.treino / info.treino_de) * 100) : 0;
    document.querySelector('.off-badge').textContent = pct ? `${pct}% OFF` : 'Oferta';
    if (!info.treino_de || info.treino_de <= info.treino) $('o-de').parentElement.querySelector('span').classList.add('hidden'), $('o-de').classList.add('hidden');
    if (!info.aberto) {
      $('h-title').innerHTML = 'Inscrições<br>encerradas';
      $('h-closed').classList.remove('hidden'); $('h-cta').classList.add('hidden'); $('h-until').classList.add('hidden');
      document.querySelector('.cta-space').style.height = '20px';
    }
    renderStep2();
    $('v-load').classList.add('hidden');
    history.replaceState({ v: 'home' }, '');
    const feita = store.get('fl_feita');
    if (feita?.codigo) done(feita);
    else if (insc?.token) { F.treinamento = insc.treinamento ? 'sim' : 'nao'; show('pay', { push: false }); }
    else show('home', { push: false });
  }
  init();
})();
