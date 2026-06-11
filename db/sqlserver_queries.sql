USE SUDA_DormitoryDB;
GO

/* 查询 1：按校区统计宿舍楼、房间和学生数量 */
SELECT
    c.name AS campus_name,
    COUNT(DISTINCT b.id) AS building_count,
    COUNT(DISTINCT r.id) AS room_count,
    COUNT(DISTINCT s.id) AS student_count
FROM dbo.campuses c
LEFT JOIN dbo.buildings b ON b.campus_id = c.id
LEFT JOIN dbo.rooms r ON r.building_id = b.id
LEFT JOIN dbo.colleges co ON co.campus_id = c.id
LEFT JOIN dbo.students s ON s.college_id = co.id
GROUP BY c.id, c.name
ORDER BY c.id;
GO

/* 查询 2：查询宿舍楼入住率 */
SELECT
    c.name AS campus_name,
    b.name AS building_name,
    b.gender_limit,
    COALESCE(used.used_beds, 0) AS used_beds,
    cap.total_beds,
    CAST(ROUND(COALESCE(used.used_beds, 0) * 100.0 / cap.total_beds, 1) AS DECIMAL(5,1)) AS occupancy_rate
FROM dbo.buildings b
JOIN dbo.campuses c ON c.id = b.campus_id
JOIN (
    SELECT building_id, SUM(capacity) AS total_beds
    FROM dbo.rooms
    GROUP BY building_id
) cap ON cap.building_id = b.id
LEFT JOIN (
    SELECT r.building_id, COUNT(ci.id) AS used_beds
    FROM dbo.rooms r
    JOIN dbo.check_ins ci ON ci.room_id = r.id AND ci.check_out_date IS NULL
    GROUP BY r.building_id
) used ON used.building_id = b.id
ORDER BY c.id, b.id;
GO

/* 查询 3：查询学生当前住宿信息 */
SELECT TOP 20
    s.student_no,
    s.name AS student_name,
    s.gender,
    co.name AS college_name,
    s.major,
    s.grade,
    c.name AS campus_name,
    b.name AS building_name,
    r.room_no,
    ci.bed_no,
    CONVERT(varchar(10), ci.check_in_date, 23) AS check_in_date,
    CONVERT(varchar(10), ci.check_out_date, 23) AS check_out_date
FROM dbo.students s
JOIN dbo.colleges co ON co.id = s.college_id
JOIN dbo.campuses c ON c.id = co.campus_id
LEFT JOIN dbo.check_ins ci ON ci.student_id = s.id AND ci.check_out_date IS NULL
LEFT JOIN dbo.rooms r ON r.id = ci.room_id
LEFT JOIN dbo.buildings b ON b.id = r.building_id
ORDER BY s.student_no;
GO

/* 查询 4：查询未缴费电费账单 */
SELECT TOP 20
    c.name AS campus_name,
    b.name AS building_name,
    r.room_no,
    ub.bill_month,
    ub.ac_electricity_fee,
    ub.lighting_electricity_fee,
    ub.ac_electricity_fee + ub.lighting_electricity_fee AS total_fee,
    ub.status
FROM dbo.utility_bills ub
JOIN dbo.rooms r ON r.id = ub.room_id
JOIN dbo.buildings b ON b.id = r.building_id
JOIN dbo.campuses c ON c.id = b.campus_id
WHERE ub.status = N'未缴费'
ORDER BY ub.bill_month DESC, c.id, b.id, r.room_no;
GO

/* 查询 5：查询维修报修处理进度 */
SELECT
    ro.id,
    c.name AS campus_name,
    b.name AS building_name,
    r.room_no,
    s.name AS reporter_name,
    ro.item_name,
    ro.priority,
    ro.status,
    CONVERT(varchar(19), ro.report_time, 120) AS report_time,
    CONVERT(varchar(19), ro.finish_time, 120) AS finish_time
FROM dbo.repair_orders ro
JOIN dbo.rooms r ON r.id = ro.room_id
JOIN dbo.buildings b ON b.id = r.building_id
JOIN dbo.campuses c ON c.id = b.campus_id
LEFT JOIN dbo.students s ON s.id = ro.reporter_id
ORDER BY ro.status, ro.priority DESC, ro.report_time DESC;
GO

/* 查询 6：查询调宿申请 */
SELECT
    ta.id,
    s.student_no,
    s.name AS student_name,
    cur_b.name AS current_building,
    cur_r.room_no AS current_room,
    target_b.name AS target_building,
    target_r.room_no AS target_room,
    ta.reason,
    ta.status,
    CONVERT(varchar(19), ta.apply_time, 120) AS apply_time,
    CONVERT(varchar(19), ta.handle_time, 120) AS handle_time
FROM dbo.transfer_applications ta
JOIN dbo.students s ON s.id = ta.student_id
LEFT JOIN dbo.rooms cur_r ON cur_r.id = ta.current_room_id
LEFT JOIN dbo.buildings cur_b ON cur_b.id = cur_r.building_id
JOIN dbo.rooms target_r ON target_r.id = ta.target_room_id
JOIN dbo.buildings target_b ON target_b.id = target_r.building_id
ORDER BY ta.apply_time DESC;
GO

/* 查询 7：调用带参数存储过程，查询指定校区、学院和年级的学生住宿情况 */
EXEC dbo.sp_query_suda_student_housing
    @campus_name = N'天赐庄校区',
    @college_name = N'计算机科学与技术学院',
    @grade = N'2022级';
GO
