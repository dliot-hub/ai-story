# Comic Server - 电脑上跑，手机连 WiFi 看漫画
# 用法：右键 → 使用 PowerShell 运行
# 第一次运行如果报错：Set-ExecutionPolicy -Scope CurrentUser RemoteSigned

$PORT = 8888
$COMIC_DIR = Read-Host "漫画文件夹路径（比如 D:\漫画）"
if (-not (Test-Path $COMIC_DIR)) { Write-Host "路径不存在！"; pause; exit }

# 扫描漫画
$comics = @()
Get-ChildItem $COMIC_DIR -Filter *.zip,*.cbz | ForEach-Object {
    $comics += @{ id=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($_.Name)); name=$_.BaseName; path=$_.FullName; size=$_.Length }
}

# 启动服务器
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://+:$PORT/")
$listener.Start()
$ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch "Loopback" -and $_.IPAddress -notmatch "^169\." } | Select-Object -First 1).IPAddress
Write-Host ""
Write-Host "============================================"  -ForegroundColor Green
Write-Host "  漫画服务器已启动！" -ForegroundColor Green
Write-Host "  手机连同一个 WiFi，浏览器打开：" -ForegroundColor Yellow
Write-Host "  http://${ip}:${PORT}/" -ForegroundColor Cyan
Write-Host "  共 ${comics.Count} 本漫画" -ForegroundColor Green
Write-Host "  按 Ctrl+C 停止服务器" -ForegroundColor Gray
Write-Host "============================================"  -ForegroundColor Green
Write-Host ""

