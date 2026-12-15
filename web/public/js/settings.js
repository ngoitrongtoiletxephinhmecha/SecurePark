import { api } from './api.js';
import {
  bindGuideInteractions,
  isGuidesEnabled,
  renderInfoTip,
  resetAllGuides,
  setGuidesEnabled,
} from './guide.js';
import { escapeHtml, formatDateTime, mapRoleLabel, showToast } from './utils.js';

export function renderSettingsView(container, { user, onLogout }) {
  const state = {
    mfaStatus: null,
    mfaSetupData: null,
    backupCodes: null,
    sessions: [],
    loading: true,
  };

  async function loadAll() {
    state.loading = true;
    draw();
    try {
      const [mfa, sess] = await Promise.all([
        api.get('/auth/mfa/status').catch(() => null),
        api.get('/sessions').catch(() => []),
      ]);
      state.mfaStatus = mfa;
      state.sessions = Array.isArray(sess) ? sess : sess?.data || [];
    } finally {
      state.loading = false;
      draw();
    }
  }

  function draw() {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Tài khoản & Bảo mật</h1>
          <p class="page-sub">Quản lý mật khẩu, xác thực 2 lớp (2FA TOTP) và phiên đăng nhập</p>
        </div>
        <button type="button" class="btn btn-danger" id="settings-logout-btn">Đăng xuất</button>
      </div>

      <div class="card">
        <h3 class="card-title">Thông tin tài khoản</h3>
        <div class="grid-2">
          <div>
            <div style="font-size:12.5px;color:var(--text-muted)">Họ và tên</div>
            <div style="font-size:16px;font-weight:700">${escapeHtml(user.fullName)}</div>
          </div>
          <div>
            <div style="font-size:12.5px;color:var(--text-muted)">Email & Vai trò</div>
            <div style="font-size:15px;font-weight:600">
              ${escapeHtml(user.email)}
              <span class="badge badge-info" style="margin-left:6px">${escapeHtml(mapRoleLabel(user.role))}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <!-- Change Password -->
        <div class="card">
          <h3 class="card-title">
            <span>
              Đổi mật khẩu
              ${renderInfoTip({
                title: 'Băm mật khẩu Argon2id & Thu hồi phiên khác',
                description:
                  'Mật khẩu được băm bằng thuật toán Argon2id chống GPU/ASIC cracking. Khi đổi mật khẩu thành công, toàn bộ phiên đăng nhập trên các thiết bị khác tự động bị thu hồi ngay.',
                bullets: [
                  'Bắt buộc mật khẩu mạnh >= 8 ký tự gồm chữ hoa, chữ thường, chữ số và ký tự đặc biệt.',
                ],
              })}
            </span>
          </h3>
          <form id="change-password-form">
            <div class="form-group">
              <label class="form-label" for="cp-current">Mật khẩu hiện tại</label>
              <input id="cp-current" type="password" class="input" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="cp-new">Mật khẩu mới (tối thiểu 8 ký tự, gồm hoa, thường, số, ký tự đặc biệt)</label>
              <input id="cp-new" type="password" class="input" required minlength="8" />
            </div>
            <button type="submit" class="btn btn-primary" id="cp-submit">Cập nhật mật khẩu</button>
          </form>
        </div>

        <!-- 2FA TOTP -->
        <div class="card">
          <h3 class="card-title">
            <span>
              Xác thực 2 lớp (2FA TOTP)
              ${renderInfoTip({
                title: 'Xác thực 2 lớp TOTP (RFC 6238) + Backup Codes',
                description:
                  'Sinh mã 6 số đổi mỗi 30 giây ngay trên ứng dụng Authenticator mà không phụ thuộc SMS hay Email, đi kèm 8 mã khôi phục dùng 1 lần.',
                bullets: [
                  'Chống dùng lại mã TOTP trong cùng chu kỳ 30 giây (Replay Protection).',
                  'Khóa bí mật lưu trong DB ở dạng mã hóa AES-256-GCM gắn AAD theo userId.',
                ],
              })}
            </span>
            ${
              state.mfaStatus?.enabled
                ? '<span class="badge badge-success">Đang bật</span>'
                : '<span class="badge badge-warning">Chưa bật</span>'
            }
          </h3>
          ${
            state.loading
              ? '<div class="empty-state">Đang tải trạng thái 2FA...</div>'
              : state.mfaStatus?.enabled
                ? `
                  <p style="font-size:14px;color:var(--text-muted);margin-top:0">
                    Tài khoản đã bật 2FA. Số mã dự phòng còn lại: <strong>${state.mfaStatus.remainingBackupCodes ?? 0}</strong>.
                  </p>
                  <form id="mfa-disable-form">
                    <div class="form-group">
                      <label class="form-label" for="mfa-dis-pass">Mật khẩu hiện tại</label>
                      <input id="mfa-dis-pass" type="password" class="input" required />
                    </div>
                    <div class="form-group">
                      <label class="form-label" for="mfa-dis-code">Mã TOTP 6 số hoặc Backup Code</label>
                      <input id="mfa-dis-code" class="input mono" required />
                    </div>
                    <button type="submit" class="btn btn-danger">Tắt 2FA</button>
                  </form>
                `
                : `
                  <p style="font-size:14px;color:var(--text-muted);margin-top:0">
                    Bật 2FA bằng Google Authenticator / Authy để bảo vệ tài khoản ngay cả khi lộ mật khẩu.
                  </p>
                  <form id="mfa-setup-form">
                    <div class="form-group">
                      <label class="form-label" for="mfa-setup-pass">Nhập mật khẩu để khởi tạo khóa TOTP</label>
                      <input id="mfa-setup-pass" type="password" class="input" required />
                    </div>
                    <button type="submit" class="btn btn-primary">Khởi tạo 2FA</button>
                  </form>
                  ${
                    state.mfaSetupData
                      ? `
                        <div class="confirm-box">
                          <div style="font-size:13px;font-weight:700;color:var(--navy)">Khóa bí mật TOTP (nhập vào Authenticator):</div>
                          <div class="mono" style="margin:6px 0;font-size:15px;font-weight:700;word-break:break-all;color:var(--primary)">
                            ${escapeHtml(state.mfaSetupData.secretBase32)}
                          </div>
                          <form id="mfa-enable-form" style="margin-top:10px">
                            <div class="form-group">
                              <label class="form-label" for="mfa-enable-code">Nhập mã 6 số từ ứng dụng Authenticator</label>
                              <input id="mfa-enable-code" class="input mono" maxlength="6" placeholder="123456" required />
                            </div>
                            <button type="submit" class="btn btn-success">Xác nhận bật 2FA</button>
                          </form>
                        </div>
                      `
                      : ''
                  }
                `
          }
          ${
            state.backupCodes
              ? `
                <div class="banner banner-warning" style="margin-top:12px">
                  <strong>Lưu 8 mã dự phòng (chỉ hiện 1 lần):</strong>
                  <div class="mono" style="margin-top:6px;display:grid;grid-template-columns:1fr 1fr;gap:4px">
                    ${state.backupCodes.map((c) => `<span>${escapeHtml(c)}</span>`).join('')}
                  </div>
                </div>
              `
              : ''
          }
        </div>
      </div>

      <!-- Interactive Guide Controls -->
      <div class="card">
        <div class="card-title">
          <span>Hướng dẫn tương tác & Chế độ Demo</span>
          <span class="badge ${isGuidesEnabled() ? 'badge-success' : 'badge-neutral'}">
            ${isGuidesEnabled() ? 'Đang bật' : 'Đang tắt'}
          </span>
        </div>
        <p style="margin:0 0 14px;font-size:14px;color:var(--text-muted)">
          Bật hoặc khôi phục các thẻ hướng dẫn từng bước trên màn hình Trạm cổng (STAFF) và Tổng quan bảo mật (ADMIN) cho người mới hoặc người chấm demo.
        </p>
        <div class="actions-cell">
          <button type="button" class="btn btn-secondary" id="btn-toggle-web-guides">
            ${isGuidesEnabled() ? 'Tạm tắt thẻ hướng dẫn' : 'Bật thẻ hướng dẫn'}
          </button>
          <button type="button" class="btn btn-primary" id="btn-reset-web-guides">
            Hiện lại toàn bộ hướng dẫn đã ẩn
          </button>
        </div>
      </div>

      <!-- Active Sessions -->
      <div class="card">
        <div class="card-title">
          <span>Phiên đăng nhập đang hoạt động (${state.sessions.length})</span>
          <button type="button" class="btn btn-sm btn-secondary" id="btn-revoke-other-sessions">Thu hồi các thiết bị khác</button>
        </div>
        ${
          state.sessions.length === 0
            ? '<div class="empty-state">Không có phiên đăng nhập nào.</div>'
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Thiết bị</th>
                      <th>Hoạt động gần nhất</th>
                      <th>Hết hạn</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.sessions
                      .map(
                        (s) => `
                          <tr>
                            <td>
                              <strong>${escapeHtml(s.deviceLabel || s.deviceInfo || 'Thiết bị không rõ')}</strong>
                              ${s.isCurrent ? '<span class="badge badge-info" style="margin-left:6px">Phiên này</span>' : ''}
                            </td>
                            <td>${formatDateTime(s.lastSeenAt || s.createdAt)}</td>
                            <td>${formatDateTime(s.expiresAt)}</td>
                            <td>
                              ${
                                s.isActive
                                  ? '<span class="badge badge-success">Đang hoạt động</span>'
                                  : '<span class="badge badge-neutral">Đã thu hồi / Hết hạn</span>'
                              }
                            </td>
                            <td>
                              ${
                                s.isCurrent
                                  ? '<span style="color:var(--text-light);font-size:13px">Đang dùng</span>'
                                  : s.isActive
                                    ? `<button type="button" class="btn btn-sm btn-danger" data-revoke-session="${escapeHtml(s.id)}">Thu hồi</button>`
                                    : '<span style="color:var(--text-light);font-size:13px">—</span>'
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

    document.getElementById('settings-logout-btn')?.addEventListener('click', onLogout);

    document.getElementById('change-password-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const currentPassword = document.getElementById('cp-current')?.value || '';
      const newPassword = document.getElementById('cp-new')?.value || '';
      try {
        await api.post('/auth/change-password', { currentPassword, newPassword });
        showToast('Đổi mật khẩu thành công! Các thiết bị khác đã bị đăng xuất.', 'success');
        e.target.reset();
        await loadAll();
      } catch (err) {
        showToast(err.message || 'Không thể đổi mật khẩu.', 'error');
      }
    });

    document.getElementById('mfa-setup-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const currentPassword = document.getElementById('mfa-setup-pass')?.value || '';
      try {
        state.mfaSetupData = await api.post('/auth/mfa/setup', { currentPassword });
        draw();
      } catch (err) {
        showToast(err.message || 'Không thể khởi tạo 2FA.', 'error');
      }
    });

    document.getElementById('mfa-enable-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = document.getElementById('mfa-enable-code')?.value.trim() || '';
      try {
        const res = await api.post('/auth/mfa/enable', { code });
        state.backupCodes = res.backupCodes || null;
        state.mfaSetupData = null;
        showToast('Đã bật 2FA thành công! Hãy lưu lại 8 mã dự phòng.', 'success');
        await loadAll();
      } catch (err) {
        showToast(err.message || 'Mã 6 số không đúng.', 'error');
      }
    });

    document.getElementById('mfa-disable-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const currentPassword = document.getElementById('mfa-dis-pass')?.value || '';
      const code = document.getElementById('mfa-dis-code')?.value.trim() || '';
      try {
        await api.post('/auth/mfa/disable', { currentPassword, code });
        state.backupCodes = null;
        showToast('Đã tắt 2FA.', 'info');
        await loadAll();
      } catch (err) {
        showToast(err.message || 'Không thể tắt 2FA.', 'error');
      }
    });

    document.getElementById('btn-revoke-other-sessions')?.addEventListener('click', async () => {
      try {
        await api.post('/sessions/revoke-all', { keepCurrent: true });
        showToast('Đã thu hồi toàn bộ phiên đăng nhập trên thiết bị khác.', 'success');
        await loadAll();
      } catch (err) {
        showToast(err.message || 'Lỗi thu hồi phiên.', 'error');
      }
    });

    container.querySelectorAll('[data-revoke-session]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.delete(`/sessions/${btn.dataset.revokeSession}`);
          showToast('Đã thu hồi phiên đăng nhập.', 'success');
          await loadAll();
        } catch (err) {
          showToast(err.message || 'Không thể thu hồi phiên.', 'error');
        }
      });
    });

    document.getElementById('btn-toggle-web-guides')?.addEventListener('click', () => {
      const next = !isGuidesEnabled();
      setGuidesEnabled(next);
      showToast(next ? 'Đã bật thẻ hướng dẫn tương tác.' : 'Đã tạm tắt thẻ hướng dẫn.', 'info');
      draw();
    });

    document.getElementById('btn-reset-web-guides')?.addEventListener('click', () => {
      resetAllGuides();
      showToast('Đã khôi phục toàn bộ thẻ hướng dẫn trên các màn hình.', 'success');
      draw();
    });

    bindGuideInteractions(container);
  }

  void loadAll();
}
