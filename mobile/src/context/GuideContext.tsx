import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { loadGuideSeen, saveGuideSeen } from '../services/secureStorage';
import { UserRole } from '../types/api';

interface Step {
  tab: string;
  title: string;
  instructions: readonly string[];
  note: string;
}

const roleSteps: Record<UserRole, Step[]> = {
  CUSTOMER: [
    {
      tab: 'Vehicles',
      title: 'Đăng ký xe',
      instructions: [
        'Trong “Xe của tôi”, bấm “Thêm xe”.',
        'Nhập biển số như trên xe và chọn loại xe. Có thể thêm hãng và màu để dễ đối chiếu.',
        'Bấm “Đăng ký phương tiện”, rồi kiểm tra xe mới xuất hiện trong danh sách.',
      ],
      note: 'Xe mới sẽ hiện “CHỜ XÁC NHẬN”. Ban quản lý cần kiểm tra quyền sử dụng xe trước khi bạn gửi xe.',
    },
    {
      tab: 'Vehicles',
      title: 'Kiểm tra xe đã được xác nhận',
      instructions: [
        'Trong “Xe của tôi”, tìm đúng biển số và xem trạng thái.',
        'Khi xe hiện “SẴN SÀNG”, bạn có thể đưa xe tới cổng.',
      ],
      note: 'Nếu hiện “CẦN CẬP NHẬT”, chạm vào xe để đọc lý do. Đối chiếu lại thông tin và liên hệ ban quản lý nếu cần.',
    },
    {
      tab: 'Home',
      title: 'Kiểm tra xe đã vào bãi',
      instructions: [
        'Khi tới cổng, đưa xe để nhân viên đối chiếu biển số và ghi nhận lượt gửi.',
        'Vào “Trang chủ”, tìm thẻ đúng biển số trong phần “Xe trong bãi”.',
      ],
      note: 'Nếu chưa thấy thẻ sau khi nhân viên báo đã nhận xe, kéo xuống để tải lại rồi đối chiếu biển số với nhân viên.',
    },
    {
      tab: 'Home',
      title: 'Lấy xe bằng vé QR',
      instructions: [
        'Trong “Trang chủ”, tìm thẻ đúng biển số và bấm “Mở vé QR lấy xe”.',
        'Đưa màn hình mã QR cho nhân viên quét tại cổng.',
      ],
      note: 'Nếu mã hết hạn, bấm “Tạo mã QR mới”. Vé chỉ mở được khi xe đang gửi trong bãi.',
    },
    {
      tab: 'History',
      title: 'Xem lịch sử gửi xe',
      instructions: [
        'Mở “Lịch sử” và chọn bộ lọc “Đã lấy xe”.',
        'Tìm đúng biển số và đối chiếu giờ vào, giờ ra của lượt gửi.',
      ],
      note: 'Sau khi trả xe thành công, lượt gửi sẽ chuyển sang “ĐÃ LẤY XE”.',
    },
  ],
  STAFF: [
    {
      tab: 'CheckIn',
      title: 'Ghi nhận xe vào bãi',
      instructions: [
        'Ở “Check-in”, nhập biển số thực tế rồi bấm “Tìm”.',
        'Đối chiếu biển số và chủ xe. Chạm “Chọn xe này để check-in” ở kết quả đúng.',
        'Kiểm tra lại rồi bấm “Xác nhận xe vào”.',
      ],
      note: 'Đợi thông báo “ĐÃ VÀO BÃI”. Nếu xe chưa đủ điều kiện, nhờ ban quản lý kiểm tra hồ sơ.',
    },
    {
      tab: 'ParkingList',
      title: 'Kiểm tra xe đang gửi',
      instructions: [
        'Ở mục “Trong bãi”, nhập một phần hoặc toàn bộ biển số.',
        'Đối chiếu dòng đúng biển số và thời gian xe vào.',
      ],
      note: 'Xe vừa nhận sẽ có trạng thái “ĐANG GỬI”.',
    },
    {
      tab: 'ScanQr',
      title: 'Quét vé lấy xe',
      instructions: [
        'Mở “Quét QR”. Nếu được hỏi, bấm “Cấp quyền Camera” và chọn cho phép.',
        'Yêu cầu cư dân mở vé lấy xe. Đưa mã QR vào khung ngắm để ứng dụng kiểm tra vé.',
      ],
      note: 'Nếu vé hết hạn, yêu cầu cư dân tạo mã mới rồi bấm “Quét lại mã QR”.',
    },
    {
      tab: 'ScanQr',
      title: 'Đối chiếu và trả xe',
      instructions: [
        'Khi vé hợp lệ, so biển số trên màn hình với xe đang đứng tại cổng.',
        'Nhập biển số quan sát thực tế. Nếu khớp, bấm “Xác nhận xe ra” và xác nhận trong hộp thoại.',
      ],
      note: 'Nếu lệch biển số, kiểm tra lại xe và vé trước khi tiếp tục.',
    },
    {
      tab: 'History',
      title: 'Kiểm tra kết quả trả xe',
      instructions: [
        'Mở “Lịch sử” để xem các lượt gửi bạn đã phụ trách.',
        'Tìm biển số vừa trả. Kiểm tra trạng thái “ĐÃ LẤY XE” và giờ xe ra.',
      ],
      note: 'Nếu lượt gửi vẫn hiện “ĐANG GỬI”, kiểm tra lại kết quả xác nhận xe ra.',
    },
  ],
  ADMIN: [
    {
      tab: 'Manage',
      title: 'Tìm tài khoản và cấp quyền cho nhân viên',
      instructions: [
        'Ở “Quản trị”, mở “Tài khoản” và tìm theo tên hoặc email.',
        'Để thêm nhân viên, bấm “Tạo STAFF”, nhập họ tên, email, mật khẩu rồi bấm “Tạo tài khoản STAFF”.',
      ],
      note: 'Dùng web quản trị để tạo phòng, duyệt cư dân và xác nhận quyền sử dụng xe.',
    },
    {
      tab: 'Dashboard',
      title: 'Theo dõi bảo mật',
      instructions: [
        'Trong “Dashboard”, chọn khoảng thời gian muốn xem.',
        'Kiểm tra “Cảnh báo đang mở”, “Đăng nhập lỗi” và “QR dùng lại”.',
      ],
      note: 'Dùng mục “Cảnh báo” để xem sự cố cần xử lý và “Nhật ký” để tra thời điểm xảy ra.',
    },
    {
      tab: 'Alerts',
      title: 'Xử lý cảnh báo',
      instructions: [
        'Trong “Cảnh báo”, lọc các mục đang mở và đọc mô tả.',
        'Bấm “Ghi nhận” khi bắt đầu kiểm tra. Sau khi xử lý xong, bấm “Đã xử lý”.',
        'Bấm “Xác nhận” mỗi khi đổi trạng thái.',
      ],
      note: 'Kiểm tra nhãn trạng thái để biết thay đổi đã được lưu.',
    },
    {
      tab: 'Logs',
      title: 'Tra sự kiện trong nhật ký',
      instructions: [
        'Trong “Nhật ký”, chọn khoảng ngày, mức độ hoặc loại sự kiện.',
        'Tìm theo mô tả hoặc mã yêu cầu rồi kiểm tra thời gian của bản ghi phù hợp.',
      ],
      note: 'Nếu không thấy bản ghi, mở rộng khoảng ngày hoặc bỏ bớt bộ lọc.',
    },
  ],
};

