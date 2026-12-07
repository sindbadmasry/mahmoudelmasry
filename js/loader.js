/* يحمّل أجزاء الواجهة (screens/ و modals/) ويضعها مكانها ثم يشغّل Alpine */
(function () {
  function collect(root, out) {
    root.querySelectorAll('[data-include]').forEach(n => out.push(n));
    root.querySelectorAll('template').forEach(t => collect(t.content, out));
    return out;
  }
  const nodes = collect(document, []);
  Promise.all(nodes.map(n => fetch(n.getAttribute('data-include')).then(r => {
    if (!r.ok) throw new Error(n.getAttribute('data-include'));
    return r.text();
  }))).then(parts => {
    parts.forEach((html, i) => {
      const t = document.createElement('template');
      t.innerHTML = html;
      nodes[i].replaceWith(t.content);
    });
    const s = document.createElement('script');
    s.src = 'vendor/alpine.min.js';
    document.body.appendChild(s);
  }).catch(e => {
    document.body.insertAdjacentHTML('afterbegin', '<p style="padding:24px;font-weight:bold;color:#e11d48">تعذر تحميل ملفات الواجهة: ' + e.message + '</p>');
  });
})();
