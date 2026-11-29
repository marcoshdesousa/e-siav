// Criar um clube (o administrador no painel, ou o próprio clube pelo app depois de pagar).
// O app dá o número (1º, 2º...), o código (4 números) e a senha (2 letras + 4 números).
import { get, run, tx } from './db.js';
import { setLogin } from './auth.js';
import { NOME_UNIDADE_LIDERANCA } from './config.js';
import { startClubPlan } from './clubPlan.js';
import { clubDisplayName, newClubCode, newClubNumber, newClubPassword, newUnitPin } from './util.js';

export function createClub({ districtId, name, director, associates = null, clubBilling = 'pago', memberBilling = 'gratis' }) {
  const password = newClubPassword();
  const out = tx(() => {
    const code = newClubCode();
    const number = newClubNumber();
    const full = clubDisplayName(number, name);
    const id = Number(run('INSERT INTO clubs (district_id, name, number, code, director_name, associate_directors, club_billing, member_billing) VALUES (?,?,?,?,?,?,?,?)',
      districtId, full, number, code, director, associates, clubBilling, memberBilling).lastInsertRowid);
    run('INSERT INTO units (club_id, name, is_leadership, pin) VALUES (?, ?, 1, ?)', id, NOME_UNIDADE_LIDERANCA, newUnitPin(id, (p) => p === password));
    setLogin('club', id, 'cla' + code, password);
    startClubPlan(id); // já entra com os primeiros 30 dias do plano do clube
    return { id, code, number, name: full };
  });
  return { ...out, password };
}

/** Distrito pelo nome (o que já existe, sem diferenciar maiúsculas) ou um novo. */
export function districtByName(name) {
  const n = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const found = get('SELECT id FROM districts WHERE lower(name) = lower(?)', n);
  if (found) return found.id;
  return Number(run('INSERT INTO districts (name) VALUES (?)', n).lastInsertRowid);
}
