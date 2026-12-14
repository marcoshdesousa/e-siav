// Formulários públicos (fora do app, sem login): site/formulario/<link>. A pessoa põe o nome e o
// clube e responde. O administrador geral e os clubes criam formulários, pegam o link e veem as
// respostas (cada um só os seus). No formulário do clube, a resposta já fica com o nome do clube.
import { Router } from 'express';
import { all, get, run } from '../db.js';
import { requireAuth } from '../auth.js';
import { fail, int } from '../util.js';

const r = Router();
/** Quem cuida do formulário: o administrador geral ou o clube (cada um vê só os seus). */
const manager = [requireAuth('admin', 'club'), (req, _res, next) => {
  const a = req.actor;
  if (a.type === 'admin') { if (a.district_id) fail(403, 'Só o administrador geral'); req.owner = ['admin', 0]; } else req.owner = ['club', a.id];
  next();
}];
const P = (sub = '') => [`/admin/formularios${sub}`, `/club/formularios${sub}`];

run(`CREATE TABLE IF NOT EXISTS forms (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  clubs TEXT NOT NULL DEFAULT '[]',
  questions TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`);
run(`CREATE TABLE IF NOT EXISTS form_responses (
  id INTEGER PRIMARY KEY,
  form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  club TEXT NOT NULL,
  answers TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`);
run('CREATE INDEX IF NOT EXISTS idx_form_responses_form ON form_responses(form_id)');
// Editar não muda o link nem mexe nas respostas: cada mudança nas perguntas vira uma versão nova, e
// cada resposta guarda a versão que a pessoa respondeu (quem já estava respondendo ainda consegue enviar).
run(`CREATE TABLE IF NOT EXISTS form_versions (
  form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  questions TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (form_id, version)
)`);
for (const [t, col, def] of [['forms', 'version', 'INTEGER NOT NULL DEFAULT 1'], ['form_responses', 'version', 'INTEGER NOT NULL DEFAULT 1'],
  ['forms', 'owner_type', "TEXT NOT NULL DEFAULT 'admin'"], ['forms', 'owner_id', 'INTEGER NOT NULL DEFAULT 0'],
  // O que a pessoa informa antes de começar: só o nome, nome e clube, ou nome, distrito e clube.
  ['forms', 'ask', "TEXT NOT NULL DEFAULT 'clube'"], ['form_responses', 'district', 'TEXT'],
  // Distritos escritos por quem criou, cada um com os seus clubes: [{ name, clubs: [...] }].
  ['forms', 'districts', "TEXT NOT NULL DEFAULT '[]'"],
  // Mensagem no fim (vazia: a padrão) e se esconde a opção "Outro clube/distrito".
  ['forms', 'end_message', 'TEXT'], ['forms', 'no_other', 'INTEGER NOT NULL DEFAULT 0']]) {
  if (!all(`PRAGMA table_info(${t})`).some((c) => c.name === col)) run(`ALTER TABLE ${t} ADD COLUMN ${col} ${def}`);
}

/** Cada pergunta tem um código fixo: mudar o texto mantém o código (e as respostas juntas no resumo). */
const newId = () => 'q' + Math.random().toString(36).slice(2, 8);
const validId = (id) => /^[a-z0-9]{2,12}$/.test(String(id || ''));
/** fresh: pergunta sem código ganha um novo (sorteado); senão (formulário antigo) q1, q2... */
const withIds = (qs, fresh = false) => {
  const seen = new Set();
  const given = new Set(qs.map((q) => q.id).filter(validId));
  return qs.map((q, i) => {
    let id = validId(q.id) && !seen.has(q.id) ? q.id : fresh ? newId() : `q${i + 1}`;
    while (seen.has(id) || (id !== q.id && given.has(id))) id = newId();
    seen.add(id);
    return { ...q, id };
  });
};
/** Formulários antigos: dá código às perguntas e guarda a versão 1. */
function ensureVersions() {
  for (const f of all('SELECT id, version, questions FROM forms')) {
    const qs = JSON.parse(f.questions);
    if (qs.some((q) => !q.id)) run('UPDATE forms SET questions = ? WHERE id = ?', JSON.stringify(withIds(qs)), f.id);
    const cur = get('SELECT questions FROM forms WHERE id = ?', f.id).questions;
    run('INSERT OR IGNORE INTO form_versions (form_id, version, questions) VALUES (?, ?, ?)', f.id, f.version, cur);
  }
}

