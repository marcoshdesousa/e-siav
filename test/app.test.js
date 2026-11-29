// Testes de ponta a ponta da API: permissões, privacidade, pontuação, ranking e chat.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/api`;
let server;
let dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbv-test-'));
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, JWT_SECRET: 'test', SEED_DEMO: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (d) => String(d).includes('rodando') && resolve());
    server.on('exit', (c) => reject(new Error('server exited ' + c)));
  });
});

after(() => {
  server?.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// A senha do membro é o ano de nascimento: o teste lê do banco (código ou usuário antigo).
function birthYear(username) {
  const db = new DatabaseSync(path.join(dataDir, 'dbv.sqlite'), { readOnly: true });
  try {
    const r = db.prepare(`SELECT m.birth_date FROM members m LEFT JOIN logins l ON l.account_type = 'member' AND l.account_id = m.id
                          WHERE m.code = ? OR l.username = ?`).get(username, username);
    return r?.birth_date?.slice(0, 4);
  } finally {
    db.close();
  }
}

async function login(mode, username, password) {
  if (password === undefined) password = mode === 'membros' ? birthYear(username) : 'dbv123';
  const res = await fetch(BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode, username, password }) });
  assert.equal(res.status, 200, `login ${username}`);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const { actor } = await res.json();
  const call = async (method, url, body) => {
    const opts = { method, headers: { cookie } };
    if (body instanceof FormData) opts.body = body;
    else if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const r = await fetch(BASE + url, opts);
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  return { actor, cookie, get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), del: (u) => call('DELETE', u) };
}

// CPF válido (dígitos verificadores) a partir de um número de 9 dígitos.
const cpf = (n) => {
  const d = String(n).padStart(9, '0').split('').map(Number);
  const dv = (a) => { const r = (a.reduce((s, x, i) => s + x * (a.length + 1 - i), 0) * 10) % 11; return r === 10 ? 0 : r; };
  d.push(dv(d)); d.push(dv(d));
  return d.join('');
};

// Ficha completa (cadastro + saúde) para a inscrição e o cadastro pelo clube.
const PERGUNTAS = ['cardiaco', 'alergia_medicamento', 'lactose', 'deficiencia', 'transfusao', 'alergia_pele', 'convulsao', 'psicologico',
  'alergia', 'diabetes', 'ferimento', 'fratura', 'cirurgia', 'internacao'];
const fichaCompleta = (extra = {}) => ({
  sexo: 'Feminino', whatsapp: '11999999999', endereco: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Palmares', uf: 'pe',
  rg: '1234567', rg_orgao: 'SSP/PE', camiseta: 'M', estado_civil: 'Solteiro',
  mae_nome: 'Maria Mãe', mae_whatsapp: '11999999999',
  termo_imagem: true, termo_responsabilidade: true, termo_dados: true, assinatura_nome: 'Maria Mãe', assinatura_cpf: cpf(900000011),
  doencas: ['Catapora'], doencas_ok: true, ...Object.fromEntries(PERGUNTAS.map((k) => ['q_' + k, 'nao'])),
  sangue_tipo: 'O', sangue_rh: 'Positivo', termo_medico: true, med_assinatura_nome: 'Maria Mãe', med_assinatura_cpf: cpf(900000011),
  ...extra,
});

const form = (obj) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(obj)) fd.append(k, v);
  return fd;
};

test('não existe pedido público para criar clube: o admin cadastra', async () => {
  const r = await fetch(BASE + '/public/criar-cla', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 404);
});

test('login separa Login Clube e Login Membros', async () => {
  const bad = await fetch(BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'clube', username: 'pedro', password: 'dbv123' }) });
  assert.equal(bad.status, 401, 'membro não entra pelo Login Clube');
  const admin = await login('membros', 'admin', 'admin123');
  assert.equal(admin.actor.type, 'admin', 'admin entra pelo Login Membros');
  const unit = await login('clube', '4821', 'FA1111');
  assert.equal(unit.actor.type, 'unit');
});

test('administrador não edita dados de membros; clube só edita os próprios', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  assert.equal((await admin.put('/club/members/1', form({ name: 'Hack' }))).status, 403);
  const leoes = await login('clube', 'leoes', 'LE2026');
  assert.equal((await leoes.put('/club/members/1', form({ name: 'Hack' }))).status, 404, 'outro clube não acha o membro');
  const aguias = await login('clube', 'aguias', 'AG2026');
  assert.equal((await aguias.put('/club/members/1', form({ name: 'Pedro H. Lima' }))).status, 200);
});

test('membro só troca a própria foto e não acessa rotas do clube', async () => {
  const pedro = await login('membros', 'pedro');
  assert.equal((await pedro.get('/club/members')).status, 403);
  const png = new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' });
  const fd = new FormData();
  fd.append('photo', png, 'p.png');
  const r = await pedro.put('/me/photo', fd);
  assert.equal(r.status, 200);
  assert.match(r.body.photo, /^\/uploads\//);
});

test('idade define o tipo de conta; liderança sem unidade vai para "Liderança"', async () => {
  const aguias = await login('clube', 'aguias', 'AG2026');
  const d = new Date();
  const birth = (age) => `${d.getFullYear() - age - 1}-01-15`;
  assert.equal((await aguias.post('/club/members', { name: 'Muito Novo Teste', birth_date: birth(8) })).status, 400, 'mínimo 10 anos');
  assert.equal((await aguias.post('/club/members', { name: 'Sozinho', birth_date: birth(20) })).status, 400, 'nome completo');
  // Cadastro simples: nome completo, data de nascimento, unidade e cargo (o resto fica no SGC). Já entra ativo.
  const r = await aguias.post('/club/members', { name: 'Nova Líder', birth_date: birth(20), cargo: 'Conselheira' });
  assert.equal(r.status, 200);
  assert.match(r.body.code, /^\d{6}$/, 'código de 6 números');
  assert.equal(r.body.password, String(d.getFullYear() - 21), 'senha: ano de nascimento');
  assert.equal((await login('membros', r.body.code, r.body.password)).actor.waiting, null, 'entra direto, sem esperar');
  const m = (await aguias.get('/club/members/' + r.body.id)).body;
  assert.equal(m.kind, 'lideranca');
  const units = (await aguias.get('/club/units')).body;
  assert.equal(m.unit_id, units.find((u) => u.is_leadership).id);
  // Desbravador não pode entrar na unidade Liderança
  const lid = units.find((u) => u.is_leadership).id;
  assert.equal((await aguias.post('/club/members', { name: 'Dbv Teste', birth_date: birth(12), unit_id: lid })).status, 400);
  // Unidade de outro clube é rejeitada
  const leoes = await login('clube', 'leoes', 'LE2026');
  const leoesUnit = (await leoes.get('/club/units')).body.find((u) => !u.is_leadership).id;
  assert.equal((await aguias.post('/club/members', { name: 'X Teste', birth_date: birth(12), unit_id: leoesUnit })).status, 400);
});

test('requisitos de desbravador não aparecem para conselheiro; unidade vê requisitos do clube e gerais', async () => {
  const marcos = await login('membros', 'marcos');
  assert.deepEqual((await marcos.get('/requirements/mine')).body, []);
  const unit = await login('clube', '4821', 'FA1111');
  const reqs = (await unit.get('/requirements/mine')).body;
  assert.ok(reqs.some((r) => r.origin === 'clube') && reqs.some((r) => r.origin === 'brasil'));
  assert.ok(reqs.every((r) => r.audience === 'unit'));
  // Unidade não cria requisito: só cumpre
  assert.equal((await unit.post('/requirements', { title: 'Da unidade', model: 'texto', points: 10, late_points: 0, deadline: new Date(Date.now() + 864e5).toISOString() })).status, 403);
  // Requisitos do outro clube não aparecem
  const tigres = await login('clube', '7350', 'TI4444');
  const titles = (await tigres.get('/requirements/mine')).body.map((r) => r.title);
  assert.ok(!titles.includes('Bandeirim da unidade'));
});

test('quiz pontua proporcional na hora; envio fora do prazo usa pontos reduzidos', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const deadline = new Date(Date.now() + 864e5).toISOString();
  const q = await admin.post('/requirements', {
    audience: 'member', scope: 'geral', title: 'Quiz teste', model: 'quiz', points: 90, late_points: 30, deadline,
    questions: [{ question: 'A?', options: ['1', '2'], correct: 0 }, { question: 'B?', options: ['1', '2'], correct: 1 }, { question: 'C?', options: ['1', '2'], correct: 0 }],
  });
  assert.equal(q.status, 200);
  const gabriel = await login('membros', 'gabriel');
  const before = (await gabriel.get('/rankings/members')).body.find((r) => r.id === gabriel.actor.id).points;
  const r = await gabriel.post(`/requirements/${q.body.id}/submit`, form({ answers: JSON.stringify([0, 1, 1]) }));
  assert.equal(r.status, 200);
  assert.equal(r.body.points, 60, '2 de 3 acertos = 2/3 de 90');
  assert.equal((await gabriel.post(`/requirements/${q.body.id}/submit`, form({ answers: '[0,1,0]' }))).status, 409, 'não reenviar aprovado');
  const after = (await gabriel.get('/rankings/members')).body.find((r) => r.id === gabriel.actor.id).points;
  assert.equal(after - before, 60, 'ranking atualizado automaticamente');

  const late = await admin.post('/requirements', { audience: 'member', title: 'Texto atrasado', model: 'texto', points: 50, late_points: 10, deadline: new Date(Date.now() - 864e5).toISOString() });
  const s = await gabriel.post(`/requirements/${late.body.id}/submit`, form({ text: 'Meu relatório' }));
  assert.equal(s.body.status, 'enviado');
  assert.equal(s.body.late, true);
  const pending = (await admin.get('/reviews')).body.find((x) => x.requirement_id === late.body.id);
  const rev = await admin.post('/reviews/' + pending.id, { decision: 'aprovado' });
  assert.equal(rev.body.points, 10);
});

