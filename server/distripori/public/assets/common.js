// Ajudantes das duas páginas: chamadas à API, aviso, datas e compressão de fotos.
window.DP = (function () {
  const API = '/api/distripori';
  async function api(path, { method = 'GET', body, token } = {}) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    const r = await fetch(API + path, { method, headers, body: body && !(body instanceof FormData) ? JSON.stringify(body) : body });
    const data = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error((data && data.error) || 'Não deu certo. Confira a internet e tente de novo.'); e.status = r.status; throw e; }
    return data;
  }
  /** Envio com barra de progresso (XHR). */
  function upload(path, form, token, onProgress) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('POST', API + path);
      x.setRequestHeader('Authorization', 'Bearer ' + token);
      x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      x.onload = () => {
        let d = null; try { d = JSON.parse(x.responseText); } catch { /* sem corpo */ }
        if (x.status >= 200 && x.status < 300) resolve(d);
        else { const e = new Error((d && d.error) || 'Não deu para enviar. Tente de novo.'); e.status = x.status; reject(e); }
      };
      x.onerror = () => reject(new Error('A internet caiu durante o envio. Tente de novo.'));
      x.send(form);
    });
  }
  function toast(msg, bad) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : '');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3800);
  }
  const br = (d) => (d ? d.split('-').reverse().join('/') : '');
  const brDateTime = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
  const fmtPts = (n) => Number(n || 0).toLocaleString('pt-BR');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /** Foto: diminui (até 1600 px) e vira JPG antes de enviar, para internet fraca. */
  async function compress(file) {
    if (!file.type.startsWith('image/')) return file;
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
      return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
    } catch { return file; } finally { URL.revokeObjectURL(url); }
  }
  const KIND = { foto: 'Foto', video: 'Vídeo', pdf: 'PDF', link: 'Link' };
  const accepts = (r) => r.aceita.map((k) => KIND[k]).join(' ou ');
  return { api, upload, toast, br, brDateTime, fmtPts, esc, compress, KIND, accepts };
})();

/** Pontos (sem animação). */
window.DP.countTo = function countTo(el, to, fmt) { el.textContent = fmt(to); };
