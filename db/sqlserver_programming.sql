USE SUDA_DormitoryDB;
GO

IF OBJECT_ID(N'dbo.trg_check_in_validate', N'TR') IS NOT NULL DROP TRIGGER dbo.trg_check_in_validate;
IF OBJECT_ID(N'dbo.trg_check_in_log', N'TR') IS NOT NULL DROP TRIGGER dbo.trg_check_in_log;
IF OBJECT_ID(N'dbo.trg_repair_status_log', N'TR') IS NOT NULL DROP TRIGGER dbo.trg_repair_status_log;
IF OBJECT_ID(N'dbo.sp_query_suda_student_housing', N'P') IS NOT NULL DROP PROCEDURE dbo.sp_query_suda_student_housing;
IF OBJECT_ID(N'dbo.sp_assign_building_supervisor', N'P') IS NOT NULL DROP PROCEDURE dbo.sp_assign_building_supervisor;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

CREATE TRIGGER dbo.trg_check_in_validate
ON dbo.check_ins
INSTEAD OF INSERT
AS
BEGIN
    SET NOCOUNT ON;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        JOIN dbo.rooms r ON r.id = i.room_id
        WHERE i.check_out_date IS NULL
          AND i.bed_no > r.capacity
    )
    BEGIN
        THROW 50001, N'床位号超过房间容量。', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        JOIN dbo.rooms r ON r.id = i.room_id
        JOIN dbo.buildings b ON b.id = r.building_id
        JOIN dbo.students s ON s.id = i.student_id
        WHERE i.check_out_date IS NULL
          AND s.gender <> b.gender_limit
    )
    BEGIN
        THROW 50002, N'学生性别与宿舍楼性别限制不一致。', 1;
    END;

    IF EXISTS (
        SELECT 1
        FROM inserted i
        JOIN dbo.rooms r ON r.id = i.room_id
        OUTER APPLY (
            SELECT COUNT(*) AS current_count
            FROM dbo.check_ins ci
            WHERE ci.room_id = i.room_id
              AND ci.check_out_date IS NULL
        ) c
        WHERE i.check_out_date IS NULL
          AND c.current_count >= r.capacity
    )
    BEGIN
        THROW 50003, N'宿舍床位已满，不能继续入住。', 1;
    END;

    INSERT INTO dbo.check_ins(student_id, room_id, bed_no, check_in_date, check_out_date, status)
    SELECT
        student_id,
        room_id,
        bed_no,
        check_in_date,
        check_out_date,
        CASE WHEN check_out_date IS NULL THEN N'入住中' ELSE N'已退住' END
    FROM inserted;

    UPDATE s
    SET assignment_status = N'已分配'
    FROM dbo.students s
    JOIN inserted i ON i.student_id = s.id
    WHERE i.check_out_date IS NULL;

    UPDATE r
    SET status = CASE
        WHEN x.used_beds >= r.capacity THEN N'已满'
        WHEN r.status IN (N'维修中', N'停用') THEN r.status
        ELSE N'可入住'
    END
    FROM dbo.rooms r
    JOIN (
        SELECT room_id
        FROM inserted
        GROUP BY room_id
    ) changed ON changed.room_id = r.id
    CROSS APPLY (
        SELECT COUNT(*) AS used_beds
        FROM dbo.check_ins ci
        WHERE ci.room_id = r.id
          AND ci.check_out_date IS NULL
    ) x;
END;
GO

CREATE TRIGGER dbo.trg_check_in_log
ON dbo.check_ins
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;

    INSERT INTO dbo.operation_logs(table_name, action, description)
    SELECT
        N'check_ins',
        N'INSERT',
        N'学生ID=' + CAST(student_id AS NVARCHAR(20))
        + N' 入住 房间ID=' + CAST(room_id AS NVARCHAR(20))
        + N' 床位=' + CAST(bed_no AS NVARCHAR(20))
    FROM inserted;
END;
GO

CREATE TRIGGER dbo.trg_repair_status_log
ON dbo.repair_orders
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    INSERT INTO dbo.operation_logs(table_name, action, description)
    SELECT
        N'repair_orders',
        N'UPDATE',
        N'维修单ID=' + CAST(i.id AS NVARCHAR(20))
        + N' 状态由 ' + d.status
        + N' 改为 ' + i.status
    FROM inserted i
    JOIN deleted d ON d.id = i.id
    WHERE i.status <> d.status;
END;
GO

CREATE PROCEDURE dbo.sp_query_suda_student_housing
    @campus_name NVARCHAR(40) = NULL,
    @college_name NVARCHAR(80) = NULL,
    @grade NVARCHAR(20) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        s.student_no,
        s.name AS student_name,
        s.gender,
        c.name AS campus_name,
        co.name AS college_name,
        s.major,
        s.grade,
        s.class_name,
        s.assignment_status,
        b.name AS building_name,
        b.gender_limit,
        r.room_no,
        ci.bed_no,
        ci.check_in_date,
        ci.check_out_date
    FROM dbo.students s
    JOIN dbo.colleges co ON co.id = s.college_id
    JOIN dbo.campuses c ON c.id = co.campus_id
    LEFT JOIN dbo.check_ins ci
        ON ci.student_id = s.id
       AND ci.check_out_date IS NULL
    LEFT JOIN dbo.rooms r ON r.id = ci.room_id
    LEFT JOIN dbo.buildings b ON b.id = r.building_id
    WHERE (@campus_name IS NULL OR @campus_name = N'' OR c.name = @campus_name)
      AND (@college_name IS NULL OR @college_name = N'' OR co.name = @college_name)
      AND (@grade IS NULL OR @grade = N'' OR s.grade = @grade)
    ORDER BY c.id, co.id, s.student_no;
END;
GO

CREATE PROCEDURE dbo.sp_assign_building_supervisor
    @building_id INT,
    @supervisor_id INT = NULL
AS
BEGIN
    SET NOCOUNT ON;

    UPDATE dbo.buildings
    SET supervisor_id = @supervisor_id,
        assignment_status = CASE WHEN @supervisor_id IS NULL THEN N'未分配' ELSE N'已分配' END
    WHERE id = @building_id;
END;
GO
