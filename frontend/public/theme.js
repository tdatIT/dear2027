// Đặt theme trước khi vẽ trang để không nháy màu. Chưa chọn thì theo mặc định của từng màn.
;(function () {
  var saved = null
  try {
    saved = localStorage.getItem('dear2027.theme')
  } catch {}
  var day = saved ? saved === 'day' : /\/(hop-thu|cai-dat|rieng-tu)(\/|$)/.test(location.pathname)
  document.documentElement.dataset.theme = day ? 'day' : 'night'
})()
