# دليل المناقشة السريع — 3D Smart Car Parking Simulation (Pure WebGL 1.0)

المشروع مبني بالكامل بـ **HTML + CSS + Vanilla JavaScript + Pure WebGL 1.0** بدون أي مكتبات جرافيكس خارجية (لا Three.js ولا Babylon.js). تم تقسيم الكود إلى **9 ملفات منظمة** داخل مجلد `car-parking/js/` بحيث يمثل كل ملف مفهومًا واحدًا من مفاهيم الجرافيكس، ومربوطة في `index.html` بترتيب ثابت باستخدام `<script defer>` حتى تعمل على **GitHub Pages** وأيضًا أوفلاين (`file://`) بدون أخطاء CORS.

---

## 1. خريطة الملفات (`car-parking/js/`)

| # | الملف | المسؤولية |
|---|---|---|
| 1 | `01-webgl-math.js` | تهيئة سياق **WebGL 1.0** (مع `antialias: true` و`stencil: true`) + مكتبة مصفوفات **4×4 Column-Major** (`Translate`, `Scale`, `RotateX/Y/Z`, `FromQuat`, `Perspective`, `LookAt`, `ShadowPlane`). |
| 2 | `02-shaders.js` | كتابة وتجميع برامج **GLSL Shaders** (`Vertex` و`Fragment`) للمجسمات (إضاءة + خامات + لمعة + قص ألفا `alphaCutoff` للورق) ولسطح السماء المتدرج، واستخراج مواقع الـ Attributes والـ Uniforms. |
| 3 | `03-geometry-textures.js` | بناء الـ **Buffers** الأساسية يدويًا (`Cube`, `Cylinder`, `Frustum`, `Sphere`, `Sky Quad`) + دالة الرسم الموحّدة `drawMesh` + `isPointVisible` (Frustum Culling) + توليد الخامات الإجرائية بـ **Canvas2D** (أسفلت، أرصفة، مباني، لوحات مصرية، خطوط المواقف). |
| 4 | `04-glb-loader.js` | قارئ ملفات **GLB / glTF 2.0** ثنائي يدوي (`parseGLBArrayBuffer`) يدعم `node.matrix` و`UINT32` indices وتعدد الخامات والزجاج الشفاف و`KHR_materials_pbrSpecularGlossiness`، مع `preloadCarModels()` للتحميل غير المتزامن. |
| 5 | `05-world-state.js` | أبعاد الجراج والشارع الرئيسي (400م × 22م)، المواقف الـ 8، السيارات المركونة، العوائق (`OBB/AABB`)، مواصفات السيارة `CAR_SPECS`، وحالة المحاكاة `state`. |
| 6 | `06-audio.js` | محرك الصوت `soundEngine` باستخدام **Web Audio API** (تشغيل/إيقاف المحرك، تردد الـ RPM مع نقلات الجير، صوت احتكاك الفرامل، والتصادم). |
| 7 | `07-physics-autopark.js` | كشف التصادم ثنائي الأبعاد **2D SAT (`OBB × AABB`)** + فحص نجاح الركن + فيزياء العربية (Bicycle Model + 5-Speed Automatic Gearbox) + نظام **Smart Auto-Park** مع `probeArcClearance` و`pickBestEscapeArc` (مناورة 3-Point Turn عند وجود عائق). |
| 8 | `08-renderer.js` | دوال الرسم ثلاثي الأبعاد: `drawCar` (العجل مع عزل الكليبر `SM_Brake_` ومطابقة محور الدوران، السائق المجسم، اللوحات المعدنية مرتبطة بـ `bodyRoot`) + الشارع والمباني والأشجار (مع **Tree LOD**) + `resizeCanvas` + `renderScene`. |
| 9 | `09-ui-main.js` | مراجع عناصر الـ HUD (`ui`)، تحديث القراءات مع التخزين المؤقت (`lastHud`)، ربط الكيبورد والماوس وأزرار اللمس المتعدد، وحلقة الأنيميشن الرئيسية `frame()`. |

---

## 2. لو الدكتور سأل عن ... ← افتح ...

