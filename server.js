const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sql = require('mssql/msnodesqlv8');

const rootDir = __dirname;
const publicDir = path.join(rootDir, 'public');
const port = Number(process.env.PORT || 3000);

const connectionString = process.env.SQLSERVER_CONNECTION_STRING
  || 'Driver={ODBC Driver 17 for SQL Server};Server=LAPTOP-ARQHIM1E;Database=SUDA_DormitoryDB;Trusted_Connection=yes;TrustServerCertificate=yes;';

let poolPromise;

function getPool() {
  if (!poolPromise) {
    poolPromise = sql.connect({ connectionString });
  }
  return poolPromise;
}

// 登录状态暂存在内存中，重启服务后需要重新登录
const sessions = new Map();
const TOKEN_TTL = 24 * 60 * 60 * 1000; // 登录有效期为 24 小时

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
}

function authenticate(req) {
  const cookie = req.headers.cookie || '';
  const match = cookie.match(/auth_token=([^;]+)/);
  if (!match) return null;
  const token = match[1];
  const session = sessions.get(token);
  if (!session || Date.now() > session.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return session.user;
}

function setAuthCookie(res, token) {
  res.setHeader('Set-Cookie', `auth_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TOKEN_TTL / 1000}`);
}

function clearAuthCookie(res) {
  res.setHeader('Set-Cookie', 'auth_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
};

function sendJson(res, data, statusCode = 200) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1_000_000) reject(new Error('请求体过大'));
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('JSON 格式错误'));
      }
    });
    req.on('error', reject);
  });
}

function required(data, fields) {
  for (const field of fields) {
    if (data[field] === undefined || data[field] === null || data[field] === '') {
      throw new Error(`缺少字段：${field}`);
    }
  }
}

async function query(text, params = {}) {
  const pool = await getPool();
  const request = pool.request();
  for (const [key, value] of Object.entries(params)) {
    request.input(key, value);
  }
  const result = await request.query(text);
  return result.recordset;
}

async function exec(text, params = {}) {
  const pool = await getPool();
  const request = pool.request();
  for (const [key, value] of Object.entries(params)) {
    request.input(key, value);
  }
  return request.query(text);
}

async function ensureUsers() {
  await exec(`
    IF OBJECT_ID(N'dbo.users', N'U') IS NULL
    BEGIN
      CREATE TABLE dbo.users (
        id INT IDENTITY(1,1) PRIMARY KEY,
        username NVARCHAR(50) NOT NULL UNIQUE,
        password_hash NVARCHAR(256) NOT NULL,
        password_salt NVARCHAR(64) NOT NULL,
        display_name NVARCHAR(30) NOT NULL,
        role NVARCHAR(20) NOT NULL CONSTRAINT DF_user_role DEFAULT N'管理员',
        created_at DATETIME2 NOT NULL CONSTRAINT DF_user_created_at DEFAULT SYSDATETIME(),
        last_login DATETIME2 NULL,
        status NVARCHAR(10) NOT NULL CONSTRAINT DF_user_status DEFAULT N'在职'
      );
    END
  `);

  const existing = await query(`SELECT COUNT(*) AS cnt FROM dbo.users`);
  if (existing[0].cnt === 0) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPassword('admin123', salt);
    await exec(`
      INSERT INTO dbo.users(username, password_hash, password_salt, display_name, role, status)
      VALUES (@username, @hash, @salt, @displayName, @role, @status)
    `, { username: 'admin', hash, salt, displayName: '系统管理员', role: '管理员', status: '在职' });
    console.log('默认管理员账号已创建：admin / admin123');
  }
}