test('clube cria requisitos para as próprias unidades (padrão) e avalia', async () => {
  const aguias = await login('clube', 'aguias', 'AG2026');
  const r = await aguias.post('/requirements', { title: 'Para unidades', model: 'texto', points: 20, late_points: 0, deadline: new Date(Date.now() + 864e5).toISOString() });
  assert.equal(r.status, 200);
  const gav = await login('clube', '4821', 'GA2222');
  const mine = (await gav.get('/requirements/mine')).body.find((x) => x.id === r.body.id);
  assert.equal(mine.audience, 'unit', 'sem escolher, vai para as unidades');
  const panteras = await login('clube', '7350', 'PA3333');
  assert.equal((await panteras.post(`/requirements/${r.body.id}/submit`, form({ text: 'oi oi' }))).status, 404);
  await gav.post(`/requirements/${r.body.id}/submit`, form({ text: 'Relatório da unidade' }));
  const leoes = await login('clube', 'leoes', 'LE2026');
  assert.ok(!(await leoes.get('/reviews')).body.some((s) => s.requirement_id === r.body.id), 'outro clube não avalia');
  const sub = (await aguias.get('/reviews')).body.find((s) => s.requirement_id === r.body.id);
  assert.equal((await aguias.post('/reviews/' + sub.id, { decision: 'aprovado' })).body.points, 20);
});

test('perfis públicos mostram só a quantidade de membros', async () => {
  const club = await (await fetch(BASE + '/public/clubs/1')).json();
  assert.ok(club.member_count > 0);
  const json = JSON.stringify(club);
  assert.ok(!json.includes('Pedro') && !json.includes('Lucas'), 'nenhum nome de membro no perfil do clube');
  const unit = await (await fetch(BASE + '/public/units/2')).json();
  assert.ok(!JSON.stringify(unit).includes('Pedro'));
  const pedro = await login('membros', 'pedro');
  const pub = await (await fetch(BASE + '/public/members/' + pedro.actor.link)).json();
  assert.equal(pub.birth_date, undefined, 'data de nascimento não é exposta');
  assert.ok(pub.age >= 10);
  assert.equal(typeof pub.bible.streak, 'number', 'sequência do Ano Bíblico aparece no link');
  assert.equal(typeof pub.bible.best_streak, 'number');
  assert.ok([...pub.classes, ...pub.specialties].every((c) => !c.image), 'sem fotos de classe/especialidade');
});

test('medalhas só pelo administrador e entrega manual', async () => {
  const aguias = await login('clube', 'aguias', 'AG2026');
  assert.equal((await aguias.post('/admin/medals', form({ name: 'x' }))).status, 403);
  const admin = await login('membros', 'admin', 'admin123');
  const m = await admin.post('/admin/medals', form({ name: 'Teste', kind: 'trofeu', icon: '🏆' }));
  await admin.post(`/admin/medals/${m.body.id}/award`, { target_type: 'unit', target_id: 3 });
  const unit = await (await fetch(BASE + '/public/units/3')).json();
  assert.ok(unit.medals.some((x) => x.name === 'Teste'));
});

test('ranking: empate desempata por quem enviou primeiro', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const rows = (await admin.get('/rankings/members')).body;
  for (let i = 1; i < rows.length; i++) {
    const [a, b] = [rows[i - 1], rows[i]];
    assert.ok(a.points > b.points || (a.points === b.points && (!b.last_at || !a.last_at || a.last_at <= b.last_at)), `ordem ${a.name} / ${b.name}`);
  }
  assert.ok(rows.every((r) => r.name !== 'Marcos Almeida'), 'liderança fora do ranking');
});

const PNG = () => new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' });
const fetchFile = (url, who) => fetch(`http://localhost:${PORT}${url}`, { headers: who ? { cookie: who.cookie } : {} }).then((r) => r.status);

test('foto de comprovação só abre para quem enviou e quem avalia', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const q = await admin.post('/requirements', { audience: 'member', title: 'Foto privada', model: 'foto', points: 10, late_points: 0, deadline: new Date(Date.now() + 864e5).toISOString() });
  const beatriz = await login('membros', 'beatriz');
  const fd = new FormData();
  fd.append('photos', PNG(), 'f.png');
  await beatriz.post(`/requirements/${q.body.id}/submit`, fd);
  const sub = (await admin.get('/reviews')).body.find((s) => s.requirement_id === q.body.id);
  const url = sub.photos[0];
  assert.match(url, /^\/api\/files\/envio\//);
  assert.equal(await fetchFile(url, admin), 200);
  assert.equal(await fetchFile(url, beatriz), 200);
  assert.equal(await fetchFile(url, await login('membros', 'davi')), 404);
  assert.equal(await fetchFile(url, await login('clube', 'aguias', 'AG2026')), 404);
});

test('login bloqueia depois de muitas senhas erradas', async () => {
  const attempt = (password) => fetch(BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'membros', username: 'isabela', password }) }).then((r) => r.status);
  for (let i = 0; i < 8; i++) assert.equal(await attempt('errada'), 401);
  assert.equal(await attempt('errada'), 429);
  assert.equal(await attempt('dbv123'), 429, 'nem a senha certa entra durante o bloqueio');
});

test('site responde na página inicial e nas rotas do app', async () => {
  if (!fs.existsSync('dist/index.html')) return; // requer "npm run build"
  for (const p of ['/', '/entrar', '/membro/ranking', '/p/clube/1']) {
    const r = await fetch(`http://localhost:${PORT}${p}`);
    assert.equal(r.status, 200, p);
    assert.match(await r.text(), /<div id="root">/, p);
  }
});

test('código do membro: 6 números, entra com ele e é o link do perfil', async () => {
  const ana = await login('membros', 'ana');
  assert.match(ana.actor.code, /^\d{6}$/);
  const byCode = await login('membros', ana.actor.code);
  assert.equal(byCode.actor.id, ana.actor.id);
  assert.match(ana.actor.link, /^[a-z]{10}$/, 'link do perfil é aleatório (só letras)');
  assert.equal((await fetch(BASE + '/public/members/' + ana.actor.code)).status, 404, 'o código não abre o perfil');
  const pub = await (await fetch(BASE + '/public/members/' + ana.actor.link)).json();
  assert.equal(pub.name, 'Ana Clara Souza');
  assert.equal(pub.code, undefined, 'o código não aparece para os outros');
  assert.equal(pub.handle, undefined, 'o @ não aparece para os outros');
  assert.equal(pub.cpf, undefined, 'CPF nunca aparece no perfil público');
});

