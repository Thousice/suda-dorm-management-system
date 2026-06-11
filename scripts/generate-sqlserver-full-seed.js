const fs = require('node:fs');
const path = require('node:path');

const out = [
  'USE SUDA_DormitoryDB;',
  'GO',
  'SET ANSI_NULLS ON;',
  'SET QUOTED_IDENTIFIER ON;',
  'GO'
];

const q = value => {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return String(value);
  return `N'${String(value).replaceAll("'", "''")}'`;
};

function insert(table, columns, rows, identity = true) {
  if (!rows.length) return;
  if (identity) out.push(`SET IDENTITY_INSERT dbo.${table} ON;`);
  const batchSize = 500;
  for (let start = 0; start < rows.length; start += batchSize) {
    const batch = rows.slice(start, start + batchSize);
    out.push(`INSERT INTO dbo.${table}(${columns.join(', ')}) VALUES`);
    out.push(batch.map(row => `(${row.map(q).join(', ')})`).join(',\n') + ';');
  }
  if (identity) out.push(`SET IDENTITY_INSERT dbo.${table} OFF;`);
  out.push('GO');
}

const campuses = ['天赐庄校区', '独墅湖校区', '阳澄湖校区', '未来校区'];
insert('campuses', ['id', 'name'], campuses.map((name, index) => [index + 1, name]));

const collegeMap = {
  1: ['计算机科学与技术学院', '商学院', '外国语学院', '体育学院', '王健法学院', '纺织与服装工程学院', '数学科学学院', '物理科学与技术学院'],
  2: ['纳米学院', '苏州医学院', '艺术学院', '文学院', '传媒学院'],
  3: ['机电工程学院', '轨道交通学院'],
  4: ['未来科学与工程学院', '国际创新药学院']
};

const colleges = [];
for (const [campusId, names] of Object.entries(collegeMap)) {
  for (const name of names) colleges.push([colleges.length + 1, Number(campusId), name]);
}
insert('colleges', ['id', 'campus_id', 'name'], colleges);

const supervisors = ['王', '李', '张', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙', '胡', '朱', '高', '林'].map((surname, index) => [
  index + 1,
  `${surname}宿管`,
  index % 2 === 0 ? '男' : '女',
  `138${String(20000001 + index).padStart(8, '0')}`,
  `2022-${String((index % 12) + 1).padStart(2, '0')}-01`,
  index === 15 ? '离职' : '在职'
]);
insert('supervisors', ['id', 'name', 'gender', 'phone', 'hire_date', 'status'], supervisors);

const buildingNames = {
  1: ['本1', '本2', '东1', '东2', '北1', '北2'],
  2: ['101', '102', '103', '201', '202', '203'],
  3: ['1A', '2A', '1B', '2B', '1C', '2C', '1D', '2D'],
  4: ['1号公寓', '2号公寓', '3号公寓', '4号公寓']
};

const buildings = [];
for (const [campusId, names] of Object.entries(buildingNames)) {
  names.forEach((name, index) => {
    const id = buildings.length + 1;
    const gender = index % 2 === 0 ? '男' : '女';
    const unassigned = index % 7 === 0;
    buildings.push([id, Number(campusId), unassigned ? null : ((id - 1) % 15) + 1, name, gender, 6, unassigned ? '未分配' : '已分配']);
  });
}
insert('buildings', ['id', 'campus_id', 'supervisor_id', 'name', 'gender_limit', 'floors', 'assignment_status'], buildings);

const rooms = [];
const roomStats = new Map();
for (const building of buildings) {
  const buildingFee = building[1] === 4 ? 1500 : [500, 1000, 1500][(building[0] - 1) % 3];
  for (let floor = 1; floor <= 6; floor++) {
    for (const suffix of ['01', '02']) {
      const capacity = floor % 2 === 0 ? 6 : 4;
      const room = [
        rooms.length + 1,
        building[0],
        `${floor}${suffix}`,
        floor,
        capacity === 4 ? '四人间' : '六人间',
        capacity,
        buildingFee,
        '可入住'
      ];
      rooms.push(room);
      roomStats.set(room[0], { capacity, used: 0 });
    }
  }
}

const majorByCollege = {
  计算机科学与技术学院: ['计算机科学与技术', '软件工程', '人工智能'],
  商学院: ['工商管理', '会计学', '金融学'],
  外国语学院: ['英语', '日语', '翻译'],
  体育学院: ['体育教育', '运动训练'],
  王健法学院: ['法学', '知识产权'],
  纺织与服装工程学院: ['纺织工程', '服装设计与工程'],
  数学科学学院: ['数学与应用数学', '信息与计算科学'],
  物理科学与技术学院: ['物理学', '光电信息科学与工程'],
  纳米学院: ['纳米材料与技术', '新能源材料与器件'],
  苏州医学院: ['临床医学', '护理学', '药学'],
  艺术学院: ['视觉传达设计', '环境设计'],
  文学院: ['汉语言文学', '汉语国际教育'],
  传媒学院: ['新闻学', '广告学', '网络与新媒体'],
  机电工程学院: ['机械工程', '电气工程及其自动化'],
  轨道交通学院: ['车辆工程', '交通运输'],
  未来科学与工程学院: ['机器人工程', '智能制造工程'],
  国际创新药学院: ['药物制剂', '生物制药']
};

