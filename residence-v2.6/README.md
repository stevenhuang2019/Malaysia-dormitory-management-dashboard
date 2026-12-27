# 马来西亚住宿指挥中心 2.2

中文响应式住宿管理演示，支持房态总览、申请审核、排队匹配、到期预警、日报和 CSV 批量导入导出。通知仅保留可选邮件。

## 本机运行

需要 Node.js 24 和 Corepack。

```sh
corepack pnpm install --frozen-lockfile
node server.js
```

访问 http://127.0.0.1:3000 。默认使用本地文件和模拟数据。首次启动设置 INITIAL_DATA=empty 可使用空台账。已有数据不会被清空。

```sh
node --test
node scripts/backup.js
```

## 功能

- 总览展示房态、超期提醒及近期入住，支持大屏模式。
- 员工提交住宿申请，管理员审核并确认房间。
- 排队按时间及房源条件计算匹配建议，确认后分配。
- 支持提前 1 至 2 天预警、超期提示、日报下载。
- CSV 支持 Excel 打开，导入先校验，每批最多 300 行。
- 公寓及房型可配置，长期人员可记录多次离境。
- 可选 Resend 邮件推送，需配置 RESEND_API_KEY 和 MAIL_FROM。

## 免费试运行

建议评估 Render 免费 Web Service 搭配 Supabase 免费 PostgreSQL。应用支持 DATABASE_URL，设置 REQUIRE_DATABASE=true 可要求数据库可用。部署步骤和限制见《免费方案与部署说明.md》。

免费服务会休眠，定时邮件不保证准点。免费数据库也可能暂停。现有网页尚未实现员工与管理员登录区分，仅可使用模拟数据。正式员工资料上线前需完成身份与角色、数据管理和验收。

详细流程见《开发流程与验收清单.md》。
