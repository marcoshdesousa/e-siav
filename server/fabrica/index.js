// Fábrica de Líderes (Distrito Palmares): página de inscrição passo a passo e painel do administrador.
// Site próprio em /lideres (inscrição) e /lideres/admin (painel); API em /api/fabrica.
// O pagamento usa o mesmo Pix do App do DBV (automático pela SyncPay, ou a chave Pix da equipe):
// ao confirmar, a inscrição fica Paga sozinha. Cada pagamento leva a taxa da plataforma e impostos.
// Senha do painel: FABRICA_SENHA no Render ou, sem ela, ADMIN_PASSWORD. Depois de entrar, dá para
// trocar no painel. Valores, taxa, prazo, WhatsApp e clubes também mudam no painel.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { all, get, run, tx, PRIVATE_DIR } from '../db.js';
import { checkPayment, createPayment, onPaid, paymentOut, payMode } from '../payments.js';
import { fakePay } from '../syncpay.js';

const FILES = path.join(PRIVATE_DIR, 'fabrica');
fs.mkdirSync(FILES, { recursive: true });

run(`CREATE TABLE IF NOT EXISTS fl_inscricoes (
  id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE, nome TEXT NOT NULL, nascimento TEXT NOT NULL, idade INTEGER NOT NULL, whatsapp TEXT NOT NULL,
  clube TEXT NOT NULL, cargo TEXT NOT NULL CHECK (cargo IN ('lideranca','conselheiro')),
  todas_classes INTEGER NOT NULL, classes TEXT NOT NULL DEFAULT '[]', treinamento INTEGER NOT NULL,
  mensal_centavos INTEGER NOT NULL, treino_centavos INTEGER NOT NULL, taxa_centavos INTEGER NOT NULL, total_centavos INTEGER NOT NULL,
  consentimento INTEGER NOT NULL, payment_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','pago','cancelado')),
  primeiro_mes TEXT NOT NULL, criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`);
run('CREATE INDEX IF NOT EXISTS idx_fl_whats ON fl_inscricoes(whatsapp)');
run(`CREATE TABLE IF NOT EXISTS fl_mensalidades (
  inscricao_id INTEGER NOT NULL REFERENCES fl_inscricoes(id) ON DELETE CASCADE, mes TEXT NOT NULL,
  valor_centavos INTEGER NOT NULL, pago_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (inscricao_id, mes)
)`);
run('CREATE TABLE IF NOT EXISTS fl_sessions (token TEXT PRIMARY KEY, expira TEXT NOT NULL)');
run('CREATE TABLE IF NOT EXISTS fl_settings (key TEXT PRIMARY KEY, value TEXT)');

const setting = (k) => get('SELECT value FROM fl_settings WHERE key = ?', k)?.value ?? null;
const setSetting = (k, v) => run('INSERT INTO fl_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', k, v);

// Configurações que o administrador muda no painel (estes são só os valores iniciais).
const DEFAULTS = {
  mensal_centavos: '500', treino_centavos: '1000', treino_de_centavos: '2000', taxa_centavos: '99',
  prazo: '2027-01-10', mes_inicio: '2027-01', whatsapp: '62992097369', grupo: 'https://chat.whatsapp.com/BHSQzB0q0njFhbPb5pP63S',
  clubes: JSON.stringify(['Estrela Guia', 'Alfa', 'Titânio', 'Querubins', 'Astros de Luz', 'Samuel Snow']),
};
const cfg = (k) => setting(k) ?? DEFAULTS[k];
const cents = (k) => Number(cfg(k)) || 0;
const clubes = () => { try { return JSON.parse(cfg('clubes')); } catch { return []; } };
const CLASSES = ['Amigo', 'Companheiro', 'Pesquisador', 'Pioneiro', 'Excursionista', 'Guia'];
const IDADE_MIN = 16;

