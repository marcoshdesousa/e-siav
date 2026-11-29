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
  [ClipboardCheck, 'Requisitos', 'Crie requisitos para desbravadores, para a liderança ou para todos, com relatório, foto e quiz.', 'c1', 'requisitos'],
  [Trophy, 'Rankings', 'Ranking de desbravadores, da liderança e das unidades. Finalize e entregue troféus e molduras.', 'c2', 'rankings'],
  [Flag, 'Unidades', 'Cada unidade com logo, senha e portal próprio para cumprir os requisitos.', 'c3', 'unidades'],
  [ClipboardList, 'Formulários', 'Enquetes e avaliações por link, sem login, com as respostas e a planilha.', 'c4', 'formularios'],
  [Users, 'Secretaria', 'Membros, fichas, aniversariantes, contatos e transferências.', 'c5', 'secretaria'],
  [Wallet, 'Tesouraria', 'O balancete do clube organizado, entradas e saídas.', 'c6', 'tesouraria'],
  [CalendarDays, 'Eventos e anúncios', 'Avise todo mundo e registre quem participou.', 'c7', 'eventos'],
  [Award, 'Certificados de honra', 'Os vencedores recebem troféu e certificado para mostrar.', 'c8', 'certificados'],
];
const FOR_MEMBERS = [
  [Gamepad2, 'Mini-jogos', 'Mais de 30 jogos com ranking do Brasil todo mês.', 'c2', 'jogos'],
  [BookOpenText, 'Ano Bíblico', 'A Bíblia em um ano, com áudio, quiz e sequência de dias.', 'c1', 'ano-biblico'],
  [Sparkles, 'Meditação Diária', 'Uma mensagem por dia, com áudio e perguntas.', 'c4', 'meditacao'],
  [BookOpen, 'Escola Sabatina', 'A lição do dia para juvenis, adolescentes e jovens.', 'c3', 'escola-sabatina'],
  [Flame, 'Bom de Bíblia', '1000 fases de perguntas, do fácil ao extremo.', 'c8', 'bom-de-biblia'],
  [Sticker, 'Álbum de figurinhas', 'Figurinhas bíblicas para colecionar e trocar.', 'c6', 'album'],
  [Frame, 'Molduras e troféus', 'Conquistas que aparecem no perfil de cada membro.', 'c7', 'molduras'],
  [GraduationCap, 'Cursos', 'Cursos em aulas para desbravadores e liderança.', 'c5', 'cursos'],
];
const MARQUEE = ['Ano Bíblico', 'Mini-jogos', 'Rankings', 'Molduras', 'Troféus', 'Formulários', 'Meditação', 'Escola Sabatina', 'Figurinhas', 'Unidades', 'Bom de Bíblia', 'Cursos', 'Certificados', 'Tesouraria'];
const FAQ = [
  ['Quanto custa?', 'R$ 15,85 por mês para o clube, pago no Pix. O plano é só mensal.'],
  ['Os desbravadores pagam?', 'Não. Os desbravadores do clube usam o app de graça. A liderança (16 anos ou mais) assina à parte, com 7 dias grátis para conhecer.'],
  ['Quando o clube fica pronto?', 'Assim que o Pix é confirmado. O código e a senha do clube aparecem na mesma página, na hora.'],
  ['Como os membros entram?', 'No Sistema do Clube você cadastra os membros ou manda o link de inscrição. Cada membro entra com o código dele.'],
  ['Preciso de computador?', 'Não. Tudo funciona pelo celular, e dá para instalar o app na tela inicial.'],
];

/** Aparece suave quando chega na tela (uma vez). */
function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll('.rv');
    if (!('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return undefined; }
    const io = new IntersectionObserver((list) => list.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { threshold: 0.12 });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  });
}

