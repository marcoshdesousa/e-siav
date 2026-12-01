// Prova online "Marcação Topográfica e Cristas" (Projeto NR-22 · SENAI × Vale), separada do resto do
// App do DBV: site do aluno em /nr22, painel em /nr22/admin e as funções em /api/nr22/rpc/<nome>.
// Tudo é corrigido aqui no servidor: o gabarito nunca vai para o navegador durante a prova.
// O gabarito das 7 questões iniciais já vem preenchido (e pode ser trocado no painel, aba Perguntas).
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';
import bcrypt from 'bcryptjs';
import { all, get, run, tx } from '../db.js';

const DUR_MIN = 10;
const MIN_PCT = 70;
const GRACE_MS = 3000;
const SILENT_MS = 45000;
const LETTERS = ['A', 'B', 'C', 'D'];
// Gabarito das 7 questões iniciais (pedido do professor: já vem preenchido). A variável NR22_GABARITO, se existir, vale no lugar.
const DEFAULT_KEY = 'BBCCCBD';

run(`CREATE TABLE IF NOT EXISTS nr22_questions (
  id INTEGER PRIMARY KEY, ordem INTEGER NOT NULL DEFAULT 0, enunciado TEXT NOT NULL,
  alt_a TEXT NOT NULL, alt_b TEXT NOT NULL, alt_c TEXT NOT NULL, alt_d TEXT NOT NULL,
  correta TEXT CHECK (correta IN ('A','B','C','D')), ativa INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`);
run(`CREATE TABLE IF NOT EXISTS nr22_attempts (
  id TEXT PRIMARY KEY, token TEXT NOT NULL, nome TEXT NOT NULL, nome_normalizado TEXT NOT NULL, numero INTEGER NOT NULL,
  device_id TEXT, inicio TEXT NOT NULL, prazo TEXT NOT NULL, fim TEXT, ultimo_sinal TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('em_andamento','finalizada','tempo_esgotado','anulada_cola')),
  acertos INTEGER, total INTEGER NOT NULL, porcentagem INTEGER, aprovado INTEGER, motivo_anulacao TEXT, anulada_em TEXT
)`);
run('CREATE INDEX IF NOT EXISTS idx_nr22_att_nome ON nr22_attempts(nome_normalizado)');
run('CREATE INDEX IF NOT EXISTS idx_nr22_att_device ON nr22_attempts(device_id)');
run(`CREATE TABLE IF NOT EXISTS nr22_attempt_questions (
  attempt_id TEXT NOT NULL REFERENCES nr22_attempts(id) ON DELETE CASCADE, question_id INTEGER NOT NULL REFERENCES nr22_questions(id),
  posicao INTEGER NOT NULL, perm TEXT NOT NULL, PRIMARY KEY (attempt_id, question_id)
)`);
run(`CREATE TABLE IF NOT EXISTS nr22_answers (
  attempt_id TEXT NOT NULL REFERENCES nr22_attempts(id) ON DELETE CASCADE, question_id INTEGER NOT NULL REFERENCES nr22_questions(id),
  marcada TEXT NOT NULL, correta INTEGER, horario TEXT NOT NULL, PRIMARY KEY (attempt_id, question_id)
)`);
run(`CREATE TABLE IF NOT EXISTS nr22_cheat_events (
  id INTEGER PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES nr22_attempts(id) ON DELETE CASCADE, tipo TEXT NOT NULL, detalhe TEXT, horario TEXT NOT NULL
)`);
run(`CREATE TABLE IF NOT EXISTS nr22_admins (
  id INTEGER PRIMARY KEY, usuario TEXT NOT NULL UNIQUE, senha_hash TEXT NOT NULL, falhas INTEGER NOT NULL DEFAULT 0, bloqueado_ate TEXT
)`);
run(`CREATE TABLE IF NOT EXISTS nr22_admin_sessions (
  token TEXT PRIMARY KEY, admin_id INTEGER NOT NULL REFERENCES nr22_admins(id) ON DELETE CASCADE,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), expira TEXT NOT NULL
)`);