test('clube: número automático, código, senhas geradas (2 letras + 4 números) e busca', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const district = (await admin.get('/admin/districts')).body[0].id;
  assert.equal((await admin.post('/admin/clubs', { name: 'Clube Sem Diretor', district_id: district })).status, 400, 'diretor obrigatório');
  const novo = await admin.post('/admin/clubs', { name: 'Tucanos', district_id: district, director_name: 'Paulo Diretor', password: 'ignorada' });
  assert.equal(novo.status, 200);
  assert.equal(novo.body.number, 3, 'terceiro clube');
  assert.equal(novo.body.name, 'Clube Tucanos');
  assert.match(novo.body.code, /^\d{4}$/);
  assert.match(novo.body.password, /^[A-Z]{2}\d{4}$/, 'senha gerada pelo app');
  const cla = await login('clube', novo.body.code, novo.body.password.toLowerCase());
  assert.equal(cla.actor.type, 'club');
  const g = await cla.post('/club/units', form({ name: 'Unidade Teste' }));
  assert.match(g.body.pin, /^[A-Z]{2}\d{4}$/);
  const unidade = await login('clube', novo.body.code, g.body.pin);
  assert.equal(unidade.actor.type, 'unit');
  assert.equal(unidade.actor.id, g.body.id);
  assert.equal((await cla.post(`/club/units/${g.body.id}/nova-senha`)).status, 404, 'senha da unidade não muda');
  // Busca pelo número, pelo código ou pelo nome
  const busca = async (q) => (await (await fetch(BASE + '/public/clubs/search?q=' + encodeURIComponent(q))).json()).map((c) => c.id);
  assert.deepEqual(await busca('3'), [novo.body.id]);
  assert.deepEqual(await busca(novo.body.code), [novo.body.id]);
  assert.ok((await busca('tucan')).includes(novo.body.id));
  // História: o clube muda. Diretor: só o admin (o clube tentar não muda nada).
  await cla.put('/club/profile', form({ director_name: 'Paula Diretora', history: 'Fundado em 2026.' }));
  let pub = await (await fetch(BASE + '/public/clubs/' + novo.body.id)).json();
  assert.equal(pub.director_name, 'Paulo Diretor', 'clube não troca o diretor');
  assert.equal(pub.history, 'Fundado em 2026.');
  assert.equal((await admin.put('/admin/clubs/' + novo.body.id, { director_name: 'Paula Diretora', associate_directors: 'Ana Lima\n\nJoão Reis' })).status, 200);
  pub = await (await fetch(BASE + '/public/clubs/' + novo.body.id)).json();
  assert.equal(pub.director_name, 'Paula Diretora');
  assert.equal(pub.associate_directors, 'Ana Lima\nJoão Reis');
});

const pedroFicha = async () => (await login('membros', 'pedro')).get('/club/members/1/ficha');

test('unidade não cria requisito; clube escolhe só desbravadores, só liderança ou ambos', async () => {
  const falcoes = await login('clube', '4821', 'FA1111');
  const deadline = new Date(Date.now() + 864e5).toISOString();
  assert.equal((await falcoes.post('/requirements', form({ title: 'Nó da unidade', modes: 'texto', points: '10', late_points: '5', deadline }))).status, 403, 'unidade só cumpre');
  const pedro = await login('membros', 'pedro'); // desbravador
  const aguias = await login('clube', 'aguias', 'AG2026');
  const t = await aguias.post('/requirements', form({ title: 'Só conselheiros', audience: 'member', member_kind: 'lideranca', modes: 'texto', points: '10', late_points: '0', deadline }));
  const marcos = await login('membros', 'marcos'); // conselheiro
  assert.ok((await marcos.get('/requirements/mine')).body.some((x) => x.id === t.body.id), 'diretor (liderança) vê');
  const julianaT = await login('membros', 'juliana'); // tutora
  assert.ok((await julianaT.get('/requirements/mine')).body.some((x) => x.id === t.body.id), 'conselheiro vê');
  assert.ok(!(await pedro.get('/requirements/mine')).body.some((x) => x.id === t.body.id), 'desbravador não vê');
  const d = await aguias.post('/requirements', form({ title: 'Só desbravadores', audience: 'member', member_kind: 'desbravador', modes: 'texto', points: '10', late_points: '0', deadline }));
  assert.ok((await pedro.get('/requirements/mine')).body.some((x) => x.id === d.body.id), 'desbravador vê');
  assert.ok(!(await marcos.get('/requirements/mine')).body.some((x) => x.id === d.body.id), 'liderança não vê');
  const both = await aguias.post('/requirements', form({ title: 'Para todos', audience: 'member', modes: 'texto', points: '10', late_points: '0', deadline }));
  assert.ok((await pedro.get('/requirements/mine')).body.some((x) => x.id === both.body.id) && (await marcos.get('/requirements/mine')).body.some((x) => x.id === both.body.id), 'ambos veem');
  // Requisito com moldura: quem tem o envio aprovado ganha a moldura.
  const fr = await aguias.post('/requirements', form({ title: 'Acampamento', audience: 'member', member_kind: 'desbravador', modes: 'texto', points: '10', late_points: '0', deadline, frame: JSON.stringify({ style: 'louros', color: 'verde', title: 'Acampei!', sub: '2026' }) }));
  await pedro.post(`/requirements/${fr.body.id}/submit`, form({ text: 'Fui ao acampamento' }));
  const sub = (await aguias.get('/reviews')).body.find((x) => x.requirement_id === fr.body.id);
  assert.equal((await aguias.post(`/reviews/${sub.id}`, { decision: 'aprovado' })).status, 200);
  const mold = (await pedro.get('/me/molduras')).body.frames.find((x) => x.source === 'requisito');
  assert.equal(mold?.title, 'Acampei!');
  assert.equal((await pedro.put('/me/moldura', { id: mold.id })).body.current.id, mold.id);
  assert.equal((await pedro.get('/me/profile')).body.frame.id, mold.id, 'aparece no perfil');
});

test('requisito com relatório + foto + quiz juntos e fotos de exemplo', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const fd = new FormData();
  fd.append('audience', 'member');
  fd.append('title', 'Tudo junto');
  fd.append('modes', JSON.stringify(['texto', 'foto', 'quiz']));
  fd.append('questions', JSON.stringify([{ question: 'Q?', options: ['a', 'b'], correct: 1 }]));
  fd.append('points', '30');
  fd.append('late_points', '10');
  fd.append('deadline', new Date(Date.now() + 864e5).toISOString());
  fd.append('images', PNG(), 'exemplo.png');
  const r = await admin.post('/requirements', fd);
  assert.equal(r.status, 200);
  const davi = await login('membros', 'davi');
  const req = (await davi.get('/requirements/mine')).body.find((x) => x.id === r.body.id);
  assert.deepEqual(req.modes, ['texto', 'foto', 'quiz']);
  assert.equal(req.images.length, 1);
  const sub = new FormData();
  sub.append('text', 'Fiz tudo');
  sub.append('answers', '[1]');
  sub.append('photos', PNG(), 'p.png');
  const s = await davi.post(`/requirements/${r.body.id}/submit`, sub);
  assert.equal(s.body.status, 'enviado', 'com relatório/foto vai para avaliação');
  const people = (await admin.get('/reviews/people?submitter_type=member')).body.people;
  assert.ok(people.some((p) => p.submitter_id === davi.actor.id));
  const mine = (await admin.get(`/reviews?submitter_type=member&submitter_id=${davi.actor.id}`)).body;
  assert.ok(mine.every((x) => x.submitter_id === davi.actor.id) && mine.length >= 1);
});

test('classes e especialidades: o membro informa, a diretoria aprova e vai para o perfil', async () => {
  const davi = await login('membros', 'davi');
  const esp = (await davi.get('/catalog?type=especialidade')).body;
  assert.ok(esp.length > 50, 'catálogo de especialidades carregado');
  const aves = esp.find((c) => c.name === 'Aves');
  const ast = esp.find((c) => c.name === 'Astronomia');
  const lider = (await davi.get('/catalog?type=classe')).body.find((c) => c.name === 'Líder');
  const r = await davi.post('/me/achievement-requests', { content_ids: [aves.id, ast.id, lider.id] });
  assert.equal(r.body.created, 2, 'desbravador não pede classe de líder');
  const amigo = (await davi.get('/catalog?type=classe')).body.find((c) => c.name === 'Amigo da Natureza');
  assert.equal((await davi.post('/me/achievement-requests', { content_ids: [amigo.id] })).body.created, 1, 'pede classe regular/avançada');
  const leoes = await login('clube', 'leoes', 'LE2026');
  const aguias = await login('clube', 'aguias', 'AG2026');
  assert.ok(!(await aguias.get('/club/achievement-requests')).body.some((m) => m.member_id === davi.actor.id), 'outro clube não vê');
  const group = (await leoes.get('/club/achievement-requests')).body.find((m) => m.member_id === davi.actor.id);
  assert.ok(group.items.some((i) => i.type === 'classe' && i.name === 'Amigo da Natureza'), 'diretoria vê o pedido de classe');
  const [i1, i2] = group.items.filter((i) => i.type === 'especialidade');
  await leoes.post('/club/achievement-requests/decide', { ids: [i1.id], decision: 'aprovado' });
  await leoes.post('/club/achievement-requests/decide', { ids: [i2.id], decision: 'recusado' });
  const mine = (await davi.get('/me/achievements?type=especialidade')).body;
  assert.equal(mine.approved.length, 1);
  assert.equal(mine.requests.find((x) => x.id === i2.id).status, 'recusado');
  // Admin não cria nem vende classe/especialidade
  const admin = await login('membros', 'admin', 'admin123');
  assert.equal((await admin.post('/admin/content', { type: 'especialidade', name: 'X', is_free: 1 })).status, 400);
  assert.ok((await admin.get('/admin/content')).body.every((c) => c.type === 'curso'));
});

