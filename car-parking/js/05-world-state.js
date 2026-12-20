"use strict";

// =========================================================================
// 5. تعريف أبعاد الجراج، المواقف الثمانية، والسيارات المركونة مسبقًا
// =========================================================================
const LOT = {
  minX: -15.5,
  maxX: 15.5,
  minZ: -13.0,
  maxZ: 13.0,
  gateZ: 11.5,
  gateHalfWidth: 3.4,
  bayWidth: 3.4,
  bayDepth: 5.4,
};

// قائمة المواقف الثمانية: 4 سيارات متنوعة (حديثة وكلاسيكية) + 4 مواقف فارغة للركن
const PARKING_BAYS = [
  // الصف الشمالي (السيارات تواجه -Z داخل الموقف، heading = 0)
  { id: "N1", x: -6.0,  z: -8.6, heading: 0,              occupied: true,  carColor: [0.82, 0.22, 0.16], style: "camaro70" },
  { id: "N2", x: -2.0,  z: -8.6, heading: 0,              occupied: false },
  { id: "N3", x:  2.0,  z: -8.6, heading: 0,              occupied: true,  carColor: [0.16, 0.18, 0.22], style: "g63" },
  { id: "N4", x:  6.0,  z: -8.6, heading: 0,              occupied: false },

  // الصف الغربي (السيارة تواجه -X داخل الموقف، heading = +PI/2)
  { id: "W1", x: -11.4, z: -2.0, heading:  Math.PI / 2,   occupied: true,  carColor: [0.82, 0.14, 0.16], style: "nsx92" },
  { id: "W2", x: -11.4, z:  2.6, heading:  Math.PI / 2,   occupied: false },

  // الصف الشرقي (السيارة تواجه +X داخل الموقف، heading = -PI/2)
  { id: "E1", x:  11.4, z: -2.0, heading: -Math.PI / 2,   occupied: true,  carColor: [0.88, 0.90, 0.94], style: "sedan" },
  { id: "E2", x:  11.4, z:  2.6, heading: -Math.PI / 2,   occupied: false },
];

// خريطة للوصول السريع للموقف باستخدام اسمه
const BAY_MAP = Object.fromEntries(PARKING_BAYS.map((b) => [b.id, b]));
const VACANT_BAYS = PARKING_BAYS.filter((b) => !b.occupied);

// مسارات الركن التلقائي المضمونة بدون أي تصادم مع السيارات أو الجدران
const AUTOPARK_PATHS = {
  N2: [
    { x: -1.0, z:  3.0 },
    { x: -2.0, z: -1.0 },
    { x: -2.0, z: -5.0 },
    { x: -2.0, z: -8.6 },
  ],
  N4: [
    { x:  2.8, z:  4.2 },
    { x:  5.2, z:  0.8 },
    { x:  6.0, z: -3.4 },
    { x:  6.0, z: -8.6 },
  ],
  W2: [
    { x: -1.4, z:  4.6 },
    { x: -3.8, z:  3.0 },
    { x: -6.4, z:  2.6 },
    { x: -11.4, z: 2.6 },
  ],
  E2: [
    { x:  1.4, z:  4.6 },
    { x:  3.8, z:  3.0 },
    { x:  6.4, z:  2.6 },
    { x:  11.4, z: 2.6 },
  ],
};

// العوائق الثابتة (AABB) المستخدمة في فحص التصادم مع السيارة
const STATIC_OBSTACLES = [
  // الأسوار المحيطة بالجراج
  { name: "North Wall", minX: -16.0, maxX: 16.0, minZ: -13.6, maxZ: -12.6 },
  { name: "West Wall",  minX: -16.0, maxX: -15.0, minZ: -13.5, maxZ: 12.1 },
  { name: "East Wall",  minX:  15.0, maxX:  16.0, minZ: -13.5, maxZ: 12.1 },
  // السور الجنوبي مقسوم لجزأين حول مدخل البوابة [-3.4, +3.4]
  { name: "South-West Wall", minX: -16.0, maxX: -3.4, minZ: 11.1, maxZ: 11.9 },
  { name: "South-East Wall", minX:   3.4, maxX: 16.0, minZ: 11.1, maxZ: 11.9 },
  // كشك الحارس وقاعدة البوابة
  { name: "Guard Booth", minX: -6.6, maxX: -4.2, minZ: 11.2, maxZ: 13.6 },
  { name: "Gate Pedestal", minX: -3.55, maxX: -2.85, minZ: 11.15, maxZ: 11.85 },
];

