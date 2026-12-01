// Prova NR-22: critérios de aceite do servidor (nota, tempo, anti-cola, tentativas e painel).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = 4800 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/api/nr22/rpc/`;
let server;
let dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr22-'));
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, JWT_SECRET: 'test', ADMIN_PASSWORD: 'admin123', NR22_GABARITO: 'BBCCCBD', PUSH_OFF: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (d) => String(d).includes('rodando') && resolve());
    server.on('exit', (c) => reject(new Error('server exited ' + c)));
  });
});
after(() => { server?.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const rpc = async (fn, args = {}) => {
  const r = await fetch(BASE + fn, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  return { status: r.status, body: await r.json() };
};
const db = (fn) => { const d = new DatabaseSync(path.join(dataDir, 'dbv.sqlite')); try { return fn(d); } finally { d.close(); } };
let token;
const key = new Map();

test('admin: bcrypt, sem login não acessa, login e gabarito', async () => {
  assert.equal((await rpc('admin_overview')).body.error, 'nao_autorizado');
  assert.match(db((d) => d.prepare('SELECT senha_hash FROM nr22_admins').get().senha_hash), /^\$2[aby]\$/);
  token = (await rpc('admin_login', { p_usuario: '051531', p_senha: '051531' })).body.token;
  assert.equal(token.length, 64);
  for (const q of (await rpc('admin_questions', { p_token: token })).body) key.set(q.id, q[`alt_${q.correta.toLowerCase()}`]);
  assert.equal(key.size, 7);
});

test('tela inicial: nome com uma palavra ou número é recusado; info com 7 questões', async () => {
  const info = (await rpc('quiz_info')).body;
  assert.deepEqual([info.total, info.duracao, info.minimo, info.configurado], [7, 10, 70, true]);
  assert.equal((await rpc('quiz_start', { p_nome: 'Ana', p_device: 'x' })).body.error, 'nome_invalido');
  assert.equal((await rpc('quiz_start', { p_nome: 'Ana Silva2', p_device: 'x' })).body.error, 'nome_invalido');
  assert.equal((await rpc('quiz_start', { p_nome: 'A Silva', p_device: 'x' })).body.error, 'nome_invalido');
});

/** Responde: `right` questões certas (as primeiras) e o resto errado. */
async function answerAll(s, right) {
  for (const [i, q] of s.questoes.entries()) {
    const ok = q.opcoes.find((o) => o.texto === key.get(q.qid));
    const bad = q.opcoes.find((o) => o.texto !== key.get(q.qid));
    const r = await rpc('quiz_answer', { p_attempt: s.id, p_token: s.token, p_qid: q.qid, p_letra: (i < right ? ok : bad).letra });
    assert.equal(r.body.ok, true);
  }
}

test('prova: sem gabarito no início, ordem diferente a cada tentativa, 5 de 7 = 71% aprovado', async () => {
  const s1 = (await rpc('quiz_start', { p_nome: 'Ana Beatríz da Silva', p_device: 'dev-1' })).body;
  assert.equal(s1.questoes.length, 7);
  assert.ok(!JSON.stringify(s1).includes('"correta"'), 'sem gabarito');
  assert.ok(Date.parse(s1.prazo) - Date.parse(s1.agora) > 9.9 * 60e3);
  assert.equal((await rpc('quiz_answer', { p_attempt: s1.id, p_token: 'errado', p_qid: s1.questoes[0].qid, p_letra: 'A' })).status, 403, 'token errado');
  await answerAll(s1, 5);
  const r = (await rpc('quiz_finish', { p_attempt: s1.id, p_token: s1.token })).body;
  assert.deepEqual([r.status, r.acertos, r.porcentagem, r.aprovado], ['finalizada', 5, 71, true]);
  assert.equal(r.questoes.filter((q) => q.acertou).length, 5);
  assert.equal(r.questoes.filter((q) => !q.acertou).length, 2);
  // 2ª tentativa (mesmo nome com outro acento e maiúsculas): outra ordem.
  const s2 = (await rpc('quiz_start', { p_nome: 'ana beatriz DA silva', p_device: 'dev-1' })).body;
  assert.equal(s2.numero, 2);
  const sig = (s) => s.questoes.map((q) => q.qid + q.opcoes.map((o) => o.texto[0]).join('')).join('|');
  let differs = sig(s1) !== sig(s2);
  for (let i = 0; i < 4 && !differs; i++) differs = sig(s1) !== sig((await rpc('quiz_start', { p_nome: 'Outra Pessoa', p_device: 'dev-x' + i })).body);
  assert.ok(differs, 'embaralha');
  await rpc('quiz_finish', { p_attempt: s2.id, p_token: s2.token });
});

test('tempo: prazo vencido encerra como tempo esgotado e recusa resposta atrasada', async () => {
  const s = (await rpc('quiz_start', { p_nome: 'Carlos Souza', p_device: 'dev-2' })).body;
  await answerAll({ ...s, questoes: s.questoes.slice(0, 3) }, 3);
  db((d) => d.prepare('UPDATE nr22_attempts SET prazo = ? WHERE id = ?').run(new Date(Date.now() - 10e3).toISOString(), s.id));
  const late = (await rpc('quiz_answer', { p_attempt: s.id, p_token: s.token, p_qid: s.questoes[4].qid, p_letra: 'A' })).body;
  assert.equal(late.encerrada, true);
  assert.deepEqual([late.resultado.status, late.resultado.acertos, late.resultado.porcentagem, late.resultado.aprovado], ['tempo_esgotado', 3, 43, false]);
});

test('anti-cola: anula com motivo e evento; reaberta continua anulada; página reaberta anula', async () => {
  const s = (await rpc('quiz_start', { p_nome: 'Diego Lima', p_device: 'dev-3' })).body;
  const r = (await rpc('quiz_cheat', { p_attempt: s.id, p_token: s.token, p_tipo: 'aba', p_motivo: 'Troca de aba, de aplicativo ou minimização detectada' })).body;
  assert.deepEqual([r.status, r.porcentagem, r.aprovado, r.motivo], ['anulada_cola', 0, false, 'Troca de aba, de aplicativo ou minimização detectada']);
  assert.equal(db((d) => d.prepare('SELECT COUNT(*) n FROM nr22_cheat_events WHERE attempt_id = ?').get(s.id).n), 1);
  assert.equal((await rpc('quiz_lookup', { p_device: 'dev-3', p_attempt: s.id, p_token: s.token })).body.status, 'anulada_cola');
  const s2 = (await rpc('quiz_start', { p_nome: 'Diego Lima', p_device: 'dev-3' })).body;
  const back = (await rpc('quiz_lookup', { p_device: 'dev-3', p_attempt: s2.id, p_token: s2.token })).body;
  assert.equal(back.status, 'anulada_cola');
  assert.equal(back.motivo, 'Página fechada ou recarregada durante a prova');
});

test('painel: 1ª/2ª de 2, cartões, detalhe com horários, estatísticas e perguntas', async () => {
  const o = (await rpc('admin_overview', { p_token: token })).body;
  const ana = o.tentativas.filter((a) => a.nome.toLowerCase().includes('ana beatriz') || a.nome.includes('Ana Beatríz'));
  assert.deepEqual(ana.map((a) => `${a.numero} de ${a.vezes}`).sort(), ['1 de 2', '2 de 2']);
  assert.ok(o.cards.anulados >= 2 && o.cards.aprovados >= 1);
  const d = (await rpc('admin_attempt_detail', { p_token: token, p_id: ana.find((a) => a.numero === 1).id })).body;
  assert.equal(d.questoes.length, 7);
  assert.ok(d.questoes.every((q) => q.horario));
  assert.ok(o.estatisticas[0].counts);
  const n = (await rpc('admin_question_save', { p_token: token, p_enunciado: 'Pergunta nova?', p_a: '1', p_b: '2', p_c: '3', p_d: '4', p_correta: 'A' })).body;
  assert.ok(n.id);
  assert.equal((await rpc('admin_question_save', { p_token: token, p_enunciado: 'X', p_a: '1', p_b: '', p_c: '3', p_d: '4', p_correta: 'A' })).status, 400);
  await rpc('admin_question_active', { p_token: token, p_id: n.id, p_ativa: false });
  assert.equal((await rpc('quiz_info')).body.total, 7, 'desativada não entra');
});

test('painel: trocar senha, reiniciar e bloqueio depois de 5 senhas erradas', async () => {
  assert.equal((await rpc('admin_change_password', { p_token: token, p_atual: 'x', p_nova: '123456' })).body.error, 'senha_atual_errada');
  assert.equal((await rpc('admin_change_password', { p_token: token, p_atual: '051531', p_nova: '123' })).body.error, 'senha_curta');
  assert.equal((await rpc('admin_change_password', { p_token: token, p_atual: '051531', p_nova: 'nova123' })).body.ok, true);
  const r = (await rpc('admin_reset', { p_token: token })).body;
  assert.ok(r.apagadas > 0);
  assert.equal((await rpc('quiz_start', { p_nome: 'Ana Beatriz da Silva', p_device: 'dev-9' })).body.numero, 1, 'contagem recomeça');
  assert.equal((await rpc('admin_questions', { p_token: token })).body.length, 8, 'perguntas continuam');
  for (let i = 0; i < 4; i++) assert.equal((await rpc('admin_login', { p_usuario: '051531', p_senha: 'errada' })).body.error, `login_invalido:${4 - i}`);
  assert.equal((await rpc('admin_login', { p_usuario: '051531', p_senha: 'errada' })).body.error, 'bloqueado:5');
  assert.match((await rpc('admin_login', { p_usuario: '051531', p_senha: 'nova123' })).body.error, /^bloqueado/, 'bloqueado até com a senha certa');
});
