# Jace's Home

> 这是我的个人主页，访问地址 <https://jaceyi.com>

## 本地预览

项目是纯静态站点，不需要安装依赖，直接用 Node 起一个本地服务器即可：

```bash
node dev-server.js        # 默认 http://localhost:3000
node dev-server.js 8080   # 指定端口，也可用 PORT 环境变量
```

服务器以项目根目录为站点根目录，页面里的 `/static/...` 绝对路径可以正常加载；请求目录会返回该目录下的 `index.html`（如 `/wechat`），请求不存在的路径会返回 `404.html`。

## 找不同关卡预览

运行本地服务器后，打开 <http://localhost:3000/spot/?preview=1>，可以直接选择任意关卡。页顶显示当前图鉴版本。普通游玩入口为 `/spot/`。本机与线上都从 R2 的 `cloud/` 读取图鉴、封面、关卡图、字体和声音。预览存档仅在当前标签页的预览会话中使用。

1. 在本站仓库的 [spot/cloud](spot/cloud/) 里准备完整 A/B 图、封面和 `catalog.json`。这里保存与上传包相同的可编辑文件。每批资源递增图鉴的 `version`，替换图片使用新文件名。
2. 把整个 `cloud` 文件夹拖到 R2 桶根目录。上传完成后刷新 <https://jaceyi.com/spot/?preview=1>，核对版本并选择新关卡。R2 已允许 `https://jaceyi.com`、`https://jaceyi.github.io` 以及本机 `localhost`、`127.0.0.1` 的 3000、43679 端口读取素材。
3. 支持 `cloud/catalog.json` 的小游戏客户端发布后，把验证过的同一文件夹拖到微信云存储根目录。首次切换时，包内版本号须高于原图鉴版本。旧客户端从根目录读取 `catalog.json`，要让旧版本也收到更新，就将 `cloud/` 里的内容上传到微信云存储根目录。正式环境先传新增图片，最后覆盖清单，可避免玩家打开尚未传完的关卡。

设计或更新画卷时，参见[关卡美术标准](spot/关卡美术标准.md)。每关保留和重绘的差异记录在[关卡审校表](spot/关卡审校.json)。

把本站和 `tabby-spots` 放在同一级目录。修改小游戏代码、字体或音效后，在本站仓库根目录运行 `node spot/sync-runtime.cjs`，更新网页运行代码，并把字体、声音和站点图标放进资源包。日常新增关卡只需更新资源包。
