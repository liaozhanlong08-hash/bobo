# 啵啵 · 无限泡泡纸

一个捏泡泡纸的解压小游戏。手机上点一点、划一划，电脑上用鼠标、键盘或手柄都能玩。

纯 HTML + CSS + JavaScript，没有依赖，不用构建，放到 GitHub Pages 就能直接玩。

**在线玩：https://liaozhanlong08-hash.github.io/bobo/**（手机、电脑直接打开链接就能玩）

## 怎么玩

| 设备 | 操作 |
| --- | --- |
| 手机 / 平板 | 点泡泡；按住滑过去连着捏；几根手指可以一起捏 |
| 鼠标 | 点击；按住拖动连着捏 |
| 手柄 | 摇杆自由移动，十字键一格一格跳；A / B / X / Y / 肩键 / 扳机都能捏，按住再推摇杆一路捏过去；Select 换一张；Start 开关声音。接几个手柄就有几个光标 |
| 键盘 | 方向键或 WASD 移动；空格 / 回车捏，按住空格再按方向键连着捏；N 换一张；M 静音 |

- 一张捏完自动换下一张。每张轮流换一款，形状和声音都不一样，再配上 8 种“口味”颜色中的一种：

  | 款式 | 形状 | 声音 |
  | --- | --- | --- |
  | 泡泡纸 | 圆泡泡 | 气泡膜的脆响加一点闷响 |
  | 爱心 | 爱心 | 水滴一样往上挑的“啵” |
  | 星星 | 星星 | 轻轻的“啵”加小铃铛，连着捏会沿五声音阶弹出旋律 |
  | 蜂巢 | 六边形 | 木头“笃”的一声，像敲木鱼 |
  | 小花 | 五瓣花 | 泡泡糖吹破的“啪” |
  | 彩虹硅胶 | 圆角方块，按行换彩虹色 | 硅胶按下去的空心“噗”，按下去是凹进去的坑 |

- 连着捏的时候音高会一点点升高。每一声都会随机一点音高和长短，捏多了也不会腻。声音带一点房间混响。
- 每捏满 100 个有彩蛋音效和彩纸，满 1000 个更热闹。
- 捏过的总数存在浏览器本地（localStorage）。
- 所有音效都是 Web Audio 现场合成的，没有音频文件。

## 本地运行

```bash
cd bobo
python3 -m http.server 8000
# 浏览器打开 http://localhost:8000
```

手柄 API 只在 https 或 localhost 下可用，所以建议用本地服务器打开，而不是直接双击 `index.html`。

## 部署到 GitHub Pages

1. 新建一个 GitHub 仓库，把这个文件夹里的内容推到 `main` 分支。
2. 仓库 **Settings → Pages → Build and deployment**，Source 选 **Deploy from a branch**，分支选 `main`，目录选 `/ (root)`。
3. 等一两分钟，打开 `https://<用户名>.github.io/<仓库名>/`。

## 震动和声音

- **安卓手机**：用 Vibration API，每捏一个震 28 毫秒（太短的话很多手机的马达转不起来）。
- **iPhone**：iOS 没有 Vibration API。网页唯一能触发的震动，是系统原生开关被拨动时的“哒”一下（iOS 18 起）。iOS 26.5 起只有手指直接点到开关才会震，用代码模拟点击不行。所以游戏在泡泡纸上盖了一层看不见的原生开关：点一下泡泡，手指松开时会震一下。**滑动连捏在 iPhone 上没有震动**，这是系统的限制：iOS 只在手指直接点到开关时才震，滑过去不算点。快速连点每一下都会震。另外要打开 设置 → 声音与触感 → 系统触感反馈。iOS 17 及更早的版本没有震动。iPhone 打开静音开关时网页没有声音。
- **手柄**：Chrome / Edge 支持手柄震动（`vibrationActuator`），其他浏览器会安静地跳过。
- 浏览器要求先有一次点击或按键才能出声。只用手柄开始时，如果没有声音，左下角会提示点一下屏幕。

右下角三个按钮：声音开关、震动开关、换一张。

## 文件

```
index.html              页面结构和开始界面
style.css               样式（贴纸风格的界面）
game.js                 游戏逻辑：Canvas 画面、合成音效、触屏 / 手柄 / 键盘输入、震动
favicon.svg             图标
fonts/                  站酷快乐体的子集（约 56 KB），授权见 fonts/OFL.txt
tools/subset-font.py    改了中文文案后，用它重新生成字体子集
```

## 字体

界面字体是 [站酷快乐体](https://github.com/google/fonts/tree/main/ofl/zcoolkuaile)，SIL Open Font License 1.1。为了加载快，只保留了页面里用到的字。改了 `index.html` 或 `game.js` 里的中文以后，新字会先用系统字体显示；想让它也用快乐体，重新生成一次：

```bash
pip install fonttools brotli
python tools/subset-font.py path/to/ZCOOLKuaiLe-Regular.ttf
```