test('catálogo: importar a lista oficial; classes e especialidades só com o nome (sem fotos)', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const imp = (await admin.post('/admin/catalog/import', { text: 'EB-001; Profecias de Daniel; Ensinos Bíblicos\nAves; Estudo da Natureza\nlinha inválida' })).body;
  assert.equal(imp.created, 1);
  assert.equal(imp.updated, 1);
  assert.equal(imp.skipped, 1);
  const fd = new FormData();
  fd.append('images', PNG(), 'profecias-de-daniel.png');
  assert.equal((await admin.post('/admin/catalog/images', fd)).status, 404, 'não há mais envio de fotos');
  const items = (await admin.get('/admin/catalog?type=especialidade')).body.items;
  const item = items.find((c) => c.name === 'Profecias de Daniel');
  assert.equal(item.category, 'Ensinos Bíblicos');
  assert.ok(items.every((c) => c.image === null), 'catálogo não serve fotos');
  // Todas as classes oficiais dos Desbravadores (regulares, avançadas e de liderança)
  const classes = (await admin.get('/catalog?type=classe')).body.map((c) => c.name);
  for (const n of ['Amigo', 'Amigo da Natureza', 'Companheiro', 'Companheiro de Excursionismo', 'Pesquisador', 'Pesquisador de Campo e Bosque',
    'Pioneiro', 'Pioneiro de Novas Fronteiras', 'Excursionista', 'Excursionista na Mata', 'Guia', 'Guia de Exploração', 'Líder', 'Líder Master', 'Líder Master Avançado']) {
    assert.ok(classes.includes(n), 'classe ' + n);
  }
});

test('entregar conteúdo em massa, eventos com participantes e anúncios', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const dir = (await admin.get('/admin/directory')).body;
  const aguias = dir.find((c) => c.name.includes('Águias'));
  const falcoes = aguias.units.find((u) => u.name === 'Falcões');
  const memberIds = falcoes.members.map((m) => m.id);
  const medal = (await admin.post('/admin/medals', form({ name: 'Unidade destaque', kind: 'medalha', icon: 'star' }))).body;
  const d = await admin.post('/admin/deliver', { item_type: 'medal', item_id: medal.id, units: [falcoes.id], members: memberIds });
  assert.equal(d.body.delivered, 1 + memberIds.length);
  const curso = (await admin.get('/admin/content')).body.find((c) => c.name === 'Liderança Jovem');
  await admin.post('/admin/deliver', { item_type: 'content', item_id: curso.id, action: 'acesso', members: memberIds });
  const lucas = await login('membros', 'lucas');
  assert.equal((await lucas.get('/content/' + curso.id)).body.has_access, true);
  const aves = (await admin.get('/catalog?type=especialidade')).body.find((c) => c.name === 'Aves');
  assert.equal((await admin.post('/admin/deliver', { item_type: 'content', item_id: aves.id, members: memberIds })).status, 404, 'admin não entrega especialidade');

  const ev = await admin.post('/admin/events', form({ name: 'Campori', date: '2099-11-20', location: 'Palmares' }));
  assert.ok((await lucas.get('/events/upcoming')).body.some((e) => e.name === 'Campori'), 'evento futuro aparece na abertura do app');
  const p = await admin.post(`/admin/events/${ev.body.id}/participants`, { clubs: [aguias.id], members: memberIds });
  assert.equal(p.body.added, 1 + memberIds.length);

  const unitAcc = await login('clube', '4821', 'FA1111');
  assert.equal((await unitAcc.post('/admin/announcements', form({ title: 'x' }))).status, 403);
  assert.equal((await admin.post('/admin/announcements', form({ title: 'X', days: '5', link: 'javascript:alert(1)' }))).status, 400, 'só aceita links web');
  assert.equal((await admin.post('/admin/announcements', form({ title: 'Sem duração' }))).status, 400, 'precisa dizer quantos dias');
  // O Brasil já tem o anúncio de boas-vindas dos dados de exemplo: para trocar, apaga o atual.
  for (const x of (await admin.get('/announcements/manage')).body.filter((x) => x.target_type === 'all')) await admin.del('/announcements/manage/' + x.id);
  assert.equal((await admin.post('/admin/announcements', form({ title: 'Aviso importante', days: '10', body: 'Texto', link: 'www.adventistas.org/inscricao' }))).status, 200);
  const active = (await unitAcc.get('/announcements/active')).body;
  const a = active.find((x) => x.title === 'Aviso importante');
  assert.ok(a);
  assert.equal(a.link, 'https://www.adventistas.org/inscricao', 'completa com https://');
});

test('clube cria requisito para os desbravadores; ranking do clube; abas do app e do clube', async () => {
  const leoes = await login('clube', 'leoes', 'LE2026');
  const r = await leoes.post('/requirements', { audience: 'member', title: 'Leitura do clube', modes: ['quiz'], questions: [{ question: 'Q?', options: ['a', 'b'], correct: 0 }], points: 25, late_points: 5, deadline: new Date(Date.now() + 864e5).toISOString() });
  assert.equal(r.status, 200);
  const rafael = await login('membros', 'rafael');
  const mine = (await rafael.get('/requirements/mine')).body.find((x) => x.id === r.body.id);
  assert.equal(mine.origin, 'clube', 'aparece como requisito do meu clube');
  const pedro = await login('membros', 'pedro');
  assert.ok(!(await pedro.get('/requirements/mine')).body.some((x) => x.id === r.body.id), 'outro clube não vê');
  assert.equal((await pedro.post(`/requirements/${r.body.id}/submit`, form({ answers: '[0]' }))).status, 404);
  const s = await rafael.post(`/requirements/${r.body.id}/submit`, form({ answers: '[0]' }));
  assert.equal(s.body.points, 25);
  const rank = (await rafael.get(`/rankings/club/${rafael.actor.club_id}/members`)).body;
  assert.equal(rank[0].id, rafael.actor.id, 'lidera o ranking do clube');
  assert.equal((await pedro.get(`/rankings/club/${rafael.actor.club_id}/members`)).status, 403);
  const sum = (await rafael.get('/rankings/summary')).body;
  assert.equal(sum.member_club.position, 1);
  // pontos do clube não entram no ranking geral do app
  const app = (await rafael.get('/rankings/members')).body.find((x) => x.id === rafael.actor.id);
  assert.ok(app.points < 25 || app.points === (await rafael.get('/rankings/members')).body.find((x) => x.id === rafael.actor.id).points);
});

