# 苏州大学学生宿舍管理系统

数据库系统设计实验四做的一个小项目，主要用来管理学生宿舍相关数据。页面部分用 HTML、CSS、JavaScript 写，后端用 Node.js 提供接口，数据库只使用 SQL Server。

## 功能

目前做了这些模块：

- 总览：查看校区、学院、学生、宿舍楼、房间、床位等统计数据。
- 学生住宿：查询学生住宿信息，维护学生资料，登记入住。
- 宿舍楼和房间：维护宿舍楼、宿管、房间和床位信息。
- 维修报修：登记维修单，并更新处理状态。
- 调宿申请：记录学生调宿申请和处理结果。
- 电费缴费：按房间记录空调用电费、照明用电费和缴费状态。
- 访客登记：记录访客进入和离开时间。
- 宿舍公告：发布和撤回宿舍通知。

## 使用的技术

- 前端：HTML、CSS、JavaScript
- 后端：Node.js
- 数据库：SQL Server
- 数据库连接依赖：`mssql`、`msnodesqlv8`

## 文件说明

```text
db/             SQL Server 建库、查询、存储过程和触发器脚本
public/         前端页面和样式文件
scripts/        生成实验数据用的脚本
server.js       后端服务入口
package.json    项目依赖和启动命令
```

## 数据库

数据库名是 `SUDA_DormitoryDB`。在 SQL Server Management Studio 中按下面顺序执行脚本：

1. `db/sqlserver_schema.sql`：创建数据库和各张表。
2. `db/sqlserver_programming.sql`：创建触发器和存储过程。
3. `db/sqlserver_seed_full.sql`：插入实验数据。
4. `db/sqlserver_queries.sql`：实验中用到的查询语句。

主要表包括校区、学院、宿管、宿舍楼、房间、学生、入住记录、维修单、调宿申请、电费账单、访客记录和操作日志。

## 运行

先安装依赖：

```bash
npm install
```

再启动项目：

```bash
npm start
```

浏览器打开：

```text
http://localhost:3000
```

默认登录账号：

```text
用户名：admin
密码：admin123
```

如果本机 SQL Server 连接信息不同，可以修改 `server.js` 里的默认连接字符串，也可以通过 `SQLSERVER_CONNECTION_STRING` 环境变量指定。

`node_modules` 没有放进仓库，拉取代码后重新执行 `npm install` 即可。
