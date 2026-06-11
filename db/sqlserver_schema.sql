IF DB_ID(N'SUDA_DormitoryDB') IS NULL
BEGIN
    CREATE DATABASE SUDA_DormitoryDB;
END
GO

USE SUDA_DormitoryDB;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID(N'dbo.trg_check_in_validate', N'TR') IS NOT NULL DROP TRIGGER dbo.trg_check_in_validate;
IF OBJECT_ID(N'dbo.trg_check_in_log', N'TR') IS NOT NULL DROP TRIGGER dbo.trg_check_in_log;
IF OBJECT_ID(N'dbo.trg_repair_status_log', N'TR') IS NOT NULL DROP TRIGGER dbo.trg_repair_status_log;
IF OBJECT_ID(N'dbo.sp_query_suda_student_housing', N'P') IS NOT NULL DROP PROCEDURE dbo.sp_query_suda_student_housing;
IF OBJECT_ID(N'dbo.operation_logs', N'U') IS NOT NULL DROP TABLE dbo.operation_logs;
IF OBJECT_ID(N'dbo.visitors', N'U') IS NOT NULL DROP TABLE dbo.visitors;
IF OBJECT_ID(N'dbo.utility_bills', N'U') IS NOT NULL DROP TABLE dbo.utility_bills;
IF OBJECT_ID(N'dbo.transfer_applications', N'U') IS NOT NULL DROP TABLE dbo.transfer_applications;
IF OBJECT_ID(N'dbo.repair_orders', N'U') IS NOT NULL DROP TABLE dbo.repair_orders;
IF OBJECT_ID(N'dbo.announcements', N'U') IS NOT NULL DROP TABLE dbo.announcements;
IF OBJECT_ID(N'dbo.check_ins', N'U') IS NOT NULL DROP TABLE dbo.check_ins;
IF OBJECT_ID(N'dbo.students', N'U') IS NOT NULL DROP TABLE dbo.students;
IF OBJECT_ID(N'dbo.rooms', N'U') IS NOT NULL DROP TABLE dbo.rooms;
IF OBJECT_ID(N'dbo.buildings', N'U') IS NOT NULL DROP TABLE dbo.buildings;
IF OBJECT_ID(N'dbo.supervisors', N'U') IS NOT NULL DROP TABLE dbo.supervisors;
IF OBJECT_ID(N'dbo.colleges', N'U') IS NOT NULL DROP TABLE dbo.colleges;
IF OBJECT_ID(N'dbo.campuses', N'U') IS NOT NULL DROP TABLE dbo.campuses;
GO

CREATE TABLE dbo.campuses (
    id INT IDENTITY(1,1) PRIMARY KEY,
    name NVARCHAR(40) NOT NULL UNIQUE
);

CREATE TABLE dbo.colleges (
    id INT IDENTITY(1,1) PRIMARY KEY,
    campus_id INT NOT NULL,
    name NVARCHAR(80) NOT NULL UNIQUE,
    CONSTRAINT FK_colleges_campuses FOREIGN KEY (campus_id)
        REFERENCES dbo.campuses(id) ON DELETE CASCADE
);

CREATE TABLE dbo.supervisors (
    id INT IDENTITY(1,1) PRIMARY KEY,
    name NVARCHAR(30) NOT NULL,
    gender NCHAR(1) NOT NULL,
    phone VARCHAR(20) NOT NULL UNIQUE,
    hire_date DATE NOT NULL,
    status NVARCHAR(10) NOT NULL CONSTRAINT DF_supervisors_status DEFAULT N'在职',
    CONSTRAINT CK_supervisors_gender CHECK (gender IN (N'男', N'女')),
    CONSTRAINT CK_supervisors_status CHECK (status IN (N'在职', N'离职'))
);

CREATE TABLE dbo.buildings (
    id INT IDENTITY(1,1) PRIMARY KEY,
    campus_id INT NOT NULL,
    supervisor_id INT NULL,
    name NVARCHAR(30) NOT NULL,
    gender_limit NCHAR(1) NOT NULL,
    floors INT NOT NULL CONSTRAINT DF_buildings_floors DEFAULT 6,
    assignment_status NVARCHAR(10) NOT NULL CONSTRAINT DF_buildings_assignment DEFAULT N'未分配',
    CONSTRAINT FK_buildings_campuses FOREIGN KEY (campus_id)
        REFERENCES dbo.campuses(id) ON DELETE CASCADE,
    CONSTRAINT FK_buildings_supervisors FOREIGN KEY (supervisor_id)
        REFERENCES dbo.supervisors(id) ON DELETE SET NULL,
    CONSTRAINT UQ_buildings_campus_name UNIQUE (campus_id, name),
    CONSTRAINT CK_buildings_gender CHECK (gender_limit IN (N'男', N'女')),
    CONSTRAINT CK_buildings_floors CHECK (floors = 6),
    CONSTRAINT CK_buildings_assignment CHECK (assignment_status IN (N'已分配', N'未分配'))
);