// Dados iniciais: o administrador e as 7 questões (só se a tabela estiver vazia).
if (!get('SELECT 1 FROM nr22_admins LIMIT 1')) {
  run('INSERT INTO nr22_admins (usuario, senha_hash) VALUES (?, ?)', '051531', bcrypt.hashSync(process.env.NR22_ADMIN_PASSWORD || '051531', 10));
}
const SEED = [
  ['Um levantamento de crista usa GNSS RTK com precisão horizontal de cerca de 8–10 mm + 1 ppm. Com o receptor a 5 km da base, qual a precisão horizontal esperada?',
    '8–10 mm, pois o ppm só vale acima de 10 km', '13–15 mm', '58–60 mm', '5 mm, pois o ppm substitui a parcela fixa'],
  ['Ao levantar uma cumeada por caminhamento com GNSS em vegetação densa e relevo íngreme, qual é o erro mais típico e a conduta recomendada?',
    'O ponto fica à frente da crista real; basta aumentar o tempo de rastreio', 'O ponto fica atrás da crista real; corrigir em SIG e validar em campo',
    'O erro é só vertical; nenhuma correção horizontal é necessária', 'O ponto fica exatamente na crista, mas com ruído; basta tirar a média das leituras'],
  ['Por que a crista é considerada uma linha crítica do levantamento topográfico?',
    'Porque é a única linha que define a cota mínima do terreno', 'Porque erros nela afetam apenas a estética do mapa',
    'Porque erros nela comprometem perfil longitudinal, volumes, drenagem e monitoramento de deslocamentos', 'Porque só é usada em barragens, e não em relevo natural'],
  ['Numa barragem com tolerância de deslocamento de até 1 mm, qual é o método mais adequado para implantar e controlar os marcos da crista, e por quê?',
    'Drone com SIG, por cobrir grandes áreas com erro abaixo de 0,27 m', 'GNSS RTK sozinho, porque 8–10 mm + 1 ppm atende a 1 mm',
    'Estação total, por ser ideal para implantar marcos e fazer controle local de alta precisão', 'Vetorização em imagem aérea, porque dispensa ida a campo'],
  ['Em arribas (falésias), um erro horizontal abaixo de 0,27 m pode ser aceitável após o ajuste do levantamento com drone. O que isso mostra?',
    'Que 0,27 m é a tolerância padrão para qualquer tipo de crista', 'Que drones substituem a estação total no monitoramento de barragens',
    'Que a escolha do método depende do tipo de crista e da precisão exigida', 'Que levantamentos com drone dispensam correção em SIG'],
  ['Qual é a sequência correta de boas práticas para uma marcação de crista confiável?',
    'Medir → planejar → validar → corrigir', 'Planejar → medir → corrigir → validar', 'Corrigir → planejar → medir → validar', 'Planejar → validar → medir → corrigir'],
  ['Marque a alternativa INCORRETA sobre marcação de cristas:',
    'Em estruturas como barragens e taludes, os marcos topográficos servem para controle geométrico e monitoramento',
    'Cristas naturais podem ser levantadas por caminhamento com GNSS/dGPS ou por vetorização em imagens aéreas e de drone',
    'Vegetação densa, relevo abrupto e acesso difícil são limitações da marcação em campo',
    'Como a crista é sempre a parte mais visível do relevo, sua marcação dispensa validação em campo quando feita por drone'],
];
if (!get('SELECT 1 FROM nr22_questions LIMIT 1')) {
  const key = String(process.env.NR22_GABARITO || DEFAULT_KEY).toUpperCase().replace(/[^ABCD]/g, '');
  SEED.forEach(([e, a, b, c, d], i) => run('INSERT INTO nr22_questions (ordem, enunciado, alt_a, alt_b, alt_c, alt_d, correta) VALUES (?, ?, ?, ?, ?, ?, ?)',
    i + 1, e, a, b, c, d, key[i] || null));
}
// Gabarito chegou depois (variável configurada com o banco já criado): completa só o que falta.
{
  const key = String(process.env.NR22_GABARITO || DEFAULT_KEY).toUpperCase().replace(/[^ABCD]/g, '');
  if (key) all('SELECT id, ordem FROM nr22_questions WHERE correta IS NULL AND ordem BETWEEN 1 AND 7').forEach((q) => key[q.ordem - 1] && run('UPDATE nr22_questions SET correta = ? WHERE id = ?', key[q.ordem - 1], q.id));
}

