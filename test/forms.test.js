// Formulários públicos: responder sem login (nome + clube) e o administrador geral vê as respostas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 4700 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/api`;
let server;
let dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbv-forms-'));
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, JWT_SECRET: 'test', SEED_DEMO: '1', ADMIN_PASSWORD: 'admin123' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (d) => String(d).includes('rodando') && resolve());
    server.on('exit', (c) => reject(new Error('server exited ' + c)));
  });
});
after(() => { server?.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const call = async (method, url, body, cookie) => {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};

test('formulário da avaliação 2026: responde sem login e o geral vê as respostas', async () => {
  const f = (await call('GET', '/public/formularios/avaliacao-2026')).body;
  assert.equal(f.questions.length, 6);
  assert.ok(f.clubs.includes('Clube Samuel Snow'));
  const ok = ['sim', 'nao', 'sim'];
  const answers = [5, 'Mais eventos', ...ok, 'Paz e união'];
  assert.equal((await call('POST', '/public/formularios/avaliacao-2026', { name: 'Maria Souza', club: '', answers })).status, 400, 'precisa do clube');
  assert.equal((await call('POST', '/public/formularios/avaliacao-2026', { name: 'Maria Souza', club: 'Clube Alfa', answers: [9, ...answers.slice(1)] })).status, 400, 'estrelas de 1 a 5');
  assert.equal((await call('POST', '/public/formularios/avaliacao-2026', { name: 'Maria Souza', club: 'Clube Alfa', answers })).status, 200);
  assert.equal((await call('POST', '/public/formularios/avaliacao-2026', { name: 'João Silva', club: 'Outro', club_other: 'Clube Pioneiros', answers })).status, 200);
  const login = await fetch(BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'membros', username: 'admin', password: 'admin123' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const list = (await call('GET', '/admin/formularios', null, cookie)).body;
  const form = list.find((x) => x.slug === 'avaliacao-2026');
  assert.equal(form.responses, 2);
  const res = (await call('GET', `/admin/formularios/${form.id}/respostas`, null, cookie)).body;
  assert.deepEqual(res.responses.map((r) => r.club).sort(), ['Clube Alfa', 'Clube Pioneiros']);
  // Editar em andamento: o link não muda, as respostas antigas ficam com as perguntas antigas e quem
  // já estava com o formulário aberto (versão 1) ainda consegue enviar.
  const qs = res.form.questions;
  const edited = (await call('PUT', `/admin/formularios/${form.id}/editar`, {
    title: 'Avaliação 2026 (nova)', clubs: res.form.clubs,
    questions: [{ ...qs[0], q: 'Que nota você dá para o distrito em 2026?' }, ...qs.slice(1, 5), { type: 'texto', q: 'Um recado para a diretoria' }],
  }, cookie)).body;
  assert.equal(edited.slug, 'avaliacao-2026', 'o link não muda');
  assert.equal(edited.version, 2);
  assert.equal(edited.questions[0].id, qs[0].id, 'mesma pergunta (texto novo)');
  const pub = (await call('GET', '/public/formularios/avaliacao-2026')).body;
  assert.equal(pub.title, 'Avaliação 2026 (nova)');
  assert.equal((await call('POST', '/public/formularios/avaliacao-2026', { name: 'Ana Velha', club: 'Clube Alfa', answers, version: 1 })).status, 200, 'versão antiga ainda envia');
  assert.equal((await call('POST', '/public/formularios/avaliacao-2026', { name: 'Ana Nova', club: 'Clube Alfa', answers: [4, 'Mais eventos', 'sim', 'sim', 'nao', 'Parabéns!'], version: 2 })).status, 200);
  const after = (await call('GET', `/admin/formularios/${form.id}/respostas`, null, cookie)).body.responses;
  assert.equal(after.length, 4, 'nenhuma resposta sumiu');
  const maria = after.find((x) => x.name === 'Maria Souza');
  assert.equal(maria.questions[0].q, 'Como você avalia a organização do Distrito Palmares em 2026?', 'resposta antiga com a pergunta antiga');
  assert.equal(after.find((x) => x.name === 'Ana Nova').questions[5].q, 'Um recado para a diretoria');
  // Encerrado: não recebe mais.
  await call('PUT', `/admin/formularios/${form.id}`, { active: false }, cookie);
  assert.equal((await call('POST', '/public/formularios/avaliacao-2026', { name: 'Ana Lima', club: 'Clube Alfa', answers })).status, 400);
  // Criar outro.
  const novo = (await call('POST', '/admin/formularios', { title: 'Campori 2027', clubs: ['Clube Alfa'], questions: [{ type: 'escolha', q: 'Qual dia?', options: ['Sexta', 'Sábado'] }] }, cookie)).body;
  assert.equal(novo.slug, 'campori-2027');
  assert.equal((await call('GET', '/admin/formularios')).status, 401, 'só o administrador');
});

const cookieOf = async (mode, username, password) => {
  const r = await fetch(BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode, username, password }) });
  return r.headers.get('set-cookie').split(';')[0];
};

