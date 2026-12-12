# 壁纸首屏与缓存

> **对应代码**
> - `frontend/index.html` — 首屏预加载
> - `frontend/src/components/Background.tsx` — 解码、重试和交叉淡入
> - `frontend/src/hooks/useWallpaperPlayback.ts` — 本机播放偏好
> - `frontend/src/constants/wallpapers.ts` — 内置视频清单与来源
> - `frontend/public/wallpapers/CREDITS.txt` — 随发行包提供的素材署名
> - `backend/src/handlers/wallpaper_preview.rs` — 预览和小屏图
> - `backend/src/tasks.rs` — 后台预热
>
> **维护提示** — 更改媒体类型、尺寸上限、缓存期限或回退路径时更新
> **最后验证** — 2026-12-12（本地 S3 兼容服务、三张公开图片与 Edge 下四段内置视频的播放和静态回退）

## 一、显示顺序

首次无可用缓存时显示主题渐变。随机模式按用户、媒体类型和来源检查最近一次成功的壁纸。固定模式读取当前选择。可用时先预加载缩略图，避免把已过期的对象存储签名链接当作永久地址。切换时保留原画面，等图片解码成功或视频能显示首帧再切换。

视频优先用已有海报。对允许画布读取的本地上传视频，播放后在当前标签页暂存一张不超过 320 × 240 的 JPEG。刷新同一视频时可用。跨域重定向受浏览器限制，可能无法截图。首次播放无海报的视频仍需等待视频首帧。

## 二、两种图片尺寸

| 路径 | 用途 | 策略 |
|---|---|---|
| `/api/wallpapers/{id}/preview` | 首屏占位、后台列表 | JPEG，最长 480 × 360，保持比例 |
| 同路径附 `?size=screen` | 小屏或浏览器启用省流 | 最长边 1920，按需生成，无放大，失败回退原图 |
| `/uploads/{key}` | 原图 | 同源稳定路径，对象存储地址可重新签名 |

小屏条件是浏览器视口长边不超过 1024 CSS 像素。只有采用本地预览接口的资源使用小屏变体。已有独立缩略图、外站直链和未入库文件可能继续走原地址。显示版本根据加载时的视口选择。

## 三、运行边界

仅处理已启用、未过期、有存储键且源文件不超过 24 MiB 的可解码图片。宽高各限 10000 像素，解码器分配上限 128 MiB。同时最多两个解码任务。小图按需生成，也会每 15 秒预热至多四张。缓存记录随壁纸删除级联清理，源键变化后重新生成。服务端失败可记录一小时后再试。检查数据库体积时应包含派生图。

```sql
SELECT count(jpeg) AS previews, count(screen_jpeg) AS screens,
       pg_size_pretty(pg_total_relation_size('wallpaper_previews')) AS disk
FROM wallpaper_previews;
```

访问缓慢时先对比 Network 中预览、原图和重定向的下载与解码耗时，检查 S3 对浏览器是否可达、后台预览计数及文件格式。高带宽不能消除解码和重定向等待。

## 四、内置动态壁纸

在「设置 → 背景与壁纸 → 内置动态壁纸」点选封面，使用播放器预览，点击「应用此壁纸」固定选择。需要轮换时，先将「壁纸来源」设为「内置动态壁纸」，再打开「自动轮换」。仅静态模式轮换这四段视频的首帧。升级保留已有选择。GitHub Pages 演示默认显示「落日湖光」，右键桌面空白处选择「切换动态壁纸」可逐张体验。

| 名称 | 文件 | 时长 | 视频大小 | 画面来源 |
|---|---|---:|---:|---|
| 林海极光 | `aurora.mp4` | 22 秒 | 4.63 MiB | [NASA / Mike Toillion，阿拉斯加极光延时摄影](https://svs.gsfc.nasa.gov/15077/) |
| 落日湖光 | `sea.mp4` | 14 秒 | 1.59 MiB | NavHub 原创程序动画，MIT |
| 紫蓝流光 | `glass.mp4` | 14 秒 | 2.24 MiB | NavHub 原创程序动画，MIT |
| 南极上空 | `orbit.mp4` | 14 秒 | 1.76 MiB | [Earth Science and Remote Sensing Unit, NASA Johnson Space Center，国际空间站南极光影像](https://svs.gsfc.nasa.gov/31281/) |

两段 NASA 影像按 [NASA SVS 公开使用说明](https://science.nasa.gov/svs/svs-faq/)和 [NASA 媒体使用指引](https://www.nasa.gov/nasa-brand-center/images-and-media/)选用。素材经过截取、裁切、降噪、变速和首尾交叉淡化，仅作装饰，未保留音轨。NASA 未背书本项目。替换素材时须核对单项署名和许可，更新来源字段及随包署名。

文件随前端部署，使用 Vite 的 `BASE_URL` 支持子目录托管，无需连接 NASA 或配置对象存储。四段 MP4 均为 H.264、24 fps、无音轨，首帧 JPEG 每张不足 60 KiB。设置列表只请求图片，应用壁纸后才自动播放视频。切到后台暂停，恢复可见后继续。浏览器若阻止自动播放，背景保留静态画面。

「本机动态壁纸播放」默认跟随系统。开启减少动态效果或浏览器报告省流时，内置壁纸只加载海报。无海报的外部视频仍需加载首帧。选择「自动播放」或「暂停播放」可以覆盖自动判断。偏好保存在该浏览器当前站点的 `navhub_wallpaper_playback`，不写入账户配置。

![背景与壁纸中的内置动画](../../assets/navhub-wallpaper-library.png)

---
- [返回文档中心](../../README.md)