async function ensureTransferApplications() {
  await exec(`
    IF OBJECT_ID(N'dbo.transfer_applications', N'U') IS NULL
    BEGIN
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
    END

    IF NOT EXISTS (SELECT 1 FROM dbo.transfer_applications)
    BEGIN
      ;WITH candidates AS (
        SELECT TOP (5)
          ROW_NUMBER() OVER (ORDER BY s.id) AS rn,
          s.id AS student_id,
          ci.room_id AS current_room_id
        FROM dbo.students s
        JOIN dbo.check_ins ci ON ci.student_id = s.id AND ci.check_out_date IS NULL
        ORDER BY s.id
      )
      INSERT INTO dbo.transfer_applications(student_id, current_room_id, target_room_id, reason, status, apply_time, handle_time, handler_note)
      SELECT
        c.student_id,
        c.current_room_id,
        targetRoom.id,
        CASE c.rn
          WHEN 1 THEN N'原宿舍靠近楼梯，夜间进出声音较明显，希望调整到安静房间'
          WHEN 2 THEN N'当前宿舍与同班同学距离较远，希望调整到同楼相邻房间'
          WHEN 3 THEN N'与同专业同班同学合住，便于小组作业和课程讨论'
          WHEN 4 THEN N'个人作息与当前宿舍差异较大，申请调整住宿环境'
          ELSE N'身体原因希望调整到较低楼层，减少日常上下楼负担'
        END,
        CASE c.rn
          WHEN 1 THEN N'待处理'
          WHEN 2 THEN N'处理中'
          WHEN 3 THEN N'已通过'
          WHEN 4 THEN N'已拒绝'
          ELSE N'待处理'
        END,
        DATEADD(DAY, -c.rn * 2, SYSDATETIME()),
        CASE WHEN c.rn IN (3, 4) THEN DATEADD(DAY, -c.rn * 2 + 1, SYSDATETIME()) ELSE NULL END,
        CASE c.rn
          WHEN 3 THEN N'已核实目标宿舍有空床，同意调宿'
          WHEN 4 THEN N'目标宿舍暂无合适空床，暂不通过'
          ELSE NULL
        END
      FROM candidates c
      CROSS APPLY (
        SELECT TOP (1) r2.id
        FROM dbo.rooms r2
        JOIN dbo.buildings b2 ON b2.id = r2.building_id
        JOIN dbo.rooms r1 ON r1.id = c.current_room_id
        JOIN dbo.buildings b1 ON b1.id = r1.building_id
        WHERE r2.id <> c.current_room_id
          AND b2.campus_id = b1.campus_id
          AND b2.gender_limit = b1.gender_limit
          AND r2.status <> N'停用'
        ORDER BY
          CASE WHEN b2.id = b1.id THEN 0 ELSE 1 END,
          ABS(r2.id - c.current_room_id)
      ) targetRoom;
    END
  `);
}

async function ensureAnnouncements() {
  await exec(`
    IF OBJECT_ID(N'dbo.announcements', N'U') IS NULL
    BEGIN
      CREATE TABLE dbo.announcements (
        id INT IDENTITY(1,1) PRIMARY KEY,
        title NVARCHAR(80) NOT NULL,
        content NVARCHAR(500) NOT NULL,
        publisher NVARCHAR(30) NOT NULL CONSTRAINT DF_announcement_publisher DEFAULT N'管理员',
        publish_time DATETIME2 NOT NULL CONSTRAINT DF_announcement_publish_time DEFAULT SYSDATETIME(),
        status NVARCHAR(10) NOT NULL CONSTRAINT DF_announcement_status DEFAULT N'已发布',
        CONSTRAINT CK_announcement_status CHECK (status IN (N'已发布', N'已撤回'))
      );
    END

    IF NOT EXISTS (SELECT 1 FROM dbo.announcements)
    BEGIN
      INSERT INTO dbo.announcements(title, content, publisher, publish_time, status) VALUES
      (N'端午假期宿舍安全提醒', N'请同学们离宿前关闭空调、照明和插排电源，锁好门窗，贵重物品随身携带。', N'管理员', DATEADD(DAY, -3, SYSDATETIME()), N'已发布'),
      (N'本周宿舍卫生检查安排', N'本周三下午将进行宿舍卫生抽查，请各宿舍提前整理公共区域和个人床位。', N'管理员', DATEADD(DAY, -2, SYSDATETIME()), N'已发布'),
      (N'夜间门禁时间提醒', N'各校区宿舍楼夜间门禁时间为 23:00，请同学们合理安排晚间学习和出行。', N'管理员', DATEADD(DAY, -1, SYSDATETIME()), N'已发布');
    END
  `);
}

