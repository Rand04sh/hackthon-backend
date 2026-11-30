# Shafaf (شفاف) Backend

واجهة برمجية (REST API) لمنصة إعلانات العقارات السكنية للإيجار —تركّز على شفافية الإعلانات عبر نظام تحقق من الملكية وإعادة تأكيد دورية.

## 1. نظرة عامة

Shafaf يتيح للمستخدمين نشر إعلانات سكنية للإيجار في أحياء محددة، مع:

- رفع صور الإعلانات إلى Cloudinary.
- **Listing Verification**: تأكيد دوري كل 7 أيام — الإعلانات غير المؤكدة تُخفى تلقائياً.
- **Ownership Verification**: رفع إثباتات ملكية خاصة يراجعها Admin (قبول/رفض مع سبب).
- إدارة حالة الإعلان: `active` / `hidden` / `rented`.
- نظام بلاغات (`reports`) يتيح للمستخدمين الإبلاغ عن الإعلانات ويتخذ Admin إجراءً (`HIDE`/`DELETE`/`NONE`).
- طلبات تواصل (`contact-requests`) ومراجعات (`reviews`) مرتبطة بطلب تواصل مؤكَّد.
- حذف الحساب **لا يحذف الإعلانات نهائياً** — يحوّلها إلى soft-delete (`deletedAt`) مع تنظيف ملفات Cloudinary (مع سجل تنظيف دائم لإعادة المحاولة).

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

ملاحظات:
- صور الإعلانات تُخزَّن `type: 'upload'` (روابط عامة مقصودة).
- مستندات إثبات الملكية تُخزَّن `type: 'authenticated'` في مجلد `shafaf/verifications` — لا تُقدَّم إلا عبر روابط موقّعة مؤقتة (15 دقيقة) يولّدها الـ API بعد فحص صلاحيات Admin.
- عند فشل حذف ملف من Cloudinary (حذف إعلان/حساب)، يُسجَّل في مجموعة `AssetCleanup` وتعيد مهمة cron (كل 30 دقيقة) محاولة حذفه لاحقاً — لا تبقى ملفات يتيمة بصمت.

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
| `ADMIN_NAME` / `ADMIN_EMAIL` / `ADMIN_PASSWORD` | لا (CLI فقط) | بيانات أول حساب admin — تُستخدم فقط عبر `npm run admin:create` |

التحقق يتم عبر Joi عند الإقلاع — أي قيمة ناقصة/خاطئة توقف التشغيل.

## 8. الأوامر

