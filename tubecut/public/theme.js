// 첫 화면이 그려지기 전에 실행돼야 해서 번들에 넣지 않는다.
try {
  if (localStorage.getItem('theme') === 'dark') document.documentElement.classList.add('dark');
} catch {}