async function getDashboard() {
  const [summary] = await query(`
    SELECT
      (SELECT COUNT(*) FROM dbo.campuses) AS campusCount,
      (SELECT COUNT(*) FROM dbo.colleges) AS collegeCount,
      (SELECT COUNT(*) FROM dbo.students WHERE status = N'在校') AS studentCount,
      (SELECT COUNT(*) FROM dbo.buildings) AS buildingCount,
      (SELECT COUNT(*) FROM dbo.rooms) AS roomCount,
      (SELECT COUNT(*) FROM dbo.check_ins WHERE check_out_date IS NULL) AS occupiedBeds,
      (SELECT COALESCE(SUM(capacity), 0) FROM dbo.rooms WHERE status <> N'停用') AS totalBeds,
      (SELECT COUNT(*) FROM dbo.repair_orders WHERE status <> N'已完成') AS openRepairs,
      (SELECT COUNT(*) FROM dbo.transfer_applications WHERE status IN (N'待处理', N'处理中')) AS openTransfers,
      (SELECT COUNT(*) FROM dbo.utility_bills WHERE status = N'未缴费') AS unpaidBills,
      (SELECT COUNT(*) FROM dbo.students WHERE assignment_status = N'未分配') AS unassignedStudents,
      (SELECT COUNT(*) FROM dbo.buildings WHERE assignment_status = N'未分配') AS unassignedBuildings,
      (SELECT COUNT(*) FROM dbo.supervisors WHERE status = N'在职') AS activeSupervisors
  `);

  const occupancy = await query(`
    SELECT TOP 14
      c.name AS campusName,
      b.name AS buildingName,
      b.gender_limit AS genderLimit,
      COALESCE(used.usedBeds, 0) AS usedBeds,
      cap.totalBeds,
      CAST(ROUND(COALESCE(used.usedBeds, 0) * 100.0 / cap.totalBeds, 1) AS DECIMAL(5,1)) AS occupancyRate
    FROM dbo.buildings b
    JOIN dbo.campuses c ON c.id = b.campus_id
    JOIN (
      SELECT building_id, SUM(capacity) AS totalBeds
      FROM dbo.rooms
      GROUP BY building_id
    ) cap ON cap.building_id = b.id
    LEFT JOIN (
      SELECT r.building_id, COUNT(ci.id) AS usedBeds
      FROM dbo.rooms r
      JOIN dbo.check_ins ci ON ci.room_id = r.id AND ci.check_out_date IS NULL
      GROUP BY r.building_id
    ) used ON used.building_id = b.id
    ORDER BY c.id, b.id
  `);

  const campusStats = await query(`
    SELECT
      c.name AS campusName,
      COUNT(DISTINCT b.id) AS buildingCount,
      COUNT(DISTINCT r.id) AS roomCount,
      COUNT(DISTINCT s.id) AS studentCount
    FROM dbo.campuses c
    LEFT JOIN dbo.buildings b ON b.campus_id = c.id
    LEFT JOIN dbo.rooms r ON r.building_id = b.id
    LEFT JOIN dbo.colleges co ON co.campus_id = c.id
    LEFT JOIN dbo.students s ON s.college_id = co.id
    GROUP BY c.id, c.name
    ORDER BY c.id
  `);

  const announcements = await query(`
    SELECT TOP 6
      id,
      title,
      content,
      publisher,
      CONVERT(varchar(19), publish_time, 120) AS publishTime,
      status
    FROM dbo.announcements
    WHERE status = N'已发布'
    ORDER BY publish_time DESC, id DESC
  `);

  return { summary, occupancy, campusStats, announcements, recentLogs: [] };
}

async function getStudents(params) {
  const keyword = `%${params.get('keyword') || ''}%`;
  return query(`
    SELECT
      s.id,
      s.student_no AS studentNo,
      s.name,
      s.gender,
      s.major,
      s.grade,
      s.class_name AS className,
      s.phone,
      s.assignment_status AS assignmentStatus,
      s.status,
      co.id AS collegeId,
      co.name AS collegeName,
      c.id AS campusId,
      c.name AS campusName,
      b.name AS buildingName,
      b.gender_limit AS buildingGender,
      r.room_no AS roomNo,
      ci.bed_no AS bedNo,
      CONVERT(varchar(10), ci.check_in_date, 23) AS checkInDate,
      CONVERT(varchar(10), ci.check_out_date, 23) AS checkOutDate
    FROM dbo.students s
    JOIN dbo.colleges co ON co.id = s.college_id
    JOIN dbo.campuses c ON c.id = co.campus_id
    OUTER APPLY (
      SELECT TOP 1
        ci2.room_id,
        ci2.bed_no,
        ci2.check_in_date,
        ci2.check_out_date
      FROM dbo.check_ins ci2
      WHERE ci2.student_id = s.id
      ORDER BY
        CASE WHEN ci2.check_out_date IS NULL THEN 0 ELSE 1 END,
        COALESCE(ci2.check_out_date, ci2.check_in_date) DESC
    ) ci
    LEFT JOIN dbo.rooms r ON r.id = ci.room_id
    LEFT JOIN dbo.buildings b ON b.id = r.building_id
    WHERE (s.student_no LIKE @keyword OR s.name LIKE @keyword OR s.major LIKE @keyword OR co.name LIKE @keyword)
      AND (@campusId = '' OR c.id = TRY_CAST(@campusId AS int))
      AND (@collegeId = '' OR co.id = TRY_CAST(@collegeId AS int))
      AND (@grade = '' OR s.grade = @grade)
    ORDER BY c.id, co.id, s.student_no
  `, {
    keyword,
    campusId: params.get('campusId') || '',
    collegeId: params.get('collegeId') || '',
    grade: params.get('grade') || ''
  });
}

