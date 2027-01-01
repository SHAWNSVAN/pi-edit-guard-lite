# pi-edit-guard-lite

[English](README.md) | 简体中文

一个仅做诊断的 Pi 扩展：为失败的 `edit` 工具结果补充提示。它保留 Pi 原生
`edit` 工具，不修改文件，也不会自动重试。

## 功能

- **仅做诊断。** 监听失败的 `edit` 调用的 `tool_result`，追加
  `[pi-edit-guard-lite]` 诊断块。不替换 `edit`、不写文件、不重试编辑，也不保存
  撤销历史。
- **保留原始错误。** 原始错误内容仍在最前面，`isError` 保持 `true`。
- **已应用检测。** 当文件已包含请求的 `newText` 且不再包含 `oldText` 时，提示
  该编辑已应用。
- **最接近候选。** 对其余编辑，将 `oldText` 的第一条非空行与文件中的非空行比较；
  相似度至少 0.5 时报告最接近的候选及行号，否则报告无匹配。
- **缺失文件提示。** 解析后的目标文件不存在时，报告缺失路径。
- **仅诊断普通文件。** 目录、FIFO 及无法读取的路径不追加诊断，原生错误保持不变。
- **无副作用。** 不需要配置，不发起网络请求、不启动子进程、不保存持久状态。
  成功的 `edit` 结果原样返回。

## 安装

从 npm 安装：

```bash
pi install npm:@shawn-svan/pi-edit-guard-lite
```

或从 GitHub 安装：

```bash
pi install git:github.com/SHAWNSVAN/pi-edit-guard-lite
```

或从本地 checkout 安装：

```bash
pi install .
```

只使用其中一个来源。安装后对已打开的会话执行 `/reload`，或重启 Pi。

## 要求

- Pi coding agent，使用 `@earendil-works/pi-coding-agent >=0.87.1`。
- 测试命令需要支持 `--experimental-strip-types` 的 Node.js。扩展本身除 Pi 外
  没有外部运行时依赖。

## 用法

无需配置或命令。`edit` 调用失败时，Pi 的原始错误后会追加诊断块：

```text
[pi-edit-guard-lite]
edits[0]: already applied (the file contains the requested newText and not the oldText).
```

对于未匹配的编辑，会报告最接近的候选；如果没有足够接近的行，则报告无匹配：

```text
[pi-edit-guard-lite]
edits[0]: closest candidate at line 12: const value = 42;
```

文件存在时，多编辑调用中的每个编辑会分别诊断。成功的编辑不受影响。

## 上游与 fork 改动

本扩展为独立实现，没有上游仓库，其行为直接在本仓库维护。失败诊断的思路参考了
[`pi-edit-guard`](https://github.com/k0valik/pi-edit-guard)（MIT）；与该项目的
做法不同，本扩展不替换 Pi 的 `edit` 工具，也不保存撤销历史。

## 开发

运行测试套件：

```bash
npm test
```

测试使用临时目录，不会修改真实的 Pi 配置。

## 许可证

MIT。