| سؤال الدكتور | الملف | الدالة / الجزء |
|---|---|---|
| إزاي شغّلت WebGL من غير Three.js؟ | `01-webgl-math.js` | `canvas.getContext("webgl", ...)` |
| إزاي بتعمل التحويلات الهندسية (Transformations)؟ | `01-webgl-math.js` | `mat4Translate`, `mat4RotateX/Y/Z`, `mat4Scale`, `mat4Multiply` |
| الكاميرا شغّالة إزاي؟ (View & Projection) | `01-webgl-math.js` و `07-physics-autopark.js` | `mat4Perspective`, `mat4LookAt`, `updateCamera()` |
| الإضاءة والـ Shaders مكتوبة فين؟ | `02-shaders.js` | `createShader`, `createProgram`, GLSL `MESH_VS` / `MESH_FS` |
| الظل الواقعي على الأرض معمول إزاي؟ | `01-webgl-math.js` و `08-renderer.js` | `mat4ShadowPlane()` + **Stencil Buffer** داخل `renderScene()` لمنع تكرار تظليل نفس البكسل |
| إزاي بتحط خامات على الأسفلت والأرصفة واللوحات؟ | `03-geometry-textures.js` | `createCanvasTexture`, `createProceduralTextures` |
| إزاي بتقرأ موديلات السيارات `.glb` من غير مكتبة؟ | `04-glb-loader.js` | `parseGLBArrayBuffer`, `getAccessorTypedArray` |
| كشف التصادم بين العربية والعوائق معمول إزاي؟ | `07-physics-autopark.js` | `getCarCorners`, `obbIntersectsAABB`, `findCollision` (**2D SAT**) |
| حركة العربية ونقلات السرعات فين؟ | `07-physics-autopark.js` | `updateSimulation(dt)` |
| الركن التلقائي لما يكون فيه عائق قدام العربية بيشتغل إزاي؟ | `07-physics-autopark.js` | `probeArcClearance`, `pickBestEscapeArc`, `buildAutoParkWaypoints` |
| ليه عجل الـ G63 والـ SU7 بيلف صح والكليبر ثابت؟ | `08-renderer.js` | `collectNode()` جوا `drawCar()` — الدوران بيتطبق **قبل** `node.matrix` مع عكس الإشارة لجهة اليمين |
| إزاي حسّنت الأداء للتابلت والموبايل (60 FPS)؟ | `03-geometry-textures.js` و `08-renderer.js` و `09-ui-main.js` | Frustum Culling (`isPointVisible`), Tree LOD, `staticCarCache`, Mipmaps + Anisotropic Filtering, Lazy `gl.BLEND`, Cached `resizeCanvas` و`lastHud` |

---

## 3. مسار الفريم الواحد (Render Pipeline)

```text
requestAnimationFrame(frame)        [09-ui-main.js]
  ├── updateSimulation(dt)          [07-physics-autopark.js]
  │     ├── تحديث الإدخال / Auto-Park (مع فحص العوائق والـ 3-Point Recovery)
  │     ├── حساب السرعة والتوجيه والنقلات (D1..D5)
  │     ├── فحص التصادم (2D SAT) وتحريك البوابة والكاميرا
  │     └── تحديث الصوت (RPM / فرامل / تصادم)  [06-audio.js]
  └── renderScene()                 [08-renderer.js]
        ├── رسم السماء المتدرجة (Sky Quad)
        ├── رسم الأرضية والشارع والمواقف والمباني والأشجار (مع Frustum Culling + Tree LOD)
        ├── رسم السيارات المركونة (من staticCarCache) وسيارة اللاعب (drawCar)
        └── رسم الظل المسطّح على الأرض باستخدام mat4ShadowPlane + Stencil Buffer
```

---

## 4. البرانشات (Branches)
- **`main`**: أحدث نسخة مقسّمة إلى `js/` **بدون كومنتات** (للتسليم/العرض النضيف).
- **`detailed-comments`**: نفس النسخة المقسّمة **بكامل الكومنتات العربية التفصيلية** (للمذاكرة والمناقشة).
