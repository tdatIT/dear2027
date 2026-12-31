// Sets the theme before the first paint so the colours do not flash. Without a choice, each screen has its own default.
;(function () {
  var saved = null
  try {
    saved = localStorage.getItem('dear2027.theme')
  } catch {}
  var day = saved ? saved === 'day' : /\/(hop-thu|cai-dat|rieng-tu)(\/|$)/.test(location.pathname)
  document.documentElement.dataset.theme = day ? 'day' : 'night'
})()