async function getRooms(params = new URLSearchParams()) {
  const keyword = `%${params.get('keyword') || ''}%`;
  return query(`
    SELECT
      r.id,
      c.name AS campusName,
      b.id AS buildingId,
      b.name AS buildingName,
      b.gender_limit AS genderLimit,
      b.floors,
      sv.name AS supervisorName,
      r.room_no AS roomNo,
      r.floor,
      r.room_type AS roomType,
      r.capacity,
      r.fee_per_semester AS feePerSemester,
      CASE
        WHEN COUNT(ci.id) >= r.capacity THEN N'已满'
        WHEN r.status IN (N'维修中', N'停用') THEN r.status
        ELSE N'可入住'
      END AS status,
      COUNT(ci.id) AS usedBeds,
      r.capacity - COUNT(ci.id) AS emptyBeds
    FROM dbo.rooms r
    JOIN dbo.buildings b ON b.id = r.building_id
    JOIN dbo.campuses c ON c.id = b.campus_id
    LEFT JOIN dbo.supervisors sv ON sv.id = b.supervisor_id
    LEFT JOIN dbo.check_ins ci ON ci.room_id = r.id AND ci.check_out_date IS NULL
    WHERE (@keyword = '%%' OR r.room_no LIKE @keyword OR b.name LIKE @keyword OR c.name LIKE @keyword OR sv.name LIKE @keyword OR r.room_type LIKE @keyword OR r.status LIKE @keyword)
      AND (@campusId = '' OR c.id = TRY_CAST(@campusId AS int))
      AND (@buildingId = '' OR b.id = TRY_CAST(@buildingId AS int))
    GROUP BY r.id, c.name, b.id, b.name, b.gender_limit, b.floors, sv.name,
      r.room_no, r.floor, r.room_type, r.capacity, r.fee_per_semester, r.status
    ORDER BY c.name, b.id, r.room_no
  `, {
    keyword,
    campusId: params.get('campusId') || '',
    buildingId: params.get('buildingId') || ''
  });
}

async function getBuildings(params = new URLSearchParams()) {
  return query(`
    SELECT
      b.id,
      c.name AS campusName,
      b.name,
      b.gender_limit AS genderLimit,
      b.floors,
      b.supervisor_id AS supervisorId,
      sv.name AS supervisorName,
      sv.phone AS supervisorPhone,
      b.assignment_status AS assignmentStatus,
      COALESCE(stats.roomCount, 0) AS roomCount,
      COALESCE(stats.totalBeds, 0) AS totalBeds,
      COALESCE(used.usedBeds, 0) AS usedBeds
    FROM dbo.buildings b
    JOIN dbo.campuses c ON c.id = b.campus_id
    LEFT JOIN dbo.supervisors sv ON sv.id = b.supervisor_id
    LEFT JOIN (
      SELECT building_id, COUNT(*) AS roomCount, SUM(capacity) AS totalBeds
      FROM dbo.rooms
      GROUP BY building_id
    ) stats ON stats.building_id = b.id
    LEFT JOIN (
      SELECT r.building_id, COUNT(ci.id) AS usedBeds
      FROM dbo.rooms r
      JOIN dbo.check_ins ci ON ci.room_id = r.id AND ci.check_out_date IS NULL
      GROUP BY r.building_id
    ) used ON used.building_id = b.id
    WHERE (@campusId = '' OR c.id = TRY_CAST(@campusId AS int))
    ORDER BY c.id, b.id
  `, { campusId: params.get('campusId') || '' });
}