// ---------- Funções internas ----------
class RpcError extends Error { constructor(code, status = 400) { super(code); this.code = code; this.status = status; } }
const fail = (code, status) => { throw new RpcError(code, status); };
const iso = (ms = Date.now()) => new Date(ms).toISOString();
/** Nome normalizado: minúsculas, sem acentos, sem espaços repetidos. */
export const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
const altText = (q, l) => (l ? q[`alt_${l.toLowerCase()}`] : null);
/** Letra mostrada ao aluno para a letra original (perm 'CADB': a A mostrada é a C original). */
const dispLetter = (perm, orig) => (orig ? LETTERS[perm.indexOf(orig)] : null);
function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const configured = () => {
  const qs = all('SELECT correta FROM nr22_questions WHERE ativa = 1');
  return qs.length > 0 && qs.every((q) => q.correta);
};

function grade(id, status) {
  const a = get('SELECT * FROM nr22_attempts WHERE id = ?', id);
  if (!a || a.status !== 'em_andamento') return;
  tx(() => {
    for (const r of all('SELECT x.question_id, x.marcada, q.correta FROM nr22_answers x JOIN nr22_questions q ON q.id = x.question_id WHERE x.attempt_id = ?', id)) {
      run('UPDATE nr22_answers SET correta = ? WHERE attempt_id = ? AND question_id = ?', r.marcada === r.correta ? 1 : 0, id, r.question_id);
    }
    const acertos = get('SELECT COUNT(*) n FROM nr22_answers WHERE attempt_id = ? AND correta = 1', id).n;
    const total = get('SELECT COUNT(*) n FROM nr22_attempt_questions WHERE attempt_id = ?', id).n;
    const pct = total ? Math.round((100 * acertos) / total) : 0;
    // Tempo esgotado: o fim é o prazo (nunca antes do início).
    const fim = status === 'tempo_esgotado' ? (a.prazo > a.inicio ? a.prazo : a.inicio) : iso();
    run('UPDATE nr22_attempts SET status = ?, acertos = ?, total = ?, porcentagem = ?, aprovado = ?, fim = ? WHERE id = ?',
      status, acertos, total, pct, pct >= MIN_PCT ? 1 : 0, fim, id);
  });
}

function annul(id, tipo, motivo) {
  const a = get('SELECT status FROM nr22_attempts WHERE id = ?', id);
  if (!a || a.status !== 'em_andamento') return;
  const now = iso();
  tx(() => {
    run(`UPDATE nr22_attempts SET status = 'anulada_cola', acertos = 0, porcentagem = 0, aprovado = 0, motivo_anulacao = ?, anulada_em = ?, fim = ? WHERE id = ?`, motivo, now, now, id);
    run('INSERT INTO nr22_cheat_events (attempt_id, tipo, detalhe, horario) VALUES (?, ?, ?, ?)', id, tipo, motivo, now);
  });
}

/** Provas em andamento: sem sinal há 45 s (antes do prazo) → anula; prazo vencido há 5 s → tempo esgotado. */
export function sweep(now = Date.now()) {
  for (const a of all(`SELECT id, prazo, ultimo_sinal FROM nr22_attempts WHERE status = 'em_andamento'`)) {
    const prazo = Date.parse(a.prazo);
    if (now > prazo + 5000) grade(a.id, 'tempo_esgotado');
    else if (now - Date.parse(a.ultimo_sinal) > SILENT_MS && now < prazo) annul(a.id, 'sem_sinal', 'Página fechada ou conexão perdida durante a prova');
  }
}

function resultJson(id) {
  const a = get('SELECT * FROM nr22_attempts WHERE id = ?', id);
  if (!a) return null;
  const out = {
    id: a.id, nome: a.nome, numero: a.numero, status: a.status, acertos: a.acertos, total: a.total, porcentagem: a.porcentagem,
    aprovado: !!a.aprovado, motivo: a.motivo_anulacao, inicio: a.inicio, fim: a.fim,
  };
  if (a.status === 'finalizada' || a.status === 'tempo_esgotado') {
    out.questoes = all(`SELECT aq.posicao, aq.perm, q.*, x.marcada FROM nr22_attempt_questions aq JOIN nr22_questions q ON q.id = aq.question_id
      LEFT JOIN nr22_answers x ON x.attempt_id = aq.attempt_id AND x.question_id = aq.question_id WHERE aq.attempt_id = ? ORDER BY aq.posicao`, id)
      .map((q) => ({
        num: q.posicao, enunciado: q.enunciado, acertou: !!q.marcada && q.marcada === q.correta,
        sua: q.marcada ? { letra: dispLetter(q.perm, q.marcada), texto: altText(q, q.marcada) } : null,
        correta: { letra: dispLetter(q.perm, q.correta), texto: altText(q, q.correta) },
      }));
  }
  return out;
}

