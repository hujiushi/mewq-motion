# MewQ Motion 桌面端参考视频分析

Windows 上需要 Git、uv、FFmpeg 和 FFprobe。确保从启动桌面应用的用户环境中能运行这些命令。安装脚本会创建独立的 Python 3.12 环境，安装固定提交的 [rea-video](https://github.com/JuneYaooo/rea-video/tree/951275620a906f2aa16bd071af1c50aecc89be0d)。首次安装需要联网。

从仓库根目录运行以下命令，为本地源码版安装依赖。

```powershell
.\scripts\install-rea-video.ps1 -Development
```

对于包含此功能的 Windows 安装版，请以使用该应用的用户身份运行以下命令。运行环境位于用户目录下的 `.mewq-motion/tools/rea-video`，不随应用安装包分发。

```powershell
.\scripts\install-rea-video.ps1
```

需要画面文字识别、音源分离和语音转写时，可在安装时增加以下选项。安装版省略 `-Development`。

```powershell
.\scripts\install-rea-video.ps1 -Development -OCR -AudioModels
```

`-OCR` 安装 RapidOCR，需要支持 `uv pip install --excludes` 的 uv 版本。`-AudioModels` 会安装语音识别依赖并下载约 380 MB 的人声、音效及语音识别模型。如已缓存模型，可用 `-ASR` 只安装识别依赖。默认模型目录为 `~/.cache/rea-video/models`。自定义路径时，请确保安装和启动应用时使用同一 `REA_VIDEO_MODELS`。模型缺失时，桌面端会跳过相应增强步骤。

## 验证桌面端

同一窗口保留最近三个参考草稿的本机文件句柄及已完成的快速或精细分析。切换页面会取消未完成的精细分析。返回后需要重新勾选工程路径共享。关闭窗口后授权失效，磁盘上的工程仍保留在用户目录下的 `.mewq-motion/references`。

重新启动桌面端，在项目的「参考复刻」中从磁盘选择视频。恢复旧草稿时若无法读取本机路径，请重新选择文件。

- 快速模式使用 `survey --no-vlm` 生成首轮总览。展开预览检查按时间排列的编号图片。总览不含声音。
- 精细模式点击开始分析，完成后打开工程，检查 `breakdown.json` 与 `storyboard.jpg`。代码预览适用于能重建的图形场景。布局评分衡量图形匹配程度，无法评价剧情、音质和整体还原度。

生成时，工作台会把画面总览和时间信息发给所选模型。原片附件须单独勾选并符合上传限制。若允许本机 Agent 访问工程，还会发送工程路径，Agent 可读取原片、提取的画面、转写和工程文件。仅在可信的本机环境使用此选项。工程含本机路径及可能涉及隐私的媒体，避免整包公开分享。

## 多轮复核与预检

使用支持读图及本机工具的 Agent，并确保系统 Python 3 可通过 `python` 启动。Agent 在工程目录运行 `python -I mewq-run.py survey`，按返回的任务逐轮看图、填答并检查时间轴。重新拆解和逐镜复核后，以最新 `breakdown.json` 为准。首次分析的 `summary.json` 和 `preview.mp4` 可能仍保留旧数据。执行 `compare` 需要工程根目录中的 `draft.mp4`。不要从不受信任的来源运行工程脚本。

安装时添加 `-Capsule` 可以安装固定版本的 Capsule Cinema 本地预检工具，也可通过 `CAPSULE_CINEMA_ROOT` 指定可信安装目录。没有专用运行环境时，只调用上游的离线任务和输出路径校验，不检查生成服务账号及额度。`remake-plan` 创建 `remake/jobs.json`，工程入口将 `remake-run` 固定为 `--dry-run`。预检不会生成视频。未安装时仍可进行本地分析、剪辑与代码制作。

分发上游组件时保留 [许可证](../../scripts/third-party/rea-video/LICENSE) 与 [署名](../../scripts/third-party/rea-video/NOTICE)。
