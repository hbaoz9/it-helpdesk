const byCategory: Record<string, readonly string[]> = {
  'Mạng & Kết nối (Network / Wi-Fi / VPN)': [
    'Xác định sự cố ảnh hưởng một thiết bị hay nhiều thiết bị trên cùng mạng.',
    'Kiểm tra trạng thái kết nối và đối chiếu với một kết nối đã biết hoạt động.',
  ],
  'Thiết bị phần cứng (PC / Laptop / Máy in)': [
    'Kiểm tra nguồn, dây kết nối và đèn báo trước khi thay linh kiện.',
    'Ghi lại triệu chứng và điều kiện xuất hiện để đối chiếu với lịch sử thiết bị.',
  ],
  'Phần mềm & Ứng dụng nghiệp vụ': [
    'Xác định tên ứng dụng, phiên bản và bước tái hiện lỗi.',
    'Kiểm tra phạm vi ảnh hưởng và đối chiếu thay đổi hoặc cập nhật gần đây.',
  ],
  'Tài khoản & Quyền truy cập (Email / Portal)': [
    'Xác nhận ứng dụng và quyền cần thiết theo quy trình; không yêu cầu cung cấp mật khẩu.',
    'Phân biệt lỗi đăng nhập, xác thực nhiều lớp và thiếu quyền truy cập.',
  ],
};

export function insightChecklist(category: string): readonly string[] {
  return Object.hasOwn(byCategory, category) ? byCategory[category] : [
    'Xác nhận triệu chứng, thời điểm và mức độ ảnh hưởng với người yêu cầu.',
    'Kiểm tra điều kiện tái hiện và ghi lại thông tin trước khi thay đổi thiết bị.',
  ];
}