/** Inscrições até o fim do dia do prazo, no horário de Belém (UTC-3, sem horário de verão). */
const fimDoPrazo = () => Date.parse(`${cfg('prazo')}T23:59:59.999-03:00`);
const aberto = (now = Date.now()) => now <= fimDoPrazo();
/** Mês atual (AAAA-MM) no horário de Belém. */
const mesAgora = (now = Date.now()) => new Date(now - 3 * 3600e3).toISOString().slice(0, 7);
const codigo = (id) => 'FL-' + String(id).padStart(4, '0');
/** Idade completa hoje (horário de Belém) a partir da data de nascimento AAAA-MM-DD; null se a data não existe. */
function idadeDe(nasc, now = Date.now()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(nasc || ''));
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  const hoje = new Date(now - 3 * 3600e3);
  const [hy, hm, hd] = [hoje.getUTCFullYear(), hoje.getUTCMonth() + 1, hoje.getUTCDate()];
  if (y < 1920 || dt > hoje) return null;
  return hy - y - (hm < mo || (hm === mo && hd < d) ? 1 : 0);
}
/** Próximo vencimento (dia 10 do mês seguinte ao 1º mês pago), em dd/mm/aaaa. */
function proximoVenc(mes) {
  let [y, m] = mes.split('-').map(Number);
  m++; if (m > 12) { m = 1; y++; }
  return `10/${String(m).padStart(2, '0')}/${y}`;
}
const grupoOk = (u) => /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}$/.test(u);

// ---------- Ajudantes ----------
class FlError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const fail = (msg, status) => { throw new FlError(msg, status); };
const clean = (t, max = 120) => String(t ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
/** WhatsApp só com números: DDD + número (10 ou 11 dígitos). Tira o +55 da frente. */
function whats(t) {
  let d = String(t ?? '').replace(/\D/g, '');
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  return /^[1-9]{2}9?\d{8}$/.test(d) ? d : null;
}
/** Nome e sobrenome: pelo menos duas palavras com letras. */
const nomeOk = (n) => n.split(' ').filter((p) => /\p{L}{2,}/u.test(p)).length >= 2 && !/\d/.test(n);
const sim = (v) => v === true || v === 'true' || v === '1' || v === 'sim' || v === 1;

const newToken = () => crypto.randomBytes(32).toString('hex');
function bearer(req) {
  const h = String(req.headers.authorization || '');
  return h.startsWith('Bearer ') ? h.slice(7) : '';
}
function adminAuth(req, _res, next) {
  const s = get('SELECT expira FROM fl_sessions WHERE token = ?', bearer(req));
  if (!s || s.expira < new Date().toISOString()) fail('Entre de novo no painel.', 401);
  next();
}
function adminHash() {
  const h = setting('admin_hash');
  if (h) return h;
  const pw = process.env.FABRICA_SENHA || process.env.ADMIN_PASSWORD;
  return pw ? bcrypt.hashSync(pw, 10) : null;
}

// Contra tentativas em massa (senha do painel, consultas de WhatsApp e inscrições): por aparelho/rede, a cada 15 min.
const hits = new Map();
const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.ip).split(',')[0].trim();
function limit(req, kind, max) {
  const m = hits.get(kind + ':' + ipOf(req));
  if (m && Date.now() - m.t < 15 * 60e3 && m.n >= max) fail('Muitas tentativas. Espere alguns minutos e tente de novo.', 429);
}
function count(req, kind) {
  const k = kind + ':' + ipOf(req);
  const m = hits.get(k);
  if (!m || Date.now() - m.t > 15 * 60e3) hits.set(k, { n: 1, t: Date.now() }); else m.n++;
  if (hits.size > 5000) hits.clear();
}

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const imagem = multer({
  storage: multer.diskStorage({ destination: FILES, filename: (_q, f, cb) => cb(null, 'img-' + crypto.randomBytes(8).toString('hex') + (EXT[f.mimetype] || '.bin')) }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_q, f, cb) => cb(EXT[f.mimetype] ? null : new FlError('Envie a imagem em PNG, JPG ou WEBP.'), true),
});
const rmFile = (f) => f && fs.rm(path.join(FILES, path.basename(f)), { force: true }, () => {});

/** Valores atuais. O total é sempre calculado aqui, nunca vem do navegador. */
const valores = () => ({ mensal: cents('mensal_centavos'), treino: cents('treino_centavos'), treino_de: cents('treino_de_centavos'), taxa: cents('taxa_centavos') });
const imgUrl = (k) => (setting(k) ? `/api/fabrica/imagem/${k}?v=${encodeURIComponent(setting(k)).slice(4, 12)}` : null);

/** Uma inscrição que segura o WhatsApp: paga, ou com o Pix pago/avisado (esperando confirmação). */
function bloqueia(whatsapp) {
  return get(`SELECT i.id FROM fl_inscricoes i LEFT JOIN payments p ON p.id = i.payment_id
    WHERE i.whatsapp = ? AND (i.status = 'pago' OR (i.status = 'pendente' AND p.status IN ('aguardando','pago')))`, whatsapp);
}