/** Tipos de pergunta: estrelas (1 a 5), sim ou não, texto e escolha (uma das opções). */
const TYPES = ['estrelas', 'simnao', 'texto', 'curto', 'escolha'];

// O primeiro formulário (pedido do dono do app): avaliação do Distrito Palmares 2026.
const CLUBS_PALMARES = ['Clube Titânio', 'Clube Alfa', 'Clube Querubins', 'Clube Astro de Luz', 'Clube Estrela Guia', 'Clube Samuel Snow'];
if (!get(`SELECT 1 FROM app_flags WHERE key = 'formulario-avaliacao-2026'`)) {
  run('INSERT OR IGNORE INTO forms (slug, title, description, clubs, questions) VALUES (?, ?, ?, ?, ?)',
    'avaliacao-2026', 'Avaliação do Distrito Palmares 2026',
    'A sua opinião ajuda a deixar o próximo ano ainda melhor. Leva só um minutinho!',
    JSON.stringify(CLUBS_PALMARES),
    JSON.stringify([
      { type: 'estrelas', q: 'Como você avalia a organização do Distrito Palmares em 2026?' },
      { type: 'texto', q: 'O que você espera do Distrito Palmares no ano de 2027?' },
      { type: 'simnao', q: 'Você quer um acampamento distrital ou um pernoite em 2027?' },
      { type: 'simnao', q: 'Você quer um carrossel de especialidades distrital em 2027?' },
      { type: 'simnao', q: 'Você quer uma Olimpíada distrital em 2027?' },
      { type: 'texto', q: 'O que você deseja para o Distrito Palmares?' },
    ]));
  run(`INSERT OR IGNORE INTO app_flags (key) VALUES ('formulario-avaliacao-2026')`);
}
// Palpite do nome do Distripori (pedido do dono do app): só os clubes do Distrito Palmares, sem "Outro".
// Quem acertar ganha a inscrição; a equipe distrital fala com a pessoa pelo WhatsApp ou Instagram.
if (!get(`SELECT 1 FROM app_flags WHERE key = 'formulario-distripori'`)) {
  if (!get(`SELECT 1 FROM forms WHERE slug = 'palpite-distripori'`)) {
    run('INSERT INTO forms (slug, title, description, clubs, questions, ask, end_message, no_other) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
      'palpite-distripori', 'Palpite do Distripori',
      'Qual vai ser o nome do acampamento Distripori? Dê o seu palpite: quem acertar ganha a inscrição de graça!',
      JSON.stringify(['Clube Estrela Guia', 'Clube Titânio', 'Clube Samuel Snow', 'Clube Querubins', 'Clube Astro de Luz', 'Clube Alfa']),
      JSON.stringify([
        { id: 'unidade', type: 'curto', q: 'Qual é o nome da sua unidade?' },
        { id: 'contato', type: 'curto', q: 'Seu WhatsApp (com DDD) ou @ do Instagram, para falarmos com você se acertar' },
        { id: 'palpite', type: 'curto', q: 'Qual é o seu palpite para o nome do Distripori?' },
      ]),
      'clube',
      'O seu palpite vai ser analisado. Caso você ganhe, a nossa equipe distrital entrará em contato com você pelo WhatsApp ou pelo Instagram.');
  }
  run(`INSERT OR IGNORE INTO app_flags (key) VALUES ('formulario-distripori')`);
}
ensureVersions();

const parse = (f) => f && { ...f, clubs: JSON.parse(f.clubs), districts: JSON.parse(f.districts || '[]'), questions: JSON.parse(f.questions), active: !!f.active };
const bySlug = (slug) => parse(get('SELECT * FROM forms WHERE slug = ?', String(slug)));
/** nome: só o nome; clube: nome e clube; distrito_so: nome e distrito; distrito: nome, distrito e clube. */
const ASKS = ['nome', 'clube', 'distrito_so', 'distrito'];
/** Formulário do clube que não pergunta o clube: a resposta já fica com o nome do clube. */
const fixedClub = (f) => (f.owner_type === 'club' && (f.ask === 'nome' || (f.ask === 'clube' && !f.clubs.length))
  ? get('SELECT name FROM clubs WHERE id = ?', f.owner_id)?.name || null : null);