CREATE TABLE dbo.rooms (
    id INT IDENTITY(1,1) PRIMARY KEY,
    building_id INT NOT NULL,
    room_no VARCHAR(10) NOT NULL,
    floor INT NOT NULL,
    room_type NVARCHAR(10) NOT NULL,
    capacity INT NOT NULL,
    fee_per_semester DECIMAL(10,2) NOT NULL,
    status NVARCHAR(10) NOT NULL CONSTRAINT DF_rooms_status DEFAULT N'可入住',
    CONSTRAINT FK_rooms_buildings FOREIGN KEY (building_id)
        REFERENCES dbo.buildings(id) ON DELETE CASCADE,
    CONSTRAINT UQ_rooms_building_room UNIQUE (building_id, room_no),
    CONSTRAINT CK_rooms_floor CHECK (floor BETWEEN 1 AND 6),
    CONSTRAINT CK_rooms_type CHECK (room_type IN (N'四人间', N'六人间')),
    CONSTRAINT CK_rooms_capacity CHECK (capacity IN (4, 6)),
    CONSTRAINT CK_rooms_fee CHECK (fee_per_semester >= 0),
    CONSTRAINT CK_rooms_status CHECK (status IN (N'可入住', N'已满', N'维修中', N'停用'))
);

CREATE TABLE dbo.students (
    id INT IDENTITY(1,1) PRIMARY KEY,
    college_id INT NOT NULL,
    student_no VARCHAR(20) NOT NULL UNIQUE,
    name NVARCHAR(30) NOT NULL,
    gender NCHAR(1) NOT NULL,
    major NVARCHAR(80) NOT NULL,
    grade NVARCHAR(20) NOT NULL,
    class_name NVARCHAR(80) NOT NULL,
    phone VARCHAR(20) NOT NULL,
    assignment_status NVARCHAR(10) NOT NULL CONSTRAINT DF_students_assignment DEFAULT N'未分配',
    status NVARCHAR(10) NOT NULL CONSTRAINT DF_students_status DEFAULT N'在校',
    CONSTRAINT FK_students_colleges FOREIGN KEY (college_id)
        REFERENCES dbo.colleges(id),
    CONSTRAINT CK_students_gender CHECK (gender IN (N'男', N'女')),
    CONSTRAINT CK_students_assignment CHECK (assignment_status IN (N'已分配', N'未分配')),
    CONSTRAINT CK_students_status CHECK (status IN (N'在校', N'休学', N'毕业'))
);

CREATE TABLE dbo.check_ins (
    id INT IDENTITY(1,1) PRIMARY KEY,
    student_id INT NOT NULL,
    room_id INT NOT NULL,
    bed_no INT NOT NULL,
    check_in_date DATE NOT NULL CONSTRAINT DF_check_ins_in_date DEFAULT CAST(GETDATE() AS DATE),
    check_out_date DATE NULL,
    status NVARCHAR(10) NOT NULL CONSTRAINT DF_check_ins_status DEFAULT N'入住中',
    CONSTRAINT FK_check_ins_students FOREIGN KEY (student_id)
        REFERENCES dbo.students(id) ON DELETE CASCADE,
    CONSTRAINT FK_check_ins_rooms FOREIGN KEY (room_id)
        REFERENCES dbo.rooms(id) ON DELETE CASCADE,
    CONSTRAINT CK_check_ins_bed CHECK (bed_no > 0),
    CONSTRAINT CK_check_ins_status CHECK (status IN (N'入住中', N'已退住'))
);

CREATE UNIQUE INDEX UX_check_ins_current_student
ON dbo.check_ins(student_id)
WHERE check_out_date IS NULL;

CREATE UNIQUE INDEX UX_check_ins_current_room_bed
ON dbo.check_ins(room_id, bed_no)
WHERE check_out_date IS NULL;