// إضافة الصناديق المحيطة بالسيارات المركونة مسبقًا + أعمدة مؤشرات LED خلف كل موقف
for (const bay of PARKING_BAYS) {
  // عمود مؤشر LED خلف كل موقف لمنع اختراق السيارة له
  const poleDist = LOT.bayDepth / 2 + 0.35;
  const px = bay.x - Math.sin(bay.heading) * poleDist;
  const pz = bay.z - Math.cos(bay.heading) * poleDist;
  STATIC_OBSTACLES.push({
    name: `Indicator Pole (${bay.id})`,
    minX: px - 0.18,
    maxX: px + 0.18,
    minZ: pz - 0.18,
    maxZ: pz + 0.18,
  });

  if (!bay.occupied) continue;
  const isHorizontal = Math.abs(Math.sin(bay.heading)) > 0.7;
  const halfX = isHorizontal ? 2.22 : 1.02;
  const halfZ = isHorizontal ? 1.02 : 2.22;
  STATIC_OBSTACLES.push({
    name: `Parked Car (${bay.id})`,
    minX: bay.x - halfX,
    maxX: bay.x + halfX,
    minZ: bay.z - halfZ,
    maxZ: bay.z + halfZ,
  });
}

// أعمدة البوابة اليمنى ولافتة (P) وأعمدة الإنارة في الأركان الأربعة
STATIC_OBSTACLES.push(
  { name: "Gate Right Post", minX: 2.96, maxX: 3.44, minZ: 11.26, maxZ: 11.74 },
  { name: "Parking Sign Pole", minX: 4.12, maxX: 4.48, minZ: 11.92, maxZ: 12.28 },
  { name: "Lamp Post (NW)", minX: -14.84, maxX: -14.36, minZ: -12.24, maxZ: -11.76 },
  { name: "Lamp Post (NE)", minX:  14.36, maxX:  14.84, minZ: -12.24, maxZ: -11.76 },
  { name: "Lamp Post (SW)", minX: -14.84, maxX: -14.36, minZ:  10.16, maxZ:  10.64 },
  { name: "Lamp Post (SE)", minX:  14.36, maxX:  14.84, minZ:  10.16, maxZ:  10.64 }
);

// عائق ذراع البوابة (يُفعّل فقط عندما تكون الزاوية أقل من 0.85 راديان)
const GATE_OBSTACLE = {
  name: "Barrier Gate",
  isGate: true,
  minX: -3.2,
  maxX:  3.2,
  minZ: 11.3,
  maxZ: 11.7,
};

// حدود خارجية شاملة للجراج + طريق الدخول العريض + الشارع الرئيسي الممتد (400م طول × 22م عرض)
const ROAD_BOUNDS = {
  minX: -15.0,
  maxX: 15.0,
  minZ: -12.6,
  maxZ: 43.4,
  avenueMinX: -194.0,
  avenueMaxX: 194.0,
  avenueStartZ: 21.6,
  approachHalfWidth: 5.0,
};

// مواقع الأشجار المحيطة بالموقف وعلى جانبي الشارع الرئيسي الممتد (400م)
const TREES = [
  [-19.0, -14.5, 1.15],
  [-19.5,  -4.0, 1.00],
  [-19.2,   7.5, 1.20],
  [-13.0,  16.5, 1.05],
  [ -8.6,  17.5, 0.95],
  [  8.8,  17.2, 1.10],
  [ 13.5,  16.2, 1.00],
  [ 19.2,   7.0, 1.20],
  [ 19.5,  -4.5, 1.00],
  [ 19.0, -14.8, 1.12],
  [ -9.0, -17.0, 1.05],
  [  0.0, -17.6, 1.25],
  [  9.2, -16.8, 1.00],
  // أشجار صف الشارع الرئيسي (شمال وجنوب الطريق الواسع الممتد حتى ±178م)
  [-178, 20.0, 1.15], [-148, 20.0, 1.08], [-118, 20.0, 1.16], [-92, 20.0, 1.10],
  [-68, 20.0, 1.12], [-50, 20.0, 1.15], [-34, 20.0, 1.05], [-20, 20.0, 1.12],
  [20, 20.0, 1.10], [34, 20.0, 1.18], [50, 20.0, 1.05], [68, 20.0, 1.12],
  [92, 20.0, 1.10], [118, 20.0, 1.16], [148, 20.0, 1.08], [178, 20.0, 1.15],
  [-178, 46.8, 1.16], [-148, 46.8, 1.10], [-118, 46.8, 1.18], [-92, 46.8, 1.12],
  [-70, 46.8, 1.18], [-52, 46.8, 1.20], [-36, 46.8, 1.08], [-18, 46.8, 1.15], [0, 46.8, 1.12],
  [18, 46.8, 1.18], [36, 46.8, 1.05], [52, 46.8, 1.20], [70, 46.8, 1.15],
  [92, 46.8, 1.12], [118, 46.8, 1.18], [148, 46.8, 1.10], [178, 46.8, 1.16],
];

