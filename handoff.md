# SmallBiz ERP - Handoff Document

**วันที่อัปเดต:** 2026-12-08
**ผู้ดูแล:** จิรวัฒน์ คัมภีรัญย์ (Life Hotel ร่องขุ่น)

---

## สถานะปัจจุบัน

เขียนใหม่ทั้งระบบแล้ว ทุกเมนูเพิ่ม แก้ไข และลบข้อมูลได้จริง ดูรายการฟีเจอร์ทั้งหมดใน `README.md`

| รายการ | URL |
|--------|-----|
| GitHub Repo | https://github.com/anysonnet/small-erp |
| Supabase Project | https://yvvbmgdtjdagcfvlcqbi.supabase.co |
| Vercel | https://small-erp-anybank-g-projects.vercel.app (อยู่ในทีม Vercel ที่ connector ของ Claude เข้าไม่ถึง) |
| GitHub Pages | https://anysonnet.github.io/small-erp/ |

## ต้องทำก่อนใช้งาน (ทำใน Supabase Dashboard)

1. **สร้างผู้ใช้คนแรก**: Authentication → Users → Add user (ติ๊ก Auto Confirm) — คนแรกจะเป็นผู้ดูแลระบบอัตโนมัติ
2. **ปิดการสมัครเอง**: Authentication → Sign In / Providers → ปิด "Allow new users to sign up"
   (ถ้าเปิดไว้ ใครก็สมัครผ่าน API แล้วเห็นข้อมูลทั้งหมดได้)
3. แนะนำ: เปิด *Leaked password protection* (Authentication → Passwords)

## ฐานข้อมูล

- ตารางพื้นฐาน: `supabase/schema.sql`
- กฎธุรกิจ, trigger, RLS: `supabase/migrations/20261208_rebuild_erp.sql` (**รันบนโปรเจกต์ปัจจุบันแล้ว** — ห้ามรันซ้ำ)
- ข้อมูลเดิมในระบบ: ห้องพัก 3 ห้อง (101, 102, 201) ยังอยู่ครบ

สิ่งที่ migration เพิ่ม:
- `users` ผูกกับ `auth.users` — สร้างโปรไฟล์อัตโนมัติเมื่อเพิ่มผู้ใช้
- `hotel_settings` (แถวเดียว) — ชื่อ ที่อยู่ เลขผู้เสียภาษี VAT ข้อความท้ายใบแจ้งหนี้
- `bookings`: ห้ามจองซ้อน (exclusion constraint), เช็คเอาท์ต้องหลังเช็คอิน, คอลัมน์ `guests`, `source`
- เช็คเอาท์ → ห้องว่าง + สร้างงานแม่บ้าน "รอทำความสะอาด"
- เลขใบแจ้งหนี้อัตโนมัติ `INV-YYMM-0001` (ปี ค.ศ. 2 หลัก + เดือน)
- `sales.invoice_id` ผูกการรับเงินกับใบแจ้งหนี้; `invoice_items.position` เก็บลำดับรายการ
- ประวัติสต็อก (`inventory_transactions`) เพิ่มได้อย่างเดียว แก้หรือลบไม่ได้, บันทึกผู้ทำรายการอัตโนมัติ
- RLS: ต้องล็อกอิน; ข้อมูลโรงแรมและบทบาทแก้ได้เฉพาะ admin; พนักงานเลื่อนบทบาทตัวเองไม่ได้
- index บน foreign key ทุกตัว

## Frontend

- ไม่มี build step: `index.html` + `css/app.css` + `js/` (ES modules)
- ใช้ supabase-js 2.120.0 จาก jsdelivr (ระบุเวอร์ชันตายตัว)
- ไม่ใช้ Tailwind CDN อีกต่อไป (CSS เขียนเอง รองรับมือถือ + หน้าพิมพ์)
- Supabase client ในโค้ดชื่อ `db` (ห้ามใช้ชื่อ `supabase` เพราะชนกับตัวแปร global ของไลบรารี)
- ทุกค่าที่แสดงผลผ่าน `html\`\`` ใน `js/lib.js` ซึ่ง escape ให้อัตโนมัติ (กัน XSS) — ถ้าจะใส่ HTML ดิบต้องใช้ `raw()`

## การรับเงิน (สำคัญ)

- รายรับทุกก้อนอยู่ในตาราง `sales` หนึ่งก้อน = หนึ่งแถว
- ยอดชำระของการจอง = ผลรวม `sales` ที่ `booking_id` ตรงกัน
- ยอดชำระของใบแจ้งหนี้ = `sales` ที่ `invoice_id` ตรงกัน + `sales` ของการจองนั้นที่ยังไม่ผูกใบแจ้งหนี้
  (รับมัดจำตอนจองแล้วออกใบแจ้งหนี้ทีหลัง จะไม่นับซ้ำ)

## ทดสอบ

`tests/` — Playwright + Supabase จำลอง ทดสอบ 24 ขั้นตอนครอบคลุมทุกเมนู (ผ่านทั้งหมด)
กฎในฐานข้อมูลทดสอบแยกบน Supabase จริง (ใน transaction ที่ rollback) และบน Postgres 16 ในเครื่อง

## บทบาท

เมนูแสดงตามบทบาท (ตารางใน `README.md`) และบทบาท `housekeeping` ถูกจำกัดใน RLS ด้วย
(`public.is_staff()` — ตาราง bookings, customers, sales, expenses, invoices, invoice_items ไม่ให้แม่บ้านเข้าถึง;
rooms และ inventory_items แม่บ้านอ่านได้อย่างเดียว) บทบาทอื่นแยกกันที่เมนูเท่านั้น

## งานที่แนะนำต่อ

- ค่าบริการเสริมในการจอง (มินิบาร์, อาหาร) แยกจากค่าห้อง
- แจ้งเตือนผ่าน LINE เมื่อมีการจองใหม่/สินค้าใกล้หมด
- สำรองข้อมูลอัตโนมัติ (Supabase แผนฟรีไม่มี point-in-time recovery)
