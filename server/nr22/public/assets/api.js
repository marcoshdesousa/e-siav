// Chamada das funções da prova no servidor do próprio site: POST /api/nr22/rpc/<nome>.
window.rpc = async function rpc(name, args = {}, opts = {}) {
  const r = await fetch('/api/nr22/rpc/' + name, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args), keepalive: !!opts.keepalive,
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) { const e = new Error((data && data.error) || 'erro'); e.code = (data && data.error) || 'erro'; e.status = r.status; throw e; }
  return data;
};
// Logos: se o arquivo não existir, mostra o nome em texto.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName === 'IMG' && img.dataset.fallback) {
    const s = document.createElement('span');
    s.className = 'txt ' + img.dataset.fallback.toLowerCase();
    s.textContent = img.dataset.fallback;
    img.replaceWith(s);
  }
}, true);
// Imagens que falharam antes deste script carregar.
function fixLogos() {
  document.querySelectorAll('img[data-fallback]').forEach((img) => {
    if (img.complete && img.naturalWidth === 0) img.dispatchEvent(new Event('error'));
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fixLogos); else fixLogos();
window.addEventListener('load', fixLogos);
