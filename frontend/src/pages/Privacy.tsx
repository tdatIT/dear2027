import { useNavigate } from 'react-router'
import { Shell } from '../components/Shell'
import { Heading } from '../components/ui'

const PARTS: [string, string[]][] = [
  ['Tin ẩn danh', [
    'Khi bạn gửi ẩn danh, chủ hộp thư không thấy tên bạn, và hệ thống không lưu tên kể cả khi bạn đã gõ rồi đổi ý.',
    'Để chống quấy rối, hệ thống giữ một mã kỹ thuật tạo từ cookie và địa chỉ mạng đã băm. Mã này bị xóa sau 30 ngày. Chủ hộp thư không bao giờ thấy mã này.',
  ]],
  ['Tin nào được công khai', [
    'Mọi tin mới đều là riêng tư. Một tin chỉ hiện công khai khi chủ hộp thư bật công khai cho loại tin đó và tự cho hiện tin đó.',
  ]],
  ['Khi một tin bị báo cáo', [
    'Khi chủ hộp thư báo cáo một tin, người quản trị Dear2027 đọc được nội dung tin đó, lý do và ghi chú báo cáo. Trang quản trị không cho biết ai gửi tin.',
  ]],
  ['Đọc câu hỏi thành tiếng', [
    'Chủ hộp thư có thể nghe câu hỏi. Khi đó, nội dung câu hỏi có thể được gửi tới một dịch vụ giọng nói bên ngoài, có thể nằm ngoài Việt Nam. Tên người gửi và tên chủ hộp thư không được gửi kèm.',
    'File giọng đọc bị xóa khi xóa tin, hoặc khi không ai nghe lại trong 30 ngày.',
  ]],
  ['Tài khoản', [
    'Link của bạn dùng chính username của bạn, nên ai có link đều thấy.',
    'Với username, hệ thống lưu username, email, tên hiển thị và mật khẩu đã băm. Email chỉ để giúp bạn lấy lại mật khẩu, và không hiện cho ai khác. Khi bạn yêu cầu đặt lại mật khẩu, địa chỉ email, username và link đặt lại được gửi qua Resend, một dịch vụ gửi mail nằm ngoài Việt Nam. Với Google, hệ thống chỉ nhận tên và mã tài khoản, không đọc Gmail hay Drive.',
    'Ảnh đại diện là tùy chọn. Ai có link của bạn cũng xem được ảnh này. Ảnh được cắt nhỏ trước khi lưu trên Cloudflare, và vị trí chụp trong file bị bỏ đi. Khi bạn đổi ảnh, gỡ ảnh hoặc xóa tài khoản, ảnh cũ bị xóa trong ít phút; máy đã xem ảnh có thể còn giữ bản tạm tối đa một ngày.',
    'Bạn xóa tài khoản lúc nào cũng được trong Cài đặt. Hộp thư và mọi tin trong đó sẽ bị xóa theo.',
    'Bản sao lưu được mã hóa giữ tối đa 7 ngày, nên dữ liệu đã xóa còn nằm trong đó tối đa chừng ấy.',
  ]],
  ['Trên máy của bạn', [
    'Trang dùng cookie để giữ đăng nhập và chống lạm dụng, và nhớ theme bạn chọn. Cloudflare Turnstile kiểm tra bạn không phải robot. Ảnh chia sẻ được vẽ ngay trên máy của bạn.',
  ]],
]

export default function Privacy() {
  const go = useNavigate()
  return (
    <Shell theme="day" level={2} back={() => (history.length > 1 ? go(-1) : go('/'))}>
      <article className="screen justify-start!">
        <Heading title="Quyền riêng tư" />
        {PARTS.map(([title, body]) => (
          <section key={title} className="msg">
            <h2 className="text-lg font-extrabold">{title}</h2>
            {body.map((p) => <p key={p} className="text-base leading-normal">{p}</p>)}
          </section>
        ))}
      </article>
    </Shell>
  )
}