/** Distritos do app com os clubes de cada um (sugestão para preencher a lista no formulário). */
/** Os distritos do formulário (formulário antigo sem lista: os do app). */
const districtsOf = (f) => (f.districts.length ? f.districts : districtList());
const districtList = () => {
  const clubs = all('SELECT name, district_id FROM clubs WHERE is_app = 0 ORDER BY name');
  return all('SELECT id, name FROM districts WHERE is_app = 0 ORDER BY name')
    .map((d) => ({ name: d.name, clubs: clubs.filter((c) => c.district_id === d.id).map((c) => c.name) }));
};
/** O formulário desta conta (404 se for de outro). */
function own(req, id) {
  const f = parse(get('SELECT * FROM forms WHERE id = ? AND owner_type = ? AND owner_id = ?', int(id), ...req.owner));
  if (!f) fail(404, 'Formulário não encontrado');
  return f;
}

// ---------- Público ----------
r.get('/public/formularios/:slug', (req, res) => {
  const f = bySlug(req.params.slug);
  if (!f) fail(404, 'Formulário não encontrado');
  const fixed = fixedClub(f);
  res.json({
    slug: f.slug, title: f.title, description: f.description, end_message: f.end_message || null, no_other: !!f.no_other, ask: fixed ? 'nome' : f.ask, clubs: f.ask === 'clube' ? f.clubs : [],
    districts: f.ask.startsWith('distrito') && !fixed ? districtsOf(f) : [], club_fixed: fixed, questions: f.questions, version: f.version, active: f.active,
  });
});

// Contra envio em massa: no máximo 20 respostas por hora do mesmo aparelho/rede.
const sentBy = new Map();
function tooMany(ip) {
  const now = Date.now();
  const list = (sentBy.get(ip) || []).filter((t) => now - t < 3600e3);
  list.push(now);
  sentBy.set(ip, list);
  if (sentBy.size > 5000) sentBy.clear();
  return list.length > 20;
}