CREATE TABLE dbo.repair_orders (
    id INT IDENTITY(1,1) PRIMARY KEY,
    room_id INT NOT NULL,
    reporter_id INT NULL,
    item_name NVARCHAR(50) NOT NULL,
    description NVARCHAR(300) NOT NULL,
    priority NVARCHAR(10) NOT NULL CONSTRAINT DF_repair_priority DEFAULT N'普通',
    status NVARCHAR(10) NOT NULL CONSTRAINT DF_repair_status DEFAULT N'待处理',
    report_time DATETIME2 NOT NULL CONSTRAINT DF_repair_report_time DEFAULT SYSDATETIME(),
    finish_time DATETIME2 NULL,
    CONSTRAINT FK_repair_rooms FOREIGN KEY (room_id)
        REFERENCES dbo.rooms(id) ON DELETE CASCADE,
    CONSTRAINT FK_repair_students FOREIGN KEY (reporter_id)
        REFERENCES dbo.students(id) ON DELETE SET NULL,
    CONSTRAINT CK_repair_priority CHECK (priority IN (N'普通', N'紧急')),
    CONSTRAINT CK_repair_status CHECK (status IN (N'待处理', N'处理中', N'已完成'))
);

CREATE TABLE dbo.announcements (
    id INT IDENTITY(1,1) PRIMARY KEY,
    title NVARCHAR(80) NOT NULL,
    content NVARCHAR(500) NOT NULL,
    publisher NVARCHAR(30) NOT NULL CONSTRAINT DF_announcement_publisher DEFAULT N'管理员',
    publish_time DATETIME2 NOT NULL CONSTRAINT DF_announcement_publish_time DEFAULT SYSDATETIME(),
    status NVARCHAR(10) NOT NULL CONSTRAINT DF_announcement_status DEFAULT N'已发布',
    CONSTRAINT CK_announcement_status CHECK (status IN (N'已发布', N'已撤回'))
);

CREATE TABLE dbo.transfer_applications (
    id INT IDENTITY(1,1) PRIMARY KEY,
    student_id INT NOT NULL,
    current_room_id INT NULL,
    target_room_id INT NOT NULL,
    reason NVARCHAR(300) NOT NULL,
    status NVARCHAR(10) NOT NULL CONSTRAINT DF_transfer_status DEFAULT N'待处理',
    apply_time DATETIME2 NOT NULL CONSTRAINT DF_transfer_apply_time DEFAULT SYSDATETIME(),
    handle_time DATETIME2 NULL,
    handler_note NVARCHAR(300) NULL,
    CONSTRAINT FK_transfer_students FOREIGN KEY (student_id)
        REFERENCES dbo.students(id) ON DELETE CASCADE,
    CONSTRAINT FK_transfer_current_room FOREIGN KEY (current_room_id)
        REFERENCES dbo.rooms(id),
    CONSTRAINT FK_transfer_target_room FOREIGN KEY (target_room_id)
        REFERENCES dbo.rooms(id),
    CONSTRAINT CK_transfer_status CHECK (status IN (N'待处理', N'处理中', N'已通过', N'已拒绝'))
);

CREATE TABLE dbo.utility_bills (
    id INT IDENTITY(1,1) PRIMARY KEY,
    room_id INT NOT NULL,
    bill_month CHAR(7) NOT NULL,
    ac_electricity_fee DECIMAL(10,2) NOT NULL CONSTRAINT DF_bill_ac DEFAULT 0,
    lighting_electricity_fee DECIMAL(10,2) NOT NULL CONSTRAINT DF_bill_lighting DEFAULT 0,
    status NVARCHAR(10) NOT NULL CONSTRAINT DF_bill_status DEFAULT N'未缴费',
    paid_at DATETIME2 NULL,
    CONSTRAINT FK_bills_rooms FOREIGN KEY (room_id)
        REFERENCES dbo.rooms(id) ON DELETE CASCADE,
    CONSTRAINT UQ_bills_room_month UNIQUE (room_id, bill_month),
    CONSTRAINT CK_bill_ac CHECK (ac_electricity_fee >= 0),
    CONSTRAINT CK_bill_lighting CHECK (lighting_electricity_fee >= 0),
    CONSTRAINT CK_bill_status CHECK (status IN (N'未缴费', N'已缴费'))
);

CREATE TABLE dbo.visitors (
    id INT IDENTITY(1,1) PRIMARY KEY,
    student_id INT NOT NULL,
    visitor_name NVARCHAR(30) NOT NULL,
    visitor_phone VARCHAR(20) NOT NULL,
    relation NVARCHAR(20) NOT NULL,
    visit_time DATETIME2 NOT NULL CONSTRAINT DF_visitors_visit_time DEFAULT SYSDATETIME(),
    leave_time DATETIME2 NULL,
    CONSTRAINT FK_visitors_students FOREIGN KEY (student_id)
        REFERENCES dbo.students(id) ON DELETE CASCADE
);

CREATE TABLE dbo.operation_logs (
    id INT IDENTITY(1,1) PRIMARY KEY,
    table_name SYSNAME NOT NULL,
    action NVARCHAR(20) NOT NULL,
    description NVARCHAR(300) NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_logs_created_at DEFAULT SYSDATETIME()
);
GO