test('clube cria o próprio formulário; a resposta já fica com o nome do clube; unidade não cria', async () => {
  const aguias = await cookieOf('clube', 'aguias', 'AG2026');
  const f = (await call('POST', '/club/formularios', { title: 'Acampamento das Águias', clubs: [], questions: [{ type: 'simnao', q: 'Vai ao acampamento?' }] }, aguias)).body;
  assert.ok(f.id && f.slug);
  const pub = (await call('GET', `/public/formularios/${f.slug}`)).body;
  assert.ok(pub.club_fixed, 'clube fixo: não pergunta o clube');
  assert.equal((await call('POST', `/public/formularios/${f.slug}`, { name: 'Lucas Prado', answers: ['sim'], version: pub.version })).status, 200);
  const res = (await call('GET', `/club/formularios/${f.id}/respostas`, null, aguias)).body;
  assert.equal(res.responses[0].club, pub.club_fixed);
  // Cada um vê só os seus.
  const lista = (await call('GET', '/club/formularios', null, aguias)).body;
  assert.deepEqual(lista.map((x) => x.id), [f.id]);
  const leoes = await cookieOf('clube', 'leoes', 'LE2026');
  assert.equal((await call('GET', `/club/formularios/${f.id}/respostas`, null, leoes)).status, 404);
  assert.equal((await call('GET', '/club/formularios', null, leoes)).body.length, 0);
  const admin = await cookieOf('membros', 'admin', 'admin123');
  assert.ok(!(await call('GET', '/admin/formularios', null, admin)).body.some((x) => x.id === f.id));
  // Unidade não cria formulário.
  const unit = await cookieOf('clube', '4821', 'FA1111');
  assert.equal((await call('POST', '/club/formularios', { title: 'X', questions: [{ type: 'texto', q: 'Oi?' }] }, unit)).status, 403);
});

