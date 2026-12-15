import { mountAdminApp } from './admin.js';
import {
  api,
  clearTokens,
  extractAuthTokens,
  hasStoredRefreshToken,
  refreshSession,
  setOnUnauthorized,
  setTokens,
} from './api.js';
import { bindGuideInteractions, renderInfoTip } from './guide.js';
import { mountStaffApp } from './staff.js';
import { escapeHtml, showToast } from './utils.js';

const root = document.getElementById('app');

const authState = {
  user: null,
  mfaChallengeToken: null,
  error: null,
  loading: false,
};

async function handleLogout() {
  try {
    await api.post('/auth/logout', {});
  } catch {
    // ignore logout error if token already expired
  } finally {
    clearTokens();
    sessionStorage.removeItem('securepark_web_active_tab');
    authState.user = null;
    authState.mfaChallengeToken = null;
    authState.error = null;
    renderLogin();
    showToast('Đã đăng xuất an toàn.', 'info');
  }
}

setOnUnauthorized(() => {
  clearTokens();
  authState.user = null;
  authState.mfaChallengeToken = null;
  authState.error = 'Phiên đăng nhập đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.';
  renderLogin();
});

async function completeAuthorizedSession(user) {
  if (!user || (user.role !== 'STAFF' && user.role !== 'ADMIN')) {
    try {
      await api.post('/auth/logout', {});
    } catch {
      // ignore
    }
    clearTokens();
    authState.user = null;
    authState.mfaChallengeToken = null;
    authState.error =
      'Cổng Web chỉ dành cho Nhân viên cổng (STAFF) và Quản trị viên (ADMIN). Tài khoản Cư dân vui lòng sử dụng ứng dụng Mobile SecurePark.';
    renderLogin();
    return;
  }

  authState.user = user;
  authState.error = null;
  authState.mfaChallengeToken = null;

  if (user.role === 'STAFF') {
    mountStaffApp(root, { user, onLogout: handleLogout });
  } else {
    mountAdminApp(root, { user, onLogout: handleLogout });
  }
}

