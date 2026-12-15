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
  mapAlertStatusBadge,
  mapParkingStatusBadge,
  mapRoleLabel,
  mapSeverityBadge,
  openModal,
  showToast,
} from './utils.js';

const TAB_STORAGE_KEY = 'securepark_web_active_tab';

export function mountAdminApp(root, { user, onLogout }) {
  const savedTab = sessionStorage.getItem(TAB_STORAGE_KEY);
  const allowedTabs = ['dashboard', 'alerts', 'logs', 'users', 'vehicles', 'parking', 'settings'];
  const state = {
    tab: allowedTabs.includes(savedTab) ? savedTab : 'dashboard',
    dashboard: null,
    posture: null,
    rlsStatus: null,

    alerts: [],
    alertsMeta: { page: 1, totalPages: 1, total: 0 },
    alertStatusFilter: '',

    logs: [],
    logsMeta: { page: 1, totalPages: 1, total: 0 },
    logSeverityFilter: '',

    users: [],
    usersMeta: { page: 1, totalPages: 1, total: 0 },
    userSearch: '',
    userRoleFilter: '',

    vehicles: [],
    vehiclesMeta: { page: 1, totalPages: 1, total: 0 },
    vehicleSearch: '',

    parking: [],
    parkingMeta: { page: 1, totalPages: 1, total: 0 },
  };

  async function loadDashboard() {
    const [dash, posture, rls] = await Promise.all([
      api.get('/security/dashboard?days=7').catch(() => null),
      api.get('/security/posture').catch(() => null),
      api.get('/security/rls-status').catch(() => null),
    ]);
    state.dashboard = dash;
    state.posture = posture;
    state.rlsStatus = rls;
  }

  async function loadAlerts(page = 1) {
    const params = new URLSearchParams({ page: String(page), limit: '15' });
    if (state.alertStatusFilter) params.set('status', state.alertStatusFilter);
    const res = await api.get(`/security/alerts?${params.toString()}`);
    state.alerts = res.data || [];
    state.alertsMeta = res.meta || { page: 1, totalPages: 1, total: state.alerts.length };
  }

  async function loadLogs(page = 1) {
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (state.logSeverityFilter) params.set('severity', state.logSeverityFilter);
    const res = await api.get(`/security/logs?${params.toString()}`);
    state.logs = res.data || [];
    state.logsMeta = res.meta || { page: 1, totalPages: 1, total: state.logs.length };
  }

  async function loadUsers(page = 1) {
    const params = new URLSearchParams({ page: String(page), limit: '15' });
    if (state.userSearch.trim()) params.set('search', state.userSearch.trim());
    if (state.userRoleFilter) params.set('role', state.userRoleFilter);
    const res = await api.get(`/users?${params.toString()}`);
    state.users = res.data || [];
    state.usersMeta = res.meta || { page: 1, totalPages: 1, total: state.users.length };
  }

  async function loadVehicles(page = 1) {
    const params = new URLSearchParams({ page: String(page), limit: '15' });
    if (state.vehicleSearch.trim()) params.set('search', state.vehicleSearch.trim());
    const res = await api.get(`/vehicles?${params.toString()}`);
    state.vehicles = res.data || [];
    state.vehiclesMeta = res.meta || { page: 1, totalPages: 1, total: state.vehicles.length };
  }

  async function loadParking(page = 1) {
    const res = await api.get(`/parking/active?page=${page}&limit=20`);
    state.parking = res.data || [];
    state.parkingMeta = res.meta || { page: 1, totalPages: 1, total: state.parking.length };
  }

  async function switchTab(tab) {
    state.tab = tab;
    sessionStorage.setItem(TAB_STORAGE_KEY, tab);
    render();
    try {
      if (tab === 'dashboard') await loadDashboard();
      else if (tab === 'alerts') await loadAlerts(1);
      else if (tab === 'logs') await loadLogs(1);
      else if (tab === 'users') await loadUsers(1);
      else if (tab === 'vehicles') await loadVehicles(1);
      else if (tab === 'parking') await loadParking(1);
    } catch (err) {
      showToast(err.message || 'Không thể tải dữ liệu.', 'error');
    }
    render();
  }

  function render() {
    const openAlerts = state.dashboard?.summary?.openAlerts ?? 0;

    root.innerHTML = `
      <div class="admin-shell">
        <aside class="admin-sidebar" id="admin-sidebar">
          <div class="sidebar-brand">
            <div class="brand-mark">
              <div class="brand-badge">SP</div>
              <div>
                <div>SecurePark</div>
                <div style="font-size:11.5px;color:#93c5fd;font-weight:600">Quản trị hệ thống</div>
              </div>
            </div>
          </div>

          <div class="sidebar-section">Giám sát & Bảo mật</div>
          <button type="button" class="sidebar-link ${state.tab === 'dashboard' ? 'active' : ''}" data-tab="dashboard">
            <span>Tổng quan bảo mật</span>
          </button>
          <button type="button" class="sidebar-link ${state.tab === 'alerts' ? 'active' : ''}" data-tab="alerts">
            <span>Cảnh báo bảo mật</span>
            ${openAlerts > 0 ? `<span class="badge badge-danger">${openAlerts}</span>` : ''}
          </button>
          <button type="button" class="sidebar-link ${state.tab === 'logs' ? 'active' : ''}" data-tab="logs">
            <span>Nhật ký hệ thống</span>
          </button>

          <div class="sidebar-section">Vận hành & Quản lý</div>
          <button type="button" class="sidebar-link ${state.tab === 'users' ? 'active' : ''}" data-tab="users">
            <span>Tài khoản & Nhân viên</span>
          </button>
          <button type="button" class="sidebar-link ${state.tab === 'vehicles' ? 'active' : ''}" data-tab="vehicles">
            <span>Danh sách xe</span>
          </button>
          <button type="button" class="sidebar-link ${state.tab === 'parking' ? 'active' : ''}" data-tab="parking">
            <span>Xe đang trong bãi</span>
          </button>

          <div class="sidebar-section">Cá nhân</div>
          <button type="button" class="sidebar-link ${state.tab === 'settings' ? 'active' : ''}" data-tab="settings">
            <span>Cài đặt & 2FA</span>
          </button>

          <div class="sidebar-footer">
            <button type="button" class="btn btn-sm btn-primary btn-block" id="admin-tour-btn" style="margin-bottom:12px">
              🎯 Tour hướng dẫn UI
            </button>
            <div style="font-size:13px;font-weight:700;color:#fff">${escapeHtml(user.fullName)}</div>
            <div style="font-size:12px;color:#94a3b8;margin-bottom:10px">${escapeHtml(user.email)}</div>
            <button type="button" class="btn btn-sm btn-danger btn-block" id="admin-logout-btn">Đăng xuất</button>
          </div>
        </aside>

        <main class="admin-content" id="admin-main-slot"></main>
      </div>
    `;

    root.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopInteractiveTour();
        void switchTab(btn.dataset.tab);
      });
    });
    document.getElementById('admin-tour-btn')?.addEventListener('click', async () => {
      if (state.tab !== 'dashboard') {
        await switchTab('dashboard');
      }
      startInteractiveTour(getAdminTourSteps());
    });
    document.getElementById('admin-logout-btn')?.addEventListener('click', () => {
      stopInteractiveTour();
      onLogout();
    });

    const slot = document.getElementById('admin-main-slot');
    if (state.tab === 'dashboard') renderDashboard(slot);
    else if (state.tab === 'alerts') renderAlerts(slot);
    else if (state.tab === 'logs') renderLogs(slot);
    else if (state.tab === 'users') renderUsers(slot);
    else if (state.tab === 'vehicles') renderVehicles(slot);
    else if (state.tab === 'parking') renderParking(slot);
    else renderSettingsView(slot, { user, onLogout });
  }

  function getAdminTourSteps() {
    return [
      {
        selector: '#admin-kpi-grid',
        title: '1. Thẻ chỉ số an ninh & vận hành (7 ngày)',
        description:
          'Tổng hợp nhanh xe đang gửi, cảnh báo đang mở, số lần đăng nhập thất bại, lỗi quét QR / Replay và vi phạm Rate Limit.',
      },
      {
        selector: '#admin-posture-card',
        title: '2. 4 lớp hạ tầng bảo mật Enterprise',
        description:
          'Hiển thị trực tiếp trạng thái PostgreSQL RLS (NOBYPASSRLS), mã hóa AES-256-GCM + AAD, Rate Limit Redis/RAM và Server-Side Device Attestation.',
        tip: 'Bấm các nút "?" trên từng ô để xem giải thích kỹ thuật chi tiết khi trình bày đồ án.',
      },
      {
        selector: '#admin-action-bar',
        title: '3. Thao tác bảo trì bảo mật 1-click',
        description:
          'Cho phép dọn dẹp token/phiên hết hạn (POST /security/cleanup) và xoay vòng khóa AES-256-GCM không gián đoạn (POST /security/rotate-encryption-key).',
      },
      {
        selector: '#admin-sidebar',
        title: '4. Menu giám sát & quản lý phân quyền',
        description:
          'Chuyển nhanh tới Cảnh báo bảo mật (Tiếp nhận/Đóng), Nhật ký hệ thống, Quản lý Tài khoản & Nhân viên (Tạo STAFF, Khóa, Đặt lại mật khẩu tại quầy) và Cài đặt 2FA.',
      },
    ];
  }

  function renderDashboard(slot) {
    const s = state.dashboard?.summary;
    const daily = state.dashboard?.dailyEvents || [];
    const maxDaily = Math.max(1, ...daily.map((d) => d.total || 0));

    slot.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Tổng quan bảo mật & Vận hành</h1>
          <p class="page-sub">Số liệu trực tiếp 7 ngày gần nhất và trạng thái các lớp phòng thủ</p>
        </div>
        <div class="actions-cell" id="admin-action-bar">
          <button type="button" class="btn btn-secondary" id="btn-run-cleanup">Dọn token hết hạn</button>
          <button type="button" class="btn btn-secondary" id="btn-rotate-aes">Xoay vòng khóa AES</button>
          <button type="button" class="btn btn-primary" id="btn-reload-dash">Làm mới</button>
        </div>
      </div>

      ${renderGuideCard({
        id: 'web-admin-dashboard-guide',
        badge: 'Hướng dẫn chấm demo',
        title: 'Kiểm tra nhanh 8 lớp bảo mật trên Cổng Quản trị',
        tourButtonLabel: 'Bắt đầu Tour trên UI',
        tourId: 'admin-dashboard',
        steps: [
          'Xem thẻ "Trạng thái hạ tầng bảo mật" bên dưới (PostgreSQL RLS, AES-256-GCM, Rate Limit Redis/RAM, Device Attestation). Bấm nút "?" cạnh từng mục để xem chi tiết cơ chế.',
          'Thử bấm "Dọn token hết hạn" hoặc "Xoay vòng khóa AES" để kiểm tra thao tác bảo trì bảo mật không gián đoạn.',
          'Chuyển sang tab "Cảnh báo bảo mật" & "Nhật ký hệ thống" để xem vết tấn công (sai mật khẩu, quét QR replay, sai biển số) và tab "Tài khoản & Nhân viên" để tạo nhân viên hoặc đặt lại mật khẩu tại quầy.',
        ],
      })}

      ${
        !s
          ? '<div class="card"><div class="empty-state">Đang tải số liệu tổng quan...</div></div>'
          : `
            <div class="kpi-grid" id="admin-kpi-grid">
              <div class="kpi-tile">
                <div>
                  <div class="kpi-tile-label">Xe đang trong bãi</div>
                  <div class="kpi-tile-value" style="color:var(--primary)">${s.activeParkingSessions}</div>
                </div>
              </div>
              <div class="kpi-tile">
                <div>
                  <div class="kpi-tile-label">Cảnh báo đang mở</div>
                  <div class="kpi-tile-value" style="color:${s.openAlerts > 0 ? 'var(--danger)' : 'var(--success)'}">${s.openAlerts}</div>
                </div>
              </div>
              <div class="kpi-tile">
                <div>
                  <div class="kpi-tile-label">Đăng nhập thất bại (7 ngày)</div>
                  <div class="kpi-tile-value">${s.loginFailedCount}</div>
                </div>
              </div>
              <div class="kpi-tile">
                <div>
                  <div class="kpi-tile-label">Lỗi QR / Replay</div>
                  <div class="kpi-tile-value">${s.invalidQrCount + s.qrReplayCount}</div>
                </div>
              </div>
              <div class="kpi-tile">
                <div>
                  <div class="kpi-tile-label">Vi phạm Rate Limit</div>
                  <div class="kpi-tile-value">${s.rateLimitHitCount}</div>
                </div>
              </div>
            </div>

            <div class="card" id="admin-posture-card">
              <h3 class="card-title">Trạng thái hạ tầng bảo mật (Enterprise Posture)</h3>
              <div class="posture-grid">
                <div class="posture-item">
                  <h4>
                    PostgreSQL RLS
                    ${renderInfoTip({
                      title: 'Row-Level Security (RLS) tầng CSDL',
                      description:
                        'Cô lập dữ liệu đa người dùng ngay trong PostgreSQL thông qua role không có quyền bỏ qua RLS (securepark_app - NOBYPASSRLS).',
                      bullets: [
                        'Mọi truy vấn theo người dùng đều gắn transaction-local app.current_user_id và app.current_user_role.',
                        'Chống IDOR ngay cả khi tầng ứng dụng có lỗi lọc WHERE.',
                      ],
                    })}
                  </h4>
                  ${
                    state.rlsStatus?.active
                      ? '<span class="badge badge-success">Đang bật (NOBYPASSRLS)</span>'
                      : '<span class="badge badge-warning">Chưa kích hoạt đủ</span>'
                  }
                  <p>Số policy: ${state.rlsStatus?.policies?.length ?? 0} · Bảng bảo vệ: ${state.rlsStatus?.tables?.length ?? 0}</p>
                </div>
                <div class="posture-item">
                  <h4>
                    Mã hóa AES-256-GCM
                    ${renderInfoTip({
                      title: 'Mã hóa trường nhạy cảm AES-256-GCM + AAD',
                      description:
                        'Số điện thoại và khóa bí mật 2FA TOTP được mã hóa có xác thực (AEAD) kèm AAD gắn với userId, hỗ trợ xoay vòng khóa Key-Ring không gián đoạn.',
                      bullets: [
                        'Nếu copy ciphertext của người A sang dòng người B trong DB, giải mã sẽ thất bại do sai AAD.',
                        'Bản Production tự động chặn khởi động nếu còn dùng khóa mẫu yếu.',
                      ],
                    })}
                  </h4>
                  ${
                    state.posture?.encryption?.isProductionSafe
                      ? '<span class="badge badge-success">Khóa chuẩn CSPRNG</span>'
                      : '<span class="badge badge-warning">Đang dùng khóa mẫu Dev</span>'
                  }
                  <p>Active Key: <strong class="mono">${escapeHtml(state.posture?.encryption?.activeKeyId || '—')}</strong> (${escapeHtml(state.posture?.encryption?.provider || 'ENV_KEYRING')})</p>
                </div>
                <div class="posture-item">
                  <h4>
                    Rate Limit Backend
                    ${renderInfoTip({
                      title: 'Giới hạn tần suất phân tán (Redis + Fallback RAM)',
                      description:
                        'Chống brute-force đăng nhập, spam đăng ký và dò mã QR bằng RedisThrottlerStorage, tự động dự phòng về RAM nếu Redis tạm gián đoạn.',
                      bullets: [
                        'Kết hợp khóa tài khoản lũy tiến (5p → 15p → 30p) khi nhập sai mật khẩu nhiều lần.',
                      ],
                    })}
                  </h4>
                  <span class="badge ${state.posture?.rateLimiting?.backend === 'redis' ? 'badge-success' : 'badge-info'}">
                    ${state.posture?.rateLimiting?.backend === 'redis' ? 'Redis Phân tán' : 'In-Memory RAM'}
                  </span>
                  <p>Redis URL: ${state.posture?.rateLimiting?.redisConfigured ? 'Đã cấu hình' : 'Chưa bật (dùng RAM cục bộ)'}</p>
                </div>
                <div class="posture-item">
                  <h4>
                    Device Attestation
                    ${renderInfoTip({
                      title: 'Xác minh toàn vẹn thiết bị từ Server',
                      description:
                        'Giao thức Challenge-Response dùng nonce 256-bit một lần, sẵn sàng cho Google Play Integrity (Android) và Apple App Attest (iOS).',
                      bullets: [
                        'Phát hiện môi trường giả lập, test-keys ROM hoặc dấu hiệu root/can thiệp và ghi SecurityLog.',
                      ],
                    })}
                  </h4>
                  <span class="badge badge-info">${escapeHtml((state.posture?.attestation?.mode || 'advisory').toUpperCase())}</span>
                  <p>Hỗ trợ Play Integrity / App Attest Challenge-Response</p>
                </div>
              </div>
            </div>

            <div class="card">
              <h3 class="card-title">Sự kiện bảo mật theo ngày (7 ngày)</h3>
              <div class="chart-bars">
                ${daily
                  .map((d) => {
                    const h = Math.max(6, Math.round(((d.total || 0) / maxDaily) * 110));
                    const shortDay = String(d.date || '').slice(5);
                    return `
                      <div class="chart-col">
                        <span class="chart-val">${d.total || 0}</span>
                        <div class="chart-bar" style="height:${h}px"></div>
                        <span class="chart-lbl">${escapeHtml(shortDay)}</span>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </div>
          `
      }
    `;

    document.getElementById('btn-reload-dash')?.addEventListener('click', () => void switchTab('dashboard'));

    document.getElementById('btn-run-cleanup')?.addEventListener('click', async () => {
      try {
        const res = await api.post('/security/cleanup', {});
        showToast(
          `Đã dọn dẹp: ${res.deletedQrTokens ?? 0} QR, ${res.deletedRefreshTokens ?? 0} refresh token, ${res.deletedMfaChallenges ?? 0} MFA challenge.`,
          'success',
        );
      } catch (err) {
        showToast(err.message || 'Không thể chạy dọn dẹp.', 'error');
      }
    });

    document.getElementById('btn-rotate-aes')?.addEventListener('click', async () => {
      try {
        const res = await api.post('/security/rotate-encryption-key', {});
        showToast(
          `Xoay vòng sang khóa ${res.activeKeyId}: đã mã hóa lại ${res.rotatedPhones} SĐT và ${res.rotatedTotpSecrets} TOTP.`,
          'success',
        );
      } catch (err) {
        showToast(err.message || 'Không thể xoay vòng khóa.', 'error');
      }
    });

    bindGuideInteractions(slot, {
      tours: {
        'admin-dashboard': getAdminTourSteps(),
      },
    });
  }

  function renderAlerts(slot) {
    slot.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Cảnh báo bảo mật</h1>
          <p class="page-sub">Theo dõi và xử lý các cảnh báo bất thường từ Alert Engine</p>
        </div>
      </div>

      <div class="card">
        <div class="filter-bar">
          <select id="alert-status-select" class="select">
            <option value="" ${state.alertStatusFilter === '' ? 'selected' : ''}>Tất cả trạng thái</option>
            <option value="OPEN" ${state.alertStatusFilter === 'OPEN' ? 'selected' : ''}>Đang mở</option>
            <option value="ACKNOWLEDGED" ${state.alertStatusFilter === 'ACKNOWLEDGED' ? 'selected' : ''}>Đã tiếp nhận</option>
            <option value="RESOLVED" ${state.alertStatusFilter === 'RESOLVED' ? 'selected' : ''}>Đã xử lý</option>
          </select>
          <button type="button" class="btn btn-primary" id="btn-filter-alerts">Lọc</button>
        </div>

        ${
          state.alerts.length === 0
            ? '<div class="empty-state">Không có cảnh báo bảo mật nào khớp bộ lọc.</div>'
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Loại cảnh báo</th>
                      <th>Mức độ</th>
                      <th>Số lần</th>
                      <th>Gần nhất</th>
                      <th>Trạng thái</th>
                      <th>Xử lý</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.alerts
                      .map(
                        (a) => `
                          <tr>
                            <td>
                              <strong>${escapeHtml(a.title || a.alertType)}</strong>
                              <div style="font-size:12.5px;color:var(--text-muted)">${escapeHtml(a.summary || '')}</div>
                            </td>
                            <td>${mapSeverityBadge(a.severity)}</td>
                            <td><strong>${a.eventCount ?? 1}</strong></td>
                            <td>${formatDateTime(a.lastSeenAt || a.createdAt)}</td>
                            <td>${mapAlertStatusBadge(a.status)}</td>
                            <td class="actions-cell">
                              ${
                                a.status === 'OPEN'
                                  ? `<button type="button" class="btn btn-sm btn-secondary" data-alert-ack="${escapeHtml(a.id)}">Tiếp nhận</button>`
                                  : ''
                              }
                              ${
                                a.status !== 'RESOLVED'
                                  ? `<button type="button" class="btn btn-sm btn-success" data-alert-resolve="${escapeHtml(a.id)}">Đã xử lý</button>`
                                  : '<span style="color:var(--text-light);font-size:12.5px">Hoàn tất</span>'
                              }
                            </td>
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

    document.getElementById('btn-filter-alerts')?.addEventListener('click', async () => {
      state.alertStatusFilter = document.getElementById('alert-status-select')?.value || '';
      await loadAlerts(1);
      renderAlerts(slot);
    });

    slot.querySelectorAll('[data-alert-ack]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.patch(`/security/alerts/${btn.dataset.alertAck}/status`, {
            status: 'ACKNOWLEDGED',
            resolutionNote: 'Admin đã tiếp nhận trên Web Console',
          });
          showToast('Đã chuyển cảnh báo sang Đã tiếp nhận.', 'success');
          await loadAlerts(state.alertsMeta.page);
          await loadDashboard();
          render();
        } catch (err) {
          showToast(err.message || 'Lỗi cập nhật cảnh báo.', 'error');
        }
      });
    });

    slot.querySelectorAll('[data-alert-resolve]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.patch(`/security/alerts/${btn.dataset.alertResolve}/status`, {
            status: 'RESOLVED',
            resolutionNote: 'Admin đã xác minh và đóng cảnh báo trên Web Console',
          });
          showToast('Đã đóng cảnh báo.', 'success');
          await loadAlerts(state.alertsMeta.page);
          await loadDashboard();
          render();
        } catch (err) {
          showToast(err.message || 'Lỗi cập nhật cảnh báo.', 'error');
        }
      });
    });
  }

  function renderLogs(slot) {
    slot.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Nhật ký bảo mật (Audit Logs)</h1>
          <p class="page-sub">Ghi vết toàn bộ sự kiện đăng nhập, quét QR, phân quyền và thay đổi bảo mật</p>
        </div>
      </div>

      <div class="card">
        <div class="filter-bar">
          <select id="log-severity-select" class="select">
            <option value="" ${state.logSeverityFilter === '' ? 'selected' : ''}>Tất cả mức độ</option>
            <option value="INFO" ${state.logSeverityFilter === 'INFO' ? 'selected' : ''}>INFO</option>
            <option value="WARNING" ${state.logSeverityFilter === 'WARNING' ? 'selected' : ''}>WARNING</option>
            <option value="HIGH" ${state.logSeverityFilter === 'HIGH' ? 'selected' : ''}>HIGH</option>
            <option value="CRITICAL" ${state.logSeverityFilter === 'CRITICAL' ? 'selected' : ''}>CRITICAL</option>
          </select>
          <button type="button" class="btn btn-primary" id="btn-filter-logs">Lọc</button>
        </div>

        ${
          state.logs.length === 0
            ? '<div class="empty-state">Chưa có bản ghi nhật ký nào.</div>'
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Thời gian</th>
                      <th>Sự kiện</th>
                      <th>Mức độ</th>
                      <th>Mô tả</th>
                      <th>IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.logs
                      .map(
                        (l) => `
                          <tr>
                            <td style="white-space:nowrap">${formatDateTime(l.createdAt)}</td>
                            <td><strong class="mono" style="font-size:12.5px">${escapeHtml(l.eventType)}</strong></td>
                            <td>${mapSeverityBadge(l.severity)}</td>
                            <td>${escapeHtml(l.description || '—')}</td>
                            <td class="mono">${escapeHtml(l.ipAddress || '—')}</td>
                          </tr>
                        `,
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
              <div class="pagination">
                <span>Trang ${state.logsMeta.page} / ${state.logsMeta.totalPages} (Tổng ${state.logsMeta.total})</span>
                <div class="actions-cell">
                  <button type="button" class="btn btn-sm btn-secondary" id="logs-prev" ${state.logsMeta.page <= 1 ? 'disabled' : ''}>Trước</button>
                  <button type="button" class="btn btn-sm btn-secondary" id="logs-next" ${state.logsMeta.page >= state.logsMeta.totalPages ? 'disabled' : ''}>Sau</button>
                </div>
              </div>`
        }
      </div>
    `;

    document.getElementById('btn-filter-logs')?.addEventListener('click', async () => {
      state.logSeverityFilter = document.getElementById('log-severity-select')?.value || '';
      await loadLogs(1);
      renderLogs(slot);
    });
    document.getElementById('logs-prev')?.addEventListener('click', async () => {
      await loadLogs(Math.max(1, state.logsMeta.page - 1));
      renderLogs(slot);
    });
    document.getElementById('logs-next')?.addEventListener('click', async () => {
      await loadLogs(Math.min(state.logsMeta.totalPages, state.logsMeta.page + 1));
      renderLogs(slot);
    });
  }

  function renderUsers(slot) {
    slot.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Quản lý Tài khoản & Nhân viên</h1>
          <p class="page-sub">Tạo tài khoản nhân viên cổng, khóa/mở khóa, đặt lại mật khẩu tại quầy và thu hồi phiên</p>
        </div>
        <button type="button" class="btn btn-primary" id="btn-open-create-staff">+ Tạo tài khoản Nhân viên</button>
      </div>

      <div class="card">
        <div class="filter-bar">
          <input id="user-search-input" class="input" placeholder="Tìm theo tên hoặc email..." value="${escapeHtml(state.userSearch)}" />
          <select id="user-role-select" class="select">
            <option value="" ${state.userRoleFilter === '' ? 'selected' : ''}>Tất cả vai trò</option>
            <option value="ADMIN" ${state.userRoleFilter === 'ADMIN' ? 'selected' : ''}>Quản trị viên (ADMIN)</option>
            <option value="STAFF" ${state.userRoleFilter === 'STAFF' ? 'selected' : ''}>Nhân viên cổng (STAFF)</option>
            <option value="CUSTOMER" ${state.userRoleFilter === 'CUSTOMER' ? 'selected' : ''}>Cư dân (CUSTOMER)</option>
          </select>
          <button type="button" class="btn btn-primary" id="btn-filter-users">Tìm</button>
        </div>

        ${
          state.users.length === 0
            ? '<div class="empty-state">Không tìm thấy tài khoản nào.</div>'
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Họ tên & Email</th>
                      <th>Vai trò</th>
                      <th>SĐT (che)</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.users
                      .map(
                        (u) => `
                          <tr>
                            <td>
                              <strong>${escapeHtml(u.fullName)}</strong>
                              <div style="font-size:12.5px;color:var(--text-muted)">${escapeHtml(u.email)}</div>
                            </td>
                            <td><span class="badge badge-info">${escapeHtml(mapRoleLabel(u.role))}</span></td>
                            <td class="mono">${escapeHtml(u.phoneMasked || '—')}</td>
                            <td>
                              ${
                                u.status === 'ACTIVE'
                                  ? '<span class="badge badge-success">Hoạt động</span>'
                                  : '<span class="badge badge-danger">Đã khóa</span>'
                              }
                            </td>
                            <td class="actions-cell">
                              ${
                                u.id !== user.id
                                  ? `
                                    <button type="button" class="btn btn-sm ${u.status === 'ACTIVE' ? 'btn-danger' : 'btn-success'}" data-toggle-lock="${escapeHtml(u.id)}" data-next-status="${u.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE'}" data-user-email="${escapeHtml(u.email)}">
                                      ${u.status === 'ACTIVE' ? 'Khóa' : 'Mở khóa'}
                                    </button>
                                    <button type="button" class="btn btn-sm btn-secondary" data-reset-pass="${escapeHtml(u.id)}" data-user-email="${escapeHtml(u.email)}">Đặt lại MK</button>
                                    <button type="button" class="btn btn-sm btn-secondary" data-revoke-user="${escapeHtml(u.id)}" data-user-email="${escapeHtml(u.email)}">Thu hồi phiên</button>
                                  `
                                  : '<span style="color:var(--text-light);font-size:12.5px">Tài khoản hiện tại</span>'
                              }
                            </td>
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

    document.getElementById('btn-filter-users')?.addEventListener('click', async () => {
      state.userSearch = document.getElementById('user-search-input')?.value || '';
      state.userRoleFilter = document.getElementById('user-role-select')?.value || '';
      await loadUsers(1);
      renderUsers(slot);
    });

    document.getElementById('btn-open-create-staff')?.addEventListener('click', () => {
      openModal({
        title: 'Tạo tài khoản Nhân viên cổng (STAFF)',
        confirmLabel: 'Tạo nhân viên',
        bodyHtml: `
          <div class="form-group">
            <label class="form-label">Họ và tên</label>
            <input id="m-staff-name" class="input" placeholder="Nguyễn Văn Bảo Vệ" />
          </div>
          <div class="form-group">
            <label class="form-label">Email đăng nhập</label>
            <input id="m-staff-email" type="email" class="input" placeholder="staff2@securepark.test" />
          </div>
          <div class="form-group">
            <label class="form-label">Mật khẩu ban đầu (gồm hoa, thường, số, ký tự đặc biệt)</label>
            <input id="m-staff-pass" type="password" class="input" placeholder="StaffPass#2026" />
          </div>
          <div class="form-group">
            <label class="form-label">Số điện thoại (tùy chọn)</label>
            <input id="m-staff-phone" class="input" placeholder="+84901234567" />
          </div>
        `,
        onConfirm: async () => {
          const fullName = document.getElementById('m-staff-name')?.value.trim();
          const email = document.getElementById('m-staff-email')?.value.trim();
          const password = document.getElementById('m-staff-pass')?.value || '';
          const phone = document.getElementById('m-staff-phone')?.value.trim();
          try {
            await api.post('/users/staff', {
              fullName,
              email,
              password,
              ...(phone ? { phone } : {}),
            });
            showToast(`Đã tạo tài khoản nhân viên ${email}.`, 'success');
            await loadUsers(1);
            renderUsers(slot);
          } catch (err) {
            showToast(err.message || 'Không thể tạo nhân viên.', 'error');
            return false;
          }
        },
      });
    });

    slot.querySelectorAll('[data-toggle-lock]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextStatus = btn.dataset.nextStatus;
        const email = btn.dataset.userEmail;
        openModal({
          title: nextStatus === 'LOCKED' ? 'Khóa tài khoản' : 'Mở khóa tài khoản',
          confirmLabel: nextStatus === 'LOCKED' ? 'Xác nhận khóa' : 'Xác nhận mở khóa',
          confirmVariant: nextStatus === 'LOCKED' ? 'danger' : 'success',
          bodyHtml: `<p style="margin:0;font-size:14.5px">Bạn có chắc muốn ${nextStatus === 'LOCKED' ? 'khóa' : 'mở khóa'} tài khoản <strong>${escapeHtml(email)}</strong>? ${nextStatus === 'LOCKED' ? 'Toàn bộ phiên đăng nhập của tài khoản này sẽ bị thu hồi ngay lập tức.' : ''}</p>`,
          onConfirm: async () => {
            try {
              await api.patch(`/users/${btn.dataset.toggleLock}/status`, { status: nextStatus });
              showToast('Đã cập nhật trạng thái tài khoản.', 'success');
              await loadUsers(state.usersMeta.page);
              renderUsers(slot);
            } catch (err) {
              showToast(err.message || 'Không thể cập nhật trạng thái.', 'error');
              return false;
            }
          },
        });
      });
    });

    slot.querySelectorAll('[data-reset-pass]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const email = btn.dataset.userEmail;
        openModal({
          title: `Đặt lại mật khẩu cho ${email}`,
          confirmLabel: 'Đặt lại mật khẩu',
          confirmVariant: 'danger',
          bodyHtml: `
            <p style="font-size:13.5px;color:var(--text-muted);margin-top:0">
              Dùng khi cư dân/nhân viên quên mật khẩu và đã xác minh giấy tờ trực tiếp tại quầy. Toàn bộ phiên cũ sẽ bị đăng xuất.
            </p>
            <div class="form-group">
              <label class="form-label">Mật khẩu tạm mới (gồm hoa, thường, số, ký tự đặc biệt)</label>
              <input id="m-reset-pass" type="password" class="input" placeholder="TempPass#2026" />
            </div>
            <div class="form-group">
              <label class="form-label">Ghi chú xác minh tại quầy</label>
              <input id="m-reset-reason" class="input" value="Đã xác minh CCCD trực tiếp tại quầy ban quản lý" />
            </div>
          `,
          onConfirm: async () => {
            const newPassword = document.getElementById('m-reset-pass')?.value || '';
            const reason = document.getElementById('m-reset-reason')?.value.trim() || '';
            try {
              await api.post(`/users/${btn.dataset.resetPass}/reset-password`, {
                newPassword,
                reason,
              });
              showToast(`Đã đặt lại mật khẩu tạm cho ${email}.`, 'success');
            } catch (err) {
              showToast(err.message || 'Không thể đặt lại mật khẩu.', 'error');
              return false;
            }
          },
        });
      });
    });

    slot.querySelectorAll('[data-revoke-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.post(`/sessions/users/${btn.dataset.revokeUser}/revoke-all`, {});
          showToast(`Đã thu hồi toàn bộ phiên của ${btn.dataset.userEmail}.`, 'success');
        } catch (err) {
          showToast(err.message || 'Không thể thu hồi phiên.', 'error');
        }
      });
    });
  }

  function renderVehicles(slot) {
    slot.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Danh sách phương tiện</h1>
          <p class="page-sub">Toàn bộ xe đã đăng ký trong hệ thống SecurePark</p>
        </div>
      </div>

      <div class="card">
        <div class="filter-bar">
          <input id="veh-search-input" class="input input-plate" placeholder="Tìm biển số, hãng hoặc mẫu xe..." value="${escapeHtml(state.vehicleSearch)}" />
          <button type="button" class="btn btn-primary" id="btn-filter-veh">Tìm</button>
        </div>
        ${
          state.vehicles.length === 0
            ? '<div class="empty-state">Không có phương tiện nào.</div>'
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Biển số</th>
                      <th>Hãng / Mẫu xe</th>
                      <th>Màu sắc</th>
                      <th>Chủ sở hữu</th>
                      <th>Ngày đăng ký</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.vehicles
                      .map(
                        (v) => `
                          <tr>
                            <td><strong class="mono" style="font-size:15.5px">${escapeHtml(getPlateText(v))}</strong></td>
                            <td>${escapeHtml(getVehicleSubtitle(v))}</td>
                            <td>${escapeHtml(v.color || '—')}</td>
                            <td>${escapeHtml(v.user?.fullName || v.owner?.fullName || '—')}</td>
                            <td>${formatDateTime(v.createdAt)}</td>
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

    document.getElementById('btn-filter-veh')?.addEventListener('click', async () => {
      state.vehicleSearch = document.getElementById('veh-search-input')?.value || '';
      await loadVehicles(1);
      renderVehicles(slot);
    });
  }

  function renderParking(slot) {
    slot.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Xe đang trong bãi (${state.parkingMeta.total})</h1>
          <p class="page-sub">Giám sát lượt gửi xe đang hoạt động</p>
        </div>
        <button type="button" class="btn btn-secondary" id="btn-reload-admin-parking">Làm mới</button>
      </div>

      <div class="card">
        ${
          state.parking.length === 0
            ? '<div class="empty-state">Hiện không có xe nào trong bãi.</div>'
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Biển số</th>
                      <th>Phương tiện</th>
                      <th>Giờ vào</th>
                      <th>Thời lượng</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.parking
                      .map(
                        (s) => `
                          <tr>
                            <td><strong class="mono" style="font-size:15.5px">${escapeHtml(getPlateText(s))}</strong></td>
                            <td>${escapeHtml(getVehicleSubtitle(s.vehicle))}</td>
                            <td>${formatDateTime(s.checkInAt)}</td>
                            <td>${formatDurationSince(s.checkInAt)}</td>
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

    document.getElementById('btn-reload-admin-parking')?.addEventListener('click', () => void switchTab('parking'));
  }

  void switchTab(state.tab);
}