test('antes de começar: só o nome, nome e clube, nome e distrito, ou distrito e os clubes dele (escritos por quem criou)', async () => {
  const admin = await cookieOf('membros', 'admin', 'admin123');
  const q = [{ type: 'simnao', q: 'Gostou?' }];
  const so = (await call('POST', '/admin/formularios', { title: 'Só nome', ask: 'nome', questions: q }, admin)).body;
  assert.equal((await call('GET', `/public/formularios/${so.slug}`)).body.ask, 'nome');
  assert.equal((await call('POST', `/public/formularios/${so.slug}`, { name: 'Marcos Silva', answers: ['sim'] })).status, 200, 'sem clube');
  // Precisa da lista: pelo menos um clube, um distrito, e cada distrito com clube.
  assert.equal((await call('POST', '/admin/formularios', { title: 'Sem clubes', ask: 'clube', clubs: [], questions: q }, admin)).status, 400);
  assert.equal((await call('POST', '/admin/formularios', { title: 'Sem distrito', ask: 'distrito', districts: [], questions: q }, admin)).status, 400);
  assert.equal((await call('POST', '/admin/formularios', { title: 'Distrito vazio', ask: 'distrito', districts: [{ name: 'Distrito 1', clubs: [] }], questions: q }, admin)).status, 400);
  const districts = [{ name: 'Distrito 1', clubs: ['Clube A', 'Clube B'] }, { name: 'Distrito 2', clubs: ['Clube C'] }];
  const di = (await call('POST', '/admin/formularios', { title: 'Com distrito', ask: 'distrito', districts, questions: q }, admin)).body;
  const p2 = (await call('GET', `/public/formularios/${di.slug}`)).body;
  assert.deepEqual(p2.districts, districts, 'os distritos e clubes que quem criou escreveu');
  assert.equal((await call('POST', `/public/formularios/${di.slug}`, { name: 'Marcos Silva', club: 'Clube C', answers: ['sim'] })).status, 400, 'precisa do distrito');
  assert.equal((await call('POST', `/public/formularios/${di.slug}`, { name: 'Marcos Silva', district: 'Distrito 2', club: 'Clube C', answers: ['sim'] })).status, 200);
  assert.equal((await call('POST', `/public/formularios/${di.slug}`, { name: 'Ana Lima', district: 'Outro', district_other: 'Distrito Norte', club: 'Outro', club_other: 'Clube Sol', answers: ['nao'] })).status, 200);
  const res = (await call('GET', `/admin/formularios/${di.id}/respostas`, null, admin)).body.responses;
  assert.deepEqual(res.map((r) => [r.district, r.club]).sort(), [['Distrito 2', 'Clube C'], ['Distrito Norte', 'Clube Sol']].sort());
  // Só distrito: não pergunta o clube.
  const ds = (await call('POST', '/admin/formularios', { title: 'Só distrito', ask: 'distrito_so', districts: [{ name: 'Distrito 1' }], questions: q }, admin)).body;
  assert.equal((await call('POST', `/public/formularios/${ds.slug}`, { name: 'Lia Souza', district: 'Distrito 1', answers: ['sim'] })).status, 200);
  const r2 = (await call('GET', `/admin/formularios/${ds.id}/respostas`, null, admin)).body.responses[0];
  assert.deepEqual([r2.district, r2.club], ['Distrito 1', '']);
  // Sugestão: os distritos do app.
  assert.ok((await call('GET', '/admin/formularios-distritos', null, admin)).body.length);
});

test('palpite do Distripori: só os clubes do Palmares, resposta curta e mensagem própria no fim', async () => {
  const f = (await call('GET', '/public/formularios/palpite-distripori')).body;
  assert.equal(f.ask, 'clube');
  assert.equal(f.no_other, true);
  assert.deepEqual(f.clubs, ['Clube Estrela Guia', 'Clube Titânio', 'Clube Samuel Snow', 'Clube Querubins', 'Clube Astro de Luz', 'Clube Alfa']);
  assert.deepEqual(f.questions.map((q) => q.type), ['curto', 'curto', 'curto']);
  assert.match(f.end_message, /equipe distrital/);
  const ok = { name: 'Marcos Henrique', club: 'Clube Alfa', answers: ['Águias', '(81) 99999-0000', 'Acampamento   da Fé'], version: f.version };
  assert.equal((await call('POST', '/public/formularios/palpite-distripori', { ...ok, club: 'Outro', club_other: 'Clube X' })).status, 400, 'sem Outro');
  assert.equal((await call('POST', '/public/formularios/palpite-distripori', { ...ok, answers: ['Águias', '', 'X'] })).status, 400, 'precisa do contato');
  assert.equal((await call('POST', '/public/formularios/palpite-distripori', ok)).status, 200);
  const login = await fetch(BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'membros', username: 'admin', password: 'admin123' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const list = (await call('GET', '/admin/formularios', null, cookie)).body;
  const pal = list.find((x) => x.slug === 'palpite-distripori');
  const res = (await call('GET', `/admin/formularios/${pal.id}/respostas`, null, cookie)).body.responses;
  assert.deepEqual([res[0].name, res[0].club, res[0].answers[2]], ['Marcos Henrique', 'Clube Alfa', 'Acampamento da Fé']);
});