const firstNames = ['一诺', '子涵', '梓轩', '雨桐', '浩然', '思源', '欣怡', '明轩', '嘉怡', '宇航', '若溪', '启明', '嘉宁', '泽宇', '语晨', '奕辰', '可欣', '俊杰', '诗涵', '博文'];
const surnames = ['陈', '王', '李', '张', '刘', '杨', '赵', '黄', '周', '吴', '徐', '孙', '胡', '朱', '高', '林', '何', '郭', '马', '罗'];
const students = [];

for (const [collegeId, campusId, collegeName] of colleges) {
  const majors = majorByCollege[collegeName];
  const studentsPerCollege = campusId === 1 ? 60 : campusId === 2 ? 80 : campusId === 3 ? 240 : 120;
  for (let i = 0; i < studentsPerCollege; i++) {
    const admissionYear = String(22 + (students.length % 4)).padStart(2, '0');
    const majorIndex = i % majors.length;
    const major = majors[majorIndex];
    students.push([
      students.length + 1,
      collegeId,
      `${admissionYear}${String(collegeId).padStart(2, '0')}${String(41 + majorIndex).padStart(2, '0')}${String(students.length + 1).padStart(4, '0')}`,
      `${surnames[(collegeId + i) % surnames.length]}${firstNames[i % firstNames.length]}`,
      i % 2 === 0 ? '男' : '女',
      major,
      `20${admissionYear}级`,
      `${major}${admissionYear}${String((i % 3) + 1).padStart(2, '0')}`,
      `137${String(50000000 + students.length + 1).padStart(8, '0')}`,
      '未分配',
      '在校'
    ]);
  }
}

const roomsByBuilding = new Map();
for (const room of rooms) {
  if (!roomsByBuilding.has(room[1])) roomsByBuilding.set(room[1], []);
  roomsByBuilding.get(room[1]).push({ id: room[0], capacity: room[5], used: 0 });
}

const studentsByCampusGender = new Map();
for (const student of students) {
  const college = colleges.find(item => item[0] === student[1]);
  const key = `${college[1]}-${student[4]}`;
  if (!studentsByCampusGender.has(key)) studentsByCampusGender.set(key, []);
  studentsByCampusGender.get(key).push(student);
}

const occupancyTargets = [0.88, 0.72, 0.95, 0.61, 0.83, 0.54, 0.78, 0.91, 0.67, 0.86, 0.49, 0.74, 0.93, 0.57, 0.81, 0.69, 0.97, 0.63, 0.76, 0.58, 0.89, 0.66, 0.84, 0.52];
const checkIns = [];
const admissionDate = student => `${student[6].slice(0, 4)}-09-${String(((student[0] - 1) % 19) + 1).padStart(2, '0')}`;
const checkOutDate = student => {
  const year = Number(student[6].slice(0, 4));
  return year >= 2025
    ? `2026-05-${String(((student[0] - 1) % 20) + 1).padStart(2, '0')}`
    : `${year + 1}-07-${String(((student[0] - 1) % 19) + 1).padStart(2, '0')}`;
};

for (const building of buildings) {
  const buildingRooms = roomsByBuilding.get(building[0]);
  const totalCapacity = buildingRooms.reduce((sum, room) => sum + room.capacity, 0);
  const target = Math.min(totalCapacity - 2, Math.max(18, Math.round(totalCapacity * occupancyTargets[(building[0] - 1) % occupancyTargets.length])));
  const studentPool = studentsByCampusGender.get(`${building[1]}-${building[4]}`) || [];
  let assigned = 0;

  for (const room of buildingRooms) {
    while (room.used < room.capacity && assigned < target && studentPool.length) {
      const student = studentPool.shift();
      room.used += 1;
      assigned += 1;
      roomStats.get(room.id).used += 1;
      checkIns.push([student[0], room.id, room.used, admissionDate(student), null, '入住中']);
      student[9] = '已分配';
    }
  }
}

const unassignedStudents = students.filter(student => student[9] === '未分配');
for (const [index, student] of unassignedStudents.slice(0, 80).entries()) {
  const college = colleges.find(item => item[0] === student[1]);
  const building = buildings.find(item => item[1] === college[1] && item[4] === student[4]);
  const roomList = roomsByBuilding.get(building[0]);
  const room = roomList[index % roomList.length];
  checkIns.push([student[0], room.id, (index % Math.min(room.capacity, 4)) + 1, admissionDate(student), checkOutDate(student), '已退住']);
}