// Pagamento confirmado (automático ou pela equipe do App do DBV): a inscrição fica Paga
// e a 1ª mensalidade já conta.
onPaid('fabrica', (_p, ref) => {
  const i = get('SELECT * FROM fl_inscricoes WHERE id = ?', Number(ref.inscricao));
  if (!i || i.status === 'pago') return;
  run(`UPDATE fl_inscricoes SET status = 'pago' WHERE id = ?`, i.id);
  run('INSERT OR IGNORE INTO fl_mensalidades (inscricao_id, mes, valor_centavos) VALUES (?, ?, ?)', i.id, i.primeiro_mes, i.mensal_centavos);
});

// ---------- Rotas públicas ----------
export const router = Router();
const wrap = (fn) => async (req, res, next) => { try { const out = await fn(req, res); if (out !== undefined) res.json(out); } catch (e) { next(e); } };

router.get('/fabrica/info', wrap(() => ({
  aberto: aberto(), prazo: cfg('prazo'), ...valores(), idade_min: IDADE_MIN, clubes: clubes(), classes: CLASSES,
  pagamento: payMode() !== 'off', whatsapp: cfg('whatsapp'),
  logo: imgUrl('logo') || '/lideres/assets/logo.webp', boneco: imgUrl('boneco') || '/lideres/assets/boneco.webp',
})));
router.get('/fabrica/imagem/:k', (req, res) => {
  const f = ['logo', 'boneco'].includes(req.params.k) && setting(req.params.k);
  if (!f) return res.status(404).end();
  res.sendFile(path.join(FILES, path.basename(f)), { headers: { 'Cache-Control': 'public, max-age=86400' } });
});
/** Já existe inscrição com este WhatsApp? (avisa antes de a pessoa preencher tudo) */
router.post('/fabrica/whatsapp', wrap((req) => {
  limit(req, 'zap', 60); count(req, 'zap');
  const w = whats(req.body?.whatsapp);
  if (!w) fail('Confira o WhatsApp: DDD e número.');
  return { existe: !!bloqueia(w) };
}));