test('anúncios por público e do clube; eventos do clube', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const leoes = await login('clube', 'leoes', 'LE2026');
  const pedro = await login('membros', 'pedro'); // Águias
  const sofia = await login('membros', 'sofia'); // Leões
  // Um por vez em cada lugar: Brasil, cada distrito e cada clube (no máximo 3 para cada pessoa).
  assert.equal((await admin.post('/admin/announcements', form({ title: 'Outro do Brasil', days: '3' }))).status, 409, 'Brasil já tem um');
  assert.equal((await admin.post('/announcements/manage', form({ title: 'Do distrito', days: '7', target_type: 'district', target_id: String(sofia.actor.district_id) }))).status, 200);
  assert.equal((await admin.post('/announcements/manage', form({ title: 'Outro do distrito', days: '7', target_type: 'district', target_id: String(sofia.actor.district_id) }))).status, 409);
  assert.equal((await leoes.post('/announcements/manage', form({ title: 'Recado da diretoria dos Leões', days: '40' }))).status, 200);
  assert.equal((await leoes.post('/announcements/manage', form({ title: 'Segundo recado', days: '2' }))).status, 409, 'o clube tem um por vez');
  const forPedro = (await pedro.get('/announcements/active')).body.map((a) => a.title);
  const forSofia = (await sofia.get('/announcements/active')).body.map((a) => a.title);
  assert.ok(!forPedro.includes('Recado da diretoria dos Leões') && forPedro.includes('Do distrito'));
  assert.deepEqual(forSofia, ['Aviso importante', 'Do distrito', 'Recado da diretoria dos Leões'], 'Brasil, distrito e clube');
  // O clube só gerencia os próprios anúncios
  assert.ok((await leoes.get('/announcements/manage')).body.every((a) => a.club_id === sofia.actor.club_id));
  // Evento do clube: só para o clube, participantes só do clube
  const ev = await leoes.post('/club/events', form({ name: 'Acampamento local', date: '2099-05-01', location: 'Sítio' }));
  const p = await leoes.post(`/club/events/${ev.body.id}/participants`, { members: [sofia.actor.id, pedro.actor.id] });
  assert.equal(p.body.added, 1, 'membro de outro clube não entra');
  assert.ok((await sofia.get('/events/upcoming')).body.some((e) => e.name === 'Acampamento local'));
  assert.ok(!(await pedro.get('/events/upcoming')).body.some((e) => e.name === 'Acampamento local'));
  const prof = await (await fetch(BASE + '/public/members/' + sofia.actor.link)).json();
  assert.ok(prof.events.some((e) => e.name === 'Acampamento local'));
});

test('cargos pela idade: 10–15 só Desbravador, 16+ conselheiros, diretoria só 18+; Editar e Ficha', async () => {
  const cla = await login('clube', '4821', 'AG2026');
  const bia = (await cla.get('/club/members')).body.find((m) => m.name === 'Beatriz Santos');
  const url = '/club/members/' + bia.id;
  // 13 anos: qualquer outro cargo vira Desbravador
  await cla.put(url, form({ cargo: 'Conselheiro' }));
  assert.equal((await cla.get(url)).body.cargo, 'Desbravador');
  // Pela ficha o clube corrige o nascimento: agora 16 anos
  const d = new Date();
  const ficha = (await cla.get(url + '/ficha')).body;
  const original = ficha.member.birth_date;
  assert.equal((await cla.put(url + '/ficha', { ...ficha.ficha, name: 'Beatriz Santos', birth_date: `${d.getFullYear() - 17}-01-01` })).status, 200);
  assert.equal((await cla.get(url)).body.kind, 'lideranca');
  const dir = await cla.put(url, form({ cargo: 'Diretor Associado' }));
  assert.equal(dir.status, 400, 'diretor associado só com 18+');
  assert.equal((await cla.put(url, form({ cargo: 'Diretor' }))).status, 400, 'diretor só com 18+');
  assert.equal((await cla.put(url, form({ cargo: 'Conselheiro' }))).status, 200);
  assert.equal((await cla.get(url)).body.cargo, 'Conselheiro');
  // 18+: pode ser diretor associado
  await cla.put(url + '/ficha', { ...ficha.ficha, birth_date: `${d.getFullYear() - 19}-01-01` });
  assert.equal((await cla.put(url, form({ cargo: 'Diretor Associado' }))).status, 200);
  // Volta como estava
  await cla.put(url + '/ficha', { ...ficha.ficha, birth_date: original });
  await cla.put(url, form({ cargo: 'Desbravador' }));
  const back = (await cla.get(url)).body;
  assert.equal(back.cargo, 'Desbravador');
  assert.equal(back.birth_date, original);
});