// مبانٍ منخفضة التفاصيل في الخلفية لمنح المشهد عمقًا ثلاثي الأبعاد
const BUILDINGS = [
  { x: -27, z: -20, w: 9,  h: 13, d: 8, col: [0.80, 0.84, 0.90] },
  { x: -14, z: -26, w: 12, h: 17, d: 8, col: [0.74, 0.80, 0.88] },
  { x:   2, z: -28, w: 11, h: 20, d: 9, col: [0.82, 0.85, 0.90] },
  { x:  16, z: -26, w: 10, h: 14, d: 8, col: [0.76, 0.81, 0.88] },
  { x:  28, z: -18, w: 9,  h: 11, d: 8, col: [0.83, 0.86, 0.90] },
  { x: -28, z:   2, w: 8,  h: 10, d: 10, col: [0.79, 0.83, 0.88] },
  { x:  28, z:   2, w: 8,  h: 12, d: 10, col: [0.77, 0.82, 0.88] },
];

// =========================================================================
// 6. حالة المحاكاة (State)
// =========================================================================
const CAR_SPECS = {
  halfWidth: 0.96,
  halfLength: 2.16,
  wheelbase: 2.64,
  wheelRadius: 0.36,
  wheelWidth: 0.28,
  maxSpeed: 16.5,
  maxReverse: -4.8,
  maxSteer: 0.66,
};

// نسب السرعات الخمس وتسارع كل نقلة (ناقل حركة أوتوماتيكي ناعم وواقعي: D1 → D5)
const GEAR_MAX_SPEEDS = [0, 4.0, 7.4, 10.8, 13.8, 17.0];
const GEAR_ACCEL      = [0, 3.6, 3.0,  2.5,  2.0,  1.6];

const state = {
  // حالة سيارة اللاعب (تبدأ متوقفة والمحرك مطفأ OFF حتى يقوم اللاعب بتشغيلها)
  engineOn: false,
  car: {
    x: 0.0,
    z: 15.8,
    yaw: 0.0,
    speed: 0.0,
    steerAngle: 0.0,
    wheelSpin: 0.0,
    braking: false,
    reversing: false,
    pitch: 0.0,
    roll: 0.0,
    gearNum: 1,
    rpm: 0,
    shiftCutTimer: 0.0,
    shiftCooldown: 0.0,
    engineStarterTimer: 0.0,
  },

  // قيم مصفوفة التحجيم (Scaling Matrix) للسيارة وأجزائها
  scale: {
    whole: 1.0,
    body: 1.0,
    wheels: 1.0,
  },

  // حالة البوابة، المصابيح، والوضع الليلي
  gateOpen: false,
  gateAngle: 0.0, // 0 = أفقية مغلقة، +1.48 راديان (~85°) = مرفوعة مفتوحة
  gateOpenedFromSide: null, // الجهة التي فُتحت منها البوابة ("inside" أو "outside" أو "crossing")
  lightsOn: true,
  nightMode: false,
  nightFactor: 0.0, // يتدرج بسلاسة بين 0 (نهار) و 1 (ليل)

  // الموقف المستهدف وموديل سيارة اللاعب (SU7 Max بلون Lava Orange) والركن التلقائي
  playerCarModel: "su7",
  targetBayId: "N2",
  parkedBayId: null,
  autoPark: {
    active: false,
    bayId: null,
    waypoints: [],
    wpIndex: 0,
    shifting: false,
    recovery: { active: false, dir: -1, steer: 0, timer: 0, moved: 0, attempts: 0 },
  },

  // حالة التصادم والرسائل
  collisionTimer: 0.0,
  collisionText: "",
  lastGateWarnTime: 0.0,
  wasParked: false,

  // نظام الكاميرا (3 أوضاع: orbit / chase / top + 3 أطوار زوم والافتراضي هو المتوسط 1)
  cam: {
    mode: "chase",
    zoomLevel: 1, // 0: Close (قريب) | 1: Medium (متوسط - افتراضي) | 2: Far (بعيد)
    yaw: 0.42,
    pitch: 0.48,
    distance: 19.5,
    targetYaw: 0.42,
    targetPitch: 0.48,
    targetDistance: 19.5,
    eye: [0, 3.2, 23.2],
    target: [0, 1.0, 12.8],
  },

  // الغيار النشط لدواسة البنزين (D للأمام / R للخلف)
  driveGear: "D",

  // حالة مفاتيح القيادة والدركسيون والدواسات
  input: {
    forward: false,
    backward: false,
    left: false,
    right: false,
    brake: false,
    gas: false,
    wheelSteer: null,
  },

  elapsed: 0.0,
};
