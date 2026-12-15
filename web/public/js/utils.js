export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${hh}:${mm} · ${dd}/${mo}/${yyyy}`;
}

export function formatDurationSince(iso) {
  if (!iso) return '—';
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 0) return 'Vừa vào';
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 1) return 'Dưới 1 phút';
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) return `${mins} phút`;
  return `${hours} giờ ${mins} phút`;
}

export function mapRoleLabel(role) {
  if (role === 'ADMIN') return 'Quản trị viên';
  if (role === 'STAFF') return 'Nhân viên cổng';
  return 'Cư dân';
}

export function mapVehicleTypeLabel(type) {
  if (type === 'CAR') return 'Ô tô';
  if (type === 'MOTORBIKE') return 'Xe máy';
  if (type === 'BICYCLE') return 'Xe đạp';
  if (type === 'ELECTRIC_BIKE') return 'Xe điện';
  return type || 'Phương tiện';
}

export function getPlateText(obj) {
  if (!obj) return '—';
  return (
    obj.licensePlateAtCheckIn ||
    obj.licensePlateRaw ||
    obj.licensePlate ||
    obj.vehicle?.licensePlateRaw ||
    obj.vehicle?.licensePlate ||
    '—'
  );
}

export function getVehicleSubtitle(v) {
  if (!v) return '—';
  const parts = [mapVehicleTypeLabel(v.vehicleType), v.brand, v.model, v.color].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : '—';
}

export function mapParkingStatusBadge(status) {
  if (status === 'PARKING') {
    return '<span class="badge badge-info">Đang trong bãi</span>';
  }
  return '<span class="badge badge-success">Đã lấy xe</span>';
}

export function mapSeverityBadge(severity) {
  if (severity === 'CRITICAL' || severity === 'HIGH') {
    return `<span class="badge badge-danger">${escapeHtml(severity)}</span>`;
  }
  if (severity === 'WARNING') {
    return `<span class="badge badge-warning">${escapeHtml(severity)}</span>`;
  }
  return `<span class="badge badge-info">${escapeHtml(severity || 'INFO')}</span>`;
}

export function mapAlertStatusBadge(status) {
  if (status === 'OPEN') return '<span class="badge badge-danger">Đang mở</span>';
  if (status === 'ACKNOWLEDGED') return '<span class="badge badge-warning">Đã tiếp nhận</span>';
  return '<span class="badge badge-success">Đã xử lý</span>';
}

export function showToast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3800);
}

export function openModal({ title, bodyHtml, confirmLabel = 'Xác nhận', confirmVariant = 'primary', onConfirm }) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  root.innerHTML = `
    <div class="modal-backdrop" id="active-modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3 style="margin:0 0 12px;font-size:18px;color:var(--navy)">${escapeHtml(title)}</h3>
        <div id="modal-body-slot">${bodyHtml}</div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" id="modal-cancel-btn">Hủy</button>
          <button type="button" class="btn btn-${confirmVariant}" id="modal-confirm-btn">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = '';
  };

  document.getElementById('modal-cancel-btn')?.addEventListener('click', close);
  document.getElementById('active-modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target?.id === 'active-modal-backdrop') close();
  });

  document.getElementById('modal-confirm-btn')?.addEventListener('click', async () => {
    const btn = document.getElementById('modal-confirm-btn');
    if (btn) btn.disabled = true;
    try {
      const shouldClose = await onConfirm(root);
      if (shouldClose !== false) close();
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}