interface Guide {
  step: Step | null;
  index: number;
  total: number;
  start: () => void;
  move: (direction: -1 | 1) => void;
  dismiss: () => void;
}

const Context = createContext<Guide | null>(null);
const viewedThisRun = new Set<string>();

export function GuideProvider({
  userId,
  role,
  children,
}: {
  userId: string;
  role: UserRole;
  children: React.ReactNode;
}) {
  const [index, setIndex] = useState<number | null>(null);
  const userInteracted = useRef(false);
  const guideId = `${role}.${userId}`;
  const steps = roleSteps[role];

  useEffect(() => {
    let mounted = true;
    if (!viewedThisRun.has(guideId)) {
      void loadGuideSeen(guideId)
        .then((seen) => {
          if (mounted && !seen && !userInteracted.current) setIndex(0);
        })
        .catch(() => undefined);
    }
    return () => {
      mounted = false;
    };
  }, [guideId]);

  const start = useCallback(() => {
    userInteracted.current = true;
    setIndex(0);
  }, []);

  const dismiss = useCallback(() => {
    userInteracted.current = true;
    viewedThisRun.add(guideId);
    setIndex(null);
    void saveGuideSeen(guideId).catch(() => undefined);
  }, [guideId]);

  const move = useCallback(
    (direction: -1 | 1) => {
      setIndex((current) =>
        current === null ? null : Math.max(0, Math.min(current + direction, steps.length - 1)),
      );
    },
    [steps.length],
  );

  return (
    <Context.Provider
      value={{
        step: index === null ? null : steps[index],
        index: index ?? 0,
        total: steps.length,
        start,
        move,
        dismiss,
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function useGuide(): Guide {
  const guide = useContext(Context);
  if (!guide) throw new Error('useGuide requires a GuideProvider.');
  return guide;
}
