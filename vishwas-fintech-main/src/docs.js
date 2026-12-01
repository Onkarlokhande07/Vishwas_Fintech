/* ---------- Opening uploaded PDFs and photos in the browser. Files never leave the page except
   as images handed to the AI reader when the customer taps Read. ---------- */
const Docs = {
  BASE: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/',
  libP: null,
  inject(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('script'));
      document.head.append(s);
    });
  },
  /* pdf.js with its worker code loaded on the main thread: the page may not start a worker from another host. */
  loadLib() {
    if (window.pdfjsLib && window.pdfjsWorker) return Promise.resolve();
    if (!this.libP) {
      this.libP = (async () => {
        await this.inject(this.BASE + 'pdf.min.js');
        await this.inject(this.BASE + 'pdf.worker.min.js');
        if (!window.pdfjsLib || !window.pdfjsWorker) throw new Error('pdf lib');
        try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = this.BASE + 'pdf.worker.min.js'; } catch (e) { /* not needed */ }
      })().catch(e => { this.libP = null; throw e; });
    }
    return this.libP;
  },
  pageText(tc) {
    let out = '', lastY = null;
    for (const it of tc.items) {
      if (typeof it.str !== 'string') continue;
      const y = it.transform ? it.transform[5] : null;
      if (lastY != null && y != null && Math.abs(y - lastY) > 2 && !out.endsWith('\n')) out += '\n';
      else if (out && !out.endsWith('\n') && !out.endsWith(' ') && it.str && !it.str.startsWith(' ')) out += ' ';
      out += it.str;
      if (it.hasEOL && !out.endsWith('\n')) out += '\n';
      if (y != null) lastY = y;
    }
    return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  },
  async readPdf(file, maxImages) {
    await this.loadLib();
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await window.pdfjsLib.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
    const pages = Math.min(pdf.numPages, 12);
    let text = '';
    for (let i = 1; i <= pages; i++) {
      const page = await pdf.getPage(i);
      const t = this.pageText(await page.getTextContent());
      if (t) text += (text ? '\n' : '') + t;
    }
    if (text.replace(/\s/g, '').length >= 60) return { kind: 'pdf-text', pages, text: text.slice(0, 12000), images: [] };
    /* A scanned PDF: draw the pages so the AI can read them as pictures. */
    const images = [];
    const n = Math.min(pages, Math.max(1, maxImages || 3));
    for (let i = 1; i <= n; i++) {
      const page = await pdf.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2.2, 1400 / base.width);
      const vp = page.getViewport({ scale });
      const cv = document.createElement('canvas');
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.88));
      if (blob) images.push(blob);
    }
    if (!images.length) throw new Error('empty pdf');
    return { kind: 'pdf-scan', pages: n, text: '', images };
  },
  async readImage(file) {
    /* Check that it really opens as a picture before it is accepted. */
    const url = URL.createObjectURL(file);
    try {
      await new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(); img.onerror = () => reject(new Error('image')); img.src = url; });
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
    return { kind: 'image', pages: 1, text: '', images: [file] };
  },
  isPdf(file) { return file.type === 'application/pdf' || /\.pdf$/i.test(file.name || ''); },
  isImage(file) { return /^image\/(jpeg|png|webp|gif)$/.test(file.type || '') || /\.(jpe?g|png|webp|gif)$/i.test(file.name || ''); },
  async open(file, maxImages) {
    if (this.isPdf(file)) return this.readPdf(file, maxImages);
    if (this.isImage(file)) return this.readImage(file);
    throw new Error('type');
  }
};
