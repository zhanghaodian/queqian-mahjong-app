# 雀签 · 麻将整活纸条局

Node.js + Express 麻将随机规则抽签、多人扫码联机房、记分板与喝水惩罚转盘应用，已接入 **Google Cloud Firestore** 持久化房间与自定义规则，并支持一键部署到 **Google Cloud Run**。

## 功能特性

- **单机轮抽 & 多人扫码联机房**：支持 4 位房间号 / 扫码入座（最多 8 人）、SSE 实时同步、服务端暗牌隐私保护、重抽、亮牌与全场霸王条。
- **自定义规则库**：内置多套规则包，支持单条新增、批量导入、开关、编辑、删除与重置。
- **牌桌记分板 & 喝水惩罚转盘**：内置多人记分账本与自定义惩罚大转盘。
- **Cloud Firestore 持久化**：房间状态（`rooms`）、自定义规则（`custom_rules`）及内置规则开关/编辑（`app_settings/rule_overrides`）自动持久化至 Cloud Firestore；本地无云端凭证开发时自动回退至 `data/state.json`。

## 本地运行

```bash
npm install
npm start
```

默认监听 `PORT=8080`（可通过环境变量修改）。

## 环境变量

- `PORT`：服务监听端口（默认 `8080`）
- `GOOGLE_CLOUD_PROJECT`：Google Cloud 项目 ID
- `FIRESTORE_DATABASE_ID`：Cloud Firestore 数据库 ID（默认 `queqian-mahjong-db`）

## Cloud Run 部署示例

```bash
npm install
gcloud alpha run deploy queqian-mahjong \
  --source . --no-build --base-image=nodejs22 --run-upload \
  --region=asia-east1 --allow-unauthenticated \
  --set-env-vars="FIRESTORE_DATABASE_ID=queqian-mahjong-db,GOOGLE_CLOUD_PROJECT=<YOUR_PROJECT_ID>"
```