/** Cria a inscrição (pendente) e o Pix com o valor total. A página acompanha até o pagamento cair. */
router.post('/fabrica/inscricao', wrap(async (req) => {
  if (!aberto()) fail('Inscrições encerradas.', 403);
  limit(req, 'insc', 20);
  const b = req.body || {};
  const nome = clean(b.nome, 80);
  if (!nomeOk(nome)) fail('Escreva o nome completo (nome e sobrenome).');
  const nascimento = String(b.nascimento ?? '').trim();
  const idade = idadeDe(nascimento);
  if (idade == null || idade > 100) fail('Confira a data de nascimento (dia/mês/ano).');
  if (idade < IDADE_MIN) fail(`A inscrição é só para quem tem ${IDADE_MIN} anos completos.`);
  const whatsapp = whats(b.whatsapp);
  if (!whatsapp) fail('Confira o WhatsApp: DDD e número.');
  const clube = clean(b.clube, 60);
  if (!clubes().includes(clube)) fail('Escolha o seu clube.');
  if (!['lideranca', 'conselheiro'].includes(b.cargo)) fail('Escolha o cargo: Liderança ou Conselheiro.');
  if (!['sim', 'nao'].includes(b.todas_classes)) fail('Responda se você tem todas as classes regulares.');
  const todas = b.todas_classes === 'sim';
  const classes = todas ? CLASSES : CLASSES.filter((c) => Array.isArray(b.classes) && b.classes.includes(c));
  if (!['sim', 'nao'].includes(b.treinamento)) fail('Escolha se quer adicionar o Treinamento de Diretoria Básica.');
  const treinamento = b.treinamento === 'sim';
  if (!sim(b.consentimento)) fail('Marque que concorda com o uso dos seus dados para esta inscrição.');
  if (payMode() === 'off') fail('O pagamento por Pix ainda não foi configurado. Fale com a organização no WhatsApp.', 503);
  const dup = bloqueia(whatsapp);
  if (dup) fail(`Este WhatsApp já tem uma inscrição. Se precisar mudar algo, fale com a gente no WhatsApp.`, 409);
  count(req, 'insc');

  const v = valores();
  const total = v.mensal + (treinamento ? v.treino : 0) + v.taxa;
  const inicio = cfg('mes_inicio');
  const primeiro = mesAgora() > inicio ? mesAgora() : inicio;
  const token = crypto.randomBytes(18).toString('base64url');
  const id = tx(() => {
    // Tentativas anteriores com o mesmo WhatsApp que nunca foram pagas saem da lista.
    for (const o of all(`SELECT id, payment_id FROM fl_inscricoes WHERE whatsapp = ? AND status = 'pendente'`, whatsapp)) {
      run(`UPDATE fl_inscricoes SET status = 'cancelado' WHERE id = ?`, o.id);
      if (o.payment_id) run(`UPDATE payments SET status = 'cancelado' WHERE id = ? AND status = 'aberto'`, o.payment_id);
    }
    return Number(run(`INSERT INTO fl_inscricoes (token, nome, nascimento, idade, whatsapp, clube, cargo, todas_classes, classes, treinamento,
        mensal_centavos, treino_centavos, taxa_centavos, total_centavos, consentimento, primeiro_mes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    token, nome, nascimento, idade, whatsapp, clube, b.cargo, todas ? 1 : 0, JSON.stringify(classes), treinamento ? 1 : 0,
    v.mensal, treinamento ? v.treino : 0, v.taxa, total, primeiro).lastInsertRowid);
  });
  let pay;
  try {
    pay = await createPayment({ purpose: 'fabrica', ref: { inscricao: id }, title: `Fábrica de Líderes ${codigo(id)} - ${nome}`, amountCents: total, who: codigo(id) });
  } catch (e) {
    run('DELETE FROM fl_inscricoes WHERE id = ?', id);
    throw e;
  }
  run('UPDATE fl_inscricoes SET payment_id = ? WHERE id = ?', pay.id, id);
  return { token, ...(await situacao(token)) };
}));

function inscDoToken(token) {
  const i = get('SELECT * FROM fl_inscricoes WHERE token = ?', String(token || ''));
  if (!i) fail('Inscrição não encontrada.', 404);
  return i;
}
/** O que a pessoa vê da própria inscrição (pelo link secreto que fica no aparelho dela). */
async function situacao(token, { conferir = false } = {}) {
  let i = inscDoToken(token);
  let p = i.payment_id && get('SELECT * FROM payments WHERE id = ?', i.payment_id);
  if (p && conferir && i.status === 'pendente') { p = await checkPayment(p); i = inscDoToken(token); }
  return {
    codigo: codigo(i.id), status: i.status, proximo: proximoVenc(i.primeiro_mes), total: i.total_centavos, mensal: i.mensal_centavos, treino: i.treino_centavos,
    taxa: i.taxa_centavos, treinamento: !!i.treinamento, whatsapp: cfg('whatsapp'), grupo: i.status === 'pago' ? cfg('grupo') : null, pagamento: p ? await paymentOut(p) : null,
  };
}
router.get('/fabrica/inscricao/:token', wrap((req) => situacao(req.params.token, { conferir: true })));
/** Pix manual (sem a SyncPay): a pessoa avisa que pagou e a equipe confere. */
router.post('/fabrica/inscricao/:token/paguei', wrap((req) => {
  const i = inscDoToken(req.params.token);
  run(`UPDATE payments SET status = 'aguardando', notified_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'aberto'`, i.payment_id);
  return { ok: true };
}));
if (process.env.SYNCPAY_FAKE === '1') {
  router.post('/fabrica/inscricao/:token/_simular', wrap((req) => {
    const p = get('SELECT identifier FROM payments WHERE id = ?', inscDoToken(req.params.token).payment_id);
    fakePay(p?.identifier);
    return { ok: true };
  }));
}

// ---------- Painel do administrador ----------
router.post('/fabrica/admin/login', wrap((req) => {
  limit(req, 'login', 10);
  const h = adminHash();
  if (!h || !bcrypt.compareSync(String(req.body?.senha || ''), h)) { count(req, 'login'); fail('Senha incorreta.', 401); }
  const token = newToken();
  run('DELETE FROM fl_sessions WHERE expira < ?', new Date().toISOString());
  run('INSERT INTO fl_sessions (token, expira) VALUES (?, ?)', token, new Date(Date.now() + 30 * 864e5).toISOString());
  return { token };
}));
router.post('/fabrica/admin/sair', adminAuth, wrap((req) => { run('DELETE FROM fl_sessions WHERE token = ?', bearer(req)); return { ok: true }; }));
router.post('/fabrica/admin/senha', adminAuth, wrap((req) => {
  if (!bcrypt.compareSync(String(req.body?.atual || ''), adminHash())) fail('A senha atual está errada.');
  if (String(req.body?.nova || '').length < 6) fail('A nova senha precisa ter pelo menos 6 caracteres.');
  setSetting('admin_hash', bcrypt.hashSync(String(req.body.nova), 10));
  run('DELETE FROM fl_sessions WHERE token <> ?', bearer(req));
  return { ok: true };
}));

const PIX = { aberto: 'Pix gerado, ainda não pago', aguardando: 'Disse que pagou (confira o extrato)', pago: 'Pix pago', recusado: 'Pix recusado', cancelado: 'Pix cancelado' };
const inscOut = (i) => ({
  id: i.id, codigo: codigo(i.id), nome: i.nome, nascimento: i.nascimento, idade: idadeDe(i.nascimento) ?? i.idade, whatsapp: i.whatsapp, clube: i.clube, cargo: i.cargo,
  todas_classes: !!i.todas_classes, classes: JSON.parse(i.classes || '[]'), treinamento: !!i.treinamento,
  mensal_centavos: i.mensal_centavos, treino_centavos: i.treino_centavos, taxa_centavos: i.taxa_centavos, total_centavos: i.total_centavos,
  status: i.status, primeiro_mes: i.primeiro_mes, criado_em: i.criado_em,
  pix: PIX[i.pix_status] || 'Sem Pix', pix_status: i.pix_status || null, pix_auto: !!i.pix_auto,
  meses_pagos: all('SELECT mes FROM fl_mensalidades WHERE inscricao_id = ? ORDER BY mes', i.id).map((m) => m.mes),
});
/** Meses das mensalidades: 12 a partir do mês inicial (ou até o próximo mês, se passar disso). */
function meses() {
  const out = [];
  let [y, m] = cfg('mes_inicio').split('-').map(Number);
  const [ey, em] = mesAgora().split('-').map(Number);
  const fim = Math.max(y * 12 + m + 11, ey * 12 + em + 1);
  while (y * 12 + m <= fim && out.length < 36) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}
function configOut() {
  return {
    ...valores(), prazo: cfg('prazo'), mes_inicio: cfg('mes_inicio'), whatsapp: cfg('whatsapp'), grupo: cfg('grupo'), clubes: clubes(),
    logo: imgUrl('logo'), boneco: imgUrl('boneco'), aberto: aberto(), pagamento: payMode(),
  };
}
router.get('/fabrica/admin/painel', adminAuth, wrap(() => {
  // Quem só gerou o Pix e não pagou (nem avisou) fica de fora: aparece quem pagou, avisou ou foi marcado aqui.
  const ins = all(`SELECT i.*, p.status AS pix_status, p.identifier IS NOT NULL AS pix_auto FROM fl_inscricoes i
    LEFT JOIN payments p ON p.id = i.payment_id
    WHERE i.status = 'pago' OR p.status IS NULL OR p.status IN ('aguardando','pago')
    ORDER BY i.id DESC`).map(inscOut);
  const ativos = ins.filter((i) => i.status !== 'cancelado');
  const pagos = ins.filter((i) => i.status === 'pago');
  const extras = get(`SELECT COALESCE(SUM(m.valor_centavos), 0) n FROM fl_mensalidades m JOIN fl_inscricoes i ON i.id = m.inscricao_id
    WHERE i.status = 'pago' AND m.mes <> i.primeiro_mes`).n;
  const porClube = {};
  for (const i of ativos) porClube[i.clube] = (porClube[i.clube] || 0) + 1;
  return {
    inscricoes: ins, config: configOut(), meses: meses(), mes_atual: mesAgora(),
    resumo: {
      total: ativos.length, pagos: pagos.length, pendentes: ins.filter((i) => i.status === 'pendente').length,
      cancelados: ins.length - ativos.length, por_clube: porClube,
      // Sem a taxa da plataforma: só o que é da Fábrica (mensalidades e treinamentos).
      confirmado: pagos.reduce((s, i) => s + i.mensal_centavos + i.treino_centavos, 0) + extras,
    },
  };
}));
router.put('/fabrica/admin/inscricao/:id/status', adminAuth, wrap((req) => {
  const i = get('SELECT * FROM fl_inscricoes WHERE id = ?', Number(req.params.id));
  if (!i) fail('Inscrição não encontrada.', 404);
  const st = req.body?.status;
  if (!['pendente', 'pago', 'cancelado'].includes(st)) fail('Status inválido.');
  tx(() => {
    run('UPDATE fl_inscricoes SET status = ? WHERE id = ?', st, i.id);
    if (st === 'pago') run('INSERT OR IGNORE INTO fl_mensalidades (inscricao_id, mes, valor_centavos) VALUES (?, ?, ?)', i.id, i.primeiro_mes, i.mensal_centavos);
    else run('DELETE FROM fl_mensalidades WHERE inscricao_id = ? AND mes = ?', i.id, i.primeiro_mes);
    // Pix manual confirmado aqui: o pagamento também fica pago (sem repetir a entrega).
    if (st === 'pago' && i.payment_id) run(`UPDATE payments SET status = 'pago', paid_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status IN ('aberto','aguardando')`, i.payment_id);
    if (st === 'cancelado' && i.payment_id) run(`UPDATE payments SET status = 'cancelado' WHERE id = ? AND status = 'aberto'`, i.payment_id);
  });
  return { ok: true };
}));
router.put('/fabrica/admin/mensalidade', adminAuth, wrap((req) => {
  const i = get('SELECT * FROM fl_inscricoes WHERE id = ?', Number(req.body?.id));
  if (!i) fail('Inscrição não encontrada.', 404);
  const mes = String(req.body?.mes || '');
  if (!meses().includes(mes)) fail('Mês inválido.');
  if (sim(req.body?.pago)) run('INSERT OR IGNORE INTO fl_mensalidades (inscricao_id, mes, valor_centavos) VALUES (?, ?, ?)', i.id, mes, cents('mensal_centavos'));
  else run('DELETE FROM fl_mensalidades WHERE inscricao_id = ? AND mes = ?', i.id, mes);
  return { ok: true };
}));

const dinheiro = (v) => {
  const n = Math.round(Number(String(v ?? '').replace(',', '.')) * 100);
  if (!Number.isFinite(n) || n < 0 || n > 100000) fail('Confira os valores (em reais, ex.: 5,00).');
  return n;
};
router.put('/fabrica/admin/config', adminAuth, wrap((req) => {
  const b = req.body || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.prazo || '')) || Number.isNaN(Date.parse(b.prazo))) fail('Confira a data limite.');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(b.mes_inicio || ''))) fail('Confira o mês da 1ª mensalidade.');
  const zap = whats(b.whatsapp);
  if (!zap) fail('Confira o WhatsApp de contato: DDD e número.');
  const grupo = String(b.grupo || '').trim().replace(/[?#].*$/, '');
  if (!grupoOk(grupo)) fail('Confira o link do grupo (https://chat.whatsapp.com/...).');
  const lista = [...new Set((Array.isArray(b.clubes) ? b.clubes : []).map((c) => clean(c, 60)).filter(Boolean))];
  if (!lista.length) fail('Deixe pelo menos um clube.');
  const v = { mensal: dinheiro(b.mensal), treino: dinheiro(b.treino), treino_de: dinheiro(b.treino_de), taxa: dinheiro(b.taxa) };
  if (!v.mensal) fail('A mensalidade não pode ser zero.');
  tx(() => {
    setSetting('mensal_centavos', String(v.mensal)); setSetting('treino_centavos', String(v.treino));
    setSetting('treino_de_centavos', String(v.treino_de)); setSetting('taxa_centavos', String(v.taxa));
    setSetting('prazo', b.prazo); setSetting('mes_inicio', b.mes_inicio); setSetting('whatsapp', zap); setSetting('grupo', grupo); setSetting('clubes', JSON.stringify(lista));
  });
  return configOut();
}));
router.post('/fabrica/admin/imagem/:k', adminAuth, imagem.single('imagem'), wrap((req) => {
  const k = req.params.k;
  if (!['logo', 'boneco'].includes(k)) { rmFile(req.file?.filename); fail('Imagem inválida.'); }
  if (!req.file) fail('Escolha a imagem.');
  const old = setting(k);
  setSetting(k, path.basename(req.file.filename));
  rmFile(old);
  return configOut();
}));
router.delete('/fabrica/admin/imagem/:k', adminAuth, wrap((req) => {
  const k = req.params.k;
  if (!['logo', 'boneco'].includes(k)) fail('Imagem inválida.');
  rmFile(setting(k));
  run('DELETE FROM fl_settings WHERE key = ?', k);
  return configOut();
}));

// Erros desta parte: mensagem simples em português.
router.use('/fabrica', (err, _req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'A imagem passou de 5 MB.' : 'Erro no envio do arquivo.' });
  if (err?.status && err.message) return res.status(err.status).json({ error: err.message });
  next(err);
});

/** As páginas (inscrição e painel). */
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
export const site = express.static(PUBLIC, { setHeaders: (res, file) => { if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); } });