async function getSupervisors() {
  return query(`
    SELECT
      sv.id,
      sv.name,
      sv.gender,
      sv.phone,
      CONVERT(varchar(10), sv.hire_date, 23) AS hireDate,
      sv.status,
      COUNT(b.id) AS buildingCount
    FROM dbo.supervisors sv
    LEFT JOIN dbo.buildings b ON b.supervisor_id = sv.id
    GROUP BY sv.id, sv.name, sv.gender, sv.phone, sv.hire_date, sv.status
    ORDER BY sv.status, sv.id
  `);
}

async function getRepairs() {
  return query(`
    SELECT
      ro.id,
      c.name AS campusName,
      b.name AS buildingName,
      r.room_no AS roomNo,
      s.name AS reporterName,
      ro.item_name AS itemName,
      ro.description,
      ro.priority,
      ro.status,
      CONVERT(varchar(19), ro.report_time, 120) AS reportTime,
      CONVERT(varchar(19), ro.finish_time, 120) AS finishTime
    FROM dbo.repair_orders ro
    JOIN dbo.rooms r ON r.id = ro.room_id
    JOIN dbo.buildings b ON b.id = r.building_id
    JOIN dbo.campuses c ON c.id = b.campus_id
    LEFT JOIN dbo.students s ON s.id = ro.reporter_id
    ORDER BY ro.status, ro.priority DESC, ro.report_time DESC
  `);
}

async function getTransfers() {
  return query(`
    SELECT
      ta.id,
      s.student_no AS studentNo,
      s.name AS studentName,
      s.phone AS studentPhone,
      co.name AS collegeName,
      s.major,
      curCampus.name AS currentCampusName,
      curBuilding.name AS currentBuildingName,
      curRoom.room_no AS currentRoomNo,
      targetCampus.name AS targetCampusName,
      targetBuilding.name AS targetBuildingName,
      targetRoom.room_no AS targetRoomNo,
      ta.reason,
      ta.status,
      CONVERT(varchar(19), ta.apply_time, 120) AS applyTime,
      CONVERT(varchar(19), ta.handle_time, 120) AS handleTime,
      ta.handler_note AS handlerNote
    FROM dbo.transfer_applications ta
    JOIN dbo.students s ON s.id = ta.student_id
    JOIN dbo.colleges co ON co.id = s.college_id
    LEFT JOIN dbo.rooms curRoom ON curRoom.id = ta.current_room_id
    LEFT JOIN dbo.buildings curBuilding ON curBuilding.id = curRoom.building_id
    LEFT JOIN dbo.campuses curCampus ON curCampus.id = curBuilding.campus_id
    JOIN dbo.rooms targetRoom ON targetRoom.id = ta.target_room_id
    JOIN dbo.buildings targetBuilding ON targetBuilding.id = targetRoom.building_id
    JOIN dbo.campuses targetCampus ON targetCampus.id = targetBuilding.campus_id
    ORDER BY ta.status, ta.apply_time DESC
  `);
}

async function getBills() {
  return query(`
    SELECT
      ub.id,
      c.name AS campusName,
      b.name AS buildingName,
      r.room_no AS roomNo,
      ub.bill_month AS billMonth,
      ub.ac_electricity_fee AS acElectricityFee,
      ub.lighting_electricity_fee AS lightingElectricityFee,
      ub.ac_electricity_fee + ub.lighting_electricity_fee AS totalFee,
      ub.status,
      CONVERT(varchar(19), ub.paid_at, 120) AS paidAt
    FROM dbo.utility_bills ub
    JOIN dbo.rooms r ON r.id = ub.room_id
    JOIN dbo.buildings b ON b.id = r.building_id
    JOIN dbo.campuses c ON c.id = b.campus_id
    ORDER BY ub.bill_month DESC, c.id, b.id, r.room_no
  `);
}

async function getVisitors() {
  return query(`
    SELECT
      v.id,
      s.name AS studentName,
      s.student_no AS studentNo,
      co.name AS collegeName,
      v.visitor_name AS visitorName,
      v.visitor_phone AS visitorPhone,
      v.relation,
      CONVERT(varchar(19), v.visit_time, 120) AS visitTime,
      CONVERT(varchar(19), v.leave_time, 120) AS leaveTime
    FROM dbo.visitors v
    JOIN dbo.students s ON s.id = v.student_id
    JOIN dbo.colleges co ON co.id = s.college_id
    ORDER BY v.visit_time DESC
  `);
}

