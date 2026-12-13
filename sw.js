const CACHE = 'story-weaver-v6';

// 用相对路径：既能跑在 GitHub Pages 的 /ai-story/ 子目录，也能跑在本地根目录
const FILES = [
  './',
  './index.html',
  './ai-chat.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './js/director.js'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      // 单个文件失败（比如某个图标不存在）不要拖垮整个安装
      .then(c => Promise.all(FILES.map(f => c.add(f).catch(() => null))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== CACHE).map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== location.origin) return;

  const isDoc = req.mode === 'navigate' ||
    (req.headers.get('accept') || '').includes('text/html');

  // 页面和脚本：先联网拿新的，断网了才用缓存 —— 避免改了代码却看到旧界面
  if (isDoc || /\.js(\?|$)/.test(req.url)) {
    e.respondWith(
      fetch(req).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => null);
        return res;
      }).catch(() => caches.match(req).then(r => r || caches.match('./index.html')))
    );
    return;
  }

  // 静态资源：缓存优先
  e.respondWith(
    caches.match(req).then(r => r || fetch(req).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy)).catch(() => null);
      return res;
    }))
  );
});
