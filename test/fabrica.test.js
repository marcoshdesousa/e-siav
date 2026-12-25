// Fábrica de Líderes: inscrição (validações, idade mínima, total com taxa no servidor, WhatsApp repetido),
// Pix do App do DBV (pago sozinho), status, mensalidades, configurações e prazo encerrado.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 5000 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/api/fabrica`;
let server;
let dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-'));
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, JWT_SECRET: 'test', ADMIN_PASSWORD: 'admin123', FABRICA_SENHA: 'fab2027', PUSH_OFF: '1', SYNCPAY_FAKE: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (d) => String(d).includes('rodando') && resolve());
    server.on('exit', (c) => reject(new Error('server exited ' + c)));
  });
});
after(() => { server?.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const call = async (p, { method = 'GET', body, token } = {}) => {
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const insc = (over = {}) => call('/inscricao', { method: 'POST', body: {
  nome: 'Ana Souza', nascimento: nasc(25), whatsapp: '(62) 99999-0001', clube: 'Alfa', cargo: 'lideranca', todas_classes: 'sim', treinamento: 'nao', consentimento: true, ...over,
} });
const pagar = async (token) => {
  assert.equal((await call(`/inscricao/${token}/_simular`, { method: 'POST' })).status, 200);
  return (await call(`/inscricao/${token}`)).body;
};
let admin;
/** Data de nascimento de quem faz `anos` hoje (horário de Belém); `dias` > 0 = aniversário daqui a N dias. */
function nasc(anos, dias = 0) {
  const h = new Date(Date.now() - 3 * 3600e3 + dias * 864e5);
  const d = new Date(Date.UTC(h.getUTCFullYear() - anos, h.getUTCMonth(), h.getUTCDate()));
  return d.toISOString().slice(0, 10);
}

test('informações públicas e login do painel', async () => {
  const info = (await call('/info')).body;
  assert.equal(info.aberto, true);
  assert.equal(info.mensal, 500);
  assert.equal(info.treino, 1000);
  assert.equal(info.treino_de, 2000);
  assert.equal(info.taxa, 99);
  assert.equal(info.idade_min, 16);
  assert.equal(info.pagamento, true);
  assert.equal(info.prazo, '2027-01-10');
  assert.deepEqual(info.clubes, ['Estrela Guia', 'Alfa', 'Titânio', 'Querubins', 'Astros de Luz', 'Samuel Snow']);
  assert.equal((await call('/admin/login', { method: 'POST', body: { senha: 'errada' } })).status, 401);
  admin = (await call('/admin/login', { method: 'POST', body: { senha: 'fab2027' } })).body.token;
  assert.ok(admin);
  assert.equal((await call('/admin/painel')).status, 401, 'painel só com login');
});

test('validações com mensagens simples', async () => {
  const cases = [
    [{ nome: 'Ana' }, /nome completo/],
    [{ nascimento: 'abc' }, /nascimento/],
    [{ nascimento: '2001-02-30' }, /nascimento/],
    [{ nascimento: nasc(15) }, /16 anos completos/],
    [{ nascimento: nasc(16, 1) }, /16 anos completos/],
    [{ whatsapp: '9999' }, /WhatsApp/],
    [{ clube: 'Outro' }, /clube/],
    [{ cargo: 'diretor' }, /cargo/],
    [{ todas_classes: '' }, /classes/],
    [{ treinamento: '' }, /Treinamento/],
    [{ consentimento: false }, /concorda/],
  ];
  for (const [over, msg] of cases) {
    const r = await insc({ whatsapp: '(62) 98888-1111', ...over });
    assert.equal(r.status, 400, JSON.stringify(over));
    assert.match(r.body.error, msg);
  }
});

test('16 anos, com e sem treinamento: total com taxa calculado no servidor e Pix pago sozinho', async () => {
  // 16 anos, sem todas as classes, com treinamento: 5,00 + 10,00 + 0,99 (o total do navegador é ignorado)
  const a = await insc({ nome: 'Pedro Lima', nascimento: nasc(16), whatsapp: '62988880001', todas_classes: 'nao', classes: ['Amigo', 'Inventada'], treinamento: 'sim', total: 1 });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.total, 1599);
  assert.equal(a.body.codigo, 'FL-0001');
  assert.equal(a.body.status, 'pendente');
  assert.equal(a.body.proximo, '10/02/2027');
  assert.equal(a.body.grupo, null, 'link do grupo só depois de pagar');
  assert.equal(a.body.pagamento.amount_cents, 1599);
  assert.ok(a.body.pagamento.pix && a.body.pagamento.qr && a.body.pagamento.auto);

  // Quem só gerou o Pix não aparece no painel e não segura o WhatsApp
  let p = (await call('/admin/painel', { token: admin })).body;
  assert.equal(p.inscricoes.length, 0);
  assert.equal((await call('/whatsapp', { method: 'POST', body: { whatsapp: '62988880001' } })).body.existe, false);

  assert.equal((await pagar(a.body.token)).status, 'pago');
  p = (await call('/admin/painel', { token: admin })).body;
  const i = p.inscricoes[0];
  assert.equal(i.status, 'pago');
  assert.equal(i.idade, 16);
  assert.equal((await call(`/inscricao/${a.body.token}`)).body.grupo, 'https://chat.whatsapp.com/BHSQzB0q0njFhbPb5pP63S');
  assert.equal(i.pix, 'Pix pago');
  assert.deepEqual(i.classes, ['Amigo']);
  assert.equal(i.taxa_centavos, 99);
  assert.deepEqual(i.meses_pagos, ['2027-01'], '1ª mensalidade marcada sozinha');
  assert.equal(p.resumo.confirmado, 1500, 'valor confirmado sem a taxa');

  // WhatsApp repetido (com +55 também)
  assert.equal((await call('/whatsapp', { method: 'POST', body: { whatsapp: '+55 62 98888-0001' } })).body.existe, true);
  const dup = await insc({ whatsapp: '+55 (62) 98888-0001' });
  assert.equal(dup.status, 409);
  assert.match(dup.body.error, /já tem uma inscrição/);

  // Adulto, todas as classes, sem treinamento: 5,00 + 0,99
  const b = await insc({ nome: 'Lucas Martins', nascimento: nasc(30), whatsapp: '62988880002' });
  assert.equal(b.body.total, 599);
  assert.equal(b.body.pagamento.amount_cents, 599);
  // Tentou de novo antes de pagar: a tentativa antiga sai e vale a nova
  const b2 = await insc({ nome: 'Lucas Martins', nascimento: nasc(30), whatsapp: '62988880002', treinamento: 'sim' });
  assert.equal(b2.body.total, 1599);
  assert.equal((await call(`/inscricao/${b.body.token}`)).body.status, 'cancelado');
  assert.equal((await pagar(b2.body.token)).status, 'pago');
  p = (await call('/admin/painel', { token: admin })).body;
  assert.equal(p.resumo.total, 2);
  assert.equal(p.resumo.pagos, 2);
  assert.deepEqual(p.resumo.por_clube, { Alfa: 2 });
});

test('status manual, mensalidades e cancelamento libera o WhatsApp', async () => {
  const p = (await call('/admin/painel', { token: admin })).body;
  const id = p.inscricoes.find((i) => i.nome === 'Pedro Lima').id;
  assert.equal((await call('/admin/mensalidade', { method: 'PUT', token: admin, body: { id, mes: '2027-02', pago: true } })).status, 200);
  assert.equal((await call('/admin/mensalidade', { method: 'PUT', token: admin, body: { id, mes: '1999-01', pago: true } })).status, 400);
  let i = (await call('/admin/painel', { token: admin })).body.inscricoes.find((x) => x.id === id);
  assert.deepEqual(i.meses_pagos, ['2027-01', '2027-02']);
  assert.equal((await call(`/admin/inscricao/${id}/status`, { method: 'PUT', token: admin, body: { status: 'cancelado' } })).status, 200);
  i = (await call('/admin/painel', { token: admin })).body.inscricoes.find((x) => x.id === id);
  assert.equal(i.status, 'cancelado');
  assert.deepEqual(i.meses_pagos, ['2027-02']);
  assert.equal((await call('/whatsapp', { method: 'POST', body: { whatsapp: '62988880001' } })).body.existe, false);
  assert.equal((await call(`/admin/inscricao/${id}/status`, { method: 'PUT', token: admin, body: { status: 'xx' } })).status, 400);
});

test('configurações (taxa e valores), prazo encerrado e troca de senha', async () => {
  const cfg = (await call('/admin/painel', { token: admin })).body.config;
  assert.equal((await call('/admin/config', { method: 'PUT', token: admin, body: { ...cfg, mensal: 'abc', treino: '10', treino_de: '20', taxa: '0,99' } })).status, 400);
  assert.equal((await call('/admin/config', { method: 'PUT', token: admin, body: { ...cfg, mensal: '5', treino: '10', treino_de: '20', taxa: '0,99', grupo: 'https://exemplo.com' } })).status, 400);
  let r = await call('/admin/config', { method: 'PUT', token: admin, body: { ...cfg, grupo: 'https://chat.whatsapp.com/BHSQzB0q0njFhbPb5pP63S?s=cl&p=i', mensal: '6,00', treino: '10', treino_de: '20', taxa: '1,50' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await insc({ nome: 'Julia Rocha', whatsapp: '62988880003' })).body.total, 750);

  r = await call('/admin/config', { method: 'PUT', token: admin, body: { ...cfg, mensal: '5', treino: '10', treino_de: '20', taxa: '0,99', prazo: '2020-01-10' } });
  assert.equal(r.status, 200);
  assert.equal((await call('/info')).body.aberto, false);
  const closed = await insc({ whatsapp: '62988880004' });
  assert.equal(closed.status, 403);
  assert.match(closed.body.error, /encerradas/);

  assert.equal((await call('/admin/senha', { method: 'POST', token: admin, body: { atual: 'errada', nova: 'novasenha' } })).status, 400);
  assert.equal((await call('/admin/senha', { method: 'POST', token: admin, body: { atual: 'fab2027', nova: 'novasenha' } })).status, 200);
  assert.equal((await call('/admin/login', { method: 'POST', body: { senha: 'fab2027' } })).status, 401);
  assert.equal((await call('/admin/login', { method: 'POST', body: { senha: 'novasenha' } })).status, 200);
});
