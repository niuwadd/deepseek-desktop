# DeepSeek Harness Desktop

将 DeepSeek Harness 打包成开箱即用的桌面应用。

DeepSeek 官方目前通过命令行启动本地 Web UI。这个项目在官方 DeepSeek Harness 的基础上增加了 Tauri 桌面外壳，负责启动和管理本地 Harness 服务，让用户无需配置 Node.js 或执行任何命令，即可直接使用。

## 主要功能

- 将 DeepSeek Harness 打包为原生桌面应用，开箱即用
- 自动启动并管理本地 Harness 服务，无需安装 Node.js 或运行命令
- 系统托盘驻留：关闭窗口即隐藏到托盘，运行时常驻，再次打开瞬时
- 任务完成时弹出桌面通知（窗口隐藏时），后台跑任务不遗漏
- 开箱启用官方自修改工具集，可用自然语言现场生成插件
- 保留官方 Harness 的全部插件化能力与本地 Web UI
- 应用数据与 Harness 服务均运行在本地

## 下载

| 平台 | 支持情况 |
| --- | --- |
| Windows x64 | 支持 |
| macOS | 计划支持 |

前往 GitHub Releases 下载最新版本。

## 界面预览

![界面预览](assets/desktop-preview.png)

## 与官方项目的关系

本项目基于 [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) 构建，官方源码以 git submodule 形式引入并钉在固定 commit，本仓库不修改其任何文件。

DeepSeek Harness 的核心能力、插件系统和 Web UI 均来自官方项目。本项目主要负责：

- Tauri 桌面封装
- 本地服务生命周期管理
- 桌面窗口与系统托盘集成
- 桌面通知与自然语言插件入口
- Windows 安装包构建与发布

如果你希望通过命令行运行 Harness，或参与核心功能开发，请优先查看官方仓库。

## 从源码构建

构建需要 Node.js 22+、pnpm 与 Rust。

```sh
git clone --recurse-submodules <repo-url>
cd deepseek-harness && pnpm install && pnpm run build   # 构建官方 Harness 与前端
cd ..
node desktop/scripts/package-runtime.mjs                 # 打包便携 Node 与运行时闭包
cd desktop && npm install && npx tauri build             # 产出 Windows 安装包
```

安装包位于 `desktop/src-tauri/target/release/bundle/nsis/`。

## License

本项目遵循 [MIT License](LICENSE)。

> 本项目是基于 DeepSeek Harness 构建的社区桌面版本，并非 DeepSeek 官方产品。
