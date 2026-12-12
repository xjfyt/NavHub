# 本机试用和维护

在 NavHub 仓库根目录执行下列命令。已安装到 Codex 的用户技能可直接通过 `$navhub` 调用。如需让技能随 Git 更新，在仓库根目录创建软链接，已有同名安装时先核对来源。也可以复制完整的 `skills/navhub` 目录。新对话中检查技能是否可用。

```sh
dest="${CODEX_HOME:-$HOME/.codex}/skills"
mkdir -p "$dest"
if [ ! -e "$dest/navhub" ] && [ ! -L "$dest/navhub" ]; then
  ln -s "$PWD/skills/navhub" "$dest/navhub"
fi
python3 -B "$dest/navhub/scripts/navhub.py" resources 偏好
```

首次配置执行 `python3 -B "$dest/navhub/scripts/navhub.py" init`，在「偏好设置 → API Key」创建 Key，将两行配置保存到 `~/.navhub.env`。安装与离线测试无需凭据。

## 从自然语言验收

> $navhub 只在本机的一次性测试实例中，新建「研发专注」深色场景。把上海时钟、GitHub 和文档 https://docs.example.test/ 放到「研发常用」，固定 GitHub 到 Dock。分类按 user 角色只读推送，核对匿名用户看不到。再执行一遍，确认没有重复。

预期是场景引用新组的真实 ID，时钟使用 Asia/Shanghai，两个网站分别用内置品牌和文字，Dock 固定 GitHub。普通成员有只读权限，匿名视图中无该组。第二次执行的 changes 与 applied 均为空。重建实例后测试数据会消失，应在同一子进程内完成两次操作。在没有额外测试账号时，区分“核对推送字段”和“已用收件人身份实测”。

## 自动测试

```sh
# 完全离线，覆盖业务路由索引、Key 范围、普通用户权限、预演、写入中断和备份等
python3 -B -m unittest discover -s skills/navhub/tests

# 真实后端，需 Rust 和本机 Docker
python3 scripts/test-navhub-skill-local.py

# 临时 OIDC 提供商与普通成员，另需 Python cryptography
python3 scripts/test-navhub-skill-local.py -- python3 -B skills/navhub/tests/oidc.py

# 浏览器显示与刷新，先按仓库说明安装前端依赖并构建 frontend/dist
# 默认用 Edge，已安装 Chrome 时可在命令前设置 BROWSER_CHANNEL=chrome
python3 scripts/test-navhub-skill-local.py -- node scripts/test-navhub-skill-ui.mjs
```

运行器在独立临时目录建立账号、创建个人测试 Key 和独立配置文件，使用回环地址、随机端口的 PostgreSQL 15 与 Redis 7，不启动服务探测、对象存储或外发通知。结束时清理临时实例、容器和测试数据。首次使用可能要下载镜像或构建依赖。上传素材另需配置独立 S3 测试桶。

把自定义子命令放在 `--` 后，命令内须显式指定 `--env "$NAVHUB_TEST_ENV"`。如果要写入，把 `--backup-dir` 也指向临时目录。示例只读取临时实例。

```sh
python3 scripts/test-navhub-skill-local.py -- sh -ec '
  python3 -B skills/navhub/scripts/navhub.py --env "$NAVHUB_TEST_ENV" inspect
'
```

## 更新目录和接口

- 新增品牌或组件后，在安装了前端依赖的仓库运行 `node scripts/update-navhub-catalog.mjs`。用 `node scripts/update-navhub-catalog.mjs --check` 核对注册表和 SVG 文件。改变尺寸或样式枚举时同步检查 `scripts/plan.py` 中的取值。
- [业务接口索引](resources.md) 同时供 `nh resources` 使用。离线测试对比后端路由和表格中的操作，排除登录会话、采集器上报与非业务路径。新增接口时保持表格的四列结构，人工核对请求结构、权限、前端读写行为与部署版本。为变更补充离线回归用例，再跑对应隔离测试。涉及发布或通知用测试替身，避免外发。
- 修改技能后运行 `python3 "${CODEX_HOME:-$HOME/.codex}/skills/.system/skill-creator/scripts/quick_validate.py" skills/navhub`。这是结构校验，业务行为由上面的测试验证。