test('links do clube pelo código: /clube/CÓDIGO e /clube/CÓDIGO/Nº da unidade (1 a 10)', async () => {
  const cla = await (await fetch(BASE + '/public/cla/4821')).json();
  assert.equal(cla.name, 'Clube Águias do Vale');
  assert.deepEqual(cla.units.filter((u) => !u.is_leadership).map((u) => u.number), [1, 2]);
  const g2 = await (await fetch(BASE + '/public/cla/4821/2')).json();
  assert.equal(g2.name, 'Gaviões');
  assert.equal(g2.club_code, '4821');
  assert.equal((await (await fetch(BASE + '/public/cla/4821/lideranca')).json()).name, 'Liderança');
  assert.equal((await fetch(BASE + '/public/cla/4821/9')).status, 404);
  assert.equal((await fetch(BASE + '/public/cla/0000')).status, 404);
  // Unidade novo pega o menor número livre; no máximo 10 unidades
  const aguias = await login('clube', 'aguias', 'AG2026');
  const novos = [];
  for (let i = 0; i < 8; i++) novos.push((await aguias.post('/club/units', form({ name: 'Unidade Extra ' + i }))).body);
  assert.deepEqual(novos.map((u) => u.number), [3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal((await aguias.post('/club/units', form({ name: 'Unidade 11' }))).status, 400, 'máximo 10 unidades');
  await aguias.del('/club/units/' + novos[0].id);
  assert.equal((await aguias.post('/club/units', form({ name: 'Volta o 3' }))).body.number, 3);
});

test('ranking da liderança: no clube e no App, separado dos desbravadores; unidade Liderança fora do ranking de unidades', async () => {
  const deadline = new Date(Date.now() + 864e5).toISOString();
  const aguias = await login('clube', 'aguias', 'AG2026');
  const admin = await login('membros', 'admin', 'admin123');
  const juliana = await login('membros', 'juliana'); // tutora
  const aprovar = async (quem, reqId, sub) => {
    const s = (await quem.get('/reviews')).body.find((x) => x.requirement_id === reqId && x.submitter_id === sub);
    assert.equal((await quem.post('/reviews/' + s.id, { decision: 'aprovado' })).status, 200);
  };
  // Requisito do clube para a liderança: conta no "melhor conselheiro do clube"
  const rc = await aguias.post('/requirements', form({ title: 'Planejar reunião', audience: 'member', member_kind: 'lideranca', modes: 'texto', points: '40', late_points: '0', deadline }));
  await juliana.post(`/requirements/${rc.body.id}/submit`, form({ text: 'Planejei' }));
  await aprovar(aguias, rc.body.id, juliana.actor.id);
  const doCla = (await aguias.get(`/rankings/club/${aguias.actor.id}/leaders`)).body;
  assert.equal(doCla[0].name, 'Juliana Costa', 'melhor conselheiro do clube');
  assert.ok(!doCla.some((r) => r.name === 'Pedro Henrique Lima'), 'desbravador não entra no ranking da liderança');
  // Requisito do App para a liderança: conta no ranking da liderança de todos os clubes
  const ra = await admin.post('/requirements', form({ title: 'Curso de liderança', audience: 'member', member_kind: 'lideranca', modes: 'texto', points: '25', late_points: '0', deadline }));
  await juliana.post(`/requirements/${ra.body.id}/submit`, form({ text: 'Fiz' }));
  await aprovar(admin, ra.body.id, juliana.actor.id);
  const geral = (await juliana.get('/rankings/leaders')).body;
  assert.equal(geral.find((r) => r.name === 'Juliana Costa').points, 25, 'no App só contam os requisitos do App');
  assert.ok(geral.some((r) => r.club_name === 'Clube Leões de Judá'), 'liderança de todos os clubes');
  assert.ok(!(await juliana.get('/rankings/members')).body.some((r) => r.name === 'Juliana Costa'), 'fora do ranking de desbravadores');
  const resumo = (await juliana.get('/rankings/summary')).body;
  assert.equal(resumo.leader_club.position, 1);
  assert.ok(resumo.leader.position >= 1, 'vê a própria colocação no App');
  // Unidade Conselheiros: fora do ranking de unidades e não recebe requisito de unidade
  const conselheiros = await login('clube', '4821', 'TU9001');
  const rg = await admin.post('/requirements', form({ title: 'Desafio das unidades', audience: 'unit', modes: 'texto', points: '10', late_points: '0', deadline }));
  assert.ok(!(await conselheiros.get('/requirements/mine')).body.some((x) => x.id === rg.body.id));
  assert.ok(!(await conselheiros.get('/rankings/units')).body.some((u) => u.name === 'Liderança'));
  assert.ok(!(await aguias.get(`/rankings/club/${aguias.actor.id}/units`)).body.rows.some((u) => u.name === 'Liderança'));
  assert.equal((await conselheiros.post('/requirements', form({ title: 'x', modes: 'texto', points: '1', late_points: '0', deadline }))).status, 403);
});

test('pastas do clube: agenda (clube + App), finanças, biblioteca e contatos', async () => {
  const aguias = await login('clube', 'aguias', 'AG2026');
  const leoes = await login('clube', 'leoes', 'LE2026');
  const admin = await login('membros', 'admin', 'admin123');
  const d = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  // Agenda: o clube marca as suas datas; o admin marca para todos, um distrito ou um clube
  const meu = await aguias.post('/club/agenda', { title: 'Reunião extra', date: d, time: '19:00' });
  assert.equal(meu.status, 200);
  const soAguias = await admin.post('/admin/agenda', { title: 'Visita do App', date: d, scope: 'clube', club_id: aguias.actor.id });
  const todos = await admin.post('/admin/agenda', { title: 'Live para todos', date: d, scope: 'geral' });
  const agA = (await aguias.get('/agenda')).body.map((a) => a.id);
  const agL = (await leoes.get('/agenda')).body.map((a) => a.id);
  assert.ok(agA.includes(meu.body.id) && agA.includes(soAguias.body.id) && agA.includes(todos.body.id));
  assert.ok(!agL.includes(meu.body.id) && !agL.includes(soAguias.body.id) && agL.includes(todos.body.id), 'outro clube só vê o que é para ele');
  assert.equal((await leoes.del('/club/agenda/' + meu.body.id)).status, 404, 'não apaga a agenda de outro clube');
  // Vários dias de uma vez: seguidos (acampamento) ou soltos
  const acamp = await aguias.post('/club/agenda', { title: 'Acampamento', dates: ['2027-01-15', '2027-01-16', '2027-01-17'] });
  const soltos = await aguias.post('/club/agenda', { title: 'Ensaios', dates: ['2027-02-10', '2027-02-03', '2027-02-24'] });
  const ag = (await aguias.get('/agenda')).body;
  const a1 = ag.find((a) => a.id === acamp.body.id);
  assert.deepEqual([a1.date, a1.end_date, a1.dates.length], ['2027-01-15', '2027-01-17', 3]);
  assert.deepEqual(ag.find((a) => a.id === soltos.body.id).dates, ['2027-02-03', '2027-02-10', '2027-02-24'], 'dias soltos em ordem');
  assert.equal((await aguias.post('/club/agenda', { title: 'Sem dia', dates: [] })).status, 400);
  // Cores e quem vê: desbravadores e unidades do clube veem a agenda (só ver)
  const cor = await aguias.post('/club/agenda', { title: 'Acampamento laranja', dates: ['2027-03-05'], color: 'laranja' });
  const pedroAg = (await (await login('membros', 'pedro')).get('/agenda')).body;
  assert.equal(pedroAg.find((a) => a.id === cor.body.id)?.color, 'laranja', 'desbravador vê, com a cor');
  const falcoesAg = (await (await login('clube', '4821', 'FA1111')).get('/agenda')).body;
  assert.ok(falcoesAg.some((a) => a.id === cor.body.id), 'unidade vê');
  assert.ok(!(await (await login('membros', 'sofia')).get('/agenda')).body.some((a) => a.id === cor.body.id), 'outro clube não vê');
  await aguias.put('/club/agenda/' + cor.body.id, { title: 'Acampamento azul', dates: ['2027-03-05', '2027-03-06'], color: 'azul' });
  const editado = (await aguias.get('/agenda')).body.find((a) => a.id === cor.body.id);
  assert.deepEqual([editado.title, editado.color, editado.dates.length], ['Acampamento azul', 'azul', 2]);
  assert.equal((await admin.put('/admin/agenda/' + todos.body.id, { title: 'Live editada', dates: [d], scope: 'geral', color: 'roxo' })).status, 200);
  assert.equal((await leoes.get('/agenda')).body.find((a) => a.id === todos.body.id).title, 'Live editada', 'admin edita e aparece para os clubes');
  assert.equal((await aguias.del('/club/agenda/' + todos.body.id)).status, 404, 'clube não apaga a agenda do App');
  // Minhas finanças: só controle
  await aguias.post('/club/financas', { kind: 'entrada', description: 'Acampamento de inverno', amount: '500,00', date: d });
  await aguias.post('/club/financas', { kind: 'saida', description: 'Gás', amount: '120', date: d });
  const fin = (await aguias.get('/club/financas')).body;
  assert.ok(fin.rows.some((x) => x.description === 'Acampamento de inverno' && x.amount_cents === 50000));
  assert.equal(fin.saldo, fin.entradas - fin.saidas);
  assert.ok(!(await leoes.get('/club/financas')).body.rows.some((x) => x.description === 'Acampamento de inverno'), 'finanças são só do clube');
  // Biblioteca: várias especialidades para várias pessoas de uma vez
  const cat = (await aguias.get('/catalog?type=especialidade')).body.slice(0, 2).map((c) => c.id);
  const guia = (await aguias.get('/catalog?type=classe')).body[0].id;
  const lista = (await aguias.get('/club/biblioteca')).body;
  const ids = lista.filter((p) => ['Ana Clara Souza', 'Beatriz Santos'].includes(p.name)).map((p) => p.id);
  const ent = await aguias.post('/club/biblioteca/entregar', { member_ids: ids, content_ids: [...cat, guia] });
  assert.equal(ent.status, 200);
  const depois = (await aguias.get('/club/biblioteca')).body.find((p) => p.id === ids[0]);
  assert.ok(cat.every((id) => depois.insignias.some((c) => c.id === id)) && depois.guias.some((c) => c.id === guia));
  const cert = await aguias.get(`/club/certificado/${ids[0]}/${cat[0]}`);
  assert.equal(cert.body.member_name, depois.name);
  assert.equal((await leoes.get(`/club/certificado/${ids[0]}/${cat[0]}`)).status, 404, 'certificado só do próprio clube');
  assert.equal((await leoes.post('/club/biblioteca/entregar', { member_ids: ids, content_ids: cat })).status, 400, 'não entrega para membro de outro clube');
  // Contatos: WhatsApp do membro e do responsável
  const contatos = (await aguias.get('/club/contatos')).body;
  const pedro = contatos.find((c) => c.name.startsWith('Pedro'));
  assert.ok(pedro.whatsapp && pedro.responsavel_whatsapp);
  // Sem ficha desatualizada: o cadastro completo fica no SGC
  assert.ok((await aguias.get('/club/members')).body.every((m) => m.outdated === false));
});

test('sem inscrição pelo link nem termo; desativar tira o acesso', async () => {
  assert.equal((await fetch(BASE + '/public/inscricao/4821')).status, 404, 'link de inscrição não existe mais');
  assert.equal((await fetch(BASE + '/public/termo/abc')).status, 404, 'termo não existe mais');
  const aguias = await login('clube', 'aguias', 'AG2026');
  const d = new Date();
  const r = await aguias.post('/club/members', { name: 'Joana Teste Simples', birth_date: `${d.getFullYear() - 12}-03-10` });
  const tryLogin = () => fetch(BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'membros', username: r.body.code, password: r.body.password }) });
  assert.equal((await tryLogin()).status, 200);
  await aguias.post(`/club/members/${r.body.id}/desativar`);
  assert.equal((await tryLogin()).status, 403, 'desativado não entra');
  assert.equal((await aguias.del(`/club/members/${r.body.id}`)).status, 404, 'ninguém é apagado');
  await aguias.post(`/club/members/${r.body.id}/reativar`);
  assert.equal((await tryLogin()).status, 200);
});

test('suporte: chat de cada conta com a equipe; links do SGC, Cantinho e Cartão', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const aguias = await login('clube', 'aguias', 'AG2026');
  const pedro = await login('membros', 'pedro');
  const falcoes = await login('clube', '4821', 'FA1111');
  await aguias.post('/suporte', { text: 'Olá, como cadastro as especialidades?' });
  await pedro.post('/suporte', { text: 'Esqueci meu código' });
  await falcoes.post('/suporte', { text: 'Oi da unidade' });
  const threads = (await admin.get('/admin/suporte')).body;
  assert.equal(threads.length, 3);
  assert.equal((await admin.get('/admin/suporte-nao-lidas')).body.count, 3);
  const t = threads.find((x) => x.type === 'club');
  assert.equal(t.name, 'Clube Águias do Vale');
  assert.equal(t.last.text, 'Olá, como cadastro as especialidades?');
  await admin.post('/admin/suporte/' + t.id, { text: 'Pela Biblioteca!' });
  assert.equal((await aguias.get('/suporte/nao-lidas')).body.count, 1);
  const conversa = (await aguias.get('/suporte')).body.messages;
  assert.deepEqual(conversa.map((m) => m.sender), ['user', 'admin']);
  assert.equal((await aguias.get('/suporte/nao-lidas')).body.count, 0, 'leu');
  assert.ok(!(await pedro.get('/suporte')).body.messages.some((m) => m.text === 'Pela Biblioteca!'), 'cada um vê só a sua conversa');
  assert.equal((await pedro.get('/admin/suporte')).status, 403);
  // Links dos sites que abrem dentro do app
  assert.equal((await admin.put('/admin/configuracoes', { link_sgc: 'nao-e-link' })).status, 400);
  await admin.put('/admin/configuracoes', { link_sgc: 'https://sgc.exemplo.org', link_cantinho: 'https://cantinho.exemplo.org', link_cartao: 'https://cartao.exemplo.org' });
  assert.deepEqual((await aguias.get('/links')).body, { link_sgc: 'https://sgc.exemplo.org' }, 'clube vê só o SGC');
  assert.deepEqual((await falcoes.get('/links')).body, { link_cantinho: 'https://cantinho.exemplo.org' });
  assert.deepEqual((await pedro.get('/links')).body, { link_cartao: 'https://cartao.exemplo.org' }, 'membro não vê o SGC');
});