/** Número que conta até o valor quando aparece. */
function Counter({ to, suffix = '' }) {
  const ref = useRef(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let raf;
    const io = new IntersectionObserver(([x]) => {
      if (!x.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (t) => { const k = Math.min(1, (t - t0) / 1400); setN(Math.round(to * (1 - (1 - k) ** 3))); if (k < 1) raf = requestAnimationFrame(step); };
      raf = requestAnimationFrame(step);
    });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, [to]);
  return <b ref={ref}>{n.toLocaleString('pt-BR')}{suffix}</b>;
}

/** Cartão com uma tela de verdade do app (rolando devagar), o nome e o que faz. */
function Feature({ f: [Ico, title, text, color, img], i }) {
  return (
    <div className={`rc-feat rv ${color}`} style={{ '--d': `${(i % 4) * 90}ms`, '--p': `${(i % 5) * -2.3}s` }}>
      <div className="rc-shot">
        <img src={`/demo/${img}.jpg`} alt={`Tela do app: ${title}`} loading="lazy" width="390" height="844" />
        <span className="rc-shine" />
        <span className="rc-feat-ico"><Ico size={20} /></span>
      </div>
      <div className="rc-feat-text"><b>{title}</b><p>{text}</p></div>
    </div>
  );
}

/** Celular de mentira mostrando o app (perfil com moldura, sequência e ranking). */
function PhoneMock() {
  return (
    <div className="rc-phone" aria-hidden="true">
      <div className="rc-phone-screen">
        <div className="rc-ph-head"><img src="/marca/logo.svg" alt="" /> App do DBV</div>
        <div className="rc-ph-profile">
          <span className="rc-ph-avatar"><i>AV</i></span>
          <b>Ana Vitória</b>
          <small>Desbravadora · 12 anos</small>
        </div>
        <div className="rc-ph-streak"><Flame size={16} /> <b>27 dias</b> de Ano Bíblico</div>
        <div className="rc-ph-rank">
          {[['1º', 'Unidade Águias', 980], ['2º', 'Unidade Leões', 870], ['3º', 'Unidade Falcões', 815]].map(([pos, name, pts], k) => (
            <div key={name} style={{ '--d': `${k * 120 + 600}ms` }}><span>{pos}</span><em>{name}</em><strong>{pts}</strong></div>
          ))}
        </div>
        <div className="rc-ph-req"><ClipboardCheck size={18} /><span><b>Requisito: Nó direito</b>+50 pontos</span><em>Aprovado</em></div>
        <div className="rc-ph-games"><Gamepad2 size={15} /> Ranking dos jogos do mês</div>
      </div>
      <span className="rc-float f1"><Trophy size={18} /> Troféu</span>
      <span className="rc-float f2"><Frame size={18} /> Moldura</span>
      <span className="rc-float f3"><Sparkles size={18} /> +10 pts</span>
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
      <p className="center" style={{ margin: 0 }}><b>Plano do clube (mensal)</b> · <b>{money(p.amount_cents)}</b></p>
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
  const [tab, setTab] = useState('clube');
  const [sticky, setSticky] = useState(false);
  const formRef = useRef(null);
  const heroRef = useRef(null);
  useReveal();
  // O pedido fica no link (?pedido=...) e guardado neste aparelho para voltar depois.
  const saved = (() => { try { return localStorage.getItem('dbv-registro-clube'); } catch { return null; } })();
  const token = params.get('pedido');
  useEffect(() => { api.get('/public/registrar-clube').then(setInfo).catch(() => setInfo({ price_cents: 1585, pay: false, districts: [] })); }, []);
  // Botão "Criar meu clube" fixo embaixo depois que passa do topo (e some perto do formulário).
  useEffect(() => {
    const on = () => {
      const h = heroRef.current?.getBoundingClientRect().bottom ?? 0;
      const f = formRef.current?.getBoundingClientRect().top ?? 9999;
      setSticky(h < 0 && f > window.innerHeight); // some quando o formulário aparece
    };
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [token]);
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
  const list = tab === 'clube' ? FOR_CLUB : FOR_MEMBERS;
  return (
    <div className="rc">
      <header className="rc-hero" ref={heroRef}>
        <div className="rc-shapes" aria-hidden="true">{Array.from({ length: 9 }, (_, n) => <i key={n} className={`s${n}`} />)}</div>
        <div className="rc-top"><Link to="/"><img src="/marca/logo.svg" alt="" /> App do DBV</Link><Link to="/entrar?clube" className="rc-top-in">Entrar</Link></div>
        <div className="rc-hero-grid">
          <div className="rc-hero-text">
            <span className="rc-badge"><Sparkles size={14} /> Novo: crie o seu clube sozinho</span>
            <h1>O seu clube <span className="rc-hl">mais vivo</span> no <b>App do DBV</b></h1>
            <p>Organize a diretoria, motive os desbravadores e premie quem se dedica. Tudo pelo celular.</p>
            <div className="rc-cta">
              <Button onClick={goForm}><Tent size={18} /> Criar meu clube</Button>
              <span className="rc-cta-price"><strong>{price}</strong><small>/mês</small></span>
            </div>
            {saved && <button type="button" className="rc-link" onClick={() => nav(`/registrar-clube?pedido=${saved}`)}>Já fiz um pedido: ver o meu pedido</button>}
          </div>
          <PhoneMock />
        </div>
      </header>

      <div className="rc-marquee" aria-hidden="true"><div>{[...MARQUEE, ...MARQUEE].map((m, n) => <span key={n}>{m}</span>)}</div></div>

      <div className="rc-wrap">
        <section className="rc-stats rv">
          <div><span className="rc-stat-ico"><Gamepad2 size={20} /></span><Counter to={30} suffix="+" /><small>mini-jogos</small></div>
          <div><span className="rc-stat-ico"><Flame size={20} /></span><Counter to={1000} /><small>fases do Bom de Bíblia</small></div>
          <div><span className="rc-stat-ico"><BookOpenText size={20} /></span><Counter to={365} /><small>dias de Ano Bíblico</small></div>
          <div><span className="rc-stat-ico"><Trophy size={20} /></span><Counter to={12} /><small>rankings dos jogos por ano</small></div>
        </section>

        <section className="rc-sec">
          <span className="rc-kicker rv">Tudo incluído</span>
          <h2 className="rv">O que o seu clube ganha</h2>
          <div className="rc-tabs rv" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'clube'} className={tab === 'clube' ? 'on' : ''} onClick={() => setTab('clube')}><Users size={16} /> Para a diretoria</button>
            <button type="button" role="tab" aria-selected={tab === 'membros'} className={tab === 'membros' ? 'on' : ''} onClick={() => setTab('membros')}><Gamepad2 size={16} /> Para os membros</button>
          </div>
          <div className="rc-grid" key={tab}>{list.map((f, n) => <Feature key={f[1]} f={f} i={n} />)}</div>
          {tab === 'membros' && <div className="rc-note"><CheckCircle2 size={18} /><span>Os desbravadores do clube usam o app de graça. A liderança (16 anos ou mais) assina à parte, com 7 dias grátis para conhecer.</span></div>}
        </section>

        <section className="rc-sec rc-highlight rv">
          <div className="rc-hl-ico"><Trophy size={30} /></div>
          <div>
            <h3>Competição que motiva</h3>
            <p>Cada leitura, requisito e jogo vale pontos. No fim, os 3 primeiros ganham troféu, certificado e moldura no perfil. Todo mês tem ranking novo nos mini-jogos.</p>
          </div>
        </section>

        <section className="rc-sec">
          <span className="rc-kicker yellow rv">Como funciona</span>
          <h2 className="rv">Pronto em poucos minutos</h2>
          <ol className="rc-steps">
            {[['Preencha os dados', 'Nome do clube, diretor(a), igreja e distrito.'], ['Pague o Pix', `${price} do primeiro mês do plano do clube.`], ['Receba o código e a senha', 'Na hora, nesta mesma página. É só entrar e convidar os membros.']].map(([t, d], n) => (
              <li key={t} className="rv" style={{ '--d': `${n * 120}ms` }}><span>{n + 1}</span><div><b>{t}</b><p>{d}</p></div></li>
            ))}
          </ol>
        </section>

        <section className="rc-sec">
          <div className="rc-plan rv">
            <span className="rc-plan-tag">Plano do clube</span>
            <div className="rc-plan-price"><strong>{price}<small>/mês</small></strong></div>
            <ul>
              {['Todas as ferramentas da diretoria', 'Unidades com portal próprio', 'Rankings com troféus e molduras', 'Formulários ilimitados', 'Desbravadores usam de graça', 'Pagamento mensal no Pix'].map((x) => <li key={x}><Check size={16} strokeWidth={3} /> {x}</li>)}
            </ul>
            <Button block onClick={goForm}><Tent size={18} /> Quero criar o meu clube</Button>
          </div>
        </section>

        <section className="rc-sec">
          <span className="rc-kicker rv">Dúvidas</span>
          <h2 className="rv">Perguntas frequentes</h2>
          <div className="rc-faq">
            {FAQ.map(([q, a]) => <details key={q} className="rv"><summary>{q}</summary><p>{a}</p></details>)}
          </div>
        </section>

        <section ref={formRef} className="rc-sec rc-form-sec">
          {info ? <SignupForm info={info} onCreated={created} /> : <div className="rc-card"><p className="center muted">Carregando...</p></div>}
          <p className="small muted center">Depois de entrar, qualquer dúvida é só chamar a equipe pelo Suporte do app.</p>
        </section>
      </div>
      <div className={'rc-sticky' + (sticky ? ' show' : '')}><Button block onClick={goForm}><Tent size={18} /> Criar meu clube · {price}</Button></div>
    </div>
  );
}
