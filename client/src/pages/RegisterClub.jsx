// Registrar clube pelo app: primeiro mostra tudo o que o clube e os membros ganham, depois o
// cadastro, o Pix do plano do clube e, pago, o código e a senha do clube na mesma página.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Award, BookOpen, BookOpenText, CalendarDays, Check, CheckCircle2, ClipboardCheck, ClipboardList, Copy, Flag, Flame, Frame, Gamepad2,
  GraduationCap, KeyRound, QrCode, Sparkles, Sticker, Tent, Trophy, Users, Wallet,
} from 'lucide-react';
import { api } from '../api.js';
import { Button, Field, notify } from '../ui.jsx';
import { money } from './Payment.jsx';
import './register-club.css';

const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

const FOR_CLUB = [
  [ClipboardCheck, 'Requisitos', 'Crie requisitos para desbravadores, para a liderança ou para todos, com relatório, foto e quiz.'],
  [Trophy, 'Rankings', 'Ranking de desbravadores, da liderança e das unidades. Finalize e entregue troféus e molduras.'],
  [Flag, 'Unidades', 'Cada unidade com logo, senha e portal próprio para cumprir os requisitos.'],
  [ClipboardList, 'Formulários', 'Enquetes e avaliações por link, sem login, com as respostas e a planilha.'],
  [Users, 'Secretaria', 'Membros, fichas, aniversariantes, contatos e transferências.'],
  [Wallet, 'Tesouraria', 'O balancete do clube organizado, entradas e saídas.'],
  [CalendarDays, 'Eventos e anúncios', 'Avise todo mundo e registre quem participou.'],
  [Award, 'Certificados de honra', 'Os vencedores recebem troféu e certificado para mostrar.'],
];
const FOR_MEMBERS = [
  [Gamepad2, 'Mini-jogos', 'Mais de 30 jogos com ranking do Brasil todo mês.'],
  [BookOpenText, 'Ano Bíblico', 'A Bíblia em um ano, com áudio, quiz e sequência de dias.'],
  [Sparkles, 'Meditação Diária', 'Uma mensagem por dia, com áudio e perguntas.'],
  [BookOpen, 'Escola Sabatina', 'A lição do dia para juvenis, adolescentes e jovens.'],
  [Flame, 'Bom de Bíblia', '1000 fases de perguntas, do fácil ao extremo.'],
  [Sticker, 'Álbum de figurinhas', 'Figurinhas bíblicas para colecionar e trocar.'],
  [Frame, 'Molduras e troféus', 'Conquistas que aparecem no perfil de cada membro.'],
  [GraduationCap, 'Cursos', 'Cursos em aulas para desbravadores e liderança.'],
];

function Feature({ f: [Ico, title, text] }) {
  return (
    <div className="rc-feat">
      <span className="rc-feat-ico"><Ico size={22} /></span>
      <div><b>{title}</b><p>{text}</p></div>
    </div>
  );
}

/** Pix do pedido: QR, copia e cola e, sem confirmação automática, o botão "Já paguei". */
function PixBox({ p, token, onNotified }) {
  const copy = async () => {
    try { await navigator.clipboard.writeText(p.pix); notify('Código Pix copiado! Cole no app do seu banco.'); } catch { notify('Não deu para copiar. Selecione o código e copie.', 'error'); }
  };
  const paid = async () => {
    try { await api.post(`/public/registrar-clube/${token}/paguei`); notify('Recebemos o seu aviso! Assim que a equipe confirmar, o clube é criado.'); onNotified(); } catch (e) { notify(e.message, 'error'); }
  };
  return (
    <div className="pix-box">
      <p className="center" style={{ margin: 0 }}><b>Plano do clube (30 dias)</b> · <b>{money(p.amount_cents)}</b></p>
      {p.qr && <img src={p.qr} alt="QR Code do Pix" className="pix-qr" />}
      <p className="small muted center" style={{ margin: 0 }}>Copie o código e cole no app do banco, em <b>Pix copia e cola</b>.{p.receiver ? <> Recebedor: <b>{p.receiver}</b>.</> : null}</p>
      <div className="pix-code">{p.pix}</div>
      <Button block onClick={copy}><Copy size={16} /> Copiar código Pix</Button>
      {p.auto
        ? <p className="small center pix-wait"><span className="spinner-inline" /> Esperando o pagamento... assim que cair, o clube é criado sozinho.</p>
        : p.status === 'aguardando'
          ? <p className="small center pix-wait"><span className="spinner-inline" /> Aviso recebido. Assim que a equipe confirmar, o clube aparece aqui.</p>
          : <Button block variant="green" onClick={paid}>Já paguei</Button>}
    </div>
  );
}