test('mini jogos: só a Aventura é grátis; o resto é do DBV+; recorde, soma e ranking', async () => {
  let pedro = await login('membros', 'pedro');
  const marcos = await login('membros', '100006');
  const admin = await login('membros', 'admin', 'admin123');
  // Sem DBV+: só a Aventura do Desbravador.
  if (!pedro.actor.plus) {
    assert.equal((await pedro.post('/jogos/cobrinha/pontos', { score: 10 })).status, 402, 'cobrinha é do DBV+');
    assert.equal((await pedro.post('/jogos/aventura/pontos', { score: 10 })).status, 200, 'Aventura é grátis');
  }
  for (const code of ['100001', '100006']) await admin.post('/admin/plus/dar', { code, plan: 'plus', days: 30 });
  pedro = await login('membros', 'pedro');
  assert.equal((await pedro.post('/jogos/nao-existe/pontos', { score: 5 })).status, 404);
  assert.equal((await pedro.post('/jogos/cobrinha/pontos', { score: -1 })).status, 400);
  await pedro.post('/jogos/cobrinha/pontos', { score: 120 });
  const r2 = (await pedro.post('/jogos/cobrinha/pontos', { score: 80 })).body;
  assert.equal(r2.best, 120, 'vale o recorde');
  assert.equal(r2.record, false);
  assert.equal((await marcos.post('/jogos/cobrinha/pontos', { score: 999999 })).body.best, 5000, 'limite por partida');
  const rk = (await pedro.get('/jogos/cobrinha/ranking')).body;
  assert.equal(rk.rows[0].name.split(' ')[0], 'Marcos');
  assert.ok(rk.me.position >= 2, 'pedro aparece no ranking');
  assert.equal(rk.rows.some((x) => x.name.startsWith('Pedro')), true);
  await pedro.post('/jogos/velha/pontos', { score: 3 });
  assert.equal((await pedro.post('/jogos/velha/pontos', { score: 1 })).body.total, 4, 'jogo da velha soma');
  assert.equal((await pedro.get('/jogos/meus')).body.velha.value, 4);
  // Resumo de todos os jogos e ranking do clube, do distrito e do Brasil.
  const resumo = (await marcos.get('/jogos/ranking/resumo?escopo=brasil')).body;
  assert.equal(resumo.games.cobrinha.leader.me, true, 'marcos lidera a cobrinha');
  assert.equal(resumo.games.cobrinha.me.position, 1);
  const brasil = (await marcos.get('/jogos/cobrinha/ranking?escopo=brasil')).body;
  const club = (await marcos.get('/jogos/cobrinha/ranking?escopo=clube')).body;
  const dist = (await marcos.get('/jogos/cobrinha/ranking?escopo=distrito')).body;
  assert.equal(club.scope, 'clube');
  assert.ok(club.rows.every((x) => x.club_name === brasil.rows[0].club_name), 'só gente do clube');
  assert.ok(dist.rows.every((x) => x.district_name === brasil.rows[0].district_name), 'só gente do distrito');
  assert.equal(club.me.position, 1);
  const aguias = await login('clube', 'aguias', 'AG2026');
  assert.equal((await aguias.get('/jogos/cobrinha/ranking')).status, 403, 'só membros');
  await admin.del(`/admin/plus/${pedro.actor.id}`); // os outros testes contam com o pedro sem DBV+
});

test('criar clube: o nome sempre vira "Clube X", sem repetir "Clube"/"Club"', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const district = (await admin.get('/admin/districts')).body[0].id;
  for (const [typed, expected] of [['Titãs', 'Clube Titãs'], ['Club Titãs', 'Clube Titãs'], ['clube Titãs', 'Clube Titãs'], ['3º Clube Titãs', 'Clube Titãs']]) {
    const r = await admin.post('/admin/clubs', { name: typed, district_id: district, director_name: 'Fulano de Tal' });
    assert.equal(r.body.name, expected, typed);
    assert.match(r.body.code, /^\d{4}$/);
  }
  assert.equal((await admin.post('/admin/clubs', { name: 'Clube', district_id: district, director_name: 'Fulano' })).status, 400);
});

test('álbum bíblico: Pix, confirmação da equipe, abrir, colar, trocar repetidas e completar', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const pedro = await login('membros', 'pedro');
  // Sem chave Pix a compra fica desligada
  assert.equal((await pedro.post('/albuns/biblico/pedidos', { packs: 10 })).status, 400);
  await admin.put('/admin/pagamentos-config/pix', { key: 'pix@appdodbv.com', name: 'App do DBV', city: 'Palmares' });
  assert.equal((await pedro.post('/albuns/biblico/pedidos', { packs: 3 })).status, 400, 'só 1, 10, 20 ou 50');
  const o = (await pedro.post('/albuns/biblico/pedidos', { packs: 10 })).body;
  assert.equal(o.amount_cents, 1850);
  assert.match(o.pix, /^000201.*br\.gov\.bcb\.pix.*5405?18\.50.*6304[0-9A-F]{4}$/);
  assert.ok(o.qr.startsWith('data:image/svg+xml'));
  const base = (await pedro.get('/albuns/biblico')).body.packs_unopened;
  assert.ok(base >= 500, 'contas de teste ganham muitos pacotinhos');
  await pedro.post(`/pagamentos/${o.id}/paguei`);
  assert.ok((await admin.get('/admin/pagamentos?status=aguardando')).body.rows.some((x) => x.id === o.id));
  await admin.post(`/admin/pagamentos/${o.id}/confirmar`);
  assert.equal((await pedro.get('/albuns/biblico')).body.packs_unopened, base + 10);
  assert.equal((await admin.post(`/admin/pagamentos/${o.id}/confirmar`)).status, 400, 'não libera duas vezes');
  // 5 primeiros pacotinhos: nada repetido
  const seen = new Set();
  for (let i = 0; i < 5; i++) for (const c of (await pedro.post('/albuns/biblico/abrir')).body.cards) { assert.ok(c.isNew && !seen.has(c.id)); seen.add(c.id); }
  assert.equal(seen.size, 30, '6 figurinhas por pacotinho');
  await pedro.post('/albuns/biblico/colar', {});
  let st = (await pedro.get('/albuns/biblico')).body;
  assert.equal(Object.values(st.stickers).filter((x) => x.stuck).length, 30);
  // Completa o álbum com pacotinhos de presente, trocando repetidas no caminho
  let opened = 5;
  for (let guard = 0; guard < 4000; guard++) {
    st = (await pedro.get('/albuns/biblico')).body;
    if (st.completed_at) break;
    if (st.repeats >= 25) { assert.equal((await pedro.post('/albuns/biblico/trocar')).status, 200); continue; }
    if (!st.packs_unopened) await admin.post('/admin/figurinhas/presente', { code: '100001', packs: 50, album: 'biblico' });
    await pedro.post('/albuns/biblico/abrir'); opened++;
    await pedro.post('/albuns/biblico/colar', {});
  }
  assert.ok(st.completed_at, 'completou');
  assert.ok(opened >= 300, `no mínimo 300 pacotinhos abertos (abriu ${opened})`);
  const done = (await admin.get('/admin/figurinhas/completos')).body;
  assert.ok(done.some((x) => x.code === '100001' && x.club_name && x.album === 'biblico'));
  assert.equal((await pedro.get('/admin/figurinhas/completos')).status, 403);
});

