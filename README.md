# Angry Birds 3D · 愤怒的小鸟 3D（Blender + Three.js）

基于 **Blender 5.3.1** 程序化建模渲染 + **Three.js** + **cannon-es** 3D 物理引擎打造的 3D 版《愤怒的小鸟》。

![整体微缩场景渲染](renders/hero_diorama.png)

## 特色亮点

- **全套 Blender 5.3.1 程序化 3D 资产**：通过 [blender/generate_assets.py](blender/generate_assets.py) 自动生成 8 张 PBR 贴图与 27 个 `.glb` 模型，涵盖 3 种小鸟、3 种绿猪、雕木弹弓与皮革兜、木/冰/石/TNT 积木、自然场景道具以及 4 种 3D 碰撞碎片。
- **真实 3D 物理与碎片击飞特效**：积木倒塌碎裂时迸发 3D 木屑、冰晶、碎石与彩色羽毛，伴随弹性反弹、冲击波、火球浓烟、钢盔猪头盔受击飞脱、TNT 连锁爆破与镜头震动。
- **3 个立体关卡**：
  1. `绿野木屋`（木石哨塔 + 冰窗 + TNT）
  2. `冰晶双塔`（双塔连桥 + 钢盔猪 + 连锁 TNT）
  3. `猪王堡垒`（三层石木冰要塞 + 猪王亲征）
- **纯 Web Audio 合成音效**：零外部音频文件依赖，内置皮筋拉扯、弹射、鸟鸣、碎木/碎冰/撞石、爆破和胜利音效。

![全角色与积木棚拍合影](renders/character_lineup.png)

## 快速开始

```bash
npm install
npm run dev
```

打开浏览器访问 `http://localhost:5173` 即可开始游玩。

## 操作说明

- **拖拽发射**：按住弹弓上的小鸟向后/向下拖拽蓄力，松手发射（实时显示发光 3D 抛物线和落点环）
- **左右瞄准**：`A` / `D`、方向键 `←` / `→`，或拖动底部「左右瞄准」滑块
- **空中技能**：飞行中点击画面或按 `Space`
  - **怒红鸟**：均衡重击
  - **闪电黄**：极速冲刺撞穿木板
  - **炸弹黑**：手动引爆（未触发则在首次碰撞后闪红自动引爆）
- **视角切换**：空白处拖拽自由旋转视角，或按 `1` / `2` / `3` 切换「弹弓视角 / 全景俯瞰 / 城堡特写」
- **快速重玩**：按 `R`

## 重新生成 Blender 模型与渲染图

本机安装 Blender（macOS 默认路径 `/Applications/Blender.app`）后运行：

```bash
npm run assets
```

将重新生成 `blender/textures/`、`public/models/*.glb`、`blender/angry_birds_diorama.blend` 以及 `renders/*.png`。

## 生产构建

```bash
npm run build
```