$htmlTemplate = @'
<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>Comic Server</title>
<style>:root{--bg:#0f0f1a;--surface:#1a1a2e;--accent:#c9a96e;--text:#e4e4ec;--text2:#8888a0;--border:#2a2a45;--radius:10px}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,sans-serif;background:var(--bg);color:var(--text);min-height:100vh}
.topbar{padding:12px 16px;background:var(--surface);border-bottom:1px solid var(--border);display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.topbar h1{font-size:1rem;color:var(--accent)}
.shelf{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px;padding:12px}
.book{cursor:pointer;transition:transform .15s}
.book:hover{transform:translateY(-2px)}
.cover{aspect-ratio:3/4;background:var(--surface);border-radius:var(--radius-sm);display:flex;align-items:center;justify-content:center;overflow:hidden;border:1px solid var(--border);font-size:2rem}
.cover img{width:100%;height:100%;object-fit:cover}
.info{padding:6px 2px}
.title{font-size:.82rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.meta{font-size:.68rem;color:var(--text2)}
.reader{display:none;position:fixed;top:0;left:0;right:0;bottom:0;background:#000;flex-direction:column;z-index:50}
.reader.open{display:flex}
.reader-top{padding:6px 12px;background:rgba(0,0,0,.8);display:flex;align-items:center;gap:8px;color:#ccc;font-size:.8rem;flex-shrink:0}
.reader-top button{background:none;border:1px solid #555;color:#ccc;padding:4px 10px;border-radius:4px;cursor:pointer;font-size:.75rem}
.reader-main{flex:1;display:flex;align-items:center;justify-content:center;overflow:hidden}
.reader-main.scroll{overflow-y:auto;display:block;padding:0}
.reader-main img{max-width:100%;max-height:100%;object-fit:contain}
.reader-main.scroll img{display:block;width:100%;height:auto}
.reader-progress{padding:8px 12px;background:rgba(0,0,0,.9);display:flex;align-items:center;gap:8px}
.reader-progress input{flex:1;accent-color:var(--accent)}
@media(max-width:768px){.shelf{grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px}}</style></head>
<body>
<div class="topbar"><h1>📖 Comic Server</h1><span style="font-size:.75rem;color:var(--text2)">COMIC_COUNT 本</span></div>
<div class="shelf" id="shelf">SHELF_PLACEHOLDER</div>
<div class="reader" id="reader">
<div class="reader-top"><button onclick="closeReader()">← 返回</button><span id="pageInfo"></span></div>
<div class="reader-main" id="readerMain"></div>
<div class="reader-progress"><span id="progLabel" style="color:#ccc;font-size:.72rem">0/0</span><input type="range" id="progBar" min="1" value="1" oninput="goTo(this.value)"></div>
</div>
<script>
let current={id:null,name:'',total:0,page:0,mode:'page'};
function openReader(id,name,total){current={id,name,total,page:0,mode:'page'};document.getElementById('reader').classList.add('open');document.getElementById('progBar').max=total;loadPage(0)}
function closeReader(){document.getElementById('reader').classList.remove('open');current.id=null}
function loadPage(n){current.page=Math.max(0,Math.min(n,current.total-1));document.getElementById('progBar').value=current.page+1;document.getElementById('progLabel').textContent=(current.page+1)+'/'+current.total;document.getElementById('pageInfo').textContent=current.name+' - '+(current.page+1)+'/'+current.total;const main=document.getElementById('readerMain');if(current.mode==='scroll'){let h='';for(let i=0;i<current.total;i++)h+='<div id=p_'+i+'></div>';main.innerHTML=h;main.classList.add('scroll');loadVisible();main.onscroll=loadVisible}else{main.classList.remove('scroll');main.innerHTML='<img src="/page/'+current.id+'/'+current.page+'" onload="preloadNext()" style="width:100%;height:100%" onclick="clickPage(event)">'}}
function preloadNext(){if(current.page+1<current.total){const p=new Image();p.src='/page/'+current.id+'/'+(current.page+1)}}
function loadVisible(){if(current.mode!=='scroll')return;for(let i=0;i<current.total;i++){const el=document.getElementById('p_'+i);if(!el||el.querySelector('img'))continue;const r=el.getBoundingClientRect();if(r.top<window.innerHeight*2&&r.bottom>-window.innerHeight){el.innerHTML='<img src="/page/'+current.id+'/'+i+'" style="width:100%;display:block">'}}}
function goTo(v){loadPage(parseInt(v)-1)}
function nextPage(){loadPage(current.page+1)}
function prevPage(){loadPage(current.page-1)}
function clickPage(e){const r=e.target.getBoundingClientRect();if(e.clientX-r.left>r.width*.65)nextPage();else if(e.clientX-r.left<r.width*.35)prevPage()}
function toggleMode(){current.mode=current.mode==='page'?'scroll':'page';loadPage(current.page)}
document.addEventListener('keydown',e=>{if(!current.id)return;if(e.key==='ArrowRight')nextPage();else if(e.key==='ArrowLeft')prevPage();else if(e.key==='Escape')closeReader();else if(e.key==='m')toggleMode()});
</script></body></html>
'@

while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $path = $ctx.Request.Url.AbsolutePath
    $resp = $ctx.Response

    try {
        if ($path -eq '/' -or $path -eq '/index.html') {
            $shelfHtml = ''
            foreach ($c in $comics) {
                $coverUrl = "/cover/$($c.id)/0"
                $shelfHtml += "<div class='book' onclick='openReader(`"$($c.id)`",`"$($c.name)`",999)'><div class='cover'><img src='$coverUrl' alt='' loading='lazy'></div><div class='info'><div class='title'>$($c.name)</div><div class='meta'>" + [math]::Round($c.size/1MB,1) + " MB</div></div></div>"
            }
            $html = $htmlTemplate.Replace('COMIC_COUNT', $comics.Count.ToString()).Replace('SHELF_PLACEHOLDER', $shelfHtml)
            $buf = [Text.Encoding]::UTF8.GetBytes($html)
            $resp.ContentType = "text/html; charset=utf-8"
            $resp.OutputStream.Write($buf, 0, $buf.Length)
        }
        elseif ($path -match '^/cover/([^/]+)/(\d+)$') {
            $comicId = $matches[1]
            $pageIdx = [int]$matches[2]
            $comic = $comics | Where-Object { $_.id -eq $comicId } | Select-Object -First 1
            if ($comic) {
                Add-Type -AssemblyName System.IO.Compression
                $zip = [System.IO.Compression.ZipFile]::OpenRead($comic.path)
                $imgs = @($zip.Entries | Where-Object { $_.Name -match '\.(png|jpg|jpeg|gif|webp|bmp)$' } | Sort-Object { $_.FullName })
                if ($pageIdx -lt $imgs.Count) {
                    $stream = $imgs[$pageIdx].Open()
                    $ms = New-Object System.IO.MemoryStream
                    $stream.CopyTo($ms)
                    $bytes = $ms.ToArray()
                    $stream.Close(); $ms.Close()
                    $ext = [System.IO.Path]::GetExtension($imgs[$pageIdx].Name).ToLower()
                    $mime = @{'.png'='image/png';'.jpg'='image/jpeg';'.jpeg'='image/jpeg';'.gif'='image/gif';'.webp'='image/webp';'.bmp'='image/bmp'}[$ext]
                    $resp.ContentType = $mime
                    $resp.OutputStream.Write($bytes, 0, $bytes.Length)
                }
                $zip.Dispose()
            }
        }
        elseif ($path -match '^/page/([^/]+)/(\d+)$') {
            $comicId = $matches[1]
            $pageIdx = [int]$matches[2]
            $comic = $comics | Where-Object { $_.id -eq $comicId } | Select-Object -First 1
            if ($comic) {
                Add-Type -AssemblyName System.IO.Compression
                $zip = [System.IO.Compression.ZipFile]::OpenRead($comic.path)
                $imgs = @($zip.Entries | Where-Object { $_.Name -match '\.(png|jpg|jpeg|gif|webp|bmp)$' } | Sort-Object { $_.FullName })
                if ($pageIdx -lt $imgs.Count) {
                    $stream = $imgs[$pageIdx].Open()
                    $ms = New-Object System.IO.MemoryStream
                    $stream.CopyTo($ms)
                    $bytes = $ms.ToArray()
                    $stream.Close(); $ms.Close()
                    $ext = [System.IO.Path]::GetExtension($imgs[$pageIdx].Name).ToLower()
                    $mime = @{'.png'='image/png';'.jpg'='image/jpeg';'.jpeg'='image/jpeg';'.gif'='image/gif';'.webp'='image/webp';'.bmp'='image/bmp'}[$ext]
                    $resp.ContentType = $mime
                    $resp.OutputStream.Write($bytes, 0, $bytes.Length)
                }
                $zip.Dispose()
            }
            if ($pageIdx -eq 0) {
                # 第一页拿到后更新页数
            }
        }
    } catch { Write-Host "Error: $_" -ForegroundColor Red }
    $resp.Close()
}
