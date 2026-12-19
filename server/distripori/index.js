// Requisitos – I Distripori Palmares: as unidades se cadastram (sem limite), entram e enviam os
// requisitos de pontuação; a organização avalia, vê o ranking e edita requisitos, prazos e clubes.
// Site próprio em /distripori (unidades) e /distripori/admin (organização); API em /api/distripori.
// Senha da organização: DISTRIPORI_SENHA no Render ou, sem ela, a mesma do administrador do App do
// DBV (ADMIN_PASSWORD). Depois de entrar, dá para trocar no painel.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { all, get, run, tx, PRIVATE_DIR } from '../db.js';

const FILES = path.join(PRIVATE_DIR, 'distripori');
fs.mkdirSync(FILES, { recursive: true });

run(`CREATE TABLE IF NOT EXISTS dp_clubs (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, ordem INTEGER NOT NULL DEFAULT 0, ativo INTEGER NOT NULL DEFAULT 1)`);
run(`CREATE TABLE IF NOT EXISTS dp_units (
  id INTEGER PRIMARY KEY, club_id INTEGER NOT NULL REFERENCES dp_clubs(id), nome TEXT NOT NULL, nome_norm TEXT NOT NULL,
  senha_hash TEXT NOT NULL, conselheiro TEXT, whatsapp TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE (club_id, nome_norm)
)`);
run(`CREATE TABLE IF NOT EXISTS dp_sessions (token TEXT PRIMARY KEY, unit_id INTEGER, admin INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), expira TEXT)`);
run(`CREATE TABLE IF NOT EXISTS dp_reqs (
  id INTEGER PRIMARY KEY, ordem INTEGER NOT NULL DEFAULT 0, titulo TEXT NOT NULL, descricao TEXT NOT NULL DEFAULT '',
  pontos INTEGER NOT NULL, prazo TEXT NOT NULL, modo TEXT NOT NULL DEFAULT 'unico' CHECK (modo IN ('unico','multiplo')),
  qtd_arquivos INTEGER NOT NULL DEFAULT 1, aceita TEXT NOT NULL DEFAULT 'foto', campo_texto TEXT, data_por_arquivo INTEGER NOT NULL DEFAULT 0,
  ativo INTEGER NOT NULL DEFAULT 1
)`);
run(`CREATE TABLE IF NOT EXISTS dp_subs (
  id INTEGER PRIMARY KEY, unit_id INTEGER NOT NULL REFERENCES dp_units(id) ON DELETE CASCADE, req_id INTEGER NOT NULL REFERENCES dp_reqs(id),
  status TEXT NOT NULL DEFAULT 'enviado' CHECK (status IN ('enviado','aprovado','recusado')),
  membro TEXT, texto TEXT, itens TEXT NOT NULL DEFAULT '[]', pontos INTEGER, motivo TEXT,
  enviado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), avaliado_em TEXT
)`);
run('CREATE INDEX IF NOT EXISTS idx_dp_subs_unit ON dp_subs(unit_id, req_id)');
// Inscrição paga no Pix (chave e valor aparecem para a unidade) e limite de inscrições por unidade.
// conta_ao_enviar: os pontos entram já na inscrição (a organização confere e, se recusar, saem).
for (const [col, def] of [['pix_chave', 'TEXT'], ['valor_centavos', 'INTEGER'], ['max_envios', 'INTEGER'], ['conta_ao_enviar', 'INTEGER NOT NULL DEFAULT 0']]) {
  if (!all('PRAGMA table_info(dp_reqs)').some((c) => c.name === col)) run(`ALTER TABLE dp_reqs ADD COLUMN ${col} ${def}`);
}
// Senha da unidade: 4 números sorteados pelo sistema, sem repetir entre as unidades (a organização vê).
if (!all('PRAGMA table_info(dp_units)').some((c) => c.name === 'senha')) run('ALTER TABLE dp_units ADD COLUMN senha TEXT');
run(`CREATE TABLE IF NOT EXISTS dp_settings (key TEXT PRIMARY KEY, value TEXT)`);

const setting = (k) => get('SELECT value FROM dp_settings WHERE key = ?', k)?.value ?? null;
/** A logo enviada no painel ou, sem ela, a do evento que já vem no site. */
const logoUrl = () => (setting('logo') ? '/api/distripori/logo' : '/distripori/assets/logo.webp');
const aviso = () => { const v = setting('aviso'); return v == null ? 'Novos requisitos no dia 23 de janeiro.' : v; };
const setSetting = (k, v) => run('INSERT INTO dp_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', k, v);