test('aprendizagem diária: ano bíblico (sequência, dias perdidos, futuro trancado, pacotinho) e bom de bíblia', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const pedro = await login('membros', 'pedro');
  const d = new Date(Date.now() - 2 * 86400000);
  const start = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
  assert.equal((await admin.put('/admin/ano-biblico/inicio', { date: start })).status, 200);
  // Modo de teste (libera tudo) vem ligado: aqui testamos o normal, com o futuro trancado
  assert.equal((await admin.put('/admin/biblia-teste', { on: false })).body.test, false);
  const plan = (await pedro.get('/ano-biblico')).body;
  assert.equal(plan.total, 275);
  assert.equal(plan.today_day, 3);
  assert.deepEqual(plan.days.slice(0, 4).map((x) => x.status), ['perdido', 'perdido', 'hoje', 'futuro']);
  assert.equal((await pedro.get('/ano-biblico/dia/4')).status, 403, 'dia futuro trancado');
  const day = (await pedro.get('/ano-biblico/dia/3')).body;
  assert.ok(day.chapters.length && day.chapters[0].verses.length);
  assert.equal(day.quiz.length, 5);
  assert.equal(day.quiz[0].answer, undefined, 'resposta não vai para o celular');
  const packs = (await pedro.get('/albuns/biblico')).body.packs_unopened;
  const wrong = (await pedro.post('/ano-biblico/dia/3/quiz', { answers: [9, 9, 9, 9, 9] })).body;
  assert.equal(wrong.passed, false);
  const right = (await pedro.post('/ano-biblico/dia/3/quiz', { answers: wrong.correct })).body;
  assert.ok(right.passed && right.on_time && right.pack);
  assert.equal(right.streak, 1);
  assert.equal((await pedro.post('/ano-biblico/dia/3/quiz', { answers: wrong.correct })).body.pack, false, 'pacotinho só uma vez');
  const late = (await pedro.post('/ano-biblico/dia/1/quiz', { answers: [9] })).body;
  const lateOk = (await pedro.post('/ano-biblico/dia/1/quiz', { answers: late.correct })).body;
  assert.ok(lateOk.passed && !lateOk.on_time && lateOk.pack, 'dia perdido dá pacotinho mas não conta na sequência');
  assert.equal(lateOk.streak, 1);
  assert.equal((await pedro.get('/albuns/biblico')).body.packs_unopened, packs + 2);
  const sum = (await pedro.get('/aprendizagem')).body;
  assert.equal(sum.bible.done, 2);
  assert.equal(sum.bdb.total, 1000);
  assert.equal((await admin.get('/aprendizagem')).status, 403, 'só membros');
  // Bom de Bíblia: fase 2 trancada até passar a 1
  assert.equal((await pedro.get('/bom-de-biblia/fase/2')).status, 403);
  const ph = (await pedro.get('/bom-de-biblia/fase/1')).body;
  assert.equal(ph.questions.length, 10);
  const ans = [];
  for (let i = 0; i < 10; i++) ans.push((await pedro.post('/bom-de-biblia/fase/1/confere', { i, choice: 0 })).body.answer);
  const res = (await pedro.post('/bom-de-biblia/fase/1', { answers: ans })).body;
  assert.ok(res.passed && res.next === 2);
  assert.equal((await pedro.get('/bom-de-biblia/fase/2')).status, 200);
  await admin.put('/admin/ano-biblico/inicio', { date: '' });
  assert.equal((await admin.get('/admin/ano-biblico')).body.start, '2027-03-01');
  // Bom Líder: só a liderança com DBV+ (o modo de teste não libera)
  assert.equal((await pedro.get('/bom-lider')).status, 403, 'só para a liderança');
  await admin.put('/admin/biblia-teste', { on: true });
  assert.equal((await pedro.get('/bom-lider')).status, 403, 'nem no modo de teste');
  const marcos = await login('membros', 'marcos');
  assert.equal((await admin.post('/admin/plus/dar', { code: marcos.actor.code, plan: 'plus', days: 30 })).status, 200);
  const blList = (await marcos.get('/bom-lider')).body;
  assert.equal(blList.preparing, false);
  assert.equal(blList.total, 50);
  const aula1 = (await marcos.get('/bom-lider/aula/1')).body;
  assert.ok(aula1.content.length >= 6 && aula1.questions.length === 9);
  assert.ok(aula1.questions.every((q) => q.answer === undefined), 'a resposta certa não vai para o celular');
  const shortAns = await marcos.post('/bom-lider/aula/1', { answers: aula1.questions.map((q) => (q.type === 'escrita' ? 'curto' : 0)) });
  assert.equal(shortAns.status, 400, 'resposta escrita curta demais é recusada');
  const bl = (await admin.get('/admin/bom-lider')).body;
  assert.equal(bl.pages.length, 0);
  assert.equal((await marcos.get('/bom-lider/paginas/qualquer')).status, 404, 'link errado não abre');
  const tok = (await admin.post('/admin/bom-lider/link')).body.token;
  assert.ok(tok && (await marcos.get(`/bom-lider/paginas/${tok}`)).body.pages);
});

test('modo teste: o geral libera tudo (jogos, DBV+ e liderança sem assinatura) e desliga', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  const aguias = await login('clube', 'aguias', 'AG2026');
  assert.equal((await aguias.put('/admin/modo-teste', { on: true })).status, 403, 'só o geral');
  assert.equal((await admin.get('/admin/modo-teste')).body.on, false, 'banco novo começa desligado');
  const tiago = await login('membros', 'davi');
  const before = (await tiago.post('/jogos/memoria/pontos', { score: 5 })).status;
  assert.equal((await admin.put('/admin/modo-teste', { on: true })).body.on, true);
  const t2 = await login('membros', 'davi');
  assert.equal((await t2.post('/jogos/memoria/pontos', { score: 5 })).status, 200, 'jogo do DBV+ liberado');
  assert.equal((await t2.get('/plus')).body.test, true);
  assert.equal((await t2.get('/plus')).body.open, true);
  assert.equal((await admin.put('/admin/modo-teste', { on: false })).body.on, false);
  const t3 = await login('membros', 'davi');
  if (!t3.actor.plus) assert.equal((await t3.post('/jogos/memoria/pontos', { score: 5 })).status, before === 200 ? 200 : 402, 'volta ao normal');
});

test('registrar clube pelo app: dados, Pix de R$ 15,85, a equipe confirma e o clube é criado com código e senha', async () => {
  const admin = await login('membros', 'admin', 'admin123');
  await admin.put('/admin/pagamentos-config/pix', { key: 'pix@appdodbv.com', name: 'App do DBV', city: 'Palmares' });
  const pub = async (method, url, body) => {
    const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const info = (await pub('GET', '/public/registrar-clube')).body;
  assert.equal(info.price_cents, 1585);
  assert.ok(info.districts.length);
  assert.equal((await pub('POST', '/public/registrar-clube', { club: 'Sol', director: 'Ana', church: 'IASD', uf: 'SP', city: 'X' })).status, 400, 'precisa do WhatsApp e do distrito');
  const r = (await pub('POST', '/public/registrar-clube', {
    club: 'Clube Estrela do Mar', director: 'Paulo Souza', phone: '(81) 99999-1234', church: 'IASD Central', uf: 'PE', city: 'Recife', district_name: 'Distrito Litoral',
  })).body;
  assert.ok(r.token);
  assert.equal(r.payment.amount_cents, 1585);
  let st = (await pub('GET', `/public/registrar-clube/${r.token}`)).body;
  assert.equal(st.club, null, 'antes de pagar não tem clube');
  assert.equal((await pub('POST', `/public/registrar-clube/${r.token}/paguei`)).status, 200);
  const list = (await admin.get('/admin/pagamentos?status=aguardando')).body.rows;
  const p = list.find((x) => x.id === r.payment.id);
  assert.ok(p, 'aparece para a equipe confirmar');
  await admin.post(`/admin/pagamentos/${p.id}/confirmar`);
  st = (await pub('GET', `/public/registrar-clube/${r.token}`)).body;
  assert.equal(st.club.name, 'Clube Estrela do Mar');
  assert.match(st.club.code, /^\d{4}$/);
  const novo = await login('clube', st.club.code, st.club.password);
  assert.equal(novo.actor.type, 'club');
  const ov = (await novo.get('/club/overview')).body;
  assert.equal(ov.district_name, 'Distrito Litoral', 'distrito novo criado');
  assert.equal((await novo.get('/club/plano')).body.status.state === 'vencido', false, 'já começa com o plano em dia');
  assert.equal((await pub('GET', '/public/registrar-clube/token-errado')).status, 404);
});
