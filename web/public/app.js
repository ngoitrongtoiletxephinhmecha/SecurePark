import { announce, badge, bindForm, button, byId, choice, confirmCheck, el, form, helpTip, input, label,
  line, muted, note, panel, plate, stats, table, time } from './ui.js';
import { createGuide } from './guide.js';

const content = byId('content');
const feedback = byId('feedback');
const dialog = byId('dialog');
const loginForm = byId('login-form');
const loginMessage = loginForm.querySelector('.message');
const openGuide = byId('open-guide');
const currentNavButton = () => byId('nav').querySelector('[aria-current="page"]');
const guide = createGuide(byId('guide'), (page) => {
  showPage(page);
  currentNavButton()?.focus();
});
const adminNav = [
  ['dashboard', 'Tổng quan'], ['active', 'Xe trong bãi'], ['users', 'Tài khoản'],
  ['rooms', 'Phòng'], ['vehicles', 'Xác nhận xe'], ['logs', 'Nhật ký'],
  ['alerts', 'Cảnh báo'], ['account', 'Email tài khoản'],
];
const staffNav = [
  ['active', 'Xe trong bãi'], ['checkin', 'Nhận xe'], ['checkout', 'Trả xe'],
  ['history', 'Lịch sử'], ['account', 'Email tài khoản'],
];
const severities = ['INFO', 'WARNING', 'HIGH', 'CRITICAL'];
const reviewStates = ['PENDING', 'APPROVED', 'REJECTED'];
const alertStates = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'];
const eventTypes = [
  'LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'SESSION_REVOKED', 'ALL_SESSIONS_REVOKED',
  'REFRESH_REUSE_DETECTED', 'ACCOUNT_LOCKED', 'ACCOUNT_UNLOCKED', 'STAFF_CREATED',
  'QR_ISSUED', 'QR_VERIFY_FAILED', 'QR_EXPIRED', 'QR_REVOKED', 'QR_REPLAY', 'QR_INVALID',
  'CHECK_IN_SUCCESS', 'CHECK_OUT_SUCCESS', 'CHECK_OUT_PLATE_MISMATCH', 'ACCESS_DENIED',
  'VEHICLE_ACCESS_DENIED', 'RATE_LIMIT_HIT', 'DECRYPTION_FAILED', 'ALERT_STATUS_CHANGED',
  'EMAIL_VERIFIED', 'PASSWORD_RESET', 'RESIDENT_REVIEWED', 'VEHICLE_REVIEWED', 'ROOM_UPDATED',
];

let session = null;
let refreshFlight = null;
let pageId = null;
let pageScope = null;