// Dados iniciais: os clubes e os 8 requisitos (só na primeira vez).
if (!get('SELECT 1 FROM dp_clubs LIMIT 1')) {
  ['Estrela Guia', 'Alfa', 'Titânio', 'Querubins', 'Astros de Luz', 'Samuel Snow'].forEach((n, i) => run('INSERT INTO dp_clubs (nome, ordem) VALUES (?, ?)', n, i + 1));
}
if (!get('SELECT 1 FROM dp_reqs LIMIT 1')) {
  const curso = (nome) => [`Curso de ${nome}`, `Envie o comprovante de inscrição (foto ou PDF) e o nome do membro. Cada inscrição soma 1.000 pontos.`, 1000, '2027-01-15', 'multiplo', 1, 'foto,pdf', null, 0];
  [
    curso('Capitães'), curso('Secretários de Unidade'), curso('Conselheiros'),
    ['Conselheiro no encontro de liderança', 'Encontro de liderança em 23/01/2027, na IASD Nova Conquista. Envie 1 foto do conselheiro no evento.', 1000, '2027-01-24', 'unico', 1, 'foto', null, 0],
    ['Vídeo da unidade divulgando o I Distripori Palmares', 'Envie 1 vídeo da unidade divulgando o I Distripori Palmares (o arquivo ou o link do post).', 500, '2027-02-15', 'unico', 1, 'video,link', null, 0],
    ['Instagram da unidade seguindo o @palmaresdbv', 'Informe o @ do perfil da unidade e envie 1 print mostrando que ela segue o @palmaresdbv.', 200, '2027-02-15', 'unico', 1, 'foto', '@ do Instagram da unidade', 0],
    ['2 vídeos no perfil para atrair pessoas', 'Dois vídeos no perfil da unidade ou do clube para atrair pessoas. Os 500 pontos valem pelos 2 juntos.', 500, '2027-03-15', 'unico', 2, 'video,link', null, 0],
    ['2 reuniões de alinhamento sobre o Distripori', 'Duas reuniões de alinhamento sobre o Distripori. Envie 1 foto de cada reunião, com a data de cada uma. Os 500 pontos valem pelas 2 juntas.', 500, '2027-03-15', 'unico', 2, 'foto', null, 1],
  ].forEach((r, i) => run(`INSERT INTO dp_reqs (ordem, titulo, descricao, pontos, prazo, modo, qtd_arquivos, aceita, campo_texto, data_por_arquivo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, i + 1, ...r));
}

// Cursos (pedido da organização): R$ 20 por inscrição no Pix, nome do participante e comprovante.
// O de Conselheiros vale até 2 inscrições por unidade (1.000 pontos cada).
if (!get(`SELECT 1 FROM dp_settings WHERE key = 'cursos-pix-v1'`)) {
  const PIX = 'acoliabrasil@gmail.com';
  const desc = (extra) => `Inscrição: R$ 20,00 por participante. Pague no Pix, escreva o nome do participante e anexe o comprovante de pagamento (foto ou PDF). ${extra}`;
  for (const [nome, extra, max] of [['Curso de Capitães', 'Cada inscrição vale 1.000 pontos.', null], ['Curso de Secretários de Unidade', 'Cada inscrição vale 1.000 pontos.', null],
    ['Curso de Conselheiros', 'Até 2 conselheiros por unidade: cada um vale 1.000 pontos (com 2, são 2.000).', 2]]) {
    run(`UPDATE dp_reqs SET descricao = ?, pix_chave = ?, valor_centavos = 2000, max_envios = ? WHERE titulo = ? AND modo = 'multiplo'`, desc(extra), PIX, max, nome);
  }
  run(`INSERT INTO dp_settings (key, value) VALUES ('cursos-pix-v1', '1')`);
}
// Cursos v2: 1 capitão e 1 secretário por unidade, até 3 conselheiros; inscreveu, já pontua.
if (!get(`SELECT 1 FROM dp_settings WHERE key = 'cursos-pix-v2'`)) {
  const desc = (extra) => `Toque em "Inscrever membro", pague R$ 20,00 no Pix, escreva o nome do participante e anexe o comprovante de pagamento. ${extra} Os pontos entram na hora; a organização confere depois.`;
  for (const [nome, extra, max] of [['Curso de Capitães', '1 capitão por unidade: 1.000 pontos.', 1], ['Curso de Secretários de Unidade', '1 secretário por unidade: 1.000 pontos.', 1],
    ['Curso de Conselheiros', 'Até 3 conselheiros por unidade: cada um vale 1.000 pontos.', 3]]) {
    run(`UPDATE dp_reqs SET descricao = ?, max_envios = ?, conta_ao_enviar = 1 WHERE titulo = ? AND modo = 'multiplo'`, desc(extra), max, nome);
    // Inscrições que já estavam esperando passam a contar.
    run(`UPDATE dp_subs SET pontos = (SELECT pontos FROM dp_reqs WHERE id = dp_subs.req_id) WHERE status = 'enviado' AND pontos IS NULL
      AND req_id IN (SELECT id FROM dp_reqs WHERE titulo = ? AND modo = 'multiplo')`, nome);
  }
  run(`INSERT INTO dp_settings (key, value) VALUES ('cursos-pix-v2', '1')`);
}
// Cursos v3: o texto não fala de quantidades (o limite continua valendo por trás).
if (!get(`SELECT 1 FROM dp_settings WHERE key = 'cursos-pix-v3'`)) {
  run(`UPDATE dp_reqs SET descricao = ? WHERE pix_chave IS NOT NULL AND modo = 'multiplo' AND conta_ao_enviar = 1`,
    'Toque em "Inscrever membro", pague R$ 20,00 no Pix, escreva o nome do participante e anexe o comprovante de pagamento. Os pontos entram na hora; a organização confere depois.');
  run(`INSERT INTO dp_settings (key, value) VALUES ('cursos-pix-v3', '1')`);
}
// Cursos v4 (pedido da organização): os pontos só entram quando a organização aprova.
if (!get(`SELECT 1 FROM dp_settings WHERE key = 'cursos-pix-v4'`)) {
  run(`UPDATE dp_reqs SET conta_ao_enviar = 0, descricao = ? WHERE pix_chave IS NOT NULL AND modo = 'multiplo'`,
    'Toque em "Inscrever membro", pague R$ 20,00 no Pix, escreva o nome do participante e anexe o comprovante de pagamento.');
  run(`UPDATE dp_subs SET pontos = NULL WHERE status = 'enviado'`);
  run(`INSERT INTO dp_settings (key, value) VALUES ('cursos-pix-v4', '1')`);
}

// ---------- Ajudantes ----------
/** 4 números que nenhuma outra unidade usa. */
function newPin() {
  for (;;) {
    const pin = String(crypto.randomInt(1000, 10000));
    if (!get('SELECT 1 FROM dp_units WHERE senha = ?', pin)) return pin;
  }
}
class DpError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const fail = (msg, status) => { throw new DpError(msg, status); };
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^unidade\s+/, '').trim().replace(/\s+/g, ' ');
const clean = (t, max = 120) => String(t ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const KINDS = ['foto', 'video', 'pdf', 'link'];
/** O prazo vale até o fim do dia (horário de Brasília). */
const deadlineMs = (prazo) => Date.parse(`${prazo}T23:59:59-03:00`);
const closed = (r, now = Date.now()) => now > deadlineMs(r.prazo);
const reqOut = (r) => ({ ...r, aceita: r.aceita.split(',').filter(Boolean), ativo: !!r.ativo, data_por_arquivo: !!r.data_por_arquivo, encerrado: closed(r) });
const subOut = (s) => ({ ...s, itens: JSON.parse(s.itens || '[]') });

/** Pontos que valem: aprovados e as inscrições que contam ao enviar (enquanto não forem recusadas). */
const COUNTS = `status <> 'recusado' AND pontos IS NOT NULL`;
const pointsOf = (unitId) => get(`SELECT COALESCE(SUM(pontos), 0) n FROM dp_subs WHERE unit_id = ? AND ${COUNTS}`, unitId).n;
function ranking() {
  return all(`SELECT u.id, u.nome, c.nome AS clube, u.senha, u.conselheiro, u.whatsapp,
      COALESCE((SELECT SUM(s.pontos) FROM dp_subs s WHERE s.unit_id = u.id AND s.status <> 'recusado' AND s.pontos IS NOT NULL), 0) AS pontos,
      (SELECT COUNT(*) FROM dp_subs s WHERE s.unit_id = u.id AND s.status = 'aprovado') AS aprovados,
      (SELECT COUNT(*) FROM dp_subs s WHERE s.unit_id = u.id AND s.status = 'enviado') AS aguardando
    FROM dp_units u JOIN dp_clubs c ON c.id = u.club_id ORDER BY pontos DESC, u.nome`)
    .map((u, i) => ({ ...u, posicao: i + 1 }));
}

// Sessões: unidade (fica conectada até sair) e organização (30 dias).
const newToken = () => crypto.randomBytes(32).toString('hex');
function bearer(req) {
  const h = String(req.headers.authorization || '');
  return h.startsWith('Bearer ') ? h.slice(7) : String(req.query.t || '');
}
function unitAuth(req, _res, next) {
  const s = get('SELECT unit_id FROM dp_sessions WHERE token = ? AND admin = 0', bearer(req));
  const u = s && get('SELECT u.*, c.nome AS clube FROM dp_units u JOIN dp_clubs c ON c.id = u.club_id WHERE u.id = ?', s.unit_id);
  if (!u) fail('Entre de novo com a sua unidade.', 401);
  req.unit = u;
  next();
}
function adminAuth(req, _res, next) {
  const s = get('SELECT expira FROM dp_sessions WHERE token = ? AND admin = 1', bearer(req));
  if (!s || s.expira < new Date().toISOString()) fail('Entre de novo no painel.', 401);
  next();
}

// Contra tentativas de senha em massa: 10 erros por 15 minutos do mesmo aparelho/rede.
const misses = new Map();
const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.ip).split(',')[0].trim();
function guard(req) {
  const k = ipOf(req);
  const m = misses.get(k);
  if (m && Date.now() - m.t < 15 * 60e3 && m.n >= 10) fail('Muitas tentativas. Espere 15 minutos e tente de novo.', 429);
}
function miss(req) {
  const k = ipOf(req);
  const m = misses.get(k);
  if (!m || Date.now() - m.t > 15 * 60e3) misses.set(k, { n: 1, t: Date.now() }); else m.n++;
  if (misses.size > 5000) misses.clear();
}

// Arquivos: fotos (já comprimidas no celular), PDF e vídeos (até 200 MB).
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm', 'video/3gpp': '.3gp' };
const kindOfMime = (m) => (m.startsWith('image/') ? 'foto' : m.startsWith('video/') ? 'video' : m === 'application/pdf' ? 'pdf' : null);
const upload = multer({
  storage: multer.diskStorage({ destination: FILES, filename: (_q, f, cb) => cb(null, crypto.randomBytes(16).toString('hex') + (EXT[f.mimetype] || '.bin')) }),
  limits: { fileSize: 200 * 1024 * 1024, files: 6 },
  fileFilter: (_q, f, cb) => cb(EXT[f.mimetype] ? null : new DpError('Tipo de arquivo não aceito. Use foto (JPG ou PNG), vídeo (MP4 ou MOV) ou PDF.'), !!EXT[f.mimetype]),
});
const dropFiles = (itens) => itens.forEach((i) => { if (i.arquivo) fs.rm(path.join(FILES, path.basename(i.arquivo)), { force: true }, () => {}); });

for (const u of all('SELECT id FROM dp_units WHERE senha IS NULL')) run('UPDATE dp_units SET senha = ? WHERE id = ?', newPin(), u.id);

// ---------- Rotas ----------
export const router = Router();
const wrap = (fn) => (req, res, next) => { try { const out = fn(req, res); if (out !== undefined) res.json(out); } catch (e) { next(e); } };

router.get('/distripori/info', wrap(() => {
  const total = get('SELECT COUNT(*) n FROM dp_units').n;
  return { clubes: all('SELECT id, nome FROM dp_clubs WHERE ativo = 1 ORDER BY ordem, nome'), unidades: total, logo: logoUrl(), aviso: aviso() };
}));
router.get('/distripori/logo', (req, res) => {
  const f = setting('logo');
  if (!f) return res.status(404).end();
  res.sendFile(path.join(FILES, path.basename(f)), { headers: { 'Cache-Control': 'public, max-age=300' } });
});

router.post('/distripori/cadastro', wrap((req) => {
  const b = req.body || {};
  const club = get('SELECT id FROM dp_clubs WHERE id = ? AND ativo = 1', Number(b.club_id));
  if (!club) fail('Escolha o clube.');
  const nome = clean(b.unidade, 60);
  if (norm(nome).length < 2) fail('Escreva o nome da unidade.');
  const token = newToken();
  let senha;
  tx(() => {
    if (get('SELECT 1 FROM dp_units WHERE club_id = ? AND nome_norm = ?', club.id, norm(nome))) fail('Esta unidade já está cadastrada neste clube. Use "Entrar".', 409);
    senha = newPin();
    const id = Number(run('INSERT INTO dp_units (club_id, nome, nome_norm, senha_hash, senha) VALUES (?, ?, ?, ?, ?)', club.id, nome, norm(nome), '-', senha).lastInsertRowid);
    run('INSERT INTO dp_sessions (token, unit_id) VALUES (?, ?)', token, id);
  });
  return { token, senha };
}));

router.post('/distripori/login', wrap((req) => {
  guard(req);
  const b = req.body || {};
  const u = get('SELECT id, senha FROM dp_units WHERE club_id = ? AND nome_norm = ?', Number(b.club_id), norm(b.unidade));
  if (!u || !u.senha || u.senha !== String(b.senha || '').trim()) { miss(req); fail('Clube, unidade ou senha não conferem.', 401); }
  const token = newToken();
  run('INSERT INTO dp_sessions (token, unit_id) VALUES (?, ?)', token, u.id);
  return { token };
}));

// ---------- Unidade ----------
function unitView(u) {
  const subs = all('SELECT * FROM dp_subs WHERE unit_id = ? ORDER BY id', u.id).map(subOut);
  const reqs = all('SELECT * FROM dp_reqs WHERE ativo = 1 ORDER BY ordem, id').map(reqOut).map((r) => ({ ...r, envios: subs.filter((s) => s.req_id === r.id) }));
  return {
    unidade: { id: u.id, nome: u.nome, clube: u.clube, conselheiro: u.conselheiro, whatsapp: u.whatsapp },
    pontos: pointsOf(u.id), posicao: ranking().find((x) => x.id === u.id)?.posicao || null, requisitos: reqs,
  };
}
router.get('/distripori/eu', unitAuth, wrap((req) => unitView(req.unit)));
router.put('/distripori/eu/contato', unitAuth, wrap((req) => {
  run('UPDATE dp_units SET conselheiro = ?, whatsapp = ? WHERE id = ?', clean(req.body.conselheiro, 80) || null, clean(req.body.whatsapp, 20) || null, req.unit.id);
  return { ok: true };
}));
router.post('/distripori/sair', unitAuth, wrap((req) => { run('DELETE FROM dp_sessions WHERE token = ?', bearer(req)); return { ok: true }; }));

/**
 * Enviar um requisito. Campos: itens (JSON) = [{ tipo: 'arquivo', campo: 'f0', data? } | { tipo: 'link', url, data? }],
 * os arquivos nos campos f0, f1...; membro (inscrições), texto (ex.: @ do perfil) e substitui (reenviar um recusado).
 */
router.post('/distripori/envio/:reqId', unitAuth, upload.any(), wrap((req) => {
  const files = req.files || [];
  const cleanup = () => files.forEach((f) => fs.rm(f.path, { force: true }, () => {}));
  try {
    const r = get('SELECT * FROM dp_reqs WHERE id = ? AND ativo = 1', Number(req.params.reqId));
    if (!r) fail('Requisito não encontrado.', 404);
    if (closed(r)) fail('Prazo encerrado para este requisito.', 409);
    const aceita = r.aceita.split(',');
    const b = req.body || {};
    let slots;
    try { slots = JSON.parse(b.itens || '[]'); } catch { fail('Envio inválido.'); }
    if (!Array.isArray(slots) || slots.length !== r.qtd_arquivos) fail(`Este requisito pede ${r.qtd_arquivos} ${r.qtd_arquivos === 1 ? 'arquivo' : 'arquivos'}.`);
    const itens = slots.map((s, i) => {
      const data = r.data_por_arquivo ? String(s.data || '') : null;
      if (r.data_por_arquivo && !/^\d{4}-\d{2}-\d{2}$/.test(data)) fail(`Informe a data da foto ${i + 1}.`);
      if (s.tipo === 'link') {
        if (!aceita.includes('link')) fail('Este requisito não aceita link.');
        const url = String(s.url || '').trim().slice(0, 500);
        if (!/^https?:\/\/\S+\.\S+/.test(url)) fail(`O link ${i + 1} não parece um endereço válido (comece com https://).`);
        return { tipo: 'link', url, data };
      }
      const f = files.find((x) => x.fieldname === String(s.campo));
      if (!f) fail(`Falta o arquivo ${i + 1}.`);
      const kind = kindOfMime(f.mimetype);
      if (!aceita.includes(kind)) fail(`O arquivo ${i + 1} não é do tipo aceito (${aceita.filter((k) => k !== 'link').join(', ')}).`);
      return { tipo: kind, arquivo: path.basename(f.filename), nome: String(f.originalname || '').slice(0, 120), tamanho: f.size, data };
    });
    const membro = r.modo === 'multiplo' ? clean(b.membro, 80) : null;
    if (r.modo === 'multiplo' && membro.length < 3) fail('Escreva o nome do participante.');
    const texto = r.campo_texto ? clean(b.texto, 120) : null;
    if (r.campo_texto && texto.length < 2) fail(`Preencha: ${r.campo_texto}.`);
    const replaceId = Number(b.substitui) || null;
    let old = null;
    if (replaceId) {
      old = get('SELECT * FROM dp_subs WHERE id = ? AND unit_id = ? AND req_id = ?', replaceId, req.unit.id, r.id);
      // Enquanto não foi avaliado (Enviado) a unidade pode trocar; recusado, reenvia. Aprovado não muda.
      if (!old || old.status === 'aprovado') fail('Este envio já foi aprovado e não pode ser alterado.', 409);
    } else if (r.modo === 'multiplo' && r.max_envios) {
      // Limite de inscrições (as recusadas não contam: são reenviadas no lugar).
      const n = get(`SELECT COUNT(*) n FROM dp_subs WHERE unit_id = ? AND req_id = ? AND status <> 'recusado'`, req.unit.id, r.id).n;
      if (n >= r.max_envios) fail('A unidade já cumpriu este requisito.', 409);
    } else if (r.modo === 'unico') {
      const cur = get('SELECT * FROM dp_subs WHERE unit_id = ? AND req_id = ?', req.unit.id, r.id);
      if (cur && cur.status === 'aprovado') fail('Este requisito já foi aprovado.', 409);
      old = cur;
    }
    const id = tx(() => {
      if (old) run('DELETE FROM dp_subs WHERE id = ?', old.id);
      return Number(run('INSERT INTO dp_subs (unit_id, req_id, membro, texto, itens, pontos) VALUES (?, ?, ?, ?, ?, ?)', req.unit.id, r.id, membro, texto, JSON.stringify(itens), r.conta_ao_enviar ? r.pontos : null).lastInsertRowid);
    });
    if (old) dropFiles(JSON.parse(old.itens || '[]'));
    // Arquivos que vieram a mais (não usados) não ficam guardados.
    files.filter((f) => !itens.some((i) => i.arquivo === path.basename(f.filename))).forEach((f) => fs.rm(f.path, { force: true }, () => {}));
    return { ok: true, id };
  } catch (e) { cleanup(); throw e; }
}));