for (const room of rooms) {
  const stat = roomStats.get(room[0]);
  room[7] = stat.used >= stat.capacity ? '已满' : '可入住';
}

insert('rooms', ['id', 'building_id', 'room_no', 'floor', 'room_type', 'capacity', 'fee_per_semester', 'status'], rooms);
insert('students', ['id', 'college_id', 'student_no', 'name', 'gender', 'major', 'grade', 'class_name', 'phone', 'assignment_status', 'status'], students);
insert('check_ins', ['student_id', 'room_id', 'bed_no', 'check_in_date', 'check_out_date', 'status'], checkIns, false);

insert('repair_orders', ['room_id', 'reporter_id', 'item_name', 'description', 'priority', 'status', 'report_time', 'finish_time'], [
  [1, 1, '空调', '空调制冷效果差，需要检修', '普通', '处理中', '2026-05-20 09:30:00', null],
  [16, 41, '照明灯', '走廊灯闪烁，影响晚间出入', '紧急', '待处理', '2026-05-22 21:10:00', null],
  [97, 181, '门锁', '宿舍门锁松动，需要更换锁芯', '紧急', '已完成', '2026-05-18 11:00:00', '2026-05-19 15:30:00'],
  [241, 301, '空调遥控器', '遥控器按键失灵', '普通', '待处理', '2026-05-26 14:00:00', null]
], false);

insert('announcements', ['title', 'content', 'publisher', 'publish_time', 'status'], [
  ['端午假期宿舍安全提醒', '请同学们离宿前关闭空调、照明和插排电源，锁好门窗，贵重物品随身携带。', '管理员', '2026-05-24 09:00:00', '已发布'],
  ['本周宿舍卫生检查安排', '本周三下午将进行宿舍卫生抽查，请各宿舍提前整理公共区域和个人床位。', '管理员', '2026-05-25 10:30:00', '已发布'],
  ['夜间门禁时间提醒', '各校区宿舍楼夜间门禁时间为 23:00，请同学们合理安排晚间学习和出行。', '管理员', '2026-05-26 16:00:00', '已发布']
], false);

insert('transfer_applications', ['student_id', 'current_room_id', 'target_room_id', 'reason', 'status', 'apply_time', 'handle_time', 'handler_note'], [
  [1, 1, 12, '原宿舍靠近楼梯，夜间进出声音较明显，希望调整到安静房间', '待处理', '2026-05-18 10:20:00', null, null],
  [22, 6, 18, '当前宿舍与同班同学距离较远，希望调整到同楼相邻房间', '处理中', '2026-05-20 15:40:00', null, '管理员正在核实宿舍资源'],
  [41, 16, 27, '与同专业同班同学合住，便于小组作业和课程讨论', '已通过', '2026-05-15 09:10:00', '2026-05-16 14:30:00', '已核实目标宿舍有空床，同意调宿'],
  [181, 97, 108, '个人作息与当前宿舍差异较大，申请调整住宿环境', '已拒绝', '2026-05-14 19:00:00', '2026-05-15 11:20:00', '目标宿舍暂无合适空床，暂不通过'],
  [301, 241, 252, '身体原因希望调整到较低楼层，减少日常上下楼负担', '待处理', '2026-05-23 08:50:00', null, null]
], false);

const bills = rooms.map(room => {
  const roomId = room[0];
  const paid = roomId % 4 === 0;
  return [
    roomId,
    '2026-05',
    Number((65 + (roomId % 70) + room[5] * 3).toFixed(1)),
    Number((18 + (roomId % 25) + room[3]).toFixed(1)),
    paid ? '已缴费' : '未缴费',
    paid ? `2026-05-${String((roomId % 20) + 6).padStart(2, '0')} 18:30:00` : null
  ];
});
insert('utility_bills', ['room_id', 'bill_month', 'ac_electricity_fee', 'lighting_electricity_fee', 'status', 'paid_at'], bills, false);

insert('visitors', ['student_id', 'visitor_name', 'visitor_phone', 'relation', 'visit_time', 'leave_time'], [
  [1, '陈建国', '13600000001', '父亲', '2026-05-24 15:20:00', '2026-05-24 16:10:00'],
  [22, '王晓雨', '13600000002', '姐姐', '2026-05-25 10:00:00', null],
  [221, '李明', '13600000003', '同学', '2026-05-26 13:30:00', null]
], false);

fs.writeFileSync(path.join(__dirname, '..', 'db', 'sqlserver_seed_full.sql'), out.join('\n'), 'utf8');
console.log(`full seed generated: students=${students.length}, rooms=${rooms.length}, currentBeds=${checkIns.filter(row => row[4] === null).length}, checkIns=${checkIns.length}`);
