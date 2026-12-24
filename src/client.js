// Tiện ích cho các trang có form. Các form vẫn lưu được khi trình duyệt tắt JavaScript.
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-confirm]');
  if (b && !confirm(b.dataset.confirm)) e.preventDefault();
});
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-copy]');
  if (!b) return;
  const source = document.getElementById(b.dataset.copy);
  try { await navigator.clipboard.writeText(source.textContent); b.textContent = 'Đã chép'; } catch { getSelection().selectAllChildren(source); }
});
for (const pick of document.querySelectorAll('.pick')) {
  const { form } = pick.querySelector('[name=scope]');
  const boxes = [...pick.querySelectorAll('[name=account]')];
  form.addEventListener('change', ({ target: t }) => {
    if (t.name === 'account' && t.checked) form.elements.scope.value = 'some';
    if (t.name === 'scope' && t.value === 'all') for (const x of boxes) x.checked = false;
    if (t.name !== 'account' && t.name !== 'scope') return;
    const names = boxes.filter((x) => x.checked).map((x) => x.dataset.label);
    pick.querySelector('summary').textContent = form.elements.scope.value === 'some' ? names.join(', ') || 'Chưa chọn tài khoản' : 'Tất cả tài khoản';
  });
}
for (const form of document.querySelectorAll('form.chat')) {
  const area = form.elements.template;
  const bubble = form.querySelector('.bubble');
  const error = form.querySelector('[data-error]');
  let timer, latest = 0;

  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const turn = ++latest;
      let r;
      try { r = await (await fetch('/preview', { method: 'POST', body: new URLSearchParams(new FormData(form)) })).json(); } catch { return; }
      if (turn !== latest) return;
      error.hidden = !r.error;
      if (r.error) error.textContent = r.error;
      else bubble.innerHTML = r.html; // máy chủ đã lọc, chỉ còn các thẻ Telegram cho phép
    }, 250);
  };
  const insert = (before, after = '') => {
    const { selectionStart: a, selectionEnd: b, value } = area;
    area.setRangeText(before + value.slice(a, b) + after, a, b, 'end');
    if (after && a === b) area.setSelectionRange(a + before.length, a + before.length);
    area.focus();
    refresh();
  };
  form.addEventListener('input', refresh);
  form.addEventListener('change', (e) => {
    const t = e.target;
    if ('insert' in t.dataset && t.value) { insert(t.value); t.value = ''; }
    refresh();
  });
  form.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.preset) { area.value = b.dataset.preset; refresh(); }
    if (b.dataset.wrap) insert(`<${b.dataset.wrap}>`, `</${b.dataset.wrap}>`);
  });
  // Phím Enter trong ô nhập phải lưu, không kích hoạt nút gửi thử đứng trước.
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('input:not([type=checkbox]):not([type=radio])')) return;
    e.preventDefault();
    form.requestSubmit(form.querySelector('[value=save]'));
  });
}