```bash
npm run start:dev     # تطوير مع watch
npm run start        # تشغيل عادي
npm run build        # بناء إلى dist/
npm run start:prod   # تشغيل المبني
npm test             # unit tests (Vitest)
npm run test:e2e     # e2e + integration tests (Vitest)
npm run test:integration  # integration tests فقط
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

- `POST /auth/register` — `{name, email, password}` → مستخدم جديد (role: `user` دائماً).
- `POST /auth/login` — `{email, password}` → `{accessToken}`.
- كل طلب محمي يرسل `Authorization: Bearer <access_token>`.
- الأدوار: `user` و`admin` فقط. Admin endpoints تتحقق من `role` داخل الـ service/guard.
- **لا يمكن تعيين `role` عبر API**: `ValidationPipe` يرفض الحقول غير المعرّفة (`forbidNonWhitelisted`)، والـ services تتجاهل `role` دفاعياً في register/update.

### إنشاء أول حساب Admin (Bootstrap)

لا يوجد أي endpoint عام لإنشاء admin. الحساب الأول يُنشأ عبر CLI فقط:

```bash
# في .env عيّن:
#   ADMIN_NAME="اسم المدير"
#   ADMIN_EMAIL="admin@example.com"
#   ADMIN_PASSWORD="كلمة-مرور-قوية-8-أحرف-على-الأقل"
npm run admin:create   # يبني المشروع ثم يشغّل dist/admin/create-admin.cli.js
```

- يتطلب `MONGODB_URI` فقط (يقرأ `.env` تلقائياً) — لا يحتاج التطبيق يعمل.
- **يرفض العمل إذا وُجد admin نشط** (`role=admin` و`deletedAt=null`).
- آمن عند التزامن: قفل ذرّي في مجموعة `admin_bootstraps` يضمن فائزاً واحداً فقط، ويُستعاد تلقائياً إذا توقفت العملية (قفل قديم يُسترد بعد 5 دقائق).
- كلمة المرور تُجزّأ بنفس آلية التسجيل (`bcrypt` عبر `hashPassword`) — **لا تُخزَّن ولا تُطبع في الـ logs**.
- بيانات الأدمن تأتي من env فقط — لا أسرار ثابتة في الكود.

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
| DELETE | `/users/:id` | حذف الحساب (self/admin) — soft-delete للإعلانات + تنظيف Cloudinary، انظر قسم «حذف الحساب» |

### Properties
| Method | Path | الوصف |
|---|---|---|
| POST | `/properties` | إنشاء إعلان (multipart: حقول + `images`) |
| GET | `/properties` | قائمة عامة — `active` فقط + بحث/فلاتر/pagination |
| GET | `/properties/my` | إعلانات المستخدم الحالي **بكل الحالات** (JWT) |
| GET | `/properties/:id` | إعلان واحد نشط |
| PATCH | `/properties/:id` | تعديل (owner/admin، multipart) |
| PATCH | `/properties/:id/rent` | تحويل إلى `rented` (owner/admin) |
| POST | `/properties/:id/confirm` | تأكيد صحة الإعلان — يحدّث `lastConfirmedAt` ويعيد `hidden → active` (owner/admin؛ لا يعمل على `rented` أو المخفي ببلاغ) |
| POST | `/properties/:id/unhide` | استعادة إعلان أُخفي ببلاغ (`hiddenByReport`) → `active` (**admin فقط**) |
| DELETE | `/properties/:id` | حذف الإعلان — soft-delete عبر `deletedAt` (owner/admin) |

ملاحظات: `PATCH /:id/rent` يرفض العقارات `hidden` (يجب confirm أولاً)؛ والعقار المخفي بقرار بلاغ (`hiddenByReport`) لا يستعيده confirm — بل `POST /:id/unhide` من Admin فقط.

### حذف الحساب `DELETE /users/:id`

حذف الحساب **ليس hard delete** للبيانات التشغيلية:

- سجل المستخدم يُخفى (اسم `Deleted user`، بريد `deleted-<id>@deleted.local`، كلمة مرور عشوائية، `deletedAt`) — ولا يمكن استخدام توكنه بعد الحذف.
- عقارات المستخدم التي لم تُحذف سابقاً تحصل على `deletedAt` (soft-delete) — **لا تُحذف سجلاتها نهائياً**، وتحتفظ العقارات المحذوفة سابقاً بتاريخ حذفها الأصلي.
- صور العقارات ومستندات إثبات الملكية تُحذف من Cloudinary — من **جميع** عقارات المستخدم بما فيها المحذوفة سابقاً (لا ملفات يتيمة)؛ الفاشل يُسجَّل في `AssetCleanup` لإعادة المحاولة كل 30 دقيقة.
- سجلات `Contact Requests` و`Reviews` و`Reports` وعقارات المستخدم التاريخية **تبقى محفوظة**.

### Listing Verification (تلقائي)
- Cron يومي 00:00: أي إعلان `status=active` و`deletedAt=null` مرّ على `lastConfirmedAt` أكثر من **7 أيام** → `hidden`.
- العقارات المحذوفة soft-deleted **مستثناة** من الـ cron؛ `rented` و`hidden` لا يتأثران أبداً.
- `POST /properties/:id/confirm` يحدّث `lastConfirmedAt` ويعيد `hidden → active` (إلا إن كان `rented`).

### Ownership Verification
| Method | Path | الوصف |
|---|---|---|
| POST | `/properties/:id/verification-documents` | رفع إثباتات (multipart `documents`، owner فقط) → `pending` |
| GET | `/properties/verification/pending` | طلبات معلقة + pagination (admin) |
| GET | `/properties/verification/:propertyId/documents` | روابط موقّعة 15 دقيقة (admin) |
| POST | `/properties/verification/:propertyId/approve` | قبول → `approved` + إعادة `active` إن كان مخفياً بسبب الرفض |
| POST | `/properties/verification/:propertyId/reject` | رفض `{reason}` إجباري → `rejected` + إخفاء الإعلان |

الحالات: `unsubmitted → pending → approved | rejected`. المالك يعيد التقديم بعد `rejected`.

### Reports (بلاغات العقارات)
| Method | Path | الوصف |
|---|---|---|
| POST | `/reports` | إنشاء بلاغ `{propertyId, reason, details?}` (JWT) — لا يمكن الإبلاغ عن عقارك أو المحذوفة |
| GET | `/reports` | قائمة بلاغات + فلاتر `status`/`reason` + pagination (**admin**) |
| GET | `/reports/:id` | بلاغ محدد (**admin**) |
| POST | `/reports/:id/accept` | قبول بلاغ `{action, note?}` — `HIDE`/`DELETE`/`NONE` (**admin**) |
| POST | `/reports/:id/reject` | رفض بلاغ `{note?}` (**admin**) |

- أسباب البلاغ (`reason`): `FAKE_LISTING`, `MISLEADING_IMAGES`, `INCORRECT_INFORMATION`, `DUPLICATE_LISTING`, `ALREADY_RENTED`, `OTHER`.
- حالات البلاغ: `PENDING → ACCEPTED | REJECTED` — لا يمكن مراجعة بلاغ نهائي مرتين.
- **منع التكرار**: فهرس فريد جزئي على `(reporter, property)` لحالة `PENDING` — بلاغ معلق واحد لكل مستخدم/عقار.
- لا يمكن للمستخدم الإبلاغ عن عقار يملكه.

#### حماية التزامن في Reports
- بلاغ واحد لا يُعالَج إلا بطلب واحد: حجز ذري (lease) قبل أي إجراء على العقار، والخاسر يحصل `409` دون أي أثر جانبي.
- إذا توقف المعالج بعد الحجز، تنتهي صلاحية الـ lease وتستعيده محاولة لاحقة — مع بقاء **نية الإجراء مثبتة** (`processingAction`) على البلاغ، فلا يمكن استبدال `HIDE` بـ `DELETE` مثلاً بعد استعادة الحجز.
- كتابة العقار نفسها مشروطة برمز الحجز (fencing) — عامل فقد ملكية الحجز لا يستطيع تعديل العقار حتى لو كان داخل العملية.
- `reject` لا يستطيع رفض بلاغ بدأت معالجته (نية مثبتة) — حتى بعد انتهاء الـ lease.

### Contact Requests (طلبات التواصل)
| Method | Path | الوصف |
|---|---|---|
| POST | `/contact-requests` | طلب تواصل `{propertyId, method}` — `PHONE`/`WHATSAPP`/`IN_PERSON` (JWT) |
| GET | `/contact-requests/my` | طلباتي + pagination (JWT) |
| GET | `/contact-requests/:id` | طلب محدد (مقدّم الطلب/المالك/admin) |
| PATCH | `/contact-requests/:id/contacted` | تعليم كمُتواصَل (المالك/admin) |
| PATCH | `/contact-requests/:id/confirm` | تأكيد الطلب (المالك/admin) |
| PATCH | `/contact-requests/:id/cancel` | إلغاء (مقدّم الطلب/admin) |

الحالات: `INITIATED → CONTACTED → CONFIRMED` أو `CANCELLED`. لا يمكن طلب التواصل على عقارك، وطلب واحد نشط لكل (مستخدم، عقار).

### Reviews (المراجعات)
| Method | Path | الوصف |
|---|---|---|
| POST | `/reviews` | مراجعة `{contactRequestId, rating, comment?}` — تتطلب طلب تواصل `CONFIRMED` (JWT) |
| GET | `/reviews/property/:propertyId` | مراجعات عقار + إحصاء التقييم (عام) |
| GET | `/reviews/my` | مراجعاتي + pagination (JWT) |
| GET | `/reviews/:id` | مراجعة محددة (عام) |
| PATCH | `/reviews/:id` | تعديل (الكاتب/admin) |
| DELETE | `/reviews/:id` | حذف (الكاتب/admin) |

`rating` من 1 إلى 5؛ مراجعة واحدة فقط لكل طلب تواصل.

### Health
| Method | Path | الوصف |
|---|---|---|
| GET | `/health` | فحص حالة الخدمة |
| GET | `/` | رسالة ترحيبية |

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
| `hidden` | مخفي — بإخفاء cron (7 أيام بلا تأكيد)، رفض التحقق، أو بلاغ مقبول (`hiddenByReport`) |
| `rented` | مستأجَر — لا يختفي بـ cron ولا يعود active بالـ confirm |

## 14. Pagination والبحث والفلاتر

كل قوائم تدعم `page` (افتراضي 1)، `limit` (1–100، افتراضي 10)، وتُرجع:

```json
{ "data": [...], "meta": { "page": 1, "limit": 10, "total": 0, "totalPages": 0 } }
```

على `GET /properties` و`/properties/my` و`/properties/verification/pending` و`/contact-requests/my` و`/reviews/my` و`/reviews/property/:propertyId`:

| Param | الوصف |
|---|---|
| `search` | بحث نصي في `title`/`description` (regex آمن) |
| `propertyType` | `student` أو `family` |
| `neighborhood` | `الزقزقانية` أو `الدعتور` |
| `minPrice` / `maxPrice` | نطاق السعر بالليرة السورية (SYP) |
| `sortBy` / `sortOrder` | `price`/`createdAt`/`title` + `asc`/`desc` |
| `filters[...]` | equality على الحقول المسموحة فقط (whitelist) |

ملاحظات أمنية: `GET /properties` يفرض `status=active` دائماً — لا يمكن تجاوزه؛ `filters` لا تقبل حقولاً خارج whitelist؛ العملة الوحيدة المقبولة `SYP`.
