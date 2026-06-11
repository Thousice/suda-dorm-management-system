# SQL Server 脚本说明

建议在 SQL Server Management Studio 中按以下顺序执行：

1. `sqlserver_schema.sql`
   - 创建数据库 `SUDA_DormitoryDB`
   - 创建校区、学院、宿管、宿舍楼、房间、学生、入住、电费、维修、访客、操作日志等表
   - 包含主键、外键、唯一约束、检查约束、默认约束和过滤唯一索引

2. `sqlserver_programming.sql`
   - 创建入住校验触发器 `trg_check_in_validate`
   - 创建入住日志触发器 `trg_check_in_log`
   - 创建维修状态日志触发器 `trg_repair_status_log`
   - 创建带参数存储过程 `sp_query_suda_student_housing`
   - 创建宿舍楼分配宿管存储过程 `sp_assign_building_supervisor`

3. `sqlserver_seed_full.sql`
   - 插入完整实验数据
   - 包含四个校区、17 个学院、24 栋宿舍楼、288 间房、1600 名学生、1070 条当前入住、80 条退住记录
   - 包含未分配学生、未分配宿舍楼、电费、维修、访客等情况
   - 最后调用一次 `sp_query_suda_student_housing`，可截图作为查询结果

当前 Node 原型已连接 SQL Server，前端页面读取的就是 `SUDA_DormitoryDB` 中的数据。