async function getOptions() {
  const campuses = await query('SELECT id, name FROM dbo.campuses ORDER BY id');
  const colleges = await query('SELECT id, campus_id AS campusId, name FROM dbo.colleges ORDER BY campus_id, id');
  const buildings = await query(`
    SELECT b.id, b.campus_id AS campusId, c.name AS campusName, b.name, b.gender_limit AS genderLimit, b.supervisor_id AS supervisorId
    FROM dbo.buildings b
    JOIN dbo.campuses c ON c.id = b.campus_id
    ORDER BY c.id, b.id
  `);
  const supervisors = await query('SELECT id, name, phone, status FROM dbo.supervisors ORDER BY status, id');
  const rooms = await query(`
    SELECT
      r.id,
      c.name + N'-' + b.name + N'-' + r.room_no AS label,
      c.name AS campusName,
      b.name AS buildingName,
      r.room_no AS roomNo,
      b.gender_limit AS genderLimit,
      r.capacity,
      r.status
    FROM dbo.rooms r
    JOIN dbo.buildings b ON b.id = r.building_id
    JOIN dbo.campuses c ON c.id = b.campus_id
    ORDER BY c.id, b.id, r.room_no
  `);
  const students = await query(`
    SELECT
      s.id,
      s.student_no AS studentNo,
      s.name,
      s.gender,
      s.major,
      s.grade,
      s.phone,
      co.name AS collegeName
    FROM dbo.students s
    JOIN dbo.colleges co ON co.id = s.college_id
    ORDER BY s.student_no
  `);
  const grades = (await query('SELECT DISTINCT grade FROM dbo.students ORDER BY grade')).map(row => row.grade);
  return { campuses, colleges, buildings, supervisors, rooms, students, grades };
}

