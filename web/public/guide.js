const guideSteps = {
  ADMIN: [
    {
      page: 'rooms',
      title: 'Tạo phòng để gán cho cư dân',
      instructions: [
        'Bấm “Thêm phòng”, nhập mã phòng (ví dụ A101) và tên phòng.',
        'Bấm “Lưu phòng”, rồi kiểm tra phòng mới xuất hiện với trạng thái hoạt động.',
      ],
      note: 'Nếu phòng đã có, bấm “Chỉnh sửa” để kiểm tra trạng thái trước khi duyệt cư dân.',
    },
    {
      page: 'users',
      title: 'Duyệt hồ sơ cư dân',
      instructions: [
        'Trong bộ lọc “Hồ sơ cư dân”, chọn “Chờ duyệt” rồi bấm “Áp dụng”.',
        'Tìm đúng người, đối chiếu phòng khai báo với hồ sơ cư trú. Bấm “Duyệt” và chọn phòng đang hoạt động.',
        'Đánh dấu đã đối chiếu, bấm “Xác nhận duyệt” và kiểm tra hồ sơ đã chuyển sang “Đã duyệt”.',
      ],
      note: 'Nếu chưa có nút “Duyệt”, kiểm tra trạng thái tài khoản và xác minh email. Nếu từ chối hồ sơ, nhập lý do để cư dân biết.',
    },
    {
      page: 'vehicles',
      title: 'Xác nhận quyền sử dụng xe',
      instructions: [
        'Tìm biển số trong danh sách “Chờ duyệt”, rồi đối chiếu chủ xe và biển số với giấy đăng ký xe hoặc giấy ủy quyền.',
        'Bấm “Xác nhận”, đánh dấu đã đối chiếu giấy tờ rồi bấm “Xác nhận xe”.',
      ],
      note: 'Khi hồ sơ hiện “Đã duyệt”, nhân viên có thể nhận xe nếu chủ xe cũng đủ điều kiện. Nếu thông tin sai, chọn “Từ chối” và ghi lý do.',
    },
    {
      page: 'users',
      title: 'Tạo tài khoản cho nhân viên cổng',
      instructions: [
        'Bấm “Tạo nhân viên”, nhập họ tên, email và mật khẩu.',
        'Bấm “Tạo tài khoản”, rồi tìm email vừa tạo trong mục “Tài khoản” để kiểm tra vai trò nhân viên.',
      ],
      note: 'Nhân viên dùng email đó để đăng nhập với các mục nhận và trả xe.',
    },
    {
      page: 'alerts',
      title: 'Tiếp nhận và xử lý cảnh báo',
      instructions: [
        'Lọc trạng thái “Đang mở”, bấm “Áp dụng” và đọc nội dung của cảnh báo cần xử lý.',
        'Bấm “Cập nhật”, chọn “Đã ghi nhận” khi bắt đầu kiểm tra rồi bấm “Lưu trạng thái”.',
        'Khi đã xử lý xong, cập nhật thành “Đã xử lý” và ghi lại kết quả.',
      ],
      note: 'Nếu cần đối chiếu thời gian hoặc sự kiện liên quan, mở mục “Nhật ký”.',
    },
    {
      page: 'logs',
      title: 'Tra cứu sự kiện trong nhật ký',
      instructions: [
        'Tìm theo mô tả hoặc mã yêu cầu. Bạn cũng có thể lọc theo mức độ và loại sự kiện.',
        'Bấm “Áp dụng”, rồi bấm “Xem” ở bản ghi cần kiểm tra để đọc thông tin chi tiết.',
      ],
      note: 'Dùng thời gian và mã yêu cầu của bản ghi để đối chiếu khi xử lý sự cố.',
    },
  ],
  STAFF: [
    {
      page: 'checkin',
      title: 'Ghi nhận xe vào bãi',
      instructions: [
        'Nhập biển số thực tế vào ô “Tìm biển số”, rồi bấm “Tìm xe”.',
        'Đối chiếu biển số và chủ xe. Chọn “Nhận xe” ở đúng dòng có trạng thái “Có thể nhận xe”.',
        'Kiểm tra lại thông tin trong hộp thoại rồi bấm “Xác nhận”.',
      ],
      note: 'Nếu xe “Chưa đủ điều kiện”, nhờ ban quản lý kiểm tra hồ sơ. Nếu xe đã trong bãi, tra lại lượt gửi hiện có.',
    },
    {
      page: 'active',
      title: 'Kiểm tra lượt gửi vừa tạo',
      instructions: [
        'Nhập biển số vào ô tìm kiếm rồi bấm “Áp dụng”.',
        'Đối chiếu biển số, chủ xe và giờ vào. Xe vừa nhận sẽ có trạng thái “Trong bãi”.',
      ],
      note: 'Nếu chưa thấy xe, kiểm tra biển số đã nhập và bấm “Tải lại”.',
    },
    {
      page: 'checkout',
      title: 'Kiểm tra vé và xác nhận xe ra',
      instructions: [
        'Yêu cầu cư dân mở vé QR trong ứng dụng. Bấm “Mở camera” nếu có, hoặc nhập mã vé rồi bấm “Kiểm tra vé”.',
        'Khi vé hợp lệ, đối chiếu biển số trên màn hình với xe trước mặt, rồi nhập biển số thực tế quan sát được.',
        'Bấm “Xác nhận xe ra” khi hai biển số khớp. Xe sẽ rời danh sách “Xe trong bãi”.',
      ],
      note: 'Hết hạn thì yêu cầu cư dân tạo vé mới. Nếu lệch biển số, kiểm tra lại xe và vé. Dùng app nhân viên khi trình duyệt thiếu camera quét mã.',
    },
    {
      page: 'history',
      title: 'Tra lại lượt gửi đã hoàn tất',
      instructions: [
        'Nhập biển số, chọn trạng thái “Đã trả xe” rồi bấm “Áp dụng”.',
        'Kiểm tra giờ vào và giờ ra để xác nhận đúng lượt gửi.',
      ],
      note: 'Nếu cần tìm tất cả các lượt của biển số đó, đặt trạng thái về “Tất cả”.',
    },
  ],
};

