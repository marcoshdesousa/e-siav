// Formulários (administrador geral): os criados, o link para mandar, criar outros e ver as respostas.
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, Check, ChevronRight, ClipboardList, Copy, Download, ExternalLink, Pencil, Plus, Star, Trash2, X } from 'lucide-react';
import { api } from '../../api.js';
import { fmtDate } from '../../format.js';
import { Button, Card, Confirm, Empty, Field, Loading, Modal, PageHeader, Section, Tabs, notify, useAsync, useLoad } from '../../ui.jsx';
import '../forms.css';

const linkOf = (slug) => `${location.origin}/formulario/${slug}`;
const TYPE_NAME = { estrelas: '1 a 5 estrelas', simnao: 'Sim ou não', curto: 'Resposta curta', texto: 'Texto livre', escolha: 'Escolher uma opção' };

function copy(text) {
  navigator.clipboard?.writeText(text).then(() => notify('Link copiado!'), () => notify('Não deu para copiar', 'error'));
}

/**
 * Criar ou editar formulário: título, texto, clubes e as perguntas. Editar não muda o link e não mexe
 * nas respostas que já chegaram (cada uma continua com as perguntas que foram respondidas).
 */
function FormEditor({ form, onClose, onDone, prefix, club }) {
  const [title, setTitle] = useState(form?.title || '');
  const [description, setDescription] = useState(form?.description || '');
  // O que a pessoa informa antes de começar.
  const [ask, setAsk] = useState(form?.ask || (club ? 'nome' : 'clube'));
  const [endMessage, setEndMessage] = useState(form?.end_message || '');
  const [noOther, setNoOther] = useState(!!form?.no_other);
  const [clubs, setClubs] = useState((form?.clubs || (club ? [] : ['Clube Titânio', 'Clube Alfa', 'Clube Querubins', 'Clube Astro de Luz', 'Clube Estrela Guia', 'Clube Samuel Snow'])).join('\n'));
  // Distritos (cada um com os seus clubes, um por linha).
  const [districts, setDistricts] = useState(() => (form?.districts?.length ? form.districts : [{ name: '', clubs: [] }]).map((d) => ({ name: d.name, clubsText: (d.clubs || []).join('\n') })));
  const setD = (i, patch) => setDistricts((l) => l.map((d, k) => (k === i ? { ...d, ...patch } : d)));
  const fromApp = async () => {
    const list = await api.get(`${prefix}-distritos`).catch(() => []);
    if (list.length) setDistricts(list.map((d) => ({ name: d.name, clubsText: d.clubs.join('\n') })));
  };
  const [qs, setQs] = useState(form ? form.questions.map((q) => ({ ...q, optionsText: (q.options || []).join('\n') })) : [{ type: 'estrelas', q: '' }]);
  const [busy, run] = useAsync();
  const setQ = (i, patch) => setQs((l) => l.map((q, k) => (k === i ? { ...q, ...patch } : q)));
  const move = (i, d) => setQs((l) => { const c = [...l]; const j = i + d; if (j < 0 || j >= c.length) return l; [c[i], c[j]] = [c[j], c[i]]; return c; });
  const body = () => ({
    title, description, ask, end_message: endMessage, no_other: noOther, clubs: ask === 'clube' ? clubs.split('\n') : [],
    districts: ask.startsWith('distrito') ? districts.map((d) => ({ name: d.name, clubs: d.clubsText.split('\n') })) : [],
    questions: qs.map(({ optionsText, ...q }) => ({ ...q, options: q.type === 'escolha' ? String(optionsText || '').split('\n') : undefined })),
  });
  const save = () => run(() => (form ? api.put(`${prefix}/${form.id}/editar`, body()) : api.post(prefix, body())), form ? 'Formulário atualizado' : 'Formulário criado').then((f) => f && onDone(f));
  return (
    <Modal title={form ? 'Editar formulário' : 'Novo formulário'} onClose={onClose} footer={<Button block busy={busy} onClick={save}>{form ? 'Salvar mudanças' : 'Criar formulário'}</Button>}>
      {form && <p className="small muted" style={{ marginTop: 0 }}>O link continua o mesmo e as respostas que já chegaram não mudam. Quem abrir o link depois de salvar já vê o formulário novo.</p>}
      <Field label="Título"><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Avaliação do Campori" /></Field>
      <Field label="Texto de abertura" hint="Opcional"><textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <Field group label="Antes de começar, a pessoa informa">
        <div className="fa-ask">
          {[
            ['nome', 'Só o nome', club ? 'A resposta já vem com o nome do seu clube' : 'Sem clube e sem distrito'],
            ['clube', 'Nome e clube', 'Escolhe o clube na lista que você escrever'],
            ['distrito_so', 'Nome e distrito', 'Escolhe o distrito na lista que você escrever'],
            ['distrito', 'Nome, distrito e clube', 'Escolhe o distrito e aparecem os clubes dele'],
          ].map(([k, l, h]) => (
            <button key={k} type="button" className={ask === k ? 'on' : ''} onClick={() => setAsk(k)}>
              <span className="pf-radio">{ask === k && <Check size={13} />}</span>
              <span><b>{l}</b><small>{h}</small></span>
            </button>
          ))}
        </div>
      </Field>
      {ask === 'clube' && <Field label="Clubes para escolher" hint="Um por linha. A opção “Outro clube” aparece sozinha."><textarea rows={4} value={clubs} onChange={(e) => setClubs(e.target.value)} /></Field>}
      {ask.startsWith('distrito') && (
        <div className="fa-districts">
          <div className="row between" style={{ alignItems: 'center' }}>
            <span className="field-label" style={{ margin: 0 }}>{ask === 'distrito' ? 'Distritos e os clubes de cada um' : 'Distritos para escolher'}</span>
            <Button small variant="secondary" onClick={fromApp}>Usar os do app</Button>
          </div>
          {districts.map((d, i) => (
            <div key={i} className="fa-district">
              <div className="fa-q-row">
                <input value={d.name} maxLength={60} onChange={(e) => setD(i, { name: e.target.value })} placeholder={`Nome do distrito ${i + 1}`} />
                <button type="button" className="icon-btn" aria-label="Tirar distrito" disabled={districts.length === 1} onClick={() => setDistricts((l) => l.filter((_, k) => k !== i))}><Trash2 size={16} /></button>
              </div>
              {ask === 'distrito' && <textarea rows={3} value={d.clubsText} onChange={(e) => setD(i, { clubsText: e.target.value })} placeholder="Clubes deste distrito, um por linha" />}
            </div>
          ))}
          <Button small variant="secondary" onClick={() => setDistricts((l) => [...l, { name: '', clubsText: '' }])}><Plus size={14} /> Adicionar distrito</Button>
          <small className="muted">As opções “Outro distrito”{ask === 'distrito' ? ' e “Outro clube”' : ''} aparecem sozinhas.</small>
        </div>
      )}
      {ask !== 'nome' && (
        <label className="check-row" style={{ marginBottom: '.8rem' }}>
          <input type="checkbox" checked={!noOther} onChange={(e) => setNoOther(!e.target.checked)} />
          <span>Mostrar a opção <b>“Outro{ask === 'clube' ? ' clube' : ''}”</b> para quem não está na lista</span>
        </label>
      )}
      <span className="field-label">Perguntas</span>
      {qs.map((q, i) => (
        <div key={q.id || `n${i}`} className="fa-q">
          <div className="fa-q-row">
            <span className="fa-q-n">{i + 1}</span>
            {/* Mudar o tipo faz dela uma pergunta nova (as respostas antigas não se misturam). */}
            <select value={q.type} onChange={(e) => setQ(i, { type: e.target.value, id: undefined })}>
              {Object.entries(TYPE_NAME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <button type="button" className="icon-btn" aria-label="Subir" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
            <button type="button" className="icon-btn" aria-label="Descer" disabled={i === qs.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
            <button type="button" className="icon-btn" aria-label="Tirar pergunta" onClick={() => setQs((l) => l.filter((_, k) => k !== i))}><X size={18} /></button>
          </div>
          <textarea rows={2} value={q.q} onChange={(e) => setQ(i, { q: e.target.value })} placeholder={`Pergunta ${i + 1}`} />
          {q.type === 'escolha' && <textarea rows={3} value={q.optionsText || ''} onChange={(e) => setQ(i, { optionsText: e.target.value })} placeholder="Opções, uma por linha" />}
        </div>
      ))}
      <Button small variant="secondary" onClick={() => setQs((l) => [...l, { type: 'texto', q: '' }])}><Plus size={14} /> Pergunta</Button>
      <Field label="Mensagem no final" hint="Opcional. Aparece depois do “Obrigado, Nome!”. Vazia: a mensagem padrão.">
        <textarea rows={3} maxLength={400} value={endMessage} onChange={(e) => setEndMessage(e.target.value)} placeholder="Ex.: O seu palpite vai ser analisado e, se você ganhar, entraremos em contato." />
      </Field>
    </Modal>
  );
}

export default function FormsAdmin({ base, prefix = '/admin/formularios', club = false }) {
  const state = useLoad(() => api.get(prefix));
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader title="Formulários" subtitle="Links para responder fora do app. As respostas aparecem aqui." />
      <div className="row" style={{ marginBottom: '.8rem' }}>
        <Button onClick={() => setCreating(true)}><Plus size={16} /> Novo formulário</Button>
      </div>
      <Section title="Formulários criados">
        <Loading {...state}>
          {(list) => (list.length ? (
            <div className="fa-list">
              {list.map((f) => (
                <Link key={f.id} to={`${base}/formularios/${f.id}`} className="fa-item">
                  <span className="fa-ico"><ClipboardList size={22} /></span>
                  <span className="grow"><b>{f.title}</b><small>{f.active ? 'Recebendo respostas' : 'Encerrado'}{f.last_at ? ` · última em ${fmtDate(f.last_at)}` : ''}</small></span>
                  <span className="fa-count">{f.responses}<small>{f.responses === 1 ? 'resposta' : 'respostas'}</small></span>
                  <ChevronRight size={18} className="muted" />
                </Link>
              ))}
            </div>
          ) : <Empty icon={ClipboardList}>Nenhum formulário ainda.</Empty>)}
        </Loading>
      </Section>
      {creating && <FormEditor prefix={prefix} club={club} onClose={() => setCreating(false)} onDone={() => { setCreating(false); state.reload(); }} />}
    </>
  );
}

function StarsRow({ n }) {
  return <span className="fa-stars-row">{[1, 2, 3, 4, 5].map((i) => <Star key={i} size={18} className={i <= Math.round(n) ? 'on' : ''} />)}</span>;
}
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

/** Resposta de uma pessoa para a pergunta (pelo código da pergunta, na versão que ela respondeu). */
const answerOf = (r, id) => { const i = r.questions.findIndex((q) => q.id === id); return i < 0 ? undefined : r.answers[i]; };
/** As perguntas de agora e, no fim, as que saíram do formulário mas têm respostas. */
function allQuestions(form, rows) {
  const ids = new Set(form.questions.map((q) => q.id));
  const old = [];
  for (const r of rows) for (const q of r.questions) if (!ids.has(q.id)) { ids.add(q.id); old.push({ ...q, removed: true }); }
  return [...form.questions, ...old];
}

/** Resumo de cada pergunta: média das estrelas, sim/não em porcentagem e as respostas escritas. */
function Summary({ form, rows }) {
  return (
    <div className="fa-stats">
      {allQuestions(form, rows).map((q, i) => {
        const vals = rows.map((r) => answerOf(r, q.id)).filter((v) => v != null && v !== '');
        let body;
        if (q.type === 'estrelas') {
          const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
          body = (
            <>
              <div className="fa-big"><strong>{avg.toFixed(1).replace('.', ',')}</strong><StarsRow n={avg} /></div>
              {[5, 4, 3, 2, 1].map((s) => {
                const c = vals.filter((v) => v === s).length;
                return <div key={s} className="fa-bar"><span>{s} estrela{s > 1 ? 's' : ''}</span><i><em style={{ width: `${pct(c, vals.length)}%` }} /></i><span>{c}</span></div>;
              })}
            </>
          );
        } else if (q.type === 'simnao' || q.type === 'escolha') {
          const opts = q.type === 'simnao' ? [['sim', 'Sim'], ['nao', 'Não']] : [...new Set([...(q.options || []), ...vals])].map((o) => [o, o]);
          body = opts.map(([k, l]) => {
            const c = vals.filter((v) => v === k).length;
            return <div key={k} className={'fa-bar ' + (q.type === 'simnao' ? k : '')}><span>{l}</span><i><em style={{ width: `${pct(c, vals.length)}%` }} /></i><span>{pct(c, vals.length)}% ({c})</span></div>;
          });
        } else {
          body = vals.length ? <div className="fa-texts">{rows.filter((r) => answerOf(r, q.id)).map((r) => <p key={r.id}><small>{[r.name, r.district, r.club].filter(Boolean).join(' · ')}</small>{answerOf(r, q.id)}</p>)}</div> : <p className="small muted">Sem respostas.</p>;
        }
        return (
          <div key={q.id} className={'fa-stat' + (q.removed ? ' removed' : '')}>
            {q.removed && <span className="fa-removed">Pergunta que saiu do formulário</span>}
            <b>{q.removed ? '' : `${i + 1}. `}{q.q}</b>
            <small className="fa-n">{vals.length} {vals.length === 1 ? 'resposta' : 'respostas'}</small>
            {body}
          </div>
        );
      })}
    </div>
  );
}

const show = (q, v) => (v == null ? '—' : q.type === 'estrelas' ? `${'★'.repeat(v)}${'☆'.repeat(5 - v)} (${v})` : q.type === 'simnao' ? (v === 'sim' ? 'Sim' : 'Não') : v);

/** Planilha (CSV) com todas as respostas, para abrir no Excel. */
function exportCsv(form, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const qs = allQuestions(form, rows);
  const head = ['Data', 'Nome', 'Distrito', 'Clube', ...qs.map((q) => q.q)];
  const lines = rows.map((r) => [fmtDate(r.created_at), r.name, r.district || '', r.club, ...qs.map((q) => { const v = answerOf(r, q.id); return q.type === 'simnao' && v ? (v === 'sim' ? 'Sim' : 'Não') : v; })]);
  const csv = '\ufeff' + [head, ...lines].map((l) => l.map(esc).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `${form.slug}.csv`;
  a.click();
}

export function FormResponses({ prefix = '/admin/formularios', club: clubMode = false }) {
  const { id } = useParams();
  const state = useLoad(() => api.get(`${prefix}/${id}/respostas`), [id]);
  const [tab, setTab] = useState('resumo');
  const [club, setClub] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, run] = useAsync();
  const d = state.data;
  const rows = useMemo(() => (d ? d.responses.filter((r) => !club || r.club === club) : []), [d, club]);
  const clubs = useMemo(() => (d ? [...new Set(d.responses.map((r) => r.club).filter(Boolean))].sort() : []), [d]);
  return (
    <Loading {...state}>
      {({ form }) => (
        <>
          <PageHeader title={form.title} subtitle={`${d.responses.length} ${d.responses.length === 1 ? 'resposta' : 'respostas'} · ${form.active ? 'recebendo respostas' : 'encerrado'}`} />
          <Card>
            <span className="field-label">Link do formulário</span>
            <div className="fa-link">
              <input readOnly value={linkOf(form.slug)} onFocus={(e) => e.target.select()} />
              <Button small onClick={() => copy(linkOf(form.slug))}><Copy size={14} /> Copiar</Button>
            </div>
            <div className="row wrap" style={{ gap: '.4rem' }}>
              <Button small onClick={() => setEditing(true)}><Pencil size={14} /> Editar</Button>
              <a className="btn btn-secondary btn-sm" href={linkOf(form.slug)} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Abrir</a>
              <Button small variant="secondary" busy={busy} onClick={() => run(() => api.put(`${prefix}/${form.id}`, { active: !form.active }), form.active ? 'Formulário encerrado' : 'Formulário aberto').then(state.reload)}>
                {form.active ? 'Encerrar respostas' : 'Abrir de novo'}
              </Button>
              {d.responses.length > 0 && <Button small variant="secondary" onClick={() => exportCsv(form, rows)}><Download size={14} /> Planilha</Button>}
            </div>
          </Card>
          {d.responses.length === 0 ? <Empty icon={ClipboardList}>Ninguém respondeu ainda. Mande o link!</Empty> : (
            <>
              <div className="row wrap" style={{ gap: '.5rem', margin: '.8rem 0 .4rem', alignItems: 'center' }}>
                <Tabs tabs={[['resumo', 'Resumo'], ['respostas', 'Cada resposta']]} value={tab} onChange={setTab} />
                {clubs.length > 1 && (
                  <select value={club} onChange={(e) => setClub(e.target.value)} style={{ width: 'auto' }} aria-label="Clube">
                    <option value="">Todos os clubes ({d.responses.length})</option>
                    {clubs.map((c) => <option key={c} value={c}>{c} ({d.responses.filter((r) => r.club === c).length})</option>)}
                  </select>
                )}
              </div>
              {tab === 'resumo' ? <Summary form={form} rows={rows} /> : (
                <div className="fa-list">
                  {rows.map((r) => (
                    <div key={r.id} className="fa-resp">
                      <div className="fa-resp-head">
                        <div><b>{r.name}</b><small>{[r.district, r.club, fmtDate(r.created_at)].filter(Boolean).join(' · ')}</small></div>
                        <Confirm variant="secondary" text={`Apagar a resposta de ${r.name}?`} onYes={() => run(() => api.del(`${prefix}/${form.id}/respostas/${r.id}`), 'Resposta apagada').then(state.reload)}><Trash2 size={14} /></Confirm>
                      </div>
                      <dl>{r.questions.map((q, i) => <div key={q.id || i}><dt>{q.q}</dt><dd>{show(q, r.answers[i])}</dd></div>)}</dl>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          {editing && <FormEditor prefix={prefix} club={clubMode} form={form} onClose={() => setEditing(false)} onDone={() => { setEditing(false); state.reload(); }} />}
        </>
      )}
    </Loading>
  );
}