/** A tentativa do aluno (id + token) ainda em andamento. */
function own(idv, token) {
  const a = get('SELECT * FROM nr22_attempts WHERE id = ?', String(idv || ''));
  const h = (v) => crypto.createHash('sha256').update(String(v)).digest();
  if (!a || !token || !crypto.timingSafeEqual(h(token), h(a.token))) fail('tentativa_invalida', 403);
  return a;
}
const live = (a) => ({ agora: iso(), prazo: a.prazo });

/** Nome completo: 2 palavras ou mais (a primeira com 2 letras ou mais), sem números. */
export function validName(raw) {
  const n = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!n || /\d/.test(n) || !/^[A-Za-zÀ-ÖØ-öø-ÿ' -]+$/.test(n)) return null;
  const parts = n.split(' ').filter(Boolean);
  if (parts.length < 2 || parts[0].replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '').length < 2) return null;
  return n.slice(0, 120);
}

// ---------- Funções públicas (aluno) ----------
const quiz = {
  quiz_info: () => ({ total: get('SELECT COUNT(*) n FROM nr22_questions WHERE ativa = 1').n, duracao: DUR_MIN, minimo: MIN_PCT, configurado: configured() }),

  quiz_lookup: ({ p_device, p_attempt, p_token }) => {
    sweep();
    let a = null;
    if (p_attempt && p_token) { try { a = own(p_attempt, p_token); } catch { a = null; } }
    if (!a && p_device) a = get('SELECT * FROM nr22_attempts WHERE device_id = ? ORDER BY inicio DESC LIMIT 1', String(p_device));
    if (!a) return null;
    // Página reaberta com a prova em andamento: anulada.
    if (a.status === 'em_andamento') {
      if (Date.now() > Date.parse(a.prazo)) grade(a.id, 'tempo_esgotado');
      else annul(a.id, 'reaberta', 'Página fechada ou recarregada durante a prova');
    }
    return resultJson(a.id);
  },

  quiz_start: ({ p_nome, p_device }) => {
    const nome = validName(p_nome);
    if (!nome) fail('nome_invalido');
    if (!configured()) fail('nao_configurado');
    const qs = all('SELECT * FROM nr22_questions WHERE ativa = 1 ORDER BY ordem, id');
    if (!qs.length) fail('sem_questoes');
    const device = String(p_device || '').slice(0, 64) || null;
    if (device) for (const open of all(`SELECT id FROM nr22_attempts WHERE device_id = ? AND status = 'em_andamento'`, device)) annul(open.id, 'nova_tentativa', 'Nova prova iniciada com outra em andamento');
    const id = crypto.randomUUID();
    const token = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    const nn = norm(nome);
    const order = shuffle(qs);
    const perms = new Map(order.map((q) => [q.id, shuffle(LETTERS).join('')]));
    tx(() => {
      const numero = get('SELECT COUNT(*) n FROM nr22_attempts WHERE nome_normalizado = ?', nn).n + 1;
      run(`INSERT INTO nr22_attempts (id, token, nome, nome_normalizado, numero, device_id, inicio, prazo, ultimo_sinal, status, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'em_andamento', ?)`,
        id, token, nome, nn, numero, device, iso(now), iso(now + DUR_MIN * 60e3), iso(now), order.length);
      order.forEach((q, i) => run('INSERT INTO nr22_attempt_questions (attempt_id, question_id, posicao, perm) VALUES (?, ?, ?, ?)', id, q.id, i + 1, perms.get(q.id)));
    });
    const a = get('SELECT * FROM nr22_attempts WHERE id = ?', id);
    return {
      id, token, nome, numero: a.numero, ...live(a),
      // Sem gabarito: só o enunciado e as alternativas já embaralhadas.
      questoes: order.map((q, i) => ({ qid: q.id, num: i + 1, enunciado: q.enunciado, opcoes: [...perms.get(q.id)].map((orig, k) => ({ letra: LETTERS[k], texto: altText(q, orig) })) })),
    };
  },

  quiz_answer: ({ p_attempt, p_token, p_qid, p_letra }) => {
    const a = own(p_attempt, p_token);
    if (a.status !== 'em_andamento') return { encerrada: true, resultado: resultJson(a.id) };
    if (Date.now() > Date.parse(a.prazo) + GRACE_MS) { grade(a.id, 'tempo_esgotado'); return { encerrada: true, resultado: resultJson(a.id) }; }
    const aq = get('SELECT perm FROM nr22_attempt_questions WHERE attempt_id = ? AND question_id = ?', a.id, Number(p_qid));
    const k = LETTERS.indexOf(String(p_letra || '').toUpperCase());
    if (!aq || k < 0) fail('resposta_invalida');
    const now = iso();
    run(`INSERT INTO nr22_answers (attempt_id, question_id, marcada, horario) VALUES (?, ?, ?, ?)
      ON CONFLICT (attempt_id, question_id) DO UPDATE SET marcada = excluded.marcada, horario = excluded.horario`, a.id, Number(p_qid), aq.perm[k], now);
    run('UPDATE nr22_attempts SET ultimo_sinal = ? WHERE id = ?', now, a.id);
    return { ok: true, ...live(a) };
  },

  quiz_ping: ({ p_attempt, p_token }) => {
    const a = own(p_attempt, p_token);
    if (a.status === 'em_andamento' && Date.now() > Date.parse(a.prazo) + GRACE_MS) grade(a.id, 'tempo_esgotado');
    const cur = get('SELECT * FROM nr22_attempts WHERE id = ?', a.id);
    if (cur.status !== 'em_andamento') return { encerrada: true, resultado: resultJson(a.id) };
    run('UPDATE nr22_attempts SET ultimo_sinal = ? WHERE id = ?', iso(), a.id);
    return live(cur);
  },

  quiz_cheat: ({ p_attempt, p_token, p_tipo, p_motivo }) => {
    const a = own(p_attempt, p_token);
    if (a.status === 'em_andamento') {
      if (Date.now() > Date.parse(a.prazo)) grade(a.id, 'tempo_esgotado');
      else annul(a.id, String(p_tipo || 'cola').slice(0, 40), String(p_motivo || 'Cola detectada').slice(0, 200));
    }
    return resultJson(a.id);
  },

  quiz_finish: ({ p_attempt, p_token, p_tempo }) => {
    const a = own(p_attempt, p_token);
    if (a.status === 'em_andamento') {
      const prazo = Date.parse(a.prazo);
      const late = Date.now() > prazo || (p_tempo && Date.now() > prazo - 5000);
      grade(a.id, late ? 'tempo_esgotado' : 'finalizada');
    }
    return resultJson(a.id);
  },
};

