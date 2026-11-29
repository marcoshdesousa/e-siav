// Registrar clube pelo app (sem WhatsApp): a pessoa vê o que o clube ganha, preenche os dados e paga
// o plano do clube no Pix (R$ 15,85, os primeiros 30 dias). Quando o pagamento é confirmado (sozinho
// pela SyncPay ou pela equipe), o clube é criado e o código e a senha aparecem na mesma página.
import crypto from 'node:crypto';
import { Router } from 'express';
import { all, get, run } from '../db.js';
import { fail, int, str } from '../util.js';
import { checkPayment, createPayment, onPaid, payMode, paymentOut } from '../payments.js';
import { CLUB_PLANS } from '../clubPlan.js';
import { createClub, districtByName } from '../clubCreate.js';

const r = Router();

run(`CREATE TABLE IF NOT EXISTS club_registrations (
  id INTEGER PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL,
  payment_id INTEGER,
  club_id INTEGER,
  password TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`);

const price = () => CLUB_PLANS.mensal.price_cents;
const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

// Pagou: cria o clube (uma vez) com os dados da inscrição.
onPaid('clube-novo', (_p, ref) => {
  const reg = get('SELECT * FROM club_registrations WHERE id = ?', int(ref.reg));
  if (!reg || reg.club_id) return;
  const d = JSON.parse(reg.data);
  const districtId = d.district_id && get('SELECT 1 FROM districts WHERE id = ? AND is_app = 0', d.district_id) ? d.district_id : districtByName(d.district_name);
  const club = createClub({ districtId, name: d.club, director: d.director });
  run('UPDATE club_registrations SET club_id = ?, password = ? WHERE id = ?', club.id, club.password, reg.id);
});

r.get('/public/registrar-clube', (_req, res) => {
  res.json({
    price_cents: price(), pay: payMode() !== 'off',
    districts: all('SELECT id, name FROM districts WHERE is_app = 0 ORDER BY name'),
  });
});

// Contra pedidos em massa: no máximo 8 por hora do mesmo aparelho/rede.
const sentBy = new Map();
function tooMany(ip) {
  const now = Date.now();
  const list = (sentBy.get(ip) || []).filter((t) => now - t < 3600e3);
  list.push(now);
  sentBy.set(ip, list);
  if (sentBy.size > 5000) sentBy.clear();
  return list.length > 8;
}

r.post('/public/registrar-clube', async (req, res) => {
  if (tooMany(String(req.headers['x-forwarded-for'] || req.ip).split(',')[0].trim())) fail(429, 'Muitos pedidos daqui. Tente de novo mais tarde.');
  const b = req.body || {};
  const club = str(b.club, 80);
  const director = str(b.director, 100);
  const church = str(b.church, 100);
  const city = str(b.city, 80);
  const bairro = str(b.bairro, 80);
  const uf = UFS.includes(b.uf) ? b.uf : '';
  const phone = String(b.phone || '').replace(/\D/g, '').slice(0, 13);
  if (!club || club.replace(/^(clube|club)\s*/i, '').length < 2) fail(400, 'Escreva o nome do clube');
  if (!director) fail(400, 'Escreva o nome do diretor');
  if (!church || !uf || !city) fail(400, 'Preencha a igreja, o estado e a cidade');
  if (phone.length < 10) fail(400, 'Escreva um WhatsApp para contato (com DDD)');
  const districtId = int(b.district_id);
  const districtName = str(b.district_name, 80);
  if (!(districtId && get('SELECT 1 FROM districts WHERE id = ? AND is_app = 0', districtId)) && (!districtName || districtName.length < 3)) fail(400, 'Escolha ou escreva o distrito');
  const token = crypto.randomBytes(18).toString('base64url');
  const data = { club, director, church, uf, city, bairro, phone, district_id: districtId || null, district_name: districtName };
  const id = Number(run('INSERT INTO club_registrations (token, data) VALUES (?, ?)', token, JSON.stringify(data)).lastInsertRowid);
  const pay = await createPayment({ purpose: 'clube-novo', ref: { reg: id }, title: `Novo clube: ${club}`, amountCents: price() });
  run('UPDATE club_registrations SET payment_id = ? WHERE id = ?', pay.id, id);
  res.json({ token, payment: await paymentOut(pay) });
});

/** A página do pedido (o link fica com quem pediu): situação do Pix e, pago, o código e a senha. */
function regOf(token) {
  const reg = get('SELECT * FROM club_registrations WHERE token = ?', String(token || ''));
  if (!reg) fail(404, 'Pedido não encontrado');
  return reg;
}
r.get('/public/registrar-clube/:token', async (req, res) => {
  let reg = regOf(req.params.token);
  const p = reg.payment_id && await checkPayment(get('SELECT * FROM payments WHERE id = ?', reg.payment_id));
  reg = regOf(req.params.token);
  const c = reg.club_id && get('SELECT name, code FROM clubs WHERE id = ?', reg.club_id);
  res.json({
    data: JSON.parse(reg.data), payment: p ? await paymentOut(p) : null,
    club: c ? { name: c.name, code: c.code, password: reg.password } : null,
  });
});
r.post('/public/registrar-clube/:token/paguei', (req, res) => {
  const reg = regOf(req.params.token);
  run(`UPDATE payments SET status = 'aguardando', notified_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'aberto'`, reg.payment_id);
  res.json({ ok: true });
});

export default r;