async function handleApi(req, res, url) {
  try {
    const route = `${req.method} ${url.pathname}`;

    // 登录相关接口，不要求已有登录状态
    if (route === 'POST /api/login') {
      const data = await readJson(req);
      required(data, ['username', 'password']);
      const users = await query(`
        SELECT id, username, password_hash, password_salt, display_name, role, status
        FROM dbo.users
        WHERE username = @username AND status = N'在职'
      `, { username: data.username });
      if (users.length === 0) throw new Error('用户名或密码错误');

      const user = users[0];
      const hash = hashPassword(data.password, user.password_salt);
      if (hash !== user.password_hash) throw new Error('用户名或密码错误');

      // 记录最近一次登录时间
      await exec(`UPDATE dbo.users SET last_login = SYSDATETIME() WHERE id = @id`, { id: user.id });

      const token = generateToken();
      sessions.set(token, {
        user: { id: user.id, username: user.username, displayName: user.display_name, role: user.role },
        expiresAt: Date.now() + TOKEN_TTL
      });
      setAuthCookie(res, token);
      return sendJson(res, {
        user: { id: user.id, username: user.username, displayName: user.display_name, role: user.role }
      });
    }

    if (route === 'POST /api/logout') {
      const cookie = req.headers.cookie || '';
      const match = cookie.match(/auth_token=([^;]+)/);
      if (match) sessions.delete(match[1]);
      clearAuthCookie(res);
      return sendJson(res, { message: '已退出登录' });
    }

    if (route === 'GET /api/session') {
      const user = authenticate(req);
      if (!user) return sendJson(res, { user: null }, 401);
      return sendJson(res, { user });
    }

    // 下面的接口都需要先登录
    const authUser = authenticate(req);
    if (!authUser) return sendJson(res, { error: '请先登录' }, 401);

    if (route === 'GET /api/dashboard') return sendJson(res, await getDashboard());
    if (route === 'GET /api/options') return sendJson(res, await getOptions());
    if (route === 'GET /api/students') return sendJson(res, await getStudents(url.searchParams));
    if (route === 'GET /api/rooms') return sendJson(res, await getRooms(url.searchParams));
    if (route === 'GET /api/buildings') return sendJson(res, await getBuildings(url.searchParams));
    if (route === 'GET /api/supervisors') return sendJson(res, await getSupervisors());
    if (route === 'GET /api/repairs') return sendJson(res, await getRepairs());
    if (route === 'GET /api/transfers') return sendJson(res, await getTransfers());
    if (route === 'GET /api/bills') return sendJson(res, await getBills());
    if (route === 'GET /api/visitors') return sendJson(res, await getVisitors());

    if (route === 'POST /api/announcements') {
      const data = await readJson(req);
      required(data, ['title', 'content']);
      await exec(`
        INSERT INTO dbo.announcements(title, content, publisher, status)
        VALUES (@title, @content, @publisher, N'已发布')
      `, { ...data, publisher: data.publisher || '管理员' });
      return sendJson(res, { message: '公告已发布' }, 201);
    }

    if (route === 'PUT /api/announcements/withdraw') {
      const data = await readJson(req);
      required(data, ['id']);
      await exec(`UPDATE dbo.announcements SET status = N'已撤回' WHERE id = @id`, data);
      return sendJson(res, { message: '公告已撤回' });
    }

    if (route === 'POST /api/students') {
      const data = await readJson(req);
      required(data, ['collegeId', 'studentNo', 'name', 'gender', 'major', 'grade', 'className', 'phone']);
      await exec(`
        INSERT INTO dbo.students(college_id, student_no, name, gender, major, grade, class_name, phone, assignment_status, status)
        VALUES (@collegeId, @studentNo, @name, @gender, @major, @grade, @className, @phone, @assignmentStatus, @status)
      `, { ...data, assignmentStatus: data.assignmentStatus || '未分配', status: data.status || '在校' });
      return sendJson(res, { message: '学生已新增' }, 201);
    }

    if (route === 'PUT /api/students') {
      const data = await readJson(req);
      required(data, ['id', 'collegeId', 'studentNo', 'name', 'gender', 'major', 'grade', 'className', 'phone', 'assignmentStatus', 'status']);
      await exec(`
        UPDATE dbo.students
        SET college_id = @collegeId, student_no = @studentNo, name = @name, gender = @gender,
            major = @major, grade = @grade, class_name = @className, phone = @phone,
            assignment_status = @assignmentStatus, status = @status
        WHERE id = @id
      `, data);
      return sendJson(res, { message: '学生信息已更新' });
    }

    if (route === 'DELETE /api/students') {
      const id = Number(url.searchParams.get('id'));
      if (!id) throw new Error('缺少学生ID');
      await exec('DELETE FROM dbo.students WHERE id = @id', { id });
      return sendJson(res, { message: '学生已删除' });
    }

    if (route === 'POST /api/supervisors') {
      const data = await readJson(req);
      required(data, ['name', 'gender', 'phone', 'hireDate', 'status']);
      await exec(`
        INSERT INTO dbo.supervisors(name, gender, phone, hire_date, status)
        VALUES (@name, @gender, @phone, @hireDate, @status)
      `, data);
      return sendJson(res, { message: '宿管已新增' }, 201);
    }

    if (route === 'PUT /api/supervisors') {
      const data = await readJson(req);
      required(data, ['id', 'name', 'gender', 'phone', 'hireDate', 'status']);
      await exec(`
        UPDATE dbo.supervisors
        SET name = @name, gender = @gender, phone = @phone, hire_date = @hireDate, status = @status
        WHERE id = @id
      `, data);
      return sendJson(res, { message: '宿管信息已更新' });
    }

    if (route === 'DELETE /api/supervisors') {
      const id = Number(url.searchParams.get('id'));
      if (!id) throw new Error('缺少宿管ID');
      await exec(`UPDATE dbo.buildings SET supervisor_id = NULL, assignment_status = N'未分配' WHERE supervisor_id = @id`, { id });
      await exec('DELETE FROM dbo.supervisors WHERE id = @id', { id });
      return sendJson(res, { message: '宿管已删除' });
    }

    if (route === 'PUT /api/buildings/assignment') {
      const data = await readJson(req);
      required(data, ['id']);
      await exec(`
        UPDATE dbo.buildings
        SET supervisor_id = @supervisorId,
            assignment_status = CASE WHEN @supervisorId IS NULL THEN N'未分配' ELSE N'已分配' END
        WHERE id = @id
      `, { ...data, supervisorId: data.supervisorId || null });
      return sendJson(res, { message: '宿管分配信息已更新' });
    }

    if (route === 'POST /api/repairs') {
      const data = await readJson(req);
      required(data, ['roomId', 'itemName', 'description', 'priority']);
      await exec(`
        INSERT INTO dbo.repair_orders(room_id, reporter_id, item_name, description, priority, status)
        VALUES (@roomId, @reporterId, @itemName, @description, @priority, N'待处理')
      `, { ...data, reporterId: data.reporterId || null });
      return sendJson(res, { message: '维修单已提交' }, 201);
    }

    if (route === 'PUT /api/repairs/status') {
      const data = await readJson(req);
      required(data, ['id', 'status']);
      await exec(`
        UPDATE dbo.repair_orders
        SET status = @status,
            finish_time = CASE WHEN @status = N'已完成' THEN SYSDATETIME() ELSE finish_time END
        WHERE id = @id
      `, data);
      return sendJson(res, { message: '维修状态已更新' });
    }

    if (route === 'POST /api/transfers') {
      const data = await readJson(req);
      required(data, ['studentId', 'targetRoomId', 'reason']);
      const [current] = await query(`
        SELECT TOP (1) room_id AS roomId
        FROM dbo.check_ins
        WHERE student_id = @studentId AND check_out_date IS NULL
      `, data);
      await exec(`
        INSERT INTO dbo.transfer_applications(student_id, current_room_id, target_room_id, reason, status)
        VALUES (@studentId, @currentRoomId, @targetRoomId, @reason, N'待处理')
      `, { ...data, currentRoomId: current?.roomId || null });
      return sendJson(res, { message: '调宿申请已提交' }, 201);
    }

    if (route === 'PUT /api/transfers/status') {
      const data = await readJson(req);
      required(data, ['id', 'status']);
      await exec(`
        UPDATE dbo.transfer_applications
        SET status = @status,
            handle_time = CASE WHEN @status IN (N'已通过', N'已拒绝') THEN SYSDATETIME() ELSE handle_time END,
            handler_note = @handlerNote
        WHERE id = @id
      `, { ...data, handlerNote: data.handlerNote || null });
      return sendJson(res, { message: '调宿申请状态已更新' });
    }

    if (route === 'POST /api/bills') {
      const data = await readJson(req);
      required(data, ['roomId', 'billMonth', 'acElectricityFee', 'lightingElectricityFee']);
      await exec(`
        INSERT INTO dbo.utility_bills(room_id, bill_month, ac_electricity_fee, lighting_electricity_fee, status)
        VALUES (@roomId, @billMonth, @acElectricityFee, @lightingElectricityFee, N'未缴费')
      `, data);
      return sendJson(res, { message: '账单已生成' }, 201);
    }

    if (route === 'PUT /api/bills/pay') {
      const data = await readJson(req);
      required(data, ['id']);
      await exec(`UPDATE dbo.utility_bills SET status = N'已缴费', paid_at = SYSDATETIME() WHERE id = @id`, data);
      return sendJson(res, { message: '账单已缴费' });
    }

    if (route === 'POST /api/visitors') {
      const data = await readJson(req);
      required(data, ['studentId', 'visitorName', 'visitorPhone', 'relation']);
      await exec(`
        INSERT INTO dbo.visitors(student_id, visitor_name, visitor_phone, relation)
        VALUES (@studentId, @visitorName, @visitorPhone, @relation)
      `, data);
      return sendJson(res, { message: '访客已登记' }, 201);
    }

    if (route === 'PUT /api/visitors/leave') {
      const data = await readJson(req);
      required(data, ['id']);
      await exec(`UPDATE dbo.visitors SET leave_time = SYSDATETIME() WHERE id = @id`, data);
      return sendJson(res, { message: '离开时间已登记' });
    }

    sendJson(res, { error: '接口不存在' }, 404);
  } catch (error) {
    sendJson(res, { error: error.message }, 400);
  }
}

function serveStatic(req, res, url) {
  const requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const filePath = path.normalize(path.join(publicDir, requested));
  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('页面不存在');
      return;
    }
    res.writeHead(200, { 'Content-Type': mimeTypes[path.extname(filePath)] || 'application/octet-stream' });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url);
    return;
  }
  serveStatic(req, res, url);
});

server.listen(port, async () => {
  try {
    await getPool();
    await ensureUsers();
    await ensureTransferApplications();
    await ensureAnnouncements();
    console.log(`苏州大学学生宿舍管理系统已启动：http://localhost:${port}`);
    console.log('数据库：SQL Server / SUDA_DormitoryDB');
  } catch (error) {
    console.error('SQL Server 连接失败：', error.message);
  }
});
