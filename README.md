# NEON HOOPS 2D

一款可以直接在本地浏览器运行的霓虹街球 1v1 游戏。你控制橙色 02 号球员，对抗电脑控制的紫色 11 号球员，率先得到 21 分即可获胜。

![NEON HOOPS 2D](public/og-2d.jpg)

## 操作方式

| 按键 | 动作 |
| --- | --- |
| `W` `A` `S` `D` | 移动球员 |
| `Shift` | 冲刺（消耗体力） |
| 长按 `Space`、松开 | 蓄力并投篮 |
| `E` | 防守时抢断 |
| `Enter` | 开始或重新开始比赛 |

手机和平板也提供屏幕虚拟按键。

## 本地运行

需要 [Node.js](https://nodejs.org/) 20.19 或更高版本。

```bash
git clone https://github.com/EEEric-hub/neon-hoops-2d.git
cd neon-hoops-2d
npm install
npm run dev
```

浏览器打开终端显示的地址，通常是 [http://localhost:5173](http://localhost:5173)。

## 构建正式版本

```bash
npm run build
npm run preview
```

构建后的静态文件位于 `dist/`，可以部署到 GitHub Pages、Vercel、Netlify 或任意静态文件服务器。

## 技术栈

- React 19
- TypeScript
- Vite 8
- Canvas 2D

游戏完全在浏览器本地运行，不依赖 GPT、登录服务、数据库或外部 API。最高分保存在浏览器的 `localStorage` 中。
