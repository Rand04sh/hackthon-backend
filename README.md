# Shafaf (شفاف) Backend

واجهة برمجية (REST API) لمنصة إعلانات العقارات السكنية للإيجار —تركّز على شفافية الإعلانات عبر نظام تحقق من الملكية وإعادة تأكيد دورية.

## 1. نظرة عامة

Shafaf يتيح للمستخدمين نشر إعلانات سكنية للإيجار في أحياء محددة، مع:

- رفع صور الإعلانات إلى Cloudinary.
- **Listing Verification**: تأكيد دوري كل 7 أيام — الإعلانات غير المؤكدة تُخفى تلقائياً.
- **Ownership Verification**: رفع إثباتات ملكية خاصة يراجعها Admin (قبول/رفض مع سبب).
- إدارة حالة الإعلان: `active` / `hidden` / `rented`.
- حذف الحساب يتبعه حذف كل الإعلانات وملفات Cloudinary المرتبطة (مع سجل تنظيف دائم).

## 2. التقنيات

| الطبقة | التقنية |
|---|---|
| Framework | NestJS 12 + Express 5 |
| Database | MongoDB + Mongoose |
| Auth | JWT (`@nestjs/jwt` + Passport) |
| الملفات | Cloudinary (`cloudinary@2.x`) — صور عامة + مستندات `authenticated` |
| Jobs | `@nestjs/schedule` (cron) |
| Validation | `class-validator` + `class-transformer` |
| Docs | Swagger (`@nestjs/swagger`) |
| Tests | Vitest |
| Lint | oxlint (type-aware) |
| Monitoring | NestJS Observe (اختياري) |

## 3. المتطلبات

- Node.js 20+ (يفضل LTS)
- npm 10+
- MongoDB (محلي أو Atlas)
- حساب Cloudinary

## 4. التثبيت والتشغيل

```bash
npm install
cp .env.example .env   # ثم املأ القيم
npm run start:dev      # http://localhost:3000
```

## 5. MongoDB Atlas

1. أنشئ cluster على <https://cloud.mongodb.com>.
2. أنشئ Database User (Database Access).
3. Network Access → أضف IP جهازك أو `0.0.0.0/0` للتطوير.
4. Connect → Drivers → انسخ Connection String:
   ```
   MONGODB_URI=mongodb+srv://<user>:<password>@cluster0.xxxx.mongodb.net/shafaf?retryWrites=true&w=majority
   ```
5. للتشغيل المحلي بدون Atlas: `mongodb://localhost:27017/shafaf`

## 6. Cloudinary

1. أنشئ حساباً على <https://cloudinary.com> → Dashboard.
2. انسخ **Cloud name** و**API Key** و**API Secret**.
3. ضعها في `.env` (`CLOUDINARY_*`).

ملاحظتان:
- صور الإعلانات تُخزَّن `type: 'upload'` (روابط عامة مقصودة).
- مستندات إثبات الملكية تُخزَّن `type: 'authenticated'` في مجلد `shafaf/verifications` — لا تُقدَّم إلا عبر روابط موقّعة مؤقتة (15 دقيقة) يولّدها الـ API بعد فحص صلاحيات Admin.

## 7. متغيرات البيئة

| المتغير | مطلوب | الوصف |
|---|---|---|
| `PORT` | لا (3000) | منفذ السيرفر |
| `NODE_ENV` | لا (development) | `development`/`test`/`production` |
| `MONGODB_URI` | **نعم** | Connection string بصيغة `mongodb://` أو `mongodb+srv://` |
| `JWT_SECRET` | **نعم** | سر توقيع JWT — **32 حرفاً على الأقل** |
| `JWT_EXPIRES_IN` | لا (1h) | مدة صلاحية التوكن |
| `CORS_ORIGIN` | لا | أصول مسموحة مفصولة بفواصل |
| `CLOUDINARY_CLOUD_NAME` | **نعم** | اسم السحابة |
| `CLOUDINARY_API_KEY` | **نعم** | مفتاح API |
| `CLOUDINARY_API_SECRET` | **نعم** | سر API |
| `OBSERVE_APP_KEY` / `OBSERVE_APP_SECRET` | لا | يكتبهما `npx @nestjs/observe link` |

التحقق يتم عبر Joi عند الإقلاع — أي قيمة ناقصة/خاطئة توقف التشغيل.

## 8. الأوامر

```bash
npm run start:dev     # تطوير مع watch
npm run start        # تشغيل عادي
npm run build        # بناء إلى dist/
npm run start:prod   # تشغيل المبني
npm test             # كل الاختبارات (Vitest)
npm run test:watch   # وضع المراقبة
npm run test:cov     # تغطية
npm run lint         # oxlint --type-aware
```

## 9. Swagger

في بيئة **غير production** فقط:

```
http://localhost:3000/api/docs
```

جميع المسارات المحمية تقبل `Authorization: Bearer <access-token>` عبر زر Authorize.

## 10. المصادقة JWT

- `POST /auth/register` — `{name, email, password}` → مستخدم جديد (role: `user`).
- `POST /auth/login` — `{email, password}` → `{access_token}`.
- كل طلب محمي يرسل `Authorization: Bearer <access_token>`.
- الأدوار: `user` و`admin` فقط. Admin endpoints تتحقق من `role` داخل الـ service/guard.