function renderLogin() {
  const isMfaStep = Boolean(authState.mfaChallengeToken);

  root.innerHTML = `
    <div class="login-shell">
      <div class="login-card">
        <div class="login-hero">
          <div class="brand-mark">
            <div class="brand-badge">SP</div>
            <span>SecurePark</span>
          </div>
          <p>Hệ thống điều hành cổng ra vào & giám sát bảo mật nội bộ</p>
        </div>

        <div class="login-body">
          ${authState.error
      ? `<div class="banner banner-error">${escapeHtml(authState.error)}</div>`
      : ''
    }

          ${isMfaStep
      ? `
                <form id="mfa-login-form">
                  <div class="banner banner-info">
                    Tài khoản đã bật <strong>2FA</strong>. Nhập mã 6 số từ Authenticator hoặc mã dự phòng để tiếp tục.
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="mfa-code-input">Mã xác thực 2FA / Backup Code</label>
                    <input
                      id="mfa-code-input"
                      class="input input-lg mono"
                      placeholder="123456"
                      autocomplete="one-time-code"
                      required
                    />
                  </div>
                  <button type="submit" class="btn btn-primary btn-lg btn-block" ${authState.loading ? 'disabled' : ''}>
                    ${authState.loading ? 'Đang xác thực...' : 'Xác nhận 2FA & Đăng nhập'}
                  </button>
                  <button type="button" class="btn btn-ghost btn-block" id="btn-back-login" style="margin-top:8px">
                    ← Quay lại đăng nhập
                  </button>
                </form>
              `
      : `
                <form id="login-form">
                  <div class="form-group">
                    <label class="form-label" for="login-email">Email nội bộ</label>
                    <input
                      id="login-email"
                      type="email"
                      class="input"
                      placeholder="staff@securepark.test"
                      autocomplete="username"
                      required
                    />
                  </div>
                  <div class="form-group">
                    <label class="form-label" for="login-password">Mật khẩu</label>
                    <div class="input-row">
                      <input
                        id="login-password"
                        type="password"
                        class="input"
                        placeholder="Nhập mật khẩu"
                        autocomplete="current-password"
                        required
                      />
                      <button type="button" class="input-toggle" id="btn-toggle-pass">Hiện</button>
                    </div>
                  </div>
                  <button type="submit" class="btn btn-primary btn-lg btn-block" ${authState.loading ? 'disabled' : ''}>
                    ${authState.loading ? 'Đang đăng nhập...' : 'Đăng nhập hệ thống'}
                  </button>
                </form>
              `
    }

          <div class="login-footer-note">
            <div style="margin-bottom:10px;display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap">
              <span style="font-weight:700;color:var(--navy)">Điền nhanh tài khoản Demo:</span>
              <button type="button" class="btn btn-sm btn-secondary" id="btn-demo-staff">Nhân viên (STAFF)</button>
              <button type="button" class="btn btn-sm btn-secondary" id="btn-demo-admin">Quản trị (ADMIN)</button>
              ${renderInfoTip({
                title: 'Cơ chế bảo vệ đăng nhập nội bộ',
                description:
                  'Cổng Web chỉ cấp quyền cho STAFF và ADMIN (tự động chặn CUSTOMER). Mật khẩu được xác thực bằng Argon2id, có khóa tài khoản lũy tiến (5p → 15p → 30p) khi sai nhiều lần và hỗ trợ 2FA TOTP.',
                bullets: [
                  'Access Token chỉ giữ trên RAM của trình duyệt, Refresh Token xoay vòng dùng 1 lần (Reuse Detection).',
                  'Không có tính năng tự đăng ký trên Web; chỉ ADMIN mới tạo được tài khoản Nhân viên.',
                ],
              })}
            </div>
            Cổng đăng nhập nội bộ (không hỗ trợ tự đăng ký).<br />
            Liên hệ Quản trị viên nếu cần cấp tài khoản nhân viên hoặc đặt lại mật khẩu.
          </div>
        </div>
      </div>
    </div>
  `;

  if (isMfaStep) {
    document.getElementById('mfa-code-input')?.focus();
    document.getElementById('btn-back-login')?.addEventListener('click', () => {
      authState.mfaChallengeToken = null;
      authState.error = null;
      renderLogin();
    });
    document.getElementById('mfa-login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = document.getElementById('mfa-code-input')?.value.trim() || '';
      authState.loading = true;
      authState.error = null;
      renderLogin();
      try {
        const res = await api.post(
          '/auth/mfa/verify-login',
          { challengeToken: authState.mfaChallengeToken, code },
          { skipAuth: true },
        );
        const tokens = extractAuthTokens(res);
        setTokens(tokens.accessToken, tokens.refreshToken);
        await completeAuthorizedSession(res.user);
      } catch (err) {
        authState.error = err.message || 'Mã xác thực 2FA không hợp lệ.';
        renderLogin();
      } finally {
        authState.loading = false;
      }
    });
    return;
  }

  const passInput = document.getElementById('login-password');
  const emailInput = document.getElementById('login-email');
  const toggleBtn = document.getElementById('btn-toggle-pass');
  toggleBtn?.addEventListener('click', () => {
    if (!passInput) return;
    const isHidden = passInput.type === 'password';
    passInput.type = isHidden ? 'text' : 'password';
    toggleBtn.textContent = isHidden ? 'Ẩn' : 'Hiện';
  });

  document.getElementById('btn-demo-staff')?.addEventListener('click', () => {
    if (emailInput) emailInput.value = 'staff@securepark.test';
    if (passInput) passInput.value = 'SecurePark#2026';
    showToast('Đã điền tài khoản STAFF mẫu. Bấm "Đăng nhập hệ thống" để vào Trạm cổng.', 'info');
  });

  document.getElementById('btn-demo-admin')?.addEventListener('click', () => {
    if (emailInput) emailInput.value = 'admin@securepark.test';
    if (passInput) passInput.value = 'SecurePark#2026';
    showToast('Đã điền tài khoản ADMIN mẫu. Bấm "Đăng nhập hệ thống" để vào Quản trị.', 'info');
  });

  bindGuideInteractions(root);

  document.getElementById('login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email')?.value.trim() || '';
    const password = document.getElementById('login-password')?.value || '';
    authState.loading = true;
    authState.error = null;
    renderLogin();

    try {
      const res = await api.post('/auth/login', { email, password }, { skipAuth: true });
      if (res.mfaRequired && res.challengeToken) {
        authState.mfaChallengeToken = res.challengeToken;
        authState.loading = false;
        renderLogin();
        return;
      }
      const tokens = extractAuthTokens(res);
      if (!tokens.accessToken || !tokens.refreshToken) {
        throw new Error('Không nhận được token xác thực từ máy chủ.');
      }
      setTokens(tokens.accessToken, tokens.refreshToken);
      await completeAuthorizedSession(res.user);
    } catch (err) {
      authState.error = err.message || 'Email hoặc mật khẩu không đúng.';
      renderLogin();
    } finally {
      authState.loading = false;
    }
  });
}

async function bootstrap() {
  if (hasStoredRefreshToken()) {
    root.innerHTML =
      '<div class="login-shell"><div class="card" style="padding:28px 36px;text-align:center"><strong>Đang khôi phục phiên đăng nhập SecurePark...</strong></div></div>';
    try {
      const refreshed = await refreshSession();
      const user = refreshed?.user || (await api.get('/auth/me'));
      await completeAuthorizedSession(user);
      return;
    } catch {
      clearTokens();
    }
  }
  renderLogin();
}

void bootstrap();
