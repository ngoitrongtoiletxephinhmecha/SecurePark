export function el(tag, attributes = {}, children = []) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (name in node && !name.startsWith('aria')) node[name] = value;
    else node.setAttribute(name, value);
  }
  for (const child of [].concat(children)) {
    if (child !== undefined && child !== null && child !== false) node.append(child);
  }
  return node;
}

export const byId = (id) => document.getElementById(id);
export const panel = (children) => el('section', { className: 'panel' }, children);
export const muted = (text) => el('p', { className: 'muted' }, text);
export const plate = (value) => el('span', { className: 'plate' }, value || '—');
export const line = (title, detail) => el('div', {}, [
  el('strong', {}, title || '—'), detail ? el('small', {}, detail) : null,
]);
export const time = (value) => value ? new Date(value).toLocaleString('vi-VN') : '—';

const statusLabels = {
  ACTIVE: 'Hoạt động', LOCKED: 'Bị khóa',
  PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Đã từ chối',
  PARKING: 'Trong bãi', COMPLETED: 'Đã trả xe', CANCELLED: 'Đã hủy',
  OPEN: 'Đang mở', ACKNOWLEDGED: 'Đã ghi nhận', RESOLVED: 'Đã xử lý',
  CUSTOMER: 'Cư dân', STAFF: 'Nhân viên', ADMIN: 'Quản trị viên',
  INFO: 'Thông tin', WARNING: 'Cảnh báo', HIGH: 'Cao', CRITICAL: 'Nghiêm trọng',
};
export const label = (value) => statusLabels[value] || value || '—';

export function badge(state) {
  const tone = {
    ACTIVE: 'good', APPROVED: 'good', COMPLETED: 'good', RESOLVED: 'good',
    LOCKED: 'bad', REJECTED: 'bad', HIGH: 'bad', CRITICAL: 'bad',
    OPEN: 'warn', PENDING: 'warn', WARNING: 'warn',
  }[state] || '';
  return el('span', { className: 'pill ' + tone }, label(state));
}

export function button(text, action, options = {}) {
  return el('button', { type: 'button', onclick: action, ...options }, text);
}

export function helpTip(control, label, description) {
  const summary = el('summary', {
    className: 'help-tip-trigger',
    'aria-label': 'Giải thích ' + label,
  }, el('span', { 'aria-hidden': 'true' }, 'i'));
  const details = el('details', {
    onkeydown: (event) => {
      if (event.key === 'Escape' && event.currentTarget.open) {
        event.preventDefault();
        event.currentTarget.open = false;
        summary.focus();
      }
    },
  }, [summary, el('p', { className: 'help-tip-copy' }, description)]);
  return el('div', { className: 'help-tip' }, [control, details]);
}

export function input(name, text, options = {}) {
  return el('label', {}, [text, el('input', { name, ...options })]);
}

export function choice(name, text, values, selected = '') {
  const select = el('select', { name });
  for (const item of values) {
    const [value, title] = Array.isArray(item) ? item : [item, label(item)];
    select.append(el('option', { value }, title));
  }
  select.value = selected;
  return el('label', {}, [text, select]);
}

export function confirmCheck(name, text, checked = false, required = true) {
  return el('label', { className: 'check' }, [
    el('input', { type: 'checkbox', name, checked, required }), text,
  ]);
}

export const note = (text = 'Ghi chú', required = false) =>
  el('label', {}, [text, el('textarea', { name: 'note', maxLength: 500, required })]);

export function announce(node, text = '', error = false) {
  node.classList.toggle('error', error);
  node.textContent = text;
}

export function form(fields, actionText, onSubmit) {
  const message = el('p', { className: 'message', role: 'status' });
  const submit = el('button', { type: 'submit', className: 'primary' }, actionText);
  const node = el('form', {}, [...fields, message, submit]);
  bindForm(node, onSubmit);
  return node;
}

export function bindForm(node, onSubmit) {
  node.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = node.querySelector('button[type=submit]');
    const message = node.querySelector('.message');
    if (submit.disabled) return;
    submit.disabled = true;
    announce(message);
    try {
      await onSubmit(Object.fromEntries(new FormData(node)), node, message);
    } catch (error) {
      announce(message, error.message, true);
    } finally {
      submit.disabled = false;
    }
  });
}

export function table(columns, rows) {
  if (!rows.length) return panel(muted('Không có kết quả.'));
  const heading = el('tr', {}, columns.map((title) => el('th', { scope: 'col' }, title)));
  const body = rows.map((row) => el('tr', {}, row.map((cell) => el('td', {}, cell))));
  return el('div', { className: 'scroll panel', tabIndex: 0, 'aria-label': 'Bảng dữ liệu' },
    el('table', {}, [el('thead', {}, heading), el('tbody', {}, body)]));
}

export function stats(items) {
  return el('div', { className: 'stats' }, items.map(([caption, value, description]) => {
    const heading = el('span', { className: 'muted' }, caption);
    return el('div', { className: 'panel stat' }, [
      description ? helpTip(heading, caption, description) : heading,
      el('strong', {}, String(value ?? 0)),
    ]);
  }));
}