async function request(path, { method = 'GET', body, token } = {}) {
  let response;
  try {
    response = await fetch('/api' + path, {
      method, cache: 'no-store', credentials: 'omit',
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Không kết nối được với máy chủ SecurePark.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error?.message || 'Yêu cầu thất bại (HTTP ' + response.status + ').');
    error.status = response.status;
    throw error;
  }
  return result;
}

function resetSession(message = '') {
  pageScope?.abort();
  guide.hide();
  session = null;
  refreshFlight = null;
  if (dialog.open) dialog.close();
  byId('workspace').hidden = true;
  byId('signin').hidden = false;
  content.replaceChildren();
  announce(loginMessage, message, Boolean(message));
}

async function api(path, options = {}) {
  const current = session;
  if (!current) throw new Error('Vui lòng đăng nhập lại.');
  const token = current.tokens.accessToken;
  try {
    return await request(path, { ...options, token });
  } catch (error) {
    if (error.status !== 401 || session !== current) throw error;
    if (token !== current.tokens.accessToken) {
      return request(path, { ...options, token: current.tokens.accessToken });
    }
    if (!refreshFlight) {
      refreshFlight = request('/auth/refresh', {
        method: 'POST', body: { refreshToken: current.tokens.refreshToken },
      }).then(({ data }) => {
        if (session !== current) return;
        current.tokens = data.tokens;
        current.user = data.user;
      }).finally(() => { if (session === current) refreshFlight = null; });
    }
    try {
      await refreshFlight;
    } catch (refreshError) {
      if (session === current && [401, 403].includes(refreshError.status)) {
        resetSession('Phiên đã hết hạn. Vui lòng đăng nhập lại.');
      }
      throw refreshError;
    }
    if (session !== current) throw new Error('Phiên đã kết thúc.');
    return request(path, { ...options, token: current.tokens.accessToken });
  }
}

const post = (path, body) => api(path, { method: 'POST', body });
const patch = (path, body) => api(path, { method: 'PATCH', body });
const navItems = () => session?.user.role === 'ADMIN' ? adminNav : staffNav;
const sections = { dashboard, active: () => parkingList(false), history: () => parkingList(true),
  users, rooms, vehicles, logs, alerts, checkin, checkout, account };

function showPage(id, message = '') {
  if (!session || !navItems().some(([key]) => key === id)) return;
  if (dialog.open) dialog.close();
  pageScope?.abort();
  pageScope = new AbortController();
  const scope = pageScope;
  pageId = id;
  byId('title').textContent = navItems().find(([key]) => key === id)[1];
  const nav = navItems().map(([key, text]) =>
    button(text, () => showPage(key), {
      'aria-current': key === id ? 'page' : undefined,
      'data-guide-page': key,
    }));
  byId('nav').replaceChildren(...nav);
  const view = el('div', { className: 'results', 'aria-live': 'polite' }, muted('Đang tải…'));
  content.replaceChildren(view);
  announce(feedback, message);
  Promise.resolve().then(() => sections[id](scope.signal)).then((body) => {
    if (!scope.signal.aborted) view.replaceWith(body);
  }).catch((error) => {
    if (!scope.signal.aborted) {
      view.replaceChildren();
      announce(feedback, error.message, true);
    }
  });
}

function showDialog(title, body) {
  byId('dialog-title').textContent = title;
  byId('dialog-body').replaceChildren(body);
  if (!dialog.open) dialog.showModal();
}

function edit(title, fields, submitLabel, save, completed) {
  const openedOn = pageScope;
  showDialog(title, form(fields, submitLabel, async (values) => {
    await save(values);
    if (pageScope === openedOn && dialog.open) showPage(pageId, completed);
  }));
}

bindForm(loginForm, async (values, node) => {
  const { data } = await request('/auth/login', { method: 'POST', body: values });
  node.elements.password.value = '';
  if (!['ADMIN', 'STAFF'].includes(data.user.role)) {
    await request('/auth/logout', { method: 'POST', token: data.tokens.accessToken }).catch(() => {});
    throw new Error('Trang vận hành dùng tài khoản quản trị viên hoặc nhân viên. Cư dân đăng nhập trên ứng dụng.');
  }
  session = data;
  byId('account-name').textContent = data.user.fullName;
  byId('account-role').textContent = label(data.user.role);
  byId('signin').hidden = true;
  byId('workspace').hidden = false;
  showPage(navItems()[0][0]);
  guide.show(data.user, {
    automatic: true,
    returnFocus: currentNavButton(),
  });
});

async function loadDemoAccounts() {
  try {
    const { data } = await request('/auth/demo-accounts');
    const accounts = data.accounts.filter(({ role }) => role === 'ADMIN' || role === 'STAFF');
    if (!accounts.length) return;
    const submit = loginForm.querySelector('button[type=submit]');
    const options = accounts.map(({ role, email }) => button(label(role), () => {
      if (submit.disabled) return;
      loginForm.elements.email.value = email;
      loginForm.elements.password.value = data.examplePassword ?? '';
      announce(loginMessage);
      (data.examplePassword ? submit : loginForm.elements.password).focus();
    }));
    byId('demo-options').replaceChildren(...options);
    byId('demo-accounts').hidden = false;
  } catch {
    // The sign-in form is also usable if the demo endpoint cannot be reached.
  }
}

void loadDemoAccounts();

byId('logout').onclick = async () => {
  try {
    await post('/auth/logout');
    resetSession();
  } catch {
    resetSession('Đã đóng phiên trên trình duyệt. Máy chủ chưa xác nhận đăng xuất.');
  }
};
byId('reload').onclick = () => showPage(pageId);
openGuide.onclick = () => {
  if (session) guide.show(session.user, { returnFocus: openGuide });
};
byId('close-dialog').onclick = () => dialog.close();
dialog.addEventListener('close', () => {
  if (!dialog.open) byId('dialog-body').replaceChildren();
});

const filter = (name, title, values, initial = '') =>
  choice(name, title, [['', 'Tất cả'], ...values], initial);

function listPage(path, fields, render, actions = []) {
  const results = el('div', { className: 'results' });
  const filterForm = el('form', { className: 'filters panel' }, [
    ...fields,
    el('div', { className: 'actions' }, [
      el('button', { className: 'primary', type: 'submit' }, 'Áp dụng'), ...actions,
    ]),
  ]);
  let generation = 0;
  async function load(page = 1) {
    const latest = ++generation;
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    for (const [key, value] of new FormData(filterForm)) {
      if (value.trim()) params.set(key, value.trim());
    }
    results.replaceChildren(muted('Đang tải…'));
    try {
      const { data, meta } = await api(path + '?' + params);
      if (latest !== generation) return;
      const pager = el('div', { className: 'pager' }, [
        el('span', { className: 'muted' }, 'Trang ' + meta.page + '/' + meta.totalPages + ' · ' + meta.total + ' mục'),
        button('Trước', () => load(page - 1), { disabled: page <= 1 }),
        button('Sau', () => load(page + 1), { disabled: page >= meta.totalPages }),
      ]);
      results.replaceChildren(render(data), pager);
    } catch (error) {
      if (latest === generation) results.replaceChildren(el('p', { role: 'alert', className: 'message error' }, error.message));
    }
  }
  filterForm.onsubmit = (event) => { event.preventDefault(); void load(); };
  void load();
  return el('div', { className: 'results' }, [filterForm, results]);
}

async function dashboard() {
  const { data } = await api('/security/dashboard?days=7');
  const summary = data.summary;
  const peak = Math.max(1, ...data.dailyEvents.map((day) => day.total));
  return el('div', { className: 'results' }, [
    stats([
      ['Xe trong bãi', summary.activeParkingSessions], ['Cảnh báo đang mở', summary.openAlerts],
      ['Đăng nhập thất bại', summary.loginFailedCount],
      ['QR đã dùng lại', summary.qrReplayCount,
        'Số lần hệ thống từ chối một mã QR vì mã đó đã được dùng để trả xe.'],
    ]),
    panel([
      el('h2', {}, 'Sự kiện bảo mật trong 7 ngày'),
      el('div', { className: 'series' }, data.dailyEvents.map((day) => el('div', {}, [
        el('span', {}, day.date.slice(5).split('-').reverse().join('/')),
        el('meter', { max: peak, value: day.total, 'aria-label': 'Sự kiện ngày ' + day.date }),
        el('strong', {}, String(day.total)),
      ]))),
    ]),
    panel([el('h2', {}, 'Cảnh báo gần đây'), alertsTable(data.recentAlerts)]),
  ]);
}

function parkingList(history) {
  return listPage(history ? '/parking/history' : '/parking/active', [
    input('search', 'Biển số', { placeholder: 'Ví dụ 59A1', maxLength: 32 }),
    ...(history ? [filter('status', 'Trạng thái', ['PARKING', 'COMPLETED', 'CANCELLED'])] : []),
  ], (items) => table(['Biển số', 'Chủ xe', 'Giờ vào', 'Giờ ra', 'Trạng thái'], items.map((item) => [
    plate(item.licensePlateAtCheckIn), item.customer.fullName,
    time(item.checkInAt), time(item.checkOutAt), badge(item.status),
  ])));
}

function users() {
  return listPage('/users', [
    input('search', 'Tên hoặc email', { maxLength: 100 }),
    filter('role', 'Vai trò', ['CUSTOMER', 'STAFF', 'ADMIN']),
    filter('residentStatus', 'Hồ sơ cư dân', reviewStates),
  ], (items) => table(['Họ tên', 'Vai trò', 'Tài khoản', 'Hồ sơ cư dân', 'Thao tác'], items.map((user) => [
    line(user.fullName, user.email), badge(user.role), badge(user.status),
    line(user.role === 'CUSTOMER' ? label(user.residentStatus || 'Hồ sơ cũ') : '—',
      [user.room?.code || user.requestedRoomCode, user.emailVerifiedAt ? 'Email đã xác minh' : 'Chưa xác minh email']
        .filter(Boolean).join(' · ')),
    el('div', { className: 'actions' }, [
      user.role === 'CUSTOMER' && user.status === 'ACTIVE' && user.emailVerifiedAt && user.residentStatus !== 'REJECTED'
        ? button(user.residentStatus === 'PENDING' ? 'Duyệt' : 'Gán phòng', () => void reviewResident(user, true)) : null,
      user.residentStatus === 'PENDING' && user.status === 'ACTIVE'
        ? button('Từ chối', () => void reviewResident(user, false)) : null,
      user.id !== session?.user.id ? button(user.status === 'LOCKED' ? 'Mở khóa' : 'Khóa',
        () => changeUserStatus(user)) : null,
    ]),
  ])), [button('Tạo nhân viên', createStaff)]);
}

function createStaff() {
  edit('Tạo tài khoản nhân viên', [
    input('fullName', 'Họ và tên', { required: true, minLength: 2, maxLength: 120 }),
    input('email', 'Email', { required: true, type: 'email', maxLength: 255 }),
    input('password', 'Mật khẩu', {
      required: true, type: 'password', autoComplete: 'new-password', minLength: 8, maxLength: 128,
    }),
  ], 'Tạo tài khoản', (values) => post('/users/staff', values), 'Đã tạo tài khoản nhân viên.');
}

function changeUserStatus(user) {
  const locking = user.status !== 'LOCKED';
  edit(locking ? 'Khóa tài khoản' : 'Mở khóa tài khoản',
    [muted(user.fullName + ' · ' + user.email), note('Lý do (tùy chọn)')],
    locking ? 'Xác nhận khóa' : 'Xác nhận mở khóa',
    (values) => patch('/users/' + user.id + '/status', {
      status: locking ? 'LOCKED' : 'ACTIVE', ...(values.note.trim() ? { reason: values.note.trim() } : {}),
    }), 'Đã cập nhật tài khoản.');
}

async function reviewResident(user, approve) {
  const scope = pageScope;
  try {
    const fields = [muted(user.fullName + ' · Phòng khai báo ' + (user.requestedRoomCode || 'chưa có'))];
    if (approve) {
      const { data } = await api('/rooms');
      if (scope.signal.aborted) return;
      const available = data.filter((room) => room.active);
      if (!available.length) {
        showDialog('Chọn phòng', panel(muted('Tạo một phòng đang hoạt động trong mục Phòng trước.')));
        return;
      }
      const selected = available.find((room) => room.id === user.room?.id || room.code === user.requestedRoomCode);
      const roomField = choice('roomId', 'Phòng', [['', 'Chọn phòng'], ...available.map((room) =>
        [room.id, room.code + ' · ' + room.name])], selected?.id || '');
      roomField.querySelector('select').required = true;
      fields.push(roomField, confirmCheck('checked', 'Đã đối chiếu cư dân với hồ sơ quản lý phòng'));
    }
    fields.push(note(approve ? 'Ghi chú (tùy chọn)' : 'Lý do từ chối', !approve));
    edit(approve ? 'Duyệt hồ sơ cư dân' : 'Từ chối hồ sơ cư dân', fields,
      approve ? 'Xác nhận duyệt' : 'Xác nhận từ chối',
      (values) => patch('/residents/' + user.id + '/review', {
        decision: approve ? 'APPROVED' : 'REJECTED', note: values.note,
        expectedUpdatedAt: user.updatedAt,
        ...(approve ? { roomId: values.roomId, residencyChecked: values.checked === 'on' } : {}),
      }), 'Đã cập nhật hồ sơ cư dân.');
  } catch (error) {
    if (!scope.signal.aborted) announce(feedback, error.message, true);
  }
}

async function rooms() {
  const { data } = await api('/rooms');
  const editRoom = (room) => edit(room ? 'Chỉnh sửa phòng ' + room.code : 'Thêm phòng', [
    ...(!room ? [input('roomCode', 'Mã phòng', {
      required: true, maxLength: 40, pattern: '[A-Za-z0-9][A-Za-z0-9._\\-]{0,39}',
    })] : []),
    input('name', 'Tên phòng', { required: true, maxLength: 120, value: room?.name }),
    ...(room ? [confirmCheck('active', 'Phòng đang hoạt động', room.active, false)] : []),
  ], 'Lưu phòng', (values) => room
    ? patch('/rooms/' + room.id, { name: values.name, active: values.active === 'on' })
    : post('/rooms', values), 'Đã lưu phòng.');
  return el('div', { className: 'results' }, [
    el('div', { className: 'actions' }, button('Thêm phòng', () => editRoom(), { className: 'primary' })),
    table(['Mã phòng', 'Tên phòng', 'Cư dân', 'Trạng thái', 'Thao tác'], data.map((room) => [
      room.code, room.name, String(room._count.residents),
      room.active ? badge('ACTIVE') : muted('Ngừng sử dụng'),
      button('Chỉnh sửa', () => editRoom(room)),
    ])),
  ]);
}

const vehicleDescription = (item) => [item.vehicleType, item.brand, item.color].filter(Boolean).join(' · ');

function vehicles() {
  return listPage('/vehicles', [
    input('search', 'Biển số', { maxLength: 32 }),
    filter('reviewStatus', 'Trạng thái xác nhận', reviewStates, 'PENDING'),
  ], (items) => table(['Biển số', 'Xe', 'Chủ xe', 'Xác nhận', 'Thao tác'], items.map((item) => [
    plate(item.licensePlateRaw), vehicleDescription(item), line(item.owner?.fullName, item.owner?.email),
    el('div', {}, [badge(item.reviewStatus), item.reviewNote ? el('small', {}, item.reviewNote) : null]),
    item.reviewStatus === 'PENDING' ? el('div', { className: 'actions' }, [
      button('Xác nhận', () => reviewVehicle(item, true)),
      button('Từ chối', () => reviewVehicle(item, false)),
    ]) : item.reviewStatus === 'REJECTED' ? button('Lưu trữ', () => edit('Lưu trữ hồ sơ xe', [
      panel([plate(item.licensePlateRaw), muted('Cư dân có thể đăng ký lại biển số sau khi lưu trữ hồ sơ này.')]),
    ], 'Xác nhận lưu trữ', () => api('/vehicles/' + item.id, { method: 'DELETE' }), 'Đã lưu trữ hồ sơ xe.')) : '—',
  ])));
}

function reviewVehicle(vehicle, approve) {
  edit(approve ? 'Xác nhận quyền sử dụng xe' : 'Từ chối xác nhận xe', [
    panel([plate(vehicle.licensePlateRaw), muted(vehicleDescription(vehicle))]),
    approve ? confirmCheck('checked', 'Đã đối chiếu giấy đăng ký xe hoặc giấy ủy quyền') : null,
    note(approve ? 'Ghi chú (tùy chọn)' : 'Lý do từ chối', !approve),
  ], approve ? 'Xác nhận xe' : 'Xác nhận từ chối', (values) => patch('/vehicles/' + vehicle.id + '/review', {
    expectedUpdatedAt: vehicle.updatedAt, decision: approve ? 'APPROVED' : 'REJECTED', note: values.note,
    ...(approve ? { ownershipChecked: values.checked === 'on' } : {}),
  }), 'Đã cập nhật trạng thái xe.');
}

function logs() {
  return listPage('/security/logs', [
    input('search', 'Mô tả hoặc mã yêu cầu', { maxLength: 100 }),
    filter('severity', 'Mức độ', severities), filter('eventType', 'Sự kiện', eventTypes),
  ], (items) => table(['Thời gian', 'Sự kiện', 'Mức độ', 'Mô tả', 'Chi tiết'], items.map((item) => [
    time(item.createdAt), item.eventType, badge(item.severity), item.description,
    button('Xem', () => showDialog('Chi tiết nhật ký', panel([
      el('h3', {}, item.eventType), muted(item.actor?.fullName || item.userId || 'Hệ thống'),
      el('pre', {}, JSON.stringify({ requestId: item.requestId, metadata: item.metadata }, null, 2)),
    ]))),
  ])));
}

function alerts() {
  return listPage('/security/alerts', [
    filter('status', 'Trạng thái', alertStates), filter('severity', 'Mức độ', severities),
  ], alertsTable);
}

function alertsTable(items) {
  return table(['Cảnh báo', 'Mức độ', 'Trạng thái', 'Gần nhất', 'Thao tác'], items.map((item) => [
    line(item.title, item.description), badge(item.severity), badge(item.status),
    time(item.lastSeenAt), button('Cập nhật', () => edit('Xử lý cảnh báo', [
      muted(item.title),
      helpTip(
        choice('status', 'Trạng thái', alertStates, item.status),
        'trạng thái cảnh báo',
        'Chọn “Đã ghi nhận” khi bạn đã xem và đang kiểm tra. Chọn “Đã xử lý” khi đã hoàn tất việc xử lý.',
      ),
      el('label', {}, ['Ghi chú xử lý', el('textarea', { name: 'resolutionNote', maxLength: 500, value: item.resolutionNote || '' })]),
    ], 'Lưu trạng thái', (values) => patch('/security/alerts/' + item.id + '/status', values), 'Đã cập nhật cảnh báo.')),
  ]));
}

function checkin() {
  const results = el('div', { className: 'results' });
  const scope = pageScope;
  return el('div', { className: 'results' }, [
    panel(form([input('plate', 'Tìm biển số', { required: true, minLength: 2, maxLength: 32 })],
      'Tìm xe', async (values) => {
        const { data } = await api('/vehicles/search?plate=' + encodeURIComponent(values.plate.trim()));
        results.replaceChildren(table(['Biển số', 'Xe', 'Chủ xe', 'Trạng thái', 'Thao tác'], data.map((item) => [
          plate(item.licensePlateRaw), vehicleDescription(item), item.ownerName,
          item.isCurrentlyParked ? badge('PARKING') :
            item.eligibleForParking ? muted('Có thể nhận xe') : muted('Chưa đủ điều kiện'),
          button('Nhận xe', () => edit('Xác nhận xe vào bãi', [panel([
            plate(item.licensePlateRaw), muted(item.ownerName),
          ])], 'Xác nhận', () => post('/parking/check-in', { vehicleId: item.id }), 'Đã nhận xe vào bãi.'),
          { disabled: scope.signal.aborted || !item.eligibleForParking || item.isCurrentlyParked }),
        ])));
      })), results,
  ]);
}

function checkout(signal) {
  const details = el('div', { className: 'results' });
  const qrField = input('qrToken', 'Mã vé QR', {
    required: true, minLength: 16, maxLength: 256, autoComplete: 'off', spellcheck: false,
  });
  const qrInput = qrField.querySelector('input');
  async function verify(qrToken, verificationSignal = signal) {
    details.replaceChildren();
    const { data } = await post('/qr/verify-exit', { qrToken });
    if (verificationSignal.aborted) return;
    qrInput.value = '';
    details.replaceChildren(panel([
      el('h2', {}, 'Đối chiếu xe tại cổng'),
      plate(data.licensePlateAtCheckIn),
      muted('Vé hết hạn lúc ' + time(data.qrExpiresAt)),
      form([input('observedLicensePlate', 'Biển số quan sát được', {
        required: true, minLength: 4, maxLength: 32, autoComplete: 'off',
      })], 'Xác nhận xe ra', async ({ observedLicensePlate }) => {
        await post('/parking/check-out', { qrToken, observedLicensePlate });
        if (!signal.aborted) showPage('active', 'Đã xác nhận xe ra bãi.');
      }),
    ]));
  }
  const camera = window.isSecureContext && navigator.mediaDevices?.getUserMedia
    ? button('Mở camera', () => void scanQr(verify, signal))
    : muted('Để quét QR bằng camera, hãy mở web qua localhost hoặc HTTPS trên trình duyệt có quyền truy cập camera.');
  return el('div', { className: 'results' }, [
    panel([form([qrField], 'Kiểm tra vé', ({ qrToken }) => verify(qrToken.trim())), camera]), details,
  ]);
}

async function scanQr(verify, signal) {
  if (signal.aborted) return;
  const video = el('video', { muted: true, playsInline: true });
  const message = el('p', { className: 'message', role: 'status' });
  const retry = button('Quét lại', () => void scanQr(verify, signal), { hidden: true });
  const scan = new AbortController();
  const stop = () => scan.abort();
  const listenerOptions = { once: true, signal: scan.signal };
  showDialog('Quét vé lấy xe', el('div', { className: 'results' }, [video, message, retry]));
  signal.addEventListener('abort', stop, listenerOptions);
  dialog.addEventListener('close', stop, listenerOptions);
  announce(message, 'Cho phép dùng camera rồi đưa vé QR trên điện thoại vào khung hình.');

  try {
    const { readQrFromCamera } = await import('./qr-camera.js');
    const code = await readQrFromCamera(video, scan.signal);
    if (!dialog.open || scan.signal.aborted || !code) return;
    announce(message, 'Đang kiểm tra vé…');
    await verify(code, scan.signal);
    if (!scan.signal.aborted && dialog.open) dialog.close();
  } catch (error) {
    if (scan.signal.aborted || !dialog.open) return;
    const cameraErrors = {
      NotAllowedError: 'Hãy cho phép trang SecurePark sử dụng camera trong cài đặt trình duyệt và Windows.',
      NotFoundError: 'Không tìm thấy camera. Kiểm tra webcam rồi bấm “Quét lại”.',
      NotReadableError: 'Không mở được camera. Đóng ứng dụng khác đang dùng camera rồi bấm “Quét lại”.',
    };
    video.hidden = true;
    announce(message, cameraErrors[error.name] ?? error.message, true);
    retry.hidden = false;
    retry.focus();
  } finally {
    stop();
  }
}

async function account() {
  const { data } = await api('/auth/me');
  if (data.emailVerifiedAt) return panel([el('h2', {}, data.email), badge('APPROVED')]);
  return panel([
    el('h2', {}, 'Xác minh ' + data.email),
    form([input('code', 'Mã nhận qua email', { required: true, minLength: 32, maxLength: 32 })], 'Xác minh', async ({ code }) => {
      await post('/auth/email/verify', { code: code.trim() });
      showPage('account', 'Đã xác minh email.');
    }),
    button('Gửi mã', async (event) => {
      const target = event.currentTarget;
      target.disabled = true;
      try {
        await post('/auth/email/verification');
        announce(feedback, 'Kiểm tra hộp thư. Nếu vừa gửi mã, đợi một phút trước khi thử lại.');
      } catch (error) {
        announce(feedback, error.message, true);
      } finally {
        target.disabled = false;
      }
    }),
  ]);
}

byId('forgot').onclick = () => showDialog('Đặt lại mật khẩu', form([
  input('email', 'Email', { required: true, type: 'email', maxLength: 255 }),
], 'Gửi mã', async ({ email }) => {
  await request('/auth/password/forgot', { method: 'POST', body: { email } });
  if (!dialog.open) return;
  showDialog('Nhập mã đặt lại mật khẩu', form([
    muted('Nếu tài khoản đủ điều kiện, bạn sẽ nhận được một email chứa mã.'),
    input('code', 'Mã đặt lại', { required: true, minLength: 32, maxLength: 32 }),
    input('password', 'Mật khẩu mới', {
      required: true, type: 'password', autoComplete: 'new-password', minLength: 8, maxLength: 128,
    }),
  ], 'Đổi mật khẩu', async ({ code, password }) => {
    await request('/auth/password/reset', { method: 'POST', body: { code: code.trim(), password } });
    if (dialog.open) dialog.close();
    announce(loginMessage, 'Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.');
  }));
}));
