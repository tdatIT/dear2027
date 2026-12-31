import { useNavigate } from 'react-router'
import { Art } from '../components/Art'
import { Arrow } from '../components/icons'
import { Shell } from '../components/Shell'
import { Heading, Panel } from '../components/ui'

export default function NotFound({ profile }: { profile?: boolean }) {
  const go = useNavigate()
  return (
    <Shell theme="night" level={1}>
      <section className="screen">
        <Heading title={profile ? 'Không tìm thấy hộp thư này' : 'Không tìm thấy trang này'}>
          {profile ? 'Link có thể bị gõ thiếu, hoặc chủ hộp thư đã xóa tài khoản.' : 'Bạn kiểm tra lại đường dẫn nhé.'}
        </Heading>
        <Art kind="horse" />
        <Panel><button type="button" className="btn" onClick={() => go('/')}>Về trang đầu<Arrow /></button></Panel>
      </section>
    </Shell>
  )
}
