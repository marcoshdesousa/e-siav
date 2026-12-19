// Requisitos do I Distripori Palmares: cadastro, login, envios, prazos, avaliação e ranking.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 4900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}/api/distripori`;
let server;
let dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-'));
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, JWT_SECRET: 'test', ADMIN_PASSWORD: 'admin123', DISTRIPORI_SENHA: 'org2027', PUSH_OFF: '1' },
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
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + p, { method, headers, body: body && !(body instanceof FormData) ? JSON.stringify(body) : body });
  return { status: r.status, body: await r.json().catch(() => null) };
};
// JPG mínimo (só para o tipo do arquivo).
const jpg = () => new Blob([Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex')], { type: 'image/jpeg' });
function envio({ files = 1, links = [], membro, texto, datas, substitui } = {}) {
  const fd = new FormData();
  const itens = [];
  for (let i = 0; i < files; i++) { fd.append(`f${i}`, jpg(), `foto${i}.jpg`); itens.push({ tipo: 'arquivo', campo: `f${i}`, data: datas?.[i] }); }
  for (const url of links) itens.push({ tipo: 'link', url });
  fd.append('itens', JSON.stringify(itens));
  if (membro) fd.append('membro', membro);
  if (texto) fd.append('texto', texto);
  if (substitui) fd.append('substitui', String(substitui));
  return fd;
}
let info; let reqs; let admin; let tok;

let pin;
test('cadastro: clubes, senha de 4 números sorteada, sem repetir clube + unidade, e login', async () => {
  info = (await call('/info')).body;
  assert.deepEqual(info.clubes.map((c) => c.nome), ['Estrela Guia', 'Alfa', 'Titânio', 'Querubins', 'Astros de Luz', 'Samuel Snow']);
  const club = info.clubes[1].id;
  const r = (await call('/cadastro', { method: 'POST', body: { club_id: club, unidade: 'Águias' } })).body;
  tok = r.token; pin = r.senha;
  assert.ok(tok);
  assert.match(pin, /^\d{4}$/, 'senha de 4 números');
  assert.equal((await call('/cadastro', { method: 'POST', body: { club_id: club, unidade: 'unidade aguias' } })).status, 409, 'mesmo clube + unidade');
  assert.equal((await call('/login', { method: 'POST', body: { club_id: club, unidade: 'aguias', senha: '0000' } })).status, 401);
  assert.ok((await call('/login', { method: 'POST', body: { club_id: club, unidade: 'ÁGUIAS', senha: pin } })).body.token);
  const me = (await call('/eu', { token: tok })).body;
  reqs = me.requisitos;
  assert.equal(reqs.length, 8);
  assert.deepEqual(reqs.map((r) => r.pontos), [1000, 1000, 1000, 1000, 500, 200, 500, 500]);
  assert.deepEqual(reqs.slice(0, 3).map((r) => [r.pix_chave, r.valor_centavos, r.max_envios]),
    [['acoliabrasil@gmail.com', 2000, 1], ['acoliabrasil@gmail.com', 2000, 1], ['acoliabrasil@gmail.com', 2000, 3]], 'Pix de R$ 20; 1 capitão, 1 secretário, até 3 conselheiros');
});

test('envios: arquivos exigidos, inscrições somando, @ do perfil, datas e só reenvia recusado', async () => {
  const [capitaes, , , encontro, , insta, doisVideos, reunioes] = reqs;
  assert.equal((await call(`/envio/${capitaes.id}`, { method: 'POST', token: tok, body: envio() })).status, 400, 'falta o nome do membro');
  assert.equal((await call(`/envio/${capitaes.id}`, { method: 'POST', token: tok, body: envio({ membro: 'Ana Souza' }) })).status, 200);
  assert.equal((await call(`/envio/${capitaes.id}`, { method: 'POST', token: tok, body: envio({ membro: 'Pedro Lima' }) })).status, 409, '1 capitão por unidade');
  assert.equal((await call('/eu', { token: tok })).body.pontos, 1000, 'inscreveu, já pontua');
  const cons = reqs[2];
  for (const n of ['Carla Dias', 'João Reis', 'Rita Melo']) assert.equal((await call(`/envio/${cons.id}`, { method: 'POST', token: tok, body: envio({ membro: n }) })).status, 200);
  assert.equal((await call(`/envio/${cons.id}`, { method: 'POST', token: tok, body: envio({ membro: 'Quarto Nome' }) })).status, 409, 'conselheiros: até 3');
  assert.equal((await call('/eu', { token: tok })).body.pontos, 4000);
  assert.equal((await call(`/envio/${doisVideos.id}`, { method: 'POST', token: tok, body: envio({ files: 0, links: ['https://instagram.com/p/1'] }) })).status, 400, '1 de 2 não envia');
  assert.equal((await call(`/envio/${doisVideos.id}`, { method: 'POST', token: tok, body: envio({ files: 0, links: ['https://instagram.com/p/1', 'https://instagram.com/p/2'] }) })).status, 200);
  assert.equal((await call(`/envio/${doisVideos.id}`, { method: 'POST', token: tok, body: envio({ files: 1 }) })).status, 400, 'vídeo não aceita foto');
  assert.equal((await call(`/envio/${insta.id}`, { method: 'POST', token: tok, body: envio() })).status, 400, 'falta o @');
  assert.equal((await call(`/envio/${insta.id}`, { method: 'POST', token: tok, body: envio({ texto: '@aguias.dbv' }) })).status, 200);
  assert.equal((await call(`/envio/${reunioes.id}`, { method: 'POST', token: tok, body: envio({ files: 2 }) })).status, 400, 'falta a data');
  assert.equal((await call(`/envio/${reunioes.id}`, { method: 'POST', token: tok, body: envio({ files: 2, datas: ['2027-02-01', '2027-02-20'] }) })).status, 200);
  assert.equal((await call(`/envio/${encontro.id}`, { method: 'POST', token: tok, body: envio() })).status, 200);
  // Enviado (ainda sem avaliação): a unidade pode alterar.
  assert.equal((await call(`/envio/${encontro.id}`, { method: 'POST', token: tok, body: envio() })).status, 200, 'altera o enviado');
  const me = (await call('/eu', { token: tok })).body;
  assert.equal(me.requisitos[3].envios.length, 1, 'troca, não duplica');
});

test('organização: senha, aprovar soma pontos, recusar com motivo e a unidade reenvia', async () => {
  assert.equal((await call('/admin/painel')).status, 401);
  assert.equal((await call('/admin/login', { method: 'POST', body: { senha: 'x' } })).status, 401);
  admin = (await call('/admin/login', { method: 'POST', body: { senha: 'org2027' } })).body.token;
  let p = (await call('/admin/painel', { token: admin })).body;
  assert.equal(p.envios.length, 8);
  const caps = p.envios.filter((s) => s.req_id === reqs[0].id);
  for (const s of caps) await call(`/admin/envio/${s.id}`, { method: 'POST', token: admin, body: { acao: 'aprovar' } });
  const enc = p.envios.find((s) => s.req_id === reqs[3].id);
  assert.equal((await call(`/admin/envio/${enc.id}`, { method: 'POST', token: admin, body: { acao: 'recusar' } })).status, 400, 'motivo obrigatório');
  await call(`/admin/envio/${enc.id}`, { method: 'POST', token: admin, body: { acao: 'recusar', motivo: 'A foto não mostra o conselheiro' } });
  let me = (await call('/eu', { token: tok })).body;
  // Capitão aprovado (1.000) + 3 conselheiros que já contam (3.000); os outros esperam a aprovação.
  assert.equal(me.pontos, 4000);
  // Recusar uma inscrição que já contava tira os pontos dela.
  const cons1 = p.envios.find((s) => s.req_id === reqs[2].id);
  await call(`/admin/envio/${cons1.id}`, { method: 'POST', token: admin, body: { acao: 'recusar', motivo: 'Comprovante ilegível' } });
  me = (await call('/eu', { token: tok })).body;
  assert.equal(me.pontos, 3000, 'recusada sai dos pontos');
  assert.equal(me.requisitos[3].envios[0].motivo, 'A foto não mostra o conselheiro');
  assert.equal((await call(`/envio/${reqs[3].id}`, { method: 'POST', token: tok, body: envio({ substitui: enc.id }) })).status, 200, 'reenvia o recusado');
  const capAprovado = caps[0].id;
  assert.equal((await call(`/envio/${reqs[0].id}`, { method: 'POST', token: tok, body: envio({ membro: 'Ana Souza', substitui: capAprovado }) })).status, 409, 'aprovado não muda');
  p = (await call('/admin/painel', { token: admin })).body;
  assert.equal(p.unidades[0].pontos, 3000);
  // Arquivo: a organização vê; outra unidade não.
  const foto = p.envios.find((s) => s.itens[0]?.arquivo).itens[0].arquivo;
  assert.equal((await fetch(`${BASE}/arquivo/${foto}?t=${admin}`)).status, 200);
  const outra = (await call('/cadastro', { method: 'POST', body: { club_id: info.clubes[0].id, unidade: 'Leões' } })).body.token;
  assert.equal((await fetch(`${BASE}/arquivo/${foto}?t=${outra}`)).status, 403);
});

test('prazo encerrado trava; organização edita requisito, redefine senha; unidades sem limite', async () => {
  const r = reqs[4];
  await call('/admin/requisito', { method: 'POST', token: admin, body: { ...r, prazo: '2020-01-01' } });
  const me = (await call('/eu', { token: tok })).body;
  assert.equal(me.requisitos[4].encerrado, true);
  assert.equal((await call(`/envio/${r.id}`, { method: 'POST', token: tok, body: envio({ files: 0, links: ['https://x.com/v'] }) })).status, 409, 'prazo encerrado');
  const novo = (await call('/admin/requisito', { method: 'POST', token: admin, body: { titulo: 'GOG 2.0: desafio 1', pontos: 300, prazo: '2027-04-30', qtd_arquivos: 1, aceita: ['foto'], modo: 'unico' } })).body;
  assert.ok(novo.id);
  const u = (await call('/admin/painel', { token: admin })).body.unidades.find((x) => x.nome === 'Águias');
  const nova = (await call(`/admin/unidade/${u.id}/senha`, { method: 'POST', token: admin })).body.senha;
  assert.match(nova, /^\d{4}$/);
  assert.equal((await call('/eu', { token: tok })).status, 401, 'sai dos aparelhos');
  assert.ok((await call('/login', { method: 'POST', body: { club_id: info.clubes[1].id, unidade: 'Águias', senha: nova } })).body.token);
  // Sem limite de unidades: 20 cadastram e nenhuma senha se repete.
  for (let i = 0; i < 19; i++) assert.equal((await call('/cadastro', { method: 'POST', body: { club_id: info.clubes[i % 6].id, unidade: `Unidade ${i + 10}` } })).status, 200);
  const senhas = (await call('/admin/painel', { token: admin })).body.unidades.map((x) => x.senha);
  assert.equal(senhas.length, 21);
  assert.equal(new Set(senhas).size, 21, 'nenhuma senha repetida');
  assert.equal((await call('/info')).body.vagas, undefined, 'não mostra vagas');
});
