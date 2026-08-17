# DeepSeek Harness Desktop

Package DeepSeek Harness into an out-of-the-box desktop application.

DeepSeek Harness is currently launched through a command line and a local Web UI. This project adds a Tauri desktop shell on top of the official DeepSeek Harness, responsible for starting and managing the local Harness service, so users can get going without installing Node.js or running any commands.

## Features

- Packages DeepSeek Harness as a native desktop application, ready out of the box
- Starts and manages the local Harness service automatically; no Node.js install or commands required
- System-tray resident: closing the window hides it to the tray, the runtime stays alive, and reopening is instant
- Desktop notification when a task finishes (while the window is hidden)
- Enables the official self-modification toolset out of the box, so plugins can be authored with natural language
- Keeps the full plugin system and the local Web UI of the official Harness
- Application data and the Harness service all run locally

## Download

| Platform | Status |
| --- | --- |
| Windows x64 | Supported |
| macOS | Planned |

Download the latest release from GitHub Releases.

## Preview

![Preview](assets/desktop-preview.png)

## Relationship with the official project

This project is built on [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness). The official source is pulled in as a git submodule pinned to a fixed commit, and this repository does not modify any of its files.

The core capabilities, plugin system, and Web UI come from the official project. This project is responsible for:

- The Tauri desktop wrapper
- Local service lifecycle management
- Desktop window and system-tray integration
- Desktop notifications and the natural-language plugin entry point
- Building and publishing the Windows installer

If you prefer to run Harness from the command line, or want to contribute to core development, see the official repository first.

## Building from source

Building requires Node.js 22+, pnpm, and Rust.

```sh
git clone --recurse-submodules <repo-url>
cd deepseek-harness && pnpm install && pnpm run build   # build the official Harness and frontend
cd ..
node desktop/scripts/package-runtime.mjs                 # package portable Node and the runtime closure
cd desktop && npm install && npx tauri build             # produce the Windows installer
```

The installer lands in `desktop/src-tauri/target/release/bundle/nsis/`.

## License

This project is licensed under the [MIT License](LICENSE).

> This project is a community desktop build on top of DeepSeek Harness, not an official DeepSeek product.