/** O pedido: paga e, depois, o código e a senha do clube. */
function Order({ token }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = () => api.get(`/public/registrar-clube/${token}`).then(setD).catch((e) => setErr(e.message));
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 5000);
    return () => clearInterval(t);
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div className="rc-card"><p className="center">{err}</p></div>;
  if (!d) return <div className="rc-card"><p className="center muted">Carregando...</p></div>;
  if (d.club) {
    return (
      <div className="rc-card rc-done">
        <span className="rc-done-ico"><Check size={40} strokeWidth={3} /></span>
        <h2>{d.club.name} criado!</h2>
        <p>Guarde bem estes dados: é com eles que a diretoria entra no Sistema do Clube.</p>
        <div className="rc-cred">
          <div><small>Código do clube</small><b>{d.club.code}</b></div>
          <div><small>Senha</small><b>{d.club.password}</b></div>
        </div>
        <p className="small muted">A senha não pode ser trocada. Tire um print desta tela.</p>
        <Link to="/entrar?clube" className="btn btn-primary btn-block"><KeyRound size={18} /> Entrar no meu clube</Link>
      </div>
    );
  }
  return (
    <div className="rc-card">
      <h2 className="rc-h"><QrCode size={22} /> Falta só o Pix</h2>
      <p className="small muted" style={{ marginTop: 0 }}><b>{d.data.club}</b> · Diretor(a) {d.data.director}. Pagou, o clube é criado e o código e a senha aparecem aqui nesta página.</p>
      {d.payment && ['aberto', 'aguardando'].includes(d.payment.status)
        ? <PixBox p={d.payment} token={token} onNotified={load} />
        : <p className="center">Este pagamento foi {d.payment?.status === 'cancelado' ? 'cancelado' : 'recusado'}. <Link to="/registrar-clube">Fazer um novo pedido</Link></p>}
      <p className="small muted center">Pode fechar e voltar depois: o link desta página fica guardado neste aparelho.</p>
    </div>
  );
}