/** Arquivo de um envio: a própria unidade ou a organização (token no link, para fotos e vídeos). */
router.get('/distripori/arquivo/:nome', (req, res, next) => {
  try {
    const nome = path.basename(req.params.nome);
    const s = get('SELECT unit_id, admin, expira FROM dp_sessions WHERE token = ?', bearer(req));
    if (!s || (s.admin && s.expira < new Date().toISOString())) fail('Sem acesso.', 401);
    if (!s.admin && !get(`SELECT 1 FROM dp_subs WHERE unit_id = ? AND itens LIKE ?`, s.unit_id, `%"${nome}"%`)) fail('Sem acesso.', 403);
    res.sendFile(path.join(FILES, nome), { headers: { 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
  } catch (e) { next(e); }
});

// ---------- Organização ----------
function adminHash() {
  const h = setting('admin_hash');
  if (h) return h;
  const pw = process.env.DISTRIPORI_SENHA || process.env.ADMIN_PASSWORD;
  return pw ? bcrypt.hashSync(pw, 10) : null;
}
router.post('/distripori/admin/login', wrap((req) => {
  guard(req);
  const h = adminHash();
  if (!h || !bcrypt.compareSync(String(req.body?.senha || ''), h)) { miss(req); fail('Senha incorreta.', 401); }
  const token = newToken();
  run('INSERT INTO dp_sessions (token, admin, expira) VALUES (?, 1, ?)', token, new Date(Date.now() + 30 * 864e5).toISOString());
  return { token };
}));
router.post('/distripori/admin/sair', adminAuth, wrap((req) => { run('DELETE FROM dp_sessions WHERE token = ?', bearer(req)); return { ok: true }; }));
router.post('/distripori/admin/senha', adminAuth, wrap((req) => {
  if (!bcrypt.compareSync(String(req.body.atual || ''), adminHash())) fail('A senha atual está errada.');
  if (String(req.body.nova || '').length < 6) fail('A nova senha precisa ter pelo menos 6 caracteres.');
  setSetting('admin_hash', bcrypt.hashSync(String(req.body.nova), 10));
  return { ok: true };
}));

router.get('/distripori/admin/painel', adminAuth, wrap(() => {
  const reqs = all('SELECT * FROM dp_reqs ORDER BY ordem, id').map(reqOut);
  const subs = all(`SELECT s.*, u.nome AS unidade, c.nome AS clube, r.titulo AS requisito FROM dp_subs s
    JOIN dp_units u ON u.id = s.unit_id JOIN dp_clubs c ON c.id = u.club_id JOIN dp_reqs r ON r.id = s.req_id ORDER BY s.enviado_em DESC`).map(subOut);
  return {
    unidades: ranking(), requisitos: reqs, envios: subs,
    clubes: all('SELECT * FROM dp_clubs ORDER BY ordem, nome').map((c) => ({ ...c, ativo: !!c.ativo, unidades: get('SELECT COUNT(*) n FROM dp_units WHERE club_id = ?', c.id).n })),
    logo: logoUrl(), aviso: aviso(),
  };
}));

router.post('/distripori/admin/envio/:id', adminAuth, wrap((req) => {
  const s = get('SELECT s.*, r.pontos AS rp, r.conta_ao_enviar AS conta FROM dp_subs s JOIN dp_reqs r ON r.id = s.req_id WHERE s.id = ?', Number(req.params.id));
  if (!s) fail('Envio não encontrado.', 404);
  const now = new Date().toISOString();
  if (req.body.acao === 'aprovar') run(`UPDATE dp_subs SET status = 'aprovado', pontos = ?, motivo = NULL, avaliado_em = ? WHERE id = ?`, s.rp, now, s.id);
  else if (req.body.acao === 'recusar') {
    const motivo = clean(req.body.motivo, 300);
    if (motivo.length < 3) fail('Escreva o motivo da recusa (a unidade vai ver).');
    run(`UPDATE dp_subs SET status = 'recusado', pontos = NULL, motivo = ?, avaliado_em = ? WHERE id = ?`, motivo, now, s.id);
  } else if (req.body.acao === 'reabrir') run(`UPDATE dp_subs SET status = 'enviado', pontos = ?, motivo = NULL, avaliado_em = NULL WHERE id = ?`, s.conta ? s.rp : null, s.id);
  else fail('Ação inválida.');
  return { ok: true };
}));

/** Criar ou editar um requisito (pontos, prazo, tipo de envio...). */
router.post('/distripori/admin/requisito', adminAuth, wrap((req) => {
  const b = req.body || {};
  const titulo = clean(b.titulo, 120);
  if (titulo.length < 3) fail('Escreva o nome do requisito.');
  const pontos = Math.trunc(Number(b.pontos));
  if (!(pontos >= 0 && pontos <= 100000)) fail('Pontos inválidos.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.prazo || ''))) fail('Escolha o prazo.');
  const modo = b.modo === 'multiplo' ? 'multiplo' : 'unico';
  const qtd = Math.trunc(Number(b.qtd_arquivos));
  if (!(qtd >= 1 && qtd <= 5)) fail('Quantidade de arquivos: de 1 a 5.');
  const aceita = (Array.isArray(b.aceita) ? b.aceita : []).filter((k) => KINDS.includes(k));
  if (!aceita.length) fail('Escolha o tipo de envio aceito.');
  const valor = String(b.valor ?? '').trim() === '' ? null : Math.round(Number(String(b.valor).replace(',', '.')) * 100);
  if (valor != null && !(valor >= 0 && valor <= 1e7)) fail('Valor inválido.');
  const max = Math.trunc(Number(b.max_envios)) || null;
  const vals = [titulo, String(b.descricao || '').trim().slice(0, 1000), pontos, b.prazo, modo, qtd, aceita.join(','), clean(b.campo_texto, 60) || null, b.data_por_arquivo ? 1 : 0, b.ativo === false ? 0 : 1,
    clean(b.pix_chave, 120) || null, valor, modo === 'multiplo' && max > 0 ? max : null, b.conta_ao_enviar ? 1 : 0];
  if (b.id) {
    if (!get('SELECT 1 FROM dp_reqs WHERE id = ?', Number(b.id))) fail('Requisito não encontrado.', 404);
    run('UPDATE dp_reqs SET titulo = ?, descricao = ?, pontos = ?, prazo = ?, modo = ?, qtd_arquivos = ?, aceita = ?, campo_texto = ?, data_por_arquivo = ?, ativo = ?, pix_chave = ?, valor_centavos = ?, max_envios = ?, conta_ao_enviar = ? WHERE id = ?', ...vals, Number(b.id));
    return { id: Number(b.id) };
  }
  const ordem = (get('SELECT MAX(ordem) m FROM dp_reqs').m || 0) + 1;
  return { id: Number(run('INSERT INTO dp_reqs (titulo, descricao, pontos, prazo, modo, qtd_arquivos, aceita, campo_texto, data_por_arquivo, ativo, pix_chave, valor_centavos, max_envios, conta_ao_enviar, ordem) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', ...vals, ordem).lastInsertRowid) };
}));

/** Lista de clubes: [{ id?, nome, ativo }] na ordem da tela. */
router.put('/distripori/admin/clubes', adminAuth, wrap((req) => {
  const lista = Array.isArray(req.body.clubes) ? req.body.clubes : [];
  tx(() => lista.forEach((c, i) => {
    const nome = clean(c.nome, 60);
    if (nome.length < 2) return;
    if (c.id) run('UPDATE dp_clubs SET nome = ?, ordem = ?, ativo = ? WHERE id = ?', nome, i + 1, c.ativo === false ? 0 : 1, Number(c.id));
    else run('INSERT INTO dp_clubs (nome, ordem, ativo) VALUES (?, ?, ?)', nome, i + 1, c.ativo === false ? 0 : 1);
  }));
  return { ok: true };
}));

router.post('/distripori/admin/unidade/:id/senha', adminAuth, wrap((req) => {
  const u = get('SELECT id FROM dp_units WHERE id = ?', Number(req.params.id));
  if (!u) fail('Unidade não encontrada.', 404);
  const senha = newPin();
  run('UPDATE dp_units SET senha = ? WHERE id = ?', senha, u.id);
  run('DELETE FROM dp_sessions WHERE unit_id = ?', u.id); // sai dos aparelhos conectados
  return { senha };
}));
router.delete('/distripori/admin/unidade/:id', adminAuth, wrap((req) => {
  const id = Number(req.params.id);
  const itens = all('SELECT itens FROM dp_subs WHERE unit_id = ?', id).flatMap((s) => JSON.parse(s.itens || '[]'));
  tx(() => { run('DELETE FROM dp_sessions WHERE unit_id = ?', id); run('DELETE FROM dp_subs WHERE unit_id = ?', id); run('DELETE FROM dp_units WHERE id = ?', id); });
  dropFiles(itens);
  return { ok: true };
}));

const logoUpload = multer({
  storage: multer.diskStorage({ destination: FILES, filename: (_q, f, cb) => cb(null, 'logo-' + crypto.randomBytes(8).toString('hex') + (EXT[f.mimetype] || '.bin')) }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_q, f, cb) => cb(f.mimetype.startsWith('image/') && EXT[f.mimetype] ? null : new DpError('Envie a logo em PNG ou JPG.'), true),
});
/** Aviso no fim da página da unidade (a organização troca em Configurações; vazio some). */
router.put('/distripori/admin/aviso', adminAuth, wrap((req) => { setSetting('aviso', String(req.body.aviso ?? '').trim().slice(0, 200)); return { aviso: aviso() }; }));

router.post('/distripori/admin/logo', adminAuth, logoUpload.single('logo'), wrap((req) => {
  if (!req.file) fail('Escolha a imagem da logo.');
  const old = setting('logo');
  setSetting('logo', path.basename(req.file.filename));
  if (old) fs.rm(path.join(FILES, path.basename(old)), { force: true }, () => {});
  return { ok: true };
}));

// Erros desta parte: mensagem simples em português.
router.use('/distripori', (err, _req, res, next) => {
  if (err instanceof DpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Arquivo muito grande (até 200 MB). Para vídeos grandes, mande o link do post.' : 'Erro no envio do arquivo.' });
  next(err);
});

/** O site (unidades e organização). */
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
export const site = express.static(PUBLIC, { setHeaders: (res, file) => { if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); } });
