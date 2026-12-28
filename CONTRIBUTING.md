# 参与贡献

感谢愿意改进这个插件。

## 提交 issue

- 请说明 DSH 版本、操作系统、复现步骤和期望结果。
- 涉及界面问题时，附上截图或界面文字会很有帮助。
- 请勿在 issue 中粘贴 API key、登录态、录音原文或个人信息。

## 提交 pull request

1. Fork 本仓库并创建分支。
2. 保持现有功能、界面分区和交互习惯，改动尽量聚焦。
3. 更新对应的测试和 README。
4. 在提交前运行：

   ```bash
   python3 -B tests/test_bundle_static.py
   node --test tests/host_routes.test.mjs tests/whisper_scan.test.mjs
   python3 -B -m unittest discover -s skill/tests -q
   ```

5. 在 PR 中说明改了什么、为什么改以及如何验证。

## 代码约定

- `client.js` 不使用十六进制或 `rgb()` 颜色，统一使用 DSH 语义变量。
- 中英文词条（`EN` / `ZH`）保持 key 一致。
- 不在界面中保留无用说明或装饰性元素。
