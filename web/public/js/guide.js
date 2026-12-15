import { escapeHtml } from './utils.js';

const GUIDES_ENABLED_KEY = 'securepark_web_guides_enabled_v1';
const GUIDES_DISMISSED_KEY = 'securepark_web_guides_dismissed_v1';

// In-memory registry of InfoTip definitions for the currently rendered view
const infoTipRegistry = new Map();
let tipSeq = 0;

// Active Interactive Spotlight Tour state
let activeTourCleanup = null;

export function isGuidesEnabled() {
  const raw = localStorage.getItem(GUIDES_ENABLED_KEY);
  return raw === null ? true : raw === 'true';
}

export function setGuidesEnabled(enabled) {
  localStorage.setItem(GUIDES_ENABLED_KEY, enabled ? 'true' : 'false');
}

export function getDismissedGuideIds() {
  try {
    const raw = localStorage.getItem(GUIDES_DISMISSED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function dismissGuide(guideId) {
  const current = new Set(getDismissedGuideIds());
  current.add(guideId);
  localStorage.setItem(GUIDES_DISMISSED_KEY, JSON.stringify(Array.from(current)));
}

export function resetAllGuides() {
  setGuidesEnabled(true);
  localStorage.removeItem(GUIDES_DISMISSED_KEY);
}

export function stopInteractiveTour() {
  if (typeof activeTourCleanup === 'function') {
    activeTourCleanup();
    activeTourCleanup = null;
  }
}

/**
 * Launches a live on-UI Interactive Spotlight Tour that highlights actual DOM blocks
 * step-by-step with a glowing ring, smooth scrolling, and a floating Next/Prev popover.
 */
export function startInteractiveTour(steps = []) {
  stopInteractiveTour();
  const validSteps = steps.filter((s) => s && s.selector && document.querySelector(s.selector));
  if (validSteps.length === 0) return;

  let index = 0;
  let currentTarget = null;

  const overlay = document.createElement('div');
  overlay.className = 'tour-backdrop';
  overlay.id = 'securepark-tour-overlay';

  const popover = document.createElement('div');
  popover.className = 'tour-popover';
  popover.id = 'securepark-tour-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-modal', 'true');

  document.body.appendChild(overlay);
  document.body.appendChild(popover);

  const clearTargetHighlight = () => {
    if (currentTarget) {
      currentTarget.classList.remove('tour-spotlight-target');
      currentTarget = null;
    }
  };

  const positionPopover = (target) => {
    const rect = target.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    const margin = 14;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let top = rect.bottom + margin;
    if (top + popRect.height > vh - margin) {
      top = Math.max(margin, rect.top - popRect.height - margin);
    }
    let left = rect.left + rect.width / 2 - popRect.width / 2;
    left = Math.max(margin, Math.min(vw - popRect.width - margin, left));

    popover.style.top = `${Math.round(top)}px`;
    popover.style.left = `${Math.round(left)}px`;
  };

  const renderStep = () => {
    clearTargetHighlight();
    const step = validSteps[index];
    const target = document.querySelector(step.selector);
    if (!target) {
      stopInteractiveTour();
      return;
    }

    currentTarget = target;
    target.classList.add('tour-spotlight-target');
    target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });

    const pct = Math.round(((index + 1) / validSteps.length) * 100);
    const isFirst = index === 0;
    const isLast = index === validSteps.length - 1;

    popover.innerHTML = `
      <div class="tour-popover-top">
        <span class="badge badge-info">🎯 Bước ${index + 1} / ${validSteps.length}</span>
        <button type="button" class="btn btn-sm btn-ghost" id="tour-btn-close" aria-label="Đóng hướng dẫn">✕</button>
      </div>
      <div class="tour-progress-track">
        <div class="tour-progress-fill" style="width:${pct}%"></div>
      </div>
      <h4 class="tour-popover-title">${escapeHtml(step.title)}</h4>
      <p class="tour-popover-body">${escapeHtml(step.description)}</p>
      ${
        step.tip
          ? `<div class="tour-popover-tip">🛡️ <strong>Bảo mật:</strong> ${escapeHtml(step.tip)}</div>`
          : ''
      }
      <div class="tour-popover-actions">
        <button type="button" class="btn btn-sm btn-secondary" id="tour-btn-prev" ${isFirst ? 'disabled' : ''}>← Trước</button>
        <button type="button" class="btn btn-sm btn-primary" id="tour-btn-next">
          ${isLast ? 'Hoàn tất ✓' : 'Tiếp theo →'}
        </button>
      </div>
    `;

    document.getElementById('tour-btn-close')?.addEventListener('click', stopInteractiveTour);
    document.getElementById('tour-btn-prev')?.addEventListener('click', () => {
      if (index > 0) {
        index -= 1;
        renderStep();
      }
    });
    document.getElementById('tour-btn-next')?.addEventListener('click', () => {
      if (isLast) {
        stopInteractiveTour();
      } else {
        index += 1;
        renderStep();
      }
    });

    // Position after smooth scroll settles slightly
    requestAnimationFrame(() => positionPopover(target));
    setTimeout(() => {
      if (currentTarget === target) positionPopover(target);
    }, 280);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') stopInteractiveTour();
    else if (e.key === 'ArrowRight' && index < validSteps.length - 1) {
      index += 1;
      renderStep();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      index -= 1;
      renderStep();
    }
  };

  const onViewportChange = () => {
    if (currentTarget) positionPopover(currentTarget);
  };

  overlay.addEventListener('click', stopInteractiveTour);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);

  activeTourCleanup = () => {
    clearTargetHighlight();
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onViewportChange);
    window.removeEventListener('scroll', onViewportChange, true);
    overlay.remove();
    popover.remove();
  };

  renderStep();
}