const viewedInTab = new Set();
const storageKey = (user) => `securepark-guide-v1:${user.role}:${user.id}`;

function alreadyViewed(user) {
  const key = storageKey(user);
  try {
    return viewedInTab.has(key) || window.localStorage.getItem(key) === 'seen';
  } catch {
    return viewedInTab.has(key);
  }
}

function markViewed(user) {
  const key = storageKey(user);
  viewedInTab.add(key);
  try {
    window.localStorage.setItem(key, 'seen');
  } catch {
    // Keep the choice for this tab when persistent storage is unavailable.
  }
}

export function createGuide(dialog, openPage) {
  const find = (id) => dialog.querySelector('#' + id);
  const spotlight = find('guide-spotlight');
  const card = find('guide-card');
  const title = find('guide-title');
  const instructions = find('guide-instructions');
  const note = find('guide-note');
  const progress = find('guide-progress');
  const previous = find('guide-back');
  const next = find('guide-next');
  const open = find('guide-open');
  let currentUser;
  let focusAfterClose;
  let index = 0;

  function target() {
    const page = currentUser && guideSteps[currentUser.role][index].page;
    return page ? document.querySelector(`[data-guide-page="${page}"]`) : null;
  }

  function position() {
    if (!dialog.open || !currentUser) return;
    const rect = target()?.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const gap = 12;
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const clamp = (value, end) => Math.max(gap, Math.min(value, end - gap));
    let x = (width - cardRect.width) / 2;
    let y = (height - cardRect.height) / 2;

    spotlight.hidden = !rect || rect.width === 0 || rect.height === 0;
    if (!spotlight.hidden) {
      Object.assign(spotlight.style, {
        left: `${rect.left}px`, top: `${rect.top}px`,
        width: `${rect.width}px`, height: `${rect.height}px`,
      });
      if (rect.right + gap + cardRect.width <= width - gap) {
        x = rect.right + gap;
        y = rect.top;
      } else if (rect.bottom + gap + cardRect.height <= height - gap) {
        x = rect.left;
        y = rect.bottom + gap;
      } else if (rect.top - gap - cardRect.height >= gap) {
        x = rect.left;
        y = rect.top - gap - cardRect.height;
      } else if (rect.left - gap - cardRect.width >= gap) {
        x = rect.left - gap - cardRect.width;
        y = rect.top;
      }
    }

    card.style.left = `${clamp(x, width - cardRect.width)}px`;
    card.style.top = `${clamp(y, height - cardRect.height)}px`;
  }

  function renderStep() {
    const steps = guideSteps[currentUser.role];
    const step = steps[index];
    progress.textContent = `Bước ${index + 1}/${steps.length}`;
    title.textContent = step.title;
    instructions.replaceChildren(...step.instructions.map((instruction) => {
      const item = document.createElement('li');
      item.textContent = instruction;
      return item;
    }));
    note.textContent = step.note;
    const destination = target();
    open.hidden = !destination;
    if (destination) open.textContent = `Mở mục ${destination.textContent}`;
    previous.disabled = index === 0;
    next.textContent = index === steps.length - 1 ? 'Hoàn tất' : 'Tiếp theo';
    card.scrollTop = 0;
    destination?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    position();
    title.focus({ preventScroll: true });
  }

  function hide() {
    currentUser = null;
    focusAfterClose = null;
    if (dialog.open) dialog.close();
  }

  function dismiss() {
    if (!currentUser) return;
    const focusTarget = focusAfterClose;
    hide();
    focusTarget?.focus();
  }

  previous.onclick = () => {
    if (!currentUser || index === 0) return;
    index--;
    renderStep();
  };
  next.onclick = () => {
    if (!currentUser) return;
    if (index === guideSteps[currentUser.role].length - 1) {
      dismiss();
      return;
    }
    index++;
    renderStep();
  };
  find('guide-skip').onclick = dismiss;
  open.onclick = () => {
    if (!currentUser) return;
    const { page } = guideSteps[currentUser.role][index];
    hide();
    openPage(page);
  };
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    dismiss();
  });
  window.addEventListener('resize', position);
  window.addEventListener('scroll', position, { passive: true });

  return {
    show(user, { automatic = false, returnFocus } = {}) {
      if (!guideSteps[user.role] || dialog.open || (automatic && alreadyViewed(user))) return;
      currentUser = user;
      focusAfterClose = returnFocus;
      index = 0;
      dialog.showModal();
      renderStep();
      markViewed(user);
    },
    hide,
  };
}