r.post('/public/formularios/:slug', (req, res) => {
  // Atrás do proxy do Render o IP de quem enviou vem no X-Forwarded-For.
  if (tooMany(String(req.headers['x-forwarded-for'] || req.ip).split(',')[0].trim())) fail(429, 'Muitas respostas daqui. Tente de novo mais tarde.');
  const f = bySlug(req.params.slug);
  if (!f) fail(404, 'Formulário não encontrado');
  if (!f.active) fail(400, 'Este formulário não está mais recebendo respostas');
  const name = String(req.body.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (name.length < 3) fail(400, 'Escreva o seu nome');
  const typed = (v, other) => {
    const t = String(v || '').trim().slice(0, 80);
    return t === 'Outro' ? String(other || '').trim().replace(/\s+/g, ' ').slice(0, 80) : t;
  };
  const fixed = fixedClub(f);
  let club = fixed || '';
  let district = null;
  if (!fixed && f.ask.startsWith('distrito')) {
    district = typed(req.body.district, req.body.district_other);
    if (district.length < 2) fail(400, 'Escolha o seu distrito');
  }
  if (!fixed && (f.ask === 'clube' || f.ask === 'distrito')) {
    club = typed(req.body.club, req.body.club_other);
    if (club.length < 2) fail(400, 'Escolha o seu clube');
  }
  // Sem a opção "Outro": só vale o que está na lista.
  if (f.no_other && !fixed) {
    const ds = f.ask.startsWith('distrito') ? districtsOf(f) : [];
    if (district != null && !ds.some((d) => d.name === district)) fail(400, 'Escolha o seu distrito na lista');
    const list = f.ask === 'clube' ? f.clubs : f.ask === 'distrito' ? (ds.find((d) => d.name === district)?.clubs || []) : null;
    if (list && !list.includes(club)) fail(400, 'Escolha o seu clube na lista');
  }
  const sent = Array.isArray(req.body.answers) ? req.body.answers : [];
  // Vale a versão que a pessoa abriu (se o formulário foi editado no meio, a resposta continua valendo).
  const v = get('SELECT version, questions FROM form_versions WHERE form_id = ? AND version = ?', f.id, int(req.body.version) || f.version)
    || { version: f.version, questions: JSON.stringify(f.questions) };
  const questions = JSON.parse(v.questions);
  const answers = questions.map((q, i) => {
    const a = sent[i];
    if (q.type === 'estrelas') {
      const n = int(a);
      if (!(n >= 1 && n <= 5)) fail(400, `Responda a pergunta ${i + 1} (de 1 a 5 estrelas)`);
      return n;
    }
    if (q.type === 'simnao') {
      if (a !== 'sim' && a !== 'nao') fail(400, `Responda a pergunta ${i + 1} (sim ou não)`);
      return a;
    }
    if (q.type === 'escolha') {
      if (!q.options?.includes(a)) fail(400, `Responda a pergunta ${i + 1}`);
      return a;
    }
    const raw = String(a || '').trim();
    // Resposta curta: uma linha só (até 200 letras); texto livre: até 2000.
    const t = q.type === 'curto' ? raw.replace(/\s+/g, ' ').slice(0, 200) : raw.slice(0, 2000);
    if (!t) fail(400, `Responda a pergunta ${i + 1}`);
    return t;
  });
  run('INSERT INTO form_responses (form_id, name, club, district, answers, version) VALUES (?, ?, ?, ?, ?, ?)', f.id, name, club, district, JSON.stringify(answers), v.version);
  res.json({ ok: true });
});

// ---------- Administrador geral e clube ----------
r.get(P(), ...manager, (req, res) => {
  res.json(all(`SELECT f.*, (SELECT COUNT(*) FROM form_responses x WHERE x.form_id = f.id) AS responses,
      (SELECT MAX(created_at) FROM form_responses x WHERE x.form_id = f.id) AS last_at
    FROM forms f WHERE f.owner_type = ? AND f.owner_id = ? ORDER BY f.id DESC`, ...req.owner).map(parse));
});

const slugify = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'formulario';

/** Confere o que vem da tela de criar/editar. */
function cleanForm(body) {
  const title = String(body.title || '').trim().slice(0, 100);
  if (title.length < 3) fail(400, 'Dê um título ao formulário');
  const clubs = (Array.isArray(body.clubs) ? body.clubs : []).map((c) => String(c).trim().slice(0, 60)).filter(Boolean).slice(0, 40);
  const questions = withIds((Array.isArray(body.questions) ? body.questions : []).map((q) => ({
    id: q?.id,
    type: TYPES.includes(q?.type) ? q.type : 'texto',
    q: String(q?.q || '').trim().slice(0, 200),
    ...(q?.type === 'escolha' ? { options: (Array.isArray(q.options) ? q.options : []).map((o) => String(o).trim().slice(0, 80)).filter(Boolean).slice(0, 12) } : {}),
  })).filter((q) => q.q), true);
  if (!questions.length) fail(400, 'Coloque pelo menos uma pergunta');
  if (questions.some((q) => q.type === 'escolha' && q.options.length < 2)) fail(400, 'Pergunta de escolha precisa de pelo menos 2 opções');
  const ask = ASKS.includes(body.ask) ? body.ask : 'clube';
  const endMessage = String(body.end_message || '').trim().slice(0, 400) || null;
  const noOther = body.no_other ? 1 : 0;
  const districts = (Array.isArray(body.districts) ? body.districts : []).map((d) => ({
    name: String(d?.name || '').trim().slice(0, 60),
    clubs: ask === 'distrito' ? (Array.isArray(d?.clubs) ? d.clubs : []).map((c) => String(c).trim().slice(0, 60)).filter(Boolean).slice(0, 60) : [],
  })).filter((d) => d.name).slice(0, 40);
  if (ask === 'clube' && !clubs.length && !body.owner_club) fail(400, 'Coloque pelo menos um clube na lista');
  if (ask.startsWith('distrito') && !districts.length) fail(400, 'Coloque pelo menos um distrito');
  const empty = ask === 'distrito' && districts.find((d) => !d.clubs.length);
  if (empty) fail(400, `Coloque pelo menos um clube no ${empty.name}`);
  return { title, description: String(body.description || '').trim().slice(0, 400), clubs: ask === 'clube' ? clubs : [], districts: ask.startsWith('distrito') ? districts : [], questions, ask, end_message: endMessage, no_other: noOther };
}

// Sugestão: os distritos do app com os clubes (para não precisar escrever tudo).
r.get(P('-distritos'), ...manager, (_req, res) => res.json(districtList()));

r.post(P(), ...manager, (req, res) => {
  const f = cleanForm({ ...req.body, owner_club: req.owner[0] === 'club' });
  let slug = slugify(req.body.slug || f.title);
  for (let i = 2; get('SELECT 1 FROM forms WHERE slug = ?', slug); i++) slug = `${slugify(req.body.slug || f.title).slice(0, 36)}-${i}`;
  const id = Number(run('INSERT INTO forms (slug, title, description, clubs, districts, questions, ask, end_message, no_other, owner_type, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    slug, f.title, f.description, JSON.stringify(f.clubs), JSON.stringify(f.districts), JSON.stringify(f.questions), f.ask, f.end_message, f.no_other, ...req.owner).lastInsertRowid);
  run('INSERT INTO form_versions (form_id, version, questions) VALUES (?, 1, ?)', id, JSON.stringify(f.questions));
  res.json(parse(get('SELECT * FROM forms WHERE id = ?', id)));
});

// Abrir ou fechar para novas respostas.
r.put(P('/:id'), ...manager, (req, res) => {
  const f = own(req, req.params.id);
  run('UPDATE forms SET active = ? WHERE id = ?', req.body.active ? 1 : 0, f.id);
  res.json({ ok: true });
});

// Editar (mesmo recebendo respostas): título, texto, clubes e perguntas. O link não muda e as
// respostas que já existem continuam com as perguntas que foram respondidas.
r.put(P('/:id/editar'), ...manager, (req, res) => {
  const cur = own(req, req.params.id);
  const f = cleanForm({ ...req.body, owner_club: req.owner[0] === 'club' });
  // Pergunta que mudou de tipo vira outra pergunta (as respostas antigas não se misturam).
  const before = new Map(cur.questions.map((q) => [q.id, q.type]));
  f.questions = f.questions.map((q) => (before.has(q.id) && before.get(q.id) !== q.type ? { ...q, id: newId() } : q));
  let { version } = cur;
  if (JSON.stringify(f.questions) !== JSON.stringify(cur.questions)) {
    version++;
    run('INSERT INTO form_versions (form_id, version, questions) VALUES (?, ?, ?)', cur.id, version, JSON.stringify(f.questions));
  }
  run('UPDATE forms SET title = ?, description = ?, clubs = ?, districts = ?, questions = ?, ask = ?, end_message = ?, no_other = ?, version = ? WHERE id = ?',
    f.title, f.description, JSON.stringify(f.clubs), JSON.stringify(f.districts), JSON.stringify(f.questions), f.ask, f.end_message, f.no_other, version, cur.id);
  res.json(parse(get('SELECT * FROM forms WHERE id = ?', cur.id)));
});

r.delete(P('/:id'), ...manager, (req, res) => {
  run('DELETE FROM forms WHERE id = ?', own(req, req.params.id).id);
  res.json({ ok: true });
});

r.get(P('/:id/respostas'), ...manager, (req, res) => {
  const f = own(req, req.params.id);
  // Cada resposta vem com as perguntas da versão que a pessoa respondeu.
  const versions = new Map(all('SELECT version, questions FROM form_versions WHERE form_id = ?', f.id).map((v) => [v.version, JSON.parse(v.questions)]));
  const rows = all('SELECT id, name, club, district, answers, version, created_at FROM form_responses WHERE form_id = ? ORDER BY id DESC', f.id)
    .map((x) => ({ ...x, answers: JSON.parse(x.answers), questions: versions.get(x.version) || f.questions }));
  res.json({ form: f, responses: rows });
});

r.delete(P('/:id/respostas/:rid'), ...manager, (req, res) => {
  run('DELETE FROM form_responses WHERE id = ? AND form_id = ?', int(req.params.rid), own(req, req.params.id).id);
  res.json({ ok: true });
});

export default r;