// ---------- Administrador ----------
function adminCheck(token) {
  const s = token && get('SELECT admin_id, expira FROM nr22_admin_sessions WHERE token = ?', String(token));
  if (!s || s.expira < iso()) fail('nao_autorizado', 401);
  return s.admin_id;
}
const LOCK_MS = 5 * 60e3;
const statusLabel = (a) => (a.status === 'anulada_cola' ? 'Anulado por cola' : a.status === 'em_andamento' ? 'Em andamento'
  : a.status === 'tempo_esgotado' ? `Tempo esgotado (${a.aprovado ? 'Aprovado' : 'Reprovado'})` : a.aprovado ? 'Aprovado' : 'Reprovado');

function questionStats() {
  const done = `a.status IN ('finalizada','tempo_esgotado')`;
  return all('SELECT * FROM nr22_questions ORDER BY ordem, id').map((q) => {
    const total = get(`SELECT COUNT(*) n FROM nr22_attempt_questions aq JOIN nr22_attempts a ON a.id = aq.attempt_id WHERE aq.question_id = ? AND ${done}`, q.id).n;
    const counts = Object.fromEntries(LETTERS.map((l) => [l, get(`SELECT COUNT(*) n FROM nr22_answers x JOIN nr22_attempts a ON a.id = x.attempt_id WHERE x.question_id = ? AND x.marcada = ? AND ${done}`, q.id, l).n]));
    const certos = q.correta ? counts[q.correta] : 0;
    return { id: q.id, ordem: q.ordem, enunciado: q.enunciado, correta: q.correta, ativa: !!q.ativa, total, certos, pct: total ? Math.round((100 * certos) / total) : 0, counts };
  });
}