function SignupForm({ info, onCreated }) {
  const [f, setF] = useState({ club: '', director: '', phone: '', church: '', uf: '', city: '', bairro: '', district_id: '', district_name: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const other = f.district_id === 'outro' || !info.districts.length;
  const ready = f.club.trim() && f.director.trim() && f.phone.replace(/\D/g, '').length >= 10 && f.church.trim() && f.uf && f.city.trim()
    && (other ? f.district_name.trim().length >= 3 : f.district_id);
  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post('/public/registrar-clube', { ...f, district_id: other ? null : Number(f.district_id), district_name: other ? f.district_name : '' });
      onCreated(r.token);
    } catch (e) { notify(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="rc-card">
      <h2 className="rc-h"><Tent size={22} /> Dados do clube</h2>
      <div className="form">
        <Field label="Nome do clube"><input value={f.club} maxLength={80} onChange={set('club')} placeholder="Ex.: Clube Águias do Vale" /></Field>
        <Field label="Diretor(a) do clube"><input value={f.director} maxLength={100} onChange={set('director')} placeholder="Nome e sobrenome" /></Field>
        <Field label="WhatsApp para contato"><input value={f.phone} onChange={set('phone')} placeholder="(11) 99999-9999" inputMode="tel" /></Field>
        <Field label="Igreja"><input value={f.church} maxLength={100} onChange={set('church')} placeholder="Ex.: IASD Central" /></Field>
        <div className="row">
          <Field label="Estado">
            <select value={f.uf} onChange={set('uf')}>
              <option value="">UF</option>
              {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </Field>
          <Field label="Cidade"><input value={f.city} maxLength={80} onChange={set('city')} placeholder="Cidade" /></Field>
        </div>
        <Field label="Bairro" hint="Opcional"><input value={f.bairro} maxLength={80} onChange={set('bairro')} placeholder="Bairro da igreja" /></Field>
        {info.districts.length > 0 && (
          <Field label="Distrito">
            <select value={f.district_id} onChange={set('district_id')}>
              <option value="">Escolha o distrito</option>
              {info.districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              <option value="outro">Meu distrito não está na lista</option>
            </select>
          </Field>
        )}
        {other && <Field label="Nome do distrito"><input value={f.district_name} maxLength={80} onChange={set('district_name')} placeholder="Ex.: Distrito Central" /></Field>}
        {!info.pay && <p className="small muted">O pagamento por Pix ainda não foi ativado pela equipe. Tente de novo mais tarde.</p>}
        <Button block busy={busy} disabled={!ready || !info.pay} onClick={send}><QrCode size={18} /> Continuar para o Pix · {money(info.price_cents)}</Button>
      </div>
    </div>
  );
}

export default function RegisterClub() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const [info, setInfo] = useState(null);
  const formRef = useRef(null);
  // O pedido fica no link (?pedido=...) e guardado neste aparelho para voltar depois.
  const saved = (() => { try { return localStorage.getItem('dbv-registro-clube'); } catch { return null; } })();
  const token = params.get('pedido');
  useEffect(() => { api.get('/public/registrar-clube').then(setInfo).catch(() => setInfo({ price_cents: 1585, pay: false, districts: [] })); }, []);
  const created = (t) => {
    try { localStorage.setItem('dbv-registro-clube', t); } catch { /* sem armazenamento */ }
    setParams({ pedido: t });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const goForm = () => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const price = money(info?.price_cents ?? 1585);

  if (token) {
    return (
      <div className="rc">
        <div className="rc-top"><Link to="/"><img src="/marca/logo.svg" alt="" /> App do DBV</Link></div>
        <div className="rc-wrap"><Order token={token} /></div>
      </div>
    );
  }
  return (
    <div className="rc">
      <div className="rc-top"><Link to="/"><img src="/marca/logo.svg" alt="" /> App do DBV</Link></div>
      <header className="rc-hero">
        <img src="/marca/logo.svg" alt="" className="rc-hero-logo" />
        <h1>Seu clube no <b>App do DBV</b></h1>
        <p>Tudo o que a diretoria precisa para organizar o clube e tudo o que os desbravadores amam, num lugar só.</p>
        <div className="rc-price"><strong>{price}</strong><span>a cada 30 dias<br />Janeiro e dezembro são grátis</span></div>
        <Button onClick={goForm}><Tent size={18} /> Criar meu clube</Button>
        {saved && <button type="button" className="rc-link" onClick={() => nav(`/registrar-clube?pedido=${saved}`)}>Já fiz um pedido: ver o meu pedido</button>}
      </header>

      <div className="rc-wrap">
        <section className="rc-sec">
          <span className="rc-kicker">Para a diretoria</span>
          <h2>Organize o clube inteiro pelo celular</h2>
          <div className="rc-grid">{FOR_CLUB.map((f) => <Feature key={f[1]} f={f} />)}</div>
        </section>

        <section className="rc-sec">
          <span className="rc-kicker yellow">Para os membros</span>
          <h2>Estudo, diversão e conquistas todo dia</h2>
          <div className="rc-grid">{FOR_MEMBERS.map((f) => <Feature key={f[1]} f={f} />)}</div>
          <div className="rc-note"><CheckCircle2 size={18} /><span>Os desbravadores do clube usam o app de graça. A liderança (16 anos ou mais) assina à parte, com 7 dias grátis para conhecer.</span></div>
        </section>

        <section className="rc-sec">
          <span className="rc-kicker">Como funciona</span>
          <h2>Pronto em poucos minutos</h2>
          <ol className="rc-steps">
            <li><span>1</span><div><b>Preencha os dados</b><p>Nome do clube, diretor(a), igreja e distrito.</p></div></li>
            <li><span>2</span><div><b>Pague o Pix</b><p>{price} pelos primeiros 30 dias do plano do clube.</p></div></li>
            <li><span>3</span><div><b>Receba o código e a senha</b><p>Na hora, nesta mesma página. É só entrar e convidar os membros.</p></div></li>
          </ol>
        </section>

        <section ref={formRef} className="rc-sec rc-form-sec">
          {info ? <SignupForm info={info} onCreated={created} /> : <div className="rc-card"><p className="center muted">Carregando...</p></div>}
          <p className="small muted center">Depois de entrar, qualquer dúvida é só chamar a equipe pelo Suporte do app.</p>
        </section>
      </div>
    </div>
  );
}
