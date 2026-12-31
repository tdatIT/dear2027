import { useNavigate } from 'react-router'
import { useMe } from '../api/hooks'
import { PairArt } from '../components/Art'
import { Arrow } from '../components/icons'
import { Shell } from '../components/Shell'
import { Heading, Panel } from '../components/ui'

export default function Landing() {
  const go = useNavigate()
  const { data: me } = useMe()
  return (
    <Shell theme="night" hero burst top="float">
      <section className="screen">
        <div role="img" aria-label="2026 chuyển thành 2027" className="relative mt-[72px] flex items-center text-[112px] leading-none font-black tracking-[-.04em] min-[700px]:mt-0 min-[700px]:text-[168px]">
          <span>202</span>
          <span className="relative ml-2 h-[138px] w-[104px] min-[700px]:h-[196px] min-[700px]:w-[150px]">
            <span className="absolute top-[48%] left-[34%] rotate-[16deg] text-[#F0442E] opacity-90">6</span>
            <span className="glass absolute inset-0 flex -rotate-4 items-center justify-center rounded-[34px]">7</span>
          </span>
        </div>
        <PairArt />
        <div className="flex flex-col gap-[26px]">
          <Heading title="Tạm biệt 2026. Bạn muốn nghe gì cho năm mới?">
            Tạo hộp thư của riêng bạn, chia sẻ link và nhận lời chúc, câu hỏi từ mọi người.
          </Heading>
          <Panel gap={6}>
            {me ? (
              <button type="button" className="btn" onClick={() => go('/hop-thu')}>Mở hộp thư của tôi<Arrow /></button>
            ) : (
              <>
                <button type="button" className="btn" onClick={() => go('/dang-ky')}>Tạo hộp thư của tôi<Arrow /></button>
                <button type="button" className="btn-text" onClick={() => go('/dang-nhap')}>Tôi đã có tài khoản</button>
              </>
            )}
          </Panel>
        </div>
      </section>
    </Shell>
  )
}