const admin = {
  admin_login: ({ p_usuario, p_senha }) => {
    const u = get('SELECT * FROM nr22_admins WHERE usuario = ?', String(p_usuario || '').trim());
    if (!u) fail('login_invalido', 401);
    if (u.bloqueado_ate && u.bloqueado_ate > iso()) fail(`bloqueado:${Math.ceil((Date.parse(u.bloqueado_ate) - Date.now()) / 60e3)}`, 429);
    if (!bcrypt.compareSync(String(p_senha || ''), u.senha_hash)) {
      const falhas = u.falhas + 1;
      if (falhas >= 5) { run('UPDATE nr22_admins SET falhas = 0, bloqueado_ate = ? WHERE id = ?', iso(Date.now() + LOCK_MS), u.id); fail('bloqueado:5', 429); }
      run('UPDATE nr22_admins SET falhas = ? WHERE id = ?', falhas, u.id);
      fail(`login_invalido:${5 - falhas}`, 401);
    }
    run('UPDATE nr22_admins SET falhas = 0, bloqueado_ate = NULL WHERE id = ?', u.id);
    run('DELETE FROM nr22_admin_sessions WHERE expira < ?', iso());
    const token = crypto.randomBytes(32).toString('hex');
    run('INSERT INTO nr22_admin_sessions (token, admin_id, expira) VALUES (?, ?, ?)', token, u.id, iso(Date.now() + 12 * 3600e3));
    return { token, usuario: u.usuario };
  },
  admin_logout: ({ p_token }) => { run('DELETE FROM nr22_admin_sessions WHERE token = ?', String(p_token || '')); return { ok: true }; },
  admin_change_password: ({ p_token, p_atual, p_nova }) => {
    const id = adminCheck(p_token);
    const u = get('SELECT * FROM nr22_admins WHERE id = ?', id);
    if (!bcrypt.compareSync(String(p_atual || ''), u.senha_hash)) fail('senha_atual_errada');
    if (String(p_nova || '').length < 6) fail('senha_curta');
    run('UPDATE nr22_admins SET senha_hash = ? WHERE id = ?', bcrypt.hashSync(String(p_nova), 10), id);
    return { ok: true };
  },
  admin_overview: ({ p_token }) => {
    adminCheck(p_token);
    sweep();
    const rows = all(`SELECT a.*, (SELECT COUNT(*) FROM nr22_attempts b WHERE b.nome_normalizado = a.nome_normalizado) AS vezes FROM nr22_attempts a ORDER BY a.inicio DESC`)
      .map((a) => ({
        id: a.id, nome: a.nome, numero: a.numero, vezes: a.vezes, inicio: a.inicio, fim: a.fim, status: a.status, status_label: statusLabel(a),
        acertos: a.acertos, total: a.total, porcentagem: a.porcentagem, aprovado: !!a.aprovado, motivo: a.motivo_anulacao,
        duracao_s: a.fim ? Math.max(0, Math.round((Date.parse(a.fim) - Date.parse(a.inicio)) / 1000)) : null,
      }));
    const done = rows.filter((r) => r.status === 'finalizada' || r.status === 'tempo_esgotado');
    const graded = rows.filter((r) => r.porcentagem != null);
    const pcts = graded.map((r) => r.porcentagem);
    return {
      cards: {
        alunos: new Set(all('SELECT nome_normalizado FROM nr22_attempts').map((r) => r.nome_normalizado)).size,
        tentativas: rows.length,
        aprovados: done.filter((r) => r.aprovado).length,
        reprovados: done.filter((r) => !r.aprovado).length + rows.filter((r) => r.status === 'anulada_cola').length,
        anulados: rows.filter((r) => r.status === 'anulada_cola').length,
        media: pcts.length ? Math.round(pcts.reduce((s, x) => s + x, 0) / pcts.length) : 0,
        maior: pcts.length ? Math.max(...pcts) : 0,
        menor: pcts.length ? Math.min(...pcts) : 0,
      },
      tentativas: rows, estatisticas: questionStats(), configurado: configured(),
    };
  },
  admin_attempt_detail: ({ p_token, p_id }) => {
    adminCheck(p_token);
    const a = get('SELECT * FROM nr22_attempts WHERE id = ?', String(p_id || ''));
    if (!a) fail('nao_encontrada', 404);
    const vezes = get('SELECT COUNT(*) n FROM nr22_attempts WHERE nome_normalizado = ?', a.nome_normalizado).n;
    return {
      tentativa: { ...a, token: undefined, vezes, aprovado: !!a.aprovado, status_label: statusLabel(a), duracao_s: a.fim ? Math.max(0, Math.round((Date.parse(a.fim) - Date.parse(a.inicio)) / 1000)) : null },
      questoes: all(`SELECT aq.posicao, q.*, x.marcada, x.correta AS acertou, x.horario FROM nr22_attempt_questions aq JOIN nr22_questions q ON q.id = aq.question_id
        LEFT JOIN nr22_answers x ON x.attempt_id = aq.attempt_id AND x.question_id = aq.question_id WHERE aq.attempt_id = ? ORDER BY aq.posicao`, a.id)
        .map((q) => ({
          num: q.posicao, enunciado: q.enunciado, marcada: q.marcada, marcada_texto: altText(q, q.marcada), correta: q.correta, correta_texto: altText(q, q.correta),
          acertou: q.marcada ? q.marcada === q.correta : false, horario: q.horario,
        })),
      eventos: all('SELECT tipo, detalhe, horario FROM nr22_cheat_events WHERE attempt_id = ? ORDER BY horario', a.id),
    };
  },
  admin_questions: ({ p_token }) => { adminCheck(p_token); return all('SELECT * FROM nr22_questions ORDER BY ordem, id').map((q) => ({ ...q, ativa: !!q.ativa })); },
  admin_question_save: ({ p_token, p_id, p_enunciado, p_a, p_b, p_c, p_d, p_correta, p_ativa }) => {
    adminCheck(p_token);
    const t = (v) => String(v || '').trim().slice(0, 1000);
    const [e, a, b, c, d] = [p_enunciado, p_a, p_b, p_c, p_d].map(t);
    const correta = String(p_correta || '').toUpperCase();
    if (!e) fail('enunciado_vazio');
    if (![a, b, c, d].every(Boolean)) fail('alternativas_vazias');
    if (!LETTERS.includes(correta)) fail('correta_invalida');
    const ativa = p_ativa === false ? 0 : 1;
    if (p_id) {
      if (!get('SELECT 1 FROM nr22_questions WHERE id = ?', Number(p_id))) fail('nao_encontrada', 404);
      run(`UPDATE nr22_questions SET enunciado = ?, alt_a = ?, alt_b = ?, alt_c = ?, alt_d = ?, correta = ?, ativa = ?, atualizado_em = ? WHERE id = ?`, e, a, b, c, d, correta, ativa, iso(), Number(p_id));
      return { id: Number(p_id) };
    }
    const ordem = (get('SELECT MAX(ordem) m FROM nr22_questions').m || 0) + 1;
    return { id: Number(run('INSERT INTO nr22_questions (ordem, enunciado, alt_a, alt_b, alt_c, alt_d, correta, ativa) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ordem, e, a, b, c, d, correta, ativa).lastInsertRowid) };
  },
  admin_question_active: ({ p_token, p_id, p_ativa }) => {
    adminCheck(p_token);
    run('UPDATE nr22_questions SET ativa = ?, atualizado_em = ? WHERE id = ?', p_ativa ? 1 : 0, iso(), Number(p_id));
    return { ok: true };
  },
  admin_reset: ({ p_token }) => {
    adminCheck(p_token);
    const n = get('SELECT COUNT(*) n FROM nr22_attempts').n;
    tx(() => {
      run('DELETE FROM nr22_cheat_events');
      run('DELETE FROM nr22_answers');
      run('DELETE FROM nr22_attempt_questions');
      run('DELETE FROM nr22_attempts');
    });
    return { apagadas: n };
  },
};

const FUNCS = { ...quiz, ...admin };
export const router = Router();
router.post('/nr22/rpc/:fn', (req, res) => {
  const fn = FUNCS[req.params.fn];
  if (!fn) return res.status(404).json({ error: 'funcao_desconhecida' });
  try {
    res.json(fn(req.body || {}) ?? null);
  } catch (e) {
    if (e instanceof RpcError) return res.status(e.status).json({ error: e.code });
    console.error('[nr22]', e);
    res.status(500).json({ error: 'erro_interno' });
  }
});

/** O site (aluno e painel), com as páginas sempre atualizadas. */
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
export const site = express.static(PUBLIC, {
  setHeaders: (res, file) => {
    if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex');
  },
});

/** Varredura a cada 15 s (anula quem sumiu e encerra quem passou do prazo). */
export function startNr22Sweep() {
  setInterval(() => { try { sweep(); } catch (e) { console.error('[nr22] varredura', e); } }, 15e3).unref();
}