/**
 * Renders a collapsible, dismissible step-by-step GuideCard with an optional
 * "Start Interactive Tour on UI" button.
 */
export function renderGuideCard({
  id,
  badge = 'Hướng dẫn tương tác',
  title,
  steps = [],
  tourButtonLabel = '',
  tourId = '',
}) {
  if (!isGuidesEnabled()) return '';
  if (getDismissedGuideIds().includes(id)) return '';

  return `
    <section class="guide-card" data-guide-card="${escapeHtml(id)}">
      <div class="guide-card-header">
        <button type="button" class="guide-card-toggle" data-guide-toggle="${escapeHtml(id)}" aria-expanded="true">
          <span class="guide-card-icon" aria-hidden="true">📘</span>
          <span class="guide-card-headings">
            <span class="guide-card-badge">${escapeHtml(badge)}</span>
            <span class="guide-card-title">${escapeHtml(title)}</span>
          </span>
          <span class="guide-card-chevron" data-guide-chevron="${escapeHtml(id)}">▾</span>
        </button>
        ${
          tourButtonLabel && tourId
            ? `<button type="button" class="btn btn-sm btn-primary" data-start-tour="${escapeHtml(tourId)}">🎯 ${escapeHtml(tourButtonLabel)}</button>`
            : ''
        }
        <button type="button" class="guide-card-close" data-guide-dismiss="${escapeHtml(id)}" title="Ẩn hướng dẫn này" aria-label="Ẩn hướng dẫn ${escapeHtml(title)}">
          ✕
        </button>
      </div>
      <div class="guide-card-body" data-guide-body="${escapeHtml(id)}">
        <ol class="guide-step-list">
          ${steps
            .map(
              (step, idx) => `
                <li class="guide-step-item">
                  <span class="guide-step-num">${idx + 1}</span>
                  <span>${escapeHtml(step)}</span>
                </li>
              `,
            )
            .join('')}
        </ol>
        <div class="guide-card-footer">
          <button type="button" class="guide-dismiss-link" data-guide-dismiss="${escapeHtml(id)}">
            Đã hiểu · Ẩn hướng dẫn này
          </button>
        </div>
      </div>
    </section>
  `;
}

/**
 * Renders a compact `?` InfoTip button that opens a clear security explanation modal when clicked.
 */
export function renderInfoTip({ title, description, badge = 'Cơ chế bảo mật', bullets = [] }) {
  tipSeq += 1;
  const tipId = `tip-${tipSeq}`;
  infoTipRegistry.set(tipId, { title, description, badge, bullets });

  return `
    <button
      type="button"
      class="infotip-btn"
      data-infotip-id="${tipId}"
      title="Xem giải thích: ${escapeHtml(title)}"
      aria-label="Giải thích bảo mật: ${escapeHtml(title)}"
    >
      ?
    </button>
  `;
}

function openInfoTipModal(tip) {
  const root = document.getElementById('modal-root');
  if (!root || !tip) return;

  root.innerHTML = `
    <div class="modal-backdrop" id="infotip-modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
          <span class="badge badge-info">🛡️ ${escapeHtml(tip.badge)}</span>
          <button type="button" class="btn btn-sm btn-ghost" id="infotip-close-x" aria-label="Đóng">✕</button>
        </div>
        <h3 style="margin:0 0 8px;font-size:18px;color:var(--navy)">${escapeHtml(tip.title)}</h3>
        <p style="margin:0;font-size:14.5px;color:var(--text-muted);line-height:1.6">${escapeHtml(tip.description)}</p>
        ${
          tip.bullets && tip.bullets.length > 0
            ? `
              <ul class="infotip-bullets">
                ${tip.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
              </ul>
            `
            : ''
        }
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" id="infotip-ok-btn">Đã hiểu</button>
        </div>
      </div>
    </div>
  `;

  const close = () => {
    root.innerHTML = '';
  };

  document.getElementById('infotip-close-x')?.addEventListener('click', close);
  document.getElementById('infotip-ok-btn')?.addEventListener('click', close);
  document.getElementById('infotip-modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target?.id === 'infotip-modal-backdrop') close();
  });
}

/**
 * Binds collapse, dismiss, InfoTip, and optional Interactive Tour triggers inside a container.
 */
export function bindGuideInteractions(container, { onDismiss, tours = {} } = {}) {
  if (!container) return;

  container.querySelectorAll('[data-guide-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.guideToggle;
      const body = container.querySelector(`[data-guide-body="${id}"]`);
      const chevron = container.querySelector(`[data-guide-chevron="${id}"]`);
      if (!body) return;
      const isHidden = body.classList.toggle('hidden');
      btn.setAttribute('aria-expanded', String(!isHidden));
      if (chevron) chevron.textContent = isHidden ? '▸' : '▾';
    });
  });

  container.querySelectorAll('[data-guide-dismiss]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.guideDismiss;
      dismissGuide(id);
      const card = container.querySelector(`[data-guide-card="${id}"]`);
      if (card) card.remove();
      if (typeof onDismiss === 'function') onDismiss(id);
    });
  });

  container.querySelectorAll('[data-infotip-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const tip = infoTipRegistry.get(btn.dataset.infotipId);
      if (tip) openInfoTipModal(tip);
    });
  });

  container.querySelectorAll('[data-start-tour]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const tourSteps = tours[btn.dataset.startTour];
      if (Array.isArray(tourSteps)) {
        startInteractiveTour(tourSteps);
      }
    });
  });
}
