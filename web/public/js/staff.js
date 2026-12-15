import { api } from './api.js';
import {
  bindGuideInteractions,
  renderGuideCard,
  renderInfoTip,
  startInteractiveTour,
  stopInteractiveTour,
} from './guide.js';
import { renderSettingsView } from './settings.js';
import {
  escapeHtml,
  formatDateTime,
  formatDurationSince,
  getPlateText,
  getVehicleSubtitle,
  mapParkingStatusBadge,
  showToast,
} from './utils.js';

const TAB_STORAGE_KEY = 'securepark_web_active_tab';

export function mountStaffApp(root, { user, onLogout }) {
  const savedTab = sessionStorage.getItem(TAB_STORAGE_KEY);
  const initialTab = ['gate', 'active', 'history', 'settings'].includes(savedTab) ? savedTab : 'gate';

  const state = {
    tab: initialTab,
    activeSessions: [],
    activeTotal: 0,
    historySessions: [],
    historyMeta: { page: 1, totalPages: 1, total: 0 },
    historyStatus: '',
    historySearch: '',
    activeSearch: '',

    // Check-in state
    plateQuery: '',
    searchResults: [],
    searchingVehicles: false,
    selectedVehicle: null,
    checkingIn: false,
    checkInMessage: null,

    // Check-out state
    qrToken: '',
    verifyingQr: false,
    verifiedTicket: null,
    qrError: null,
    observedPlate: '',
    checkingOut: false,
    checkOutMessage: null,

    // Camera state
    cameraActive: false,
    cameraStream: null,
    cameraTimer: null,
    countdownTimer: null,
  };

  function stopCamera() {
    if (state.cameraTimer) {
      clearInterval(state.cameraTimer);
      state.cameraTimer = null;
    }
    if (state.cameraStream) {
      state.cameraStream.getTracks().forEach((t) => t.stop());
      state.cameraStream = null;
    }
    state.cameraActive = false;
  }

  function stopCountdown() {
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
  }

  async function loadActiveSessions() {
    try {
      const res = await api.get('/parking/active?page=1&limit=50');
      const items = Array.isArray(res) ? res : res?.data || [];
      state.activeSessions = items;
      state.activeTotal = res?.meta?.total ?? items.length;
    } catch (err) {
      showToast(err.message || 'Không thể tải danh sách xe trong bãi.', 'error');
    }
  }

  async function loadHistory(page = 1) {
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (state.historyStatus) params.set('status', state.historyStatus);
      if (state.historySearch.trim()) params.set('search', state.historySearch.trim());
      const res = await api.get(`/parking/history?${params.toString()}`);
      const items = Array.isArray(res) ? res : res?.data || [];
      state.historySessions = items;
      state.historyMeta = res?.meta || { page: 1, totalPages: 1, total: items.length };
    } catch (err) {
      showToast(err.message || 'Không thể tải lịch sử gửi xe.', 'error');
    }
  }

  function render() {
    stopCountdown();
    sessionStorage.setItem(TAB_STORAGE_KEY, state.tab);

    root.innerHTML = `
      <div class="staff-shell">
        <header class="staff-topbar">
          <div class="brand-mark">
            <div class="brand-badge">SP</div>
            <div>SecurePark <span style="font-weight:500;opacity:.75;font-size:15px">· Trạm Cổng</span></div>
          </div>

          <nav class="staff-nav" aria-label="Điều hướng nhân viên">
            <button type="button" class="staff-tab ${state.tab === 'gate' ? 'active' : ''}" data-tab="gate">
              🚦 Trạm Cổng (Vào / Ra)
            </button>
            <button type="button" class="staff-tab ${state.tab === 'active' ? 'active' : ''}" data-tab="active">
              🚗 Xe Trong Bãi (${state.activeTotal})
            </button>
            <button type="button" class="staff-tab ${state.tab === 'history' ? 'active' : ''}" data-tab="history">
              📋 Lịch Sử (${state.historyMeta.total})
            </button>
            <button type="button" class="staff-tab ${state.tab === 'settings' ? 'active' : ''}" data-tab="settings">
              ⚙️ Cài Đặt
            </button>
          </nav>

          <div class="topbar-user">
            <button type="button" class="btn btn-sm btn-secondary" id="staff-tour-btn" title="Mở hướng dẫn tương tác từng khối trên giao diện">
              🎯 Tour hướng dẫn
            </button>
            <div class="user-chip">
              <strong>${escapeHtml(user.fullName)}</strong>
              <span>NHÂN VIÊN CỔNG (STAFF)</span>
            </div>
            <button type="button" class="btn btn-sm btn-danger" id="staff-logout-btn">Đăng xuất</button>
          </div>
        </header>

        <main class="staff-main" id="staff-main-slot"></main>
      </div>
    `;

    root.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        stopCamera();
        stopInteractiveTour();
        state.tab = btn.dataset.tab;
        if (state.tab === 'active' || state.tab === 'gate') await loadActiveSessions();
        if (state.tab === 'history') await loadHistory(1);
        render();
      });
    });

    document.getElementById('staff-tour-btn')?.addEventListener('click', async () => {
      if (state.tab !== 'gate') {
        state.tab = 'gate';
        await loadActiveSessions();
        render();
      }
      startInteractiveTour(getStaffGateTourSteps());
    });

    document.getElementById('staff-logout-btn')?.addEventListener('click', () => {
      stopCamera();
      stopCountdown();
      stopInteractiveTour();
      onLogout();
    });

    const slot = document.getElementById('staff-main-slot');
    if (state.tab === 'gate') renderGateView(slot);
    else if (state.tab === 'active') renderActiveView(slot);
    else if (state.tab === 'history') renderHistoryView(slot);
    else renderSettingsView(slot, { user, onLogout });
  }

  function getStaffGateTourSteps() {
    return [
      {
        selector: '#staff-kpi-strip',
        title: 'Bảng chỉ số trực tiếp tại cổng',
        description:
          'Hiển thị tức thời số xe đang có trong bãi, tổng lượt đã ghi nhận và nút Làm mới đồng bộ trực tiếp với Backend.',
        tip: 'Mọi truy vấn đều chạy qua PostgreSQL Row-Level Security (RLS) theo vai trò STAFF.',
      },
      {
        selector: '#staff-checkin-panel',
        title: '1. Cổng Vào — Cho xe vào bãi (Check-in)',
        description:
          'Gõ ít nhất 2 ký tự biển số xe đã đăng ký (VD: 59A1), bấm chọn xe rồi nhấn "XÁC NHẬN XE VÀO BÃI".',
        tip: 'Chống gửi trùng 2 phiên cùng lúc bằng khóa nguyên tử và lưu cứng biển số lúc vào.',
      },
      {
        selector: '#staff-checkout-panel',
        title: '2. Cổng Ra — Quét QR 60s & Đối chiếu biển số',
        description:
          'Đặt con trỏ vào ô nhập cho máy quét USB (hoặc bật 📷 Camera) để xác minh mã QR 60 giây từ app Cư dân, sau đó đối chiếu biển số thực tế trước khi cho xe ra.',
        tip: 'Mã QR chỉ lưu SHA-256 hash, dùng 1 lần (chống Replay bằng khóa dòng FOR UPDATE) và giới hạn 10 lần quét/phút.',
      },
      {
        selector: '#staff-active-preview',
        title: '3. Danh sách xe đang có trong bãi',
        description:
          'Theo dõi nhanh các xe đang gửi kèm giờ vào và thời lượng đỗ ngay dưới trạm cổng mà không cần chuyển tab.',
      },
    ];
  }

  function renderGateView(container) {
    const activePlateSet = new Set(
      state.activeSessions.map((s) => getPlateText(s).replace(/[^A-Z0-9]/gi, '').toUpperCase()),
    );

    const searchHtml = state.searchingVehicles
      ? '<div class="gate-placeholder"><strong>Đang tìm kiếm biển số...</strong><span>Vui lòng đợi trong giây lát</span></div>'
      : state.plateQuery.trim().length < 2
        ? `<div class="gate-placeholder">
            <strong>Tìm xe đã đăng ký để cho vào bãi</strong>
            <span>Nhập ít nhất 2 ký tự biển số (VD: <strong>59A1</strong>, <strong>30A</strong>, <strong>51F</strong>) vào ô phía trên, sau đó bấm chọn xe.</span>
          </div>`
        : state.searchResults.length === 0
          ? `<div class="gate-placeholder">
              <strong>Không tìm thấy phương tiện phù hợp</strong>
              <span>Chưa có xe đăng ký nào khớp với từ khóa "<strong>${escapeHtml(state.plateQuery)}</strong>".</span>
            </div>`
          : `<div class="vehicle-pick-list">
              ${state.searchResults
                .map((v) => {
                  const plate = getPlateText(v);
                  const plateNorm = (v.licensePlateNormalized || plate).replace(/[^A-Z0-9]/gi, '').toUpperCase();
                  const isInside = activePlateSet.has(plateNorm);
                  const isSelected = state.selectedVehicle?.id === v.id;
                  return `
                    <button type="button" class="vehicle-pick-card ${isSelected ? 'selected' : ''}" data-pick-vehicle="${escapeHtml(v.id)}" ${isInside ? 'disabled style="opacity:.6;cursor:not-allowed"' : ''}>
                      <div>
                        <div class="plate-lg">${escapeHtml(plate)}</div>
                        <div style="font-size:13.5px;color:var(--text-muted);margin-top:2px">
                          ${escapeHtml(getVehicleSubtitle(v))}
                        </div>
                        <div style="font-size:12.5px;color:var(--text-light);margin-top:2px">
                          Chủ xe: <strong>${escapeHtml(v.user?.fullName || v.owner?.fullName || 'Cư dân')}</strong>
                        </div>
                      </div>
                      <div>
                        ${
                          isInside
                            ? '<span class="badge badge-warning">Đang trong bãi</span>'
                            : isSelected
                              ? '<span class="badge badge-info">Đã chọn</span>'
                              : '<span class="badge badge-success">Sẵn sàng vào</span>'
                        }
                      </div>
                    </button>
                  `;
                })
                .join('')}
            </div>`;

    const selectedHtml = state.selectedVehicle
      ? `
        <div class="confirm-box">
          <div style="font-size:12.5px;font-weight:700;color:var(--primary);text-transform:uppercase">
            Xác nhận cho xe vào bãi
          </div>
          <div class="plate-xl" style="color:var(--navy);margin:4px 0">
            ${escapeHtml(getPlateText(state.selectedVehicle))}
          </div>
          <div style="font-size:14px;color:var(--text-muted);margin-bottom:14px">
            ${escapeHtml(getVehicleSubtitle(state.selectedVehicle))}
            · Chủ xe: <strong>${escapeHtml(state.selectedVehicle.user?.fullName || 'Cư dân')}</strong>
          </div>
          <button type="button" class="btn btn-primary btn-lg btn-block" id="btn-confirm-checkin" ${state.checkingIn ? 'disabled' : ''}>
            ${state.checkingIn ? 'Đang ghi nhận xe vào...' : '✓ XÁC NHẬN XE VÀO BÃI'}
          </button>
        </div>
      `
      : '';

    const checkoutBodyContent = state.verifiedTicket
      ? `
        <div class="verify-ticket-box">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
            <span class="badge badge-success">✓ VÉ QR HỢP LỆ</span>
            <span id="qr-countdown-badge" class="badge badge-warning">Đang tính hạn QR...</span>
          </div>
          <div style="margin-top:12px;font-size:12px;color:#93c5fd;text-transform:uppercase;letter-spacing:.06em">
            Biển số ghi nhận lúc vào
          </div>
          <div class="plate-xl">${escapeHtml(getPlateText(state.verifiedTicket))}</div>
          <div class="meta-grid">
            <div>
              <span class="meta-label">Phương tiện</span>
              <strong>${escapeHtml(getVehicleSubtitle(state.verifiedTicket.vehicle))}</strong>
            </div>
            <div>
              <span class="meta-label">Giờ vào bãi</span>
              <strong>${formatDateTime(state.verifiedTicket.checkInAt)}</strong>
            </div>
            <div>
              <span class="meta-label">Thời gian đỗ</span>
              <strong>${formatDurationSince(state.verifiedTicket.checkInAt)}</strong>
            </div>
            <div>
              <span class="meta-label">Mã lượt gửi</span>
              <strong class="mono">${escapeHtml(String(state.verifiedTicket.sessionId || '').slice(0, 8))}</strong>
            </div>
          </div>
        </div>

        <div class="confirm-box">
          <label class="form-label" for="observed-plate-input">
            Bước 2: Đối chiếu biển số quan sát thực tế tại cổng
          </label>
          <div class="gate-input-row" style="margin-bottom:12px">
            <input
              id="observed-plate-input"
              class="input input-lg input-plate"
              style="flex:1"
              placeholder="Nhập biển số nhìn thấy..."
              value="${escapeHtml(state.observedPlate)}"
              autocomplete="off"
            />
            <button type="button" class="btn btn-secondary" id="btn-match-plate" title="Điền nhanh sau khi đối chiếu mắt thường">
              Khớp: ${escapeHtml(getPlateText(state.verifiedTicket))}
            </button>
          </div>
          <div style="display:flex;gap:10px">
            <button type="button" class="btn btn-success btn-lg" style="flex:1" id="btn-confirm-checkout" ${state.checkingOut ? 'disabled' : ''}>
              ${state.checkingOut ? 'Đang xác nhận xe ra...' : '✓ XÁC NHẬN XE RA BÃI'}
            </button>
            <button type="button" class="btn btn-secondary" id="btn-reset-checkout">Làm lại</button>
          </div>
        </div>
      `
      : !state.cameraActive
        ? `<div class="gate-placeholder">
            <strong>Sẵn sàng quét vé QR lấy xe (hạn 60 giây)</strong>
            <span>Đặt con trỏ vào ô nhập nếu dùng <strong>máy quét QR USB</strong>, hoặc bấm nút <strong>📷 Camera</strong> để quét trực tiếp từ màn hình điện thoại cư dân.</span>
          </div>`
        : '';

    const previewActive = state.activeSessions.slice(0, 6);

    container.innerHTML = `
      ${renderGuideCard({
        id: 'web-staff-gate-guide',
        badge: 'Hướng dẫn trực cổng / Demo',
        title: 'Quy trình 3 bước vận hành Cổng Vào & Cổng Ra',
        tourButtonLabel: 'Bắt đầu Tour trên UI',
        tourId: 'staff-gate',
        steps: [
          'Cổng Vào (Cột trái): Gõ ít nhất 2 ký tự biển số xe đã đăng ký → Chọn thẻ xe → Bấm "XÁC NHẬN XE VÀO BÃI".',
          'Cổng Ra (Cột phải): Đặt con trỏ vào ô Mã vé QR để quét bằng máy quét USB (hoặc bấm 📷 Camera / dán mã QR 60s từ app Cư dân).',
          'Đối chiếu biển số thực tế với thẻ màu Navy trên màn hình → Bấm "XÁC NHẬN XE RA BÃI". Mã QR đã dùng sẽ bị chặn replay ngay lập tức.',
        ],
      })}

      <div class="staff-kpi-strip" id="staff-kpi-strip">
        <div class="kpi-tile">
          <div>
            <div class="kpi-tile-label">Xe đang gửi trong bãi</div>
            <div class="kpi-tile-value" style="color:var(--primary)">${state.activeTotal}</div>
          </div>
          <span class="badge badge-info">Trực tiếp</span>
        </div>
        <div class="kpi-tile">
          <div>
            <div class="kpi-tile-label">Tổng lượt đã ghi nhận</div>
            <div class="kpi-tile-value" style="color:var(--navy)">${state.historyMeta.total}</div>
          </div>
          <span class="badge badge-success">Đồng bộ API</span>
        </div>
        <div class="kpi-tile">
          <div>
            <div class="kpi-tile-label">Trạm điều hành cổng</div>
            <div style="font-size:15px;font-weight:700;color:var(--success);margin-top:4px">QR 60s + Đối chiếu biển số</div>
          </div>
          <button type="button" class="btn btn-sm btn-secondary" id="btn-refresh-gate">Làm mới</button>
        </div>
      </div>

      <div class="gate-grid">
        <!-- LEFT PANEL: CHECK-IN -->
        <section class="gate-panel" id="staff-checkin-panel">
          <div class="gate-panel-header checkin">
            <div>
              <h2 class="gate-panel-title">
                1. CHO XE VÀO BÃI (CHECK-IN)
                ${renderInfoTip({
                  title: 'Kiểm soát Check-in & Chống gửi trùng',
                  description:
                    'Chỉ xe đã đăng ký thuộc tài khoản ACTIVE mới được phép check-in. Hệ thống kiểm tra khóa nguyên tử để một xe không thể có 2 phiên đang gửi cùng lúc.',
                  bullets: [
                    'Lưu cứng biển số tại thời điểm vào (licensePlateAtCheckIn) để đối chiếu khi lấy xe.',
                    'Mọi thao tác check-in đều ghi vết nhân viên thực hiện và nhật ký bảo mật.',
                  ],
                })}
              </h2>
              <p class="gate-panel-sub">Gõ biển số xe đã đăng ký → Chọn xe → Xác nhận vào</p>
            </div>
            <span class="badge badge-info">Cổng Vào</span>
          </div>
          <div class="gate-panel-body">
            ${
              state.checkInMessage
                ? `<div class="banner banner-${state.checkInMessage.type}">${escapeHtml(state.checkInMessage.text)}</div>`
                : ''
            }
            <div class="form-group" style="margin-bottom:0">
              <label class="form-label" for="checkin-plate-input">Tìm nhanh theo biển số xe</label>
              <div class="gate-input-row">
                <input
                  id="checkin-plate-input"
                  class="input input-lg input-plate"
                  style="flex:1"
                  placeholder="VD: 59A1-12345"
                  value="${escapeHtml(state.plateQuery)}"
                  autocomplete="off"
                />
                <button type="button" class="btn btn-primary" id="btn-search-plate">Tìm xe</button>
              </div>
            </div>
            ${searchHtml}
            ${selectedHtml}
          </div>
        </section>

        <!-- RIGHT PANEL: QR VERIFY + CHECK-OUT -->
        <section class="gate-panel" id="staff-checkout-panel">
          <div class="gate-panel-header checkout">
            <div>
              <h2 class="gate-panel-title">
                2. QUÉT QR & CHO XE RA (CHECK-OUT)
                ${renderInfoTip({
                  title: 'QR động 60s, Chống Replay & Đối chiếu biển số',
                  description:
                    'Vé QR trên app cư dân chỉ sống 60 giây và chỉ lưu mã băm SHA-256 trong CSDL. Quá trình check-out dùng khóa dòng FOR UPDATE chống quét song song.',
                  bullets: [
                    'Quét mã đã dùng sẽ bị chặn (QR_ALREADY_USED) và bật cảnh báo HIGH trên màn Admin.',
                    'Sai biển số quan sát thực tế sẽ bị từ chối cho xe ra và ghi log CHECK_OUT_PLATE_MISMATCH.',
                    'Giới hạn tốc độ quét 10 lần/phút mỗi tài khoản nhân viên.',
                  ],
                })}
              </h2>
              <p class="gate-panel-sub">Quét bằng máy quét USB / Webcam hoặc dán mã QR → Đối chiếu biển số</p>
            </div>
            <span class="badge badge-success">Cổng Ra</span>
          </div>
          <div class="gate-panel-body">
            ${
              state.checkOutMessage
                ? `<div class="banner banner-${state.checkOutMessage.type}">${escapeHtml(state.checkOutMessage.text)}</div>`
                : ''
            }
            ${
              state.qrError
                ? `<div class="banner banner-error"><strong>Không thể xác minh vé QR:</strong> ${escapeHtml(state.qrError)}</div>`
                : ''
            }

            <form id="qr-verify-form">
              <label class="form-label" for="qr-token-input">Mã vé QR (đặt con trỏ ở đây khi dùng máy quét USB)</label>
              <div class="gate-input-row">
                <input
                  id="qr-token-input"
                  class="input input-lg mono"
                  style="flex:1;font-size:14.5px"
                  placeholder="Quét hoặc dán chuỗi QR..."
                  value="${escapeHtml(state.qrToken)}"
                  autocomplete="off"
                />
                <button type="submit" class="btn btn-primary" id="btn-verify-qr" ${state.verifyingQr ? 'disabled' : ''}>
                  ${state.verifyingQr ? 'Đang kiểm tra...' : 'Kiểm tra'}
                </button>
                <button type="button" class="btn btn-secondary" id="btn-toggle-camera">
                  ${state.cameraActive ? 'Tắt Cam' : '📷 Camera'}
                </button>
              </div>
            </form>

            ${
              state.cameraActive
                ? `
                  <div class="camera-box">
                    <video id="qr-camera-video" autoplay playsinline muted></video>
                    <div class="camera-hint">
                      <span>Đưa mã QR trên điện thoại cư dân vào khung hình</span>
                      <button type="button" class="btn btn-sm btn-danger" id="btn-stop-camera-inline">Đóng</button>
                    </div>
                  </div>
                `
                : ''
            }

            ${checkoutBodyContent}
          </div>
        </section>
      </div>

      <!-- LIVE ACTIVE VEHICLES OVERVIEW ON MAIN GATE SCREEN -->
      <div class="card" id="staff-active-preview">
        <div class="card-title">
          <span>Xe đang gửi trong bãi (${state.activeTotal})</span>
          <button type="button" class="btn btn-sm btn-secondary" id="btn-goto-all-active">Xem toàn bộ danh sách →</button>
        </div>
        ${
          previewActive.length === 0
            ? '<div class="empty-state">Hiện chưa có xe nào đang gửi trong bãi. Hãy tìm biển số ở khung <strong>1. Cho xe vào bãi</strong> để check-in.</div>'
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Biển số</th>
                      <th>Phương tiện</th>
                      <th>Chủ xe</th>
                      <th>Giờ vào</th>
                      <th>Thời lượng</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${previewActive
                      .map(
                        (s) => `
                          <tr>
                            <td><strong class="mono" style="font-size:16.5px;color:var(--navy)">${escapeHtml(getPlateText(s))}</strong></td>
                            <td>${escapeHtml(getVehicleSubtitle(s.vehicle))}</td>
                            <td>${escapeHtml(s.customer?.fullName || s.vehicle?.user?.fullName || '—')}</td>
                            <td>${formatDateTime(s.checkInAt)}</td>
                            <td><strong>${formatDurationSince(s.checkInAt)}</strong></td>
                            <td>${mapParkingStatusBadge(s.status)}</td>
                          </tr>
                        `,
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    `;

    document.getElementById('btn-refresh-gate')?.addEventListener('click', async () => {
      await Promise.all([loadActiveSessions(), loadHistory(1)]);
      render();
      showToast('Đã đồng bộ dữ liệu mới nhất từ Backend.', 'info');
    });

    document.getElementById('btn-goto-all-active')?.addEventListener('click', async () => {
      state.tab = 'active';
      await loadActiveSessions();
      render();
    });

    const plateInput = document.getElementById('checkin-plate-input');
    let debounceId = null;

    const runVehicleSearch = async (query) => {
      const trimmed = query.trim();
      state.plateQuery = query;
      state.checkInMessage = null;
      if (trimmed.length < 2) {
        state.searchResults = [];
        state.selectedVehicle = null;
        renderGateView(container);
        document.getElementById('checkin-plate-input')?.focus();
        return;
      }
      state.searchingVehicles = true;
      try {
        const res = await api.get(`/vehicles/search?plate=${encodeURIComponent(trimmed)}`);
        const list = Array.isArray(res) ? res : res?.data || [];
        state.searchResults = list;
        if (list.length === 1) {
          const single = list[0];
          const norm = (single.licensePlateNormalized || getPlateText(single)).replace(/[^A-Z0-9]/gi, '').toUpperCase();
          if (!activePlateSet.has(norm)) {
            state.selectedVehicle = single;
          }
        }
      } catch (err) {
        showToast(err.message || 'Lỗi tìm kiếm xe.', 'error');
      } finally {
        state.searchingVehicles = false;
        renderGateView(container);
        const inp = document.getElementById('checkin-plate-input');
        if (inp) {
          inp.focus();
          inp.setSelectionRange(inp.value.length, inp.value.length);
        }
      }
    };

    plateInput?.addEventListener('input', (e) => {
      const val = e.target.value;
      state.plateQuery = val;
      clearTimeout(debounceId);
      debounceId = setTimeout(() => void runVehicleSearch(val), 280);
    });

    document.getElementById('btn-search-plate')?.addEventListener('click', () => {
      void runVehicleSearch(plateInput?.value || '');
    });

    container.querySelectorAll('[data-pick-vehicle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.pickVehicle;
        state.selectedVehicle = state.searchResults.find((v) => v.id === id) || null;
        state.checkInMessage = null;
        renderGateView(container);
      });
    });

    document.getElementById('btn-confirm-checkin')?.addEventListener('click', async () => {
      if (!state.selectedVehicle || state.checkingIn) return;
      state.checkingIn = true;
      renderGateView(container);
      try {
        const created = await api.post('/parking/check-in', {
          vehicleId: state.selectedVehicle.id,
        });
        const plate = getPlateText(created) !== '—' ? getPlateText(created) : getPlateText(state.selectedVehicle);
        state.checkInMessage = {
          type: 'success',
          text: `✓ Đã cho xe ${plate} vào bãi lúc ${formatDateTime(created.checkInAt || new Date().toISOString())}.`,
        };
        state.selectedVehicle = null;
        state.plateQuery = '';
        state.searchResults = [];
        await Promise.all([loadActiveSessions(), loadHistory(1)]);
        showToast(`Xe ${plate} đã vào bãi!`, 'success');
        render();
      } catch (err) {
        state.checkInMessage = { type: 'error', text: err.message || 'Không thể xác nhận xe vào.' };
        showToast(err.message || 'Check-in thất bại.', 'error');
      } finally {
        state.checkingIn = false;
        if (state.tab === 'gate') renderGateView(container);
      }
    });

    // Wire Check-out events
    const verifyToken = async (rawToken) => {
      const token = (rawToken || '').trim();
      state.qrToken = token;
      state.qrError = null;
      state.checkOutMessage = null;
      if (token.length < 16) {
        state.qrError = 'Mã QR quá ngắn hoặc không đúng định dạng.';
        renderGateView(container);
        return;
      }
      state.verifyingQr = true;
      renderGateView(container);
      try {
        const verified = await api.post('/qr/verify-exit', { qrToken: token });
        state.verifiedTicket = verified;
        state.observedPlate = '';
        stopCamera();
      } catch (err) {
        state.verifiedTicket = null;
        state.qrError = err.message || 'Mã QR không hợp lệ hoặc đã hết hạn.';
      } finally {
        state.verifyingQr = false;
        renderGateView(container);
      }
    };

    document.getElementById('qr-verify-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('qr-token-input')?.value || '';
      void verifyToken(val);
    });

    document.getElementById('btn-toggle-camera')?.addEventListener('click', () => {
      if (state.cameraActive) {
        stopCamera();
        renderGateView(container);
      } else {
        void startCameraScanner(container, verifyToken);
      }
    });

    document.getElementById('btn-stop-camera-inline')?.addEventListener('click', () => {
      stopCamera();
      renderGateView(container);
    });

    document.getElementById('observed-plate-input')?.addEventListener('input', (e) => {
      state.observedPlate = e.target.value;
    });

    document.getElementById('btn-match-plate')?.addEventListener('click', () => {
      if (!state.verifiedTicket) return;
      state.observedPlate = getPlateText(state.verifiedTicket);
      const inp = document.getElementById('observed-plate-input');
      if (inp) inp.value = state.observedPlate;
    });

    document.getElementById('btn-reset-checkout')?.addEventListener('click', () => {
      state.verifiedTicket = null;
      state.qrToken = '';
      state.observedPlate = '';
      state.qrError = null;
      state.checkOutMessage = null;
      renderGateView(container);
    });

    document.getElementById('btn-confirm-checkout')?.addEventListener('click', async () => {
      if (!state.verifiedTicket || state.checkingOut) return;
      const plate = (document.getElementById('observed-plate-input')?.value || state.observedPlate).trim();
      if (plate.length < 4) {
        showToast('Vui lòng nhập hoặc xác nhận biển số quan sát thực tế trước khi cho xe ra.', 'error');
        return;
      }
      state.checkingOut = true;
      renderGateView(container);
      try {
        const done = await api.post('/parking/check-out', {
          qrToken: state.qrToken,
          observedLicensePlate: plate,
        });
        const finalPlate = getPlateText(done) !== '—' ? getPlateText(done) : plate;
        state.checkOutMessage = {
          type: 'success',
          text: `✓ Đã xác nhận xe ${finalPlate} RA BÃI thành công lúc ${formatDateTime(done.checkOutAt || new Date().toISOString())}.`,
        };
        state.verifiedTicket = null;
        state.qrToken = '';
        state.observedPlate = '';
        state.qrError = null;
        await Promise.all([loadActiveSessions(), loadHistory(1)]);
        showToast(`Xe ${finalPlate} đã ra bãi!`, 'success');
        render();
      } catch (err) {
        state.qrError = err.message || 'Không thể xác nhận xe ra.';
        showToast(err.message || 'Check-out thất bại.', 'error');
      } finally {
        state.checkingOut = false;
        if (state.tab === 'gate') renderGateView(container);
      }
    });

    if (state.verifiedTicket?.qrExpiresAt) {
      const updateTimer = () => {
        const badge = document.getElementById('qr-countdown-badge');
        if (!badge) return;
        const secLeft = Math.ceil((new Date(state.verifiedTicket.qrExpiresAt).getTime() - Date.now()) / 1000);
        if (secLeft <= 0) {
          badge.className = 'badge badge-danger';
          badge.textContent = 'Mã QR đã hết hạn — Yêu cầu cư dân làm mới';
          stopCountdown();
        } else {
          badge.className = secLeft <= 15 ? 'badge badge-danger' : 'badge badge-warning';
          badge.textContent = `Hạn QR còn ${secLeft} giây`;
        }
      };
      updateTimer();
      state.countdownTimer = setInterval(updateTimer, 1000);
    }

    if (state.cameraActive && state.cameraStream) {
      const video = document.getElementById('qr-camera-video');
      if (video) video.srcObject = state.cameraStream;
    }

    bindGuideInteractions(container, {
      tours: {
        'staff-gate': getStaffGateTourSteps(),
      },
    });
  }

  async function startCameraScanner(container, onDetected) {
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast('Trình duyệt không hỗ trợ truy cập Camera. Vui lòng dùng máy quét USB hoặc dán mã QR.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      state.cameraStream = stream;
      state.cameraActive = true;
      renderGateView(container);

      const video = document.getElementById('qr-camera-video');
      if (video) {
        video.srcObject = stream;
        await video.play();
      }

      if ('BarcodeDetector' in window) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        state.cameraTimer = setInterval(async () => {
          if (!video || video.readyState < 2 || state.verifyingQr) return;
          try {
            const barcodes = await detector.detect(video);
            if (barcodes.length > 0 && barcodes[0].rawValue) {
              const raw = barcodes[0].rawValue.trim();
              stopCamera();
              await onDetected(raw);
            }
          } catch {
            // ignore transient frame errors
          }
        }, 450);
      } else {
        showToast('Camera đã bật. Trình duyệt này không hỗ trợ tự giải mã QR (khuyên dùng Chrome/Edge hoặc máy quét USB).', 'info');
      }
    } catch (err) {
      showToast(`Không thể mở Camera: ${err.message}`, 'error');
    }
  }

  function renderActiveView(container) {
    const q = state.activeSearch.trim().toLowerCase();
    const filtered = state.activeSessions.filter((s) => {
      if (!q) return true;
      const plate = getPlateText(s).toLowerCase();
      const owner = (s.customer?.fullName || s.vehicle?.user?.fullName || '').toLowerCase();
      return plate.includes(q) || owner.includes(q);
    });

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Xe đang gửi trong bãi (${filtered.length})</h1>
          <p class="page-sub">Danh sách trực tiếp các phương tiện đang có mặt trong bãi</p>
        </div>
        <button type="button" class="btn btn-secondary" id="btn-reload-active">Làm mới</button>
      </div>

      <div class="card">
        <div class="filter-bar">
          <input id="active-filter-input" class="input" placeholder="Lọc nhanh theo biển số hoặc chủ xe..." value="${escapeHtml(state.activeSearch)}" />
        </div>
        ${
          filtered.length === 0
            ? '<div class="empty-state">Hiện không có xe nào khớp bộ lọc trong bãi.</div>'
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Biển số</th>
                      <th>Phương tiện</th>
                      <th>Chủ xe</th>
                      <th>Giờ vào</th>
                      <th>Thời gian đỗ</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filtered
                      .map(
                        (s) => `
                          <tr>
                            <td><span class="plate-lg" style="font-size:18px">${escapeHtml(getPlateText(s))}</span></td>
                            <td>${escapeHtml(getVehicleSubtitle(s.vehicle))}</td>
                            <td>${escapeHtml(s.customer?.fullName || s.vehicle?.user?.fullName || '—')}</td>
                            <td>${formatDateTime(s.checkInAt)}</td>
                            <td><strong>${formatDurationSince(s.checkInAt)}</strong></td>
                            <td>${mapParkingStatusBadge(s.status)}</td>
                          </tr>
                        `,
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    `;

    document.getElementById('active-filter-input')?.addEventListener('input', (e) => {
      state.activeSearch = e.target.value;
      renderActiveView(container);
      const inp = document.getElementById('active-filter-input');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    document.getElementById('btn-reload-active')?.addEventListener('click', async () => {
      await loadActiveSessions();
      render();
    });
  }

  function renderHistoryView(container) {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Lịch sử vào / ra bãi</h1>
          <p class="page-sub">Tra cứu toàn bộ lượt check-in và check-out đã thực hiện</p>
        </div>
      </div>

      <div class="card">
        <div class="filter-bar">
          <input id="history-plate-input" class="input input-plate" placeholder="Tìm theo biển số..." value="${escapeHtml(state.historySearch)}" />
          <select id="history-status-select" class="select">
            <option value="" ${state.historyStatus === '' ? 'selected' : ''}>Tất cả trạng thái</option>
            <option value="PARKING" ${state.historyStatus === 'PARKING' ? 'selected' : ''}>Đang trong bãi</option>
            <option value="CHECKED_OUT" ${state.historyStatus === 'CHECKED_OUT' ? 'selected' : ''}>Đã lấy xe</option>
          </select>
          <button type="button" class="btn btn-primary" id="btn-filter-history">Lọc</button>
        </div>

        ${
          state.historySessions.length === 0
            ? '<div class="empty-state">Chưa có lượt gửi xe nào khớp bộ lọc.</div>'
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Biển số</th>
                      <th>Phương tiện</th>
                      <th>Chủ xe</th>
                      <th>Giờ vào</th>
                      <th>Giờ ra</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.historySessions
                      .map(
                        (s) => `
                          <tr>
                            <td><strong class="mono" style="font-size:16px">${escapeHtml(getPlateText(s))}</strong></td>
                            <td>${escapeHtml(getVehicleSubtitle(s.vehicle))}</td>
                            <td>${escapeHtml(s.customer?.fullName || s.vehicle?.user?.fullName || '—')}</td>
                            <td>${formatDateTime(s.checkInAt)}</td>
                            <td>${formatDateTime(s.checkOutAt)}</td>
                            <td>${mapParkingStatusBadge(s.status)}</td>
                          </tr>
                        `,
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
              <div class="pagination">
                <span>Trang ${state.historyMeta.page} / ${state.historyMeta.totalPages} (Tổng ${state.historyMeta.total} lượt)</span>
                <div class="actions-cell">
                  <button type="button" class="btn btn-sm btn-secondary" id="hist-prev" ${state.historyMeta.page <= 1 ? 'disabled' : ''}>Trước</button>
                  <button type="button" class="btn btn-sm btn-secondary" id="hist-next" ${state.historyMeta.page >= state.historyMeta.totalPages ? 'disabled' : ''}>Sau</button>
                </div>
              </div>`
        }
      </div>
    `;

    document.getElementById('btn-filter-history')?.addEventListener('click', async () => {
      state.historySearch = document.getElementById('history-plate-input')?.value || '';
      state.historyStatus = document.getElementById('history-status-select')?.value || '';
      await loadHistory(1);
      renderHistoryView(container);
    });

    document.getElementById('hist-prev')?.addEventListener('click', async () => {
      await loadHistory(Math.max(1, state.historyMeta.page - 1));
      renderHistoryView(container);
    });

    document.getElementById('hist-next')?.addEventListener('click', async () => {
      await loadHistory(Math.min(state.historyMeta.totalPages, state.historyMeta.page + 1));
      renderHistoryView(container);
    });
  }

  // Initial load of both active & history summary
  void (async () => {
    await Promise.all([loadActiveSessions(), loadHistory(1)]);
    render();
  })();
}