## 11. الـ API endpoints

### Auth
| Method | Path | الوصف |
|---|---|---|
| POST | `/auth/register` | تسجيل |
| POST | `/auth/login` | دخول → token |
| GET | `/auth/profile` | الملف الشخصي (JWT) |
| GET | `/auth/admin` | فحص صلاحية admin |

### Users
| Method | Path | الوصف |
|---|---|---|
| GET | `/users` | كل المستخدمين (admin) |
| GET | `/users/:id` | مستخدم واحد (self/admin) |
| PATCH | `/users/:id` | تحديث (self/admin) |
| DELETE | `/users/:id` | **حذف الحساب + كل إعلاناته وملفاته نهائياً** (self/admin) |

### Properties
| Method | Path | الوصف |
|---|---|---|
| POST | `/properties` | إنشاء إعلان (multipart: حقول + `images`) |
| GET | `/properties` | قائمة عامة — `active` فقط + بحث/فلاتر/pagination |
| GET | `/properties/my` | إعلانات المستخدم الحالي **بكل الحالات** (JWT) |
| GET | `/properties/:id` | إعلان واحد نشط |
| PATCH | `/properties/:id` | تعديل (owner/admin، multipart) |
| PATCH | `/properties/:id/rent` | تحويل إلى `rented` (owner/admin) |
| POST | `/properties/:id/confirm` | تأكيد صحة الإعلان (owner/admin) |
| DELETE | `/properties/:id` | حذف الإعلان (owner/admin) |

### Listing Verification (تلقائي)
- Cron يومي 00:00: أي إعلان `active` مرّ على `lastConfirmedAt` أكثر من **7 أيام** → `hidden`.
- `POST /properties/:id/confirm` يحدّث `lastConfirmedAt` ويعيد `hidden → active`.
- `rented` لا يتأثر أبداً بالـ cron أو confirm.

### Ownership Verification
| Method | Path | الوصف |
|---|---|---|
| POST | `/properties/:id/verification-documents` | رفع إثباتات (multipart `documents`، owner فقط) → `pending` |
| GET | `/properties/verification/pending` | طلبات معلقة + pagination (admin) |
| GET | `/properties/verification/:propertyId/documents` | روابط موقّعة 15 دقيقة (admin) |
| POST | `/properties/verification/:propertyId/approve` | قبول → `approved` + إعادة `active` إن كان مخفياً بسبب الرفض |
| POST | `/properties/verification/:propertyId/reject` | رفض `{reason}` إجباري → `rejected` + إخفاء الإعلان |

الحالات: `unsubmitted → pending → approved | rejected`. المالك يعيد التقديم بعد `rejected`.

### Health
| Method | Path | الوصف |
|---|---|---|
| GET | `/health` | فحص حالة الخدمة |

## 12. رفع الصور والمستندات

### صور الإعلانات (`images` في POST/PATCH /properties)
- multipart/form-data، حقل `images` — حتى **10 ملفات**
- كل ملف ≤ **5MB**
- MIME `image/*` + **فحص magic bytes** (JPEG/PNG/GIF/WEBP/BMP) — MIME مزيّف يُرفض
- exceeding الحدود: `413` للحجم، `400` للعدد/النوع
- PATCH مع ملفات جديدة يستبدل القديمة ويحذفها من Cloudinary؛ `clearImages=true` (بدون ملفات) يمسح الكل

### مستندات إثبات الملكية (`documents`)
- حتى **5 ملفات**، كل ملف ≤ **10MB**
- PDF أو صور فقط (MIME + magic bytes)
- تخزين `authenticated` في `shafaf/verifications` — **لا روابط عامة**؛ الوصول فقط عبر روابط موقّعة 15 دقيقة لـ admin
- المستندات لا تظهر في أي استجابة عامة

## 13. حالات الإعلان `status`

| الحالة | المعنى |
|---|---|
| `active` | ظاهر في البحث العام |
| `hidden` | مخفي — بإخفاء cron (7 أيام بلا تأكيد) أو رفض التحقق |
| `rented` | مستأجَر — لا يختفي بـ cron ولا يعود active بالـ confirm |

## 14. Pagination والبحث والفلاتر

كل قوائم تدعم `page` (افتراضي 1)، `limit` (1–100، افتراضي 10)، وتُرجع:

```json
{ "data": [...], "meta": { "page": 1, "limit": 10, "total": 0, "totalPages": 0 } }
```

على `GET /properties` و`/properties/my` و`/properties/verification/pending`:

| Param | الوصف |
|---|---|
| `search` | بحث نصي في `title`/`description` (regex آمن) |
| `propertyType` | `student` أو `family` |
| `neighborhood` | `الزقزقانية` أو `الدعتور` |
| `minPrice` / `maxPrice` | نطاق السعر بالليرة السورية (SYP) |
| `sortBy` / `sortOrder` | `price`/`createdAt`/`title` + `asc`/`desc` |
| `filters[...]` | equality على الحقول المسموحة فقط (whitelist) |

ملاحظات أمنية: `GET /properties` يفرض `status=active` دائماً — لا يمكن تجاوزه؛ `filters` لا تقبل حقولاً خارج whitelist؛ العملة الوحيدة المقبولة `SYP`.
